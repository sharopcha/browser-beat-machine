import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { engine } from '../audio/engine';
import { flatDevices, insertRange, macroName, usePush } from '../state/store';
import { nodeAtPath, pathToNames, type BNode } from '../state/browseTree';
import { packDef } from '../state/library';
import {
  DEVICE_TABS, EFFECT_PARAM_LABELS, FILTER_TYPES, isRack, KITS, NOTE_NAMES,
  PAD_FX_DEFAULT, RACK_ICONS, SCALES, SIMPLER_LABELS, TABLES,
} from '../types';

/* ===== Browse Mode (manual §4.1) + Hot-Swap Mode (§4.2.1) ===== */

const ROWS_PER_COL = 5;

function BrowseScreen({ swap }: { swap?: boolean }) {
  const s = usePush();
  const t = s.tracks[s.selected];
  // breadcrumb trail: root + every visited node
  const trail: BNode[] = [nodeAtPath([])];
  for (let i = 1; i <= s.browsePath.length; i++) trail.push(nodeAtPath(s.browsePath.slice(0, i)));
  const items = trail[trail.length - 1].children ?? [];
  const sel = s.browseSel;
  const inFavorites = trail.some((n) => n.name === 'Favorites');
  const atRoot = s.browsePath.length === 0;
  const device = t.devices[t.selectedDevice];

  const close = () => usePush.setState({ browse: false, swap: false, browsePath: [], browseSel: 0 });
  const pick = (n: BNode, i: number) => {
    usePush.setState({ browseSel: i });
    if (n.children?.length) usePush.setState({ browsePath: [...s.browsePath, i], browseSel: 0 });
    else if (swap) s.swapLoad();             // §4.2.1 — stays open
    else s.loadBrowseItem(n, [...s.browsePath, i]);
  };

  // wrap items into columns of 5, like the hardware display
  const cols: BNode[][] = [];
  for (let i = 0; i < items.length; i += ROWS_PER_COL) cols.push(items.slice(i, i + ROWS_PER_COL));

  return (
    <div className={`display browse ${swap ? 'swap' : ''}`} style={{ '--tc': swap ? '#e832c8' : t.color } as CSSProperties}>
      {s.message && <div className="disp-message">{s.message}</div>}
      <div className="b-head">
        {atRoot
          ? <button className="b-x" onClick={close}>✕</button>
          : <button className="b-back" onClick={() => (swap ? close() : s.browseNav('left'))}>‹ {swap ? device?.name ?? t.name : `${s.selected + 1}-${t.name}`}</button>}
        <button
          className={`b-check ${s.preview ? 'fav' : 'dim'}`}
          onClick={() => usePush.setState({ preview: !s.preview })}
          style={{ background: 'none', border: 'none', cursor: 'pointer', padding: 0, textAlign: 'left' }}
        >
          {s.preview ? '■' : '☐'} Preview
        </button>
        <span className={`b-check ${inFavorites ? 'fav' : 'dim'}`}>{inFavorites ? '■' : '☐'} Favorites</span>
        {swap ? (
          <span className="b-loads">
            <button className="b-load" onClick={() => s.swapLoad(-1)} title="Load Previous">↰ Load</button>
            <button className="b-load" onClick={() => s.swapLoad(1)} title="Load Next">Load ↱</button>
          </span>
        ) : (
          <button
            className="b-packs"
            style={{ background: 'none', border: 'none', cursor: 'pointer', padding: 0 }}
            title="Jump to your Packs (§5.4.1)"
            onClick={() => {
              const path = pathToNames('Device', 'Packs');
              usePush.setState({ browsePath: path, browseSel: 0 });
            }}
          >
            Packs ↗
          </button>
        )}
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
                  {n.rightLabel && <span className="b-size">{n.rightLabel}</span>}
                  {isSel && n.id && (n.nodeKind === 'user-preset' || n.nodeKind === 'pack' || n.nodeKind === 'pack-installed') ? (
                    <span
                      className="ss-more"
                      title="Context menu (§5.3/§5.4.2)"
                      onClick={(e) => { e.stopPropagation(); s.browseNav('right'); }}
                    >
                      ⋯
                    </span>
                  ) : null}
                  {isSel ? (n.children?.length ? <span className="b-chev">›</span> : swap ? <span className="b-chev">⇄</span> : null) : null}
                </button>
              );
            })}
          </div>
        ))}
      </div>
      <FileCtxOverlay />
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

// Hardware-style knob arc: gray base ring with a gap at the bottom,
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

/* ===== "Choose the position of …" — §4.2 adding an effect ===== */

function ChoosePositionScreen() {
  const s = usePush();
  const t = s.tracks[s.selected];
  const pd = s.pendingDevice!;
  // chain with the pending device inserted at pendingPos
  const chain: { name: string; pending?: boolean; pos: number }[] = [];
  t.devices.forEach((d, i) => {
    if (i === s.pendingPos) chain.push({ name: pd.name, pending: true, pos: i });
    chain.push({ name: d.name, pos: i < s.pendingPos ? i : i + 1 });
  });
  if (s.pendingPos >= t.devices.length) chain.push({ name: pd.name, pending: true, pos: t.devices.length });

  return (
    <div className="display choosepos" style={{ '--tc': t.color } as CSSProperties}>
      {s.message && <div className="disp-message">{s.message}</div>}
      <div className="cp-chain">
        {chain.map((d, i) => (
          <button
            key={i}
            className={`cp-dev ${d.pending ? 'pending' : ''}`}
            onClick={() => {
              if (d.pending) { s.confirmPending(); return; }
              const [lo, hi] = insertRange(t.devices, pd.kind);
              usePush.setState({ pendingPos: Math.max(lo, Math.min(hi, d.pos)) });
            }}
            title={d.pending ? 'Click to confirm position' : 'Move here'}
          >
            {d.name}
          </button>
        ))}
      </div>
      <div className="cp-text">Choose the position of {pd.name}</div>
    </div>
  );
}

