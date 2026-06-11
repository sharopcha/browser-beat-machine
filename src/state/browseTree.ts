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
  { name: 'Instruments', icon: '◷', children: [{ name: 'Drift', icon: '▭' }, { name: 'Wavetable', icon: '▭' }, { name: 'Operator', icon: '▭' }] },
  { name: 'Audio Effects', icon: '⫴' },
  { name: 'MIDI Effects', icon: '≣' },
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
