// session-sync: merges the sidebar sections of every account and organization.
// Runs in macOS's own JavaScript (osascript -l JavaScript), so nothing to install.
//   sections.js <app-dir> <plan> status <scope>...
//       prints how many accounts lack a section or have a chat filed elsewhere
//   sections.js <app-dir> <plan> merge <out-config> <out-plan> <scope>...
//       writes the merged config and the plan, prints the same number
//   sections.js <app-dir> <plan> pending
//       prints what the signed-in account still needs, as JSON
//   sections.js <app-dir> <plan> done <out-plan> <scope>
//       writes the plan with that account ticked off
// A scope is "<account>/<organization>".
//
// Merging only adds: a section or a filed chat missing from one account is never
// read as deleted. The app keeps its own copy of an account's sections and, where
// it has one, ignores the config file. So the config covers only accounts the app
// has no copy for, and the plan is carried out inside the app (hooks/register.tsx).
ObjC.import('Foundation')

const GROUPS = 'dframe-group-scopes'
const SECTIONS = 'dframe-code-sections'
const EMPTY_PLAN = { version: 2, sections: [], todo: [] }

function readJson(path, fallback) {
  const text = $.NSString.stringWithContentsOfFileEncodingError(path, $.NSUTF8StringEncoding, null)
  if (text.isNil()) return fallback
  return JSON.parse(text.js)
}

function writeJson(path, value) {
  // Not atomic on purpose: keeps the permissions of the file the caller made
  const text = $(JSON.stringify(value, null, 2))
  if (!text.writeToFileAtomicallyEncodingError(path, false, $.NSUTF8StringEncoding, null)) {
    throw new Error('could not write ' + path)
  }
}

const copy = value => JSON.parse(JSON.stringify(value))
const norm = name => name.trim().toLowerCase()
const byOrder = list => list.slice().sort((a, b) => a.order - b.order)

function readPlan(path) {
  const plan = readJson(path, EMPTY_PLAN)
  return plan.version === 2 ? plan : EMPTY_PLAN
}

function currentScope(appDir) {
  const app = readJson(appDir + '/config.json', {})
  return app.lastKnownAccountUuid + '/' + app.lastActiveOrgUuid
}

// The app files neither archived chats nor, without unpinning them, pinned ones
function fileable(appDir, scopes) {
  const known = {}
  return key => {
    if (!/^code:local_[\w-]+$/.test(key)) return false
    if (known[key] === undefined) {
      known[key] = false
      for (const scope of scopes) {
        const chat = readJson(`${appDir}/claude-code-sessions/${scope}/${key.slice(5)}.json`, null)
        if (chat) { known[key] = !chat.isArchived && !chat.isStarred; break }
      }
    }
    return known[key]
  }
}

// What an account lacks of the wanted sections: [{ name, chats, isNew }]
function lacking(entry, wanted, canFile) {
  const groups = (entry && entry.groups) || []
  const assignments = (entry && entry.assignments) || {}
  const nameOf = {}
  groups.forEach(g => { nameOf[g.id] = norm(g.name) })
  const have = new Set(Object.values(nameOf))
  return wanted.map(({ name, chats }) => ({
    name,
    isNew: !have.has(norm(name)),
    chats: chats.filter(key => nameOf[assignments[key]] !== norm(name) && canFile(key)),
  })).filter(s => s.isNew || s.chats.length > 0)
}

