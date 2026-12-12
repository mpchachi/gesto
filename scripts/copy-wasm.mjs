// Copies MediaPipe's WASM runtime into public/ so the app never loads code from a CDN.
import { cpSync, mkdirSync } from 'node:fs';

mkdirSync('public/mediapipe', { recursive: true });
cpSync('node_modules/@mediapipe/tasks-vision/wasm', 'public/mediapipe', { recursive: true });
console.log('copied MediaPipe wasm → public/mediapipe');
