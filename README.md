# Browser Beat Machine

![Browser Beat Machine](./beat-machine.png)

A grid-based groovebox that runs entirely in the browser, built with Vite + React + TypeScript + Zustand and the Web Audio API. Synths and the default drum kit are synthesized in the browser; real drum sample kits (CR-78, LinnDrum, KPR-77, R8, and more) stream on demand from the free Tone.js sample CDN — no API key required.

> **Disclaimer:** This is an independent, non-commercial hobby project. It is not affiliated with, authorized by, or endorsed by any hardware or software manufacturer. All product names, trademarks, and brands referenced are the property of their respective owners.

## Run

```bash
npm install
npm run dev    # open the printed localhost URL
```

Or open `dist/index.html` directly (pre-built).

## What works

- **64-pad grid** — three layouts depending on context:
  - *Note mode* (synth tracks): scale-aware grid (4ths/3rds/sequential), root notes lit blue, velocity from vertical click position
  - *Drum mode* (drum tracks): 4x4 drum pads (synthesized 808-style kit) + 32-step sequencer on the top half + loop-length pads
  - *Session mode*: 8 tracks x 8 scenes clip grid; click launches clips (Stop Clip switches to stop mode)
- **Display** — live Wavetable view: param values, wavetable visual, filter curve, mod dials, transport state, and the track row (808s, O Pads, Reece, Bass, Vocal, FX, MoogPhatty, Drum Machine)
- **8 encoders** — drag vertically: Osc Mix, Table, Position, Filter Type, Frequency, Resonance, Mod Time, Mod Amt — all change the actual sound. Hold **Shift** while dragging any encoder/knob for fine adjustment (as on typical hardware controllers)
- **Sample kits** — on a drum track, the **Swap** button cycles through 10 kits: the synthesized 808 kit plus 9 sampled kits (CR-78, LinnDrum, Kit 8, KPR-77, R8, Stark, Techno, FM 4-OP, Bongos) loaded from the free Tone.js CDN. Kits load lazily and cache; sounds without a sample (clap, crash, shaker…) fall back to synthesis. The active kit is shown in the display header
- **Transport** — Play/Stop, Record (records pad hits into the playing clip), New, Tap Tempo, swing knob, Quantize
- **Master volume knob**, **jog wheel** (scrubs wavetable position), **Swap** (cycles tables), **touch strip** (pitch bend)
- **Scale / Layout / Octave / arrows** — remap pads live
- **Repeat + rate column (1/32t-1/4)**, **Accent** (full velocity)
- **Mute / Solo / Lock / Stop Clip**, **Double Loop, Duplicate, Delete, Undo**
- Lower display buttons select tracks; track names on screen are clickable too
- **Racks & Macros** — Shift+click device buttons to *Group* devices into Instrument/Effect Racks (or *Ungroup* a rack); **Convert** wraps the track's devices into a Drum Rack; racks show ∷/⠿ icons and expand (▸) to reveal their selected chain (hold a rack's display button for the chain list; expand a Drum Rack for its pad row + per-pad sampler params). Each rack has 16 macros in two banks (press the selected rack's button to flip ●/●●): tap a parameter encoder → **Map** → touch a macro encoder to assign (multi-mapping + naming); tap a mapped macro for **Unmap**/**Edit** (rename, value, min/max, delete map). The jog wheel drives **Randomize Macros**, **Add Variation** and variation recall; nudge ▶ on a variation for Rename/Delete/Overwrite

Click anywhere first — browsers require a user gesture before audio starts.
