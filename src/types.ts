export type TrackKind = 'drum' | 'synth';
export type Mode = 'note' | 'drum' | 'session';

/* ===== Devices (manual §4.2) + Racks (§4.3) ===== */
export type DeviceKind =
  | 'instrument' | 'audio_effect' | 'midi_effect'
  | 'instrument_rack' | 'drum_rack' | 'audio_effect_rack' | 'midi_effect_rack';

/** §4.3.1 — one parameter mapped to a macro. */
export interface MacroMapping {
  deviceId: number;   // device that owns the parameter
  device: string;     // device name (for the Edit screen "Macro Mappings" list)
  slot: number;       // encoder column 0..7 on that device
  param: string;      // parameter label, e.g. 'Osc 1 Pos'
}

/** §4.3.1 — a Rack macro (16 per Rack, two banks of 8). */
export interface Macro {
  name: string | null;       // custom name from Rename; null = derived
  value: number;             // 0..1 (displayed as 0..127)
  min: number;               // 0..1 — §4.3.1.2 Min/Max range
  max: number;
  mappings: MacroMapping[];
}

/** §4.3 — a parallel device chain inside a Rack (a pad, for Drum Racks). */
export interface Chain {
  name: string;
  devices: Device[];
}

export interface Device {
  id: number;
  name: string;       // e.g. 'Drift', 'Reverb'
  kind: DeviceKind;
  muted: boolean;     // §4.2 — Mute + display button; params gray out
  preset?: string;    // loaded preset name (drives Hot-Swap category)
  fx: number[];       // 8 generic 0..1 params for effect devices
  /* §4.3 Rack-only fields */
  chains?: Chain[];
  selectedChain?: number;
  macros?: Macro[];                                // 16 — §4.3.1
  variations?: { name: string; values: number[] }[]; // §4.3.1.4
}

export const isRack = (d?: Device | null): boolean => !!d && d.kind.endsWith('_rack');

/** Display icons distinguishing Racks from plain devices — §4.3. */
export const RACK_ICONS: Partial<Record<DeviceKind, string>> = {
  instrument_rack: '∷',
  drum_rack: '⠿',
  audio_effect_rack: '∷',
  midi_effect_rack: '∷',
};

/** Default names for new Racks created via Group / Convert. */
export const RACK_NAMES: Partial<Record<DeviceKind, string>> = {
  instrument_rack: 'Instrument Rack',
  drum_rack: 'Drum Rack',
  audio_effect_rack: 'Audio Effect Rack',
  midi_effect_rack: 'MIDI Effect Rack',
};

/** Encoder labels for the built-in Wavetable instrument page. */
export const WAVETABLE_LABELS = [
  'Osc Mix', 'Table', 'Position', 'Filter Type', 'Frequency', 'Resonance', 'Mod Time', 'Mod Amt',
];

/** Encoder labels for a Drum-Rack pad's Simpler (§4.3, "Each Encoder Affects its Corresponding Parameter"). */
export const SIMPLER_LABELS = ['Zoom', 'Start', 'End', 'Fade In', 'Fade Out', 'Transpose', 'Gain', 'Mode'];

/** Parameter tab names per device kind — §4.2 "Device Parameter Tabs". */
export const DEVICE_TABS: Record<DeviceKind, string[]> = {
  instrument: ['Main', 'Oscillator', 'Filter', 'Envelopes', 'LFO', 'Fixed Mod', 'Custom Mod', 'Global'],
  drum_rack: ['Main', 'Pads', 'Sends', 'Global'],
  audio_effect: ['Main', 'Global'],
  midi_effect: ['Main', 'Global'],
  instrument_rack: ['Macros'],
  audio_effect_rack: ['Macros'],
  midi_effect_rack: ['Macros'],
};

