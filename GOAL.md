# GOAL — Gesto, fase 3: moverse por el Mac como con un trackpad, en el aire

La fase 2 (marca) está aparcada; lo que hay hecho de marca se queda.

## Principio
Gestos **naturales**, no posturas de examen. Se mide lo que define cada gesto (cuánto y
qué rápido se mueve la palma en el encuadre de la cámara, en qué dirección) y se tolera todo
lo demás (dedos relajados, imagen movida, la mano saliendo del encuadre). Los umbrales se
**calibran con la mano del usuario**, no con números fijos.

## Objetivos
- [x] 1. **Cambiar de escritorio con la mano abierta, fiable de verdad.** Detector nuevo:
  recorrido y velocidad de la palma (muñeca + nudillos) respecto al encuadre, sin quietud
  previa obligatoria, sin postura perfecta, funciona si la mano sale del encuadre, ignora la
  vuelta de la mano y los saludos.
  *Hecho:* detector por «trazos» (recorrido y velocidad de la palma en el encuadre, en alturas de imagen), arranque en calma (no quietud), forma hecha 0,16 s antes, tolera dedos relajados, imagen movida, huecos de tracking y salida del encuadre; rechaza saludos, la vuelta de la mano (1,5 s) y la mano que acaba de entrar. *Evidencia:* batería de 300 barridos naturales aleatorios (0,18–0,6 s, dedos relajados, mano girada, 35 % saliendo del encuadre, 3 % de fotogramas perdidos): **98,7 %** reconocidos (antes 59 %).
- [x] 2. **Gestos de trackpad con tres dedos en el aire** (índice, corazón y anular):
  arriba → Mission Control · abajo → ventanas de la app (App Exposé) · izquierda/derecha →
  escritorios. *Evidencia:* incluidos en la batería natural (arriba, abajo, lados) y en `tests/brain.test.ts` → ⌃↑ / ⌃↓ / ⌃←→.
- [x] 3. **Apuntar y seleccionar**: con el índice extendido el cursor sigue al dedo
  (suavizado, sin temblor); un 👌 (OK) mientras apuntas hace clic. Sirve para elegir una
  ventana en Mission Control o pulsar un botón grande. *Evidencia:* tests (cursor suave, sin saltos > 6 %, el OK hace un clic y no dicta; un pellizco sin apuntar sigue siendo dictado), foto real de un dedo señalando activa el puntero, y **E2E en Mac real: el cursor llega a un botón nativo y el clic se registra**.
- [x] 4. **Calibración personal** en el onboarding y en Ajustes: 3 barridos y 3 «tres dedos
  arriba» del usuario fijan sus umbrales (amplitud y velocidad reales × margen). *Hecho* en el onboarding (paso «Hola, mano»: 2 barridos) y en Ajustes › Practicar (3 barridos, «Volver a calibrar»); la calibración se aplica a todos los barridos, también los de tres dedos. *Evidencia:* test de usuario «perezoso»: 0/5 barridos reconocidos con los valores por defecto → **5/5** tras calibrar.
- [x] 5. **Sin disparos por accidente**: con movimiento normal (teclear, coger el ratón,
  gesticular, saludar, recolocarse) no pasa nada. *Evidencia:* 24 min de movimiento cotidiano → **2** disparos (uno cada 12 min); sesiones mixtas sin falsos positivos.
- [x] 6. **Probado** con grabaciones sintéticas variadas (velocidades 0,2–0,7 s, dedos
  relajados, salida del encuadre, imagen movida), con landmarks reales de MediaPipe y en un
  Mac real (CI: el cursor se mueve y el clic llega a una app nativa). *Evidencia:* 48 tests en verde; E2E en Mac real 10/10 (Fn, atajos, inserción, ⌘Z, portapapeles, cursor + clic) e instalación y arranque de la app.
- [x] 7. **Práctica y ayuda** actualizadas: Practicar muestra los 5 gestos (pellizco, pulgar, mano abierta, tres dedos, apuntar + OK) con su explicación, contador y la calibración; la isla muestra el puntero; web y README actualizados.

**Métrica de éxito:** en las grabaciones, ≥ 98 % de gestos reconocidos y ≤ 1 disparo
accidental cada 10 min de uso normal. *Estado:* batería natural (la más dura) **98,7 %** ✓; sesiones mixtas 98,4 % ✓; disparos accidentales 2 en 24 min (uno cada 12 min) ✓. El CI se lanza en segundo plano: no se espera parado.
