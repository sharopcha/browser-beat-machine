import { create } from 'zustand';
import type { Clip, Device, DeviceKind, Mode, SynthParams, Track } from '../types';
import { KITS } from '../types';
import { nodeAtPath, pathToNames, trailNames, type BNode } from './browseTree';

let nextDeviceId = 1;
export const mkDevice = (name: string, kind: DeviceKind, preset?: string): Device => ({
  id: nextDeviceId++, name, kind, muted: false, preset,
  fx: [0.25, 0.5, 0.5, 0.5, 0.3, 0.7, 0.4, 0.5],
});

/** Valid insert positions for a new device in a chain — §4.2:
 *  MIDI effects go before the instrument, audio effects after. */
export function insertRange(devices: Device[], kind: DeviceKind): [number, number] {
  const inst = devices.findIndex((d) => d.kind === 'instrument' || d.kind === 'drum_rack');
  if (kind === 'midi_effect') return [0, inst < 0 ? devices.length : inst];
  if (kind === 'audio_effect') return [inst < 0 ? 0 : inst + 1, devices.length];
  return [0, devices.length];
}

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
  devices: kind === 'drum'
    ? [mkDevice('Drum Rack', 'drum_rack')]
    : [mkDevice('Wavetable', 'instrument', name)],
  selectedDevice: 0,
  frozen: false,
  groupId: null,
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

  /* ===== §4.2 Working with Devices and Tracks ===== */
  deviceTabsOpen: boolean;      // parameter-tab row visible (display btn above device name)
  deviceTab: number;            // selected parameter tab
  muteHeld: boolean;            // Mute button held → device buttons mute devices
  deleteHeld: boolean;          // Delete button held → device buttons delete devices
  muteConsumed: boolean;        // a device action happened while held (skip normal action on release)
  deleteConsumed: boolean;
  heldDeviceBtn: number | null; // device display button held → encoders move the device
  swap: boolean;                // §4.2.1 Hot-Swap Mode
  preview: boolean;             // Hot-Swap preview toggle
  pendingDevice: { name: string; kind: DeviceKind } | null; // "Choose the position of …"
  pendingPos: number;
  trackOptions: number | null;  // §4.2.2 — track index whose options are open
  renaming: boolean;
  groupSel: number[];           // Shift-selected tracks for grouping

  set: (p: Partial<PushState>) => void;
  setParam: (key: keyof SynthParams, value: number) => void;
  selectTrack: (i: number) => void;
  toggleMute: () => void;
  toggleSolo: () => void;
  /* §4.2 actions */
  pressDeviceBtn: (i: number) => void;
  holdDeviceBtn: (i: number | null) => void;
  toggleDeviceMute: (i: number) => void;
  deleteDevice: (i: number) => void;
  moveDevice: (i: number, dir: 1 | -1) => void;
  setDeviceParam: (slot: number, value: number) => void;
  loadBrowseItem: (node: BNode, path: number[]) => void;
  movePending: (dir: 1 | -1) => void;
  confirmPending: () => void;
  toggleSwap: () => void;
  swapLoad: (dir?: 1 | -1) => void;
  openTrackOptions: (i: number) => void;
  closeTrackOptions: () => void;
  renameTrack: (name: string) => void;
  groupTracks: () => void;
  ungroupTrack: () => void;
  freezeTrack: () => void;
  bounceTrack: () => void;
  setTrackColor: (c: string) => void;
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

  deviceTabsOpen: false,
  deviceTab: 0,
  muteHeld: false,
  deleteHeld: false,
  muteConsumed: false,
  deleteConsumed: false,
  heldDeviceBtn: null,
  swap: false,
  preview: false,
  pendingDevice: null,
  pendingPos: 0,
  trackOptions: null,
  renaming: false,
  groupSel: [],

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
      deviceTabsOpen: false,
      deviceTab: 0,
      swap: false,
      trackOptions: null,
      renaming: false,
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

  toggleBrowse: () => set((s) => ({ browse: !s.browse, swap: false, browsePath: [], browseSel: 0, pendingDevice: null })),

  browseNav: (dir) => {
    const s = get();
    if (!s.browse && !s.swap) return;
    const items = nodeAtPath(s.browsePath).children ?? [];
    const sel = s.browseSel;
    if (dir === 'up') set({ browseSel: Math.max(0, sel - 1) });
    else if (dir === 'down') set({ browseSel: Math.min(items.length - 1, sel + 1) });
    else if (dir === 'left') {
      if (s.browsePath.length === 0) set({ browse: false, swap: false });
      else set({
        browsePath: s.browsePath.slice(0, -1),
        browseSel: s.browsePath[s.browsePath.length - 1] ?? 0,
      });
    } else { // right or enter
      const n = items[sel];
      if (!n) return;
      if (n.children?.length) set({ browsePath: [...s.browsePath, sel], browseSel: 0 });
      else if (dir === 'enter') {
        if (s.swap) get().swapLoad();
        else get().loadBrowseItem(n, [...s.browsePath, sel]);
      }
    }
  },

  /* ===== §4.2 Working with Devices and Tracks ===== */

  // Press the display button above a device's name.
  pressDeviceBtn: (i) => {
    const s = get();
    const t = s.tracks[s.selected];
    if (i >= t.devices.length) return;
    if (s.deleteHeld) { get().deleteDevice(i); set({ deleteConsumed: true }); return; }
    if (s.muteHeld) { get().toggleDeviceMute(i); set({ muteConsumed: true }); return; }
    if (s.swap) { set({ swap: false, browsePath: [], browseSel: 0 }); return; } // exit Hot-Swap
    if (i === t.selectedDevice) {
      set({ deviceTabsOpen: !s.deviceTabsOpen, deviceTab: 0 }); // show parameter tabs
    } else {
      const tracks = s.tracks.slice();
      tracks[s.selected] = { ...t, selectedDevice: i };
      set({ tracks, deviceTabsOpen: false, deviceTab: 0 });
    }
  },

  holdDeviceBtn: (i) => set({ heldDeviceBtn: i }),

  toggleDeviceMute: (i) =>
    set((s) => {
      const tracks = s.tracks.slice();
      const t = { ...tracks[s.selected] };
      const d = t.devices[i];
      if (!d) return {};
      t.devices = t.devices.slice();
      t.devices[i] = { ...d, muted: !d.muted };
      tracks[s.selected] = t;
      get().showMessage(`${d.name} ${d.muted ? 'unmuted' : 'muted'}`);
      return { tracks };
    }),

  deleteDevice: (i) => {
    get().pushUndo();
    set((s) => {
      const tracks = s.tracks.slice();
      const t = { ...tracks[s.selected] };
      const d = t.devices[i];
      if (!d) return {};
      t.devices = t.devices.filter((_, j) => j !== i);
      t.selectedDevice = Math.max(0, Math.min(t.selectedDevice, t.devices.length - 1));
      tracks[s.selected] = t;
      get().showMessage(`${d.name} deleted`);
      return { tracks, deviceTabsOpen: false };
    });
  },

  // Hold the device's display button and turn any encoder — §4.2 move an effect.
  moveDevice: (i, dir) =>
    set((s) => {
      const tracks = s.tracks.slice();
      const t = { ...tracks[s.selected] };
      const d = t.devices[i];
      if (!d || (d.kind !== 'audio_effect' && d.kind !== 'midi_effect')) return {};
      const j = i + dir;
      const [lo, hi] = insertRange(t.devices.filter((_, k) => k !== i), d.kind);
      const target = Math.max(lo, Math.min(hi, j));
      if (target === i || j < 0 || j >= t.devices.length) return {};
      const devs = t.devices.slice();
      devs.splice(i, 1);
      devs.splice(target, 0, d);
      t.devices = devs;
      if (t.selectedDevice === i) t.selectedDevice = target;
      tracks[s.selected] = t;
      return { tracks, heldDeviceBtn: target };
    }),

  setDeviceParam: (slot, value) =>
    set((s) => {
      const tracks = s.tracks.slice();
      const t = { ...tracks[s.selected] };
      const i = t.selectedDevice;
      const d = t.devices[i];
      if (!d) return {};
      t.devices = t.devices.slice();
      const fx = d.fx.slice();
      fx[slot] = Math.min(1, Math.max(0, value));
      t.devices[i] = { ...d, fx };
      tracks[s.selected] = t;
      return { tracks };
    }),

  // Load a leaf picked in Browse Mode (manual §4.1/§4.2).
  loadBrowseItem: (node, path) => {
    const s = get();
    const names = trailNames(path);
    const t = s.tracks[s.selected];
    const close = { browse: false as const, browsePath: [], browseSel: 0 };

    const isAudioFx = names.includes('Audio Effects');
    const isMidiFx = names.includes('MIDI Effects');
    if (isAudioFx || isMidiFx) {
      const kind: DeviceKind = isAudioFx ? 'audio_effect' : 'midi_effect';
      // §4.2 — MIDI fx default before the instrument, audio fx after;
      // then let the user choose the exact position in the chain.
      const [, hi] = insertRange(t.devices, kind);
      set({ ...close, pendingDevice: { name: node.name, kind }, pendingPos: hi, deviceTabsOpen: false });
      return;
    }

    if (names.includes('Drums')) {
      const ki = KITS.findIndex((k) => k.name === node.name);
      if (ki >= 0 && t.kind === 'drum') {
        set({ ...close, sampleKit: ki });
        void import('../audio/engine').then((m) => m.engine.loadKit(ki)); // avoid circular import
        get().showMessage(`Loaded ${node.name}`);
        return;
      }
    }

    // Instruments / Sounds / Collections → replace the track's instrument
    get().pushUndo();
    set((st) => {
      const tracks = st.tracks.slice();
      const tr = { ...tracks[st.selected] };
      const instName = names.includes('Instruments') && names.length >= 2 ? names[names.indexOf('Instruments') + 1] ?? node.name : node.name;
      const inst = mkDevice(
        names.includes('Drift') ? 'Drift' : instName,
        tr.kind === 'drum' ? 'drum_rack' : 'instrument',
        node.name,
      );
      const idx = tr.devices.findIndex((d) => d.kind === 'instrument' || d.kind === 'drum_rack');
      tr.devices = tr.devices.slice();
      if (idx >= 0) tr.devices[idx] = inst; else tr.devices.unshift(inst);
      tr.selectedDevice = Math.max(0, idx);
      tracks[st.selected] = tr;
      return { tracks, ...close };
    });
    get().showMessage(`Loaded ${node.name}`);
  },

  movePending: (dir) =>
    set((s) => {
      if (!s.pendingDevice) return {};
      const [lo, hi] = insertRange(s.tracks[s.selected].devices, s.pendingDevice.kind);
      return { pendingPos: Math.max(lo, Math.min(hi, s.pendingPos + dir)) };
    }),

  confirmPending: () => {
    const s = get();
    if (!s.pendingDevice) return;
    get().pushUndo();
    set((st) => {
      const tracks = st.tracks.slice();
      const t = { ...tracks[st.selected] };
      const devs = t.devices.slice();
      devs.splice(st.pendingPos, 0, mkDevice(st.pendingDevice!.name, st.pendingDevice!.kind));
      t.devices = devs;
      t.selectedDevice = st.pendingPos;
      tracks[st.selected] = t;
      return { tracks, pendingDevice: null };
    });
    get().showMessage(`${s.pendingDevice.name} added`);
  },

  /* ===== §4.2.1 Hot-Swap Mode ===== */

  toggleSwap: () => {
    const s = get();
    if (s.swap) { set({ swap: false, browsePath: [], browseSel: 0 }); return; }
    const t = s.tracks[s.selected];
    const d = t.devices[t.selectedDevice];
    // Open the browser at the category the device came from.
    let path: number[];
    if (!d) path = [];
    else if (d.kind === 'drum_rack') path = pathToNames('Device', 'Drums');
    else if (d.kind === 'audio_effect') path = pathToNames('Device', 'Audio Effects');
    else if (d.kind === 'midi_effect') path = pathToNames('Device', 'MIDI Effects');
    else if (d.name === 'Drift') path = pathToNames('Device', 'Instruments', 'Drift', 'Bass');
    else path = pathToNames('Device', 'Instruments');
    // highlight the current preset/device if it is in the list
    const items = nodeAtPath(path).children ?? [];
    const sel = Math.max(0, items.findIndex((n) => n.name === (d?.preset ?? d?.name)));
    set({ swap: true, browse: false, browsePath: path, browseSel: sel, deviceTabsOpen: false, pendingDevice: null });
  },

  // Load the selected (or next/previous) item without leaving Hot-Swap — §4.2.1.
  swapLoad: (dir) => {
    const s = get();
    if (!s.swap) return;
    const items = nodeAtPath(s.browsePath).children ?? [];
    let sel = s.browseSel;
    if (dir) sel = Math.max(0, Math.min(items.length - 1, sel + dir));
    const n = items[sel];
    if (!n) return;
    if (n.children?.length) { set({ browsePath: [...s.browsePath, sel], browseSel: 0 }); return; }
    set((st) => {
      const tracks = st.tracks.slice();
      const t = { ...tracks[st.selected] };
      const i = t.selectedDevice;
      const d = t.devices[i];
      if (!d) return {};
      t.devices = t.devices.slice();
      const isDrift = trailNames(st.browsePath).includes('Drift');
      t.devices[i] = { ...d, name: isDrift ? 'Drift' : d.kind === 'audio_effect' || d.kind === 'midi_effect' ? n.name : d.name, preset: n.name };
      tracks[st.selected] = t;
      return { tracks, browseSel: sel };
    });
    // hot-swapping a Drum Rack kit also loads the samples
    const d = get().tracks[get().selected].devices[get().tracks[get().selected].selectedDevice];
    if (d?.kind === 'drum_rack') {
      const ki = KITS.findIndex((k) => k.name === n.name);
      if (ki >= 0) {
        set({ sampleKit: ki });
        void import('../audio/engine').then((m) => m.engine.loadKit(ki));
      }
    }
    get().showMessage(`Loaded ${n.name}`);
  },

  /* ===== §4.2.2 Track Options ===== */

  openTrackOptions: (i) =>
    set((s) => ({
      trackOptions: i,
      groupSel: s.groupSel.includes(i) ? s.groupSel : [...s.groupSel, i],
      renaming: false,
      browse: false, swap: false, pendingDevice: null, deviceTabsOpen: false,
    })),

  closeTrackOptions: () => set({ trackOptions: null, groupSel: [], renaming: false }),

  renameTrack: (name) => {
    const s = get();
    if (s.trackOptions == null || !name.trim()) { set({ renaming: false }); return; }
    get().pushUndo();
    set((st) => {
      const tracks = st.tracks.slice();
      tracks[st.trackOptions!] = { ...tracks[st.trackOptions!], name: name.trim() };
      return { tracks, renaming: false };
    });
    get().showMessage(`Renamed to ${name.trim()}`);
  },

  groupTracks: () => {
    const s = get();
    if (s.groupSel.length < 2) { get().showMessage('Hold Shift and select more tracks to group'); return; }
    get().pushUndo();
    const gid = Date.now();
    set((st) => {
      const tracks = st.tracks.map((t, i) => (st.groupSel.includes(i) ? { ...t, groupId: gid } : t));
      return { tracks, trackOptions: null, groupSel: [] };
    });
    get().showMessage(`Grouped ${s.groupSel.length} tracks`);
  },

  ungroupTrack: () => {
    const s = get();
    if (s.trackOptions == null) return;
    const gid = s.tracks[s.trackOptions].groupId;
    if (gid == null) return;
    get().pushUndo();
    set((st) => ({
      tracks: st.tracks.map((t) => (t.groupId === gid ? { ...t, groupId: null } : t)),
      trackOptions: null, groupSel: [],
    }));
    get().showMessage('Ungrouped');
  },

  freezeTrack: () => {
    const s = get();
    if (s.trackOptions == null) return;
    get().pushUndo();
    set((st) => {
      const tracks = st.tracks.slice();
      const t = tracks[st.trackOptions!];
      tracks[st.trackOptions!] = { ...t, frozen: !t.frozen };
      get().showMessage(t.frozen ? 'Track unfrozen' : 'Track frozen');
      return { tracks, trackOptions: null, groupSel: [] };
    });
  },

  bounceTrack: () => {
    const s = get();
    if (s.trackOptions == null) return;
    const t = s.tracks[s.trackOptions];
    if (!t.frozen) { get().showMessage('Freeze the track before flattening'); return; }
    get().pushUndo();
    set((st) => {
      const tracks = st.tracks.slice();
      const tr = { ...tracks[st.trackOptions!] };
      tr.frozen = false;
      tr.devices = []; // §4.2.2 Flatten replaces clips and devices with samples
      tr.selectedDevice = 0;
      tracks[st.trackOptions!] = tr;
      return { tracks, trackOptions: null, groupSel: [] };
    });
    get().showMessage('Track flattened');
  },

  setTrackColor: (c) => {
    const s = get();
    if (s.trackOptions == null) return;
    get().pushUndo();
    set((st) => {
      const tracks = st.tracks.slice();
      tracks[st.trackOptions!] = { ...tracks[st.trackOptions!], color: c };
      return { tracks };
    });
  },
}));
