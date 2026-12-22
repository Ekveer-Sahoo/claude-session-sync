<p align="center">
  <img src="docs/images/banner.png" alt="Claude Session Sync: every Claude Code session on your Mac, whichever Claude account you're signed in to" width="100%">
</p>

# Claude Session Sync

Sign in to Claude with a different account and your Claude Code sessions disappear from the sidebar. They're still on your Mac, but the desktop app keeps a separate session list for each account and each organization. Claude Session Sync puts one button above the prompt box. Press it, and every session on this Mac is copied into every account's list, along with your sidebar sections and the chats filed in them. Claude quits and reopens on its own, and the chats are there.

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

Sidebar sections are also kept per account, in the app's `claude_desktop_config.json`. The plugin merges them, so every account shows the same sections, in the same order, with the same chats inside.

The session files carry no account ID, so they can be copied between folders as they are. The plugin makes every folder hold every session, then restarts the app so it reads the lists again.

## Two ways to start

### 1. Press the button

Press `Sync & restart` above the prompt box.

<p align="center">
  <img src="docs/images/button.png" alt="The Sync and restart button above the Claude prompt box, with a count of the sessions missing across accounts beside it" width="100%">
</p>

Beside the button, a line says how many sessions this Mac has and how many are missing across how many accounts. When only the sections differ, it says that. When nothing is missing, it says everything is in sync.

### 2. Run the command

```
/sync-sessions
```

It does the same as the button.

## What happens when you press it

1. Claude shows a short notice and quits. This ends any turn that is running, so wait for Claude to finish first.
2. The plugin waits until the app has closed, so nothing writes to the session lists while they're copied.
3. It saves a backup of the whole session folder and the app's config file.
4. It copies every session into every account and organization folder. A session that exists in two folders with different contents keeps the newer copy.
5. It merges the sidebar sections of every account.
6. It reopens Claude. Sign in to any account and its sidebar lists every session, in the same sections.

The copying runs on its own, in the background, so quitting Claude doesn't stop it.

## How sections are merged

- Every account ends up with every section, and every chat filed where it was. Sections with the same name in two accounts become one.
- If a chat is filed differently in two accounts, the account you're signed in to wins.
- The plugin fills in the missing sections after Claude reopens, when you open a Code session. Other accounts get theirs the first time you open a Code session while signed in to them.
- Syncing only adds. A section you delete or rename comes back under its old name if another account still has it, so change it in each account before you sync again.
- Pinned chats stay pinned instead of moving into a section. Archived chats stay where they are.

## Requirements

- A Mac with the Claude desktop app. It doesn't run anywhere else.
- Claude Code 2.1.353 or newer. That's the version it was built and tested on.
- Each account you want the sessions in has signed in to the Claude app on this Mac at least once. An account that never has has no session list to copy into.

## Backups and undoing a sync

Before every sync the plugin saves `claude-code-sessions-<date>-<time>.tgz` to `~/.claude/session-sync/backups`. It keeps the last five. To go back to how things were before a sync, quit Claude, then:

```
cd ~/Library/Application\ Support/Claude
mv claude-code-sessions claude-code-sessions.after-sync
cp -p claude_desktop_config.json claude_desktop_config.after-sync.json
tar -xzf ~/.claude/session-sync/backups/claude-code-sessions-<date>-<time>.tgz
```

Then open Claude. This also puts back the app's config file as it was at that time, including its MCP servers and preferences. Delete the two `after-sync` copies once you're happy.

Backups can hold keys from the app's config, so only your user can read them. Don't share them.

## When something goes wrong

- **The button doesn't appear.** Run `/reload-plugins` in that session, or start a new one. Check that `claude plugin list` shows `session-sync` as enabled.
- **Claude quit but didn't reopen.** Open it yourself. The sync still ran. The log says what happened.
- **A session is still missing.** Each run writes one line to `~/.claude/session-sync/last-run.log` with how many files it copied and the name of its backup. Start there.

## Under the hood

`scripts/sync.sh` does the work. `scripts/sections.js` merges the sections, using the JavaScript built into macOS, and only while Claude is closed. The app keeps its own copy of an account's sections and can ignore the config file, so the merge also leaves a to-do list in `~/.claude/session-sync/sections.json`. After the restart, `hooks/register.tsx` works through it with the app's own sidebar tools. `sync.sh status` counts the account folders, the sessions, the missing copies and the accounts with outdated sections, and the button reads that. `sync.sh restart` starts a detached job that quits the app by its bundle id (`com.anthropic.claudefordesktop`), waits up to thirty seconds for it to close, backs up, copies with `cp -p`, and reopens the app with `open -b`. `hooks/register.tsx` draws the button and registers `/sync-sessions`. Only files named `local_*.json` are copied. Apart from them, the plugin writes only the section entries in `claude_desktop_config.json`, and its backups, log and saved layout under `~/.claude/session-sync`.

## License

MIT. See [LICENSE](LICENSE).
