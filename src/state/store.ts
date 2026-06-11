import { create } from 'zustand';
import type { Clip, Mode, SynthParams, Track } from '../types';
import { nodeAtPath } from './browseTree';

const emptyClip = (): Clip => ({ exists: false, notes: [], length: 32 });

const mkParams = (p: Partial<SynthParams> = {}): SynthParams => ({
  oscMix: 0.5, table: 1, position: 0.51, filterType: 0,
  freq: 0.75, res: 0.0, modTime: 0.26, modAmt: 0.68, ...p,
});

const demo = (notes: [number, number, number][], length = 32): Clip => ({
  exists: true,
  length,
  notes: notes.map(([step, note, vel]) => ({ step, note, vel })),
});

// 16-step (x2) demo patterns
const kickFour = (note: number) =>
  [0, 8, 16, 24].map((s) => [s, note, 1] as [number, number, number]);

const mkTrack = (name: string, color: string, kind: Track['kind'], params: Partial<SynthParams>, clip0?: Clip): Track => ({
  name, color, kind, params: mkParams(params), volume: 0.8, mute: false, solo: false,
  clips: [clip0 ?? emptyClip(), ...Array.from({ length: 7 }, emptyClip)],
  playingClip: -1,
});

const initTracks: Track[] = [
  mkTrack('808s', '#f5f5f0', 'drum', {}, demo([
    ...kickFour(36), [4, 42, 0.5], [12, 42, 0.5], [20, 42, 0.5], [28, 42, 0.6],
    [8, 38, 0.9], [24, 38, 0.9], [30, 39, 0.7],
  ])),
  mkTrack('O Pads', '#3b82f6', 'synth', { table: 1, position: 0.51 }, demo([
    [0, 48, 0.7], [0, 55, 0.6], [0, 60, 0.6], [16, 53, 0.7], [16, 60, 0.6], [16, 65, 0.55],
  ])),
  mkTrack('Reece', '#a78bfa', 'synth', { table: 2, oscMix: 0.7, freq: 0.5, res: 0.3 }, demo([
    [0, 36, 0.8], [12, 36, 0.6], [16, 34, 0.8], [28, 39, 0.7],
  ])),
  mkTrack('Bass', '#38bdf8', 'synth', { table: 0, freq: 0.45, oscMix: 0.2 }, demo([
    [0, 36, 0.9], [6, 36, 0.5], [8, 43, 0.8], [14, 41, 0.6], [16, 36, 0.9], [24, 31, 0.8], [30, 34, 0.6],
  ])),
  mkTrack('Vocal', '#34d399', 'synth', { table: 3, freq: 0.8 }),
  mkTrack('FX', '#60a5fa', 'synth', { table: 4, modAmt: 0.9, modTime: 0.6 }),
  mkTrack('MoogPhatty', '#4ade80', 'synth', { table: 5, freq: 0.55, res: 0.45 }),
  mkTrack('Drum Machine', '#fb923c', 'drum', {}, demo([
    [2, 42, 0.4], [6, 42, 0.4], [10, 42, 0.4], [14, 46, 0.5],
    [18, 42, 0.4], [22, 42, 0.4], [26, 42, 0.4], [30, 46, 0.5],
  ])),
];

export interface PushState {
  tracks: Track[];
  selected: number;
  mode: Mode;
  prevMode: Mode;
  scaleIndex: number;
  root: number;
  octave: number; // base octave offset
  layout: number;
  selectedDrumPad: number; // 0..15
  bpm: number;
  swing: number;
  playing: boolean;
  recording: boolean;
  metronome: boolean;
  accent: boolean;
  repeat: boolean;
  repeatRate: number;
  fixedLength: boolean;
  automate: boolean;
  lock: boolean;
  stopMode: boolean;
  shift: boolean;
  selectHeld: boolean;
  currentStep: number;
  masterVolume: number;
  sampleKit: number;   // index into KITS — 0 = synthesized
  kitLoading: boolean;
  pitchBend: number; // -1..1
  message: string | null;
  browse: boolean;     // Browse Mode (Add button) — manual §4.1
  browsePath: number[]; // child indices from BROWSE_ROOT to the current level
  browseSel: number;    // highlighted item index at the current level
  heldPads: Record<number, boolean>;
  lastTap: number;
  undoStack: { tracks: Track[] }[];

  set: (p: Partial<PushState>) => void;
  setParam: (key: keyof SynthParams, value: number) => void;
  selectTrack: (i: number) => void;
  toggleMute: () => void;
  toggleSolo: () => void;
  toggleStep: (trackIdx: number, note: number, step: number, vel?: number) => void;
  recordNote: (note: number, vel: number) => void;
  launchClip: (t: number, scene: number) => void;
  stopClip: (t: number) => void;
  tapTempo: () => void;
  pushUndo: () => void;
  undo: () => void;
  newClip: () => void;
  deleteClip: () => void;
  duplicateClip: () => void;
  doubleLoop: () => void;
  quantizeClip: () => void;
  showMessage: (m: string) => void;
  toggleBrowse: () => void;
  browseNav: (dir: 'up' | 'down' | 'left' | 'right' | 'enter') => void;
}

