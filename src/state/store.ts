import { create } from 'zustand';
import type { Chain, Clip, Device, DeviceKind, Macro, Mode, PadCfg, SynthParams, Track } from '../types';
import { DRUM_LAYOUTS, DRUM_NAMES, isRack, isTripletSize, KITS, RACK_NAMES, STEP_TICKS, WAVETABLE_LABELS, EFFECT_PARAM_LABELS } from '../types';

/** §6.5 — one step pad's length in 16th-note units at the current step size. */
export const stepLen16 = (s: { stepSize: number }) => STEP_TICKS[s.stepSize] / 6;
/** §6.1 — steps per sequencer page (triplets disable the right two columns). */
export const padsPerPage = (s: { stepSize: number }) => (isTripletSize(s.stepSize) ? 12 : 16);
/** §6.1 — one page's length in 16th-note units. */
export const pageSteps16 = (s: { stepSize: number }) => padsPerPage(s) * stepLen16(s);
import { nodeAtPath, pathToNames, trailNames, rebuildPacksNode, rebuildUserLibraryNode, type BNode } from './browseTree';
import {
  autoSetName, fetchPackIndex, filesFor, haveIndex, loadPackStates, loadPresets, loadSets,
  packDef, packSizeLabel, packUrls, persistPackStates, persistPresets, persistSets,
  presetAutoName, uid,
  type PackState, type SavedSet, type SetData, type UserPreset,
} from './library';

let nextDeviceId = 1;
export const mkDevice = (name: string, kind: DeviceKind, preset?: string): Device => ({
  id: nextDeviceId++, name, kind, muted: false, preset,
  fx: [0.25, 0.5, 0.5, 0.5, 0.3, 0.7, 0.4, 0.5],
  ...(kind.endsWith('_rack') ? { macros: mkMacros(), selectedChain: 0, variations: [], chains: kind === 'drum_rack' ? mkDrumChains() : [] } : {}),
});

/** 16 empty macros — §4.3.1. */
export const mkMacros = (): Macro[] =>
  Array.from({ length: 16 }, () => ({ name: null, value: 0, min: 0, max: 1, mappings: [] }));

/** Default Drum-Rack pad chains (each pad = one Simpler) — §4.3. */
const mkDrumChains = (): Chain[] =>
  ['kikm', 'twck', 'pop', 'clp lo', 'clp', 'rppl'].map((n) => ({
    name: n, devices: [mkDevice('Simpler', 'instrument', n)],
  }));

/* ===== §4.3 flattened device list (Racks expand into their selected chain) ===== */

export interface FlatEntry {
  d: Device;
  parent: Device | null; // the Rack this device sits in (null = top level)
  pos: number;           // index within its container (track.devices or chain.devices)
}

export function flatDevices(t: Track, expanded: number[]): FlatEntry[] {
  const out: FlatEntry[] = [];
  t.devices.forEach((d, i) => {
    out.push({ d, parent: null, pos: i });
    if (isRack(d) && d.kind !== 'drum_rack' && expanded.includes(d.id)) {
      const c = d.chains?.[d.selectedChain ?? 0];
      c?.devices.forEach((cd, j) => out.push({ d: cd, parent: d, pos: j }));
    }
  });
  return out;
}

/** Immutably apply `fn` to the device at flat index `i` (return null to delete). */
function updateFlat(t: Track, expanded: number[], i: number, fn: (d: Device) => Device | null): Track {
  const e = flatDevices(t, expanded)[i];
  if (!e) return t;
  const next = { ...t, devices: t.devices.slice() };
  if (!e.parent) {
    const r = fn(next.devices[e.pos]);
    if (r === null) next.devices.splice(e.pos, 1);
    else next.devices[e.pos] = r;
  } else {
    const ri = next.devices.findIndex((d) => d.id === e.parent!.id);
    const rack = { ...next.devices[ri] };
    const chains = (rack.chains ?? []).slice();
    const ci = rack.selectedChain ?? 0;
    const chain = { ...chains[ci], devices: chains[ci].devices.slice() };
    const r = fn(chain.devices[e.pos]);
    if (r === null) chain.devices.splice(e.pos, 1);
    else chain.devices[e.pos] = r;
    chains[ci] = chain;
    rack.chains = chains;
    next.devices[ri] = rack;
  }
  return next;
}

/** Immutably replace the device with `id` anywhere in the track (top level or inside Rack chains). */
function updateDeviceById(t: Track, id: number, fn: (d: Device) => Device): Track {
  const devices = t.devices.map((d) => {
    if (d.id === id) return fn(d);
    if (isRack(d) && d.chains?.some((c) => c.devices.some((cd) => cd.id === id))) {
      return {
        ...d,
        chains: d.chains.map((c) => ({
          ...c,
          devices: c.devices.map((cd) => (cd.id === id ? fn(cd) : cd)),
        })),
      };
    }
    return d;
  });
  return { ...t, devices };
}

const PKEYS: (keyof SynthParams)[] = ['oscMix', 'table', 'position', 'filterType', 'freq', 'res', 'modTime', 'modAmt'];

/** Apply a macro mapping at scaled value `v` (0..1) — §4.3.1. */
function applyMapping(t: Track, m: { deviceId: number; device: string; slot: number }, v: number): Track {
  // The track's main instrument drives the actual synth params.
  const target = flatAll(t).find((d) => d.id === m.deviceId);
  if (!target) return t;
  if (target.kind === 'instrument' && target.name !== 'Simpler') {
    const key = PKEYS[m.slot];
    const val = key === 'table' ? Math.round(v * 5) : key === 'filterType' ? Math.round(v * 2) : v;
    return { ...t, params: { ...t.params, [key]: val } };
  }
  return updateDeviceById(t, m.deviceId, (d) => {
    const fx = d.fx.slice();
    fx[m.slot] = v;
    return { ...d, fx };
  });
}

/** Every device in the track, including those nested in Rack chains. */
export function flatAll(t: Track): Device[] {
  const out: Device[] = [];
  const walk = (ds: Device[]) => ds.forEach((d) => { out.push(d); d.chains?.forEach((c) => walk(c.devices)); });
  walk(t.devices);
  return out;
}

/** Encoder labels for a device's main page. */
export function paramLabels(d: Device): string[] {
  if (d.kind === 'instrument') return d.name === 'Simpler' ? ['Zoom', 'Start', 'End', 'Fade In', 'Fade Out', 'Transpose', 'Gain', 'Mode'] : WAVETABLE_LABELS;
  return EFFECT_PARAM_LABELS[d.name] ?? ['P1', 'P2', 'P3', 'P4', 'P5', 'P6', 'P7', 'P8'];
}

/** Display name for a macro — §4.3.1.1 naming rules. */
export function macroName(m: Macro, i: number): string {
  if (m.name) return m.name;
  if (m.mappings.length === 1) return m.mappings[0].param;
  return `Macro ${i + 1}`;
}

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
  pads: {},
});

const mkInitTracks = (demos = true): Track[] => initTracksTemplate().map((t) => (
  demos ? t : { ...t, clips: Array.from({ length: 8 }, emptyClip), playingClip: -1 }
));

