#!/usr/bin/env bash
# End-to-end check of the native helper against real macOS apps:
#   • text insertion into TextEdit as a single paste, one ⌘Z removes it all
#   • the user's clipboard is restored afterwards
#   • Return (thumbs up) reaches the frontmost app
#   • ⌘⇧] / ⌘⇧[ (two-finger swipe) switch Safari tabs
set -euo pipefail
HELPER="${1:?path to gesto-helper}"
PASS=0
FAIL=0
ok() { echo "✅ $1"; PASS=$((PASS + 1)); }
ko() { echo "❌ $1"; FAIL=$((FAIL + 1)); }

# Long-running helper wired to a FIFO, like the app does.
mkfifo /tmp/gesto-in
"$HELPER" < /tmp/gesto-in > /tmp/gesto-out 2>/tmp/gesto-err &
HPID=$!
exec 3>/tmp/gesto-in
send() { echo "$1" >&3; sleep "${2:-1}"; }
trap 'exec 3>&-; kill $HPID 2>/dev/null || true' EXIT
sleep 1
grep -q '"event":"ready"' /tmp/gesto-out && ok "helper ready" || ko "helper ready"
grep -o '"accessibility":"[a-zA-Z]*"' /tmp/gesto-out | head -1

# ── TextEdit: insertion + single undo + clipboard restore ──
printf 'ORIGINAL-CLIPBOARD' | pbcopy
osascript -e 'tell application "TextEdit" to activate' -e 'tell application "TextEdit" to make new document' >/dev/null
sleep 2
send '{"id":10,"cmd":"insertText","text":"Hola desde Gesto"}' 1.5
TEXT=$(osascript -e 'tell application "TextEdit" to get text of document 1')
[ "$TEXT" = "Hola desde Gesto" ] && ok "texto insertado en TextEdit: '$TEXT'" || ko "texto insertado (obtenido: '$TEXT')"
CLIP=$(pbpaste)
[ "$CLIP" = "ORIGINAL-CLIPBOARD" ] && ok "portapapeles restaurado" || ko "portapapeles restaurado (obtenido: '$CLIP')"

send '{"id":11,"cmd":"key","combo":"return"}' 1
send '{"id":12,"cmd":"insertText","text":"segunda línea"}' 1.5
TEXT=$(osascript -e 'tell application "TextEdit" to get text of document 1')
[ "$(printf '%s' "$TEXT" | wc -l | tr -d ' ')" -ge 1 ] && ok "Return llega a la app activa" || ko "Return (obtenido: '$TEXT')"

send '{"id":13,"cmd":"key","combo":"cmd+z"}' 1
TEXT=$(osascript -e 'tell application "TextEdit" to get text of document 1')
case "$TEXT" in
  *"segunda línea"*) ko "un ⌘Z deshace el último dictado entero (queda: '$TEXT')" ;;
  "Hola desde Gesto"*) ok "un ⌘Z deshace el último dictado entero" ;;
  *) ko "⌘Z (obtenido: '$TEXT')" ;;
esac
osascript -e 'tell application "TextEdit" to close every document saving no' -e 'tell application "TextEdit" to quit' >/dev/null 2>&1 || true

# ── Safari: tab switching ──
osascript <<'OSA' >/dev/null
tell application "Safari"
  activate
  make new document with properties {URL:"about:blank"}
  tell window 1
    make new tab with properties {URL:"about:blank"}
    make new tab with properties {URL:"about:blank"}
    set current tab to tab 1
  end tell
end tell
OSA
sleep 2
BEFORE=$(osascript -e 'tell application "Safari" to get index of current tab of window 1')
send '{"id":20,"cmd":"key","combo":"cmd+shift+]"}' 1.2
AFTER=$(osascript -e 'tell application "Safari" to get index of current tab of window 1')
[ "$AFTER" -eq $((BEFORE + 1)) ] && ok "⌘⇧] cambia a la pestaña siguiente ($BEFORE → $AFTER)" || ko "⌘⇧] ($BEFORE → $AFTER)"
send '{"id":21,"cmd":"key","combo":"cmd+shift+["}' 1.2
BACK=$(osascript -e 'tell application "Safari" to get index of current tab of window 1')
[ "$BACK" -eq "$BEFORE" ] && ok "⌘⇧[ vuelve a la anterior ($AFTER → $BACK)" || ko "⌘⇧[ ($AFTER → $BACK)"
osascript -e 'tell application "Safari" to quit' >/dev/null 2>&1 || true

echo
echo "Respuestas del helper:"
grep -E '"id":1[0-3]|"id":2[01]' /tmp/gesto-out | cut -c1-200 || true
[ -s /tmp/gesto-err ] && { echo "stderr:"; cat /tmp/gesto-err; }

if [ -n "${GITHUB_STEP_SUMMARY:-}" ]; then
  echo "### Acciones reales en macOS: $PASS correctas, $FAIL fallidas" >> "$GITHUB_STEP_SUMMARY"
fi
echo "$PASS passed, $FAIL failed"
[ "$FAIL" -eq 0 ]