/* ===== Track Options — §4.2.2 ===== */

function TrackOptionsScreen() {
  const s = usePush();
  const ti = s.trackOptions!;
  const t = s.tracks[ti];
  const [name, setName] = useState(t.name);
  const grouped = t.groupId != null;

  return (
    <div className="display trackopts" style={{ '--tc': t.color } as CSSProperties}>
      {s.message && <div className="disp-message">{s.message}</div>}
      <div className="to-bar">
        <button className="to-opt" onClick={() => usePush.setState({ renaming: true })}>Rename</button>
        <button className={`to-opt ${s.groupSel.length < 2 ? 'dim' : ''}`} onClick={s.groupTracks}>Group</button>
        <button className={`to-opt ${grouped ? '' : 'dim'}`} onClick={s.ungroupTrack}>Ungroup</button>
        <button className="to-opt" onClick={s.freezeTrack}>{t.frozen ? 'Unfreeze' : 'Freeze'}</button>
        <button className={`to-opt ${t.frozen ? '' : 'dim'}`} onClick={s.bounceTrack}>Bounce</button>
        <button className="to-opt close" onClick={s.closeTrackOptions}>✕</button>
      </div>
      {s.renaming ? (
        <input
          className="to-rename"
          autoFocus
          value={name}
          onChange={(e) => setName(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') s.renameTrack(name);
            if (e.key === 'Escape') usePush.setState({ renaming: false });
          }}
          onBlur={() => s.renameTrack(name)}
        />
      ) : (
        <div className="to-name" style={{ color: t.color }}>
          {t.name}{t.frozen ? ' ❄' : ''}
        </div>
      )}
      <div className="to-hint">Pads: choose track color · Shift+track buttons: select tracks to group</div>
      <TrackRow />
    </div>
  );
}

/* ===== §4.3 Group / Ungroup screen (Shift + device display buttons) ===== */

function GroupScreen() {
  const s = usePush();
  const t = s.tracks[s.selected];
  const flat = flatDevices(t, s.expandedRacks);
  const names = s.deviceSel.map((i) => flat[i]?.d.name).filter(Boolean);
  const single = s.deviceSel.length === 1 ? flat[s.deviceSel[0]] : undefined;
  const canUngroup = !!single && isRack(single.d) && !single.parent;
  const close = () => usePush.setState({ deviceSel: [] });

  return (
    <div className="display groupscr" style={{ '--tc': t.color } as CSSProperties}>
      {s.message && <div className="disp-message">{s.message}</div>}
      <button className="b-x" onClick={close}>✕</button>
      <div className="gs-names">{names.join(', ')}</div>
      <div className="gs-bar">
        <button className={`to-opt ${s.deviceSel.length ? '' : 'dim'}`} onClick={s.groupDevices}>Group</button>
        <button className={`to-opt ${canUngroup ? '' : 'dim'}`} onClick={s.ungroupDevice}>Ungroup</button>
      </div>
    </div>
  );
}

/* ===== §4.3 Convert button — "Convert X to: Drum Pad" ===== */

function ConvertScreen() {
  const s = usePush();
  const t = s.tracks[s.selected];
  const src = flatDevices(t, s.expandedRacks)[t.selectedDevice]?.d ?? t.devices[0];

  return (
    <div className="display convertscr" style={{ '--tc': t.color } as CSSProperties}>
      <button className="b-x" onClick={() => usePush.setState({ convertOpen: false })}>✕</button>
      <div className="cv-text">
        Convert <span className="cv-name">{src ? (src.preset ?? src.name) : '—'}</span> to:
      </div>
      <div className="gs-bar">
        <button className="to-opt lit" onClick={s.convertToDrumRack}>Drum Pad</button>
      </div>
    </div>
  );
}

/* ===== §4.3.1.1 Macro Map mode ===== */

function MacroMapScreen() {
  const s = usePush();
  const t = s.tracks[s.selected];
  const rack = t.devices.find(isRack);
  const macros = rack?.macros ?? [];
  const bank = s.macroBank;
  const done = () => usePush.setState({ macroMap: false, macroSource: null });

  return (
    <div className="display macromap" style={{ '--tc': t.color } as CSSProperties}>
      {s.message && <div className="disp-message">{s.message}</div>}
      <div className="mm-done"><button className="mm-donebtn" onClick={done}>✔ Done</button></div>
      <div className="disp-params">
        {Array.from({ length: 8 }, (_, i) => {
          const mi = bank * 8 + i;
          const m = macros[mi];
          if (!m) return <div className="disp-cell" key={i} />;
          return (
            <button key={i} className="disp-cell mm-cell" onClick={() => s.mapToMacro(mi)}>
              <div className="disp-label">{macroName(m, mi)}</div>
              <div className="disp-value">{Math.round(m.value * 127)}</div>
              <KnobArc value={m.value} color="var(--tc)" />
            </button>
          );
        })}
      </div>
      <div className="mm-hint">Touch any encoder to map {s.macroSource?.param}</div>
      <div className="mm-pages">
        <button className={`disp-ptab ${bank === 0 ? 'sel' : ''}`} onClick={() => usePush.setState({ macroBank: 0 })}>Page 1</button>
        <button className={`disp-ptab ${bank === 1 ? 'sel' : ''}`} onClick={() => usePush.setState({ macroBank: 1 })}>Page 2</button>
      </div>
    </div>
  );
}

/* ===== §4.3.1.2 Macro Edit screen ===== */