// `scopes` come signed-in account first, and the first to say something wins
function merge(prefs, scopes, canFile) {
  const groupScopes = prefs[GROUPS] || {}
  const sectionScopes = prefs[SECTIONS] || {}
  const canon = []
  const assignments = {}
  const order = {}
  const layouts = scopes.map(scope => {
    const entry = groupScopes[scope] || {}
    const own = new Set((entry.groups || []).map(g => g.id))
    const alias = {}
    ;(entry.groups || []).forEach(g => {
      // The same section: the same id, or the same name made separately
      const twin = canon.find(c => c.id === g.id) ||
        canon.find(c => !own.has(c.id) && c.mode === g.mode && norm(c.name) === norm(g.name))
      alias[g.id] = twin ? twin.id : g.id
      if (!twin) canon.push(g)
    })
    Object.entries(entry.assignments || {}).forEach(([chat, id]) => {
      if (alias[id] && !assignments[chat]) assignments[chat] = alias[id]
    })
    Object.entries(entry.order || {}).forEach(([id, value]) => {
      if (order[alias[id] || id] === undefined) order[alias[id] || id] = value
    })
    return byOrder((sectionScopes[scope] || {}).sections || [])
      .map(s => ({ ...s, id: s.kind === 'manual' ? alias[s.id] || s.id : s.id }))
  })

  // Row order: from the account that shows the most sections, the signed-in one on a tie
  const isGroup = id => canon.some(c => c.id === id)
  const score = rows => rows.filter(s => s.kind === 'manual' && isGroup(s.id)).length
  const lead = layouts.reduce((best, rows, i) => (score(rows) > score(layouts[best]) ? i : best), 0)
  const rows = (layouts[lead] || []).filter(s => s.kind !== 'manual' || isGroup(s.id))
  canon.filter(c => !rows.some(s => s.id === c.id)).forEach(c => {
    const row = layouts.map(l => l.find(s => s.id === c.id)).find(Boolean)
    if (!row) return // the app adds a row itself for a section that has none
    const at = rows.findIndex(s => s.kind === 'sessions')
    rows.splice(at < 0 ? rows.length : at, 0, row)
  })
  const place = id => { const i = rows.findIndex(s => s.id === id); return i < 0 ? rows.length : i }
  canon.sort((a, b) => place(a.id) - place(b.id))

  const wanted = canon.map(c => ({
    name: c.name,
    chats: Object.keys(assignments).filter(chat => assignments[chat] === c.id),
  }))
  const nextGroups = copy(groupScopes)
  const nextSections = copy(sectionScopes)
  let changed = 0
  scopes.forEach((scope, i) => {
    if (lacking(groupScopes[scope], wanted, canFile).length === 0) return
    changed++
    nextGroups[scope] = copy({ ...(groupScopes[scope] || {}), groups: canon, assignments, order })
    if (rows.length === 0) return
    nextSections[scope] = copy({
      ...(sectionScopes[scope] || sectionScopes[scopes[lead]]),
      sections: rows.map((s, at) => ({ ...(layouts[i].find(o => o.id === s.id) || s), order: at })),
    })
  })
  return {
    changed,
    prefs: { ...prefs, [GROUPS]: nextGroups, [SECTIONS]: nextSections },
    plan: { version: 2, sections: wanted, todo: scopes },
  }
}

function run(argv) {
  const [appDir, planPath, mode, ...rest] = argv
  const plan = readPlan(planPath)
  if (mode === 'done') {
    writeJson(rest[0], { ...plan, todo: plan.todo.filter(s => s !== rest[1]) })
    return ''
  }

  const config = readJson(appDir + '/claude_desktop_config.json', null)
  const prefs = config && config.preferences && config.preferences.epitaxyPrefs
  const current = currentScope(appDir)
  if (mode === 'pending') {
    const isDue = plan.todo.includes(current)
    const entry = prefs && prefs[GROUPS] && prefs[GROUPS][current]
    const sections = isDue ? lacking(entry, plan.sections, fileable(appDir, [current])) : []
    return JSON.stringify({
      scope: isDue ? current : '',
      sections: sections.map(s => ({ name: s.name, chats: s.chats.map(key => key.slice(5)) })),
    })
  }

  // No sidebar layout saved, or one this version doesn't know: leave it alone
  if (!prefs || (!prefs[GROUPS] && !prefs[SECTIONS])) return '0'
  const scopes = mode === 'merge' ? rest.slice(2) : rest
  scopes.sort((a, b) => (b === current) - (a === current) || (a < b ? -1 : 1))
  const result = merge(prefs, scopes, fileable(appDir, scopes))
  if (mode === 'merge') {
    config.preferences.epitaxyPrefs = result.prefs
    writeJson(rest[0], config)
    writeJson(rest[1], result.plan)
  }
  return String(result.changed)
}
