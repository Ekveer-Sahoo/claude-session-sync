#!/bin/bash
# session-sync: makes every account/org folder under claude-code-sessions hold
# every session. Never deletes; where two copies differ the newer one wins.
#   sync.sh status   -> prints "accounts missing total"
#   sync.sh restart  -> detaches: quits Claude, backs up, syncs, reopens Claude
set -u
ROOT="$HOME/Library/Application Support/Claude/claude-code-sessions"
LOG="$HOME/.claude/session-sync/last-run.log"

dirs() { find "$ROOT" -mindepth 2 -maxdepth 2 -type d 2>/dev/null; }

status() {
  local n=0 missing=0 all
  all=$(dirs | while IFS= read -r d; do ls "$d" | grep '^local_.*\.json$'; done | sort -u)
  local total=$(printf '%s\n' "$all" | grep -c . )
  while IFS= read -r d; do
    n=$((n+1))
    have=$(ls "$d" | grep -c '^local_.*\.json$')
    missing=$((missing + total - have))
  done < <(dirs)
  echo "$n $missing $total"
}

sync_now() {
  mkdir -p "$HOME/.claude/session-sync/backups"
  local ts; ts=$(date +%Y%m%d-%H%M%S)
  tar -czf "$HOME/.claude/session-sync/backups/claude-code-sessions-$ts.tgz" -C "$(dirname "$ROOT")" "$(basename "$ROOT")"
  ls -t "$HOME"/.claude/session-sync/backups/*.tgz | tail -n +6 | xargs rm -f 2>/dev/null
  local copied=0
  while IFS= read -r src; do
    while IFS= read -r dst; do
      [ "$src" = "$dst" ] && continue
      for f in "$src"/local_*.json; do
        [ -e "$f" ] || continue
        t="$dst/$(basename "$f")"
        if [ ! -e "$t" ] || [ "$f" -nt "$t" ]; then cp -p "$f" "$t" && copied=$((copied+1)); fi
      done
    done < <(dirs)
  done < <(dirs)
  echo "$(date) copied $copied session files; backup $ts" >> "$LOG"
}

app_running() {
  [ "$(osascript -e 'application id "com.anthropic.claudefordesktop" is running' 2>/dev/null)" = true ]
}

restart_job() {
  sleep 2
  osascript -e 'tell application id "com.anthropic.claudefordesktop" to quit' >/dev/null 2>&1
  for i in $(seq 1 60); do app_running || break; sleep 0.5; done
  if app_running; then echo "$(date) Claude did not quit; synced anyway" >> "$LOG"; fi
  sleep 1
  sync_now
  open -b com.anthropic.claudefordesktop
}

case "${1:-}" in
  status) status ;;
  sync) sync_now ;;
  restart)
    mkdir -p "$(dirname "$LOG")"
    # New session + background so quitting Claude does not kill this job
    /usr/bin/perl -MPOSIX -e 'exit if fork; POSIX::setsid(); exec @ARGV' /bin/bash "$0" _job </dev/null >>"$LOG" 2>&1
    echo started ;;
  _job) restart_job ;;
  *) echo "usage: $0 status|sync|restart" >&2; exit 2 ;;
esac
