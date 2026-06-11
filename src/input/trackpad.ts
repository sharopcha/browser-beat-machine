// Trackpad pressure bridge — client for the native PushHelper app
// (helper/ — auto-launched by `pnpm dev`). Gives per-finger position +
// pressure from the Force Touch trackpad, which browsers don't expose.
//
// Touch data is kept in module state (not zustand) — frames arrive at
// ~100 Hz and must not trigger React re-renders.

import { usePush } from '../state/store';

export interface TrackpadTouch {
  id: number;
  x: number; // 0..1, origin bottom-left
  y: number;
  p: number; // raw pressure (scale varies by trackpad model)
  d: number; // capacitance density
  s: string; // touch state
}

const HELPER_URL = 'ws://127.0.0.1:9333';

let ws: WebSocket | null = null;
let connected = false;
let everConnected = false;
let retryMs = 1000;
let touches: TrackpadTouch[] = [];
const listeners = new Set<(t: TrackpadTouch[]) => void>();

// Adaptive pressure normalisation: raw scale differs per trackpad model,
// so track the max observed and normalise against it.
let maxP = 0.5;

export function pressureNorm(p: number): number {
  if (p > maxP) maxP = p;
  return Math.min(1, Math.max(0, p / maxP));
}

export function isTrackpadConnected(): boolean {
  return connected;
}

export function getTouches(): TrackpadTouch[] {
  return touches;
}

/** Subscribe to touch frames. Returns an unsubscribe function. */
export function onTouchFrame(cb: (t: TrackpadTouch[]) => void): () => void {
  listeners.add(cb);
  return () => listeners.delete(cb);
}

/**
 * Velocity for a freshly triggered note: strongest current touch, mapped to
 * 0.25..1. Returns null when the helper isn't connected or no finger is down
 * (caller falls back to a fixed velocity).
 */
export function trackpadVelocity(): number | null {
  if (!connected || touches.length === 0) return null;
  const p = Math.max(...touches.map((t) => pressureNorm(t.p)));
  return Math.min(1, 0.25 + p * 0.75);
}

let started = false;

/** Idempotent — call from anywhere that wants trackpad expression. */
export function initTrackpad(): void {
  if (started) return;
  started = true;
  connect();
}

function connect(): void {
  try {
    ws = new WebSocket(HELPER_URL);
  } catch {
    scheduleReconnect();
    return;
  }
  ws.onopen = () => {
    connected = true;
    everConnected = true;
    retryMs = 1000;
    usePush.getState().showMessage('Trackpad pressure connected');
  };
  ws.onclose = () => {
    if (connected && everConnected) {
      usePush.getState().showMessage('Trackpad pressure disconnected');
    }
    connected = false;
    touches = [];
    emit();
    scheduleReconnect();
  };
  ws.onerror = () => {
    ws?.close();
  };
  ws.onmessage = (ev) => {
    try {
      const frame = JSON.parse(ev.data as string) as { touches?: TrackpadTouch[] };
      touches = frame.touches ?? [];
      emit();
    } catch {
      /* ignore malformed frame */
    }
  };
}

function emit(): void {
  listeners.forEach((cb) => cb(touches));
}

function scheduleReconnect(): void {
  setTimeout(connect, retryMs);
  retryMs = Math.min(retryMs * 2, 15000);
}
