import { packUrls } from '../state/library';
import { usePush } from '../state/store';
import type { PadCfg, SynthParams, Track } from '../types';
import { KITS, TICK } from '../types';

const FILTER_MAP: BiquadFilterType[] = ['lowpass', 'highpass', 'bandpass'];
const freqOf = (v: number) => 20 * Math.pow(900, v); // 20Hz..18kHz

class Voice {
  osc1: OscillatorNode;
  osc2: OscillatorNode;
  g1: GainNode;
  g2: GainNode;
  filter: BiquadFilterNode;
  amp: GainNode;
  lfo: OscillatorNode;
  lfoGain: GainNode;
  note: number;
  baseFreq: number;

  constructor(ctx: AudioContext, out: GainNode, note: number, vel: number, p: SynthParams, when: number) {
    this.note = note;
    this.baseFreq = freqOf(p.freq);
    const f = 440 * Math.pow(2, (note - 69) / 12);
    const tables: OscillatorType[][] = [
      ['sine', 'triangle'], ['square', 'sawtooth'], ['sawtooth', 'sawtooth'],
      ['triangle', 'square'], ['sine', 'square'], ['square', 'square'],
    ];
    const [w1, w2] = tables[p.table % tables.length];
    this.osc1 = ctx.createOscillator();
    this.osc2 = ctx.createOscillator();
    this.osc1.type = w1;
    this.osc2.type = w2;
    this.osc1.frequency.value = f;
    this.osc2.frequency.value = f * (1 + 0.012 * (p.position - 0.5)); // subtle detune by position
    this.osc2.detune.value = -8 + p.position * 16;
    this.g1 = ctx.createGain();
    this.g2 = ctx.createGain();
    this.g1.gain.value = 1 - p.oscMix;
    this.g2.gain.value = p.oscMix;
    this.filter = ctx.createBiquadFilter();
    this.filter.type = FILTER_MAP[p.filterType % 3];
    this.filter.frequency.value = freqOf(p.freq);
    this.filter.Q.value = p.res * 18;
    this.amp = ctx.createGain();
    this.amp.gain.value = 0;
    // LFO -> filter freq
    this.lfo = ctx.createOscillator();
    this.lfo.frequency.value = 0.2 + p.modTime * 12;
    this.lfoGain = ctx.createGain();
    this.lfoGain.gain.value = p.modAmt * freqOf(p.freq) * 0.6;
    this.lfo.connect(this.lfoGain).connect(this.filter.frequency);

    this.osc1.connect(this.g1).connect(this.filter);
    this.osc2.connect(this.g2).connect(this.filter);
    this.filter.connect(this.amp).connect(out);

    const a = 0.01 + (1 - vel) * 0.02;
    this.amp.gain.setValueAtTime(0, when);
    this.amp.gain.linearRampToValueAtTime(0.32 * vel, when + a);
    this.osc1.start(when);
    this.osc2.start(when);
    this.lfo.start(when);
  }

  /** Aftertouch: 0..1 finger pressure -> opens the filter (Push-style pressure modulation). */
  pressure(amount: number) {
    const t = this.osc1.context.currentTime;
    const f = Math.min(18000, this.baseFreq * (1 + amount * 2.5));
    this.filter.frequency.setTargetAtTime(f, t, 0.02);
  }

  bend(semitones: number) {
    const cents = semitones * 100;
    this.osc1.detune.setTargetAtTime(cents, this.osc1.context.currentTime, 0.01);
    this.osc2.detune.setTargetAtTime(cents, this.osc2.context.currentTime, 0.01);
  }

  release(when: number) {
    const t = Math.max(when, this.osc1.context.currentTime);
    this.amp.gain.cancelScheduledValues(t);
    this.amp.gain.setTargetAtTime(0, t, 0.12);
    this.osc1.stop(t + 1.2);
    this.osc2.stop(t + 1.2);
    this.lfo.stop(t + 1.2);
  }
}

class Engine {
  ctx: AudioContext | null = null;
  master!: GainNode;
  trackGains: GainNode[] = [];
  voices = new Map<string, Voice>();
  timer: ReturnType<typeof setInterval> | null = null;
  nextStepTime = 0;
  step = 0;
  noiseBuf!: AudioBuffer;
  /** kit base url -> sample name -> decoded buffer */
  sampleCache = new Map<string, Map<string, AudioBuffer>>();
  loadingKits = new Set<string>();
  /** §5.4 Packs — sample url -> decoded buffer (shared across packs). */
  packSampleCache = new Map<string, AudioBuffer>();

