// session-sync: merges the sidebar sections of every account and organization.
// Runs in macOS's own JavaScript (osascript -l JavaScript), so nothing to install.
//   sections.js <config> <app-config> <base> status <scope>...
//       prints how many scopes would change
//   sections.js <config> <app-config> <base> merge <out-config> <out-base> <scope>...
//       writes the merged config and the new base, prints how many scopes changed
// A scope is "<account>/<organization>". The base is the layout the last sync
// left everywhere: whatever differs from it since then is a change to carry over.
ObjC.import('Foundation')

const GROUPS = 'dframe-group-scopes'
const SECTIONS = 'dframe-code-sections'

function readJson(path, fallback) {
  const text = $.NSString.stringWithContentsOfFileEncodingError(path, $.NSUTF8StringEncoding, null)
  if (text.isNil()) return fallback
  return JSON.parse(text.js)
}

function writeText(path, text) {
  // Not atomic on purpose: keeps the permissions of the file the caller made
  if (!$(text).writeToFileAtomicallyEncodingError(path, false, $.NSUTF8StringEncoding, null)) {
    throw new Error('could not write ' + path)
  }
}

function stable(value) {
  if (Array.isArray(value)) return '[' + value.map(stable).join(',') + ']'
  if (value && typeof value === 'object') {
    return '{' + Object.keys(value).sort().map(k => JSON.stringify(k) + ':' + stable(value[k])).join(',') + '}'
  }
  return JSON.stringify(value) || 'null'
}

const copy = value => JSON.parse(JSON.stringify(value))
const manual = entry => ((entry && entry.sections) || []).filter(s => s.kind === 'manual')
const byOrder = list => list.slice().sort((a, b) => a.order - b.order)

// Three-way merge of one kind of value. `views` come current account first; the
// first one that differs from the base wins. Only a scope the last sync wrote
// can delete: in any other, a missing value means "never had it".
function mergeMaps(base, views) {
  const keys = new Set(Object.keys(base))
  views.forEach(v => Object.keys(v.map).forEach(k => keys.add(k)))
  const out = {}
  keys.forEach(key => {
    let value = base[key]
    for (const view of views) {
      const mine = view.map[key]
      if (mine === undefined && !view.wasSynced) continue
      if (stable(mine) !== stable(base[key])) { value = mine; break }
    }
    if (value !== undefined) out[key] = value
  })
  return out
}

