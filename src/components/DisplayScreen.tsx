import { useEffect, useRef, type CSSProperties } from 'react';
import { usePush } from '../state/store';
import { nodeAtPath, type BNode } from '../state/browseTree';
import { FILTER_TYPES, KITS, NOTE_NAMES, SCALES, TABLES } from '../types';

/* ===== Browse Mode (manual §4.1) ===== */

const ROWS_PER_COL = 5;

function BrowseScreen() {
  const s = usePush();
  const t = s.tracks[s.selected];
  // breadcrumb trail: root + every visited node
  const trail: BNode[] = [nodeAtPath([])];
  for (let i = 1; i <= s.browsePath.length; i++) trail.push(nodeAtPath(s.browsePath.slice(0, i)));
  const items = trail[trail.length - 1].children ?? [];
  const sel = s.browseSel;
  const inFavorites = trail.some((n) => n.name === 'Favorites');
  const atRoot = s.browsePath.length === 0;

  const close = () => usePush.setState({ browse: false, browsePath: [], browseSel: 0 });
  const pick = (n: BNode, i: number) => {
    usePush.setState({ browseSel: i });
    if (n.children?.length) usePush.setState({ browsePath: [...s.browsePath, i], browseSel: 0 });
    else { s.showMessage(`Loaded ${n.name}`); close(); }
  };

  // wrap items into columns of 5, like the hardware display
  const cols: BNode[][] = [];
  for (let i = 0; i < items.length; i += ROWS_PER_COL) cols.push(items.slice(i, i + ROWS_PER_COL));

  return (
    <div className="display browse" style={{ '--tc': t.color } as CSSProperties}>
      {s.message && <div className="disp-message">{s.message}</div>}
      <div className="b-head">
        {atRoot
          ? <button className="b-x" onClick={close}>✕</button>
          : <button className="b-back" onClick={() => s.browseNav('left')}>‹ {s.selected + 1}-{t.name}</button>}
        <span className="b-check dim">☐ Preview</span>
        <span className={`b-check ${inFavorites ? 'fav' : 'dim'}`}>{inFavorites ? '■' : '☐'} Favorites</span>
        <span className="b-packs">Packs ↗</span>
      </div>
      <div className="b-body">
        <div className="b-crumbs">
          {trail.map((n, i) => (
            <button key={n.name} className="b-crumb" onClick={() => usePush.setState({ browsePath: s.browsePath.slice(0, i), browseSel: i === 0 ? 0 : s.browsePath[i - 1] ?? 0 })}>
              {n.color ? <span className="b-sq" style={{ background: n.color }} /> : <span className="b-ico">{n.icon}</span>}
              {n.name}
            </button>
          ))}
        </div>
        {cols.map((col, ci) => (
          <div className="b-col" key={ci}>
            {col.map((n) => {
              const i = items.indexOf(n);
              const isSel = i === sel;
              return (
                <button key={n.name} className={`b-item ${isSel ? 'sel' : ''}`} onClick={() => pick(n, i)}>
                  {n.dot && <span className="b-dot" />}
                  {n.color ? <span className="b-sq" style={{ background: n.color }} /> : <span className="b-ico">{n.icon}</span>}
                  <span className="b-name">{n.name}</span>
                  {isSel && n.children?.length ? <span className="b-chev">›</span> : null}
                </button>
              );
            })}
          </div>
        ))}
      </div>
    </div>
  );
}

function Wavetable({ table, position, color }: { table: number; position: number; color: string }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const c = ref.current!;
    const ctx = c.getContext('2d')!;
    const W = c.width, H = c.height;
    ctx.clearRect(0, 0, W, H);
    // stacked wavetable "3D" lines
    for (let row = 5; row >= 0; row--) {
      const yOff = H * 0.62 - row * H * 0.085;
      const amp = H * 0.16 * (1 - row * 0.08);
      const isFront = row === 0;
      ctx.beginPath();
      for (let x = 0; x <= W; x += 2) {
        const ph = (x / W) * Math.PI * 4 + row * 0.7 + position * 6;
        let y: number;
        switch (table % 6) {
          case 0: y = Math.sin(ph); break;
          case 1: y = Math.tanh(Math.sin(ph) * (2 + position * 6)); break; // squarely
          case 2: y = 2 * ((ph / (2 * Math.PI)) % 1) - 1; break; // saw
          case 3: y = Math.sin(ph) * Math.sin(ph * 3 + position * 4) ; break;
          case 4: y = Math.sin(ph + Math.sin(ph * 2) * position * 2); break;
          default: y = Math.sign(Math.sin(ph)) * (0.6 + 0.4 * Math.sin(ph * 7));
        }
        const px = x, py = yOff + y * amp;
        if (x === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
      }
      ctx.strokeStyle = isFront ? color : `color-mix(in srgb, ${color} ${14 + row * 5}%, transparent)`;
      ctx.lineWidth = isFront ? 1.6 : 1;
      ctx.stroke();
    }
  }, [table, position, color]);
  return <canvas ref={ref} width={210} height={86} className="disp-canvas" />;
}

