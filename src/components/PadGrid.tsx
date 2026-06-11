import { useCallback, useEffect } from 'react';
import { engine } from '../audio/engine';
import { initTrackpad, onTouchFrame, pressureNorm, trackpadVelocity } from '../input/trackpad';
import { usePush } from '../state/store';
import { COLOR_PADS, DRUM_NAMES, RATE_STEPS, SCALES } from '../types';

/** Note for pad at row (0=top) col in note mode */
function padNote(row: number, col: number, scaleIdx: number, root: number, octave: number, layout: number) {
  const iv = SCALES[scaleIdx].iv;
  const n = iv.length;
  const r = 7 - row; // bottom row = lowest
  const stride = layout === 0 ? 3 : layout === 1 ? 2 : 8; // 4ths / 3rds / sequential
  const degree = r * stride + col;
  const oct = Math.floor(degree / n);
  const within = degree % n;
  return 12 * (octave + 1) + root + oct * 12 + iv[within];
}

/* ---------- shared note start/stop (used by pointer + keyboard) ---------- */
const repeatTimers: Record<number, ReturnType<typeof setInterval>> = {};

/** §4.2 — a muted instrument/drum-rack device silences the sound (track still records). */
function instrumentMuted(trackIdx: number) {
  const st = usePush.getState();
  return st.tracks[trackIdx].devices.some((d) => (d.kind === 'instrument' || d.kind === 'drum_rack') && d.muted);
}

function startNote(idx: number, note: number, vel: number) {
  const st = usePush.getState();
  const v = st.accent ? 1 : vel;
  if (!instrumentMuted(st.selected)) engine.noteOn(st.selected, note, v);
  st.recordNote(note, v);
  usePush.setState({ heldPads: { ...st.heldPads, [idx]: true } });
  if (st.repeat) {
    const stepDur = (60 / st.bpm / 4) * RATE_STEPS[st.repeatRate] * 1000;
    repeatTimers[idx] = setInterval(() => {
      const cur = usePush.getState();
      if (!instrumentMuted(cur.selected)) engine.noteOn(cur.selected, note, v);
      cur.recordNote(note, v);
    }, Math.max(40, stepDur));
  }
}

function endNote(idx: number, note: number) {
  const st = usePush.getState();
  engine.noteOff(st.selected, note);
  const held = { ...st.heldPads };
  delete held[idx];
  usePush.setState({ heldPads: held });
  if (repeatTimers[idx]) {
    clearInterval(repeatTimers[idx]);
    delete repeatTimers[idx];
  }
}

/* ---------- keyboard mapping ---------- */
// 4 physical keyboard rows × 8 columns. Mapped by KeyboardEvent.code so the
// layout stays stable when Shift is held (Shift = the other half of the grid).
const KEY_CODE_ROWS = [
  ['Digit1', 'Digit2', 'Digit3', 'Digit4', 'Digit5', 'Digit6', 'Digit7', 'Digit8'],
  ['KeyQ', 'KeyW', 'KeyE', 'KeyR', 'KeyT', 'KeyY', 'KeyU', 'KeyI'],
  ['KeyA', 'KeyS', 'KeyD', 'KeyF', 'KeyG', 'KeyH', 'KeyJ', 'KeyK'],
  ['KeyZ', 'KeyX', 'KeyC', 'KeyV', 'KeyB', 'KeyN', 'KeyM', 'Comma'],
] as const;
const KEY_LABELS = ['12345678', 'QWERTYUI', 'ASDFGHJK', 'ZXCVBNM,'] as const;

function keyToCell(code: string): { row: number; col: number } | null {
  for (let row = 0; row < KEY_CODE_ROWS.length; row++) {
    const col = (KEY_CODE_ROWS[row] as readonly string[]).indexOf(code);
    if (col >= 0) return { row, col };
  }
  return null;
}

/** Key hint for a pad-grid cell, per mode. '⇧' prefix = hold Shift. Returns '' when unmapped. */
function keyHint(mode: 'note' | 'drum' | 'session', row: number, col: number): string {
  if (mode === 'note') {
    return row >= 4 ? KEY_LABELS[row - 4][col] : `⇧${KEY_LABELS[row][col]}`;
  }
  if (mode === 'drum') {
    // 4x4 drum pads occupy rows 4-7, cols 0-3; steps (rows 0-3) via Shift
    if (row >= 4 && col < 4) return KEY_LABELS[row - 4][col];
    if (row < 4) return `⇧${KEY_LABELS[row][col]}`;
    return '';
  }
  // session: rows 0-3 plain, rows 4-7 with Shift
  return row < 4 ? KEY_LABELS[row][col] : `⇧${KEY_LABELS[row - 4][col]}`;
}