/** Per-effect encoder labels (generic 8-knob page). */
export const EFFECT_PARAM_LABELS: Record<string, string[]> = {
  'Reverb': ['Predelay', 'Size', 'Decay', 'Stereo', 'Low Cut', 'Hi Cut', 'Diffusion', 'Dry/Wet'],
  'Delay': ['L Time', 'R Time', 'Link', 'Feedback', 'Filter Fr', 'Filter W', 'Ping Pong', 'Dry/Wet'],
  'Chorus-Ensemble': ['Mode', 'Rate', 'Amount', 'Width', 'Offset', 'Feedback', 'HPF', 'Dry/Wet'],
  'Corpus': ['Type', 'Tune', 'Decay', 'Material', 'Radius', 'Bright', 'Inharm', 'Dry/Wet'],
  'EQ Eight': ['Band 1', 'Band 2', 'Band 3', 'Band 4', 'Band 5', 'Band 6', 'Band 7', 'Gain'],
  'Compressor': ['Threshold', 'Ratio', 'Attack', 'Release', 'Knee', 'Lookahead', 'Makeup', 'Dry/Wet'],
  'Saturator': ['Drive', 'Type', 'Color', 'Depth', 'Freq', 'Width', 'Output', 'Dry/Wet'],
  'Phaser-Flanger': ['Mode', 'Rate', 'Amount', 'Notches', 'Center', 'Spread', 'Feedback', 'Dry/Wet'],
  'Arpeggiator': ['Style', 'Rate', 'Gate', 'Offset', 'Steps', 'Distance', 'Velocity', 'Hold'],
  'Chord': ['Shift 1', 'Shift 2', 'Shift 3', 'Shift 4', 'Shift 5', 'Shift 6', 'Vel 1', 'Vel 2'],
  'Scale': ['Base', 'Transpose', 'Range', 'Lowest', 'Fold', '—', '—', '—'],
  'Pitch': ['Pitch', 'Range', 'Lowest', '—', '—', '—', '—', '—'],
  'Velocity': ['Drive', 'Compand', 'Random', 'Out Hi', 'Out Low', 'Range', 'Lowest', 'Mode'],
  'Random': ['Chance', 'Choices', 'Scale', 'Sign', '—', '—', '—', '—'],
  'Note Length': ['Trigger', 'Length', 'Gate', 'On/Off', '—', '—', '—', '—'],
};

/** Track-color palette laid out on the 8x8 pads — §4.2.2 "Track Color Options".
 *  '' = unlit pad. Row 0 = top row of the grid. */
export const COLOR_PADS: string[] = (() => {
  const top = ['#00e436', '#0fa848', '#0db13b', '#00c45c', '#0b8a64', '#00cf8f', '#00c4b5', '#0382ab'];
  const left = ['#7ddf1e', '#dcc308', '#e8e002', '#9a5a05', '#6e2604', '#f50f0f'];
  const right = ['#0473dd', '#5b2bcb', '#016a72', '#5f6ee8', '#a73bf7', '#f553e1'];
  const bottom = ['#fb6000', '#d90e0e', '#fb5e3c', '', '', '#fb0e47', '#fb3da3', '#9c4467'];
  const grid: string[] = [...top];
  for (let r = 0; r < 6; r++) grid.push(left[r], '', '', '', '', '', '', right[r]);
  grid.push(...bottom);
  return grid;
})();

export interface SynthParams {
  oscMix: number;      // 0..1 (osc1/osc2 mix)
  table: number;       // wavetable index
  position: number;    // 0..1 wavetable position
  filterType: number;  // 0 LP / 1 HP / 2 BP
  freq: number;        // 0..1 -> 20Hz..18kHz log
  res: number;         // 0..1
  modTime: number;     // 0..1 LFO rate
  modAmt: number;      // 0..1 LFO depth -> filter
}

export interface Note {
  step: number; // in 16th-note units; may be fractional in 1/6 increments (1 tick = 1/96 note)
  note: number; // midi
  vel: number;  // 0..1
  muted?: boolean; // §6.5 — Mute + tap step
  len?: number;    // display length in 16ths (Clip View editing) — playback is one-shot
}

export interface Clip {
  exists: boolean;
  notes: Note[];
  length: number; // steps
}

/** §6.4.1 — per-Drum-Rack-pad configuration. */
export interface PadCfg {
  color?: string;     // §6.4.1 Shift+tap pad → custom color
  mute?: boolean;     // §6.1 — darker track color
  solo?: boolean;     // §6.1 — dark blue
  choke?: number;     // §6.4.1 — 0/undefined = None, 1..8
  transpose?: number; // §6.4.1 — semitones −48..48 (encoder 2)
  source?: number;    // §6.4/6.4.1 — sound index this pad plays (Duplicate copy / per-pad Hot-Swap)
  fx?: number[];      // 8 Simpler params (Zoom/Start/End/Fades/Transpose/Gain/Mode) for the pad view
}

/** Default Simpler values for a drum pad's parameter page. */
export const PAD_FX_DEFAULT = [0.3, 0, 1, 0.05, 0.05, 0.5, 0.7, 0];