const initTracksTemplate = (): Track[] => [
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

const initTracks: Track[] = mkInitTracks(true);

/** §5.1 — what a saved Set snapshots. */
const snapshotSet = (s: PushState): SetData => JSON.parse(JSON.stringify({
  tracks: s.tracks, bpm: s.bpm, swing: s.swing, sampleKit: s.sampleKit, activePack: s.activePack,
  scaleIndex: s.scaleIndex, root: s.root, octave: s.octave, layout: s.layout, selected: s.selected,
})) as SetData;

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

  /* ===== §4.3 Working with Racks ===== */
  deviceSel: number[];          // Shift-selected flat device indices → Group/Ungroup screen
  expandedRacks: number[];      // ids of unfolded Instrument/Effect Racks
  chainsOpen: boolean;          // held rack button → chain row in the lower display
  drumPadsOpen: boolean;        // expanded Drum Rack pad row
  drumChainSel: number | null;  // selected pad chain (params shown for its device)
  convertOpen: boolean;         // Convert button screen
  /* §4.3.1 Macros */
  touchedEnc: number | null;    // last tapped encoder column → Map/Unmap/Edit options
  macroMap: boolean;            // Macro Map mode
  macroSource: { deviceId: number; device: string; slot: number; param: string } | null;
  macroBank: 0 | 1;             // ● / ●● parameter bank
  macroEdit: number | null;     // §4.3.1.2 — macro index open in the Edit screen
  macroRenaming: boolean;
  rackJogSel: number;           // jog selection: 0 Randomize · 1 Add Variation · 2+ variations
  variationOpts: number | null; // §4.3.1.4 — variation with Rename/Delete/Overwrite open
  variationRenaming: boolean;

  /* ===== §5 Managing Sets, Projects, Presets, and Packs ===== */
  sets: SavedSet[];             // §5.1 — Set Library (persisted)
  setsOpen: boolean;            // Sets button screen
  setsSel: number;              // highlighted Set in the list
  setSortBy: 'date' | 'name';   // §5.1.5 — third-encoder sort field
  setSortAsc: boolean;
  currentSetId: string | null;  // open Set (null = unsaved new Set)
  currentSetName: string;
  dirty: boolean;               // unsaved changes (red dot)
  userPresets: UserPreset[];    // §5.2 — User Library (persisted)
  packStates: Record<string, PackState>; // §5.4 (persisted: installed only)
  activePack: string | null;    // installed pack driving the drum pads
  fileCtx: { kind: 'set' | 'preset' | 'pack'; id: string } | null; // §5.3 context menu
  fileMode: 'menu' | 'confirm' | 'rename';
  saveHeld: boolean;            // §5.2 — hold Save + device button saves a preset
  saveConsumed: boolean;
  duplicateHeld: boolean;       // §5.1.3 — hold Duplicate + Save = new Project
  duplicateConsumed: boolean;
  sessionHeld: boolean;         // §5.1 — hold Session + New = new Set
  browseRev: number;            // bump to re-render after dynamic tree rebuilds

  /* ===== §6 Playing and Programming Beats ===== */
  drumLayout: number;           // §6.1–6.3 — 0 Loop Selector · 1 16 Velocities · 2 64 Pads
  layoutAlt: boolean;           // hold Layout → momentary alternate bottom-right area
  layoutLocked: boolean;        // Shift+Layout → lock the alternate area
  drumBase: number;             // §6.1 — first sound shown in the 16-pad window (Octave/touch strip)
  stepSize: number;             // §6.5 — index into STEP_SIZES (Scenes buttons); default 1/16
  pageLock: number | null;      // §6.1 — single-tap loop-length pad locks the view to a page
  selVelocity: number;          // §6.2 — velocity (0..1) used when adding steps
  heldStep: number | null;      // §6.2 — step (16ths) held while choosing a velocity pad
  soloHeld: boolean;            // §6.5 — hold Solo + tap pad solos that sound
  soloConsumed: boolean;
  padColorPick: number | null;  // §6.4.1 — Shift+tap pad → "Select a color for: X"
  padOptsOpen: boolean;         // §6.4.1 — pad tab toggled to Choke/Transpose view
  padDeviceSel: boolean;        // §6.4 — ▢ pad selected in Device View (vs whole Rack)
  padSwap: boolean;             // §6.4 — Hot-Swap only the selected pad (pad flashes)
  padSwapSel: number;           // highlighted sound in the per-pad swap list
  clipView: boolean;            // §6.1 — Clip button
  clipNoteSel: number | null;   // note index selected in Clip View (Nudge/Length/Velocity)
  duplicateSrc: number | null;  // §6.4.1 — Duplicate-held copy source pad
  dupPageSrc: number | null;    // §6.5 — Duplicate-held copy source page
  heldLenPad: number | null;    // §6.1 — held loop-length pad (hold + tap sets the range)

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
  /* §4.3 actions */
  toggleDeviceSel: (i: number) => void;
  groupDevices: () => void;
  ungroupDevice: () => void;
  convertToDrumRack: () => void;
  toggleRackExpand: (i: number) => void;
  selectChain: (ci: number) => void;
  selectDrumChain: (ci: number) => void;
  /* §4.3.1 macro actions */
  setMacro: (idx: number, v: number) => void;
  startMacroMap: () => void;
  mapToMacro: (idx: number) => void;
  unmapMacro: (idx: number) => void;
  renameMacro: (name: string) => void;
  setMacroRange: (which: 'min' | 'max' | 'value', v: number) => void;
  deleteMacroMap: () => void;
  randomizeMacros: () => void;
  addVariation: () => void;
  applyVariation: (i: number) => void;
  variationAction: (action: 'rename' | 'delete' | 'overwrite', name?: string) => void;
  toggleStep: (trackIdx: number, note: number, step: number, vel?: number) => void;
  /* §6 actions */
  cycleDrumLayout: () => void;
  setPadCfg: (padIdx: number, patch: Partial<PadCfg>) => void;
  padName: (padIdx: number) => string;
  padCount: () => number;
  deletePadSteps: (padIdx: number) => void;
  copyPad: (src: number, dst: number) => void;
  muteStepAt: (note: number, step: number) => void;
  setStepVelocity: (note: number, step: number, vel: number) => void;
  clearPage: (page: number) => void;
  copyPage: (src: number, dst: number) => void;
  setLoopPages: (fromPage: number, toPage: number) => void;
  padSwapLoad: (dir?: 1 | -1) => void;
  updateClipNote: (idx: number, patch: { step?: number; vel?: number; len?: number }) => void;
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

  /* §5 actions */
  toggleSets: () => void;
  sortedSets: () => SavedSet[];
  newSet: () => void;
  saveSet: (mode: 'save' | 'version' | 'project') => void; // §5.1.1/.2/.3
  openSet: (id: string) => void;                           // §5.1.4
  savePreset: (flatIdx: number) => void;                   // §5.2
  loadUserPreset: (id: string) => void;
  openFileCtx: (kind: 'set' | 'preset' | 'pack', id: string) => void; // §5.3
  closeFileCtx: () => void;
  confirmDeleteFile: () => void;
  renameFile: (name: string) => void;
  refreshBrowseTree: () => void;
  packPress: (id: string) => void;                         // §5.4.1 download/pause/install
  packDelete: (id: string) => void;                        // §5.4.2 delete download / uninstall
  activatePack: (id: string) => void;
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

  deviceSel: [],
  expandedRacks: [],
  chainsOpen: false,
  drumPadsOpen: false,
  drumChainSel: null,
  convertOpen: false,
  touchedEnc: null,
  macroMap: false,
  macroSource: null,
  macroBank: 0,
  macroEdit: null,
  macroRenaming: false,
  rackJogSel: 0,
  variationOpts: null,
  variationRenaming: false,

  sets: loadSets(),
  setsOpen: false,
  setsSel: 0,
  setSortBy: 'date',
  setSortAsc: false,
  currentSetId: null,
  currentSetName: 'Empty Set',
  dirty: false,
  userPresets: loadPresets(),
  packStates: loadPackStates(),
  activePack: null,
  fileCtx: null,
  fileMode: 'menu',
  saveHeld: false,
  saveConsumed: false,
  duplicateHeld: false,
  duplicateConsumed: false,
  sessionHeld: false,
  browseRev: 0,

  drumLayout: 0,
  layoutAlt: false,
  layoutLocked: false,
  drumBase: 0,
  stepSize: 3,
  pageLock: null,
  selVelocity: 100 / 127,
  heldStep: null,
  soloHeld: false,
  soloConsumed: false,
  padColorPick: null,
  padOptsOpen: false,
  padDeviceSel: false,
  padSwap: false,
  padSwapSel: 0,
  clipView: false,
  clipNoteSel: null,
  duplicateSrc: null,
  dupPageSrc: null,
  heldLenPad: null,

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
      deviceSel: [], chainsOpen: false, drumPadsOpen: false, drumChainSel: null, convertOpen: false,
      touchedEnc: null, macroMap: false, macroSource: null, macroBank: 0, macroEdit: null,
      macroRenaming: false, rackJogSel: 0, variationOpts: null, variationRenaming: false,
      padColorPick: null, padOptsOpen: false, padDeviceSel: false, padSwap: false,
      clipView: false, clipNoteSel: null, pageLock: null, drumBase: 0,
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

  toggleStep: (trackIdx, note, step, vel) => {
    get().pushUndo();
    let added = false;
    set((s) => {
      const tracks = s.tracks.slice();
      const t = { ...tracks[trackIdx] };
      const ci = t.playingClip >= 0 ? t.playingClip : 0;
      const clip = { ...t.clips[ci] };
      const q = (x: number) => Math.round(x * 6); // compare in ticks (§6.5 fractional steps)
      const idx = clip.notes.findIndex((n) => q(n.step) === q(step) && n.note === note);
      clip.notes = clip.notes.slice();
      if (idx >= 0) clip.notes.splice(idx, 1);
      else {
        clip.notes.push({ step, note, vel: s.accent ? 1 : vel ?? s.selVelocity });
        added = true;
      }
      clip.exists = true;
      t.clips = t.clips.slice();
      if (t.playingClip < 0) t.playingClip = ci;
      t.clips[ci] = clip;
      tracks[trackIdx] = t;
      return { tracks };
    });
    // §6.1 — "As soon as a step is added to the sequencer, playback will begin."
    if (added && !get().playing && get().tracks[trackIdx].kind === 'drum') {
      void import('../audio/engine').then((m) => m.engine.play());
    }
  },

  /* =====================================================================
     §6 Playing and Programming Beats
     ===================================================================== */

  // §6.1–6.3 — Layout button cycles Loop Selector / 16 Velocities / 64 Pads.
  cycleDrumLayout: () => {
    const n = (get().drumLayout + 1) % 3;
    set({ drumLayout: n, layoutLocked: false, layoutAlt: false });
    get().showMessage(`Layout: ${DRUM_LAYOUTS[n]}`);
  },

  setPadCfg: (padIdx, patch) =>
    set((s) => {
      const tracks = s.tracks.slice();
      const t = { ...tracks[s.selected] };
      const pads = { ...(t.pads ?? {}) };
      pads[padIdx] = { ...pads[padIdx], ...patch };
      t.pads = pads;
      tracks[s.selected] = t;
      return { tracks, dirty: true };
    }),

  // Name of a drum-pad sound (pack file name when a Pack is active).
  padName: (padIdx) => {
    const s = get();
    const cfg = s.tracks[s.selected].pads?.[padIdx];
    const idx = cfg?.source ?? padIdx;
    if (s.activePack) {
      const names = filesFor(s.activePack).map((f) => f.split('/').pop()?.replace(/\.\w+$/, '') ?? f);
      if (names.length) return names[idx % names.length];
    }
    return idx < 16 ? DRUM_NAMES[idx] : `${DRUM_NAMES[idx % 16]} ${Math.floor(idx / 16) + 1}`;
  },

  // §6.3 — how many filled pads the current kit provides (64 Pads layout).
  padCount: () => {
    const s = get();
    if (s.activePack) {
      const n = filesFor(s.activePack).length;
      if (n) return Math.min(64, n);
    }
    return 16;
  },

  // §6.5 — hold Delete + tap a pad: clear its steps; nothing recorded → clear its devices.
  deletePadSteps: (padIdx) => {
    const s = get();
    const t = s.tracks[s.selected];
    const ci = t.playingClip >= 0 ? t.playingClip : 0;
    const note = 36 + padIdx;
    const has = t.clips[ci].notes.some((n) => n.note === note);
    get().pushUndo();
    if (!has) {
      // §6.5 — "deletes all of the devices from that pad"
      set((st) => {
        const tracks = st.tracks.slice();
        const tr = { ...tracks[st.selected] };
        const pads = { ...(tr.pads ?? {}) };
        delete pads[padIdx];
        tr.pads = pads;
        tracks[st.selected] = tr;
        return { tracks };
      });
      get().showMessage(`${get().padName(padIdx)} devices deleted`);
      return;
    }
    set((st) => {
      const tracks = st.tracks.slice();
      const tr = { ...tracks[st.selected] };
      const clip = { ...tr.clips[ci] };
      clip.notes = clip.notes.filter((n) => n.note !== note);
      tr.clips = tr.clips.slice();
      tr.clips[ci] = clip;
      tracks[st.selected] = tr;
      return { tracks };
    });
    get().showMessage(`${get().padName(padIdx)} steps deleted`);
  },

  // §6.4.1 — Duplicate + source pad + destination pad: copy devices, keep notes.
  copyPad: (src, dst) => {
    const s = get();
    const cfg = s.tracks[s.selected].pads?.[src] ?? {};
    get().pushUndo();
    get().setPadCfg(dst, { source: cfg.source ?? src, choke: cfg.choke, transpose: cfg.transpose });
    get().showMessage(`${get().padName(src)} → pad ${dst + 1}`);
  },

  // §6.5 — hold Mute + tap a step to mute that note.
  muteStepAt: (note, step) =>
    set((s) => {
      const tracks = s.tracks.slice();
      const t = { ...tracks[s.selected] };
      const ci = t.playingClip >= 0 ? t.playingClip : 0;
      const clip = { ...t.clips[ci] };
      const q = (x: number) => Math.round(x * 6);
      clip.notes = clip.notes.map((n) =>
        q(n.step) === q(step) && n.note === note ? { ...n, muted: !n.muted } : n);
      t.clips = t.clips.slice();
      t.clips[ci] = clip;
      tracks[s.selected] = t;
      return { tracks };
    }),

  // §6.2 — hold a step then tap a velocity pad to change its velocity.
  setStepVelocity: (note, step, vel) =>
    set((s) => {
      const tracks = s.tracks.slice();
      const t = { ...tracks[s.selected] };
      const ci = t.playingClip >= 0 ? t.playingClip : 0;
      const clip = { ...t.clips[ci] };
      const q = (x: number) => Math.round(x * 6);
      clip.notes = clip.notes.map((n) =>
        q(n.step) === q(step) && n.note === note ? { ...n, vel } : n);
      t.clips = t.clips.slice();
      t.clips[ci] = clip;
      tracks[s.selected] = t;
      return { tracks };
    }),

  // §6.5 — hold Delete + tap a loop-length pad: remove all steps on that page.
  clearPage: (page) => {
    get().pushUndo();
    set((s) => {
      const tracks = s.tracks.slice();
      const t = { ...tracks[s.selected] };
      const ci = t.playingClip >= 0 ? t.playingClip : 0;
      const clip = { ...t.clips[ci] };
      const p16 = pageSteps16(s);
      clip.notes = clip.notes.filter((n) => n.step < page * p16 || n.step >= (page + 1) * p16);
      t.clips = t.clips.slice();
      t.clips[ci] = clip;
      tracks[s.selected] = t;
      return { tracks };
    });
    get().showMessage(`Page ${page + 1} cleared`);
  },

  // §6.5 — Duplicate + loop-length pads: copy a page of steps onto another (additive).
  copyPage: (src, dst) => {
    get().pushUndo();
    set((s) => {
      const tracks = s.tracks.slice();
      const t = { ...tracks[s.selected] };
      const ci = t.playingClip >= 0 ? t.playingClip : 0;
      const clip = { ...t.clips[ci] };
      const p16 = pageSteps16(s);
      const q = (x: number) => Math.round(x * 6);
      const copies = clip.notes
        .filter((n) => n.step >= src * p16 && n.step < (src + 1) * p16)
        .map((n) => ({ ...n, step: n.step - src * p16 + dst * p16 }))
        .filter((c) => !clip.notes.some((n) => q(n.step) === q(c.step) && n.note === c.note));
      clip.notes = [...clip.notes, ...copies];
      t.clips = t.clips.slice();
      t.clips[ci] = clip;
      tracks[s.selected] = t;
      return { tracks };
    });
    get().showMessage(`Page ${src + 1} → page ${dst + 1}`);
  },

  // §6.1 — hold a loop-length pad and tap another to set where the loop ends.
  setLoopPages: (fromPage, toPage) => {
    get().pushUndo();
    set((s) => {
      const tracks = s.tracks.slice();
      const t = { ...tracks[s.selected] };
      const ci = t.playingClip >= 0 ? t.playingClip : 0;
      const p16 = pageSteps16(s);
      const len = (Math.max(fromPage, toPage) + 1 - Math.min(fromPage, toPage)) * p16;
      t.clips = t.clips.slice();
      t.clips[ci] = { ...t.clips[ci], exists: true, length: Math.max(p16, len) };
      tracks[s.selected] = t;
      return { tracks, pageLock: null };
    });
  },

  // §6.4 — per-pad Hot-Swap: load the highlighted (or next/previous) sound.
  padSwapLoad: (dir) => {
    const s = get();
    if (!s.padSwap) return;
    const count = s.padCount();
    let sel = s.padSwapSel;
    if (dir) sel = (sel + dir + count) % count;
    get().setPadCfg(s.selectedDrumPad, { source: sel });
    set({ padSwapSel: sel });
    get().showMessage(`Loaded ${get().padName(s.selectedDrumPad)}`);
  },

  // §6.1 Clip View — adjust a held note's Nudge / Length / Velocity.
  updateClipNote: (idx, patch) =>
    set((s) => {
      const tracks = s.tracks.slice();
      const t = { ...tracks[s.selected] };
      const ci = t.playingClip >= 0 ? t.playingClip : 0;
      const clip = { ...t.clips[ci] };
      const n = clip.notes[idx];
      if (!n) return {};
      clip.notes = clip.notes.slice();
      clip.notes[idx] = {
        ...n,
        ...(patch.step != null ? { step: Math.max(0, Math.min(clip.length - 0.01, patch.step)) } : {}),
        ...(patch.vel != null ? { vel: Math.min(1, Math.max(0.05, patch.vel)) } : {}),
        ...(patch.len != null ? { len: Math.max(0.25, Math.min(16, patch.len)) } : {}),
      };
      t.clips = t.clips.slice();
      t.clips[ci] = clip;
      tracks[s.selected] = t;
      return { tracks };
    }),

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
      dirty: true, // §5.1 — edits mark the open Set as unsaved (red dot)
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

  toggleBrowse: () => {
    get().refreshBrowseTree();
    set((s) => ({ browse: !s.browse, swap: false, browsePath: [], browseSel: 0, pendingDevice: null, setsOpen: false, fileCtx: null }));
    // §5.4 — lazily fetch the free pack index (Dirt-Samples strudel.json)
    if (get().browse && !haveIndex()) {
      fetchPackIndex().then(() => get().refreshBrowseTree()).catch(() => get().showMessage('Packs unavailable — check connection'));
    }
  },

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
      // §5.3 — nudge right on user content opens its Delete/Rename context menu
      if (dir === 'right' && n.id) {
        if (n.nodeKind === 'user-preset') { get().openFileCtx('preset', n.id); return; }
        const ps = s.packStates[n.id];
        if ((n.nodeKind === 'pack' || n.nodeKind === 'pack-installed') && ps && ps.status !== 'available' && ps.status !== 'downloading') {
          get().openFileCtx('pack', n.id); return;
        }
      }
      if (n.children?.length) set({ browsePath: [...s.browsePath, sel], browseSel: 0 });
      else if (dir === 'enter') {
        if (s.swap) get().swapLoad();
        else get().loadBrowseItem(n, [...s.browsePath, sel]);
      }
    }
  },

  /* ===== §4.2 Working with Devices and Tracks ===== */

  // Press the display button above a device's name (flat index — Racks expand, §4.3).
  pressDeviceBtn: (i) => {
    const s = get();
    const t = s.tracks[s.selected];
    const flat = flatDevices(t, s.expandedRacks);
    const e = flat[i];
    if (!e) return;
    if (s.shift) { get().toggleDeviceSel(i); return; } // §4.3 — select devices to Group/Ungroup
    if (s.saveHeld) { get().savePreset(i); set({ saveConsumed: true }); return; } // §5.2
    if (s.deleteHeld) { get().deleteDevice(i); set({ deleteConsumed: true }); return; }
    if (s.muteHeld) { get().toggleDeviceMute(i); set({ muteConsumed: true }); return; }
    if (s.swap) { set({ swap: false, browsePath: [], browseSel: 0 }); return; } // exit Hot-Swap
    if (i === t.selectedDevice) {
      if (isRack(e.d)) {
        // §4.3.1 — Rack display buttons toggle parameter banks (● / ●●);
        // §6.4 — also returns focus from an individual pad to the whole Rack
        set({ macroBank: s.macroBank === 0 ? 1 : 0, touchedEnc: null, padDeviceSel: false, padOptsOpen: false });
      } else {
        set({ deviceTabsOpen: !s.deviceTabsOpen, deviceTab: 0 }); // show parameter tabs
      }
    } else {
      const tracks = s.tracks.slice();
      tracks[s.selected] = { ...t, selectedDevice: i };
      set({ tracks, deviceTabsOpen: false, deviceTab: 0, macroBank: 0, touchedEnc: null, drumPadsOpen: false, drumChainSel: null, rackJogSel: 0, variationOpts: null });
    }
  },

  holdDeviceBtn: (i) => set({ heldDeviceBtn: i }),

  toggleDeviceMute: (i) =>
    set((s) => {
      const tracks = s.tracks.slice();
      const t = tracks[s.selected];
      const e = flatDevices(t, s.expandedRacks)[i];
      if (!e) return {};
      tracks[s.selected] = updateFlat(t, s.expandedRacks, i, (d) => ({ ...d, muted: !d.muted }));
      get().showMessage(`${e.d.name} ${e.d.muted ? 'unmuted' : 'muted'}`);
      return { tracks };
    }),

  deleteDevice: (i) => {
    get().pushUndo();
    set((s) => {
      const tracks = s.tracks.slice();
      const t = tracks[s.selected];
      const e = flatDevices(t, s.expandedRacks)[i];
      if (!e) return {};
      const nt = updateFlat(t, s.expandedRacks, i, () => null);
      const len = flatDevices(nt, s.expandedRacks).length;
      tracks[s.selected] = { ...nt, selectedDevice: Math.max(0, Math.min(nt.selectedDevice, len - 1)) };
      get().showMessage(`${e.d.name} deleted`);
      return { tracks, deviceTabsOpen: false };
    });
  },

  // Hold the device's display button and turn any encoder — §4.2 move an effect.
  moveDevice: (i, dir) =>
    set((s) => {
      const tracks = s.tracks.slice();
      const t = { ...tracks[s.selected] };
      const e = flatDevices(t, s.expandedRacks)[i];
      if (!e || e.parent || (e.d.kind !== 'audio_effect' && e.d.kind !== 'midi_effect')) return {};
      const pos = e.pos;
      const d = t.devices[pos];
      const j = pos + dir;
      const [lo, hi] = insertRange(t.devices.filter((_, k) => k !== pos), d.kind);
      const target = Math.max(lo, Math.min(hi, j));
      if (target === pos || j < 0 || j >= t.devices.length) return {};
      const devs = t.devices.slice();
      devs.splice(pos, 1);
      devs.splice(target, 0, d);
      t.devices = devs;
      const newFlat = flatDevices(t, s.expandedRacks).findIndex((f) => f.d.id === d.id);
      if (t.selectedDevice === i) t.selectedDevice = newFlat;
      tracks[s.selected] = t;
      return { tracks, heldDeviceBtn: newFlat };
    }),

  setDeviceParam: (slot, value) =>
    set((s) => {
      const tracks = s.tracks.slice();
      const t = tracks[s.selected];
      // expanded Drum Rack with a pad selected → edit the pad's device (§4.3)
      const sel = flatDevices(t, s.expandedRacks)[t.selectedDevice];
      if (sel && sel.d.kind === 'drum_rack' && s.drumChainSel != null) {
        const nt = { ...t, devices: t.devices.slice() };
        const ri = nt.devices.findIndex((d) => d.id === sel.d.id);
        const rack = { ...nt.devices[ri], chains: (nt.devices[ri].chains ?? []).slice() };
        const chain = { ...rack.chains![s.drumChainSel], devices: rack.chains![s.drumChainSel].devices.slice() };
        const pd = chain.devices[0];
        if (!pd) return {};
        const fx = pd.fx.slice();
        fx[slot] = Math.min(1, Math.max(0, value));
        chain.devices[0] = { ...pd, fx };
        rack.chains![s.drumChainSel] = chain;
        nt.devices[ri] = rack;
        tracks[s.selected] = nt;
        return { tracks };
      }
      if (!sel) return {};
      tracks[s.selected] = updateFlat(t, s.expandedRacks, t.selectedDevice, (d) => {
        const fx = d.fx.slice();
        fx[slot] = Math.min(1, Math.max(0, value));
        return { ...d, fx };
      });
      return { tracks };
    }),

  // Load a leaf picked in Browse Mode (manual §4.1/§4.2; §5 nodes first).
  loadBrowseItem: (node, path) => {
    const s = get();
    const names = trailNames(path);
    const t = s.tracks[s.selected];
    const close = { browse: false as const, browsePath: [], browseSel: 0 };

    /* ===== §5 dynamic nodes ===== */
    if (node.nodeKind === 'pack' && node.id) { get().packPress(node.id); return; }       // §5.4.1
    if (node.nodeKind === 'pack-sample' && node.id) { get().activatePack(node.id); return; }
    if (node.nodeKind === 'user-preset' && node.id) { get().loadUserPreset(node.id); return; } // §5.2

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
        set({ ...close, sampleKit: ki, activePack: null });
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
    if (s.padSwap) { set({ padSwap: false }); return; }
    if (s.swap) { set({ swap: false, browsePath: [], browseSel: 0 }); return; }
    const t = s.tracks[s.selected];
    const d = flatDevices(t, s.expandedRacks)[t.selectedDevice]?.d;
    // §6.4 — an individual pad is selected in Device View → swap only that pad's sound
    if (d?.kind === 'drum_rack' && s.padDeviceSel && t.kind === 'drum') {
      const cur = t.pads?.[s.selectedDrumPad]?.source ?? s.selectedDrumPad;
      set({ padSwap: true, padSwapSel: cur % get().padCount(), swap: false, browse: false, deviceTabsOpen: false });
      return;
    }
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
      const t = tracks[st.selected];
      const e = flatDevices(t, st.expandedRacks)[t.selectedDevice];
      if (!e) return {};
      const isDrift = trailNames(st.browsePath).includes('Drift');
      tracks[st.selected] = updateFlat(t, st.expandedRacks, t.selectedDevice, (d) => ({
        ...d, name: isDrift ? 'Drift' : d.kind === 'audio_effect' || d.kind === 'midi_effect' ? n.name : d.name, preset: n.name,
      }));
      return { tracks, browseSel: sel };
    });
    // hot-swapping a Drum Rack kit also loads the samples
    const stNow = get();
    const d = flatDevices(stNow.tracks[stNow.selected], stNow.expandedRacks)[stNow.tracks[stNow.selected].selectedDevice]?.d;
    if (d?.kind === 'drum_rack') {
      const ki = KITS.findIndex((k) => k.name === n.name);
      if (ki >= 0) {
        set({ sampleKit: ki, activePack: null });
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

  /* ===== §4.3 Working with Racks ===== */

  // Shift + upper display button — select devices for Group/Ungroup.
  toggleDeviceSel: (i) =>
    set((s) => ({
      deviceSel: s.deviceSel.includes(i) ? s.deviceSel.filter((x) => x !== i) : [...s.deviceSel, i].sort((a, b) => a - b),
    })),

  // §4.3 — group the Shift-selected devices into an Instrument/Effect Rack.
  groupDevices: () => {
    const s = get();
    const t = s.tracks[s.selected];
    const flat = flatDevices(t, s.expandedRacks);
    // only top-level devices can be grouped here
    const entries = s.deviceSel.map((i) => flat[i]).filter((e) => e && !e.parent);
    if (!entries.length) return;
    get().pushUndo();
    const members = entries.map((e) => e.d);
    const kind: DeviceKind = members.some((d) => d.kind === 'instrument' || isRack(d))
      ? 'instrument_rack'
      : members.every((d) => d.kind === 'midi_effect') ? 'midi_effect_rack' : 'audio_effect_rack';
    const rack = mkDevice(RACK_NAMES[kind]!, kind);
    rack.chains = [{ name: 'Chain 1', devices: members }];
    set((st) => {
      const tracks = st.tracks.slice();
      const tr = { ...tracks[st.selected] };
      const at = Math.min(...entries.map((e) => e.pos));
      tr.devices = tr.devices.filter((d) => !members.includes(d));
      tr.devices = [...tr.devices.slice(0, at), rack, ...tr.devices.slice(at)];
      tr.selectedDevice = flatDevices(tr, st.expandedRacks).findIndex((f) => f.d.id === rack.id);
      tracks[st.selected] = tr;
      return { tracks, deviceSel: [], deviceTabsOpen: false };
    });
    get().showMessage(`Grouped into ${rack.name}`);
  },

  // §4.3 — Ungroup removes the Rack and splices its devices back in place.
  ungroupDevice: () => {
    const s = get();
    const t = s.tracks[s.selected];
    const flat = flatDevices(t, s.expandedRacks);
    const e = s.deviceSel.length === 1 ? flat[s.deviceSel[0]] : flat[t.selectedDevice];
    if (!e || !isRack(e.d) || e.parent) { get().showMessage('Select a Rack to ungroup'); return; }
    get().pushUndo();
    set((st) => {
      const tracks = st.tracks.slice();
      const tr = { ...tracks[st.selected] };
      const inner = (e.d.chains ?? []).flatMap((c) => c.devices);
      tr.devices = tr.devices.flatMap((d) => (d.id === e.d.id ? inner : [d]));
      tr.selectedDevice = Math.max(0, Math.min(tr.selectedDevice, flatDevices(tr, st.expandedRacks).length - 1));
      tracks[st.selected] = tr;
      return { tracks, deviceSel: [], expandedRacks: st.expandedRacks.filter((id) => id !== e.d.id) };
    });
    get().showMessage('Ungrouped');
  },

  // §4.3 — Convert button: place all of the track's devices into a Drum Rack.
  convertToDrumRack: () => {
    const s = get();
    const t = s.tracks[s.selected];
    if (!t.devices.length) return;
    get().pushUndo();
    const rack = mkDevice('Drum Rack', 'drum_rack');
    const src = flatDevices(t, s.expandedRacks)[t.selectedDevice]?.d ?? t.devices[0];
    rack.chains = [{ name: src.preset ?? src.name, devices: t.devices }];
    set((st) => {
      const tracks = st.tracks.slice();
      tracks[st.selected] = { ...tracks[st.selected], devices: [rack], selectedDevice: 0 };
      return { tracks, convertOpen: false, deviceTabsOpen: false, expandedRacks: [] };
    });
    get().showMessage(`Converted to Drum Rack`);
  },

  // §4.3 — expand/fold a Rack (upper display button → selected chain's devices appear).
  toggleRackExpand: (i) => {
    const s = get();
    const t = s.tracks[s.selected];
    const e = flatDevices(t, s.expandedRacks)[i];
    if (!e || !isRack(e.d)) return;
    if (e.d.kind === 'drum_rack') { set({ drumPadsOpen: !s.drumPadsOpen, drumChainSel: null }); return; }
    const open = s.expandedRacks.includes(e.d.id);
    set({ expandedRacks: open ? s.expandedRacks.filter((id) => id !== e.d.id) : [...s.expandedRacks, e.d.id] });
  },

  // §4.3 — pick a chain from the held-Rack chain list.
  selectChain: (ci) =>
    set((s) => {
      const t = s.tracks[s.selected];
      const e = flatDevices(t, s.expandedRacks)[t.selectedDevice];
      if (!e || !isRack(e.d)) return {};
      const tracks = s.tracks.slice();
      tracks[s.selected] = updateDeviceById(t, e.d.id, (d) => ({ ...d, selectedChain: ci }));
      return { tracks, chainsOpen: false };
    }),

  // §4.3 — press a Drum-Rack pad's lower display button to access its parameters.
  selectDrumChain: (ci) => set((s) => ({ drumChainSel: s.drumChainSel === ci ? null : ci })),

  /* ===== §4.3.1 Using Macros ===== */

  // Turn a macro encoder — drives every mapped parameter through its Min/Max range.
  setMacro: (idx, v) =>
    set((s) => {
      const tracks = s.tracks.slice();
      let t = tracks[s.selected];
      const e = flatDevices(t, s.expandedRacks)[t.selectedDevice];
      if (!e || !isRack(e.d) || !e.d.macros) return {};
      const m = e.d.macros[idx];
      if (!m) return {};
      const val = Math.min(1, Math.max(0, v));
      t = updateDeviceById(t, e.d.id, (d) => {
        const macros = d.macros!.slice();
        macros[idx] = { ...m, value: val };
        return { ...d, macros };
      });
      for (const map of m.mappings) t = applyMapping(t, map, m.min + val * (m.max - m.min));
      tracks[s.selected] = t;
      return { tracks };
    }),

  // §4.3.1.1 — tap a parameter encoder, then press Map to enter Macro Map mode.
  startMacroMap: () => {
    const s = get();
    const t = s.tracks[s.selected];
    const e = flatDevices(t, s.expandedRacks)[t.selectedDevice];
    if (!e || s.touchedEnc == null || isRack(e.d)) return;
    const labels = paramLabels(e.d);
    const param = labels[s.touchedEnc];
    if (!param || param === '—') return;
    set({
      macroMap: true,
      macroSource: { deviceId: e.d.id, device: e.d.name, slot: s.touchedEnc, param },
      macroBank: 0,
      touchedEnc: null,
    });
  },

  // Touch an encoder in Macro Map mode — assign the parameter to that macro.
  mapToMacro: (idx) => {
    const s = get();
    if (!s.macroMap || !s.macroSource) return;
    const t = s.tracks[s.selected];
    // find the Rack enclosing the source device (top-level Rack on the track)
    const rack = t.devices.find((d) => isRack(d) && (d.id === s.macroSource!.deviceId || d.chains?.some((c) => c.devices.some((cd) => cd.id === s.macroSource!.deviceId))))
      ?? t.devices.find(isRack);
    if (!rack?.macros) { get().showMessage('No Rack to map into'); return; }
    get().pushUndo();
    set((st) => {
      const tracks = st.tracks.slice();
      tracks[st.selected] = updateDeviceById(tracks[st.selected], rack.id, (d) => {
        const macros = d.macros!.slice();
        const m = macros[idx];
        if (m.mappings.some((x) => x.deviceId === st.macroSource!.deviceId && x.slot === st.macroSource!.slot)) return d;
        macros[idx] = { ...m, mappings: [...m.mappings, { ...st.macroSource! }] };
        return { ...d, macros };
      });
      return { tracks };
    });
    get().showMessage(`${s.macroSource.param} → Macro ${idx + 1}`);
  },

  // §4.3.1 — Unmap: remove all assignments from a macro in the Device View.
  unmapMacro: (idx) => {
    const s = get();
    const t = s.tracks[s.selected];
    const e = flatDevices(t, s.expandedRacks)[t.selectedDevice];
    if (!e || !isRack(e.d) || !e.d.macros?.[idx]?.mappings.length) return;
    get().pushUndo();
    set((st) => {
      const tracks = st.tracks.slice();
      tracks[st.selected] = updateDeviceById(tracks[st.selected], e.d.id, (d) => {
        const macros = d.macros!.slice();
        macros[idx] = { ...macros[idx], mappings: [], name: null };
        return { ...d, macros };
      });
      return { tracks, touchedEnc: null };
    });
    get().showMessage('Macro unmapped');
  },

  // §4.3.1.2 — Rename in the Edit screen.
  renameMacro: (name) => {
    const s = get();
    if (s.macroEdit == null) return;
    const t = s.tracks[s.selected];
    const e = flatDevices(t, s.expandedRacks)[t.selectedDevice];
    if (!e || !isRack(e.d)) return;
    set((st) => {
      const tracks = st.tracks.slice();
      tracks[st.selected] = updateDeviceById(tracks[st.selected], e.d.id, (d) => {
        const macros = d.macros!.slice();
        macros[st.macroEdit!] = { ...macros[st.macroEdit!], name: name.trim() || null };
        return { ...d, macros };
      });
      return { tracks, macroRenaming: false };
    });
  },

  // §4.3.1.2 — adjust the selected macro's Value / Min / Max from the Edit screen.
  setMacroRange: (which, v) => {
    const s = get();
    if (s.macroEdit == null) return;
    const t = s.tracks[s.selected];
    const e = flatDevices(t, s.expandedRacks)[t.selectedDevice];
    if (!e || !isRack(e.d)) return;
    if (which === 'value') { get().setMacro(s.macroEdit, v); return; }
    set((st) => {
      const tracks = st.tracks.slice();
      tracks[st.selected] = updateDeviceById(tracks[st.selected], e.d.id, (d) => {
        const macros = d.macros!.slice();
        const m = { ...macros[st.macroEdit!] };
        if (which === 'min') m.min = Math.min(Math.max(0, v), m.max);
        else m.max = Math.max(Math.min(1, v), m.min);
        macros[st.macroEdit!] = m;
        return { ...d, macros };
      });
      return { tracks };
    });
  },

  // §4.3.1.2 — Delete Map for the selected macro.
  deleteMacroMap: () => {
    const s = get();
    if (s.macroEdit == null) return;
    get().unmapMacro(s.macroEdit);
  },

  // §4.3.1.3 — Randomize Macros (jog wheel option); Undo reverts.
  randomizeMacros: () => {
    const s = get();
    const t = s.tracks[s.selected];
    const e = flatDevices(t, s.expandedRacks)[t.selectedDevice];
    if (!e || !isRack(e.d) || !e.d.macros) return;
    get().pushUndo();
    e.d.macros.forEach((m, i) => { if (m.mappings.length) get().setMacro(i, Math.random()); });
    get().showMessage('Macros randomized');
  },

  // §4.3.1.4 — store a snapshot of all macro values as a variation.
  addVariation: () => {
    const s = get();
    const t = s.tracks[s.selected];
    const e = flatDevices(t, s.expandedRacks)[t.selectedDevice];
    if (!e || !isRack(e.d) || !e.d.macros) return;
    const values = e.d.macros.map((m) => m.value);
    set((st) => {
      const tracks = st.tracks.slice();
      tracks[st.selected] = updateDeviceById(tracks[st.selected], e.d.id, (d) => ({
        ...d, variations: [...(d.variations ?? []), { name: `Variation ${(d.variations?.length ?? 0) + 1}`, values }],
      }));
      return { tracks };
    });
    get().showMessage('Variation added');
  },

  // §4.3.1.4 — recall a variation's macro values.
  applyVariation: (i) => {
    const s = get();
    const t = s.tracks[s.selected];
    const e = flatDevices(t, s.expandedRacks)[t.selectedDevice];
    const v = e?.d.variations?.[i];
    if (!e || !v) return;
    get().pushUndo();
    v.values.forEach((val, mi) => { if (e.d.macros?.[mi]?.mappings.length) get().setMacro(mi, val); });
    get().showMessage(`${v.name} recalled`);
  },

  // §4.3.1.4 — Rename / Delete / Overwrite a variation.
  variationAction: (action, name) => {
    const s = get();
    if (s.variationOpts == null) return;
    const t = s.tracks[s.selected];
    const e = flatDevices(t, s.expandedRacks)[t.selectedDevice];
    if (!e || !isRack(e.d)) return;
    const vi = s.variationOpts;
    set((st) => {
      const tracks = st.tracks.slice();
      tracks[st.selected] = updateDeviceById(tracks[st.selected], e.d.id, (d) => {
        const variations = (d.variations ?? []).slice();
        if (action === 'delete') variations.splice(vi, 1);
        else if (action === 'rename') variations[vi] = { ...variations[vi], name: (name ?? '').trim() || variations[vi].name };
        else variations[vi] = { ...variations[vi], values: d.macros!.map((m) => m.value) };
        return { ...d, variations };
      });
      return { tracks, variationOpts: action === 'rename' && name == null ? st.variationOpts : null, variationRenaming: false };
    });
    if (action === 'overwrite') get().showMessage('Variation overwritten');
    if (action === 'delete') get().showMessage('Variation deleted');
  },

  /* =====================================================================
     §5 Managing Sets, Projects, Presets, and Packs
     ===================================================================== */

  toggleSets: () =>
    set((s) => ({
      setsOpen: !s.setsOpen, setsSel: 0, fileCtx: null, fileMode: 'menu',
      browse: false, swap: false, pendingDevice: null, trackOptions: null,
    })),

  // §5.1.5 — sorted view of the Set Library (date desc by default).
  sortedSets: () => {
    const s = get();
    const out = s.sets.slice().sort((a, b) =>
      s.setSortBy === 'date' ? a.date - b.date : a.name.localeCompare(b.name));
    return s.setSortAsc ? out : out.reverse();
  },

  // §5.1 — new empty Set (Sets screen "+ New Set", or hold Session + New).
  newSet: () => {
    set({
      tracks: mkInitTracks(false),
      currentSetId: null,
      currentSetName: 'Empty Set',
      dirty: false,
      setsOpen: false,
      undoStack: [],
      selected: 0,
      mode: 'drum',
      playing: false,
      recording: false,
    });
    get().showMessage('New Set');
  },

  // §5.1.1 Save · §5.1.2 Shift+Save = new version · §5.1.3 Duplicate+Save = new Project.
  saveSet: (mode) => {
    const s = get();
    const data = snapshotSet(s);
    const names = s.sets.map((x) => x.name);
    let sets = s.sets.slice();
    let id = s.currentSetId;
    let name = s.currentSetName;
    const cur = sets.find((x) => x.id === id);

    if (mode === 'save' && cur) {
      sets = sets.map((x) => (x.id === id ? { ...x, data, date: Date.now() } : x));
    } else {
      name = mode === 'version' && cur
        ? `${cur.name} ${sets.filter((x) => x.projectId === cur.projectId).length + 1}`
        : autoSetName(names);
      const projectId = mode === 'version' && cur ? cur.projectId : uid();
      const projectName = mode === 'version' && cur ? cur.projectName : `${name} Project`;
      id = uid();
      sets.push({ id, name, projectId, projectName, date: Date.now(), data });
    }
    persistSets(sets);
    set({ sets, currentSetId: id, currentSetName: name, dirty: false });
    get().showMessage(
      mode === 'version' ? `Saved new version "${name}"`
        : mode === 'project' ? `Saved as new Project "${name}"`
          : `Saved "${name}"`,
    );
  },

  // §5.1.4 — open a saved Set.
  openSet: (id) => {
    const sv = get().sets.find((x) => x.id === id);
    if (!sv) return;
    const d = JSON.parse(JSON.stringify(sv.data)) as SetData;
    d.tracks.forEach((t) => { if (!t.pads) t.pads = {}; }); // older Sets predate §6 pads
    // keep generated device ids unique after restoring snapshots
    const maxId = Math.max(0, ...d.tracks.flatMap((t) => flatAll(t).map((x) => x.id)));
    if (maxId >= nextDeviceId) nextDeviceId = maxId + 1;
    set({
      tracks: d.tracks, bpm: d.bpm, swing: d.swing, sampleKit: d.sampleKit,
      activePack: d.activePack, scaleIndex: d.scaleIndex, root: d.root,
      octave: d.octave, layout: d.layout, selected: d.selected,
      currentSetId: sv.id, currentSetName: sv.name, dirty: false,
      setsOpen: false, undoStack: [], playing: false, recording: false,
      mode: d.tracks[d.selected]?.kind === 'drum' ? 'drum' : 'note',
    });
    if (d.sampleKit > 0) void import('../audio/engine').then((m) => m.engine.loadKit(d.sampleKit));
    if (d.activePack) get().activatePack(d.activePack);
    get().showMessage(`Loaded "${sv.name}"`);
  },

  // §5.2 — hold Save + press a device's display button → preset in the User Library.
  savePreset: (flatIdx) => {
    const s = get();
    const t = s.tracks[s.selected];
    const e = flatDevices(t, s.expandedRacks)[flatIdx];
    if (!e) return;
    const d = e.d;
    const category = d.kind === 'audio_effect' ? 'Audio Effects'
      : d.kind === 'midi_effect' ? 'MIDI Effects'
        : d.kind === 'drum_rack' ? 'Drums'
          : isRack(d) ? 'Instruments' : 'Instruments';
    const name = presetAutoName(d.name, s.userPresets.map((p) => p.name));
    const preset: UserPreset = {
      id: uid(), name, category, date: Date.now(),
      device: JSON.parse(JSON.stringify(d)) as Device,
      params: d.kind === 'instrument' ? { ...t.params } : undefined,
    };
    const userPresets = [...s.userPresets, preset];
    persistPresets(userPresets);
    set({ userPresets });
    get().refreshBrowseTree();
    get().showMessage(`Saved "${d.name}" to your User Library`);
  },

  // §5.2 — load a preset from the User Library onto the selected track.
  loadUserPreset: (id) => {
    const s = get();
    const p = s.userPresets.find((x) => x.id === id);
    if (!p) return;
    get().pushUndo();
    set((st) => {
      const tracks = st.tracks.slice();
      const tr = { ...tracks[st.selected] };
      const d = JSON.parse(JSON.stringify(p.device)) as Device;
      d.id = nextDeviceId++;
      const kind = d.kind;
      if (kind === 'audio_effect' || kind === 'midi_effect') {
        const [, hi] = insertRange(tr.devices, kind);
        tr.devices = tr.devices.slice();
        tr.devices.splice(hi, 0, d);
        tr.selectedDevice = hi;
      } else {
        const idx = tr.devices.findIndex((x) => x.kind === 'instrument' || x.kind === 'drum_rack');
        tr.devices = tr.devices.slice();
        if (idx >= 0) tr.devices[idx] = d; else tr.devices.unshift(d);
        tr.selectedDevice = Math.max(0, idx);
        if (p.params) tr.params = { ...p.params };
      }
      tracks[st.selected] = tr;
      return { tracks, browse: false, browsePath: [], browseSel: 0 };
    });
    get().showMessage(`Loaded ${p.name}`);
  },

  /* ===== §5.3 Deleting and Renaming Content ===== */

  openFileCtx: (kind, id) => set({ fileCtx: { kind, id }, fileMode: 'menu' }),
  closeFileCtx: () => set({ fileCtx: null, fileMode: 'menu' }),

  confirmDeleteFile: () => {
    const s = get();
    if (!s.fileCtx) return;
    const { kind, id } = s.fileCtx;
    if (kind === 'set') {
      const sets = s.sets.filter((x) => x.id !== id);
      persistSets(sets);
      set({ sets, fileCtx: null, setsSel: 0, ...(s.currentSetId === id ? { currentSetId: null } : {}) });
      get().showMessage('Set deleted');
    } else if (kind === 'preset') {
      const userPresets = s.userPresets.filter((x) => x.id !== id);
      persistPresets(userPresets);
      set({ userPresets, fileCtx: null });
      get().refreshBrowseTree();
      get().showMessage('Preset deleted');
    } else {
      get().packDelete(id);
      set({ fileCtx: null });
    }
  },

  renameFile: (name) => {
    const s = get();
    const n = name.trim();
    if (!s.fileCtx || !n) { set({ fileCtx: null, fileMode: 'menu' }); return; }
    const { kind, id } = s.fileCtx;
    if (kind === 'set') {
      const sets = s.sets.map((x) => (x.id === id ? { ...x, name: n, date: Date.now() } : x));
      persistSets(sets);
      set({ sets, fileCtx: null, fileMode: 'menu', ...(s.currentSetId === id ? { currentSetName: n } : {}) });
    } else if (kind === 'preset') {
      const userPresets = s.userPresets.map((x) => (x.id === id ? { ...x, name: n } : x));
      persistPresets(userPresets);
      set({ userPresets, fileCtx: null, fileMode: 'menu' });
      get().refreshBrowseTree();
    }
    get().showMessage(`Renamed to ${n}`);
  },

  refreshBrowseTree: () => {
    const s = get();
    rebuildUserLibraryNode(s.userPresets);
    rebuildPacksNode(
      s.packStates,
      packSizeLabel,
      (id) => filesFor(id).map((f) => f.split('/').pop()?.replace(/\.\w+$/, '') ?? f),
    );
    set((st) => ({ browseRev: st.browseRev + 1 }));
  },

  /* ===== §5.4 Installing and Managing Packs ===== */

  // Press on a pack in Available Packs: download → pause/resume → install.
  packPress: (id) => {
    const s = get();
    const ps = s.packStates[id] ?? { status: 'available' as const, progress: 0 };
    const setPS = (p: Partial<PackState>) => {
      set((st) => {
        const packStates = { ...st.packStates, [id]: { ...st.packStates[id], ...p } as PackState };
        persistPackStates(packStates);
        return { packStates };
      });
      get().refreshBrowseTree();
    };
    const startDownload = () => {
      setPS({ status: 'downloading' });
      void (async () => {
        try {
          await fetchPackIndex();
          const urls = packUrls(id);
          if (!urls.length) { setPS({ status: 'available', progress: 0 }); get().showMessage('Pack unavailable'); return; }
          const { engine } = await import('../audio/engine');
          const complete = await engine.loadPack(
            urls,
            (done, total) => setPS({ progress: total ? done / total : 0 }),
            () => get().packStates[id]?.status === 'downloading',
          );
          if (complete) { setPS({ status: 'downloaded', progress: 1 }); get().showMessage(`${packDef(id)?.name} downloaded — press again to install`); }
        } catch {
          setPS({ status: 'available', progress: 0 });
          get().showMessage('Download failed — check connection');
        }
      })();
    };
    switch (ps.status) {
      case 'available': startDownload(); get().showMessage(`Downloading ${packDef(id)?.name}…`); break;
      case 'downloading': setPS({ status: 'paused' }); get().showMessage('Download paused'); break; // §5.4.1 pause
      case 'paused': startDownload(); get().showMessage('Download resumed'); break;
      case 'downloaded': setPS({ status: 'installed', progress: 1 }); get().showMessage(`${packDef(id)?.name} installed`); break;
      case 'installed': get().activatePack(id); break;
    }
  },

  // §5.4.2 — Delete Download (paused/downloaded) or Uninstall (installed).
  packDelete: (id) => {
    const s = get();
    const ps = s.packStates[id];
    if (!ps) return;
    void import('../audio/engine').then((m) => m.engine.clearPack(packUrls(id)));
    const packStates = { ...s.packStates, [id]: { status: 'available' as const, progress: 0 } };
    persistPackStates(packStates);
    set({ packStates, ...(s.activePack === id ? { activePack: null } : {}) });
    get().refreshBrowseTree();
    get().showMessage(ps.status === 'installed' ? `${packDef(id)?.name} uninstalled` : 'Download deleted');
  },

  // Use an installed pack as the active drum kit.
  activatePack: (id) => {
    const s = get();
    if (s.packStates[id]?.status !== 'installed') return;
    set({ activePack: id, browse: false, browsePath: [], browseSel: 0 });
    // re-download into cache if the samples were evicted by a reload
    void (async () => {
      try {
        await fetchPackIndex();
        const { engine } = await import('../audio/engine');
        await engine.loadPack(packUrls(id), () => {}, () => true);
      } catch { /* offline — synth fallback */ }
    })();
    get().showMessage(`Pack active: ${packDef(id)?.name}`);
  },
}));

// §5 — build the dynamic Packs / User Library browse nodes on startup.
usePush.getState().refreshBrowseTree();
