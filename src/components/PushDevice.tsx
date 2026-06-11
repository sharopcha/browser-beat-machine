import React, { useLayoutEffect, useRef, useState } from 'react';
import { engine } from '../audio/engine';
import { insertRange, usePush } from '../state/store';
import type { SynthParams } from '../types';
import { LAYOUTS, REPEAT_RATES, SCALES } from '../types';
import DisplayScreen from './DisplayScreen';
import PadGrid from './PadGrid';
import { Encoder, JogWheel, Knob, PushButton } from './controls';

const PARAM_KEYS: (keyof SynthParams)[] = ['oscMix', 'table', 'position', 'filterType', 'freq', 'res', 'modTime', 'modAmt'];


function TouchStrip() {
  const ref = useRef<HTMLDivElement>(null);
  const bend = usePush((s) => s.pitchBend);
  const onPointer = (e: React.PointerEvent) => {
    const r = ref.current!.getBoundingClientRect();
    const y = (e.clientY - r.top) / r.height;
    usePush.setState({ pitchBend: (0.5 - y) * 2 });
  };

  // Mouse wheel imitates the touch strip (per Push manual):
  // plain scroll = pitch bend (springs back like lifting a finger),
  // Shift+scroll = switch octaves.
  React.useEffect(() => {
    let idle: ReturnType<typeof setTimeout> | null = null;
    let octaveAcc = 0;
    const onWheel = (e: WheelEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return; // leave browser zoom alone
      e.preventDefault();
      const st = usePush.getState();
      const d = e.deltaY !== 0 ? e.deltaY : e.deltaX; // Shift remaps deltas on some browsers

      if (e.shiftKey) {
        octaveAcc += d;
        if (Math.abs(octaveAcc) >= 80) {
          const dir = octaveAcc > 0 ? -1 : 1; // scroll up = octave up
          const n = Math.min(7, Math.max(0, st.octave + dir));
          octaveAcc = 0;
          if (n !== st.octave) {
            usePush.setState({ octave: n });
            st.showMessage(`Octave ${n}`);
          }
        }
        return;
      }

      // scroll up = bend up; snap back to 0 shortly after scrolling stops
      const nb = Math.min(1, Math.max(-1, st.pitchBend - d * 0.0035));
      usePush.setState({ pitchBend: nb });
      if (idle) clearTimeout(idle);
      idle = setTimeout(() => usePush.setState({ pitchBend: 0 }), 200);
    };
    window.addEventListener('wheel', onWheel, { passive: false });
    return () => {
      window.removeEventListener('wheel', onWheel);
      if (idle) clearTimeout(idle);
    };
  }, []);
  return (
    <div
      ref={ref}
      className="touchstrip"
      onPointerDown={(e) => {
        (e.target as Element).setPointerCapture(e.pointerId);
        onPointer(e);
      }}
      onPointerMove={(e) => e.buttons && onPointer(e)}
      onPointerUp={() => usePush.setState({ pitchBend: 0 })}
      title="Touch strip — pitch bend"
    >
      <div className="strip-dot" style={{ top: `${(0.5 - bend / 2) * 100}%` }} />
    </div>
  );
}

/** Scale the device so it always fits (and fills) the viewport — no scrolling. */
function useFitScale(ref: React.RefObject<HTMLDivElement | null>) {
  const [scale, setScale] = useState(1);
  useLayoutEffect(() => {
    const fit = () => {
      const el = ref.current;
      if (!el) return;
      // offsetWidth/Height ignore transforms → natural layout size
      const margin = 16;
      setScale(Math.min(
        (window.innerWidth - margin) / el.offsetWidth,
        (window.innerHeight - margin) / el.offsetHeight,
      ));
    };
    fit();
    window.addEventListener('resize', fit);
    return () => window.removeEventListener('resize', fit);
  }, [ref]);
  return scale;
}