function MacroEditScreen() {
  const s = usePush();
  const t = s.tracks[s.selected];
  const entry = flatDevices(t, s.expandedRacks)[t.selectedDevice];
  const rack = entry && isRack(entry.d) ? entry.d : t.devices.find(isRack);
  const macros = rack?.macros ?? [];
  const mi = s.macroEdit ?? 0;
  const m = macros[mi];
  const [name, setName] = useState('');
  if (!m) return null;
  const done = () => usePush.setState({ macroEdit: null, macroRenaming: false });

  return (
    <div className="display macroedit" style={{ '--tc': t.color } as CSSProperties}>
      {s.message && <div className="disp-message">{s.message}</div>}
      <div className="me-cols">
        <div className="me-col">
          <div className="disp-label">Macro</div>
          {macros.map((mm, i) => (mm.mappings.length || i === mi ? (
            <button key={i} className={`me-macro ${i === mi ? 'sel' : ''}`} onClick={() => usePush.setState({ macroEdit: i })}>
              {macroName(mm, i)}
            </button>
          ) : null))}
        </div>
        <div className="me-col">
          <button className="me-head" onClick={() => { setName(macroName(m, mi)); usePush.setState({ macroRenaming: true }); }}>Rename</button>
          {s.macroRenaming ? (
            <input
              className="to-rename me-rename"
              autoFocus
              value={name}
              onChange={(e) => setName(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') s.renameMacro(name);
                if (e.key === 'Escape') usePush.setState({ macroRenaming: false });
              }}
              onBlur={() => s.renameMacro(name)}
            />
          ) : (
            <>
              <div className="disp-label">{macroName(m, mi)}</div>
              <div className="disp-value">{Math.round(m.value * 127)}</div>
              <KnobArc value={m.value} color="var(--tc)" />
            </>
          )}
        </div>
        <div className="me-col wide">
          <div className="disp-label">Macro Mappings</div>
          {m.mappings.length
            ? m.mappings.map((map, i) => <div key={i} className="me-map">{map.device} | {map.param}</div>)
            : <div className="me-map dim">—</div>}
        </div>
        <div className="me-col">
          <button className="me-head" onClick={s.deleteMacroMap}>Delete Map</button>
          <div className="disp-label">Min</div>
          <div className="disp-value">{Math.round(m.min * 100)} %</div>
          <KnobArc value={m.min} color="var(--tc)" />
        </div>
        <div className="me-col">
          <div className="disp-label">Max</div>
          <div className="disp-value">{Math.round(m.max * 100)} %</div>
          <KnobArc value={m.max} color="var(--tc)" />
        </div>
        <div className="me-col">
          <button className="mm-donebtn" onClick={done}>✔ Done</button>
        </div>
      </div>
      <div className="mm-hint dim">Encoders: 1 select macro · 3 value · 5 min · 6 max</div>
    </div>
  );
}

/* =====================================================================
   §5 Managing Sets, Projects, Presets, and Packs
   ===================================================================== */

/** Name of the item a §5.3 context menu refers to. */
function fileCtxName(s: ReturnType<typeof usePush.getState>): string {
  if (!s.fileCtx) return '';
  const { kind, id } = s.fileCtx;
  if (kind === 'set') return s.sets.find((x) => x.id === id)?.name ?? '';
  if (kind === 'preset') return s.userPresets.find((x) => x.id === id)?.name ?? '';
  return id;
}

/* §5.3 — Delete / Rename context menu + delete confirmation overlay. */
function FileCtxOverlay() {
  const s = usePush();
  const [confirming, setConfirming] = useState(false);
  if (!s.fileCtx || s.fileMode === 'rename') return null;
  const name = fileCtxName(s);
  const isPack = s.fileCtx.kind === 'pack';
  const packInstalled = isPack && s.packStates[s.fileCtx.id]?.status === 'installed';

  return (
    <div className="fc-overlay">
      <button className="b-x fc-x" onClick={() => { setConfirming(false); s.closeFileCtx(); }}>✕</button>
      {confirming ? (
        <>
          <div className="fc-confirm">Are you sure you want to<br />permanently delete this file?</div>
          <div className="fc-opts">
            <button className="fc-opt lit" onClick={() => { setConfirming(false); s.confirmDeleteFile(); }}>Delete</button>
            <button className="fc-opt" onClick={() => { setConfirming(false); s.closeFileCtx(); }}>Cancel</button>
          </div>
        </>
      ) : (
        <>
          <span className="fc-name">🗎 {name}</span>
          <div className="fc-opts">
            {isPack ? (
              <button className="fc-opt lit" onClick={() => setConfirming(true)}>
                {packInstalled ? 'Uninstall' : 'Delete Download'}
              </button>
            ) : (
              <>
                <button className="fc-opt lit" onClick={() => setConfirming(true)}>Delete</button>
                <button className="fc-opt" onClick={() => usePush.setState({ fileMode: 'rename' })}>Rename</button>
              </>
            )}
          </div>
        </>
      )}
    </div>
  );
}

/* §5.3 — Push-style text entry screen (Renaming a File). */
const CHAR_ROWS = [
  'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split(''),
  'abcdefghijklmnopqrstuvwxyz'.split(''),
  [...'0123456789', '.', '-', '_', '!', '@', '#', '$', '%', '^', '&', '*', '`', '\'', '"', ';', ':'],
  ['~', '=', '+', ',', '?', '|', '\\', '/', '(', ')', '[', ']', '{', '}', '<', '>'],
];

function TextEntryScreen({ initial, onDone, onCancel }: {
  initial: string; onDone: (name: string) => void; onCancel: () => void;
}) {
  const [text, setText] = useState(initial);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      e.stopPropagation();
      if (e.key === 'Enter') onDone(text);
      else if (e.key === 'Escape') onCancel();
      else if (e.key === 'Backspace') setText((t) => t.slice(0, -1));
      else if (e.key.length === 1) setText((t) => t + e.key);
      e.preventDefault();
    };
    window.addEventListener('keydown', onKey, { capture: true });
    return () => window.removeEventListener('keydown', onKey, { capture: true });
  }, [text, onDone, onCancel]);

  return (
    <div className="display textentry">
      <button className="b-x" onClick={onCancel}>✕</button>
      <button className="te-delete" onClick={() => setText((t) => t.slice(0, -1))}>‹ Delete</button>
      <button className="te-done" onClick={() => onDone(text)}>Done</button>
      <div className="te-text">{text}<span className="te-cursor">|</span></div>
      <div className="te-rows">
        {CHAR_ROWS.map((row, ri) => (
          <div className="te-row" key={ri}>
            {row.map((c) => (
              <button key={c} className="te-char" onClick={() => setText((t) => t + c)}>{c}</button>
            ))}
          </div>
        ))}
      </div>
      <button className="te-space" onClick={() => setText((t) => t + ' ')}>Space</button>
    </div>
  );
}