function merge(prefs, base, scopes) {
  const groupScopes = prefs[GROUPS] || {}
  const sectionScopes = prefs[SECTIONS] || {}

  // One id per section: the same id, or the same name made separately in two accounts
  const canon = []
  const views = scopes.map(scope => {
    const entry = groupScopes[scope] || {}
    const groups = entry.groups || []
    const own = new Set(groups.map(g => g.id))
    const alias = {}
    groups.forEach(g => {
      if (canon.some(c => c.id === g.id)) { alias[g.id] = g.id; return }
      const twin = canon.find(c => !own.has(c.id) && c.mode === g.mode &&
        c.name.trim().toLowerCase() === g.name.trim().toLowerCase())
      alias[g.id] = twin ? twin.id : g.id
      if (!twin) canon.push(g)
    })
    const rename = id => alias[id] || id
    const groupMap = {}
    groups.forEach(g => {
      const id = rename(g.id)
      const twin = canon.find(c => c.id === id)
      groupMap[id] = id === g.id ? g : { ...g, id, name: twin.name }
    })
    const assignments = {}
    Object.entries(entry.assignments || {}).forEach(([chat, id]) => { assignments[chat] = rename(id) })
    const order = {}
    Object.entries(entry.order || {}).forEach(([id, value]) => { order[rename(id)] = value })
    return {
      scope, rename, groupMap, assignments, order,
      wasSynced: base.scopes.includes(scope) && groupScopes[scope] !== undefined,
    }
  })

  const pick = name => views.map(v => ({ map: v[name], wasSynced: v.wasSynced }))
  const groups = mergeMaps(base.groups, pick('groupMap'))
  const assignments = mergeMaps(base.assignments, pick('assignments'))
  const order = mergeMaps(base.order, pick('order'))
  Object.keys(assignments).forEach(chat => { if (!groups[assignments[chat]]) delete assignments[chat] })

  // Layout: follow the account that already shows the most of these sections,
  // the current one on a tie
  const ids = Object.keys(groups)
  const layouts = views.map(v => byOrder((sectionScopes[v.scope] || {}).sections || [])
    .map(s => ({ ...s, id: s.kind === 'manual' ? v.rename(s.id) : s.id })))
  let lead = 0
  const score = layout => layout.filter(s => s.kind === 'manual' && groups[s.id]).length
  layouts.forEach((layout, i) => { if (score(layout) > score(layouts[lead])) lead = i })
  const template = layouts[lead].filter(s => s.kind !== 'manual' || groups[s.id])
  ids.filter(id => !template.some(s => s.id === id)).forEach(id => {
    const source = layouts.map(l => l.find(s => s.id === id)).find(Boolean)
    if (!source) return // the app adds a row itself for a section that has none
    const at = template.findIndex(s => s.kind === 'sessions')
    template.splice(at < 0 ? template.length : at, 0, source)
  })
  const sequence = template.map(s => s.id)
  const groupList = Object.values(groups)
  const place = id => { const i = sequence.indexOf(id); return i < 0 ? sequence.length : i }
  groupList.sort((a, b) => place(a.id) - place(b.id))

  const nextGroups = copy(groupScopes)
  const nextSections = copy(sectionScopes)
  let changed = 0
  views.forEach((view, i) => {
    const old = groupScopes[view.scope]
    const next = { ...(old || {}), groups: groupList, assignments, order }
    const had = old || { groups: [], assignments: {}, order: {} }
    const oldRow = sectionScopes[view.scope]
    const rows = template.map((s, at) => {
      // Each account keeps its own look (sorting, collapsed) for rows it already has
      const own = layouts[i].find(o => o.id === s.id) || s
      return { ...own, order: at, ...(s.kind === 'manual' ? { name: groups[s.id].name } : {}) }
    })
    const facts = (entry, list) => stable([
      Object.fromEntries((entry.groups || []).map(g => [g.id, g.name])),
      entry.assignments || {}, entry.order || {},
      byOrder(list).filter(s => s.kind === 'manual').map(s => [s.id, s.name]),
    ])
    const differs = facts(had, (oldRow && oldRow.sections) || []) !== facts(next, rows)
    if (!differs) return
    changed++
    nextGroups[view.scope] = copy(next)
    if (rows.length > 0) {
      nextSections[view.scope] = copy({ ...(oldRow || sectionScopes[views[lead].scope]), sections: rows })
    }
  })

  return {
    changed,
    prefs: { ...prefs, [GROUPS]: nextGroups, [SECTIONS]: nextSections },
    base: { scopes, groups, assignments, order },
  }
}

function run(argv) {
  const [configPath, appConfigPath, basePath, mode] = argv
  const isMerge = mode === 'merge'
  const scopes = argv.slice(isMerge ? 6 : 4)
  const config = readJson(configPath, null)
  const prefs = config && config.preferences && config.preferences.epitaxyPrefs
  // No sidebar layout saved, or a layout this version doesn't know: leave it alone
  if (!prefs || (!prefs[GROUPS] && !prefs[SECTIONS])) return '0'

  const app = readJson(appConfigPath, {})
  const current = app.lastKnownAccountUuid + '/' + app.lastActiveOrgUuid
  scopes.sort((a, b) => (b === current) - (a === current) || (a < b ? -1 : 1))
  const base = readJson(basePath, { scopes: [], groups: {}, assignments: {}, order: {} })

  const result = merge(prefs, base, scopes)
  if (isMerge) {
    config.preferences.epitaxyPrefs = result.prefs
    writeText(argv[4], JSON.stringify(config, null, 2))
    writeText(argv[5], JSON.stringify(result.base, null, 2))
  }
  return String(result.changed)
}
