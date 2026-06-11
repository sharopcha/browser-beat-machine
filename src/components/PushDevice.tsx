import React, { useLayoutEffect, useRef, useState } from 'react';
import { engine } from '../audio/engine';
import { flatDevices, insertRange, usePush } from '../state/store';
import type { SynthParams } from '../types';
import { isRack, LAYOUTS, REPEAT_RATES, SCALES } from '../types';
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

  const flat = flatDevices(t, s.expandedRacks);
  const entry = flat[Math.min(t.selectedDevice, flat.length - 1)];
  const device = entry?.d;
  const deviceIsRack = isRack(device);
  const deviceIsFx = device && (device.kind === 'audio_effect' || device.kind === 'midi_effect');
  const drumPadDev = device?.kind === 'drum_rack' && s.drumChainSel != null ? device.chains?.[s.drumChainSel]?.devices[0] : undefined;
  // Baseline for the "hold device button + turn encoder" move gesture (§4.2).
  const moveBase = useRef<number | null>(null);
  // Accumulator for jog-wheel browsing.
  const jogAcc = useRef(0);
  // Hold timer: keeping a Rack's display button pressed reveals its chains (§4.3).
  const chainTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const setParamRel = (key: keyof SynthParams, d: number) => {
    const v = t.params[key];
    if (key === 'table') s.setParam(key, Math.min(5, Math.max(0, v + (d > 0 ? 1 : -1))));
    else if (key === 'filterType') s.setParam(key, Math.min(2, Math.max(0, v + (d > 0 ? 1 : -1))));
    else s.setParam(key, v + d);
  };

  // §4.3.1 — touching an encoder (pointerdown) selects it for Map/Unmap/Edit,
  // or, in Macro Map mode, assigns the pending parameter to that macro.
  const onEncoderTouch = (i: number) => {
    const st = usePush.getState();
    if (st.macroMap) { st.mapToMacro(st.macroBank * 8 + i); return; }
    if (st.macroEdit != null) return;
    usePush.setState({ touchedEnc: i });
  };

  // Encoder absolute-value handler for column i (instrument param or effect param),
  // intercepted by the §4.2 "hold device button + turn encoder" move gesture.
  const onEncoder = (i: number, v: number) => {
    const st = usePush.getState();
    // §5.1.5 — third encoder switches Set sorting between date and name
    if (st.setsOpen) {
      if (i === 2) usePush.setState({ setSortBy: v > 0.5 ? 'name' : 'date' });
      return;
    }
    if (st.heldDeviceBtn != null) {
      if (moveBase.current == null) moveBase.current = v;
      if (v - moveBase.current > 0.2) { st.moveDevice(st.heldDeviceBtn, 1); moveBase.current = v; }
      else if (moveBase.current - v > 0.2) { st.moveDevice(st.heldDeviceBtn, -1); moveBase.current = v; }
      return;
    }
    // §4.3.1.2 — Edit screen rerouting: enc1 selects macro, enc3 value, enc5 min, enc6 max
    if (st.macroEdit != null) {
      if (i === 0) usePush.setState({ macroEdit: Math.min(15, Math.max(0, Math.round(v * 15))) });
      else if (i === 2) st.setMacroRange('value', v);
      else if (i === 4) st.setMacroRange('min', v);
      else if (i === 5) st.setMacroRange('max', v);
      return;
    }
    if (st.macroMap) return; // values not editable while mapping
    if (deviceIsRack && !drumPadDev) { s.setMacro(st.macroBank * 8 + i, v); return; } // §4.3.1 macros
    if (deviceIsFx || drumPadDev) { s.setDeviceParam(i, v); return; }
    const k = PARAM_KEYS[i];
    if (k === 'table') s.setParam(k, Math.round(v * 5));
    else if (k === 'filterType') s.setParam(k, Math.round(v * 2));
    else s.setParam(k, v);
  };

  const encoderValue = (i: number) => {
    if (deviceIsRack && !drumPadDev) return device?.macros?.[s.macroBank * 8 + i]?.value ?? 0;
    if (drumPadDev) return drumPadDev.fx[i];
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
              label={deviceIsRack ? `Macro ${s.macroBank * 8 + i + 1}` : deviceIsFx ? `fx ${i + 1}` : k}
              value={encoderValue(i)}
              onChange={(v) => onEncoder(i, v)}
              onTouch={() => onEncoderTouch(i)}
            />
          ))}
          <div className="enc-spacer right" />
        </div>

        {/* ===== upper function row ===== */}
        <div className="row upper-fn">
          <div className="fn-icons">
            <PushButton icon={<IconDoc />} title="Sets — view and open saved Sets (§5.1.4)" active={s.setsOpen} onClick={s.toggleSets} />
            <PushButton icon={<IconGear />} title="Setup" onClick={() => s.showMessage('Setup')} />
            <PushButton icon={<IconBulb />} title="Help" onClick={() => s.showMessage('Help: drag knobs, play pads, hit ▶')} />
            <PushButton icon={<IconUser />} title="User" onClick={() => s.showMessage('User mode')} />
          </div>
          <div className="disp-btns">
            {/* §4.2/§4.3 — display buttons above the device names (flat: Racks expand) */}
            {Array.from({ length: 8 }, (_, i) => {
              const d = flat[i]?.d;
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
                  title={d ? `${d.name} — press: select / param tabs · hold + encoder: move · ${isRack(d) ? 'hold: chains (§4.3) · ' : ''}Mute/Delete held: mute/delete · Shift+press: Group (§4.3)` : ''}
                  onPointerDown={() => {
                    if (!d) return;
                    moveBase.current = null;
                    s.holdDeviceBtn(i);
                    // §4.3 — keep a Rack's button held to access its chains
                    if (isRack(d) && d.kind !== 'drum_rack' && (d.chains?.length ?? 0) > 0) {
                      if (chainTimer.current) clearTimeout(chainTimer.current);
                      chainTimer.current = setTimeout(() => {
                        const st = usePush.getState();
                        if (st.heldDeviceBtn === i) {
                          const tr = st.tracks[st.selected];
                          if (tr.selectedDevice !== i) {
                            const tracks = st.tracks.slice();
                            tracks[st.selected] = { ...tr, selectedDevice: i };
                            usePush.setState({ tracks });
                          }
                          usePush.setState({ chainsOpen: true });
                        }
                      }, 450);
                    }
                  }}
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
              title="Session · hold + New: create a new Set (§5.1)"
              active={s.mode === 'session' || s.sessionHeld}
              onDown={() => usePush.setState({ sessionHeld: true })}
              onUp={() => usePush.setState({ sessionHeld: false })}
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
              <PushButton
                label="Save"
                title="Save Set (§5.1.1) · Shift+Save: new version (§5.1.2) · Duplicate+Save: new Project (§5.1.3) · hold + device button: save preset (§5.2)"
                active={s.saveHeld}
                onDown={() => usePush.setState({ saveHeld: true, saveConsumed: false })}
                onUp={() => {
                  const st = usePush.getState();
                  usePush.setState({ saveHeld: false });
                  if (st.saveConsumed) return;
                  st.saveSet(st.shift ? 'version' : st.duplicateHeld ? 'project' : 'save');
                  if (st.duplicateHeld) usePush.setState({ duplicateConsumed: true });
                }}
              />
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
                if (st.setsOpen) {
                  // §5.1.4 — scroll through Sets with the jog wheel
                  jogAcc.current += d;
                  const count = st.sets.length;
                  while (jogAcc.current > 0.12) { usePush.setState({ setsSel: Math.max(0, st.setsSel - 1) }); jogAcc.current -= 0.12; }
                  while (jogAcc.current < -0.12) { usePush.setState({ setsSel: Math.min(count - 1, st.setsSel + 1) }); jogAcc.current += 0.12; }
                  return;
                }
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
                if (deviceIsRack && !drumPadDev) {
                  // §4.3.1.3/4 — jog selects Randomize Macros / Add Variation / variations
                  const count = 2 + (device?.variations?.length ?? 0);
                  jogAcc.current += d;
                  while (jogAcc.current > 0.2) { usePush.setState({ rackJogSel: Math.max(0, st.rackJogSel - 1) }); jogAcc.current -= 0.2; }
                  while (jogAcc.current < -0.2) { usePush.setState({ rackJogSel: Math.min(count - 1, st.rackJogSel + 1) }); jogAcc.current += 0.2; }
                  return;
                }
                setParamRel('position', d);
              }}
              onClick={() => {
                const st = usePush.getState();
                if (st.fileCtx) { st.confirmDeleteFile(); return; } // §5.3 — press = Delete
                if (st.setsOpen) {
                  const sv = st.sortedSets()[st.setsSel];
                  if (sv) st.openSet(sv.id); // §5.1.4 — press the jog wheel to load
                  return;
                }
                if (st.browse || st.swap) st.browseNav('enter');
                else if (st.pendingDevice) st.confirmPending();
                else if (deviceIsRack && !drumPadDev) {
                  // §4.3.1 — press the jog wheel to run the selected Rack option
                  if (st.rackJogSel === 0) st.randomizeMacros();
                  else if (st.rackJogSel === 1) st.addVariation();
                  else st.applyVariation(st.rackJogSel - 2);
                }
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
              <PushButton
                label="New"
                title="New clip · Session held: new Set (§5.1)"
                onClick={() => (usePush.getState().sessionHeld ? s.newSet() : s.newClip())}
              />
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
              <PushButton icon={<>▲</>} className="d-up" onClick={() => s.setsOpen ? usePush.setState({ setsSel: Math.max(0, s.setsSel - 1) }) : (s.browse || s.swap) ? s.browseNav('up') : usePush.setState({ octave: Math.min(7, s.octave + 1) })} title="Up" />
              <PushButton icon={<>◀</>} className="d-left" onClick={() => s.fileCtx ? s.closeFileCtx() : s.setsOpen ? s.toggleSets() : (s.browse || s.swap) ? s.browseNav('left') : s.pendingDevice ? s.movePending(-1) : usePush.setState({ root: (s.root + 11) % 12 })} title="Left" />
              <PushButton
                icon={<>•</>}
                className="d-center"
                onClick={() => {
                  if (s.fileCtx) { s.confirmDeleteFile(); return; } // §5.3 — center = Delete
                  if (s.setsOpen) { const sv = s.sortedSets()[s.setsSel]; if (sv) s.openSet(sv.id); return; }
                  if (s.browse || s.swap) { s.browseNav('enter'); return; }
                  if (s.pendingDevice) { s.confirmPending(); return; }
                  s.showMessage('Enter');
                }}
                title="Enter"
              />
              <PushButton
                icon={<>▶</>}
                className="d-right"
                onClick={() => {
                  // §5.3 — nudge right on a Set shows its Delete/Rename menu
                  if (s.setsOpen) {
                    const sv = s.sortedSets()[s.setsSel];
                    if (sv) s.openFileCtx('set', sv.id);
                    return;
                  }
                  if (s.browse || s.swap) { s.browseNav('right'); return; }
                  if (s.pendingDevice) { s.movePending(1); return; }
                  // §4.3.1.4 — nudge right on a selected variation opens its editing options
                  if (deviceIsRack && s.rackJogSel >= 2) { usePush.setState({ variationOpts: s.rackJogSel - 2, variationRenaming: false }); return; }
                  usePush.setState({ root: (s.root + 1) % 12 });
                }}
                title="Right"
              />
              <PushButton icon={<>▼</>} className="d-down" onClick={() => s.setsOpen ? usePush.setState({ setsSel: Math.min(s.sets.length - 1, s.setsSel + 1) }) : (s.browse || s.swap) ? s.browseNav('down') : usePush.setState({ octave: Math.max(0, s.octave - 1) })} title="Down" />
            </div>
            <div className="rgrid two">
              <PushButton icon={<IconScaleGrid />} label="Scale" className="stack" onClick={() => { const n = (s.scaleIndex + 1) % SCALES.length; usePush.setState({ scaleIndex: n }); s.showMessage(`Scale: ${SCALES[n].name}`); }} />
              <PushButton icon={<IconLayout />} label="Layout" className="stack" onClick={() => { const n = (s.layout + 1) % 3; usePush.setState({ layout: n }); s.showMessage(`Layout: ${LAYOUTS[n]}`); }} />
            </div>
            <div className="rgrid two">
              <PushButton label="Repeat" active={s.repeat} color="#facc15" onClick={() => usePush.setState({ repeat: !s.repeat })} />
              <PushButton label="Accent" active={s.accent} color="#f87171" onClick={() => usePush.setState({ accent: !s.accent })} />
              <PushButton label={<>Double<br />Loop</>} onClick={s.doubleLoop} />
              <PushButton
                label="Duplicate"
                title="Duplicate clip · hold + Save: save Set as a new Project (§5.1.3)"
                active={s.duplicateHeld}
                onDown={() => usePush.setState({ duplicateHeld: true, duplicateConsumed: false })}
                onUp={() => {
                  const st = usePush.getState();
                  usePush.setState({ duplicateHeld: false });
                  if (!st.duplicateConsumed) st.duplicateClip();
                }}
              />
              <PushButton
                label="Convert"
                title="Convert — place the track's devices into a Drum Rack (§4.3)"
                active={s.convertOpen}
                onClick={() => (t.devices.length ? usePush.setState({ convertOpen: !s.convertOpen }) : s.showMessage('Nothing to convert'))}
              />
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
