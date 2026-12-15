#!/usr/bin/env bash
# End-to-end check of the native helper against a real AppKit app on a real Mac:
#   • dictated text is inserted as a single paste; one ⌘Z removes it all
#   • the user's clipboard is restored afterwards
#   • Return (thumbs up) reaches the frontmost app
#   • ⌘⇧] / ⌘⇧[ (two-finger swipe) trigger "Show Next/Previous Tab"
#   • the pinch holds / taps Fn for the user's dictation tool
set -euo pipefail
HELPER="${1:?path to gesto-helper}"
TARGET="${2:?path to target app binary}"
STATE=/tmp/gesto-target.json
PASS=0
FAIL=0
ok() { echo "✅ $1"; PASS=$((PASS + 1)); }
ko() { echo "❌ $1"; FAIL=$((FAIL + 1)); }
field() { python3 -c "import json,sys; print(json.load(open('$STATE'))['$1'])"; }

rm -f "$STATE"
"$TARGET" &
TPID=$!
for i in $(seq 1 20); do [ -f "$STATE" ] && break; sleep 0.5; done
sleep 1

mkfifo /tmp/gesto-in
"$HELPER" < /tmp/gesto-in > /tmp/gesto-out 2>/tmp/gesto-err &
HPID=$!
exec 3>/tmp/gesto-in
send() { echo "$1" >&3; sleep "${2:-1}"; }
trap 'exec 3>&-; kill $HPID $TPID 2>/dev/null || true' EXIT
sleep 1
grep -q '"event":"ready"' /tmp/gesto-out && ok "helper listo" || ko "helper listo"
grep -o '"accessibility":"[a-zA-Z]*"' /tmp/gesto-out | head -1 || true
send '{"id":1,"cmd":"frontmostApp"}' 1
grep '"id":1,' /tmp/gesto-out | cut -c1-160 || true

# insertion + clipboard restore
printf 'ORIGINAL-CLIPBOARD' | pbcopy
send '{"id":10,"cmd":"insertText","text":"Hola desde Gesto"}' 1.5
TEXT=$(field text)
[ "$TEXT" = "Hola desde Gesto" ] && ok "texto insertado en una app nativa: '$TEXT'" || ko "texto insertado (obtenido: '$TEXT')"
CLIP=$(pbpaste)
[ "$CLIP" = "ORIGINAL-CLIPBOARD" ] && ok "portapapeles del usuario restaurado" || ko "portapapeles restaurado (obtenido: '$CLIP')"

# Return
send '{"id":11,"cmd":"key","combo":"return"}' 1
send '{"id":12,"cmd":"insertText","text":"segunda línea con acentos ñ"}' 1.5
TEXT=$(field text)
case "$TEXT" in
  $'Hola desde Gesto\nsegunda línea con acentos ñ') ok "Return llega a la app activa y el texto Unicode se inserta intacto" ;;
  *) ko "Return + Unicode (obtenido: '$TEXT')" ;;
esac

# single undo removes exactly the last dictation (two dictations in a row)
send '{"id":13,"cmd":"insertText","text":" y un tercer dictado bastante largo"}' 1.5
send '{"id":14,"cmd":"key","combo":"cmd+z"}' 1
TEXT=$(field text)
[ "$TEXT" = $'Hola desde Gesto\nsegunda línea con acentos ñ' ] && ok "un solo ⌘Z deshace el último dictado entero (y nada más)" || ko "⌘Z (obtenido: '$TEXT')"

# tabs
send '{"id":20,"cmd":"key","combo":"cmd+shift+]"}' 1
[ "$(field nextTab)" = "1" ] && ok "⌘⇧] llega como «Mostrar pestaña siguiente»" || ko "⌘⇧] (nextTab=$(field nextTab))"
send '{"id":21,"cmd":"key","combo":"cmd+shift+["}' 1
[ "$(field prevTab)" = "1" ] && ok "⌘⇧[ llega como «Mostrar pestaña anterior»" || ko "⌘⇧[ (prevTab=$(field prevTab))"

# Fn: what a pinch sends to the user's dictation tool
send '{"id":30,"cmd":"fn","down":true}' 0.6
send '{"id":31,"cmd":"fn","down":false}' 0.6
[ "$(field fnDown)" = "1" ] && [ "$(field fnUp)" = "1" ] && ok "pellizco mantenido: Fn llega pulsada y luego suelta" || ko "Fn mantener (down=$(field fnDown) up=$(field fnUp))"
send '{"id":32,"cmd":"fnTap"}' 0.8
[ "$(field fnDown)" = "2" ] && [ "$(field fnUp)" = "2" ] && ok "pellizco en modo pulsar: un toque de Fn" || ko "Fn toque (down=$(field fnDown) up=$(field fnUp))"

# Pointer: move the real cursor onto the button and click it (point + OK)
BX=$(field buttonX); BY=$(field buttonY)
send "{\"id\":40,\"cmd\":\"mouseMove\",\"x\":$BX,\"y\":$BY}" 0.6
send '{"id":41,"cmd":"click"}' 0.8
[ "$(field clicks)" = "1" ] && ok "apuntar + OK: el cursor llega al botón y el clic se registra" || ko "puntero/clic (clicks=$(field clicks), botón en $BX,$BY)"

echo
echo "Respuestas del helper:"
grep -E '"id":1[0-4],|"id":2[01],' /tmp/gesto-out | cut -c1-220 || true
[ -s /tmp/gesto-err ] && { echo "stderr:"; cat /tmp/gesto-err; }

if [ -n "${GITHUB_STEP_SUMMARY:-}" ]; then
  echo "### Acciones reales en macOS: $PASS correctas, $FAIL fallidas" >> "$GITHUB_STEP_SUMMARY"
fi
echo "$PASS passed, $FAIL failed"
[ "$FAIL" -eq 0 ]
