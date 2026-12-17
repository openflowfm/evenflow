/* Evenflow — audio: procedural previews for demo samples, real playback for uploads, waveform peaks, WAV export */
window.EF = window.EF || {};
(function (EF) {
  const SR = 22050;
  const TAU = Math.PI * 2;
  const cache = new Map(); // id -> Float32Array
  const NOTES = { C: 0, 'C#': 1, Db: 1, D: 2, 'D#': 3, Eb: 3, E: 4, F: 5, 'F#': 6, Gb: 6, G: 7, 'G#': 8, Ab: 8, A: 9, 'A#': 10, Bb: 10, B: 11 };
  const hz = (midi) => 440 * Math.pow(2, (midi - 69) / 12);

  /* ---------- tiny synth voices ---------- */
  function kick(r, len = 0.55) {
    const n = Math.floor(SR * len), a = new Float32Array(n); let ph = 0;
    const drop = 22 + r() * 14, base = 42 + r() * 12;
    for (let i = 0; i < n; i++) {
      const t = i / SR;
      ph += TAU * (base + 120 * Math.exp(-t * drop)) / SR;
      a[i] = Math.tanh(1.6 * Math.sin(ph) * Math.exp(-t * (5 + r() * 0.01))) + (i < 180 ? (r() * 2 - 1) * 0.35 * (1 - i / 180) : 0);
    }
    return a;
  }
  function snare(r, len = 0.32) {
    const n = Math.floor(SR * len), a = new Float32Array(n); let lp = 0;
    const tone = 170 + r() * 60;
    for (let i = 0; i < n; i++) {
      const t = i / SR, w = r() * 2 - 1;
      lp += 0.55 * (w - lp);
      a[i] = (w - lp * 0.4) * Math.exp(-t * 14) * 0.8 + Math.sin(TAU * tone * t) * Math.exp(-t * 28) * 0.6;
    }
    return a;
  }
  function clap(r) {
    const n = Math.floor(SR * 0.35), a = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const t = i / SR; let env = Math.exp(-t * 16);
      for (const o of [0, 0.011, 0.022]) if (t >= o && t < o + 0.01) env = Math.max(env, Math.exp(-(t - o) * 120));
      a[i] = (r() * 2 - 1) * env * 0.8;
    }
    return a;
  }
  function hat(r, open) {
    const n = Math.floor(SR * (open ? 0.45 : 0.09)), a = new Float32Array(n); let prev = 0;
    for (let i = 0; i < n; i++) { const w = r() * 2 - 1; a[i] = (w - prev) * 0.5 * Math.exp(-(i / SR) * (open ? 7 : 45)); prev = w; }
    return a;
  }
  function shaker(r) {
    const n = Math.floor(SR * 0.16), a = new Float32Array(n); let prev = 0;
    for (let i = 0; i < n; i++) { const t = i / SR, w = r() * 2 - 1; a[i] = (w - prev) * 0.4 * Math.sin(Math.PI * Math.min(1, t / 0.16)); prev = w; }
    return a;
  }
  function pluck(f, len, r, bright = 0.5) { // Karplus–Strong
    const n = Math.floor(SR * len), a = new Float32Array(n);
    const p = Math.max(2, Math.round(SR / f)), buf = new Float32Array(p);
    for (let i = 0; i < p; i++) buf[i] = r() * 2 - 1;
    let idx = 0;
    for (let i = 0; i < n; i++) {
      const nx = (idx + 1) % p, v = buf[idx];
      buf[idx] = (v * (0.5 + bright * 0.003) + buf[nx] * (0.5 - bright * 0.003)) * 0.996;
      a[i] = v; idx = nx;
    }
    return a;
  }
  function pad(freqs, len, r) {
    const n = Math.floor(SR * len), a = new Float32Array(n);
    const voices = freqs.flatMap((f) => [f * 0.997, f, f * 1.004].map((x) => ({ f: x, ph: r() })));
    let lp = 0;
    for (let i = 0; i < n; i++) {
      const t = i / SR; let s = 0;
      for (const v of voices) { v.ph = (v.ph + v.f / SR) % 1; s += v.ph * 2 - 1; }
      const cut = 0.04 + 0.03 * Math.sin(TAU * 0.25 * t);
      lp += cut * (s - lp);
      a[i] = lp * Math.min(1, t / 0.9) * Math.min(1, (len - t) / 1.2) * 0.25;
    }
    return a;
  }
  function bassNote(f, len, r, reese) {
    const n = Math.floor(SR * len), a = new Float32Array(n); let p1 = 0, p2 = r(), lp = 0;
    for (let i = 0; i < n; i++) {
      const t = i / SR;
      p1 = (p1 + f / SR) % 1; p2 = (p2 + (f * 1.008) / SR) % 1;
      const raw = reese ? (p1 * 2 - 1) + (p2 * 2 - 1) : Math.sin(TAU * p1) + 0.3 * Math.sin(TAU * 2 * p1);
      lp += (reese ? 0.08 : 0.3) * (raw - lp);
      a[i] = Math.tanh(lp * 1.4) * Math.min(1, t / 0.01) * Math.min(1, (len - t) / 0.03) * 0.7;
    }
    return a;
  }
  function vox(f0, len, r, vowel) {
    const F = { a: [800, 1150], o: [450, 800], e: [400, 2000], h: [700, 1700] }[vowel] || [700, 1200];
    const n = Math.floor(SR * len), a = new Float32Array(n); let ph = 0;
    for (let i = 0; i < n; i++) {
      const t = i / SR, f = f0 * (1 + 0.012 * Math.sin(TAU * 5.5 * t));
      ph += f / SR; let s = 0;
      for (let k = 1; k < 24; k++) {
        const fk = k * f; if (fk > SR / 2) break;
        const amp = Math.exp(-(((fk - F[0]) / 130) ** 2)) + 0.6 * Math.exp(-(((fk - F[1]) / 190) ** 2)) + 0.05 / k;
        s += amp * Math.sin(TAU * k * ph);
      }
      a[i] = s * Math.min(1, t / 0.04) * Math.min(1, (len - t) / 0.12) * 0.3;
    }
    return a;
  }
  function noiseTexture(r, len) {
    const n = Math.floor(SR * len), a = new Float32Array(n); let lp = 0;
    for (let i = 0; i < n; i++) {
      const t = i / SR; lp += 0.08 * ((r() * 2 - 1) - lp);
      const grain = r() < 0.0016 ? 1 : 0;
      a[i] = lp * 0.5 * (0.6 + 0.4 * Math.sin(TAU * 0.3 * t)) + (grain ? (r() * 2 - 1) : 0) + a[Math.max(0, i - 1)] * 0.92 * (grain ? 0 : 0.5);
      a[i] *= Math.min(1, t / 0.5) * Math.min(1, (len - t) / 0.8);
    }
    return a;
  }

  function mix(dst, src, at, gain = 1) {
    const o = Math.floor(at * SR);
    for (let i = 0; i < src.length && o + i < dst.length; i++) if (o + i >= 0) dst[o + i] += src[i] * gain;
  }
  function drumLoop(r, bpm, bars, style) {
    const step = 60 / bpm / 4, len = bars * 16 * step + 0.4;
    const out = new Float32Array(Math.floor(SR * len));
    const k = kick(r), s = snare(r), hc = hat(r, false), ho = hat(r, true);
    const swing = style === 'swing' ? 0.33 : style === 'boombap' ? 0.18 : 0;
    const K = style === 'break' ? [0, 10] : [0, 7, 10], S = style === 'break' ? [4, 12, 15] : [4, 12];
    for (let b = 0; b < bars; b++) for (let i = 0; i < 16; i++) {
      const t = (b * 16 + i) * step + (i % 2 ? swing * step : 0);
      if (K.includes(i) || (b % 2 && i === 13 && style !== 'break')) mix(out, k, t, 0.9);
      if (S.includes(i)) mix(out, s, t, 0.7);
      if (i % 2 === 0 || style === 'swing' || style === 'break') mix(out, i === 14 && style !== 'break' ? ho : hc, t, 0.35 + (i % 4 === 2 ? 0.1 : 0));
    }
    return out;
  }
  function chordFreqs(root, major, oct = 4) {
    const base = 12 * (oct + 1) + root;
    return [base, base + (major ? 4 : 3), base + 7, base + (major ? 11 : 10)].map(hz);
  }

  function render(item) {
    const name = item.name.toLowerCase();
    const r = EF.rnd(item.name);
    const tags = EF.musicTags(item.name);
    const km = /[_\s-]([A-G](?:#|b)?)(min|maj|m)?(?=$|[_\s.-])/.exec(item.name.replace(/\.[^.]+$/, ''));
    const root = km ? NOTES[km[1]] ?? 9 : Math.floor(r() * 12);
    const major = km ? km[2] === 'maj' : r() > 0.6;
    const bpm = tags.bpm || Math.round(84 + r() * 16);
    const step = 60 / bpm / 4;

    if (/kick|808/.test(name)) return kick(r, /808/.test(name) ? 1.2 : 0.55);
    if (/snare|rim/.test(name)) return snare(r);
    if (/clap/.test(name)) return clap(r);
    if (/hat|cymbal|ride/.test(name)) return hat(r, /open/.test(name));
    if (/shaker|perc/.test(name)) return shaker(r);
    if (/loop|break|groove|drums stem/.test(name)) return drumLoop(r, bpm, 2, /swing/.test(name) ? 'swing' : /break/.test(name) ? 'break' : 'boombap');
    if (/pad|drone|keys stem|chord|rhodes|string|brass|swell/.test(name)) return pad(chordFreqs(root, major, /drone|low/.test(name) ? 2 : 3), /drone/.test(name) ? 5 : /stab/.test(name) ? 1.4 : 4, r);
    if (/texture|rain|ambient|riser|impact/.test(name)) return noiseTexture(r, 4);
    if (/pluck|arp|bell|glass|guitar/.test(name)) {
      const len = 8 * 2 * step * 2 + 1, out = new Float32Array(Math.floor(SR * len));
      const scale = major ? [0, 4, 7, 11, 12, 7, 4, 2] : [0, 3, 7, 10, 12, 10, 7, 3];
      for (let i = 0; i < 16; i++) mix(out, pluck(hz(60 + root + scale[i % 8] + (i >= 8 ? 12 : 0)), 0.9, r, /bell|glass/.test(name) ? 1 : 0.2), i * step * 2, 0.5);
      return out;
    }
    if (/bass/.test(name)) {
      const len = 16 * step * 4, out = new Float32Array(Math.floor(SR * len));
      const pat = [0, 0, 3, -2, 0, 7, 5, 3];
      for (let i = 0; i < 8; i++) mix(out, bassNote(hz(36 + root + pat[i]), step * 7.5, r, /reese/.test(name)), i * step * 8, 0.8);
      return out;
    }
    if (/vox|vocal/.test(name)) {
      const vowel = /_ah/.test(name) ? 'a' : /_oh/.test(name) ? 'o' : /hey/.test(name) ? 'e' : 'h';
      if (/phrase/.test(name)) {
        const out = new Float32Array(Math.floor(SR * 3.2));
        [0, 2, 3, 2, 0].forEach((d, i) => mix(out, vox(hz(57 + root % 12 + d), 0.5, r, 'aeohe'[i]), i * 0.6));
        return out;
      }
      return vox(hz(57 + (root % 12)), 0.9, r, vowel);
    }
    // anything else: a little "song" — drums + bass + pad + plucks
    const bars = 4, len = bars * 16 * step + 1.5, out = new Float32Array(Math.floor(SR * len));
    const prog = major ? [0, 7, 9, 5] : [0, 8, 3, 10];
    mix(out, drumLoop(r, bpm, bars, 'boombap'), 0, 0.8);
    prog.forEach((p, b) => {
      mix(out, pad(chordFreqs((root + p) % 12, major, 3), 16 * step + 0.6, r), b * 16 * step, 0.7);
      for (let i = 0; i < 4; i++) mix(out, bassNote(hz(36 + ((root + p) % 12)), step * 3.6, r, false), (b * 16 + i * 4) * step, 0.55);
      if (/master|mixdown|beat|bounce/.test(name)) for (let i = 0; i < 4; i++) mix(out, pluck(hz(72 + ((root + p) % 12) + [0, 7, 3, 10][i]), 0.6, r, 0.6), (b * 16 + i * 4 + 2) * step, 0.25);
    });
    return out;
  }
  function normalize(a) {
    let peak = 0; for (let i = 0; i < a.length; i++) peak = Math.max(peak, Math.abs(a[i]));
    if (peak > 0) { const g = 0.9 / peak; for (let i = 0; i < a.length; i++) a[i] *= g; }
    return a;
  }
  function samples(item) {
    if (!cache.has(item.id)) cache.set(item.id, normalize(render(item)));
    return cache.get(item.id);
  }
  function peaksOf(data, n = 64) {
    const out = new Array(n).fill(0), size = Math.max(1, Math.floor(data.length / n));
    for (let b = 0; b < n; b++) {
      let m = 0; for (let i = b * size; i < (b + 1) * size && i < data.length; i += 4) m = Math.max(m, Math.abs(data[i]));
      out[b] = +m.toFixed(3);
    }
    const max = Math.max(...out) || 1;
    return out.map((v) => +(v / max).toFixed(3));
  }
  const peakCache = new Map();
  function peaks(item) {
    if (item.peaks) return item.peaks;
    if (EF.store.blobs.has(item.id) || item.uploaded) return null; // real upload still decoding / bytes gone
    if (!peakCache.has(item.id)) peakCache.set(item.id, peaksOf(samples(item)));
    return peakCache.get(item.id);
  }
  function duration(item) {
    if (item.duration) return item.duration;
    if (item.uploaded) return null;
    return samples(item).length / SR;
  }

  /* decode a real uploaded file to get waveform + duration */
  let ctx;
  const ac = () => { ctx = ctx || new (window.AudioContext || window.webkitAudioContext)(); if (ctx.state === 'suspended') ctx.resume(); return ctx; };
  async function analyze(file) {
    const buf = await file.arrayBuffer();
    const decoded = await new (window.OfflineAudioContext || window.webkitOfflineAudioContext)(1, 2, 44100).decodeAudioData(buf);
    return { peaks: peaksOf(decoded.getChannelData(0), 64), duration: decoded.duration };
  }

  /* WAV export of procedural samples */
  function wav(item) {
    const d = samples(item), n = d.length, b = new ArrayBuffer(44 + n * 2), v = new DataView(b);
    const s = (o, t) => [...t].forEach((c, i) => v.setUint8(o + i, c.charCodeAt(0)));
    s(0, 'RIFF'); v.setUint32(4, 36 + n * 2, true); s(8, 'WAVE'); s(12, 'fmt ');
    v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true); v.setUint32(24, SR, true);
    v.setUint32(28, SR * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true); s(36, 'data'); v.setUint32(40, n * 2, true);
    for (let i = 0; i < n; i++) v.setInt16(44 + i * 2, Math.max(-1, Math.min(1, d[i])) * 0x7fff, true);
    return new Blob([b], { type: 'audio/wav' });
  }

  /* ---------- player ---------- */
  const player = {
    id: null, playing: false, loop: false, listeners: new Set(),
    _src: null, _el: null, _start: 0, _pos: 0, _dur: 0, _gain: null, volume: 0.85,
    on(fn) { this.listeners.add(fn); },
    emit() { for (const fn of this.listeners) fn(this); },
    canPlay(item) { return item && item.kind === 'audio' && (EF.store.blobs.has(item.id) || !item.uploaded); },
    duration() { return this._dur; },
    position() {
      if (!this.playing) return this._pos;
      if (this._el) return this._el.currentTime;
      const t = ac().currentTime - this._start;
      return this.loop && this._dur ? t % this._dur : Math.min(this._dur, t);
    },
    _stopNodes() {
      if (this._src) { this._src.onended = null; try { this._src.stop(); } catch {} this._src = null; }
      if (this._el) { this._el.onended = null; this._el.pause(); this._el = null; }
    },
    play(item, at = 0) {
      if (!this.canPlay(item)) return false;
      this._stopNodes();
      this.id = item.id;
      const blob = EF.store.blobs.get(item.id);
      if (blob) {
        const el = new Audio(blob.url); el.volume = this.volume; el.loop = this.loop;
        el.onloadedmetadata = () => { this._dur = el.duration; el.currentTime = Math.min(at, el.duration || at); this.emit(); };
        el.onended = () => this._ended();
        el.play().catch(() => {});
        this._el = el; this._dur = item.duration || 0;
      } else {
        const c = ac(), data = samples(item), buf = c.createBuffer(1, data.length, SR);
        buf.copyToChannel(data, 0);
        const src = c.createBufferSource(); src.buffer = buf; src.loop = this.loop;
        if (!this._gain) { this._gain = c.createGain(); this._gain.connect(c.destination); }
        this._gain.gain.value = this.volume;
        src.connect(this._gain); src.start(0, at);
        src.onended = () => this._ended();
        this._src = src; this._start = c.currentTime - at; this._dur = buf.duration;
      }
      this.playing = true; this._pos = at;
      if (!item.catalog) { item.opened = Date.now(); EF.store.save(); }
      this.emit();
      return true;
    },
    _ended() { this.playing = false; this._pos = 0; this._src = null; this._el = null; this.emit(); },
    pause() { if (!this.playing) return; this._pos = this.position(); this._stopNodes(); this.playing = false; this.emit(); },
    toggle(item) {
      if (item && item.id !== this.id) return this.play(item);
      if (this.playing) return this.pause();
      const it = EF.lookup(this.id); if (it) this.play(it, this._pos >= this._dur - 0.05 ? 0 : this._pos);
    },
    seek(frac) {
      const it = EF.lookup(this.id); if (!it) return;
      const at = Math.max(0, Math.min(0.999, frac)) * (this._dur || duration(it) || 0);
      if (this.playing) this.play(it, at); else { this._pos = at; this.emit(); }
    },
    setLoop(on) { this.loop = on; if (this._src) this._src.loop = on; if (this._el) this._el.loop = on; this.emit(); },
    stop() { this._stopNodes(); this.playing = false; this.id = null; this._pos = 0; this.emit(); },
  };

  EF.audio = { samples, peaks, duration, analyze, wav, player };
})(window.EF);
