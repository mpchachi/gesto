#!/bin/sh
# Gesto — install the latest build in one command (works while the repository is private).
#
#   gh api repos/mpchachi/gesto/contents/scripts/update.sh -H "Accept: application/vnd.github.raw" | sh
#
# Takes the newest successful CI build of main, closes Gesto, installs it in /Applications
# and opens it again. Uses your own GitHub CLI login; nothing else is touched.
set -eu
REPO="mpchachi/gesto"

say() { printf '\033[1m%s\033[0m\n' "$1"; }
dim() { printf '\033[2m%s\033[0m\n' "$1"; }
fail() { printf '\033[31m✗ %s\033[0m\n' "$1" >&2; exit 1; }

command -v gh >/dev/null 2>&1 || fail "Necesitas GitHub CLI: brew install gh && gh auth login"
gh auth status >/dev/null 2>&1 || fail "Inicia sesión primero: gh auth login"

RUN=$(gh run list -R "$REPO" --workflow CI --branch main --status success --limit 1 --json databaseId,headSha \
  --jq '.[0] | "\(.databaseId) \(.headSha[0:7])"')
[ -n "$RUN" ] || fail "No hay ninguna build correcta todavía"
ID=${RUN% *}
SHA=${RUN#* }

TMP=$(mktemp -d)
MNT=""
cleanup() {
  [ -n "$MNT" ] && hdiutil detach "$MNT" -quiet >/dev/null 2>&1 || true
  rm -rf "$TMP"
}
trap cleanup EXIT INT TERM

say "Actualizando Gesto a la versión $SHA…"
gh run download "$ID" -R "$REPO" -n Gesto-dmg -D "$TMP" || fail "No se pudo descargar la build"
DMG=$(ls "$TMP"/*.dmg 2>/dev/null | head -n1)
[ -n "$DMG" ] || fail "La build no contiene el .dmg"
MNT=$(hdiutil attach -nobrowse -readonly -noautoopen "$DMG" | awk -F'\t' '/\/Volumes\//{print $NF}' | tail -n1)
[ -d "$MNT/Gesto.app" ] || fail "El .dmg no contiene Gesto.app"

if pgrep -x gesto >/dev/null 2>&1; then
  dim "Cerrando Gesto"
  osascript -e 'quit app "Gesto"' >/dev/null 2>&1 || pkill -x gesto || true
  sleep 1
fi
rm -rf /Applications/Gesto.app
ditto "$MNT/Gesto.app" /Applications/Gesto.app
xattr -dr com.apple.quarantine /Applications/Gesto.app 2>/dev/null || true

if codesign -dv /Applications/Gesto.app 2>&1 | grep -q "Authority=Gesto Self-Signed"; then
  dim "Firma estable: tus permisos (Cámara, Accesibilidad) se conservan."
else
  dim "Firma ad-hoc: si los gestos dejan de responder, vuelve a activar Gesto en Accesibilidad."
fi
open /Applications/Gesto.app
say "✓ Gesto actualizado ($SHA)"
