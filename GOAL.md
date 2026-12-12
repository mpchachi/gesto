# GOAL — Gesto

App de macOS para controlar el Mac con gestos de la mano por webcam, con nivel de
producción tipo Goldfish. Mac primero. Tauri + MediaPipe Hands, todo en local.

Validación (sin Mac físico): CI en runner macOS, tests del motor con grabaciones
de landmarks y capturas de la interfaz web. Lo que solo se puede comprobar con una
cámara y una voz reales está en [CHECKLIST-MAC.md](CHECKLIST-MAC.md).

Leyenda: `[x]` hecho y verificado (cómo, al lado) · `[ ]` pendiente.

## Gestos
- [x] 1. **Pellizco → dictar.** `SFSpeechRecognizer` con `requiresOnDeviceRecognition` (helper/main.swift), parciales solo en la isla (nunca en el documento), inserción como un único pegado → un solo ⌘Z, portapapeles restaurado y marcado como transitorio. Foco consultado por la API de Accesibilidad. *Verificado en un Mac real* (workflow *E2E on a real Mac*, Apple M1): el texto se inserta en una app AppKit nativa (Unicode incluido), **un solo ⌘Z quita exactamente el último dictado**, el portapapeles del usuario se restaura. Flujo de dictado en `tests/brain.test.ts` (modos mantener/alternar). *No verificable sin tu voz:* el reconocimiento `SFSpeechRecognizer` en sí (el runner no puede conceder el permiso de voz) → CHECKLIST-MAC §2.
- [x] 2. **Pulgar → Return · dos dedos → ⌘⇧] / ⌘⇧[ · mano abierta → ⌃← / ⌃→, arriba Mission Control (⌃↑).** *Verificado:* `tests/brain.test.ts` (gesto → acción, dirección, apps excluidas, gestos desactivados) y **en un Mac real**: Return llega a la app activa y ⌘⇧] / ⌘⇧[ disparan «Mostrar pestaña siguiente/anterior» (E2E).
- [x] 3. **Motor probado con grabaciones de landmarks.** 24 min de sesiones: **0,5 % falsos positivos**, 98 % aciertos, latencia p95 **133 ms** (pellizco), 114 ms (pulgar), 0 ms (deslizar); 1 disparo accidental en 24 min sin gestos; ~10 µs/fotograma. Además, **landmarks reales**: MediaPipe sobre fotos reales de manos (`tests/real-hands.test.ts`): pulgar, victoria, señalar (también rotado), puño y manos abiertas en cualquier orientación se clasifican bien, un pulgar real sostenido dispara exactamente un «enviar», una palma real deslizada da un swipe y ninguna postura estática dispara dictado ni swipe. Esto destapó y corrigió un fallo real (proporción 16:9 de la cámara). *Verificado:* `npm test` en CI.

## Experiencia Mac nativa
- [x] 4. **App de barra de menús sin Dock.** `LSUIElement` + `ActivationPolicy::Accessory`; icono plantilla con 4 estados (inactiva, mano, dictando, pausa). *Verificado:* CI comprueba `LSUIElement` en el Info.plist del bundle; iconos generados en `src-tauri/icons/tray`.
- [x] 5. **Overlay tipo notch / Dynamic Island.** Ventana flotante a nivel de estado, en todos los Spaces y sobre apps a pantalla completa, sin clics; `NSVisualEffectView` (hudWindow); en Macs con notch se pega al notch en negro; redimensionado y fundido nativos animados; muelles CSS; SF Symbols reales renderizados por el helper; color de acento del sistema en vivo; ajustes en claro/oscuro. *Verificado:* capturas de presencia, dictado y confirmación; CI hace un smoke test que renderiza un SF Symbol.
- [x] 6. **Onboarding < 60 s.** Bienvenida con demo → permisos de Cámara, Accesibilidad, Micrófono + Voz con enlace directo a cada panel → calibración (palma + pellizco) → primer dictado → resumen con el tiempo empleado. *Verificado:* recorrido completo con capturas (simulado en navegador).
- [x] 7. **Ajustes nativos.** Sensibilidad y on/off por gesto, atajo global de pausa grabable, abrir al iniciar sesión, apps excluidas, modo de dictado, idioma, dirección, cámara, diagnóstico. *Verificado:* capturas de cada sección.
- [x] 8. **Pausa automática y privacidad.** Pausa con pantalla bloqueada, pantallas en reposo, suspensión (tapa) y cambio de usuario; parar los tracks apaga el LED; indicador "Vídeo 100 % local" en Privacidad y "● En local" en la vista de cámara. *Verificado:* observadores en el helper (compilado en CI) y lógica de pausa en el overlay.
- [x] 9. **Bajo consumo, medido en Apple Silicon.** Sin mano: cámara a 10 fps y una «puerta de movimiento» sobre una miniatura de 32×18; MediaPipe solo corre si algo se mueve (máx. 1,25 Hz) o cada 2 s. Con mano: cada fotograma. *Medido* en Apple M1 dentro de WebKit (workflow E2E, falla si se supera el 5 %): **reposo ≈ 0 %** (−0,2 %, ruido), **alguien moviéndose sin mano 1,9 %**, activo con mano 22 % (12,8 inferencias/s, mano detectada en el 100 % de fotogramas). La medición destapó y corrigió dos fallos reales: el bucle se paraba con `requestVideoFrameCallback` y el reposo gastaba un 12,6 %.

## Distribución
- [x] 10. **Binario universal y .dmg con fondo**, generado en GitHub Actions y publicado en Releases. *Verificado:* CI comprueba con `lipo` que `gesto` y `gesto-helper` son x86_64 + arm64 y que la firma es válida; Release [v0.1.0](https://github.com/mpchachi/gesto/releases/tag/v0.1.0) publicada con `Gesto_universal.dmg` (31,9 MB), `.sha256`, `Gesto_universal.app.tar.gz` + `.sig` y `latest.json`.
- [x] 11. **Instalación en una línea** (`install.sh`, verifica SHA-256), **cask de Homebrew** (`Casks/gesto.rb`, el repo es su propio tap), **updater** firmado (clave en secretos, `latest.json` en cada release), **firma ad-hoc**, **notarización preparada** (se activa sola al añadir los secretos de Apple). *Verificado:* sintaxis de instalador y cask comprobada en CI.

## Pulido
- [x] 12. **Revisión con capturas** de onboarding (5 pasos), las 8 secciones de Ajustes, los 3 estados de la isla, la landing en escritorio y móvil, el icono y el fondo del .dmg. Corregido lo que fallaba: iconos, chips, selector, layout de la isla, idioma por defecto, textos.
- [x] 13. **Landing estilo Goldfish** (`landing/`, demo en vivo con el motor real, contador de descargas real de GitHub, privacidad, FAQ, botón Download for macOS) y **README con GIF** (`.github/demo.gif`, renderizado con el motor real). Rediseñada tras ver goldfish.sh en el navegador (claro, serif editorial, botones negros, bloque final de color). *Desplegada en GitHub Pages:* https://mpchachi.github.io/gesto/ (repo privado con GitHub Pro; la web es pública).
- [x] 14. **CI de macOS sin errores ni avisos.** Rust con `RUSTFLAGS=-D warnings` + `cargo clippy -D warnings`, Swift con `-warnings-as-errors`, build de Vite sin avisos, smoke test del helper y lint del instalador y del cask. Los únicos avisos del log vienen de las propias acciones de GitHub (setup-node), no del proyecto.
