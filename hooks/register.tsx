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
