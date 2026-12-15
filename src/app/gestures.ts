import type { GestureId } from '../engine/types';

export interface GestureInfo {
  id: GestureId;
  symbol: string;
  name: string;
  action: string;
  how: string;
  color: string;
}

export const GESTURES: GestureInfo[] = [
  {
    id: 'pinch',
    symbol: 'hand.pinch',
    name: 'Pellizca',
    action: 'Dictar',
    how: 'Junta pulgar e índice y habla: Gesto mantiene Fn pulsada para tu app de dictado (Wispr Flow, Superwhisper, Dictado de macOS).',
    color: '#FF7A45',
  },
  {
    id: 'thumbsUp',
    symbol: 'hand.thumbsup.fill',
    name: 'Pulgar arriba',
    action: 'Enviar',
    how: 'Pulsa Return en la app activa: envía el mensaje que acabas de dictar.',
    color: '#30D158',
  },
  {
    id: 'swipeSpace',
    symbol: 'rectangle.3.group',
    name: 'Mano abierta y desliza',
    action: 'Cambiar de escritorio',
    how: 'Un barrido a un lado, como pasar página: cambias de escritorio. Hacia arriba, Mission Control. No hace falta parar antes ni que la mano siga en cámara al final.',
    color: '#BF5AF2',
  },
  {
    id: 'swipeThree',
    symbol: 'hand.raised.fingers.spread',
    name: 'Tres dedos',
    action: 'Como en el trackpad',
    how: 'Índice, corazón y anular estirados. Arriba: Mission Control (todas tus ventanas). Abajo: ventanas de la app. A los lados: escritorios.',
    color: '#0A84FF',
  },
  {
    id: 'pointer',
    symbol: 'hand.point.up.left.fill',
    name: 'Apunta y 👌',
    action: 'Mover el cursor y hacer clic',
    how: 'Señala con el índice y el cursor te sigue. Junta pulgar e índice (👌) para hacer clic: elige una ventana en Mission Control o pulsa un botón.',
    color: '#FF9F0A',
  },
];
