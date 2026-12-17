/* Evenflow — community sample catalog for the Browse tab (generated demo data, no server yet) */
window.EF = window.EF || {};
(function (EF) {
  const LIKES = 'evenflow.likes.v1';

  const INSTRUMENTS = [
    { id: 'drums', label: 'Drums', parts: [['Kick', 'one'], ['Snare', 'one'], ['Clap', 'one'], ['Hat_Closed', 'one'], ['Hat_Open', 'one'], ['Drum_Loop', 'loop'], ['Break_Loop', 'loop']] },
    { id: 'percussion', label: 'Percussion', parts: [['Perc_Shaker', 'one'], ['Perc_Conga', 'one'], ['Perc_Rim', 'one']] },
    { id: 'bass', label: 'Bass', parts: [['Bass_Sub', 'loop'], ['Bass_Reese', 'loop'], ['808_Bass', 'one']] },
    { id: 'synth', label: 'Synth', parts: [['Synth_Arp', 'loop'], ['Synth_Pluck', 'loop'], ['Synth_Pad', 'loop']] },
    { id: 'keys', label: 'Keys', parts: [['Keys_Rhodes_Chords', 'loop'], ['Keys_Bell', 'loop']] },
    { id: 'guitar', label: 'Guitar', parts: [['Guitar_Pluck', 'loop'], ['Guitar_Riff', 'loop']] },
    { id: 'vocals', label: 'Vocals', parts: [['Vox_Chop_Ah', 'one'], ['Vox_Chop_Oh', 'one'], ['Vocal_Phrase', 'loop']] },
    { id: 'strings', label: 'Strings', parts: [['Strings_Swell', 'loop'], ['Strings_Pad', 'loop']] },
    { id: 'brass', label: 'Brass', parts: [['Brass_Stab', 'one'], ['Brass_Swell', 'loop']] },
    { id: 'fx', label: 'FX', parts: [['FX_Riser', 'one'], ['FX_Texture', 'one'], ['FX_Impact', 'one']] },
  ];
  const GENRES = [
    { id: 'hiphop', label: 'Hip Hop', bpm: [84, 96], mix: ['drums', 'drums', 'bass', 'keys', 'vocals', 'percussion', 'brass'] },
    { id: 'house', label: 'House', bpm: [120, 126], mix: ['drums', 'drums', 'bass', 'synth', 'keys', 'vocals', 'percussion'] },
    { id: 'techno', label: 'Techno', bpm: [126, 134], mix: ['drums', 'drums', 'synth', 'synth', 'bass', 'fx', 'percussion'] },
    { id: 'lofi', label: 'Lo-fi', bpm: [70, 88], mix: ['drums', 'keys', 'keys', 'guitar', 'bass', 'fx'] },
    { id: 'trap', label: 'Trap', bpm: [130, 150], mix: ['drums', 'drums', 'bass', 'bass', 'synth', 'vocals', 'brass'] },
    { id: 'rnb', label: 'R&B', bpm: [64, 90], mix: ['drums', 'keys', 'vocals', 'vocals', 'bass', 'guitar', 'strings'] },
    { id: 'ambient', label: 'Ambient', bpm: [60, 90], mix: ['synth', 'synth', 'strings', 'fx', 'fx', 'keys'] },
    { id: 'dnb', label: 'Drum & Bass', bpm: [170, 176], mix: ['drums', 'drums', 'bass', 'bass', 'synth', 'fx'] },
    { id: 'pop', label: 'Pop', bpm: [96, 124], mix: ['drums', 'synth', 'keys', 'vocals', 'guitar', 'bass', 'strings'] },
    { id: 'afrobeats', label: 'Afrobeats', bpm: [98, 112], mix: ['drums', 'percussion', 'percussion', 'guitar', 'bass', 'vocals', 'brass'] },
  ];
  const PACKS = [
    ['Midnight Cassette', 'MCX', 'lofi', 'nightjar', 'Warm tape-saturated keys, dusty drums and late-night guitar.'],
    ['Concrete Bloom', 'CBL', 'hiphop', 'kilo.wav', 'Boom-bap drums and soul-chopped brass, built for head-nod tempos.'],
    ['Sodium Haze', 'SDH', 'techno', 'tessera', 'Industrial kicks, acid-tinged synths and warehouse noise.'],
    ['Low Orbit', 'LOB', 'ambient', 'grainfield', 'Slow-moving pads, granular textures and distant strings.'],
    ['Velvet Static', 'VST', 'rnb', 'ofelia beats', 'Silky vocal chops, Rhodes chords and soft-hitting drums.'],
    ['Neon Ritual', 'NRT', 'trap', 'subdivide', 'Booming 808s, rattling hats and dark synth hooks.'],
    ['Tidewater', 'TDW', 'house', 'polyhaus', 'Deep house grooves, chord stabs and shuffling percussion.'],
    ['Glass Garden', 'GGN', 'pop', 'cassia', 'Bright plucks, glassy keys and radio-ready vocal hooks.'],
    ['Basement Tapes 99', 'BTN', 'hiphop', 'mossloop', 'Crunchy breaks and sampled grooves straight off the SP.'],
    ['Sun Drunk', 'SDK', 'afrobeats', 'kilo.wav', 'Log drums, shakers, guitar riffs and call-and-response vocals.'],
    ['Afterglow Kit', 'AGK', 'dnb', 'lumen audio', 'Rolling breaks, Reese bass and euphoric pads.'],
    ['Paper Lanterns', 'PLN', 'lofi', 'cassia', 'Gentle guitar, bells and cozy vinyl crackle.'],
    ['Riverlight', 'RVL', 'ambient', 'nightjar', 'Evolving drones and cinematic swells for scoring.'],
    ['Club Physics', 'CPH', 'techno', 'polyhaus', 'Hypnotic loops, metallic perc and big-room risers.'],
  ];
  const NOTES = ['C', 'C#', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B'];
  const TONAL = new Set(['bass', 'synth', 'keys', 'guitar', 'vocals', 'strings', 'brass']);
  const TAGS = {
    drums: ['punchy', 'dusty', 'crisp', 'swung', 'tight', 'vinyl'], percussion: ['organic', 'shuffled', 'live', 'groovy'],
    bass: ['deep', 'gritty', 'warm', 'sub'], synth: ['analog', 'bright', 'evolving', 'detuned', 'retro'],
    keys: ['warm', 'jazzy', 'mellow', 'chords'], guitar: ['clean', 'plucked', 'electric', 'nylon'],
    vocals: ['airy', 'chopped', 'soulful', 'female', 'male'], strings: ['cinematic', 'lush', 'legato'],
    brass: ['stabs', 'big', 'soulful'], fx: ['riser', 'texture', 'noise', 'cinematic', 'glitch'],
  };

  let samples = null, packs = null;
  const byId = new Map();

  function build() {
    const r = EF.rnd('evenflow-catalog');
    const now = Date.now();
    packs = PACKS.map(([title, code, genre, creator, blurb], i) => ({
      id: 'pk' + i, title, code, genre, creator, blurb,
      added: now - Math.floor(r() * 200) * EF.DAY,
    }));
    samples = [];
    let n = 0;
    for (const pk of packs) {
      const g = GENRES.find((x) => x.id === pk.genre);
      const count = 14 + Math.floor(r() * 8);
      const rootKey = Math.floor(r() * 12), minor = r() > 0.3;
      for (let i = 0; i < count; i++) {
        const instId = g.mix[Math.floor(r() * g.mix.length)];
        const inst = INSTRUMENTS.find((x) => x.id === instId);
        const [part, type] = inst.parts[Math.floor(r() * inst.parts.length)];
        const bpm = type === 'loop' ? g.bpm[0] + Math.round(r() * (g.bpm[1] - g.bpm[0])) : null;
        const keyIdx = (rootKey + [0, 0, 5, 7, 3][Math.floor(r() * 5)]) % 12;
        const key = TONAL.has(instId) ? `${NOTES[keyIdx]}${minor ? 'min' : 'maj'}` : null;
        const num = String(1 + Math.floor(r() * 24)).padStart(2, '0');
        const name = [pk.code, part, bpm ? `${bpm}bpm` : num, key].filter(Boolean).join('_') + '.wav';
        if (samples.some((s) => s.name === name)) continue;
        const pool = TAGS[instId];
        const tags = [pool[Math.floor(r() * pool.length)], pool[Math.floor(r() * pool.length)]].filter((t, j, a) => a.indexOf(t) === j);
        const s = {
          id: 'cs' + n++, name, type: 'file', kind: 'audio', catalog: true,
          instrument: instId, genre: pk.genre, pack: pk.id, packTitle: pk.title, creator: pk.creator,
          loop: type === 'loop', bpm, key: key ? `${NOTES[keyIdx]} ${minor ? 'min' : 'maj'}` : null, tags,
          downloads: Math.floor(Math.pow(r(), 2.2) * 48000) + 40,
          added: pk.added + Math.floor(r() * 20) * EF.DAY,
          size: type === 'loop' ? 900e3 + Math.floor(r() * 4e6) : 60e3 + Math.floor(r() * 500e3),
          modified: pk.added,
        };
        samples.push(s); byId.set(s.id, s);
      }
    }
  }

  let likes;
  try { likes = new Set(JSON.parse(localStorage.getItem(LIKES)) || []); } catch { likes = new Set(); }
  const saveLikes = () => localStorage.setItem(LIKES, JSON.stringify([...likes]));

  EF.catalog = {
    INSTRUMENTS, GENRES, NOTES,
    all() { if (!samples) build(); return samples; },
    packs() { if (!packs) build(); return packs; },
    pack(id) { return this.packs().find((p) => p.id === id); },
    get(id) { if (!samples) build(); return byId.get(id); },
    isLiked: (id) => likes.has(id),
    toggleLike(id) { likes.has(id) ? likes.delete(id) : likes.add(id); saveLikes(); return likes.has(id); },
    likedCount: () => likes.size,
    packCount(id) { return this.all().filter((s) => s.pack === id).length; },
  };
  // one lookup for anything playable: your files or community samples
  EF.lookup = (id) => EF.store.get(id) || EF.catalog.get(id);
})(window.EF);