// keys currently held -> what they triggered (so keyup releases the right note
// even if octave/scale/track changed while held)
const activeKeys = new Map<string, { idx: number; note: number; track: number }>();

function togglePlay() {
  const st = usePush.getState();
  if (st.playing) engine.stop();
  else {
    if (!st.tracks.some((tr) => tr.playingClip >= 0)) {
      const tracks = st.tracks.map((tr) => ({ ...tr, playingClip: tr.clips[0].exists ? 0 : -1 }));
      usePush.setState({ tracks });
    }
    engine.play();
  }
}

function useKeyboardPads() {
  useEffect(() => {
    const KEY_VEL = 0.85;

    const onKeyDown = (e: KeyboardEvent) => {
      const tgt = e.target as HTMLElement | null;
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (tgt && (tgt.tagName === 'INPUT' || tgt.tagName === 'TEXTAREA' || tgt.isContentEditable)) return;

      const st = usePush.getState();

      // transport & navigation
      if (e.code === 'Space') {
        e.preventDefault();
        togglePlay();
        return;
      }
      // §4.2 — choose-position / track-options / hot-swap keyboard handling
      if (st.pendingDevice) {
        if (e.key === 'ArrowLeft') { e.preventDefault(); st.movePending(-1); return; }
        if (e.key === 'ArrowRight') { e.preventDefault(); st.movePending(1); return; }
        if (e.key === 'Enter') { e.preventDefault(); st.confirmPending(); return; }
        if (e.key === 'Escape') { e.preventDefault(); usePush.setState({ pendingDevice: null }); return; }
      }
      if (st.trackOptions != null && e.key === 'Escape' && !st.renaming) {
        e.preventDefault(); st.closeTrackOptions(); return;
      }
      // §5.3 — file context menu overlay
      if (st.fileCtx) {
        if (e.key === 'Escape') { e.preventDefault(); st.closeFileCtx(); }
        if (e.key === 'Enter') { e.preventDefault(); st.confirmDeleteFile(); }
        return;
      }
      // §5.1 — Sets screen: arrows/Enter navigate, → context menu, Escape closes
      if (st.setsOpen) {
        const sets = st.sortedSets();
        if (e.key === 'ArrowUp') { e.preventDefault(); usePush.setState({ setsSel: Math.max(0, st.setsSel - 1) }); return; }
        if (e.key === 'ArrowDown') { e.preventDefault(); usePush.setState({ setsSel: Math.min(sets.length - 1, st.setsSel + 1) }); return; }
        if (e.key === 'ArrowRight') { e.preventDefault(); const sv = sets[st.setsSel]; if (sv) st.openFileCtx('set', sv.id); return; }
        if (e.key === 'Enter') { e.preventDefault(); const sv = sets[st.setsSel]; if (sv) st.openSet(sv.id); return; }
        if (e.key === 'Escape' || e.key === 'ArrowLeft') { e.preventDefault(); st.toggleSets(); return; }
        return;
      }
      // Browse / Hot-Swap Mode: arrows/Enter navigate the display, Escape closes
      if (st.browse || st.swap) {
        if (e.key === 'ArrowUp') { e.preventDefault(); st.browseNav('up'); return; }
        if (e.key === 'ArrowDown') { e.preventDefault(); st.browseNav('down'); return; }
        if (e.key === 'ArrowLeft') { e.preventDefault(); st.browseNav('left'); return; }
        if (e.key === 'ArrowRight') { e.preventDefault(); st.browseNav('right'); return; }
        if (e.key === 'Enter') { e.preventDefault(); st.browseNav('enter'); return; }
        if (e.key === 'Escape') { e.preventDefault(); usePush.setState({ browse: false, swap: false, browsePath: [], browseSel: 0 }); return; }
      }
      if (e.key === 'ArrowUp') { e.preventDefault(); usePush.setState({ octave: Math.min(7, st.octave + 1) }); st.showMessage(`Octave ${Math.min(7, st.octave + 1)}`); return; }
      if (e.key === 'ArrowDown') { e.preventDefault(); usePush.setState({ octave: Math.max(0, st.octave - 1) }); st.showMessage(`Octave ${Math.max(0, st.octave - 1)}`); return; }
      if (e.key === 'ArrowLeft') { e.preventDefault(); usePush.setState({ root: (st.root + 11) % 12 }); return; }
      if (e.key === 'ArrowRight') { e.preventDefault(); usePush.setState({ root: (st.root + 1) % 12 }); return; }

      if (e.repeat) return; // hold = sustain, not retrigger
      const cell = keyToCell(e.code);
      if (!cell) return;
      if (activeKeys.has(e.code)) return;
      const shifted = e.shiftKey; // Shift = the other half of the grid

      const t = st.tracks[st.selected];

      // SESSION: cols = tracks, rows = scenes 1-4 (Shift → scenes 5-8)
      if (st.mode === 'session') {
        const scene = cell.row + (shifted ? 4 : 0);
        if (st.stopMode) st.stopClip(cell.col);
        else { st.launchClip(cell.col, scene); engine.play(); }
        return;
      }

      // DRUM: keys play the 4x4 drum pads; Shift+keys toggle sequencer steps
      if (st.mode === 'drum' || t.kind === 'drum') {
        if (shifted) {
          const ci = t.playingClip >= 0 ? t.playingClip : 0;
          const clipLen = t.clips[ci].length;
          const step = cell.row * 8 + cell.col;
          st.toggleStep(st.selected, 36 + st.selectedDrumPad, step % clipLen);
          return;
        }
        if (cell.col >= 4) return;
        const padIdx = (3 - cell.row) * 4 + cell.col;
        const note = 36 + padIdx;
        const idx = 100 + padIdx;
        usePush.setState({ selectedDrumPad: padIdx });
        activeKeys.set(e.code, { idx, note, track: st.selected });
        startNote(idx, note, trackpadVelocity() ?? KEY_VEL);
        return;
      }

      // NOTE: keyboard rows map to the bottom 4 pad rows (Shift → top 4)
      const row = cell.row + (shifted ? 0 : 4);
      const idx = row * 8 + cell.col;
      const note = padNote(row, cell.col, st.scaleIndex, st.root, st.octave, st.layout);
      activeKeys.set(e.code, { idx, note, track: st.selected });
      startNote(idx, note, trackpadVelocity() ?? KEY_VEL);
    };

    const onKeyUp = (e: KeyboardEvent) => {
      const held = activeKeys.get(e.code);
      if (!held) return;
      activeKeys.delete(e.code);
      endNote(held.idx, held.note);
    };

    const releaseAll = () => {
      activeKeys.forEach(({ idx, note }) => endNote(idx, note));
      activeKeys.clear();
    };

    // Trackpad helper: per-finger pressure -> poly aftertouch on held key-notes.
    // Touches are paired with held notes in arrival order (first finger down
    // drives the first key still held); when there are fewer fingers than held
    // notes, the last finger's pressure applies to the remainder (mono fallback).
    initTrackpad();
    const offTouches = onTouchFrame((touches) => {
      if (activeKeys.size === 0 || touches.length === 0) return;
      const sorted = touches.slice().sort((a, b) => a.id - b.id);
      let i = 0;
      activeKeys.forEach(({ note, track }) => {
        const t = sorted[Math.min(i, sorted.length - 1)];
        engine.aftertouch(track, note, pressureNorm(t.p));
        i++;
      });
    });

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', releaseAll);
    return () => {
      offTouches();
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', releaseAll);
      releaseAll();
    };
  }, []);
}

