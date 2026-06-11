import { KITS } from '../types';
import { PACK_DEFS, type PackState, type UserPreset } from './library';

/* Browse Mode menu tree — mirrors manual §4.1; Packs + User Library are §5 */

export type BNode = {
  name: string;
  icon?: string;          // small glyph before the name
  color?: string;         // colored square (Collections)
  dot?: boolean;          // red favorite dot (Favorites devices)
  children?: BNode[];
  /* §5 dynamic content */
  nodeKind?: 'pack' | 'pack-installed' | 'pack-sample' | 'user-preset' | 'available-packs';
  id?: string;            // pack / preset id
  rightLabel?: string;    // size / status column (Available Packs page)
};

const COLLECTIONS: BNode[] = [
  {
    name: 'Favorites', color: '#e63333',
    children: [
      { name: 'Collision', icon: '▭', dot: true },
      { name: 'Drift', icon: '▭', dot: true },
      { name: 'Warm Ensemble', icon: '▭', dot: true },
    ],
  },
  { name: 'Orange', color: '#f6a32c' },
  { name: 'Yellow', color: '#e0d12c' },
  { name: 'Green', color: '#2cc24e' },
  { name: 'Blue', color: '#3787f0' },
  { name: 'Purple', color: '#c043e8' },
  { name: 'Gray', color: '#8a8a8a' },
];

const DEVICE_CATS: BNode[] = [
  { name: 'Collections', icon: '▢', children: COLLECTIONS },
  { name: 'Sounds', icon: '♬', children: [{ name: 'Foggy Pad', icon: '♬' }, { name: 'Orbit Mallets', icon: '♬' }, { name: 'Reece Bass', icon: '♬' }] },
  { name: 'Drums', icon: '⊞', children: KITS.map((k) => ({ name: k.name, icon: '⊞' })) },
  {
    name: 'Instruments', icon: '◷',
    children: [
      {
        name: 'Drift', icon: '▭',
        children: [{
          name: 'Bass', icon: '▤',
          children: [
            'Basic Arp Bass', 'Body Bass', 'Climb The Ladder', 'Clob Bass', 'Deep Bass',
            'Dub Techno Bass', 'Esperienza Bass', 'Floot Bass', 'Hammer Bass', 'Noise Bass',
            'Plain Bass', 'Reese Bass Filtered', 'Screech Lead Bass', 'Vintage Chorus Bass',
          ].map((n) => ({ name: n, icon: '▭' })),
        }],
      },
      { name: 'Wavetable', icon: '▭' },
      { name: 'Operator', icon: '▭' },
    ],
  },
  {
    name: 'Audio Effects', icon: '⫴',
    children: ['Reverb', 'Delay', 'Chorus-Ensemble', 'Corpus', 'EQ Eight', 'Compressor', 'Saturator', 'Phaser-Flanger']
      .map((n) => ({ name: n, icon: '⫴' })),
  },
  {
    name: 'MIDI Effects', icon: '≣',
    children: ['Arpeggiator', 'Chord', 'Note Length', 'Pitch', 'Random', 'Scale', 'Velocity']
      .map((n) => ({ name: n, icon: '≣' })),
  },
  { name: 'Max For Live', icon: '⇄' },
  { name: 'Samples', icon: '▦' },
  { name: 'Packs', icon: '▤', children: [] },        // §5.4 — rebuilt dynamically
  { name: 'User Library', icon: '⌂', children: [] }, // §5.2 — rebuilt dynamically
  { name: 'Current Project', icon: '▣' },
];

/* ===== §5 dynamic nodes ===== */

const PACKS_NODE = DEVICE_CATS.find((n) => n.name === 'Packs')!;
const USERLIB_NODE = DEVICE_CATS.find((n) => n.name === 'User Library')!;

/** §5.4 — rebuild the Packs label: Available Packs page + installed packs. */
export function rebuildPacksNode(
  states: Record<string, PackState>,
  sizeLabel: (id: string) => string,
  sampleNames: (id: string) => string[],
) {
  const stLabel = (id: string): string => {
    const s = states[id] ?? { status: 'available', progress: 0 };
    switch (s.status) {
      case 'downloading': return `${Math.round(s.progress * 100)} % ↓`;
      case 'paused': return `⏸ ${Math.round(s.progress * 100)} %`;
      case 'downloaded': return 'Install';
      case 'installed': return 'Installed';
      default: return `${sizeLabel(id)} ↓`;
    }
  };
  const available: BNode = {
    name: 'Available Packs', icon: '▤', nodeKind: 'available-packs',
    children: PACK_DEFS.map((p) => ({
      name: p.name, icon: '🗀', nodeKind: 'pack' as const, id: p.id, rightLabel: stLabel(p.id),
    })),
  };
  const installed: BNode[] = PACK_DEFS.filter((p) => states[p.id]?.status === 'installed').map((p) => ({
    name: p.name, icon: '🗀', nodeKind: 'pack-installed' as const, id: p.id,
    children: sampleNames(p.id).map((n) => ({ name: n, icon: '▦', nodeKind: 'pack-sample' as const, id: p.id })),
  }));
  PACKS_NODE.children = [available, ...installed];
}

/** §5.2 — rebuild the User Library: All Devices / Defaults / Presets. */
export function rebuildUserLibraryNode(presets: UserPreset[]) {
  const leaf = (p: UserPreset): BNode => ({ name: p.name, icon: '▭', nodeKind: 'user-preset', id: p.id });
  const cats = [...new Set(presets.map((p) => p.category))];
  USERLIB_NODE.children = [
    { name: 'All Devices', icon: '▤', children: presets.map(leaf) },
    { name: 'Defaults', icon: '▤', children: [] },
    {
      name: 'Presets', icon: '▤',
      children: cats.map((c) => ({ name: c, icon: '▤', children: presets.filter((p) => p.category === c).map(leaf) })),
    },
  ];
}

export const BROWSE_ROOT: BNode = {
  name: 'Add', icon: '+',
  children: [
    { name: 'Device', icon: '▭', children: DEVICE_CATS },
    { name: 'MIDI Track', icon: '+', children: [{ name: 'Default Track', icon: '+' }, ...DEVICE_CATS] },
    { name: 'Audio Track', icon: '+' },
    { name: 'Return Track', icon: '+' },
  ],
};

/** Resolve a path of child indices to its node. */
export function nodeAtPath(path: number[]): BNode {
  let n = BROWSE_ROOT;
  for (const i of path) n = n.children?.[i] ?? n;
  return n;
}

/** Resolve a chain of node names to a path of child indices (for Hot-Swap). */
export function pathToNames(...names: string[]): number[] {
  const path: number[] = [];
  let n = BROWSE_ROOT;
  for (const name of names) {
    const i = n.children?.findIndex((c) => c.name === name) ?? -1;
    if (i < 0) break;
    path.push(i);
    n = n.children![i];
  }
  return path;
}

/** Names of ancestors for a browse path (root excluded). */
export function trailNames(path: number[]): string[] {
  const names: string[] = [];
  let n = BROWSE_ROOT;
  for (const i of path) {
    n = n.children?.[i] ?? n;
    names.push(n.name);
  }
  return names;
}
