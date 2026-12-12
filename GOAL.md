# GOAL — Gesto, fase 2: una marca al nivel de Wispr Flow y Goldfish

Gesto ya funciona (fase 1, abajo). Ahora tiene que **parecer** un producto de primera:
que alguien que vea el vídeo en X, la web o la app abierta piense "esto lo ha hecho un
equipo como el de Wispr Flow o Goldfish", no "un proyecto de fin de semana".

Referencias (vistas en el navegador, no copiadas): **Wispr Flow** — fondo crema, serif
editorial con cursiva expresiva ("Don't type, *just speak.*"), paleta propia (verde
profundo + lila), píldoras redondeadas, texto que fluye animado, tono cálido y humano.
**Goldfish** — blanco limpio, serif con acento naranja en cursiva, mascota con glow,
mockup del producto en contexto, botones negros sólidos, bloque final de color.

Validación: capturas de cada pieza (web en escritorio y móvil, app en claro y oscuro,
isla, icono, .dmg), comparadas lado a lado con las referencias; CI en verde.

## Identidad
- [ ] 1. **Concepto de marca escrito** (`brand/BRAND.md`): qué es Gesto en una frase, personalidad, voz y tono (botones, errores, onboarding), qué NO es.
- [ ] 2. **Logotipo y símbolo** propios y memorables (no el "›·" actual): versiones color, monocromo y sobre oscuro; legible a 16 px (barra de menús) y a 1024 px (icono).
- [ ] 3. **Paleta y tipografía propias**: un color de marca inconfundible + neutros cálidos + un acento; pareja tipográfica display + texto; tokens compartidos por app, web y assets.
- [ ] 4. **Icono de app** de nivel App Store (capas, luz, profundidad; legible en Dock y Launchpad), coherente con el símbolo.
- [ ] 5. **Elemento gráfico firma** (como el pez de Goldfish o la línea de texto de Wispr Flow) que haga reconocible a Gesto de un vistazo, animado.

## Producto
- [ ] 6. **App con la nueva marca**: onboarding, ajustes, isla y menú de la barra con los tokens nuevos; microcopy con la voz de la marca; claro y oscuro impecables.
- [ ] 7. **Isla con personalidad**: animaciones de estado propias (mano detectada, Fn pulsada, enviado, pestaña), no genéricas.
- [ ] 8. **Sonidos de marca** coherentes y discretos (o ninguno, justificado).

## Lanzamiento
- [ ] 9. **Web nueva** a la altura de las referencias: hero con frase memorable, demo en contexto (pellizco → Fn → tu app de dictado escribe), "funciona con tu app de dictado", privacidad, FAQ, CTA final; impecable en móvil.
- [ ] 10. **Kit de lanzamiento**: tarjeta social, GIF/vídeo de 15 s para X con la historia (texto sobre Harvard a confirmar por el autor), capturas para README y Product Hunt.
- [ ] 11. **README y .dmg** con la nueva marca.
- [ ] 12. **Revisión final lado a lado** con Wispr Flow y Goldfish, con la lista de diferencias corregidas.

---

## Fase 1 — completada y verificada

Evidencia en CI y en Macs reales de GitHub (Apple M1):

- **Gestos**: pellizco → **mantiene Fn** para la app de dictado del usuario (Wispr Flow, Superwhisper, Dictado de macOS); modo "pulsar": un toque de Fn. Pulgar → Return. Dos dedos → ⌘⇧] / ⌘⇧[. Mano abierta → escritorios / Mission Control. *E2E en Mac real: 9/9* (Fn mantenida y en toque, Return, pestañas, inserción, ⌘Z, portapapeles).
- **Motor**: 0,5 % falsos positivos, 98 % aciertos, latencia p95 ≤ 133 ms en 24 min de grabaciones; validado además con landmarks de MediaPipe sobre fotos reales de manos (38 tests).
- **Consumo** medido en Apple M1: reposo ≈ 0 %, alguien delante sin mano 1,9 % (el workflow falla si supera el 5 %).
- **App nativa**: barra de menús sin Dock, icono con estados, isla tipo notch con vibrancy y SF Symbols, onboarding < 60 s, ajustes, pausa automática, apps excluidas; solo 2 permisos (Cámara y Accesibilidad), nunca usa el micrófono.
- **Distribución**: binario universal y .dmg en Releases, updater firmado, notarización preparada. *E2E en Mac real*: `install.sh` y Homebrew instalan sin cuarentena, la app arranca y lanza su helper, desinstalación limpia.
- **CI** de macOS sin errores ni avisos propios. Landing en https://mpchachi.github.io/gesto/.
