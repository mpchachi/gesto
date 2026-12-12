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
    id: 'swipeTab',
    symbol: 'hand.draw',
    name: 'Dos dedos y desliza',
    action: 'Cambiar de pestaña',
    how: 'Índice y corazón extendidos, un gesto rápido a un lado. Funciona en Safari, Chrome, Finder…',
    color: '#0A84FF',
  },
  {
    id: 'swipeSpace',
    symbol: 'rectangle.3.group',
    name: 'Mano abierta y desliza',
    action: 'Cambiar de escritorio',
    how: 'A los lados cambia de escritorio; hacia arriba abre Mission Control.',
    color: '#BF5AF2',
  },
];
