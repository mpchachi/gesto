/**
 * Bridge to the Tauri shell and the native helper.
 *
 * Inside Gesto.app every call goes to Rust (`invoke`) and, through it, to the Swift helper.
 * In a plain browser (vite dev / design review) a faithful mock answers instead, so every
 * screen can be built and reviewed without a Mac.
 */
import type { InvokeArgs } from '@tauri-apps/api/core';

export const isTauri = typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;

export type PermissionKind = 'camera' | 'microphone' | 'speech' | 'accessibility';
export type PermissionStatus = 'granted' | 'denied' | 'notDetermined' | 'restricted' | 'unknown';
export type Permissions = Record<PermissionKind, PermissionStatus>;

export interface ScreenInfo {
  width: number;
  height: number;
  menuBarHeight: number;
  notchWidth: number;
}

export interface AppRef {
  bundleId: string;
  name: string;
}

type Listener = (payload: any) => void;

// ───────────────────────────── real (Tauri) ─────────────────────────────

let tauriCore: typeof import('@tauri-apps/api/core') | null = null;
let tauriEvent: typeof import('@tauri-apps/api/event') | null = null;

async function core() {
  tauriCore ??= await import('@tauri-apps/api/core');
  return tauriCore;
}
async function events() {
  tauriEvent ??= await import('@tauri-apps/api/event');
  return tauriEvent;
}

export async function invoke<T = unknown>(cmd: string, args?: InvokeArgs): Promise<T> {
  if (!isTauri) return mockInvoke(cmd, args as any) as T;
  return (await core()).invoke<T>(cmd, args);
}

/** Subscribe to a Tauri event (or the mock bus). Returns an unsubscribe function. */
export async function on(event: string, fn: Listener): Promise<() => void> {
  if (!isTauri) {
    (mockBus[event] ??= new Set()).add(fn);
    return () => mockBus[event]?.delete(fn);
  }
  const un = await (await events()).listen(event, (e) => fn(e.payload));
  return un;
}

export async function emitTo(target: string, event: string, payload?: unknown) {
  if (!isTauri) {
    mockEmit(event, payload);
    return;
  }
  await (await events()).emitTo(target, event, payload);
}

export async function emit(event: string, payload?: unknown) {
  if (!isTauri) {
    mockEmit(event, payload);
    return;
  }
  await (await events()).emit(event, payload);
}

// ─────────────────────────── helper RPC ───────────────────────────

let nextId = 1;
const pending = new Map<number, { resolve: (v: any) => void; reject: (e: Error) => void; timer: number }>();
const helperListeners = new Map<string, Set<Listener>>();
let helperReady = false;
const readyWaiters: (() => void)[] = [];
let wired = false;

function wireHelper() {
  if (wired) return;
  wired = true;
  void on('helper', (msg: any) => {
    if (msg && typeof msg.id === 'number' && pending.has(msg.id)) {
      const p = pending.get(msg.id)!;
      pending.delete(msg.id);
      clearTimeout(p.timer);
      if (msg.ok) p.resolve(msg.result);
      else p.reject(new Error(msg.error ?? 'helper error'));
      return;
    }
    if (msg?.event) {
      if (msg.event === 'ready') {
        helperReady = true;
        readyWaiters.splice(0).forEach((f) => f());
      }
      if (msg.event === 'exited' || msg.event === 'unavailable') helperReady = false;
      helperListeners.get(msg.event)?.forEach((f) => f(msg));
      helperListeners.get('*')?.forEach((f) => f(msg));
    }
  });
}

/** Listen to unsolicited helper events ("screenLocked", "partial", "permissions", …). */
export function onHelper(event: string, fn: Listener): () => void {
  wireHelper();
  (helperListeners.get(event) ?? helperListeners.set(event, new Set()).get(event)!).add(fn);
  return () => helperListeners.get(event)?.delete(fn);
}

/** Send a command to the native helper and await its reply. */
export async function helper<T = any>(cmd: string, args: Record<string, unknown> = {}, timeoutMs = 8000): Promise<T> {
  wireHelper();
  if (!isTauri) return mockHelper(cmd, args) as Promise<T>;
  const id = nextId++;
  const promise = new Promise<T>((resolve, reject) => {
    const timer = window.setTimeout(() => {
      pending.delete(id);
      reject(new Error(`helper timeout: ${cmd}`));
    }, timeoutMs);
    pending.set(id, { resolve, reject, timer });
  });
  try {
    await invoke('helper_send', { msg: { id, cmd, ...args } });
  } catch (e) {
    const p = pending.get(id);
    if (p) {
      clearTimeout(p.timer);
      pending.delete(id);
    }
    throw e;
  }
  return promise;
}