  ensure() {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') this.ctx.resume();
      return this.ctx;
    }
    const ctx = new AudioContext();
    this.ctx = ctx;
    this.master = ctx.createGain();
    const comp = ctx.createDynamicsCompressor();
    this.master.connect(comp).connect(ctx.destination);
    this.master.gain.value = usePush.getState().masterVolume;
    for (let i = 0; i < 8; i++) {
      const g = ctx.createGain();
      g.connect(this.master);
      this.trackGains.push(g);
    }
    const len = ctx.sampleRate;
    this.noiseBuf = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = this.noiseBuf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    usePush.subscribe((s, prev) => {
      if (s.masterVolume !== prev.masterVolume && this.ctx)
        this.master.gain.setTargetAtTime(s.masterVolume, this.ctx.currentTime, 0.01);
      if (s.pitchBend !== prev.pitchBend)
        this.voices.forEach((v) => v.bend(s.pitchBend * 2));
    });
    return ctx;
  }

  audible(t: Track, all: Track[]) {
    const anySolo = all.some((x) => x.solo);
    if (anySolo) return t.solo;
    return !t.mute;
  }

  noteOn(trackIdx: number, note: number, vel: number) {
    const ctx = this.ensure();
    const s = usePush.getState();
    const t = s.tracks[trackIdx];
    if (!this.audible(t, s.tracks)) return;
    const out = this.trackGains[trackIdx];
    out.gain.value = t.volume;
    if (t.kind === 'drum') {
      this.drum(note, vel, ctx.currentTime, out, trackIdx);
      return;
    }
    const key = `${trackIdx}:${note}`;
    this.voices.get(key)?.release(ctx.currentTime);
    const v = new Voice(ctx, out, note, vel, t.params, ctx.currentTime);
    if (s.pitchBend) v.bend(s.pitchBend * 2);
    this.voices.set(key, v);
  }

  /** Per-note aftertouch from the trackpad helper. No-op for drums (one-shots). */
  aftertouch(trackIdx: number, note: number, amount: number) {
    this.voices.get(`${trackIdx}:${note}`)?.pressure(amount);
  }

  noteOff(trackIdx: number, note: number) {
    const ctx = this.ensure();
    const key = `${trackIdx}:${note}`;
    const v = this.voices.get(key);
    if (v) {
      v.release(ctx.currentTime);
      this.voices.delete(key);
    }
  }

  /** Fetch + decode a remote sample kit (free Tone.js CDN, no API key). */
  async loadKit(kitIdx: number) {
    const kit = KITS[kitIdx];
    if (!kit?.base || this.sampleCache.has(kit.base) || this.loadingKits.has(kit.base)) return;
    const ctx = this.ensure();
    this.loadingKits.add(kit.base);
    usePush.setState({ kitLoading: true });
    const files = ['kick', 'snare', 'hihat', 'tom1', 'tom2', 'tom3'];
    const bufs = new Map<string, AudioBuffer>();
    await Promise.all(
      files.map(async (f) => {
        try {
          const res = await fetch(`${kit.base}/${f}.mp3`);
          if (!res.ok) return;
          bufs.set(f, await ctx.decodeAudioData(await res.arrayBuffer()));
        } catch {
          /* missing/offline sample -> synth fallback */
        }
      }),
    );
    this.sampleCache.set(kit.base, bufs);
    this.loadingKits.delete(kit.base);
    usePush.setState({ kitLoading: false });
    const st = usePush.getState();
    st.showMessage(bufs.size ? `Kit loaded: ${kit.name}` : `Kit unavailable — using synth`);
  }

  /** §5.4.1 — download a Pack's samples one by one, reporting progress.
   *  Honors pause: stops when the pack's status leaves 'downloading'.
   *  Returns true when every sample is cached. */
  async loadPack(
    urls: string[],
    onProgress: (done: number, total: number) => void,
    isActive: () => boolean,
  ): Promise<boolean> {
    const ctx = this.ensure();
    let done = urls.filter((u) => this.packSampleCache.has(u)).length;
    onProgress(done, urls.length);
    for (const url of urls) {
      if (!isActive()) return false; // paused / cancelled
      if (this.packSampleCache.has(url)) continue;
      try {
        const res = await fetch(url);
        if (res.ok) this.packSampleCache.set(url, await ctx.decodeAudioData(await res.arrayBuffer()));
      } catch {
        /* skip missing sample */
      }
      done++;
      onProgress(done, urls.length);
    }
    return true;
  }

  /** Drop a pack's cached samples (Delete Download / Uninstall — §5.4.2). */
  clearPack(urls: string[]) {
    urls.forEach((u) => this.packSampleCache.delete(u));
  }

  /** Buffers of the active installed pack, in pad order. */
  private packBuffer(urls: string[], idx: number): AudioBuffer | null {
    if (!urls.length) return null;
    return this.packSampleCache.get(urls[idx % urls.length]) ?? null;
  }

  /** Map a drum-pad index to a sample of the active kit (rate/gain shape variants). */
  private sampleFor(idx: number): { buf: AudioBuffer; rate: number; gain: number } | null {
    const s = usePush.getState();
    const kit = KITS[s.sampleKit];
    if (!kit?.base) return null;
    const bufs = this.sampleCache.get(kit.base);
    if (!bufs) {
      this.loadKit(s.sampleKit); // lazy-load, play synth meanwhile
      return null;
    }
    const pick = (f: string, rate = 1, gain = 1) => {
      const buf = bufs.get(f);
      return buf ? { buf, rate, gain } : null;
    };
    switch (idx) {
      case 0: return pick('kick');
      case 1: return pick('kick', 0.78);        // Kick 2 — pitched down
      case 2: return pick('snare');
      case 3: return pick('snare', 1.3, 0.9);   // Clap — tightened snare
      case 4: return pick('hihat');
      case 5: return pick('hihat', 0.62);       // Open hat — slowed
      case 6: return pick('hihat', 0.45, 0.8);  // Ride-ish
      case 8: return pick('tom1');
      case 9: return pick('tom2');
      case 10: return pick('tom3');
      case 14: return pick('tom3', 1.5, 0.9);   // Conga-ish
      default: return null;                     // crash/rim/shaker/cowbell/perc stay synthesized
    }
  }

  /** §6.4.1 — last gain node per (track, choke group), so a new hit chokes the old one. */
  private chokeGains = new Map<string, GainNode>();

  /** The decoded sample buffer a drum pad would play, or null (synth fallback) — for waveform views. */
  bufferForPad(trackIdx: number, padIdx: number): AudioBuffer | null {
    const s = usePush.getState();
    const cfg: PadCfg = s.tracks[trackIdx]?.pads?.[padIdx] ?? {};
    const idx = cfg.source ?? padIdx;
    if (s.activePack) {
      const urls = packUrls(s.activePack);
      if (urls.length) return this.packSampleCache.get(urls[idx % urls.length]) ?? null;
    }
    const kit = KITS[s.sampleKit];
    if (!kit?.base) return null;
    const bufs = this.sampleCache.get(kit.base);
    if (!bufs) return null;
    const files = ['kick', 'kick', 'snare', 'snare', 'hihat', 'hihat', 'hihat', null, 'tom1', 'tom2', 'tom3', null, null, null, 'tom3', null];
    const f = files[idx % 16];
    return f ? bufs.get(f) ?? null : null;
  }

  /** Drum hits — sampled (active kit) or synthesized fallback. note: GM-ish mapping 36.. */
  drum(note: number, vel: number, when: number, out: GainNode, trackIdx?: number) {
    const ctx = this.ctx!;
    const g = ctx.createGain();
    g.connect(out);
    const st = usePush.getState();
    const padIdx = (note - 36 + 64) % 64;
    const t = trackIdx != null ? st.tracks[trackIdx] : undefined;
    const cfg: PadCfg = t?.pads?.[padIdx] ?? {};
    /* §6.1 — per-pad mute / solo */
    if (t) {
      if (cfg.mute) return;
      const anySolo = Object.values(t.pads ?? {}).some((p) => p.solo);
      if (anySolo && !cfg.solo) return;
    }
    /* §6.4/6.4.1 — pad sound redirection (Duplicate copy, per-pad Hot-Swap) + transpose */
    const idx = (cfg.source ?? padIdx) % 16;
    const rate = Math.pow(2, (cfg.transpose ?? 0) / 12);
    /* §6.4.1 — choke group: a new hit silences anything playing in the same group */
    if (t && cfg.choke) {
      const key = `${trackIdx}:${cfg.choke}`;
      const prev = this.chokeGains.get(key);
      if (prev) prev.gain.setTargetAtTime(0, Math.max(when, ctx.currentTime), 0.012);
      this.chokeGains.set(key, g);
    }
    // §5.4 — an installed Pack takes over the drum pads when active
    const ap = st.activePack;
    if (ap) {
      const buf = this.packBuffer(packUrls(ap), cfg.source ?? padIdx);
      if (buf) {
        const src = ctx.createBufferSource();
        src.buffer = buf;
        src.playbackRate.value = rate;
        g.gain.setValueAtTime(vel, when);
        src.connect(g);
        src.start(when);
        return;
      }
    }
    const smp = this.sampleFor(idx);
    if (smp) {
      const src = ctx.createBufferSource();
      src.buffer = smp.buf;
      src.playbackRate.value = smp.rate * rate;
      g.gain.setValueAtTime(vel * smp.gain, when);
      src.connect(g);
      src.start(when);
      return;
    }
    const noise = () => {
      const src = ctx.createBufferSource();
      src.buffer = this.noiseBuf;
      return src;
    };
    switch (idx) {
      case 0: case 1: { // kicks
        const o = ctx.createOscillator();
        o.type = 'sine';
        o.frequency.setValueAtTime((idx === 0 ? 120 : 90) * rate, when);
        o.frequency.exponentialRampToValueAtTime(35 * rate, when + 0.12);
        g.gain.setValueAtTime(vel, when);
        g.gain.exponentialRampToValueAtTime(0.001, when + (idx === 0 ? 0.45 : 0.7));
        o.connect(g); o.start(when); o.stop(when + 0.8);
        break;
      }
      case 2: { // snare
        const o = ctx.createOscillator();
        o.type = 'triangle'; o.frequency.value = 190 * rate;
        const og = ctx.createGain(); og.gain.setValueAtTime(vel * 0.5, when);
        og.gain.exponentialRampToValueAtTime(0.001, when + 0.12);
        o.connect(og).connect(out); o.start(when); o.stop(when + 0.2);
        const n = noise();
        const f = ctx.createBiquadFilter(); f.type = 'highpass'; f.frequency.value = 1500;
        g.gain.setValueAtTime(vel * 0.7, when);
        g.gain.exponentialRampToValueAtTime(0.001, when + 0.18);
        n.connect(f).connect(g); n.start(when); n.stop(when + 0.25);
        break;
      }
      case 3: { // clap
        const n = noise();
        const f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = 1200; f.Q.value = 1.5;
        g.gain.setValueAtTime(0, when);
        [0, 0.02, 0.04].forEach((t) => {
          g.gain.setValueAtTime(vel * 0.8, when + t);
          g.gain.exponentialRampToValueAtTime(0.05, when + t + 0.018);
        });
        g.gain.exponentialRampToValueAtTime(0.001, when + 0.25);
        n.connect(f).connect(g); n.start(when); n.stop(when + 0.3);
        break;
      }
      case 4: case 5: { // hats
        const n = noise();
        const f = ctx.createBiquadFilter(); f.type = 'highpass'; f.frequency.value = 7000;
        const dur = idx === 4 ? 0.05 : 0.35;
        g.gain.setValueAtTime(vel * 0.45, when);
        g.gain.exponentialRampToValueAtTime(0.001, when + dur);
        n.connect(f).connect(g); n.start(when); n.stop(when + dur + 0.05);
        break;
      }
      case 6: case 7: { // ride / crash
        const n = noise();
        const f = ctx.createBiquadFilter(); f.type = 'highpass'; f.frequency.value = idx === 6 ? 5000 : 3500;
        const dur = idx === 6 ? 0.6 : 1.4;
        g.gain.setValueAtTime(vel * 0.4, when);
        g.gain.exponentialRampToValueAtTime(0.001, when + dur);
        n.connect(f).connect(g); n.start(when); n.stop(when + dur + 0.1);
        break;
      }
      case 8: case 9: case 10: { // toms
        const o = ctx.createOscillator();
        o.type = 'sine';
        const base = (idx === 8 ? 90 : idx === 9 ? 130 : 180) * rate;
        o.frequency.setValueAtTime(base * 1.6, when);
        o.frequency.exponentialRampToValueAtTime(base, when + 0.1);
        g.gain.setValueAtTime(vel * 0.8, when);
        g.gain.exponentialRampToValueAtTime(0.001, when + 0.35);
        o.connect(g); o.start(when); o.stop(when + 0.4);
        break;
      }
      case 11: { // rim
        const o = ctx.createOscillator(); o.type = 'square'; o.frequency.value = 800 * rate;
        g.gain.setValueAtTime(vel * 0.4, when);
        g.gain.exponentialRampToValueAtTime(0.001, when + 0.04);
        o.connect(g); o.start(when); o.stop(when + 0.06);
        break;
      }
      case 12: { // shaker
        const n = noise();
        const f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = 9000; f.Q.value = 2;
        g.gain.setValueAtTime(0.001, when);
        g.gain.linearRampToValueAtTime(vel * 0.35, when + 0.02);
        g.gain.exponentialRampToValueAtTime(0.001, when + 0.12);
        n.connect(f).connect(g); n.start(when); n.stop(when + 0.15);
        break;
      }
      case 13: { // cowbell
        [560, 845].forEach((fr) => {
          const o = ctx.createOscillator(); o.type = 'square'; o.frequency.value = fr;
          const og = ctx.createGain();
          og.gain.setValueAtTime(vel * 0.25, when);
          og.gain.exponentialRampToValueAtTime(0.001, when + 0.3);
          o.connect(og).connect(out); o.start(when); o.stop(when + 0.35);
        });
        break;
      }
      default: { // conga / perc
        const o = ctx.createOscillator(); o.type = 'sine';
        const base = (idx === 14 ? 230 : 330) * rate;
        o.frequency.setValueAtTime(base * 1.3, when);
        o.frequency.exponentialRampToValueAtTime(base, when + 0.05);
        g.gain.setValueAtTime(vel * 0.7, when);
        g.gain.exponentialRampToValueAtTime(0.001, when + 0.2);
        o.connect(g); o.start(when); o.stop(when + 0.25);
      }
    }
  }

  click(when: number, downbeat: boolean) {
    const ctx = this.ctx!;
    const o = ctx.createOscillator();
    o.frequency.value = downbeat ? 1600 : 1100;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.25, when);
    g.gain.exponentialRampToValueAtTime(0.001, when + 0.05);
    o.connect(g).connect(this.master);
    o.start(when); o.stop(when + 0.07);
  }

  play() {
    const ctx = this.ensure();
    if (this.timer) return;
    this.step = 0;
    this.nextStepTime = ctx.currentTime + 0.06;
    usePush.setState({ playing: true, currentStep: 0 });
    this.timer = setInterval(() => this.schedule(), 25);
  }

  stop() {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
    usePush.setState({ playing: false, currentStep: -1, recording: false });
    this.voices.forEach((v) => v.release(this.ctx!.currentTime));
    this.voices.clear();
  }

  /** §6.5 — scheduler runs per tick (1/96 note = 1/6 of a 16th) so 1/32 and
   *  triplet step sizes land between 16th positions. `this.step` counts ticks. */
  schedule() {
    const ctx = this.ctx!;
    const s = usePush.getState();
    const spb = 60 / s.bpm; // sec per beat
    const stepDur = spb / 4; // 16th
    const tickDur = stepDur * TICK;
    while (this.nextStepTime < ctx.currentTime + 0.12) {
      const tick = this.step;
      const step16 = Math.floor(tick / 6); // whole-16th index for swing/metronome/UI
      let when = this.nextStepTime;
      if (s.swing > 0 && step16 % 2 === 1) when += stepDur * s.swing * 0.6;
      // metronome
      if (tick % 6 === 0 && s.metronome && step16 % 4 === 0) this.click(when, step16 % 16 === 0);
      // sequence tracks
      s.tracks.forEach((t, ti) => {
        if (t.playingClip < 0) return;
        const clip = t.clips[t.playingClip];
        if (!clip.exists || !this.audible(t, s.tracks)) return;
        const ct = tick % Math.round(clip.length * 6); // clip position in ticks
        const out = this.trackGains[ti];
        out.gain.value = t.volume;
        clip.notes.filter((n) => !n.muted && Math.round(n.step * 6) === ct).forEach((n) => {
          if (t.kind === 'drum') this.drum(n.note, n.vel, when, out, ti);
          else {
            const v = new Voice(ctx, out, n.note, n.vel, t.params, when);
            v.release(when + stepDur * 3.5);
          }
        });
      });
      if (tick % 6 === 0) {
        const delay = Math.max(0, (when - ctx.currentTime) * 1000);
        setTimeout(() => {
          if (usePush.getState().playing) usePush.setState({ currentStep: step16 });
        }, delay);
      }
      this.nextStepTime += tickDur;
      this.step++;
    }
  }
}

export const engine = new Engine();