export default function PushDevice() {
  const s = usePush();
  const t = s.tracks[s.selected];
  const deviceRef = useRef<HTMLDivElement>(null);
  const scale = useFitScale(deviceRef);

  const device = t.devices[t.selectedDevice];
  const deviceIsFx = device && (device.kind === 'audio_effect' || device.kind === 'midi_effect');
  // Baseline for the "hold device button + turn encoder" move gesture (§4.2).
  const moveBase = useRef<number | null>(null);
  // Accumulator for jog-wheel browsing.
  const jogAcc = useRef(0);

  const setParamRel = (key: keyof SynthParams, d: number) => {
    const v = t.params[key];
    if (key === 'table') s.setParam(key, Math.min(5, Math.max(0, v + (d > 0 ? 1 : -1))));
    else if (key === 'filterType') s.setParam(key, Math.min(2, Math.max(0, v + (d > 0 ? 1 : -1))));
    else s.setParam(key, v + d);
  };

  // Encoder absolute-value handler for column i (instrument param or effect param),
  // intercepted by the §4.2 "hold device button + turn encoder" move gesture.
  const onEncoder = (i: number, v: number) => {
    const st = usePush.getState();
    if (st.heldDeviceBtn != null) {
      if (moveBase.current == null) moveBase.current = v;
      if (v - moveBase.current > 0.2) { st.moveDevice(st.heldDeviceBtn, 1); moveBase.current = v; }
      else if (moveBase.current - v > 0.2) { st.moveDevice(st.heldDeviceBtn, -1); moveBase.current = v; }
      return;
    }
    if (deviceIsFx) { s.setDeviceParam(i, v); return; }
    const k = PARAM_KEYS[i];
    if (k === 'table') s.setParam(k, Math.round(v * 5));
    else if (k === 'filterType') s.setParam(k, Math.round(v * 2));
    else s.setParam(k, v);
  };

  const encoderValue = (i: number) => {
    if (deviceIsFx) return device.fx[i];
    const k = PARAM_KEYS[i];
    return k === 'table' ? t.params.table / 5 : k === 'filterType' ? t.params.filterType / 2 : t.params[k];
  };

  const togglePlay = () => {
    if (s.playing) engine.stop();
    else {
      // arm demo clips on first play if nothing playing
      const st = usePush.getState();
      if (!st.tracks.some((tr) => tr.playingClip >= 0)) {
        const tracks = st.tracks.map((tr) => ({ ...tr, playingClip: tr.clips[0].exists ? 0 : -1 }));
        usePush.setState({ tracks });
      }
      engine.play();
    }
  };

  return (
    <div className="push-wrap">
      <div className="push" ref={deviceRef} style={{ transform: `scale(${scale})` }}>
        {/* ===== TOP: encoders ===== */}
        <div className="row encoders">
          <div className="enc-spacer" />
          {PARAM_KEYS.map((k, i) => (
            <Encoder
              key={k}
              label={deviceIsFx ? `fx ${i + 1}` : k}
              value={encoderValue(i)}
              onChange={(v) => onEncoder(i, v)}
            />
          ))}
          <div className="enc-spacer right" />
        </div>

        {/* ===== upper function row ===== */}
        <div className="row upper-fn">
          <div className="fn-icons">
            <PushButton icon={<IconDoc />} title="Set / File" onClick={() => s.showMessage('Set browser')} />
            <PushButton icon={<IconGear />} title="Setup" onClick={() => s.showMessage('Setup')} />
            <PushButton icon={<IconBulb />} title="Help" onClick={() => s.showMessage('Help: drag knobs, play pads, hit ▶')} />
            <PushButton icon={<IconUser />} title="User" onClick={() => s.showMessage('User mode')} />
          </div>
          <div className="disp-btns">
            {/* §4.2 — display buttons above the device names */}
            {Array.from({ length: 8 }, (_, i) => {
              const d = t.devices[i];
              if (s.pendingDevice) {
                // choose-position: buttons pick/confirm the insertion slot
                return (
                  <button
                    key={i}
                    className={`disp-btn ${i === s.pendingPos ? 'lit' : ''}`}
                    title={i === s.pendingPos ? `Confirm ${s.pendingDevice.name} here` : 'Move here'}
                    onClick={() => {
                      if (i === s.pendingPos) { s.confirmPending(); return; }
                      const [lo, hi] = insertRange(t.devices, s.pendingDevice!.kind);
                      usePush.setState({ pendingPos: Math.max(lo, Math.min(hi, i)) });
                    }}
                  />
                );
              }
              return (
                <button
                  key={d ? d.id : `e${i}`}
                  className={`disp-btn ${d && i === t.selectedDevice ? 'lit' : ''}`}
                  title={d ? `${d.name} — press: select / param tabs · hold + encoder: move · Mute/Delete held: mute/delete` : ''}
                  onPointerDown={() => { if (d) { moveBase.current = null; s.holdDeviceBtn(i); } }}
                  onPointerUp={() => s.holdDeviceBtn(null)}
                  onPointerLeave={() => usePush.getState().heldDeviceBtn === i && s.holdDeviceBtn(null)}
                  onClick={() => d && s.pressDeviceBtn(i)}
                />
              );
            })}
          </div>
          <div className="fn-icons right">
            <PushButton icon={<IconCapture />} title="Capture MIDI" onClick={() => s.showMessage('MIDI captured')} />
            <PushButton icon={<IconMix />} title="Mix" onClick={() => s.showMessage('Mix view')} />
            <PushButton icon={<IconClip />} title="Clip" onClick={() => s.showMessage('Clip view')} />
            <PushButton
              icon={<IconSession />}
              title="Session"
              active={s.mode === 'session'}
              onClick={() => usePush.setState({ mode: s.mode === 'session' ? (t.kind === 'drum' ? 'drum' : 'note') : 'session' })}
            />
          </div>
        </div>

        {/* ===== display row ===== */}
        <div className="row display-row">
          <div className="display-left">
            <Knob title="Master volume" value={s.masterVolume} onChange={(v) => usePush.setState({ masterVolume: v })} />
            <div className="undo-save">
              <PushButton label="Undo" onClick={s.undo} />
              <PushButton label="Save" onClick={() => { s.showMessage('Set saved'); }} />
            </div>
          </div>
          <DisplayScreen />
          <div className="display-right">
            <PushButton label="+" className="big-plus" title="Add — enter Browse Mode" active={s.browse} onClick={s.toggleBrowse} />
            <PushButton
              icon={<IconSwap />}
              title="Swap — Hot-Swap Mode (§4.2.1)"
              active={s.swap}
              color="#e832c8"
              onClick={s.toggleSwap}
            />
            <JogWheel
              onTurn={(d) => {
                const st = usePush.getState();
                if (st.browse || st.swap) {
                  jogAcc.current += d;
                  while (jogAcc.current > 0.12) { st.browseNav('up'); jogAcc.current -= 0.12; }
                  while (jogAcc.current < -0.12) { st.browseNav('down'); jogAcc.current += 0.12; }
                  return;
                }
                if (st.pendingDevice) {
                  jogAcc.current += d;
                  while (jogAcc.current > 0.2) { st.movePending(-1); jogAcc.current -= 0.2; }
                  while (jogAcc.current < -0.2) { st.movePending(1); jogAcc.current += 0.2; }
                  return;
                }
                setParamRel('position', d);
              }}
              onClick={() => {
                const st = usePush.getState();
                if (st.browse || st.swap) st.browseNav('enter');
                else if (st.pendingDevice) st.confirmPending();
                else s.showMessage('Load');
              }}
            />
          </div>
        </div>

        {/* ===== lower display buttons (track selectors) ===== */}
        <div className="row lower-fn">
          <div className="fn-icons">
            <PushButton icon={<IconLock />} title="Lock" active={s.lock} onClick={() => usePush.setState({ lock: !s.lock })} />
            <PushButton icon={<IconStop />} title="Stop Clip" active={s.stopMode} onClick={() => usePush.setState({ stopMode: !s.stopMode })} />
            <PushButton
              label="M"
              title="Mute — press: mute track · hold + device button: mute device (§4.2)"
              active={t.mute || s.muteHeld}
              color="#fb923c"
              onDown={() => usePush.setState({ muteHeld: true, muteConsumed: false })}
              onUp={() => {
                const st = usePush.getState();
                usePush.setState({ muteHeld: false });
                if (!st.muteConsumed) st.toggleMute();
              }}
            />
            <PushButton label="S" title="Solo" active={t.solo} color="#38bdf8" onClick={s.toggleSolo} />
          </div>
          <div className="disp-btns">
            {s.tracks.map((tr, i) => (
              <button
                key={i}
                className={`disp-btn track ${i === s.selected ? 'lit' : ''} ${s.trackOptions != null && s.groupSel.includes(i) ? 'groupsel' : ''}`}
                style={{ '--c': tr.color } as React.CSSProperties}
                title={`${tr.name} — Shift+press: track options (§4.2.2)`}
                onClick={() => {
                  const st = usePush.getState();
                  if (st.shift) {
                    // §4.2.2 — Shift + lower display button opens track options;
                    // further Shift+presses select tracks to group
                    if (st.trackOptions == null) st.openTrackOptions(i);
                    else usePush.setState({
                      groupSel: st.groupSel.includes(i) ? st.groupSel.filter((x) => x !== i) : [...st.groupSel, i],
                    });
                  } else s.selectTrack(i);
                }}
              />
            ))}
          </div>
          <div className="fn-icons right single">
            <button className="disp-btn master" title="Master" onClick={() => s.showMessage('Master')} />
          </div>
        </div>

        {/* ===== MAIN ===== */}
        <div className="main">
          {/* left column */}
          <div className="left-col">
            <Knob size={34} title="Swing" value={s.swing} onChange={(v) => usePush.setState({ swing: v })} />
            <div className="lgroup">
              <PushButton label={<>Tap<br />Tempo</>} onClick={s.tapTempo} />
              <PushButton icon={<IconQuant />} title="Quantize" onClick={s.quantizeClip} />
              <PushButton label="Quantize" className="text-sm" onClick={s.quantizeClip} />
            </div>
            <div className="lgroup">
              <PushButton label="Fixed Length" active={s.fixedLength} onClick={() => usePush.setState({ fixedLength: !s.fixedLength })} />
              <PushButton label="Automate" className="automate" active={s.automate} color="#ef4444" onClick={() => usePush.setState({ automate: !s.automate })} />
            </div>
            <div className="lgroup">
              <PushButton label="New" onClick={s.newClip} />
              <PushButton icon={<IconExpand />} title="Session toggle" onClick={() => usePush.setState({ mode: s.mode === 'session' ? 'note' : 'session' })} />
              <PushButton
                icon={<span className={`rec-circle ${s.recording ? 'on' : ''}`} />}
                title="Record"
                active={s.recording}
                color="#ef4444"
                onClick={() => usePush.setState({ recording: !s.recording })}
              />
            </div>
            <PushButton
              icon={<IconPlay playing={s.playing} />}
              className="play-btn"
              title="Play / Stop"
              active={s.playing}
              color="#22c55e"
              onClick={togglePlay}
            />
          </div>

          <TouchStrip />

          <PadGrid />

          {/* repeat-rate column */}
          <div className="rate-col">
            {REPEAT_RATES.map((r, i) => (
              <PushButton
                key={r}
                label={r}
                className="rate"
                active={s.repeatRate === i && s.repeat}
                color="#facc15"
                onClick={() => usePush.setState({ repeatRate: i, repeat: true })}
              />
            ))}
          </div>

          {/* right column */}
          <div className="right-col">
            <div className="dpad">
              <PushButton icon={<>▲</>} className="d-up" onClick={() => (s.browse || s.swap) ? s.browseNav('up') : usePush.setState({ octave: Math.min(7, s.octave + 1) })} title="Up" />
              <PushButton icon={<>◀</>} className="d-left" onClick={() => (s.browse || s.swap) ? s.browseNav('left') : s.pendingDevice ? s.movePending(-1) : usePush.setState({ root: (s.root + 11) % 12 })} title="Left" />
              <PushButton icon={<>•</>} className="d-center" onClick={() => (s.browse || s.swap) ? s.browseNav('enter') : s.pendingDevice ? s.confirmPending() : s.showMessage('Enter')} title="Enter" />
              <PushButton icon={<>▶</>} className="d-right" onClick={() => (s.browse || s.swap) ? s.browseNav('right') : s.pendingDevice ? s.movePending(1) : usePush.setState({ root: (s.root + 1) % 12 })} title="Right" />
              <PushButton icon={<>▼</>} className="d-down" onClick={() => (s.browse || s.swap) ? s.browseNav('down') : usePush.setState({ octave: Math.max(0, s.octave - 1) })} title="Down" />
            </div>
            <div className="rgrid two">
              <PushButton icon={<IconScaleGrid />} label="Scale" className="stack" onClick={() => { const n = (s.scaleIndex + 1) % SCALES.length; usePush.setState({ scaleIndex: n }); s.showMessage(`Scale: ${SCALES[n].name}`); }} />
              <PushButton icon={<IconLayout />} label="Layout" className="stack" onClick={() => { const n = (s.layout + 1) % 3; usePush.setState({ layout: n }); s.showMessage(`Layout: ${LAYOUTS[n]}`); }} />
            </div>
            <div className="rgrid two">
              <PushButton label="Repeat" active={s.repeat} color="#facc15" onClick={() => usePush.setState({ repeat: !s.repeat })} />
              <PushButton label="Accent" active={s.accent} color="#f87171" onClick={() => usePush.setState({ accent: !s.accent })} />
              <PushButton label={<>Double<br />Loop</>} onClick={s.doubleLoop} />
              <PushButton label="Duplicate" onClick={s.duplicateClip} />
              <PushButton label="Convert" onClick={() => s.showMessage('Converted to new track')} />
              <PushButton
                label="Delete"
                title="Delete — press: delete clip · hold + device button: delete device (§4.2)"
                active={s.deleteHeld}
                color="#ef4444"
                onDown={() => usePush.setState({ deleteHeld: true, deleteConsumed: false })}
                onUp={() => {
                  const st = usePush.getState();
                  usePush.setState({ deleteHeld: false });
                  if (!st.deleteConsumed) st.deleteClip();
                }}
              />
            </div>
            <div className="octave-block">
              <div className="oct-label">Octave</div>
              <div className="rgrid two tight">
                <PushButton label="Page ◀" className="dim-btn" onClick={() => s.showMessage('Page left')} />
                <PushButton icon={<>▲</>} onClick={() => { const n = Math.min(7, s.octave + 1); usePush.setState({ octave: n }); s.showMessage(`Octave ${n}`); }} />
              </div>
              <div className="rgrid two tight">
                <PushButton icon={<>▼</>} onClick={() => { const n = Math.max(0, s.octave - 1); usePush.setState({ octave: n }); s.showMessage(`Octave ${n}`); }} />
                <PushButton label="Page ▶" className="dim-btn" onClick={() => s.showMessage('Page right')} />
              </div>
              <div className="oct-label">Octave</div>
            </div>
            <div className="rgrid two">
              <PushButton label="Shift" active={s.shift} onDown={() => usePush.setState({ shift: true })} onUp={() => usePush.setState({ shift: false })} />
              <PushButton label="Select" active={s.selectHeld} onDown={() => usePush.setState({ selectHeld: true })} onUp={() => usePush.setState({ selectHeld: false })} />
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

/* ---- inline icons ---- */
const I = (d: string) => (
  <svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" strokeWidth="2">
    <path d={d} />
  </svg>
);
const IconDoc = () => I('M6 3h9l4 4v14H6z M14 3v5h5');
const IconGear = () => (
  <svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" strokeWidth="2">
    <circle cx="12" cy="12" r="3" />
    <path d="M12 2v3M12 19v3M2 12h3M19 12h3M4.9 4.9l2.1 2.1M17 17l2.1 2.1M19.1 4.9L17 7M7 17l-2.1 2.1" />
  </svg>
);
const IconBulb = () => I('M9 18h6M10 21h4M12 3a6 6 0 0 1 4 10c-.7.6-1 1.2-1 2h-6c0-.8-.3-1.4-1-2a6 6 0 0 1 4-10z');
const IconUser = () => (
  <svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" strokeWidth="2">
    <circle cx="12" cy="8" r="4" />
    <path d="M4 21c0-4 4-6 8-6s8 2 8 6" />
  </svg>
);
const IconCapture = () => (
  <svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" strokeWidth="2">
    <path d="M21 12a9 9 0 1 1-3-6.7" /><path d="M21 3v6h-6" />
  </svg>
);
const IconMix = () => I('M5 20V10M10 20V4M15 20v-8M20 20V7');
const IconClip = () => (
  <svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" strokeWidth="2">
    <rect x="4" y="6" width="16" height="12" rx="1" /><path d="M10 10l5 2-5 2z" fill="currentColor" />
  </svg>
);
const IconSession = () => I('M5 4v16M10 4v16M15 4v16M20 4v16');
const IconSwap = () => (
  <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="2">
    <path d="M4 9a8 8 0 0 1 14-3l2 2M20 15a8 8 0 0 1-14 3l-2-2" /><path d="M20 4v4h-4M4 20v-4h4" />
  </svg>
);
const IconLock = () => (
  <svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" strokeWidth="2">
    <rect x="5" y="11" width="14" height="9" rx="1" /><path d="M8 11V7a4 4 0 0 1 8 0v4" />
  </svg>
);
const IconStop = () => (
  <svg viewBox="0 0 24 24" width="11" height="11" fill="currentColor"><rect x="6" y="6" width="12" height="12" /></svg>
);
const IconQuant = () => I('M4 12h4l2-6 4 12 2-6h4');
const IconExpand = () => I('M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5');
const IconScaleGrid = () => I('M4 4h4v4H4zM10 4h4v4h-4zM16 4h4v4h-4zM4 10h4v4H4zM10 10h4v4h-4z');
const IconLayout = () => I('M6 4v16M12 4v16M18 4v16');
const IconPlay = ({ playing }: { playing: boolean }) =>
  playing ? (
    <svg viewBox="0 0 24 24" width="16" height="16" fill="#22c55e"><rect x="6" y="6" width="12" height="12" /></svg>
  ) : (
    <svg viewBox="0 0 24 24" width="16" height="16" fill="#22c55e"><path d="M7 4l13 8-13 8z" /></svg>
  );
