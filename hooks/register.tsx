import { atom, read, update } from 'claude-code'
import type { EngineInterface, Register } from 'claude-code'

import type { SyncStatus } from '../types'

const status = atom({ plugin: 'session-sync', key: 'status' } as const, null, {
  shape: 'status-2',
})

async function scriptPath($: EngineInterface): Promise<string> {
  const env = await $.process.hookEnv()
  return `${env.CLAUDE_PLUGIN_ROOT}/scripts/sync.sh`
}

async function refresh($: EngineInterface): Promise<void> {
  const r = await $.process.run([await scriptPath($), 'status'])
  const [accounts = 0, missing = 0, total = 0, sections = 0] = String(r.stdout).trim().split(' ').map(Number)
  const next: SyncStatus = { accounts, missing, total, sections, isSyncing: false }
  await update($, status, () => next)
}

interface Pending {
  scope: string
  sections: { name: string; chats: string[] }[]
}

// The app keeps its own copy of an account's sections, so after a sync the
// signed-in account gets the missing ones through the app's sidebar tools.
async function fillSections($: EngineInterface): Promise<void> {
  const path = await scriptPath($)
  const r = await $.process.run([path, 'pending'])
  const { scope, sections } = JSON.parse(String(r.stdout)) as Pending
  if (!scope) return
  for (const { name, chats } of sections) {
    const made = await $.mcp.call('ccd_sidebar', 'create_section', { name })
    const id = /cg-[\w-]+/.exec(JSON.stringify(made))?.[0]
    if (made.isError || !id) throw new Error(`could not create the section ${name}`)
    for (let at = 0; at < chats.length; at += 100) {
      const moved = await $.mcp.call('ccd_sidebar', 'move_sessions', {
        section_id: id,
        session_ids: chats.slice(at, at + 100),
      })
      if (moved.isError) throw new Error(`could not file chats under ${name}`)
    }
  }
  await $.process.run([path, 'done', scope])
  if (sections.length > 0) $.ui.toast(`Sidebar sections synced: ${sections.map(s => s.name).join(', ')}`)
}

// The app's window and its tools can take a moment after a restart
async function fillSectionsWhenReady($: EngineInterface): Promise<void> {
  for (let tries = 1; ; tries++) {
    try {
      await fillSections($)
      return await refresh($)
    } catch (error) {
      if (tries === 5) {
        $.ui.toast(`Sidebar sections not synced yet: ${error instanceof Error ? error.message : error}`)
        return
      }
      await $.clock.sleep(3000)
    }
  }
}

async function syncAndRestart($: EngineInterface): Promise<string> {
  await update($, status, old => (old ? { ...old, isSyncing: true } : old))
  $.ui.toast('Syncing sessions across accounts. Claude will quit and reopen.')
  await $.process.run([await scriptPath($), 'restart'])
  return 'Claude is quitting to sync sessions and reopens by itself in a few seconds.'
}

export const register: Register = on => {
  on('session.start', async ($, e, next) => {
    await $.command.register({
      name: 'sync-sessions',
      description: 'Copy every Claude Code session and sidebar section into every account on this Mac, then restart Claude',
    })
    await refresh($)
    void fillSectionsWhenReady($)
    return next(e)
  })

  on('command.run', { command: 'sync-sessions' }, async $ => ({
    text: await syncAndRestart($),
  }))

  on('ui.render', { component: 'AbovePrompt' }, async ($, e, next) => {
    const s = await read($, status)
    if (e.props.hasSurvey || s === null) return next(e)
    const { Box, Button, Text } = $.ui.resolve(e)
    const label = s.isSyncing
      ? 'Syncing, Claude will restart…'
      : s.missing > 0
        ? `${s.total} sessions, ${s.missing} missing across ${s.accounts} accounts`
        : s.sections > 0
          ? `${s.total} sessions, sidebar sections differ across ${s.accounts} accounts`
          : `All ${s.total} sessions and their sections in sync across ${s.accounts} accounts`
    return (
      <Box gap="sm">
        <Text dimColor>{label}</Text>
        {!s.isSyncing && (
          <Button key="sync" label="Sync & restart" onPress={() => syncAndRestart($)} />
        )}
      </Box>
    )
  })
}
