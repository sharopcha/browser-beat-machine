import { KITS } from '../types';

/* Browse Mode menu tree — mirrors manual §4.1 */

export type BNode = {
  name: string;
  icon?: string;          // small glyph before the name
  color?: string;         // colored square (Collections)
  dot?: boolean;          // red favorite dot (Favorites devices)
  children?: BNode[];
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
  { name: 'Packs', icon: '▤' },
  { name: 'User Library', icon: '⌂' },
  { name: 'Current Project', icon: '▣' },
];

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
