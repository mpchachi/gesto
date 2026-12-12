#!/bin/sh
# Gesto installer — https://github.com/mpchachi/gesto
#
#   curl -fsSL https://raw.githubusercontent.com/mpchachi/gesto/main/install.sh | sh
#
# Downloads the latest universal .dmg from GitHub Releases, verifies its SHA-256,
# copies Gesto.app to /Applications and opens it. Nothing else is touched.
set -eu

REPO="mpchachi/gesto"
BASE="${GESTO_BASE_URL:-https://github.com/${REPO}/releases/latest/download}"
DMG_NAME="Gesto_universal.dmg"
APP_NAME="Gesto.app"
DEST="/Applications"

bold() { printf '\033[1m%s\033[0m\n' "$1"; }
dim() { printf '\033[2m%s\033[0m\n' "$1"; }
fail() { printf '\033[31m✗ %s\033[0m\n' "$1" >&2; exit 1; }

[ "$(uname -s)" = "Darwin" ] || fail "Gesto es una app de macOS."
major=$(sw_vers -productVersion | cut -d. -f1)
[ "$major" -ge 12 ] || fail "Gesto necesita macOS 12 o posterior."

TMP=$(mktemp -d)
MOUNT=""
cleanup() {
  [ -n "$MOUNT" ] && hdiutil detach "$MOUNT" -quiet >/dev/null 2>&1 || true
  rm -rf "$TMP"
}
trap cleanup EXIT INT TERM

bold "Instalando Gesto…"
dim "Descargando la última versión"
if ! curl -fL --progress-bar "${BASE}/${DMG_NAME}" -o "${TMP}/${DMG_NAME}" 2>/dev/null; then
  # Private repository (or no network to github.com/releases): fall back to the GitHub CLI,
  # which uses your own login.
  if command -v gh >/dev/null 2>&1 && gh auth status >/dev/null 2>&1; then
    dim "Descargando con GitHub CLI"
    gh release download --repo "$REPO" --pattern "${DMG_NAME}" --pattern "${DMG_NAME}.sha256" --dir "$TMP" --clobber || fail "No se pudo descargar ${DMG_NAME}"
    cp "${TMP}/${DMG_NAME}.sha256" "${TMP}/sum" 2>/dev/null || true
  else
    fail "No se pudo descargar ${DMG_NAME}"
  fi
fi

if [ -s "${TMP}/sum" ] || curl -fsSL "${BASE}/${DMG_NAME}.sha256" -o "${TMP}/sum" 2>/dev/null; then
  expected=$(cut -d' ' -f1 < "${TMP}/sum")
  actual=$(shasum -a 256 "${TMP}/${DMG_NAME}" | cut -d' ' -f1)
  [ "$expected" = "$actual" ] || fail "La suma SHA-256 no coincide; descarga corrupta."
  dim "Verificado (sha256 ${actual%"${actual#????????????}"}…)"
fi

MOUNT=$(hdiutil attach -nobrowse -readonly -noautoopen "${TMP}/${DMG_NAME}" | awk -F'\t' '/\/Volumes\//{print $NF}' | tail -n1)
[ -d "${MOUNT}/${APP_NAME}" ] || fail "El .dmg no contiene ${APP_NAME}"

if pgrep -x gesto >/dev/null 2>&1; then
  dim "Cerrando la versión anterior"
  osascript -e 'quit app "Gesto"' >/dev/null 2>&1 || pkill -x gesto || true
  sleep 1
fi

if [ -w "$DEST" ]; then
  rm -rf "${DEST:?}/${APP_NAME}"
  ditto "${MOUNT}/${APP_NAME}" "${DEST}/${APP_NAME}"
else
  dim "Se necesita tu contraseña para copiar a ${DEST}"
  sudo rm -rf "${DEST:?}/${APP_NAME}"
  sudo ditto "${MOUNT}/${APP_NAME}" "${DEST}/${APP_NAME}"
fi

# Downloaded with curl, so there is no quarantine flag; clear it anyway in case of a
# previous manual install, so Gatekeeper does not block the ad-hoc signed build.
xattr -dr com.apple.quarantine "${DEST}/${APP_NAME}" 2>/dev/null || true

bold "✓ Gesto está en ${DEST}"
[ -n "${GESTO_NO_OPEN:-}" ] || open "${DEST}/${APP_NAME}"
dim "Busca el icono de Gesto en la barra de menús."
