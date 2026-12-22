#!/bin/bash
# session-sync: makes every account/org folder under claude-code-sessions hold
# every session, and every account's sidebar show the same sections. Never deletes
# a session; where two copies differ the newer one wins.
#   sync.sh status   -> prints "accounts missing total sections", the last being
#                       how many accounts have sections that are out of date
#   sync.sh pending  -> what the signed-in account's sidebar still needs, as JSON
#   sync.sh done <scope> -> ticks that account off
#   sync.sh restart  -> detaches: quits Claude, backs up, syncs, reopens Claude
set -u
umask 077 # the backups hold the app's config, which can hold keys
APP="$HOME/Library/Application Support/Claude"
ROOT="$APP/claude-code-sessions"
CONFIG="$APP/claude_desktop_config.json"
STATE="$HOME/.claude/session-sync"
PLAN="$STATE/sections.json"
LOG="$STATE/last-run.log"
SECTIONS_JS="$(cd "$(dirname "$0")" && pwd)/sections.js"

dirs() { find "$ROOT" -mindepth 2 -maxdepth 2 -type d 2>/dev/null; }

sections() { # <status | merge out-config out-plan>
  local scopes=() d
  while IFS= read -r d; do scopes+=("${d#"$ROOT"/}"); done < <(dirs)
  [ -f "$CONFIG" ] && [ ${#scopes[@]} -gt 0 ] || { echo 0; return; }
  osascript -l JavaScript "$SECTIONS_JS" "$APP" "$PLAN" "$@" "${scopes[@]}"
}

# Only while Claude is closed: a running app writes its own copy back
sync_sections() {
  local config plan changed
  config=$(mktemp "$APP/.session-sync.XXXXXX") && plan=$(mktemp "$STATE/.sections.XXXXXX") || return 1
  if changed=$(sections merge "$config" "$plan"); then
    if [ "$changed" -gt 0 ] && [ -s "$config" ]; then mv "$config" "$CONFIG" || changed=failed; fi
    if [ "$changed" != failed ] && [ -s "$plan" ]; then mv "$plan" "$PLAN"; fi
    echo "$(date) updated sections in $changed accounts" >> "$LOG"
  else
    echo "$(date) sections not synced; the app's config was left as it was" >> "$LOG"
  fi
  rm -f "$config" "$plan"
}

pending() { osascript -l JavaScript "$SECTIONS_JS" "$APP" "$PLAN" pending; }

mark_done() { # <scope>
  local plan; plan=$(mktemp "$STATE/.sections.XXXXXX") || return 1
  osascript -l JavaScript "$SECTIONS_JS" "$APP" "$PLAN" done "$plan" "$1" >/dev/null && [ -s "$plan" ] && mv "$plan" "$PLAN" &&
    echo "$(date) sidebar sections in place for ${1%%-*}" >> "$LOG"
  rm -f "$plan"
}

status() {
  local n=0 missing=0 all
  all=$(dirs | while IFS= read -r d; do ls "$d" | grep '^local_.*\.json$'; done | sort -u)
  local total=$(printf '%s\n' "$all" | grep -c . )
  while IFS= read -r d; do
    n=$((n+1))
    have=$(ls "$d" | grep -c '^local_.*\.json$')
    missing=$((missing + total - have))
  done < <(dirs)
  echo "$n $missing $total $(sections status 2>/dev/null || echo 0)"
}

sync_now() {
  mkdir -p "$STATE/backups"
  local ts; ts=$(date +%Y%m%d-%H%M%S)
  local keep=(claude-code-sessions)
  [ -f "$CONFIG" ] && keep+=(claude_desktop_config.json)
  if ! tar -czf "$STATE/backups/claude-code-sessions-$ts.tgz" -C "$APP" "${keep[@]}"; then
    echo "$(date) backup failed; nothing synced" >> "$LOG"
    return 1
  fi
  ls -t "$STATE"/backups/*.tgz | tail -n +6 | while IFS= read -r old; do rm -f "$old"; done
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
  if app_running; then
    echo "$(date) Claude is open; sections not synced" >> "$LOG"
  else
    sync_sections
  fi
}

app_running() {
  [ "$(osascript -e 'application id "com.anthropic.claudefordesktop" is running' 2>/dev/null)" = true ]
}

restart_job() {
  sleep 2
  osascript -e 'tell application id "com.anthropic.claudefordesktop" to quit' >/dev/null 2>&1
  for i in $(seq 1 60); do app_running || break; sleep 0.5; done
  if app_running; then echo "$(date) Claude did not quit; copying sessions only" >> "$LOG"; fi
  sleep 1
  sync_now
  open -b com.anthropic.claudefordesktop
}

case "${1:-}" in
  status) status ;;
  sync) sync_now ;;
  pending) pending ;;
  done) mark_done "$2" ;;
  restart)
    mkdir -p "$(dirname "$LOG")"
    # New session + background so quitting Claude does not kill this job
    /usr/bin/perl -MPOSIX -e 'exit if fork; POSIX::setsid(); exec @ARGV' /bin/bash "$0" _job </dev/null >>"$LOG" 2>&1
    echo started ;;
  _job) restart_job ;;
  *) echo "usage: $0 status|sync|restart" >&2; exit 2 ;;
esac
