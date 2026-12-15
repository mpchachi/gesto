<p align="center">
  <img src="src-tauri/icons/128x128@2x.png" width="96" alt="Gesto" />
</p>

<h1 align="center">Gesto</h1>
<p align="center"><b>Controla tu Mac con la mano.</b><br/>Pellizca para dictar · 👍 para enviar · desliza para cambiar de pestaña.</p>

<p align="center">
  <a href="https://github.com/mpchachi/gesto/releases/latest/download/Gesto_universal.dmg"><b>Descargar para macOS</b></a> ·
  <a href="https://mpchachi.github.io/gesto/">Web</a> ·
  <a href="#cómo-funciona">Cómo funciona</a>
</p>

<p align="center"><img src=".github/demo.gif" width="720" alt="Demo: pellizco para dictar, pulgar arriba para enviar, deslizar para cambiar de pestaña" /></p>

---

## Instalar

```sh
curl -fsSL https://raw.githubusercontent.com/mpchachi/gesto/main/install.sh | sh
```

o con Homebrew:

```sh
brew tap mpchachi/gesto https://github.com/mpchachi/gesto
brew install --cask gesto
```

o descarga [`Gesto_universal.dmg`](https://github.com/mpchachi/gesto/releases/latest/download/Gesto_universal.dmg) y arrastra Gesto a Aplicaciones. macOS 12 o posterior, Apple Silicon e Intel.

> Las primeras versiones están firmadas ad-hoc (sin certificado de Apple). Con `curl` o Homebrew no verás ningún aviso; si abres el `.dmg` a mano, la primera vez haz clic derecho › **Abrir**.

### Actualizar a la última build (mientras el repo sea privado)

```sh
gh api repos/mpchachi/gesto/contents/scripts/update.sh -H "Accept: application/vnd.github.raw" | sh
```

## Gestos

| Gesto | Acción | Atajo que envía |
|---|---|---|
| 🤏 **Pellizca** (mantén) | Dictar con **tu** app (Wispr Flow, Superwhisper, Dictado de macOS) | mantiene Fn / 🌐 |
| 👍 **Pulgar arriba** | Enviar | `Return` |
| 🖐️ **Mano abierta** y desliza ← → | Escritorio siguiente / anterior | `⌃→` / `⌃←` |
| 🖐️ **Mano abierta** hacia arriba | Mission Control | `⌃↑` |
| 🤟 **Tres dedos** arriba / abajo / lados | Mission Control / ventanas de la app / escritorios | `⌃↑` / `⌃↓` / `⌃←→` |
| ☝️ **Apunta** y 👌 | el cursor sigue al índice; el OK hace clic | ratón |

Todo es configurable: sensibilidad por gesto, activar o desactivar cada uno, dirección natural o clásica, modo de dictado *mantener* o *alternar*, apps excluidas y atajo global de pausa (`⌥⌘G`).

## Privacidad

- **El vídeo nunca sale de tu Mac.** Cada fotograma se analiza en memoria con MediaPipe Hands (modelo y WASM incluidos en la app) y se descarta.
- **Nunca usa el micrófono**: el pellizco solo pulsa Fn; el dictado lo hace la app que tú elijas.
- **Sin servidor, sin cuentas, sin analíticas.** Solo se conecta a GitHub cuando tú buscas actualizaciones.
- **La cámara se apaga sola** al pausar, bloquear la pantalla, cerrar la tapa o suspender el Mac.

## Cómo funciona

```
Cámara ─▶ MediaPipe Hands (WebView, GPU) ─▶ 21 puntos por fotograma
        ─▶ Motor de gestos (TypeScript, determinista) ─▶ eventos
        ─▶ Helper nativo (Swift): dictado, Accesibilidad, atajos, permisos
```

| Pieza | Dónde | Qué hace |
|---|---|---|
| Motor de gestos | [`src/engine`](src/engine) | Filtro One-Euro con corte compartido, features invariantes a escala, máquinas de estado con histéresis. Puro y determinista. |
| Overlay "isla" | [`src/overlay`](src/overlay) | Isla tipo notch / Dynamic Island: presencia, dictado en vivo, confirmaciones. |
| Ajustes y onboarding | [`src/app`](src/app) | Ajustes estilo Ajustes del Sistema, onboarding de < 60 s, práctica y diagnóstico. |
| Shell | [`src-tauri`](src-tauri) | App de barra de menús (sin Dock), icono con estados, ventana flotante sobre todos los escritorios. |
| Helper nativo | [`helper/main.swift`](helper/main.swift) | `SFSpeechRecognizer` en el dispositivo, inserción por pegado con restauración del portapapeles, `CGEvent`, permisos TCC, SF Symbols, bloqueo/suspensión. |

### Fiabilidad, medida

El motor se valida en cada commit contra 24 minutos de grabaciones de landmarks (movimiento cotidiano delante del portátil + gestos deliberados, con ruido y pérdidas de tracking):

| Métrica | Resultado | Objetivo |
|---|---|---|
| Falsos positivos (sobre eventos emitidos) | **0,5 %** | < 5 % |
| Disparos accidentales sin gestos | **1 en 24 min** | — |
| Aciertos | **98 %** | > 90 % |
| Latencia p95 (gesto completo → acción) | **133 ms** pellizco · **114 ms** pulgar · **0 ms** deslizar | < 150 ms |
| Coste del motor | **~10 µs / fotograma** | — |

```sh
npm test
```

Las grabaciones de 24 min son sintéticas (un modelo cinemático de la mano con ruido de tracker); además, `tests/real-hands.test.ts` usa landmarks de MediaPipe sobre **fotos reales** de manos. En **Ajustes › Diagnóstico › Grabar 10 s** puedes copiar una grabación real (solo coordenadas, sin imagen) y añadirla a `tests/fixtures` en un issue o PR.

### Consumo (medido en Apple M1)

Sin mano a la vista, la cámara baja a 10 fps y una puerta de movimiento (miniatura de 32×18) decide si merece la pena ejecutar el modelo. El workflow *E2E on a real Mac* lo mide en WebKit:

| Situación | CPU que añade Gesto |
|---|---|
| Nadie delante | **≈ 0 %** |
| Alguien delante, sin mano | **1,9 %** |
| Mano a la vista (seguimiento completo) | 22 % (12,8 fps en un M1 virtualizado) |

El mismo workflow comprueba en una app AppKit real que el texto se inserta, que un ⌘Z lo deshace entero, que el portapapeles se restaura y que Return y ⌘⇧] / ⌘⇧[ llegan a la app activa.

## Desarrollo

```sh
npm install
npm run setup            # descarga el modelo de MediaPipe y copia el WASM
bash scripts/build-helper.sh   # (macOS) helper Swift universal
npm run tauri dev
```

Sin Mac también puedes trabajar en la interfaz: `npm run dev` abre las ventanas en el navegador con un puente simulado y una mano sintética.

| Script | |
|---|---|
| `npm test` | Tests del motor (latencia, falsos positivos, aciertos) |
| `npm run assets` | Regenera iconos, iconos de la barra de menús, fondo del .dmg y tarjeta social |
| `npm run demo-gif` | Regenera `.github/demo.gif` con el motor real |
| `npm run landing:dev` | Web (GitHub Pages) |

### Publicar una versión

```sh
git tag v0.1.0 && git push --tags
```

GitHub Actions compila el binario universal, crea el `.dmg` con fondo de instalación, firma el paquete del actualizador y publica todo en Releases junto con `latest.json`.

**Notarización** (opcional, cuando tengas la cuenta de desarrollador de Apple): añade los secretos `APPLE_CERTIFICATE`, `APPLE_CERTIFICATE_PASSWORD`, `APPLE_SIGNING_IDENTITY`, `APPLE_ID`, `APPLE_PASSWORD` y `APPLE_TEAM_ID`. El workflow de release los detecta y firma con Developer ID + notariza automáticamente.

## Licencia

MIT. El modelo de MediaPipe Hands es de Google, bajo Apache 2.0.
