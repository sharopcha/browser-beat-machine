import { useEffect, useRef } from 'react';
import { usePush } from '../state/store';
import { FILTER_TYPES, KITS, NOTE_NAMES, SCALES, TABLES } from '../types';

function Wavetable({ table, position }: { table: number; position: number }) {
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
      ctx.strokeStyle = isFront ? '#4da6ff' : `rgba(120,150,190,${0.12 + row * 0.04})`;
      ctx.lineWidth = isFront ? 1.6 : 1;
      ctx.stroke();
    }
  }, [table, position]);
  return <canvas ref={ref} width={210} height={86} className="disp-canvas" />;
}

function FilterCurve({ type, freq, res }: { type: number; freq: number; res: number }) {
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
    ctx.strokeStyle = '#4da6ff';
    ctx.lineWidth = 1.6;
    ctx.stroke();
    // cutoff dot
    ctx.beginPath();
    ctx.arc(fc * W, H * 0.85 - (0.5 + res * 0.45) * H * 0.75, 3, 0, Math.PI * 2);
    ctx.fillStyle = '#4da6ff';
    ctx.fill();
  }, [type, freq, res]);
  return <canvas ref={ref} width={210} height={86} className="disp-canvas" />;
}

function MiniDial({ value, label, val }: { value: number; label: string; val: string }) {
  const r = 16, cx = 20, cy = 20;
  const a0 = Math.PI * 0.75, a1 = Math.PI * 0.75 + value * Math.PI * 1.5;
  const arc = (start: number, end: number, color: string, w: number) => {
    const x0 = cx + r * Math.cos(start), y0 = cy + r * Math.sin(start);
    const x1 = cx + r * Math.cos(end), y1 = cy + r * Math.sin(end);
    const large = end - start > Math.PI ? 1 : 0;
    return <path d={`M ${x0} ${y0} A ${r} ${r} 0 ${large} 1 ${x1} ${y1}`} stroke={color} strokeWidth={w} fill="none" strokeLinecap="round" />;
  };
  return (
    <div className="mini-dial">
      <div className="disp-label">{label}</div>
      <div className="disp-value">{val}</div>
      <svg width={40} height={40}>
        {arc(a0, Math.PI * 2.25, '#2a3340', 3)}
        {value > 0.01 && arc(a0, a1, '#e8e8e8', 3)}
      </svg>
    </div>
  );
}

export default function DisplayScreen() {
  const s = usePush();
  const t = s.tracks[s.selected];
  const p = t.params;
  const isDrum = t.kind === 'drum';

  return (
    <div className="display">
      {s.message && <div className="disp-message">{s.message}</div>}
      <div className="disp-header">
        <span className="disp-tab">
          {isDrum ? `Drum Rack · ${KITS[s.sampleKit].name}${s.kitLoading ? ' …' : ''}` : 'Wavetable'}
        </span>
        <span className="disp-meta">
          {SCALES[s.scaleIndex].name} · {NOTE_NAMES[s.root]} · {s.bpm} BPM{s.swing > 0 ? ` · Swing ${Math.round(s.swing * 100)}%` : ''}
        </span>
      </div>
      <div className="disp-params">
        <div className="disp-cell">
          <div className="disp-label">Oscillator</div>
          <div className="disp-value">1·2 <span className="dim">{(p.oscMix * 5).toFixed(1)} Mix</span></div>
        </div>
        <div className="disp-cell">
          <div className="disp-label">Table</div>
          <div className="disp-value accent">{TABLES[p.table % TABLES.length]}</div>
        </div>
        <div className="disp-cell">
          <div className="disp-label">Position</div>
          <div className="disp-value accent">{Math.round(p.position * 100)} %</div>
        </div>
        <div className="disp-cell">
          <div className="disp-label">Filter Type</div>
          <div className="disp-value">{FILTER_TYPES[p.filterType % 3]}</div>
        </div>
        <div className="disp-cell">
          <div className="disp-label">Frequency</div>
          <div className="disp-value accent">{(20 * Math.pow(900, p.freq) / 1000).toFixed(1)} kHz</div>
        </div>
        <div className="disp-cell">
          <div className="disp-label">Resonance</div>
          <div className="disp-value accent">{(p.res * 100).toFixed(1)} %</div>
        </div>
        <MiniDial value={p.modTime} label="Mod Time" val={`${Math.round(p.modTime * 100)} %`} />
        <MiniDial value={p.modAmt} label="Mod Amt" val={`${Math.round(p.modAmt * 100)} %`} />
      </div>
      <div className="disp-visuals">
        <Wavetable table={p.table} position={p.position} />
        <FilterCurve type={p.filterType} freq={p.freq} res={p.res} />
        <div className="disp-transport">
          <div className={`disp-dot ${s.playing ? 'on' : ''}`} />
          <span>{s.playing ? `Step ${(s.currentStep % 32) + 1}` : 'Stopped'}</span>
          {s.recording && <span className="rec">● REC</span>}
        </div>
      </div>
      <div className="disp-tracks">
        {s.tracks.map((tr, i) => (
          <button
            key={tr.name}
            className={`disp-track ${i === s.selected ? 'sel' : ''}`}
            style={{ color: i === s.selected ? '#fff' : tr.color, background: i === s.selected ? tr.color : 'transparent' }}
            onClick={() => s.selectTrack(i)}
          >
            {tr.mute ? '◦ ' : ''}{tr.name}
          </button>
        ))}
      </div>
    </div>
  );
}
