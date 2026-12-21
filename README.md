<p align="center">
  <img src="docs/images/banner.png" alt="Claude Session Sync: every Claude Code session on your Mac, whichever Claude account you're signed in to" width="100%">
</p>

# Claude Session Sync

Sign in to Claude with a different account and your Claude Code sessions disappear from the sidebar. They're still on your Mac, but the desktop app keeps a separate session list for each account and each organization. Claude Session Sync puts one button above the prompt box. Press it, and every session on this Mac is copied into every account's list. Claude quits and reopens on its own, and the chats are there.

It never deletes a session, and it backs up the whole session folder before every sync.

## Install

One plugin, one command. At the prompt of a terminal session:

```
/plugin install session-sync --marketplace Ekveer-Sahoo/claude-session-sync
```

From a shell:

```
claude plugin install session-sync --marketplace Ekveer-Sahoo/claude-session-sync
```

In the desktop app, where `/plugin` doesn't run: click + next to the prompt box, then Plugins, then Add marketplace with `Ekveer-Sahoo/claude-session-sync`, then Add plugin.

Sessions that were already open load the plugin after `/reload-plugins`. New sessions have it from the start.

## How it works

<p align="center">
  <img src="docs/images/flow.png" alt="Each Claude account keeps its own session list. The button copies the sessions between the lists, then Claude quits and reopens with all of them." width="100%">
</p>

The desktop app stores each Code session as a small JSON file, in one folder per account and organization under `~/Library/Application Support/Claude/claude-code-sessions`. The chats themselves, the transcripts in `~/.claude/projects`, are already shared by every account. Only the lists are separate, so a session you started under one account is missing from the sidebar of the others.

The session files carry no account ID, so they can be copied between folders as they are. The plugin makes every folder hold every session, then restarts the app so it reads the lists again.

## Two ways to start

### 1. Press the button

Press `Sync & restart` above the prompt box.

<p align="center">
  <img src="docs/images/button.png" alt="The Sync and restart button above the Claude prompt box, with a count of the sessions missing across accounts beside it" width="100%">
</p>

Beside the button, a line says how many sessions this Mac has and how many are missing across how many accounts. When nothing is missing, it says everything is in sync.

### 2. Run the command

```
/sync-sessions
```

It does the same as the button.

## What happens when you press it

1. Claude shows a short notice and quits. This ends any turn that is running, so wait for Claude to finish first.
2. The plugin waits until the app has closed, so nothing writes to the session lists while they're copied.
3. It saves a backup of the whole session folder.
4. It copies every session into every account and organization folder. A session that exists in two folders with different contents keeps the newer copy.
5. It reopens Claude. Sign in to any account and its sidebar lists every session.

The copying runs on its own, in the background, so quitting Claude doesn't stop it.

## Requirements

- A Mac with the Claude desktop app. It doesn't run anywhere else.
- Claude Code 2.1.353 or newer. That's the version it was built and tested on.
- Each account you want the sessions in has signed in to the Claude app on this Mac at least once. An account that never has has no session list to copy into.

## Backups and undoing a sync

Before every sync the plugin saves `claude-code-sessions-<date>-<time>.tgz` to `~/.claude/session-sync/backups`. It keeps the last five. To go back to how things were before a sync, quit Claude, then:

```
cd ~/Library/Application\ Support/Claude
mv claude-code-sessions claude-code-sessions.after-sync
tar -xzf ~/.claude/session-sync/backups/claude-code-sessions-<date>-<time>.tgz
```

Then open Claude. Delete `claude-code-sessions.after-sync` once you're happy.

## When something goes wrong

- **The button doesn't appear.** Run `/reload-plugins` in that session, or start a new one. Check that `claude plugin list` shows `session-sync` as enabled.
- **Claude quit but didn't reopen.** Open it yourself. The sync still ran. The log says what happened.
- **A session is still missing.** Each run writes one line to `~/.claude/session-sync/last-run.log` with how many files it copied and the name of its backup. Start there.

## Under the hood

`scripts/sync.sh` does the work. `sync.sh status` counts the account folders, the sessions and the missing copies, and the button reads that. `sync.sh restart` starts a detached job that quits the app by its bundle id (`com.anthropic.claudefordesktop`), waits up to thirty seconds for it to close, backs up, copies with `cp -p`, and reopens the app with `open -b`. `hooks/register.tsx` draws the button and registers `/sync-sessions`. Only files named `local_*.json` are copied. Apart from them, the plugin writes only its backups and log, under `~/.claude/session-sync`.

## License

MIT. See [LICENSE](LICENSE).
