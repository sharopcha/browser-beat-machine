import { useCallback, useEffect, useRef } from 'react';
import { engine } from '../audio/engine';
import { initTrackpad, onTouchFrame, pressureNorm, trackpadVelocity } from '../input/trackpad';
import { pageSteps16, stepLen16, usePush } from '../state/store';
import { COLOR_PADS, RATE_STEPS, SCALES, VEL16, isTripletSize } from '../types';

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
      // §6.4 — per-pad Hot-Swap list navigation
      if (st.padSwap) {
        const count = st.padCount();
        if (e.key === 'ArrowUp') { e.preventDefault(); usePush.setState({ padSwapSel: (st.padSwapSel - 1 + count) % count }); return; }
        if (e.key === 'ArrowDown') { e.preventDefault(); usePush.setState({ padSwapSel: (st.padSwapSel + 1) % count }); return; }
        if (e.key === 'Enter') { e.preventDefault(); st.padSwapLoad(); return; }
        if (e.key === 'Escape') { e.preventDefault(); usePush.setState({ padSwap: false }); return; }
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
      const drumTrack = st.tracks[st.selected].kind === 'drum' && st.mode !== 'session';
      if (e.key === 'ArrowUp') {
        e.preventDefault();
        if (drumTrack) { // §6.1 — move the 16-pad window (Shift = single row)
          const max = Math.max(0, st.padCount() - 16);
          const nb = Math.min(max, st.drumBase + (e.shiftKey ? 4 : 16));
          usePush.setState({ drumBase: nb }); st.showMessage(`Pads ${nb + 1}–${nb + 16}`);
        } else { usePush.setState({ octave: Math.min(7, st.octave + 1) }); st.showMessage(`Octave ${Math.min(7, st.octave + 1)}`); }
        return;
      }
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        if (drumTrack) {
          const nb = Math.max(0, st.drumBase - (e.shiftKey ? 4 : 16));
          usePush.setState({ drumBase: nb }); st.showMessage(`Pads ${nb + 1}–${nb + 16}`);
        } else { usePush.setState({ octave: Math.max(0, st.octave - 1) }); st.showMessage(`Octave ${Math.max(0, st.octave - 1)}`); }
        return;
      }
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
          const perRow = isTripletSize(st.stepSize) ? 6 : 8;
          if (cell.col >= perRow) return;
          const size16 = stepLen16(st);
          const step = (cell.row * perRow + cell.col) * size16;
          const ci = t.playingClip >= 0 ? t.playingClip : 0;
          const clipLen = t.clips[ci].length;
          if (step >= clipLen) return;
          st.toggleStep(st.selected, 36 + st.selectedDrumPad, step);
          return;
        }
        if (cell.col >= 4) return;
        const padIdx = st.drumBase + (3 - cell.row) * 4 + cell.col;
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

  // ---------- TRACK COLOR OPTIONS (§4.2.2) / PAD COLOR (§6.4.1) ----------
  if (s.trackOptions != null || s.padColorPick != null) {
    return (
      <div className="padgrid">
        {COLOR_PADS.map((c, i) => (
          <button
            key={i}
            className={`pad colorpad ${c ? '' : 'off'}`}
            style={c ? ({ background: c, boxShadow: `0 0 10px ${c}66` } as React.CSSProperties) : undefined}
            title={c ? (s.padColorPick != null ? 'Set pad color' : 'Set track color') : undefined}
            onPointerDown={() => {
              if (!c) return;
              if (s.padColorPick != null) {
                s.setPadCfg(s.padColorPick, { color: c });
                usePush.setState({ padColorPick: null });
                s.showMessage(`${s.padName(s.padColorPick)} color set`);
              } else s.setTrackColor(c);
            }}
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

  // ---------- DRUM MODE (§6) ----------
  if (s.mode === 'drum' || t.kind === 'drum') {
    return <DrumGrid />;
  }

  // ---------- NOTE MODE ----------
  return <NoteGrid />;
}

/* =====================================================================
   §6 — Drum grid: Loop Selector (§6.1) / 16 Velocities (§6.2) / 64 Pads (§6.3)
   ===================================================================== */

const SOLO_BLUE = '#1d3fae'; // §6.1 — "Dark blue — this pad is soloed"
const q6 = (x: number) => Math.round(x * 6); // compare steps in ticks

function DrumGrid() {
  const s = usePush();
  const t = s.tracks[s.selected];
  const ci = t.playingClip >= 0 ? t.playingClip : 0;
  const clip = t.clips[ci];
  const size16 = stepLen16(s);
  const triplet = isTripletSize(s.stepSize);
  const perRow = triplet ? 6 : 8;
  const page16 = pageSteps16(s);
  const pages = Math.max(1, Math.ceil(clip.length / page16));
  const play16 = s.playing && s.currentStep >= 0 ? ((s.currentStep % clip.length) + clip.length) % clip.length : -1;
  const playPage = play16 >= 0 ? Math.floor(play16 / page16) : 0;
  // §6.1 — auto-follow keeps the play position visible unless a page is locked
  const viewStartPage = s.pageLock != null ? Math.min(s.pageLock, pages - 1) : Math.floor(playPage / 2) * 2;
  const viewStart16 = viewStartPage * page16;
  const padCount = s.padCount();
  const altActive = s.layoutAlt || s.layoutLocked; // hold Layout / Shift+Layout (§6.1–6.3)
  const anyPadSolo = Object.values(t.pads ?? {}).some((p) => p.solo);

  const stepDown = useRef<Map<number, { had: boolean; at: number }>>(new Map());
  const lastLenTap = useRef<{ page: number; at: number } | null>(null);

  const noteOf = (padIdx: number) => 36 + padIdx;
  const selNote = noteOf(s.selectedDrumPad);

  const velFromEvent = (e: React.PointerEvent) => {
    const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
    const y = (e.clientY - r.top) / r.height;
    return Math.min(1, Math.max(0.2, 1.1 - y));
  };

  /* ---- §6.5 step sequencer pad ---- */
  const renderStep = (row: number, col: number, key: number, hint = '') => {
    if (col >= perRow) return <button key={key} className="pad off" title="Inactive (triplet step size)" />;
    const abs = viewStart16 + (row * perRow + col) * size16;
    if (abs >= clip.length) return <button key={key} className="pad off" />;
    const noteObj = clip.exists ? clip.notes.find((n) => q6(n.step) === q6(abs) && n.note === selNote) : undefined;
    const isPlayhead = play16 >= 0 && play16 >= abs && play16 < abs + size16;
    return (
      <button
        key={key}
        className={[
          'pad step',
          noteObj ? 'on' : '',
          noteObj?.muted ? 'stepmuted' : '',
          isPlayhead ? (s.recording ? 'playhead rec' : 'playhead') : '',
          col % 4 === 0 ? 'beat' : '',
        ].join(' ')}
        style={{ '--pad-color': t.color, ...(noteObj && !noteObj.muted ? { opacity: 0.45 + noteObj.vel * 0.55 } : {}) } as React.CSSProperties}
        title={`Step ${Math.round(abs / size16) + 1} · hold: edit velocity · Mute held: mute note`}
        onPointerDown={() => {
          const st = usePush.getState();
          if (st.muteHeld) { st.muteStepAt(selNote, abs); usePush.setState({ muteConsumed: true }); return; }
          stepDown.current.set(key, { had: !!noteObj, at: performance.now() });
          usePush.setState({ heldStep: abs });
          if (!noteObj) st.toggleStep(st.selected, selNote, abs); // add immediately; playback starts (§6.1)
        }}
        onPointerUp={() => {
          const info = stepDown.current.get(key);
          stepDown.current.delete(key);
          usePush.setState({ heldStep: null });
          // a quick tap on an existing step deletes it; a hold leaves it (velocity editing)
          if (info?.had && performance.now() - info.at < 300) {
            usePush.getState().toggleStep(usePush.getState().selected, selNote, abs);
          }
        }}
        onPointerLeave={() => { stepDown.current.delete(key); }}
      >
        {hint && <span className="key-hint">{hint}</span>}
      </button>
    );
  };

  /* ---- §6.1 drum pad (real-time playing) ---- */
  const renderDrumPad = (padIdx: number, key: number, hint = '') => {
    const cfg = t.pads?.[padIdx] ?? {};
    const filled = padIdx < padCount;
    const selected = s.selectedDrumPad === padIdx;
    const idx = 100 + padIdx;
    const note = noteOf(padIdx);
    const seqOn = play16 >= 0 && clip.notes.some((n) => !n.muted && n.note === note && q6(n.step) === q6(Math.floor(play16)));
    const playing = s.heldPads[idx] || seqOn;
    const base = cfg.color ?? t.color;
    const flashing = s.padSwap && selected; // §6.4 — selected pad flashes in per-pad Hot-Swap
    return (
      <button
        key={key}
        className={[
          'pad drum',
          !filled ? 'empty' : '',
          selected ? 'sel' : '',
          playing ? 'playing' : '',
          cfg.solo ? 'soloed' : '',
          cfg.mute || (anyPadSolo && !cfg.solo) ? 'padmuted' : '',
          flashing ? 'swapflash' : '',
        ].join(' ')}
        style={{ '--pad-color': cfg.solo ? SOLO_BLUE : base } as React.CSSProperties}
        title={`${s.padName(padIdx)} — Shift+tap: color · Select held: select · Mute/Solo held: mute/solo · Delete held: clear steps · Duplicate held: copy pad`}
        onPointerDown={(e) => {
          const st = usePush.getState();
          if (st.shift) { usePush.setState({ padColorPick: padIdx }); return; } // §6.4.1
          if (st.selectHeld) { usePush.setState({ selectedDrumPad: padIdx }); return; } // §6.4
          if (st.deleteHeld) { st.deletePadSteps(padIdx); usePush.setState({ deleteConsumed: true }); return; } // §6.5
          if (st.muteHeld) { st.setPadCfg(padIdx, { mute: !cfg.mute }); usePush.setState({ muteConsumed: true }); return; } // §6.5
          if (st.soloHeld) { st.setPadCfg(padIdx, { solo: !cfg.solo }); usePush.setState({ soloConsumed: true }); return; } // §6.5
          if (st.duplicateHeld) { // §6.4.1
            usePush.setState({ duplicateConsumed: true });
            if (st.duplicateSrc == null) usePush.setState({ duplicateSrc: padIdx });
            else { st.copyPad(st.duplicateSrc, padIdx); usePush.setState({ duplicateSrc: null }); }
            return;
          }
          if (st.padSwap) { usePush.setState({ selectedDrumPad: padIdx, padSwapSel: (t.pads?.[padIdx]?.source ?? padIdx) % padCount }); return; } // §6.4
          if (!filled) return;
          usePush.setState({ selectedDrumPad: padIdx });
          startNote(idx, note, trackpadVelocity() ?? velFromEvent(e));
        }}
        onPointerUp={() => s.heldPads[idx] && endNote(idx, note)}
        onPointerLeave={() => s.heldPads[idx] && endNote(idx, note)}
      >
        {hint && <span className="key-hint">{hint}</span>}
        {filled && <span className="pad-label">{s.padName(padIdx)}</span>}
      </button>
    );
  };

  /* ---- §6.1 loop-length pad (one page of steps each) ---- */
  const renderLenPad = (page: number, key: number) => {
    const inLoop = page < pages;
    const isPlayPage = play16 >= 0 && playPage === page;
    const isLocked = s.pageLock === page;
    return (
      <button
        key={key}
        className={`pad lenpad ${inLoop ? 'on' : ''} ${isPlayPage ? 'playpage' : ''} ${isLocked ? 'locked' : ''}`}
        style={{ '--pad-color': t.color } as React.CSSProperties}
        title={`Page ${page + 1} — tap: lock view · double-tap: loop = this page · hold + tap another: set loop · Delete held: clear page · Duplicate held: copy page`}
        onPointerDown={() => {
          const st = usePush.getState();
          if (st.deleteHeld) { st.clearPage(page); usePush.setState({ deleteConsumed: true }); return; } // §6.5
          if (st.duplicateHeld) { // §6.5 — copy a page of steps
            usePush.setState({ duplicateConsumed: true });
            if (st.dupPageSrc == null) usePush.setState({ dupPageSrc: page });
            else { st.copyPage(st.dupPageSrc, page); usePush.setState({ dupPageSrc: null }); }
            return;
          }
          if (st.heldLenPad != null && st.heldLenPad !== page) { st.setLoopPages(st.heldLenPad, page); return; } // §6.1 hold+tap
          const last = lastLenTap.current;
          lastLenTap.current = { page, at: performance.now() };
          if (last && last.page === page && performance.now() - last.at < 350) {
            st.setLoopPages(page, page); // §6.1 double-tap = exactly one page
            st.showMessage(`Loop: page ${page + 1}`);
            return;
          }
          usePush.setState({ heldLenPad: page });
        }}
        onPointerUp={() => {
          const st = usePush.getState();
          if (st.heldLenPad === page) {
            usePush.setState({ heldLenPad: null, pageLock: st.pageLock === page ? null : page }); // §6.1 single tap = view lock
          }
        }}
        onPointerLeave={() => usePush.getState().heldLenPad === page && usePush.setState({ heldLenPad: null })}
      />
    );
  };

  /* ---- §6.2 velocity pad ---- */
  const renderVelPad = (vi: number, key: number) => {
    const vel = VEL16[vi] / 127;
    const selected = Math.abs(s.selVelocity - vel) < 0.5 / 127;
    return (
      <button
        key={key}
        className={`pad velpad ${selected ? 'sel' : ''}`}
        style={{ '--vel': 0.18 + vel * 0.82 } as React.CSSProperties}
        title={`Velocity ${VEL16[vi]}`}
        onPointerDown={() => {
          const st = usePush.getState();
          usePush.setState({ selVelocity: vel });
          if (st.heldStep != null) { st.setStepVelocity(selNote, st.heldStep, vel); return; } // change a held step's velocity
          startNote(200 + vi, selNote, vel); // play (works with Repeat too)
        }}
        onPointerUp={() => endNote(200 + vi, selNote)}
        onPointerLeave={() => s.heldPads[200 + vi] && endNote(200 + vi, selNote)}
      >
        <span className="vel-num">{VEL16[vi]}</span>
      </button>
    );
  };

  /* ===== §6.3 — 64 Pads layout (quadrants of 16, bottom-left first) ===== */
  if (s.drumLayout === 2) {
    return (
      <div className="padgrid">
        {Array.from({ length: 64 }, (_, i) => {
          const row = Math.floor(i / 8);
          const col = i % 8;
          // hold Layout → top row shows the loop-length controls (§6.3)
          if (altActive && row === 0) return renderLenPad(col, i);
          const quad = (row < 4 ? 2 : 0) + (col < 4 ? 0 : 1); // BL=0 BR=1 TL=2 TR=3
          const dr = 3 - (row % 4);
          const padIdx = quad * 16 + dr * 4 + (col % 4);
          return renderDrumPad(padIdx, i);
        })}
      </div>
    );
  }

  /* ===== §6.1 Loop Selector / §6.2 16 Velocities ===== */
  // holding (or Shift-locking) Layout swaps the bottom-right area (§6.1/6.2)
  const rightArea: 'len' | 'vel' = (s.drumLayout === 0) !== altActive ? 'len' : 'vel';
  return (
    <div className="padgrid">
      {Array.from({ length: 64 }, (_, i) => {
        const row = Math.floor(i / 8);
        const col = i % 8;
        if (row < 4) return renderStep(row, col, i, keyHint('drum', row, col));
        if (col < 4) {
          const dr = 7 - row; // 3..0, bottom row = first sounds
          return renderDrumPad(s.drumBase + dr * 4 + col, i, keyHint('drum', row, col));
        }
        const local = (7 - row) * 4 + (col - 4); // bottom row first
        return rightArea === 'len' ? renderLenPad((row - 4) * 4 + (col - 4), i) : renderVelPad(local, i);
      })}
    </div>
  );
}

function NoteGrid() {
  const s = usePush();
  const t = s.tracks[s.selected];

  const velFromEvent = useCallback((e: React.PointerEvent) => {
    const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
    const y = (e.clientY - r.top) / r.height;
    return Math.min(1, Math.max(0.2, 1.1 - y));
  }, []);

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
