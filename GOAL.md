# GOAL — Gesto, fase 3: moverse por el Mac como con un trackpad, en el aire

La fase 2 (marca) está aparcada; lo que hay hecho de marca se queda.

## Principio
Gestos **naturales**, no posturas de examen. Se mide lo que define cada gesto (cuánto y
qué rápido se mueve la palma en el encuadre de la cámara, en qué dirección) y se tolera todo
lo demás (dedos relajados, imagen movida, la mano saliendo del encuadre). Los umbrales se
**calibran con la mano del usuario**, no con números fijos.

## Objetivos
- [ ] 1. **Cambiar de escritorio con la mano abierta, fiable de verdad.** Detector nuevo:
  recorrido y velocidad de la palma (muñeca + nudillos) respecto al encuadre, sin quietud
  previa obligatoria, sin postura perfecta, funciona si la mano sale del encuadre, ignora la
  vuelta de la mano y los saludos.
- [ ] 2. **Gestos de trackpad con tres dedos en el aire** (índice, corazón y anular):
  arriba → Mission Control · abajo → ventanas de la app (App Exposé) · izquierda/derecha →
  escritorios.
- [ ] 3. **Apuntar y seleccionar**: con el índice extendido el cursor sigue al dedo
  (suavizado, sin temblor); un 👌 (OK) mientras apuntas hace clic. Sirve para elegir una
  ventana en Mission Control o pulsar un botón grande.
- [ ] 4. **Calibración personal** en el onboarding y en Ajustes: 3 barridos y 3 «tres dedos
  arriba» del usuario fijan sus umbrales (amplitud y velocidad reales × margen).
- [ ] 5. **Sin disparos por accidente**: con movimiento normal (teclear, coger el ratón,
  gesticular, saludar, recolocarse) no pasa nada.
- [ ] 6. **Probado** con grabaciones sintéticas variadas (velocidades 0,2–0,7 s, dedos
  relajados, salida del encuadre, imagen movida), con landmarks reales de MediaPipe y en un
  Mac real (CI: el cursor se mueve y el clic llega a una app nativa).
- [ ] 7. **Práctica y ayuda** actualizadas: cada gesto con su explicación y su animación.

**Métrica de éxito:** en las grabaciones, ≥ 98 % de gestos reconocidos y ≤ 1 disparo
accidental cada 10 min de uso normal. El CI se lanza en segundo plano: no se espera parado.