export default function PadGrid() {
  const s = usePush();
  const t = s.tracks[s.selected];
  useKeyboardPads();

  const velFromEvent = useCallback((e: React.PointerEvent) => {
    const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
    const y = (e.clientY - r.top) / r.height;
    return Math.min(1, Math.max(0.2, 1.1 - y));
  }, []);

  // ---------- TRACK COLOR OPTIONS (§4.2.2) ----------
  if (s.trackOptions != null) {
    return (
      <div className="padgrid">
        {COLOR_PADS.map((c, i) => (
          <button
            key={i}
            className={`pad colorpad ${c ? '' : 'off'}`}
            style={c ? ({ background: c, boxShadow: `0 0 10px ${c}66` } as React.CSSProperties) : undefined}
            title={c ? 'Set track color' : undefined}
            onPointerDown={() => c && s.setTrackColor(c)}
          />
        ))}
      </div>
    );
  }

  // ---------- SESSION MODE ----------
  if (s.mode === 'session') {
    return (
      <div className="padgrid">
        {Array.from({ length: 64 }, (_, i) => {
          const scene = Math.floor(i / 8);
          const ti = i % 8;
          const tr = s.tracks[ti];
          const clip = tr.clips[scene];
          const playing = tr.playingClip === scene && s.playing;
          const hint = keyHint('session', scene, ti);
          return (
            <button
              key={i}
              className={`pad session ${clip.exists ? 'has-clip' : ''} ${playing ? 'playing' : ''}`}
              style={clip.exists ? ({ '--pad-color': tr.color } as React.CSSProperties) : undefined}
              title={`${tr.name} · Scene ${scene + 1}`}
              onPointerDown={() => {
                if (usePush.getState().stopMode) s.stopClip(ti);
                else { s.launchClip(ti, scene); engine.play(); }
              }}
            >
              {playing && <span className="pad-play">▶</span>}
              {hint && <span className="key-hint">{hint}</span>}
            </button>
          );
        })}
      </div>
    );
  }

  // ---------- DRUM MODE ----------
  if (s.mode === 'drum' || t.kind === 'drum') {
    const ci = t.playingClip >= 0 ? t.playingClip : 0;
    const clip = t.clips[ci];
    const stepsShown = 32;
    return (
      <div className="padgrid">
        {Array.from({ length: 64 }, (_, i) => {
          const row = Math.floor(i / 8);
          const col = i % 8;
          if (row < 4) {
            // step sequencer: rows 0-3, 32 steps for selected drum pad
            const step = row * 8 + col;
            const note = 36 + s.selectedDrumPad;
            const on = clip.exists && clip.notes.some((n) => n.step === step % clip.length && n.note === note);
            const isPlayhead = s.playing && s.currentStep % Math.min(clip.length, stepsShown) === step;
            return (
              <button
                key={i}
                className={`pad step ${on ? 'on' : ''} ${isPlayhead ? 'playhead' : ''} ${col % 4 === 0 ? 'beat' : ''}`}
                style={{ '--pad-color': t.color } as React.CSSProperties}
                title={`Step ${step + 1}`}
                onPointerDown={() => s.toggleStep(s.selected, note, step % clip.length)}
              >
                <span className="key-hint">{keyHint('drum', row, col)}</span>
              </button>
            );
          }
          if (row >= 4 && col < 4) {
            // 4x4 drum pads, bottom-left; bottom row = first sounds
            const dr = 7 - row; // 3..0
            const padIdx = dr * 4 + col;
            const note = 36 + padIdx;
            const idx = 100 + padIdx;
            const selected = s.selectedDrumPad === padIdx;
            const hint = keyHint('drum', row, col);
            return (
              <button
                key={i}
                className={`pad drum ${selected ? 'sel' : ''} ${s.heldPads[idx] ? 'held' : ''}`}
                style={{ '--pad-color': '#facc15' } as React.CSSProperties}
                title={DRUM_NAMES[padIdx]}
                onPointerDown={(e) => {
                  usePush.setState({ selectedDrumPad: padIdx });
                  startNote(idx, note, velFromEvent(e));
                }}
                onPointerUp={() => endNote(idx, note)}
                onPointerLeave={() => s.heldPads[idx] && endNote(idx, note)}
              >
                {hint && <span className="key-hint">{hint}</span>}
                <span className="pad-label">{DRUM_NAMES[padIdx]}</span>
              </button>
            );
          }
          // right 4x4: loop length / scene area (dim)
          const lenIdx = (7 - row) * 4 + (col - 4);
          const active = clip.exists && Math.ceil(clip.length / 8) - 1 === lenIdx;
          return (
            <button
              key={i}
              className={`pad lenpad ${active ? 'on' : ''}`}
              title={`Loop length ${(lenIdx + 1) * 8} steps`}
              onPointerDown={() => {
                const st = usePush.getState();
                const tracks = st.tracks.slice();
                const tt = { ...tracks[st.selected] };
                const c = { ...tt.clips[ci], length: (lenIdx + 1) * 8, exists: true };
                tt.clips = tt.clips.slice();
                tt.clips[ci] = c;
                tracks[st.selected] = tt;
                usePush.setState({ tracks });
              }}
            />
          );
        })}
      </div>
    );
  }

  // ---------- NOTE MODE ----------
  return (
    <div className="padgrid">
      {Array.from({ length: 64 }, (_, i) => {
        const row = Math.floor(i / 8);
        const col = i % 8;
        const note = padNote(row, col, s.scaleIndex, s.root, s.octave, s.layout);
        const isRoot = ((note % 12) - s.root + 12) % 12 === 0;
        const inScale = true;
        const held = s.heldPads[i];
        // playing notes from sequencer glow
        const ci = t.playingClip >= 0 ? t.playingClip : -1;
        const seqOn =
          s.playing && ci >= 0 &&
          t.clips[ci].notes.some((n) => n.note === note && n.step === s.currentStep % t.clips[ci].length);
        const hint = keyHint('note', row, col);
        return (
          <button
            key={i}
            className={`pad note ${isRoot ? 'root' : ''} ${held || seqOn ? 'held' : ''} ${inScale ? '' : 'dim'}`}
            style={{ '--pad-color': isRoot ? '#3b82f6' : '#cfd8e3' } as React.CSSProperties}
            title={`Note ${note}`}
            onPointerDown={(e) => startNote(i, note, velFromEvent(e))}
            onPointerUp={() => endNote(i, note)}
            onPointerLeave={() => held && endNote(i, note)}
          >
            {hint && <span className="key-hint">{hint}</span>}
          </button>
        );
      })}
    </div>
  );
}