/* §5.1 — the Set Library (Sets button). */
function SetsScreen() {
  const s = usePush();
  const sets = s.sortedSets();
  const sel = Math.min(s.setsSel, Math.max(0, sets.length - 1));

  return (
    <div className="display setscr" style={{ '--tc': '#e6e6e6' } as CSSProperties}>
      {s.message && <div className="disp-message">{s.message}</div>}
      <div className="b-head">
        <button className="b-x" onClick={s.toggleSets}>✕</button>
        <button className="ss-new" onClick={s.newSet}>+ New Set</button>
        <span className="ss-sort">
          <button
            className="ss-sortfield"
            title="Sort Sets — third encoder switches Date/Name (§5.1.5)"
            onClick={() => usePush.setState({ setSortBy: s.setSortBy === 'date' ? 'name' : 'date' })}
          >
            {s.setSortBy === 'date' ? 'Date' : 'Name'}
          </button>
          <button
            className="ss-sortdir"
            title="Ascending / descending"
            onClick={() => usePush.setState({ setSortAsc: !s.setSortAsc })}
          >
            {s.setSortAsc ? '▲' : '▼'}
          </button>
        </span>
        <span className="b-check dim">☐ Favorites</span>
      </div>
      <div className="ss-body">
        <div className="ss-side">
          <div className="ss-sideitem dim">🗋 Set Library</div>
          <div className="ss-sideitem">🗎 Sets</div>
        </div>
        <div className="ss-list">
          {sets.length === 0 && <div className="ss-empty">No saved Sets — press Save to keep this one</div>}
          {sets.map((sv, i) => {
            const isSel = i === sel;
            const isCurrent = sv.id === s.currentSetId;
            return (
              <button
                key={sv.id}
                className={`ss-item ${isSel ? 'sel' : ''}`}
                onClick={() => (isSel ? s.openSet(sv.id) : usePush.setState({ setsSel: i }))}
                title={`${sv.projectName} · ${new Date(sv.date).toLocaleString()}`}
              >
                {isCurrent && s.dirty && <span className="b-dot" />}
                <span className="b-ico">🗎</span>
                <span className="b-name">{sv.name}</span>
                {isSel && (
                  <>
                    <span className="ss-open">⇄</span>
                    <span
                      className="ss-more"
                      title="Delete / Rename (§5.3) — or nudge the jog wheel right"
                      onClick={(e) => { e.stopPropagation(); s.openFileCtx('set', sv.id); }}
                    >
                      ⋯
                    </span>
                  </>
                )}
              </button>
            );
          })}
        </div>
      </div>
      <FileCtxOverlay />
    </div>
  );
}

/* =====================================================================
   §6 Playing and Programming Beats — screens
   ===================================================================== */

/** §6.4 — waveform of the selected pad's sample (drawn from the decoded AudioBuffer). */
function PadWaveform({ trackIdx, padIdx, color }: { trackIdx: number; padIdx: number; color: string }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const kit = usePush((s) => s.sampleKit);
  const pack = usePush((s) => s.activePack);
  const loading = usePush((s) => s.kitLoading);
  useEffect(() => {
    const c = ref.current!;
    const ctx = c.getContext('2d')!;
    const W = c.width, H = c.height;
    ctx.clearRect(0, 0, W, H);
    const buf = engine.bufferForPad(trackIdx, padIdx);
    ctx.strokeStyle = color;
    ctx.lineWidth = 1;
    if (!buf) {
      // synthesized sound — no sample to draw
      ctx.globalAlpha = 0.5;
      ctx.beginPath();
      ctx.moveTo(0, H / 2);
      ctx.lineTo(W, H / 2);
      ctx.stroke();
      ctx.globalAlpha = 1;
      ctx.fillStyle = color;
      ctx.font = '9px sans-serif';
      ctx.fillText('synthesized', 6, H / 2 - 6);
      return;
    }
    const data = buf.getChannelData(0);
    const per = Math.max(1, Math.floor(data.length / W));
    ctx.beginPath();
    for (let x = 0; x < W; x++) {
      let min = 1, max = -1;
      const start = x * per;
      for (let i = start; i < Math.min(start + per, data.length); i += 8) {
        const v = data[i];
        if (v < min) min = v;
        if (v > max) max = v;
      }
      ctx.moveTo(x, H / 2 + min * H * 0.48);
      ctx.lineTo(x, H / 2 + max * H * 0.48 + 0.5);
    }
    ctx.stroke();
    // start/end markers like the hardware display
    ctx.fillStyle = color;
    ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(6, 0); ctx.lineTo(0, 6); ctx.fill();
    ctx.beginPath(); ctx.moveTo(W, 0); ctx.lineTo(W - 6, 0); ctx.lineTo(W, 6); ctx.fill();
  }, [trackIdx, padIdx, color, kit, pack, loading]);
  return <canvas ref={ref} width={430} height={64} className="disp-canvas wave" />;
}

/** §6.4.1 — Choke ("None 1 2 3…", encoder 1) and Transpose ("−5 st", encoder 2). */
function ChokeTransposeCells({ choke, transpose }: { choke: number; transpose: number }) {
  const s = usePush();
  return (
    <>
      <div className="disp-cell choke">
        <div className="disp-label">Choke</div>
        <div className="ct-row">
          {['None', '1', '2', '3', '4', '5', '6', '7', '8'].map((c, i) => (
            <button
              key={c}
              className={`ct-val ${choke === i ? 'sel' : ''}`}
              onClick={() => s.setPadCfg(s.selectedDrumPad, { choke: i || undefined })}
            >
              {c}
            </button>
          ))}
        </div>
      </div>
      <div className="disp-cell">
        <div className="disp-label">Transpose</div>
        <div className="disp-value">{transpose}<span className="disp-unit"> st</span></div>
        <KnobArc value={(transpose + 48) / 96} color="var(--tc)" />
      </div>
      {Array.from({ length: 6 }, (_, i) => <div className="disp-cell" key={i} />)}
    </>
  );
}

