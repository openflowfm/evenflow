/* Evenflow — in-memory file store (persisted to localStorage, no real storage yet) */
window.EF = window.EF || {};
(function (EF) {
  const KEY = 'evenflow.items.v1';
  const PKEY = 'evenflow.prefs.v1';
  const DAY = 864e5;
  const QUOTA = 50 * 1024 ** 3; // 50 GB "Studio" plan

  /* ---------- helpers ---------- */
  function rnd(seed) {
    let h = 2166136261 >>> 0;
    for (const c of String(seed)) { h ^= c.charCodeAt(0); h = Math.imul(h, 16777619) >>> 0; }
    return () => {
      h = (h + 0x6d2b79f5) >>> 0;
      let t = h;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  const uid = () => Math.random().toString(36).slice(2, 9) + Date.now().toString(36).slice(-3);

  const EXT = {
    audio: ['wav', 'mp3', 'aif', 'aiff', 'flac', 'ogg', 'm4a', 'opus'],
    image: ['png', 'jpg', 'jpeg', 'gif', 'webp', 'svg', 'heic', 'avif', 'bmp'],
    video: ['mp4', 'mov', 'webm', 'mkv', 'avi', 'm4v'],
    pdf: ['pdf'],
    doc: ['doc', 'docx', 'pages', 'rtf', 'odt'],
    sheet: ['xls', 'xlsx', 'csv', 'numbers', 'ods'],
    text: ['txt', 'md', 'markdown', 'log'],
    code: ['js', 'ts', 'json', 'html', 'css', 'py', 'swift', 'cpp', 'h', 'xml', 'yml', 'yaml'],
    project: ['als', 'flp', 'logicx', 'ptx', 'rpp', 'cpr', 'song', 'bwproject'],
    midi: ['mid', 'midi'],
    archive: ['zip', 'rar', '7z', 'tar', 'gz', 'dmg'],
  };
  const EXT_KIND = {};
  for (const k in EXT) for (const e of EXT[k]) EXT_KIND[e] = k;

  const ext = (name) => { const m = /\.([^.\/]+)$/.exec(name); return m ? m[1].toLowerCase() : ''; };
  const kindOf = (name) => EXT_KIND[ext(name)] || 'other';
  const LABEL = {
    folder: 'Folder', audio: 'Audio', image: 'Image', video: 'Video', pdf: 'PDF', doc: 'Document',
    sheet: 'Spreadsheet', text: 'Text', code: 'Code', project: 'DAW project', midi: 'MIDI', archive: 'Archive', other: 'File',
  };
  // filter groups used by chips
  const GROUP = { audio: 'audio', midi: 'audio', project: 'audio', image: 'image', video: 'video', pdf: 'doc', doc: 'doc', sheet: 'doc', text: 'doc', code: 'doc', archive: 'other', other: 'other' };

  function fmtSize(b) {
    if (b == null) return '—';
    if (b < 1024) return b + ' B';
    const u = ['KB', 'MB', 'GB', 'TB']; let i = -1;
    do { b /= 1024; i++; } while (b >= 1024 && i < u.length - 1);
    return (b >= 100 ? b.toFixed(0) : b >= 10 ? b.toFixed(1) : b.toFixed(2)).replace(/\.0+$/, '') + ' ' + u[i];
  }
  function fmtDate(t, long) {
    const d = new Date(t), now = new Date();
    const diff = now - d;
    if (!long) {
      if (diff < 60e3) return 'Just now';
      if (diff < 3600e3) return Math.floor(diff / 60e3) + ' min ago';
      if (d.toDateString() === now.toDateString()) return 'Today, ' + d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
      const y = new Date(now - DAY);
      if (d.toDateString() === y.toDateString()) return 'Yesterday';
      if (diff < 6 * DAY) return d.toLocaleDateString([], { weekday: 'long' });
    }
    return d.toLocaleDateString([], { month: 'short', day: 'numeric', year: d.getFullYear() === now.getFullYear() && !long ? undefined : 'numeric' }) +
      (long ? ', ' + d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }) : '');
  }
  function fmtTime(s, dur) {
    if (!isFinite(s)) return '0:00';
    if (dur && s > 0 && s < 10) return s.toFixed(s < 1 ? 2 : 1) + 's';
    s = Math.max(0, s);
    return Math.floor(s / 60) + ':' + String(Math.floor(s % 60)).padStart(2, '0');
  }
  // pull BPM / key from sample names, Splice-style
  function musicTags(name) {
    const base = name.replace(/\.[^.]+$/, '');
    const bpm = /(\d{2,3})\s?bpm/i.exec(base);
    const key = /[_\s-]([A-G](?:#|b)?)(min|maj|m)?(?=$|[_\s-])/.exec(base);
    return { bpm: bpm ? +bpm[1] : null, key: key ? key[1] + (key[2] === 'maj' ? ' maj' : ' min') : null };
  }

  /* ---------- seed data ---------- */
  const PEOPLE = [
    { name: 'Mara Lind', email: 'mara@example.com' },
    { name: 'Theo Okafor', email: 'theo@example.com' },
    { name: 'Juno Park', email: 'juno@example.com' },
    { name: 'Sol Ferreira', email: 'sol@example.com' },
  ];
  const TEXT = {
    'Lyrics - Night Drive.txt': `NIGHT DRIVE\n\n[Verse 1]\nSodium lights in a slow parade\nCounting the exits we never made\nRadio hums in a minor key\nYou drive the dark and the dark drives me\n\n[Chorus]\nKeep it even, keep it low\nLet the city overflow\nAll the signals turning green\nWe're the quiet in between\n\n[Verse 2]\n(tbd — Mara has ideas for the bridge)`,
    'Session notes.md': `# Night Drive — session notes\n\n- Kick is fighting the sub around 55 Hz → sidechain or carve\n- Try the shimmer pad from *Modular Textures* in the last chorus\n- Vocal comp: take 3 for verse, take 7 for chorus\n- Master reference: Glasshouse rough mix (-9 LUFS)\n\n## To do\n- [x] Bounce stems\n- [ ] Send split sheet to Theo\n- [ ] Final master by Friday`,
    'Evenflow roadmap.md': `# Evenflow roadmap\n\nEvenflow is the first piece of a better home for producers' sounds.\n\n## Now — prototype\n- File browser: folders, upload, drag & drop, move/copy, rename\n- Sharing dialog, links, starred, recents, deleted files\n- Audio previews with waveforms, BPM/key tags\n\n## Next\n- Real storage + sync\n- Sample library: tags, search by key/BPM, packs\n- Collaboration on projects and stems`,
    'Tracklist.txt': `BEAT TAPE 2026\n\n01  Morning        84 bpm\n02  Static         90 bpm\n03  Low Tide       76 bpm\n04  (untitled)     ?\n05  Flow State     92 bpm`,
  };
  const SPEC = [
    ['Sample Packs', [
      ['Dusty Drums Vol. 1', [
        ['One Shots', ['Kick_Dusty_01.wav', 'Kick_Dusty_02.wav', 'Kick_Round_808.wav', 'Snare_Crack_01.wav', 'Snare_Vinyl_02.wav', 'Clap_Stack_01.wav', 'Hat_Closed_Tight.wav', 'Hat_Open_Wash.wav', 'Perc_Shaker_Loose.wav']],
        ['Loops', ['Loop_Boombap_90bpm.wav', 'Loop_Swing_Hats_96bpm.wav', 'Loop_Breakbeat_172bpm.wav']],
        'Dusty Drums - License.pdf',
      ]],
      ['Modular Textures', ['Pad_Shimmer_Cmin.wav', 'Drone_Low_F.wav', 'Pluck_Glass_Amin_110bpm.wav', 'Arp_Bells_Emin_120bpm.wav', 'Texture_Granular_Rain.wav']],
      ['Vocal Chops', ['Vox_Chop_Ah_Dmin.wav', 'Vox_Chop_Oh_Fmaj.wav', 'Vocal_Phrase_Hey_92bpm.wav']],
      ['Basslines', ['Bass_Sub_Gmin_140bpm.wav', 'Bass_Reese_Fmin_174bpm.wav']],
    ]],
    ['Projects', [
      ['Night Drive', [
        'Night Drive v7.als', 'Night Drive - Mixdown v3.wav', 'Night Drive - Master.wav', 'Night Drive bounce idea.mp3', 'Night Drive chords.mid', 'Session notes.md',
        ['Stems', ['Drums stem.wav', 'Bass stem.wav', 'Keys stem.wav', 'Vocal stem.wav']],
      ]],
      ['Glasshouse EP', ['Glasshouse - Track 1.als', 'Glasshouse - Track 2.flp', 'Glasshouse rough mix.wav', 'Reference - Glasshouse.mp3']],
      ['Beat Tape 2026', ['Beat 01 - Morning.wav', 'Beat 02 - Static.wav', 'Tracklist.txt']],
    ]],
    ['Artwork', ['Night Drive cover.png', 'Night Drive cover (alt).png', 'Glasshouse moodboard.jpg', 'Logo concepts.png', 'Press photo 01.jpg', 'Studio session.mp4']],
    ['Admin', ['Distribution agreement.pdf', 'Split sheet - Night Drive.pdf', 'Invoices 2026.xlsx', 'Release plan.docx']],
    ['Backups', ['Studio backup 2026-11.zip']],
    'Lyrics - Night Drive.txt',
    'Evenflow roadmap.md',
    'Welcome to Evenflow.pdf',
  ];
  function sizeFor(name, kind, r) {
    const n = name.toLowerCase();
    const between = (a, b) => Math.round(a + (b - a) * r());
    const MB = 1024 ** 2;
    switch (kind) {
      case 'audio':
        if (/mixdown|master|mix|stem|beat \d|bounce|reference/.test(n)) return between(28 * MB, 92 * MB);
        if (/loop|phrase|arp|pluck|pad|drone|texture|bass/.test(n)) return between(1.2 * MB, 9 * MB);
        return between(120 * 1024, 1.4 * MB);
      case 'image': return between(1.5 * MB, 14 * MB);
      case 'video': return between(240 * MB, 1.6 * 1024 * MB);
      case 'pdf': return between(90 * 1024, 3 * MB);
      case 'project': return between(600 * 1024, 24 * MB);
      case 'archive': return between(2 * 1024 * MB, 6 * 1024 * MB);
      case 'midi': return between(2 * 1024, 18 * 1024);
      case 'sheet': case 'doc': return between(40 * 1024, 600 * 1024);
      default: return between(800, 30 * 1024);
    }
  }
  function buildSeed() {
    const r = rnd('evenflow-seed');
    const now = Date.now();
    const items = [];
    const root = { id: 'root', name: 'Home', type: 'folder', parent: null, created: now - 400 * DAY, modified: now };
    items.push(root);
    const walk = (spec, parent, depth) => {
      for (const node of spec) {
        const isFolder = Array.isArray(node);
        const name = isFolder ? node[0] : node;
        const age = (depth * 6 + r() * 70) * DAY;
        const it = {
          id: uid(), name, parent, type: isFolder ? 'folder' : 'file',
          created: now - age - 20 * DAY, modified: now - age * (0.2 + r() * 0.8),
          starred: false, shared: [], link: null, activity: [],
        };
        if (!isFolder) {
          it.kind = kindOf(name);
          it.size = TEXT[name] ? new Blob([TEXT[name]]).size : sizeFor(name, it.kind, r);
          if (TEXT[name]) it.content = TEXT[name];
        }
        it.activity.push({ t: it.created, text: isFolder ? 'You created this folder' : 'You uploaded this file' });
        items.push(it);
        if (isFolder) walk(node[1], it.id, depth + 1);
      }
    };
    walk(SPEC, 'root', 0);
    const by = (n) => items.find((i) => i.name === n);
    const bump = (n, hours) => { const it = by(n); it.modified = now - hours * 3600e3; it.opened = it.modified; };
    bump('Night Drive - Mixdown v3.wav', 2); bump('Session notes.md', 5); bump('Night Drive cover.png', 20);
    bump('Loop_Boombap_90bpm.wav', 26); bump('Split sheet - Night Drive.pdf', 50); bump('Pad_Shimmer_Cmin.wav', 70);
    for (const n of ['Night Drive', 'Night Drive - Mixdown v3.wav', 'Loop_Boombap_90bpm.wav', 'Pad_Shimmer_Cmin.wav', 'Evenflow roadmap.md']) by(n).starred = true;
    by('Night Drive').shared = [{ ...PEOPLE[0], role: 'edit' }, { ...PEOPLE[1], role: 'view' }];
    by('Night Drive').activity.push({ t: now - 9 * DAY, text: 'You shared with Mara Lind and Theo Okafor' });
    by('Night Drive - Mixdown v3.wav').link = { id: 'nd7x3k', access: 'view' };
    by('Split sheet - Night Drive.pdf').shared = [{ ...PEOPLE[1], role: 'edit' }, { ...PEOPLE[3], role: 'view' }];
    by('Glasshouse EP').shared = [{ ...PEOPLE[2], role: 'edit' }];
    by('Artwork').link = { id: 'art55q', access: 'view' };
    // a few things already in Deleted files
    for (const [name, parent] of [['Old mix (do not use).wav', by('Night Drive').id], ['Untitled folder', 'root'], ['Kick_Dusty_03.wav', by('One Shots').id]]) {
      const isFolder = !/\.\w+$/.test(name);
      const t = now - (3 + r() * 10) * DAY;
      items.push({
        id: uid(), name, parent, type: isFolder ? 'folder' : 'file', kind: isFolder ? undefined : kindOf(name),
        size: isFolder ? undefined : sizeFor(name, kindOf(name), r), created: t - 30 * DAY, modified: t,
        trashed: true, trashedAt: t, starred: false, shared: [], link: null, activity: [{ t, text: 'You deleted this' }],
      });
    }
    return items;
  }

  /* ---------- store ---------- */
  const items = new Map();
  const blobs = new Map(); // id -> { url, file } — session only, never persisted
  const undoStack = [];
  let saveTimer;

  const store = {
    items, blobs, PEOPLE, QUOTA,
    load() {
      items.clear();
      let list;
      try { list = JSON.parse(localStorage.getItem(KEY)); } catch { list = null; }
      if (!Array.isArray(list) || !list.find((i) => i.id === 'root')) list = buildSeed();
      for (const it of list) { delete it.progress; items.set(it.id, it); }
      this.save(true);
    },
    save(now) {
      clearTimeout(saveTimer);
      const write = () => { try { localStorage.setItem(KEY, JSON.stringify([...items.values()])); } catch (e) { console.warn('save failed', e); } };
      now ? write() : (saveTimer = setTimeout(write, 250));
    },
    reset() { localStorage.removeItem(KEY); undoStack.length = 0; this.load(); },
    loadPrefs() { try { return JSON.parse(localStorage.getItem(PKEY)) || {}; } catch { return {}; } },
    savePrefs(p) { localStorage.setItem(PKEY, JSON.stringify(p)); },

    /* undo */
    checkpoint(label) {
      undoStack.push({ label, data: JSON.stringify([...items.values()]) });
      if (undoStack.length > 40) undoStack.shift();
    },
    canUndo() { return undoStack.length > 0; },
    undo() {
      const s = undoStack.pop(); if (!s) return null;
      items.clear();
      for (const it of JSON.parse(s.data)) items.set(it.id, it);
      this.save();
      return s.label;
    },

    /* queries */
    get: (id) => items.get(id),
    isHidden(id) { // trashed itself or inside a trashed folder
      let it = items.get(id);
      while (it) { if (it.trashed) return true; it = items.get(it.parent); }
      return !items.has(id);
    },
    children(id) { return [...items.values()].filter((i) => i.parent === id && !i.trashed); },
    descendants(id) {
      const out = []; const stack = [id];
      while (stack.length) { const p = stack.pop(); for (const c of items.values()) if (c.parent === p) { out.push(c); stack.push(c.id); } }
      return out;
    },
    isAncestor(a, b) { // is a an ancestor of b (or equal)
      let it = items.get(b);
      while (it) { if (it.id === a) return true; it = items.get(it.parent); }
      return false;
    },
    path(id) { const out = []; let it = items.get(id); while (it) { out.unshift(it); it = items.get(it.parent); } return out; },
    pathText(id) { return this.path(id).slice(0, -1).map((i) => i.name).join(' / ') || 'Home'; },
    live() { return [...items.values()].filter((i) => i.id !== 'root' && !this.isHidden(i.id)); },
    recents() {
      return this.live().filter((i) => i.type === 'file')
        .sort((a, b) => Math.max(b.opened || 0, b.modified) - Math.max(a.opened || 0, a.modified)).slice(0, 40);
    },
    starred() { return this.live().filter((i) => i.starred); },
    shared() { return this.live().filter((i) => (i.shared && i.shared.length) || i.link); },
    trashed() { return [...items.values()].filter((i) => i.trashed); },
    search(q) {
      const terms = q.toLowerCase().split(/\s+/).filter(Boolean);
      if (!terms.length) return [];
      return this.live().filter((i) => { const n = i.name.toLowerCase(); return terms.every((t) => n.includes(t)); });
    },
    folderStats(id) {
      let files = 0, folders = 0, size = 0;
      for (const d of this.descendants(id)) { if (this.isHidden(d.id)) continue; d.type === 'folder' ? folders++ : (files++, (size += d.size || 0)); }
      return { files, folders, size };
    },
    usage() {
      const by = { audio: 0, image: 0, video: 0, doc: 0, other: 0 }; let total = 0;
      for (const i of items.values()) if (i.type === 'file') { total += i.size || 0; by[GROUP[i.kind] || 'other'] += i.size || 0; }
      return { total, by, quota: QUOTA };
    },
    uniqueName(parent, name, exceptId) {
      const taken = new Set(this.children(parent).filter((c) => c.id !== exceptId).map((c) => c.name.toLowerCase()));
      if (!taken.has(name.toLowerCase())) return name;
      const m = /^(.*?)(\.[^.]+)?$/.exec(name);
      const base = m[1], e = m[2] || '';
      for (let n = 2; ; n++) { const cand = `${base} (${n})${e}`; if (!taken.has(cand.toLowerCase())) return cand; }
    },
    nameTaken(parent, name, exceptId) {
      return this.children(parent).some((c) => c.id !== exceptId && c.name.toLowerCase() === name.toLowerCase());
    },

    /* mutations */
    log(it, text) { it.activity = it.activity || []; it.activity.push({ t: Date.now(), text }); if (it.activity.length > 12) it.activity.shift(); },
    touch(id) { const now = Date.now(); for (const p of this.path(id)) p.modified = Math.max(p.modified, now); },
    create(props) {
      const now = Date.now();
      const it = { id: uid(), created: now, modified: now, starred: false, shared: [], link: null, activity: [], ...props };
      if (it.type === 'file' && !it.kind) it.kind = kindOf(it.name);
      it.name = this.uniqueName(it.parent, it.name);
      items.set(it.id, it);
      this.touch(it.parent);
      this.save();
      return it;
    },
    rename(id, name) { const it = items.get(id); this.log(it, `You renamed this from “${it.name}”`); it.name = name; if (it.type === 'file') it.kind = kindOf(name); it.modified = Date.now(); this.save(); },
    canMove(id, target) { const it = items.get(id); return it && target !== id && !this.isAncestor(id, target); },
    move(ids, target) {
      const moved = [];
      for (const id of ids) {
        const it = items.get(id);
        if (!this.canMove(id, target) || it.parent === target) continue;
        it.parent = target; it.name = this.uniqueName(target, it.name, id);
        this.log(it, `You moved this to ${items.get(target).name}`); moved.push(it);
      }
      this.touch(target); this.save();
      return moved;
    },
    copy(ids, target, suffix) {
      const out = [];
      const dup = (src, parent, top) => {
        const c = JSON.parse(JSON.stringify(src));
        c.id = uid(); c.parent = parent; c.created = c.modified = Date.now(); c.starred = false; c.shared = []; c.link = null;
        c.activity = [{ t: Date.now(), text: `You copied this from “${src.name}”` }];
        if (top) c.name = this.uniqueName(parent, suffix && src.type === 'file' ? src.name.replace(/(\.[^.]+)?$/, ' copy$1') : suffix ? src.name + ' copy' : src.name);
        items.set(c.id, c);
        if (blobs.has(src.id)) blobs.set(c.id, blobs.get(src.id));
        if (src.type === 'folder') for (const ch of this.children(src.id)) dup(ch, c.id, false);
        return c;
      };
      for (const id of ids) { const it = items.get(id); if (it && (it.type === 'file' || !this.isAncestor(id, target))) out.push(dup(it, target, true)); }
      this.touch(target); this.save();
      return out;
    },
    trash(ids) {
      const now = Date.now();
      for (const id of ids) { const it = items.get(id); if (!it || id === 'root') continue; it.trashed = true; it.trashedAt = now; this.log(it, 'You deleted this'); }
      this.save();
    },
    restore(ids) {
      const out = [];
      for (const id of ids) {
        const it = items.get(id); if (!it) continue;
        it.trashed = false; delete it.trashedAt;
        if (!items.has(it.parent) || this.isHidden(it.parent)) it.parent = 'root';
        it.name = this.uniqueName(it.parent, it.name, it.id);
        this.log(it, 'You restored this'); out.push(it);
      }
      this.save();
      return out;
    },
    purge(ids) {
      for (const id of ids) {
        for (const d of this.descendants(id)) { items.delete(d.id); blobs.delete(d.id); }
        items.delete(id); blobs.delete(id);
      }
      this.save();
    },
    setStar(ids, on) { for (const id of ids) { const it = items.get(id); if (it) it.starred = on; } this.save(); },
  };

  Object.assign(EF, { rnd, uid, ext, kindOf, LABEL, GROUP, fmtSize, fmtDate, fmtTime, musicTags, store, DAY });
})(window.EF);