function FilterCurve({ type, freq, res, color }: { type: number; freq: number; res: number; color: string }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const c = ref.current!;
    const ctx = c.getContext('2d')!;
    const W = c.width, H = c.height;
    ctx.clearRect(0, 0, W, H);
    ctx.beginPath();
    const fc = freq; // 0..1 position
    for (let x = 0; x <= W; x++) {
      const fx = x / W;
      let mag: number;
      const d = fx - fc;
      if (type === 0) mag = fx < fc ? 0.5 : Math.max(0.02, 0.5 - d * 2.2);
      else if (type === 1) mag = fx > fc ? 0.5 : Math.max(0.02, 0.5 + d * 2.2);
      else mag = Math.max(0.02, 0.5 - Math.abs(d) * 2.5);
      // resonance bump
      mag += Math.exp(-Math.pow(d * 14, 2)) * res * 0.45;
      const y = H * 0.85 - mag * H * 0.75;
      if (x === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
    }
    ctx.strokeStyle = color;
    ctx.lineWidth = 1.6;
    ctx.stroke();
    // cutoff dot
    ctx.beginPath();
    ctx.arc(fc * W, H * 0.85 - (0.5 + res * 0.45) * H * 0.75, 3, 0, Math.PI * 2);
    ctx.fillStyle = color;
    ctx.fill();
  }, [type, freq, res, color]);
  return <canvas ref={ref} width={210} height={86} className="disp-canvas" />;
}

// Push 3-style knob arc: gray base ring with a gap at the bottom,
// filled in the track color as the value increases.
function KnobArc({ value, color }: { value: number; color: string }) {
  const r = 14, cx = 17, cy = 17;
  const a0 = Math.PI * 0.75, aEnd = Math.PI * 2.25;
  const a1 = a0 + value * (aEnd - a0);
  const arc = (start: number, end: number, c: string, w: number) => {
    const x0 = cx + r * Math.cos(start), y0 = cy + r * Math.sin(start);
    const x1 = cx + r * Math.cos(end), y1 = cy + r * Math.sin(end);
    const large = end - start > Math.PI ? 1 : 0;
    return <path d={`M ${x0} ${y0} A ${r} ${r} 0 ${large} 1 ${x1} ${y1}`} stroke={c} strokeWidth={w} fill="none" strokeLinecap="round" />;
  };
  return (
    <svg width={34} height={34} className="disp-knob">
      {arc(a0, aEnd, '#3a3d3a', 2.5)}
      {value > 0.01 && arc(a0, a1, color, 2.5)}
    </svg>
  );
}

// One of the 8 columns under the encoders: label, big value, optional knob arc.
function ParamCell({ label, value, unit, knob, dim }: {
  label: string; value: string; unit?: string; knob?: number; dim?: string;
}) {
  return (
    <div className="disp-cell">
      <div className="disp-label">{label}</div>
      <div className="disp-value">
        {value}
        {unit && <span className="disp-unit"> {unit}</span>}
        {dim && <span className="dim"> {dim}</span>}
      </div>
      {knob !== undefined && <KnobArc value={knob} color="var(--tc)" />}
    </div>
  );
}

export default function DisplayScreen() {
  const s = usePush();
  const t = s.tracks[s.selected];
  const p = t.params;
  const isDrum = t.kind === 'drum';
  const tc = t.color;

  if (s.browse) return <BrowseScreen />;

  return (
    <div className="display" style={{ '--tc': tc } as CSSProperties}>
      {s.message && <div className="disp-message">{s.message}</div>}
      <div className="disp-header">
        <span className="disp-tab">
          {isDrum ? `Drum Rack · ${KITS[s.sampleKit].name}${s.kitLoading ? ' …' : ''}` : 'Wavetable'}
        </span>
        <span className="disp-meta">
          {s.playing ? `▶ ${(s.currentStep % 32) + 1}` : ''}{s.recording ? ' ● ' : ''}
          {SCALES[s.scaleIndex].name} · {NOTE_NAMES[s.root]} · {s.bpm} BPM{s.swing > 0 ? ` · Swing ${Math.round(s.swing * 100)}%` : ''}
        </span>
      </div>
      <div className="disp-params">
        <ParamCell label="Oscillator" value="1·2" dim={`${(p.oscMix * 5).toFixed(1)} Mix`} />
        <ParamCell label="Table" value={TABLES[p.table % TABLES.length]} />
        <ParamCell label="Position" value={`${Math.round(p.position * 100)}`} unit="%" knob={p.position} />
        <ParamCell label="Filter Type" value={FILTER_TYPES[p.filterType % 3]} />
        <ParamCell label="Frequency" value={(20 * Math.pow(900, p.freq) / 1000).toFixed(1)} unit="kHz" knob={p.freq} />
        <ParamCell label="Resonance" value={(p.res * 100).toFixed(1)} unit="%" knob={p.res} />
        <ParamCell label="Mod Time" value={`${Math.round(p.modTime * 100)}`} unit="%" knob={p.modTime} />
        <ParamCell label="Mod Amt" value={`${Math.round(p.modAmt * 100)}`} unit="%" knob={p.modAmt} />
      </div>
      <div className="disp-visuals">
        <Wavetable table={p.table} position={p.position} color={tc} />
        <FilterCurve type={p.filterType} freq={p.freq} res={p.res} color={tc} />
      </div>
      <div className="disp-tracks">
        {s.tracks.map((tr, i) => (
          <button
            key={tr.name}
            className={`disp-track ${i === s.selected ? 'sel' : ''}`}
            style={{
              color: i === s.selected ? '#0b0d0b' : tr.color,
              background: i === s.selected ? tr.color : 'transparent',
              opacity: tr.mute && i !== s.selected ? 0.45 : 1,
            }}
            onClick={() => s.selectTrack(i)}
          >
            {i + 1}-{tr.name}
          </button>
        ))}
      </div>
    </div>
  );
}