/** §6.4 — per-pad Hot-Swap: list of sounds for the selected pad (pad flashes on the grid). */
function PadSwapScreen() {
  const s = usePush();
  const count = s.padCount();
  const names = Array.from({ length: count }, (_, i) => s.padName(i));
  const cols: string[][] = [];
  for (let i = 0; i < names.length; i += ROWS_PER_COL) cols.push(names.slice(i, i + ROWS_PER_COL));
  const close = () => usePush.setState({ padSwap: false });

  return (
    <div className="display browse swap" style={{ '--tc': '#e832c8' } as CSSProperties}>
      {s.message && <div className="disp-message">{s.message}</div>}
      <div className="b-head">
        <button className="b-back" onClick={close}>‹ {s.padName(s.selectedDrumPad)}</button>
        <span className="b-check dim">▢ Pad Hot-Swap</span>
        <span className="b-loads">
          <button className="b-load" onClick={() => s.padSwapLoad(-1)} title="Load Previous">↰ Load</button>
          <button className="b-load" onClick={() => s.padSwapLoad(1)} title="Load Next">Load ↱</button>
        </span>
      </div>
      <div className="b-body">
        {cols.map((col, ci) => (
          <div className="b-col" key={ci}>
            {col.map((n, ri) => {
              const i = ci * ROWS_PER_COL + ri;
              const isSel = i === s.padSwapSel;
              return (
                <button
                  key={i}
                  className={`b-item ${isSel ? 'sel' : ''}`}
                  onClick={() => { usePush.setState({ padSwapSel: i }); s.padSwapLoad(); }}
                >
                  <span className="b-name">{n}</span>
                  {isSel && <span className="b-chev">⇄</span>}
                </button>
              );
            })}
          </div>
        ))}
      </div>
      <TrackRow />
    </div>
  );
}

/** §6.1 — Clip View (Clip button): loop info + note timeline; hold a note to edit. */
function ClipViewScreen() {
  const s = usePush();
  const t = s.tracks[s.selected];
  const ci = t.playingClip >= 0 ? t.playingClip : 0;
  const clip = t.clips[ci];
  const bbs = (st16: number) => `${Math.floor(st16 / 16) + 1}.${Math.floor((st16 % 16) / 4) + 1}.${Math.floor(st16 % 4) + 1}`;
  const lanes = [...new Set(clip.notes.map((n) => n.note))].sort((a, b) => b - a);
  const selNote = s.clipNoteSel != null ? clip.notes[s.clipNoteSel] : undefined;
  const play16 = s.playing && s.currentStep >= 0 ? ((s.currentStep % clip.length) + clip.length) % clip.length : -1;

  return (
    <div className="display clipscr" style={{ '--tc': t.color } as CSSProperties}>
      {s.message && <div className="disp-message">{s.message}</div>}
      <div className="cv-head">
        <span className="cv-pill">{s.selected + 1}-{t.name}</span>
        <span className="cv-flag">■ Loop</span>
        <span className="cv-flag dim">Crop</span>
        <span className="cv-edit">Edit ⠿</span>
      </div>
      <div className="cv-info">
        <span><span className="disp-label">Zoom</span><span className="cv-zoombar" /></span>
        <span><span className="disp-label">Loop Position</span><span className="disp-value sm">1.1.1</span></span>
        <span><span className="disp-label">Loop Length</span><span className="disp-value sm">{bbs(clip.length - 1).split('.')[0]}.0.0</span></span>
        <span><span className="disp-label">Start Offset</span><span className="disp-value sm">1.1.1</span></span>
        {selNote && (
          <span className="cv-notesel">
            <span className="disp-label">Nudge</span><span className="disp-value sm">{bbs(selNote.step)}</span>
            <span className="disp-label">Length</span><span className="disp-value sm">{(selNote.len ?? 1).toFixed(2)}</span>
            <span className="disp-label">Velocity</span><span className="disp-value sm">{Math.round(selNote.vel * 127)}</span>
          </span>
        )}
      </div>
      <div className="cv-lane">
        {Array.from({ length: Math.ceil(clip.length / 4) }, (_, i) => (
          <span key={i} className="cv-grid" style={{ left: `${(i * 4 / clip.length) * 100}%` }}>
            {i % 4 === 0 && i > 0 && <em>{bbs(i * 4)}</em>}
          </span>
        ))}
        {play16 >= 0 && <span className="cv-play" style={{ left: `${(play16 / clip.length) * 100}%` }} />}
        {clip.notes.map((n, i) => (
          <button
            key={i}
            className={`cv-note ${s.clipNoteSel === i ? 'sel' : ''} ${n.muted ? 'muted' : ''}`}
            style={{
              left: `${(n.step / clip.length) * 100}%`,
              width: `${Math.max(1.2, ((n.len ?? 1) / clip.length) * 100)}%`,
              top: `${8 + (lanes.indexOf(n.note) / Math.max(1, lanes.length)) * 78}%`,
              opacity: n.muted ? 0.4 : 0.5 + n.vel * 0.5,
            }}
            title={`Note ${n.note} · step ${n.step + 1} · vel ${Math.round(n.vel * 127)} — click to edit (encoders: Nudge/Length/Velocity)`}
            onClick={() => usePush.setState({ clipNoteSel: s.clipNoteSel === i ? null : i })}
          />
        ))}
        {clip.notes.length === 0 && <span className="cv-empty">No notes — add steps in the sequencer</span>}
      </div>
      <TrackRow />
    </div>
  );
}

