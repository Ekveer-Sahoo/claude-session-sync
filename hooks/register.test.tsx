import { expect, mock, test } from 'claude-code/testing'

const PENDING = JSON.stringify({
  scope: 'acct/org',
  sections: [
    { name: 'Drones', chats: ['local_a', 'local_b'] },
    { name: 'Empty', chats: [] },
  ],
})

test('after a sync, missing sections are made and filled through the app', async ($, on) => {
  const clock = mock.clock(on)
  const calls: string[] = []
  on('command.register', () => ({ value: { command: 'sync-sessions' } }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('ui.toast', () => ({ value: undefined }))
  on('process.hookEnv', () => ({ value: { CLAUDE_PLUGIN_ROOT: '/plugin' } }))
  on('process.run', (_, e) => {
    const args = e.argv.slice(1)
    calls.push(args.join(' '))
    const stdout = args[0] === 'pending' ? PENDING : '3 0 5 0'
    return { value: { stdout, stderr: '', exitCode: 0 } }
  })
  on('mcp.call', (_, e) => {
    calls.push(`${e.server} ${e.tool} ${JSON.stringify(e.args)}`)
    const text = e.tool === 'create_section' ? '{"id":"cg-1f-2e"}' : 'Moved'
    return { value: { content: [{ type: 'text', text }], isError: false } }
  })

  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  await clock.advance(1_000) // under the first retry: it has to work first time

  expect(calls).toEqual([
    'status',
    'pending',
    'ccd_sidebar create_section {"name":"Drones"}',
    'ccd_sidebar move_sessions {"section_id":"cg-1f-2e","session_ids":["local_a","local_b"]}',
    'ccd_sidebar create_section {"name":"Empty"}',
    'done acct/org',
    'status',
  ])
})

test('an app that is not ready is tried again, and nothing is ticked off', async ($, on) => {
  const clock = mock.clock(on)
  const calls: string[] = []
  on('command.register', () => ({ value: { command: 'sync-sessions' } }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('ui.toast', () => ({ value: undefined }))
  on('process.hookEnv', () => ({ value: { CLAUDE_PLUGIN_ROOT: '/plugin' } }))
  on('process.run', (_, e) => {
    calls.push(e.argv[1] ?? '')
    return { value: { stdout: e.argv[1] === 'pending' ? PENDING : '3 0 5 1', stderr: '', exitCode: 0 } }
  })
  on('mcp.call', () => ({ value: { content: [{ type: 'text', text: 'no window' }], isError: true } }))

  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  await clock.advance(20_000)

  expect(calls.filter(c => c === 'pending').length).toBe(5)
  expect(calls.includes('done')).toBe(false)
})