let msgTimer: ReturnType<typeof setTimeout> | null = null;

export const usePush = create<PushState>((set, get) => ({
  tracks: initTracks,
  selected: 1,
  mode: 'note',
  prevMode: 'note',
  scaleIndex: 1,
  root: 0,
  octave: 3,
  layout: 0,
  selectedDrumPad: 0,
  bpm: 120,
  swing: 0,
  playing: false,
  recording: false,
  metronome: false,
  accent: false,
  repeat: false,
  repeatRate: 3,
  fixedLength: false,
  automate: true,
  lock: false,
  stopMode: false,
  shift: false,
  selectHeld: false,
  currentStep: -1,
  masterVolume: 0.85,
  sampleKit: 0,
  kitLoading: false,
  pitchBend: 0,
  message: null,
  browse: false,
  browsePath: [],
  browseSel: 0,
  heldPads: {},
  lastTap: 0,
  undoStack: [],

  set: (p) => set(p),

  setParam: (key, value) =>
    set((s) => {
      const tracks = s.tracks.slice();
      const t = { ...tracks[s.selected] };
      let v: number;
      if (key === 'table') v = Math.min(5, Math.max(0, Math.round(value)));
      else if (key === 'filterType') v = Math.min(2, Math.max(0, Math.round(value)));
      else v = Math.min(1, Math.max(0, value));
      t.params = { ...t.params, [key]: v };
      tracks[s.selected] = t;
      return { tracks };
    }),

  selectTrack: (i) =>
    set((s) => ({
      selected: i,
      mode: s.mode === 'session' ? 'session' : s.tracks[i].kind === 'drum' ? 'drum' : 'note',
    })),

  toggleMute: () =>
    set((s) => {
      const tracks = s.tracks.slice();
      tracks[s.selected] = { ...tracks[s.selected], mute: !tracks[s.selected].mute };
      return { tracks };
    }),

  toggleSolo: () =>
    set((s) => {
      const tracks = s.tracks.slice();
      tracks[s.selected] = { ...tracks[s.selected], solo: !tracks[s.selected].solo };
      return { tracks };
    }),

  toggleStep: (trackIdx, note, step, vel = 0.8) => {
    get().pushUndo();
    set((s) => {
      const tracks = s.tracks.slice();
      const t = { ...tracks[trackIdx] };
      const ci = t.playingClip >= 0 ? t.playingClip : 0;
      const clip = { ...t.clips[ci] };
      const idx = clip.notes.findIndex((n) => n.step === step && n.note === note);
      clip.notes = clip.notes.slice();
      if (idx >= 0) clip.notes.splice(idx, 1);
      else clip.notes.push({ step, note, vel: s.accent ? 1 : vel });
      clip.exists = true;
      t.clips = t.clips.slice();
      t.clips[ci] = clip;
      tracks[trackIdx] = t;
      return { tracks };
    });
  },

  recordNote: (note, vel) =>
    set((s) => {
      if (!s.recording || !s.playing) return {};
      const tracks = s.tracks.slice();
      const t = { ...tracks[s.selected] };
      const ci = t.playingClip >= 0 ? t.playingClip : 0;
      const clip = { ...t.clips[ci] };
      const step = ((s.currentStep % clip.length) + clip.length) % clip.length;
      if (!clip.notes.some((n) => n.step === step && n.note === note)) {
        clip.notes = [...clip.notes, { step, note, vel: s.accent ? 1 : vel }];
      }
      clip.exists = true;
      t.clips = t.clips.slice();
      t.clips[ci] = clip;
      if (t.playingClip < 0) t.playingClip = ci;
      tracks[s.selected] = t;
      return { tracks };
    }),

  launchClip: (ti, scene) =>
    set((s) => {
      const tracks = s.tracks.slice();
      const t = { ...tracks[ti] };
      if (!t.clips[scene].exists) {
        // create empty clip and arm it
        t.clips = t.clips.slice();
        t.clips[scene] = { exists: true, notes: [], length: 32 };
      }
      t.playingClip = scene;
      tracks[ti] = t;
      return { tracks, playing: true };
    }),

  stopClip: (ti) =>
    set((s) => {
      const tracks = s.tracks.slice();
      tracks[ti] = { ...tracks[ti], playingClip: -1 };
      return { tracks };
    }),

  tapTempo: () => {
    const now = performance.now();
    const { lastTap } = get();
    if (lastTap && now - lastTap < 2000) {
      const bpm = Math.min(220, Math.max(40, Math.round(60000 / (now - lastTap))));
      set({ bpm, lastTap: now });
      get().showMessage(`Tempo ${bpm} BPM`);
    } else {
      set({ lastTap: now });
      get().showMessage('Tap again…');
    }
  },

  pushUndo: () =>
    set((s) => ({
      undoStack: [...s.undoStack.slice(-19), { tracks: s.tracks }],
    })),

  undo: () =>
    set((s) => {
      if (!s.undoStack.length) return {};
      const last = s.undoStack[s.undoStack.length - 1];
      return { tracks: last.tracks, undoStack: s.undoStack.slice(0, -1) };
    }),

  newClip: () => {
    get().pushUndo();
    set((s) => {
      const tracks = s.tracks.slice();
      const t = { ...tracks[s.selected] };
      const scene = t.clips.findIndex((c) => !c.exists);
      const ci = scene >= 0 ? scene : 0;
      t.clips = t.clips.slice();
      t.clips[ci] = { exists: true, notes: [], length: s.fixedLength ? 16 : 32 };
      t.playingClip = ci;
      tracks[s.selected] = t;
      return { tracks, recording: true };
    });
    get().showMessage('New clip');
  },

  deleteClip: () => {
    get().pushUndo();
    set((s) => {
      const tracks = s.tracks.slice();
      const t = { ...tracks[s.selected] };
      const ci = t.playingClip >= 0 ? t.playingClip : 0;
      t.clips = t.clips.slice();
      t.clips[ci] = emptyClip();
      tracks[s.selected] = t;
      return { tracks };
    });
    get().showMessage('Clip deleted');
  },

  duplicateClip: () => {
    get().pushUndo();
    set((s) => {
      const tracks = s.tracks.slice();
      const t = { ...tracks[s.selected] };
      const ci = t.playingClip >= 0 ? t.playingClip : 0;
      const free = t.clips.findIndex((c) => !c.exists);
      if (free < 0) return {};
      t.clips = t.clips.slice();
      t.clips[free] = { ...t.clips[ci], notes: t.clips[ci].notes.map((n) => ({ ...n })) };
      tracks[s.selected] = t;
      return { tracks };
    });
    get().showMessage('Clip duplicated');
  },

  doubleLoop: () => {
    get().pushUndo();
    set((s) => {
      const tracks = s.tracks.slice();
      const t = { ...tracks[s.selected] };
      const ci = t.playingClip >= 0 ? t.playingClip : 0;
      const clip = { ...t.clips[ci] };
      if (!clip.exists || clip.length >= 128) return {};
      clip.notes = [...clip.notes, ...clip.notes.map((n) => ({ ...n, step: n.step + clip.length }))];
      clip.length *= 2;
      t.clips = t.clips.slice();
      t.clips[ci] = clip;
      tracks[s.selected] = t;
      return { tracks };
    });
    get().showMessage('Loop doubled');
  },

  quantizeClip: () => {
    get().pushUndo();
    set((s) => {
      const tracks = s.tracks.slice();
      const t = { ...tracks[s.selected] };
      const ci = t.playingClip >= 0 ? t.playingClip : 0;
      const clip = { ...t.clips[ci] };
      clip.notes = clip.notes.map((n) => ({ ...n, step: Math.round(n.step / 2) * 2 }));
      t.clips = t.clips.slice();
      t.clips[ci] = clip;
      tracks[s.selected] = t;
      return { tracks };
    });
    get().showMessage('Quantized 1/8');
  },

  showMessage: (m) => {
    if (msgTimer) clearTimeout(msgTimer);
    set({ message: m });
    msgTimer = setTimeout(() => set({ message: null }), 1800);
  },

  toggleBrowse: () => set((s) => ({ browse: !s.browse, browsePath: [], browseSel: 0 })),

  browseNav: (dir) => {
    const s = get();
    if (!s.browse) return;
    const items = nodeAtPath(s.browsePath).children ?? [];
    const sel = s.browseSel;
    if (dir === 'up') set({ browseSel: Math.max(0, sel - 1) });
    else if (dir === 'down') set({ browseSel: Math.min(items.length - 1, sel + 1) });
    else if (dir === 'left') {
      if (s.browsePath.length === 0) set({ browse: false });
      else set({
        browsePath: s.browsePath.slice(0, -1),
        browseSel: s.browsePath[s.browsePath.length - 1] ?? 0,
      });
    } else { // right or enter
      const n = items[sel];
      if (!n) return;
      if (n.children?.length) set({ browsePath: [...s.browsePath, sel], browseSel: 0 });
      else if (dir === 'enter') {
        get().showMessage(`Loaded ${n.name}`);
        set({ browse: false, browsePath: [], browseSel: 0 });
      }
    }
  },
}));