/* ===== shared bottom track row ===== */

function TrackRow() {
  const s = usePush();
  return (
    <div className="disp-tracks">
      {s.tracks.map((tr, i) => {
        const inGroupSel = s.trackOptions != null && s.groupSel.includes(i);
        return (
          <button
            key={i}
            className={`disp-track ${i === s.selected ? 'sel' : ''} ${inGroupSel ? 'groupsel' : ''}`}
            style={{
              color: i === s.selected ? '#0b0d0b' : tr.color,
              background: i === s.selected ? tr.color : 'transparent',
              opacity: tr.mute && i !== s.selected ? 0.45 : 1,
            }}
            onClick={() => s.selectTrack(i)}
          >
            {tr.groupId != null ? '⊟ ' : ''}{i + 1}-{tr.name}{tr.frozen ? ' ❄' : ''}
          </button>
        );
      })}
    </div>
  );
}

export default function DisplayScreen() {
  const s = usePush();
  const t = s.tracks[s.selected];
  const p = t.params;
  const isDrum = t.kind === 'drum';
  const tc = t.color;
  const flat = flatDevices(t, s.expandedRacks);
  const entry = flat[Math.min(t.selectedDevice, flat.length - 1)];
  const device = entry?.d;
  const deviceIsRack = isRack(device);
  const isFx = device && (device.kind === 'audio_effect' || device.kind === 'midi_effect');
  const grayed = (device?.muted ?? false) || t.frozen; // §4.2 muted device params gray out

  // §5.3 — rename screen takes over the whole display
  if (s.fileCtx && s.fileMode === 'rename') {
    return (
      <TextEntryScreen
        initial={fileCtxName(s)}
        onDone={(n) => s.renameFile(n)}
        onCancel={() => usePush.setState({ fileMode: 'menu' })}
      />
    );
  }
  if (s.setsOpen) return <SetsScreen />;
  if (s.padSwap) return <PadSwapScreen />;   // §6.4
  if (s.clipView) return <ClipViewScreen />; // §6.1
  if (s.swap) return <BrowseScreen swap />;
  if (s.browse) return <BrowseScreen />;
  if (s.pendingDevice) return <ChoosePositionScreen />;
  if (s.trackOptions != null) return <TrackOptionsScreen />;
  if (s.macroMap) return <MacroMapScreen />;
  if (s.macroEdit != null) return <MacroEditScreen />;
  if (s.convertOpen) return <ConvertScreen />;
  if (s.deviceSel.length > 0) return <GroupScreen />;

  const fxLabels = device ? EFFECT_PARAM_LABELS[device.name] ?? ['P1', 'P2', 'P3', 'P4', 'P5', 'P6', 'P7', 'P8'] : [];
  const macros = deviceIsRack ? device!.macros ?? [] : [];
  const variations = deviceIsRack ? device!.variations ?? [] : [];
  // §4.3 — expanded Drum Rack pad selected → show the pad's Simpler params
  const drumPad = device?.kind === 'drum_rack' && s.drumChainSel != null ? device.chains?.[s.drumChainSel] : undefined;
  const drumPadDev = drumPad?.devices[0];

  // §4.3.1 — contextual option for the touched encoder (Map / Unmap+Edit)
  const touched = s.touchedEnc;
  const touchedMacro = deviceIsRack && touched != null ? macros[s.macroBank * 8 + touched] : undefined;
  const canMap = !deviceIsRack && !drumPadDev && touched != null && device
    && (entry?.parent != null || t.devices.some(isRack)); // parameter must live where a Rack can host it

  return (
    <div className="display" style={{ '--tc': tc } as CSSProperties}>
      {s.message && <div className="disp-message">{s.message}</div>}
      <div className="disp-header">
        <span className="disp-devtabs">
          {flat.map((e, i) => {
            const d = e.d;
            const sel = i === t.selectedDevice;
            const expanded = isRack(d) && d.kind !== 'drum_rack' && s.expandedRacks.includes(d.id);
            const bankDots = isRack(d) && sel ? (s.macroBank === 0 ? '●' : '●●') : '';
            return (
              <span key={d.id} className={`disp-devtabwrap ${e.parent ? 'inrack' : ''}`}>
                <button
                  className={`disp-devtab ${sel ? 'sel' : ''} ${d.muted ? 'muted' : ''} ${e.parent ? 'inrack' : ''}`}
                  title={`${d.name}${d.preset && d.preset !== d.name ? ` · ${d.preset}` : ''}${isRack(d) ? ' — Rack (§4.3): ▸ expands · selected press toggles macro bank · Shift+press: Group/Ungroup' : ' — click again for parameter tabs'}`}
                  onPointerDown={() => { if (!e.parent) usePush.getState().holdDeviceBtn(i); }}
                  onPointerUp={() => usePush.getState().holdDeviceBtn(null)}
                  onClick={() => s.pressDeviceBtn(i)}
                >
                  {RACK_ICONS[d.kind] ? <span className="rack-ico">{RACK_ICONS[d.kind]}</span> : null}
                  {bankDots && <span className="rack-bank">{bankDots}</span>}
                  {d.muted ? '⊘ ' : ''}{d.name}
                </button>
                {isRack(d) && (
                  <button
                    className="rack-fold"
                    title={d.kind === 'drum_rack' ? 'Expand Drum Rack pads (§4.3)' : expanded ? 'Fold Rack' : 'Expand Rack'}
                    onClick={() => s.toggleRackExpand(i)}
                  >
                    {d.kind === 'drum_rack' ? (s.drumPadsOpen ? '▾' : '▸') : expanded ? '▾' : '▸'}
                  </button>
                )}
              </span>
            );
          })}
          {flat.length === 0 && <span className="disp-devtab empty">No devices — press + to add</span>}
          {/* §6.4 — the selected pad appears as a device with a ▢ icon; pressing its
              button again toggles params ↔ choke/transpose settings */}
          {t.kind === 'drum' && device?.kind === 'drum_rack' && (
            <>
              <button
                className={`disp-devtab padtab ${s.padDeviceSel ? 'sel' : ''}`}
                title="Selected pad — press again: Choke & Transpose (§6.4.1) · Swap: replace only this pad (§6.4)"
                onClick={() => {
                  if (s.padDeviceSel) usePush.setState({ padOptsOpen: !s.padOptsOpen });
                  else usePush.setState({ padDeviceSel: true, padOptsOpen: false });
                }}
              >
                ▢ {s.padName(s.selectedDrumPad)}
              </button>
              <span className="disp-devtab simplerlbl">Simpler</span>
            </>
          )}
        </span>
        <span className="disp-meta">
          {s.playing ? `▶ ${(s.currentStep % 32) + 1}` : ''}{s.recording ? ' ● ' : ''}
          {SCALES[s.scaleIndex].name} · {NOTE_NAMES[s.root]} · {s.bpm} BPM{s.swing > 0 ? ` · Swing ${Math.round(s.swing * 100)}%` : ''}
        </span>
      </div>
      {/* §6.4.1 — pad color picking prompt over the pad grid */}
      {s.padColorPick != null && (
        <div className="pc-msg">Select a color for: {s.padName(s.padColorPick)}</div>
      )}
      <div className={grayed ? 'disp-grayed' : undefined} style={{ display: 'contents' }}>
        <div className={`disp-params ${grayed ? 'gray' : ''}`}>
          {t.kind === 'drum' && s.padDeviceSel && device?.kind === 'drum_rack' ? (
            // §6.4 — individual pad in Device View
            s.padOptsOpen ? (
              <ChokeTransposeCells
                choke={t.pads?.[s.selectedDrumPad]?.choke ?? 0}
                transpose={t.pads?.[s.selectedDrumPad]?.transpose ?? 0}
              />
            ) : (
              SIMPLER_LABELS.map((label, i) => {
                const fx = t.pads?.[s.selectedDrumPad]?.fx ?? PAD_FX_DEFAULT;
                const modes = ['One-Shot', 'Classic', 'Slicing'];
                return label === 'Mode'
                  ? <ParamCell key={i} label={label} value={modes[Math.round(fx[i] * 2)]} />
                  : label === 'Transpose'
                    ? <ParamCell key={i} label={label} value={`${Math.round(fx[i] * 96) - 48}`} unit="st" knob={fx[i]} />
                    : <ParamCell key={i} label={label} value={`${Math.round(fx[i] * 100)}`} unit="%" knob={fx[i]} />;
              })
            )
          ) : deviceIsRack && !drumPadDev ? (
            // §4.3.1 — Rack parameter bank (8 macros per page)
            Array.from({ length: 8 }, (_, i) => {
              const mi = s.macroBank * 8 + i;
              const m = macros[mi];
              if (!m) return <div className="disp-cell" key={i} />;
              const mapped = m.mappings.length > 0;
              return (
                <ParamCell
                  key={i}
                  label={macroName(m, mi)}
                  value={`${Math.round(m.value * 127)}`}
                  knob={mapped ? m.value : undefined}
                />
              );
            })
          ) : drumPadDev ? (
            SIMPLER_LABELS.map((label, i) => (
              <ParamCell key={i} label={label} value={`${Math.round(drumPadDev.fx[i] * 100)}`} unit="%" knob={drumPadDev.fx[i]} />
            ))
          ) : isFx ? (
            fxLabels.map((label, i) => (
              <ParamCell key={i} label={label} value={label === '—' ? '' : `${Math.round(device.fx[i] * 100)}`} unit={label === '—' ? undefined : '%'} knob={label === '—' ? undefined : device.fx[i]} />
            ))
          ) : (
            <>
              <ParamCell label="Oscillator" value="1·2" dim={`${(p.oscMix * 5).toFixed(1)} Mix`} />
              <ParamCell label="Table" value={TABLES[p.table % TABLES.length]} />
              <ParamCell label="Position" value={`${Math.round(p.position * 100)}`} unit="%" knob={p.position} />
              <ParamCell label="Filter Type" value={FILTER_TYPES[p.filterType % 3]} />
              <ParamCell label="Frequency" value={(20 * Math.pow(900, p.freq) / 1000).toFixed(1)} unit="kHz" knob={p.freq} />
              <ParamCell label="Resonance" value={(p.res * 100).toFixed(1)} unit="%" knob={p.res} />
              <ParamCell label="Mod Time" value={`${Math.round(p.modTime * 100)}`} unit="%" knob={p.modTime} />
              <ParamCell label="Mod Amt" value={`${Math.round(p.modAmt * 100)}`} unit="%" knob={p.modAmt} />
            </>
          )}
        </div>
        {t.kind === 'drum' && s.padDeviceSel && device?.kind === 'drum_rack' ? (
          // §6.4 — sample waveform of the selected pad (like the hardware display)
          <div className={`disp-visuals ${grayed ? 'gray' : ''}`}>
            {!s.padOptsOpen && <PadWaveform trackIdx={s.selected} padIdx={s.selectedDrumPad} color={grayed ? '#9aa0a6' : tc} />}
            <span className="disp-kit">
              Kit: {s.activePack ? `${packDef(s.activePack)?.name ?? s.activePack} 🗀` : KITS[s.sampleKit].name}
              {s.kitLoading ? ' …' : ''}
            </span>
          </div>
        ) : deviceIsRack && !drumPadDev ? (
          // §4.3.1.3/4 — Randomize Macros · Add Variation · stored variations
          <div className="rk-row">
            <button className={`rk-opt ${s.rackJogSel === 0 ? 'sel' : ''}`} title="Randomize Macros (§4.3.1.3) — jog wheel: select + press" onClick={s.randomizeMacros}>+ ⚄ Randomize Macros</button>
            <button className={`rk-opt ${s.rackJogSel === 1 ? 'sel' : ''}`} title="Add Variation (§4.3.1.4)" onClick={s.addVariation}>+ Add Variation</button>
            {variations.map((v, i) => (
              <span key={i} className={`rk-var ${s.rackJogSel === 2 + i ? 'sel' : ''}`}>
                <button className="rk-opt" onClick={() => s.applyVariation(i)} title="Recall this variation">▸ {v.name}</button>
                <button className="rk-varopts" title="Rename / Delete / Overwrite" onClick={() => usePush.setState({ variationOpts: i, variationRenaming: false })}>⋯</button>
              </span>
            ))}
            {s.variationOpts != null && variations[s.variationOpts] && (
              <span className="rk-varmenu">
                <button className="b-x" onClick={() => usePush.setState({ variationOpts: null, variationRenaming: false })}>✕</button>
                <span className="rk-varname">{variations[s.variationOpts].name}</span>
                {s.variationRenaming ? (
                  <VariationRename name={variations[s.variationOpts].name} />
                ) : (
                  <>
                    <button className="to-opt" onClick={() => usePush.setState({ variationRenaming: true })}>Rename</button>
                    <button className="to-opt" onClick={() => s.variationAction('delete')}>Delete</button>
                    <button className="to-opt" onClick={() => s.variationAction('overwrite')}>Overwrite</button>
                  </>
                )}
              </span>
            )}
          </div>
        ) : (
          <div className={`disp-visuals ${grayed ? 'gray' : ''}`}>
            {!isFx && !drumPadDev && <Wavetable table={p.table} position={p.position} color={grayed ? '#9aa0a6' : tc} />}
            {!isFx && !drumPadDev && <FilterCurve type={p.filterType} freq={p.freq} res={p.res} color={grayed ? '#9aa0a6' : tc} />}
            {isDrum && !isFx && (
              <span className="disp-kit">
                Kit: {s.activePack ? `${packDef(s.activePack)?.name ?? s.activePack} 🗀` : KITS[s.sampleKit].name}
                {s.kitLoading ? ' …' : ''}
              </span>
            )}
          </div>
        )}
      </div>
      {/* §4.3.1 — contextual Map / Unmap / Edit chip for the touched encoder */}
      {canMap && (
        <button className="ctx-chip" onClick={s.startMacroMap} title="Map this parameter to a macro (§4.3.1.1)">∷← Map</button>
      )}
      {touchedMacro && touchedMacro.mappings.length > 0 && (
        <span className="ctx-chips">
          <button className="ctx-chip" onClick={() => s.unmapMacro(s.macroBank * 8 + touched!)} title="Remove this macro's assignments (§4.3.1)">Unmap</button>
          <button className="ctx-chip" onClick={() => usePush.setState({ macroEdit: s.macroBank * 8 + touched!, touchedEnc: null })} title="Edit macro (§4.3.1.2)">Edit</button>
        </span>
      )}
      {s.chainsOpen && deviceIsRack && device!.kind !== 'drum_rack' ? (
        // §4.3 — chains revealed by holding the Rack's display button
        <div className="disp-paramtabs chains">
          {(device!.chains ?? []).map((c, i) => (
            <button key={i} className={`disp-ptab ${i === (device!.selectedChain ?? 0) ? 'sel' : ''}`} onClick={() => s.selectChain(i)}>
              {c.name}
            </button>
          ))}
          <button className="disp-ptab close" onClick={() => usePush.setState({ chainsOpen: false })}>✕</button>
        </div>
      ) : s.drumPadsOpen && device?.kind === 'drum_rack' ? (
        // §6.4 — expanded Drum Rack: individual pads along the lower display
        // (D-pad ◀ ▶ steps through pads; press selects without triggering)
        t.kind === 'drum' ? (
          <div className="disp-paramtabs drumpads">
            <span className="dp-rack">⠿ {s.selected + 1}-{t.name}</span>
            {(() => {
              const count = s.padCount();
              const start = Math.max(0, Math.min(s.selectedDrumPad - 3, count - 7));
              return Array.from({ length: Math.min(7, count) }, (_, k) => {
                const pi = start + k;
                return (
                  <button
                    key={pi}
                    className={`disp-ptab ${pi === s.selectedDrumPad ? 'sel' : ''}`}
                    title={`${s.padName(pi)} — select without triggering (§6.4)`}
                    onClick={() => usePush.setState({ selectedDrumPad: pi, padDeviceSel: true })}
                  >
                    {s.padName(pi)}
                  </button>
                );
              });
            })()}
          </div>
        ) : (
          <div className="disp-paramtabs drumpads">
            <span className="dp-rack">⠿ {t.name}</span>
            {(device.chains ?? []).map((c, i) => (
              <button key={i} className={`disp-ptab ${i === s.drumChainSel ? 'sel' : ''}`} onClick={() => s.selectDrumChain(i)}>
                {c.name}
              </button>
            ))}
          </div>
        )
      ) : s.deviceTabsOpen && device && !deviceIsRack ? (
        // §4.2 Device Parameter Tabs — selected with the lower display buttons
        <div className="disp-paramtabs">
          {DEVICE_TABS[device.kind].map((tab, i) => (
            <button
              key={tab}
              className={`disp-ptab ${i === s.deviceTab ? 'sel' : ''}`}
              onClick={() => usePush.setState({ deviceTab: i })}
            >
              {tab}
            </button>
          ))}
        </div>
      ) : (
        <TrackRow />
      )}
    </div>
  );
}

/** Inline rename input for a variation — §4.3.1.4. */
function VariationRename({ name: initial }: { name: string }) {
  const s = usePush();
  const [name, setName] = useState(initial);
  return (
    <input
      className="to-rename me-rename"
      autoFocus
      value={name}
      onChange={(e) => setName(e.target.value)}
      onKeyDown={(e) => {
        if (e.key === 'Enter') s.variationAction('rename', name);
        if (e.key === 'Escape') usePush.setState({ variationRenaming: false });
      }}
      onBlur={() => s.variationAction('rename', name)}
    />
  );
}