export interface Track {
  name: string;
  color: string;
  kind: TrackKind;
  params: SynthParams;
  volume: number;
  mute: boolean;
  solo: boolean;
  clips: Clip[];
  playingClip: number; // -1 none
  devices: Device[];        // §4.2 device chain (MIDI fx → instrument → audio fx)
  selectedDevice: number;   // index into devices
  frozen: boolean;          // §4.2.2 Freeze
  groupId: number | null;   // §4.2.2 Group
  pads: Record<number, PadCfg>; // §6 — per-drum-pad options
}

export const TABLES = ['Basics', 'Squarely', 'Saw Stack', 'Formant', 'Glass', 'Digital'] as const;
export const FILTER_TYPES = ['LP24', 'HP12', 'BP12'] as const;
export const SCALES: { name: string; iv: number[] }[] = [
  { name: 'Major', iv: [0, 2, 4, 5, 7, 9, 11] },
  { name: 'Minor', iv: [0, 2, 3, 5, 7, 8, 10] },
  { name: 'Dorian', iv: [0, 2, 3, 5, 7, 9, 10] },
  { name: 'Mixolydian', iv: [0, 2, 4, 5, 7, 9, 10] },
  { name: 'Pentatonic', iv: [0, 2, 4, 7, 9] },
  { name: 'Min Pentatonic', iv: [0, 3, 5, 7, 10] },
  { name: 'Phrygian', iv: [0, 1, 3, 5, 7, 8, 10] },
  { name: 'Harmonic Minor', iv: [0, 2, 3, 5, 7, 8, 11] },
];
export const NOTE_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
export const REPEAT_RATES = ['1/32t', '1/32', '1/16t', '1/16', '1/8t', '1/8', '1/4t', '1/4'];
// steps (in 16th-note units) per repeat rate
export const RATE_STEPS = [1 / 3, 0.5, 2 / 3, 1, 4 / 3, 2, 8 / 3, 4];
export const LAYOUTS = ['4ths', '3rds', 'Sequential'] as const;

/* ===== §6 Playing and Programming Beats ===== */

/** §6.1–6.3 — Drum Rack pad-grid layouts (Layout button cycles). */
export const DRUM_LAYOUTS = ['Loop Selector', '16 Velocities', '64 Pads'] as const;

/** §6.5 — step sizes selectable via the Scenes buttons. */
export const STEP_SIZES = ['1/32t', '1/32', '1/16t', '1/16', '1/8t', '1/8', '1/4t', '1/4'] as const;
/** Ticks per step at each step size. 1 tick = 1/96 note = 1/6 of a 16th. */
export const STEP_TICKS = [2, 3, 4, 6, 8, 12, 16, 24] as const;
/** 1 tick in 16th-note units. */
export const TICK = 1 / 6;
export const isTripletSize = (i: number) => i % 2 === 0;

/** §6.2 — the 16 velocity-pad values (bottom row 7..31, top row 103..127). */
export const VEL16 = Array.from({ length: 16 }, (_, i) => (i + 1) * 8 - 1);

/**
 * Drum sample kits, streamed from the free Tone.js sample CDN
 * (GitHub Pages, CORS-enabled, no API key required).
 * `base: null` = the built-in synthesized 808 kit.
 * Each remote kit provides kick/snare/hihat/tom1/tom2/tom3 mp3s;
 * sounds without a sample fall back to synthesis automatically.
 */
export interface SampleKit { name: string; base: string | null }
const CDN = 'https://tonejs.github.io/audio/drum-samples';
export const KITS: SampleKit[] = [
  { name: '808 Synth', base: null },
  { name: 'CR-78', base: `${CDN}/CR78` },
  { name: 'LinnDrum', base: `${CDN}/LINN` },
  { name: 'Kit 8', base: `${CDN}/Kit8` },
  { name: 'KPR-77', base: `${CDN}/KPR77` },
  { name: 'R8', base: `${CDN}/R8` },
  { name: 'Stark', base: `${CDN}/Stark` },
  { name: 'Techno', base: `${CDN}/Techno` },
  { name: 'FM 4-OP', base: `${CDN}/4OP-FM` },
  { name: 'Bongos', base: `${CDN}/Bongos` },
];

export const DRUM_NAMES = [
  'Kick', 'Kick 2', 'Snare', 'Clap',
  'CH Hat', 'OH Hat', 'Ride', 'Crash',
  'Tom Lo', 'Tom Mid', 'Tom Hi', 'Rim',
  'Shaker', 'Cowbell', 'Conga', 'Perc',
];
