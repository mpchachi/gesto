# GOAL — Gesto

App de macOS para controlar el Mac con gestos de la mano por webcam, con nivel de
producción tipo Goldfish. Mac primero. Tauri + MediaPipe Hands, todo en local.

Validación (sin Mac físico): CI en runner macOS, tests del motor con grabaciones
de landmarks y capturas de la interfaz web.

Leyenda: `[x]` hecho y verificado · `[ ]` pendiente. Cada punto indica **cómo** se verificó.

## Gestos
- [ ] 1. Pellizco → dictar (transcripción local, inserción en el campo activo vía Accesibilidad, sin texto residual, respeta Cmd+Z)
- [ ] 2. Pulgar arriba → Return · deslizar → pestaña (Cmd+Shift+[ / ]) · mano abierta → Space / Mission Control
- [ ] 3. Motor probado con grabaciones de landmarks: <5% falsos positivos, latencia <150 ms medida en tests

## Experiencia Mac nativa
- [ ] 4. App de barra de menús sin Dock, icono con estados (inactiva / mano / dictando)
- [ ] 5. Overlay tipo notch con vibrancy, SF Symbols, animaciones con muelle, claro/oscuro y color de acento
- [ ] 6. Onboarding <60 s: Cámara, Accesibilidad, Micrófono (enlaces directos a Ajustes), calibración, primer dictado
- [ ] 7. Ajustes nativos: sensibilidad por gesto, on/off por gesto, atajo global de pausa, abrir al iniciar sesión, apps excluidas
- [ ] 8. Pausa automática con pantalla bloqueada / tapa cerrada, LED solo activo en uso, indicador "vídeo 100% local"
- [ ] 9. Bajo consumo: <5% CPU en reposo, baja frecuencia de frames sin mano

## Distribución
- [ ] 10. Binario universal (arm64 + x86_64) y .dmg con fondo arrastrar-a-Aplicaciones, en GitHub Actions → Releases
- [ ] 11. Instalación en una línea (curl | sh), Homebrew cask, updater preparado, firma ad-hoc, notarización preparada

## Pulido
- [ ] 12. Revisión de cada pantalla con capturas y correcciones
- [ ] 13. Landing en GitHub Pages estilo Goldfish + README con GIF de demo
- [ ] 14. CI de macOS pasa sin errores ni avisos