/** Resolves when the helper has announced itself (or after `ms`, whichever first). */
export function helperReadyPromise(ms = 4000): Promise<boolean> {
  wireHelper();
  if (!isTauri || helperReady) return Promise.resolve(true);
  return new Promise((resolve) => {
    const t = setTimeout(() => resolve(false), ms);
    readyWaiters.push(() => {
      clearTimeout(t);
      resolve(true);
    });
    // The helper may already be up from before this window loaded: ping it.
    helper('ping', {}, ms)
      .then(() => {
        helperReady = true;
        readyWaiters.splice(0).forEach((f) => f());
      })
      .catch(() => {});
  });
}

// ────────────────────────────── mock ──────────────────────────────

const mockBus: Record<string, Set<Listener>> = {};
const channel = typeof BroadcastChannel !== 'undefined' ? new BroadcastChannel('gesto-mock') : null;
channel?.addEventListener('message', (e) => {
  const { event, payload } = e.data ?? {};
  mockBus[event]?.forEach((f) => f(payload));
});

function mockEmit(event: string, payload: unknown) {
  mockBus[event]?.forEach((f) => f(payload));
  channel?.postMessage({ event, payload });
}

const mockPerms: Permissions = {
  camera: 'notDetermined',
  microphone: 'notDetermined',
  speech: 'notDetermined',
  accessibility: 'notDetermined',
};

function helperEvent(event: string, data: object = {}) {
  mockEmit('helper', { event, ...data });
}

let mockDictationTimer: number | undefined;
let mockPartial = '';

async function mockHelper(cmd: string, args: Record<string, any>): Promise<any> {
  await new Promise((r) => setTimeout(r, 40));
  switch (cmd) {
    case 'ping':
      return { version: 'mock' };
    case 'permissions':
      return { ...mockPerms };
    case 'requestPermission': {
      const kind = args.kind as PermissionKind;
      await new Promise((r) => setTimeout(r, 600));
      mockPerms[kind] = 'granted';
      if (kind === 'microphone') mockPerms.speech = mockPerms.speech === 'granted' ? 'granted' : mockPerms.speech;
      helperEvent('permissions', { ...mockPerms });
      return { kind, status: 'granted' };
    }
    case 'openSettings':
      return {};
    case 'accentColor':
      return { hex: '#FF6A3D' };
    case 'frontmostApp':
      return { bundleId: 'com.apple.Safari', name: 'Safari' };
    case 'runningApps':
      return [
        { bundleId: 'com.apple.Safari', name: 'Safari' },
        { bundleId: 'com.google.Chrome', name: 'Google Chrome' },
        { bundleId: 'com.tinyspeck.slackmacgap', name: 'Slack' },
        { bundleId: 'com.apple.dt.Xcode', name: 'Xcode' },
        { bundleId: 'com.figma.Desktop', name: 'Figma' },
        { bundleId: 'us.zoom.xos', name: 'zoom.us' },
      ];
    case 'supportedLocales':
      return ['ca-ES', 'de-DE', 'en-GB', 'en-US', 'es-ES', 'es-MX', 'fr-FR', 'it-IT', 'pt-BR'];
    case 'symbol':
      throw new Error('no symbols in browser');
    case 'key':
      return {};
    case 'dictationStart': {
      const phrase = 'Hola, esto lo he dictado sin tocar el teclado.';
      const words = phrase.split(' ');
      let i = 0;
      mockPartial = '';
      clearInterval(mockDictationTimer);
      mockDictationTimer = window.setInterval(() => {
        helperEvent('level', { value: 0.2 + Math.random() * 0.7 });
        if (i < words.length && Math.random() < 0.45) {
          mockPartial = words.slice(0, ++i).join(' ');
          helperEvent('partial', { text: mockPartial });
        }
      }, 90);
      helperEvent('dictationStarted', { locale: args.locale });
      return {};
    }
    case 'dictationStop': {
      clearInterval(mockDictationTimer);
      const text = mockPartial;
      helperEvent('final', { text });
      if (args.insert !== false && text) {
        const el = document.activeElement as HTMLTextAreaElement | HTMLInputElement | null;
        if (el && 'value' in el) {
          el.setRangeText(text + ' ', el.selectionStart ?? el.value.length, el.selectionEnd ?? el.value.length, 'end');
          el.dispatchEvent(new Event('input', { bubbles: true }));
        }
      }
      return { text, inserted: !!text };
    }
    case 'dictationCancel':
      clearInterval(mockDictationTimer);
      return {};
    case 'insertText':
      return { inserted: true };
    default:
      return {};
  }
}

function mockInvoke(cmd: string, _args: Record<string, unknown> = {}): unknown {
  switch (cmd) {
    case 'screen_info':
      return { width: window.screen.width, height: window.screen.height, menuBarHeight: 24, notchWidth: 0 };
    default:
      return null;
  }
}

/** Test hook used by design review: flip mock permissions. */
export function __mockSetPermissions(p: Partial<Permissions>) {
  Object.assign(mockPerms, p);
  helperEvent('permissions', { ...mockPerms });
}
