/* eslint-disable react-refresh/only-export-components */
import React, { useCallback, useEffect, useRef } from 'react';
import { usePush } from '../state/store';

const clamp01 = (v: number) => Math.min(1, Math.max(0, v));

/**
 * Generic vertical-drag rotary control.
 *
 * The callback is kept in a ref that is refreshed on every render, so the
 * pointermove listener (bound once at pointerdown) never sees a stale
 * closure — this was the bug that made the encoders unresponsive.
 * Holding Shift gives fine-grained adjustment (like hardware Push).
 */
export function useDrag(
  onDelta: (d: number) => void,
  opts?: { onStart?: () => void; onEnd?: () => void },
) {
  const ref = useRef({ onDelta, opts });
  useEffect(() => {
    ref.current = { onDelta, opts };
  });

  const onPointerDown = useCallback((e: React.PointerEvent) => {
    e.preventDefault();
    (e.currentTarget as Element).setPointerCapture?.(e.pointerId);
    let last = e.clientY;
    ref.current.opts?.onStart?.();
    const move = (ev: PointerEvent) => {
      const fine = usePush.getState().shift ? 0.25 : 1;
      const d = ((last - ev.clientY) / 150) * fine;
      last = ev.clientY;
      if (d !== 0) ref.current.onDelta(d);
    };
    const up = () => {
      ref.current.opts?.onEnd?.();
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', up);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', up);
  }, []);
  return onPointerDown;
}

/**
 * Accumulates drag distance in a ref while dragging instead of re-deriving
 * from the (possibly rounded/stepped) prop value, so stepped params like
 * Table and Filter Type can actually be turned.
 */
function useRotary(value: number, onChange: (v: number) => void) {
  const acc = useRef(0);
  const latest = useRef({ value, onChange });
  useEffect(() => {
    latest.current = { value, onChange };
  });
  return useDrag(
    (d) => {
      acc.current = clamp01(acc.current + d);
      latest.current.onChange(acc.current);
    },
    { onStart: () => { acc.current = latest.current.value; } },
  );
}

export function Encoder({ value, onChange, size = 38, label, onTouch }: {
  value: number; onChange: (v: number) => void; size?: number; label?: string;
  /** Fires on pointerdown — emulates touching an encoder on hardware Push (§4.3.1). */
  onTouch?: () => void;
}) {
  const onPointerDown = useRotary(value, onChange);
  const angle = -135 + value * 270;
  return (
    <div
      className="encoder"
      style={{ width: size, height: size }}
      onPointerDown={(e) => { onTouch?.(); onPointerDown(e); }}
      title={label}
    >
      <div className="encoder-cap" style={{ width: size, height: size }}>
        <div className="encoder-mark" style={{ transform: `rotate(${angle}deg)` }} />
      </div>
    </div>
  );
}

export function Knob({ value, onChange, size = 56, title }: {
  value: number; onChange: (v: number) => void; size?: number; title?: string;
}) {
  const onPointerDown = useRotary(value, onChange);
  const angle = -135 + value * 270;
  return (
    <div className="knob" style={{ width: size, height: size }} onPointerDown={onPointerDown} title={title}>
      <div className="knob-mark" style={{ transform: `rotate(${angle}deg)` }} />
    </div>
  );
}

export function JogWheel({ onTurn, onClick, size = 120 }: { onTurn: (d: number) => void; onClick?: () => void; size?: number }) {
  const moved = useRef(false);
  const onPointerDown = useDrag((d) => { if (Math.abs(d) > 0.001) moved.current = true; onTurn(d); });
  return (
    <div
      className="jogwheel"
      style={{ width: size, height: size }}
      onPointerDown={(e) => { moved.current = false; onPointerDown(e); }}
      onPointerUp={() => { if (!moved.current) onClick?.(); }}
      title="Jog wheel — drag to browse, click to confirm"
    />
  );
}

export function PushButton({ label, icon, active, color, onClick, onDown, onUp, className = '', wide, title }: {
  label?: React.ReactNode; icon?: React.ReactNode; active?: boolean; color?: string;
  onClick?: () => void; onDown?: () => void; onUp?: () => void; className?: string; wide?: boolean; title?: string;
}) {
  return (
    <button
      className={`pbtn ${active ? 'active' : ''} ${wide ? 'wide' : ''} ${className}`}
      style={active && color ? ({ '--btn-glow': color } as React.CSSProperties) : undefined}
      onClick={onClick}
      onPointerDown={onDown}
      onPointerUp={onUp}
      onPointerLeave={(e) => { if (e.buttons) onUp?.(); }}
      title={title || (typeof label === 'string' ? label : undefined)}
    >
      {icon}
      {label && <span>{label}</span>}
    </button>
  );
}
