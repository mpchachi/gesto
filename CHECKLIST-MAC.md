# Checklist para probar Gesto en un Mac real

Lo que ya está verificado en Macs reales de GitHub (Apple M1): binario universal sin avisos, `.dmg` firmado ad-hoc, helper respondiendo; inserción en una app AppKit, ⌘Z único, portapapeles restaurado, Return y ⌘⇧] / ⌘⇧[; CPU del seguimiento en reposo ≈ 0 % y 1,9 % con alguien delante. El clasificador se probó con landmarks de fotos reales de manos.
Lo que **solo** se puede comprobar con tu cámara, tu voz y tu macOS está aquí. Unos 10 minutos.

## 0. Instalar (2 min)
- [ ] Descarga `Gesto_universal.dmg` del último Release (o el artefacto *Gesto-dmg* del último run de CI) y ábrelo: se ve el fondo "Instala Gesto" con la flecha hacia Aplicaciones.
- [ ] Arrastra a Aplicaciones. Primera apertura: clic derecho › **Abrir** (es ad-hoc, sin notarizar).
- [ ] **No** aparece icono en el Dock; **sí** aparece el icono de Gesto en la barra de menús.

## 1. Onboarding (objetivo < 60 s)
- [ ] Se abre la ventana de bienvenida con la demo animada a la derecha.
- [ ] Permisos: *Permitir* en Cámara muestra el diálogo de macOS. Accesibilidad abre Ajustes del Sistema › Privacidad › Accesibilidad con Gesto en la lista; al activarlo, la tarjeta cambia a "Permitido" **sola** (sin volver a pulsar).
- [ ] Micrófono y voz: aparecen los dos diálogos de macOS.
- [ ] Solo aparece el diálogo de cámara de macOS, ninguno extra de WebKit (wry concede la captura del WebView por defecto).
- [ ] Calibración: ves tu cámara (en espejo) con el esqueleto encima; se marcan "palma" y "pellizco".
- [ ] Primer dictado: pellizca, habla, suelta → el texto aparece en el cuadro. ⌘Z lo borra entero de una vez.
- [ ] La pantalla final dice "Configurado en N s" con N < 60.

## 2. Gestos en apps reales
- [ ] **Pellizco** en Notas, Mensajes, Slack y un campo de Safari: el texto se inserta donde está el cursor; el portapapeles que tenías antes sigue intacto (⌘V después).
- [ ] Mientras dictas, la isla de arriba se expande con la forma de onda y la transcripción en vivo, y **no** se escribe nada provisional en el documento.
- [ ] **Pulgar arriba** en Mensajes envía el mensaje.
- [ ] **Dos dedos + deslizar** en Safari/Chrome cambia de pestaña (izquierda = siguiente con dirección natural).
- [ ] **Mano abierta + deslizar** cambia de escritorio; hacia arriba abre Mission Control. (Requiere los atajos ⌃←/⌃→/⌃↑ activos en Ajustes › Teclado › Atajos › Mission Control, que vienen activados por defecto.)
- [ ] Saludar a la cámara, rascarte o coger el ratón **no** dispara nada.

## 3. Isla y barra de menús
- [ ] En un Mac **con notch**, la isla sale del notch en negro; sin notch, es una píldora translúcida arriba en el centro.
- [ ] Sin mano a la vista, la isla desaparece; al mostrar la mano reaparece con el anillo de pellizco.
- [ ] El icono de la barra de menús cambia: normal / mano detectada / dictando / pausa.
- [ ] Los iconos de Ajustes son SF Symbols nítidos y toman tu color de acento (cámbialo en Ajustes › Aspecto: la app lo sigue en vivo).
- [ ] Modo claro y oscuro: Ajustes se ve bien en ambos.

## 4. Pausa y privacidad
- [ ] ⌥⌘G pausa → el **LED verde de la cámara se apaga**. Otra vez → vuelve.
- [ ] Bloquea la pantalla (⌃⌘Q) → LED apagado. Desbloquea → vuelve solo.
- [ ] Cierra la tapa unos segundos y ábrela → vuelve solo.
- [ ] Apps excluidas: añade Mensajes; con Mensajes delante, ningún gesto hace nada.

## 5. Consumo (objetivo < 5 % CPU en reposo)
- [ ] Monitor de Actividad › CPU, busca "Gesto" y su "com.apple.WebKit.WebContent". Sin mano delante 1 minuto: suma < 5 % (en el M1 del CI el seguimiento añade ≈ 0 %).
- [ ] Ajustes › Diagnóstico: modo "Reposo · solo si hay movimiento" sin mano; "Activo · 30 fps" con mano; anota el tiempo de inferencia.
- [ ] Deja Gesto en reposo 10 minutos: el overlay sigue respondiendo al volver (si macOS lo hubiera "dormido", la isla tardaría en reaccionar: anótalo).

## 6. Arranque y actualizaciones
- [ ] Reinicia sesión: Gesto arranca solo (Abrir al iniciar sesión).
- [ ] Acerca de › Buscar actualizaciones → "Estás al día" (cuando el repo sea público y haya un Release).

Si algo falla, Ajustes › Diagnóstico › **Grabar 10 s** copia una grabación de landmarks (sin imagen) para reproducirlo en los tests.
