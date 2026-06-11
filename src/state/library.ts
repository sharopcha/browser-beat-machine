import type { Device, SynthParams, Track } from '../types';

/* =====================================================================
   Manual §5 — Managing Sets, Projects, Presets, and Packs
   Persistence layer (localStorage) + free online Pack catalog.

   Packs stream from the TidalCycles Dirt-Samples library on GitHub
   (CC-licensed, CORS-enabled via raw.githubusercontent.com, no API key).
   The repo publishes a machine-readable sample index (strudel.json),
   which we use as the "Available Packs" API.
   ===================================================================== */

const LS_SETS = 'push3.sets';
const LS_PRESETS = 'push3.userLibrary';
const LS_PACKS = 'push3.packs';

/* ===== §5.1 Sets & Projects ===== */

/** Everything a Live Set snapshots when saved. */
export interface SetData {
  tracks: Track[];
  bpm: number;
  swing: number;
  sampleKit: number;
  activePack: string | null;
  scaleIndex: number;
  root: number;
  octave: number;
  layout: number;
  selected: number;
}

export interface SavedSet {
  id: string;
  name: string;
  projectId: string;   // §5.1.1 — Sets live inside Project folders
  projectName: string;
  date: number;        // last modified
  data: SetData;
}

/* ===== §5.2 User Library presets ===== */

export interface UserPreset {
  id: string;
  name: string;
  category: string;          // browser folder of the original device
  device: Device;            // snapshot (params, preset, macros…)
  params?: SynthParams;      // instrument params snapshot (track-level synth)
  date: number;
}

/* ===== §5.4 Packs ===== */

export interface PackDef {
  id: string;
  name: string;
  folder: string; // Dirt-Samples folder
}

export type PackStatus =
  | 'available'    // §5.4.1 — listed on the Available Packs page
  | 'downloading'
  | 'paused'
  | 'downloaded'   // ready to install
  | 'installed';

export interface PackState {
  status: PackStatus;
  progress: number; // 0..1
}

export const PACK_BASE = 'https://raw.githubusercontent.com/tidalcycles/Dirt-Samples/master/';
export const PACK_INDEX_URL = `${PACK_BASE}strudel.json`;

/** Curated "Available Packs" — each maps to one Dirt-Samples folder. */
export const PACK_DEFS: PackDef[] = [
  { id: 'jungle', name: 'Jungle Breaks', folder: 'jungle' },
  { id: 'glitch', name: 'Glitch Machine', folder: 'glitch' },
  { id: 'house', name: 'House Essentials', folder: 'house' },
  { id: 'electro1', name: 'Electro One', folder: 'electro1' },
  { id: 'hardcore', name: 'Hardcore Drums', folder: 'hardcore' },
  { id: 'gretsch', name: 'Gretsch Brush Kit', folder: 'gretsch' },
  { id: 'drumtraks', name: 'DrumTraks by Sequential', folder: 'drumtraks' },
  { id: 'east', name: 'East Asian Percussion', folder: 'east' },
  { id: 'tabla', name: 'Tabla by Loofa', folder: 'tabla' },
  { id: 'jazz', name: 'Jazz Kit', folder: 'jazz' },
  { id: 'tech', name: 'Techno TN-1', folder: 'tech' },
  { id: 'incoming', name: 'Mattel Incoming', folder: 'incoming' },
  { id: 'odx', name: 'Oberheim DX', folder: 'odx' },
  { id: 'sequential', name: 'Sequential Tom', folder: 'sequential' },
  { id: 'feel', name: 'Feel This', folder: 'feel' },
  { id: 'voodoo', name: 'Voodoo Drums', folder: 'voodoo' },
];

export const packDef = (id: string): PackDef | undefined => PACK_DEFS.find((p) => p.id === id);

/** Pack file lists, filled from the strudel.json index (and persisted for installed packs). */
let packFiles: Record<string, string[]> = {};
let indexFetched = false;

export async function fetchPackIndex(): Promise<void> {
  if (indexFetched) return;
  const res = await fetch(PACK_INDEX_URL);
  if (!res.ok) throw new Error(`Pack index: HTTP ${res.status}`);
  const json = (await res.json()) as Record<string, string[] | string>;
  for (const p of PACK_DEFS) {
    const files = json[p.folder];
    if (Array.isArray(files)) packFiles[p.id] = files.slice(0, 16);
  }
  indexFetched = true;
  persistPacks();
}

export const filesFor = (id: string): string[] => packFiles[id] ?? [];
export const packUrls = (id: string): string[] => filesFor(id).map((f) => PACK_BASE + f);
export const packSizeLabel = (id: string): string => {
  const n = filesFor(id).length;
  return n ? `${Math.max(1, Math.round(n * 0.4))} MB` : '…';
};
export const haveIndex = () => indexFetched;

/* ===== localStorage ===== */

const read = <T,>(key: string, fallback: T): T => {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
};
const write = (key: string, v: unknown) => {
  try {
    localStorage.setItem(key, JSON.stringify(v));
  } catch {
    /* quota — ignore */
  }
};

export const loadSets = (): SavedSet[] => read<SavedSet[]>(LS_SETS, []);
export const persistSets = (sets: SavedSet[]) => write(LS_SETS, sets);

export const loadPresets = (): UserPreset[] => read<UserPreset[]>(LS_PRESETS, []);
export const persistPresets = (presets: UserPreset[]) => write(LS_PRESETS, presets);

interface PackStore {
  states: Record<string, PackState>;
  files: Record<string, string[]>;
}
export function loadPackStates(): Record<string, PackState> {
  const st = read<PackStore>(LS_PACKS, { states: {}, files: {} });
  packFiles = { ...st.files, ...packFiles };
  // downloads don't survive a reload — only `installed` is durable
  const states: Record<string, PackState> = {};
  for (const p of PACK_DEFS) {
    const s = st.states[p.id];
    states[p.id] = s?.status === 'installed' ? s : { status: 'available', progress: 0 };
  }
  return states;
}
export function persistPackStates(states: Record<string, PackState>) {
  write(LS_PACKS, { states, files: packFiles } satisfies PackStore);
}
function persistPacks() {
  const st = read<PackStore>(LS_PACKS, { states: {}, files: {} });
  write(LS_PACKS, { ...st, files: packFiles });
}

/* ===== §5.1.1 automatic Set names ===== */

const ADJ = ['Inspired', 'Bowing', 'Velvet', 'Hidden', 'Floating', 'Amber', 'Quiet', 'Electric', 'Distant', 'Golden'];
const MID = ['Whispering', 'Beside', 'Beyond', 'Drifting', 'Falling', 'Rolling', 'Shimmering', 'Turning', 'Waving', 'Gliding'];
const NOUN = ['Pulse', 'the Forest', 'Horizon', 'Echo', 'Meadow', 'Signal', 'Harbor', 'Current', 'Mirror', 'Field'];

export function autoSetName(existing: string[]): string {
  for (let i = 0; i < 40; i++) {
    const n = `${ADJ[Math.floor(Math.random() * ADJ.length)]} ${MID[Math.floor(Math.random() * MID.length)]} ${NOUN[Math.floor(Math.random() * NOUN.length)]}`;
    if (!existing.includes(n)) return n;
  }
  return `Set ${existing.length + 1}`;
}

/** §5.2 — preset auto-naming: "Device", then "Device-1", "Device-2", … */
export function presetAutoName(device: string, existing: string[]): string {
  if (!existing.includes(device)) return device;
  let i = 1;
  while (existing.includes(`${device}-${i}`)) i++;
  return `${device}-${i}`;
}

export const uid = (): string => `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
