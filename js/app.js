/* Evenflow — interface */
(function (EF) {
  'use strict';
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const I = EF.icon, st = EF.store, A = EF.audio, P = A.player;
  const isMac = /Mac|iPhone|iPad/.test(navigator.platform);
  const MOD = isMac ? '⌘' : 'Ctrl+';

  st.load();
  const prefs = Object.assign({ theme: 'dark', layout: 'grid', sort: { key: 'name', dir: 1 }, details: false, expanded: ['root'] }, st.loadPrefs());
  const savePrefs = () => st.savePrefs(prefs);
  const expanded = new Set(prefs.expanded);

  const S = {
    view: 'files', folder: 'root', query: '', kind: 'all',
    sel: new Set(), anchor: null, focus: null, renaming: null, clip: null,
    histIdx: 0, histMax: 0,
  };
  const content = $('#content');

  /* ======================================================================
     Routing (browser back/forward work)
     ====================================================================== */
  const VIEWS = {
    files: { title: 'Home', icon: 'home' },
    browse: { title: 'Browse', icon: 'compass' },
    recents: { title: 'Recents', icon: 'clock', empty: ['clock', 'Nothing recent yet', 'Files you open, play or upload show up here.'] },
    starred: { title: 'Starred', icon: 'star', empty: ['star', 'No starred items', 'Star files and folders to keep them one click away.'] },
    shared: { title: 'Shared', icon: 'users', empty: ['users', 'Nothing shared yet', 'Share a folder or send a link — it will show up here.'] },
    trash: { title: 'Deleted files', icon: 'trash', empty: ['trash', 'Deleted files is empty', 'Things you delete stay here until you remove them for good.'] },
    search: { title: 'Search', icon: 'search' },
  };
  function routeHash(r) {
    if (r.view === 'files') return r.folder === 'root' ? '#/' : `#/f/${r.folder}`;
    if (r.view === 'search') return `#/search?q=${encodeURIComponent(r.query)}`;
    return `#/${r.view}`;
  }
  function parseHash() {
    const h = location.hash.slice(1) || '/';
    let m;
    if ((m = /^\/f\/(\w+)/.exec(h)) && st.get(m[1]) && st.get(m[1]).type === 'folder' && !st.isHidden(m[1])) return { view: 'files', folder: m[1] };
    if ((m = /^\/search\?q=(.*)$/.exec(h))) return { view: 'search', query: decodeURIComponent(m[1]) };
    if ((m = /^\/(\w+)$/.exec(h)) && VIEWS[m[1]]) return { view: m[1] };
    return { view: 'files', folder: 'root' };
  }
  function go(route, { push = true, select = null } = {}) {
    const r = { view: route.view, folder: route.folder || 'root', query: route.query || '' };
    if (push) {
      S.histIdx++; S.histMax = S.histIdx;
      history.pushState({ ...r, idx: S.histIdx }, '', routeHash(r));
    }
    Object.assign(S, r);
    if (route.kind) S.kind = route.kind; else if (push) S.kind = 'all';
    S.sel.clear(); S.anchor = S.focus = null; S.renaming = null;
    if (select) { for (const id of select) S.sel.add(id); S.focus = S.anchor = select[select.length - 1]; }
    if (r.view === 'files') for (const p of st.path(r.folder)) expanded.add(p.id);
    if (r.view !== 'search') $('#searchInput').value = '';
    closeDrawer();
    render();
    content.scrollTop = 0;
    if (select) requestAnimationFrame(() => { const el = itemEl(S.focus); el && el.scrollIntoView({ block: 'nearest' }); });
  }
  window.addEventListener('popstate', (e) => {
    const r = e.state || parseHash();
    S.histIdx = e.state ? e.state.idx : 0;
    go(r, { push: false });
  });
  const goFolder = (id, opts) => go({ view: 'files', folder: id }, opts);
  function goUp() {
    if (S.view !== 'files' || S.folder === 'root') return;
    const from = S.folder;
    goFolder(st.get(from).parent, { select: [from] });
  }
  function reveal(id) {
    const it = st.get(id); if (!it) return;
    goFolder(it.parent, { select: [id] });
  }

  /* ======================================================================
     Item listing
     ====================================================================== */
  const groupOf = (it) => (it.type === 'folder' ? 'folder' : EF.GROUP[it.kind] || 'other');
  function listItems() {
    let arr;
    switch (S.view) {
      case 'files': arr = st.children(S.folder); break;
      case 'recents': arr = st.recents(); break;
      case 'starred': arr = st.starred(); break;
      case 'shared': arr = st.shared(); break;
      case 'trash': arr = st.trashed(); break;
      case 'search': arr = st.search(S.query); break;
      default: arr = [];
    }
    if (S.kind !== 'all') arr = arr.filter((it) => groupOf(it) === S.kind);
    if (S.view === 'recents') return arr;
    const { key, dir } = prefs.sort;
    const val = (it) => {
      switch (key) {
        case 'modified': return S.view === 'trash' ? it.trashedAt || it.modified : it.modified;
        case 'size': return it.type === 'folder' ? st.folderStats(it.id).size : it.size || 0;
        case 'kind': return it.type === 'folder' ? '' : EF.LABEL[it.kind] + it.name.toLowerCase();
        default: return it.name.toLowerCase();
      }
    };
    return arr.slice().sort((a, b) => {
      if (a.type !== b.type) return a.type === 'folder' ? -1 : 1;
      const x = val(a), y = val(b);
      if (typeof x === 'string') return x.localeCompare(y, undefined, { numeric: true }) * dir;
      return (x - y) * dir;
    });
  }
  let current = [];
  const itemEl = (id) => id && content.querySelector(`.item[data-id="${CSS.escape(id)}"]`);

  /* ======================================================================
     Visual pieces: thumbnails, art, waveforms
     ====================================================================== */
  function artStyle(seed) {
    const r = EF.rnd(seed);
    const h = Math.floor(r() * 360), h2 = (h + 40 + r() * 120) % 360, h3 = (h + 180 + r() * 60) % 360;
    const x1 = Math.floor(r() * 80) + 10, y1 = Math.floor(r() * 80) + 10, x2 = Math.floor(r() * 80) + 10;
    return `background:
      radial-gradient(circle at ${x1}% ${y1}%, hsl(${h} 85% 66% / .95), transparent 45%),
      radial-gradient(circle at ${x2}% ${100 - y1}%, hsl(${h2} 80% 58% / .9), transparent 50%),
      radial-gradient(circle at ${100 - x1}% ${x2}%, hsl(${h3} 70% 55% / .7), transparent 55%),
      linear-gradient(${Math.floor(r() * 360)}deg, hsl(${h3} 45% 16%), hsl(${h} 50% 22%))`;
  }
  function waveSVG(peaks, cls = '', bars = 48) {
    if (!peaks) return `<div class="wave-missing">${I('wave')}</div>`;
    const step = peaks.length / bars;
    let rects = '';
    for (let i = 0; i < bars; i++) {
      const v = Math.max(0.06, peaks[Math.floor(i * step)] || 0);
      const h = v * 34;
      rects += `<rect x="${i * 2.5}" y="${20 - h / 2}" width="1.5" height="${h}" rx=".75"/>`;
    }
    return `<svg class="wave ${cls}" viewBox="0 0 ${bars * 2.5 - 1} 40" preserveAspectRatio="none" aria-hidden="true">${rects}</svg>`;
  }
  const KIND_ICON = { audio: 'music', image: 'image', video: 'video', pdf: 'pdf', doc: 'doc', sheet: 'sheet', text: 'doc', code: 'code', project: 'project', midi: 'midi', archive: 'archive', other: 'file' };
  function fileIcon(it, cls = '') {
    if (it.type === 'folder') return folderIcon(it, cls);
    return `<span class="ficon k-${it.kind} ${cls}">${I(KIND_ICON[it.kind] || 'file')}</span>`;
  }
  function folderIcon(it, cls = '') {
    const shared = it.shared && it.shared.length;
    return `<span class="folder-ico ${cls}${shared ? ' shared' : ''}"><svg viewBox="0 0 48 40" aria-hidden="true">
      <path class="fb" d="M3 7a4 4 0 0 1 4-4h11.5l4.5 4.5H41a4 4 0 0 1 4 4V33a4 4 0 0 1-4 4H7a4 4 0 0 1-4-4z"/>
      <path class="ff" d="M3 14a4 4 0 0 1 4-4h34a4 4 0 0 1 4 4v19a4 4 0 0 1-4 4H7a4 4 0 0 1-4-4z"/>
      ${shared ? '<g class="fu" fill="none" stroke-width="2.2" stroke-linecap="round"><circle cx="21" cy="21" r="3.4"/><path d="M14.5 31c.8-3.3 3.3-5 6.5-5s5.7 1.7 6.5 5"/><path d="M28.5 18.3a3.2 3.2 0 0 1 0 6M31 26.5c1.8.6 2.8 2.1 3.2 4.5"/></g>' : ''}
    </svg></span>`;
  }
  function thumb(it) {
    const blob = st.blobs.get(it.id);
    if (it.type === 'folder') {
      const n = st.children(it.id).length;
      return `<div class="thumb t-folder">${folderIcon(it)}</div>`;
    }
    switch (it.kind) {
      case 'image':
        return blob ? `<div class="thumb t-img"><img src="${blob.url}" alt="" loading="lazy" draggable="false"></div>`
          : `<div class="thumb t-art" style="${artStyle(it.name)}"></div>`;
      case 'audio': {
        const playing = P.id === it.id && P.playing;
        const tags = EF.musicTags(it.name);
        return `<div class="thumb t-audio">${waveSVG(A.peaks(it))}
          ${P.canPlay(it) ? `<button class="play-fab${playing ? ' on' : ''}" data-act="play" aria-label="${playing ? 'Pause' : 'Play'} ${esc(it.name)}">${I(playing ? 'pause' : 'play')}</button>` : ''}
          <div class="tagrow">${tags.bpm ? `<span class="tag">${tags.bpm} BPM</span>` : ''}${tags.key ? `<span class="tag">${tags.key}</span>` : ''}</div></div>`;
      }
      case 'video':
        return blob ? `<div class="thumb t-img"><video src="${blob.url}#t=0.5" muted preload="metadata"></video><span class="vid-badge">${I('play')}</span></div>`
          : `<div class="thumb t-art t-video" style="${artStyle(it.name + 'v')}"><span class="vid-badge">${I('play')}</span></div>`;
      case 'pdf': case 'doc': case 'text': case 'sheet': case 'code':
        return `<div class="thumb t-doc"><div class="paper k-${it.kind}">
          ${it.content ? `<pre>${esc(it.content.slice(0, 260))}</pre>` : `<b>${esc(it.name.replace(/\.[^.]+$/, ''))}</b>${'<i></i>'.repeat(7)}`}
          <span class="ext">${esc(EF.ext(it.name).toUpperCase())}</span></div></div>`;
      default:
        return `<div class="thumb t-generic">${fileIcon(it, 'big')}<span class="ext">${esc(EF.ext(it.name).toUpperCase() || 'FILE')}</span></div>`;
    }
  }
  function metaLine(it) {
    if (S.view === 'trash') return `Deleted ${EF.fmtDate(it.trashedAt || it.modified)}`;
    if (it.type === 'folder') { const n = st.children(it.id).length; return `${n} item${n === 1 ? '' : 's'} · ${EF.fmtDate(it.modified)}`; }
    return `${EF.fmtSize(it.size)} · ${EF.fmtDate(it.modified)}`;
  }
  const showLocation = () => ['recents', 'starred', 'shared', 'search', 'trash'].includes(S.view);
  const avatarColor = (s) => `hsl(${Math.floor(EF.rnd(s)() * 360)} 60% 58%)`;
  const initials = (n) => n.split(/[\s@.]+/).filter(Boolean).slice(0, 2).map((w) => w[0].toUpperCase()).join('');

  function nameHTML(it) {
    if (S.renaming === it.id) return `<input class="rename" value="${esc(it.name)}" aria-label="Rename" spellcheck="false">`;
    return `<span class="nm" title="${esc(it.name)}">${esc(it.name)}</span>`;
  }
  function badges(it) {
    return `${it.starred ? `<span class="b-star" title="Starred">${I('starFill')}</span>` : ''}${(it.shared && it.shared.length) || it.link ? `<span class="b-share" title="Shared">${I(it.link && !(it.shared && it.shared.length) ? 'link' : 'users')}</span>` : ''}`;
  }
  function progressBar(it) {
    return it.progress != null ? `<div class="up-prog"><i style="width:${Math.round(it.progress * 100)}%"></i></div>` : '';
  }

  /* ======================================================================
     Render
     ====================================================================== */
  function render() {
    document.documentElement.dataset.theme = prefs.theme;
    renderSidebar();
    renderHead();
    renderContent();
    renderToolbar();
    renderDetails();
  }

  function renderSidebar() {
    $('#brand').innerHTML = `${EF.logo(30)}<span class="wordmark">Evenflow</span><span class="proto">prototype</span>`;
    $('#newBtn').innerHTML = `${I('plus')}<span>New</span>`;
    const nav = [['files', 'root'], ['browse'], ['recents'], ['starred'], ['shared'], ['trash', 'trash']];
    $('#nav').innerHTML = nav.map(([v, drop]) => {
      const active = S.view === v && (v !== 'files' || S.folder === 'root');
      const count = v === 'trash' ? st.trashed().length : v === 'starred' ? st.starred().length : 0;
      return `<a href="${routeHash({ view: v, folder: 'root' })}" class="nav-a${active ? ' active' : ''}" data-nav="${v}" ${drop ? `data-drop="${drop}"` : ''}>
        ${I(VIEWS[v].icon)}<span>${VIEWS[v].title}</span>${count ? `<em>${count}</em>` : ''}</a>`;
    }).join('');
    $('#tree').innerHTML = treeHTML('root', 0);
    const u = st.usage(), pct = (b) => ((b / u.quota) * 100).toFixed(2);
    $('#storage').innerHTML = `
      <div class="st-row"><span>${I('cloud')} Storage</span><b>${EF.fmtSize(u.total)} <small>of ${EF.fmtSize(u.quota)}</small></b></div>
      <div class="st-bar">${['audio', 'video', 'image', 'doc', 'other'].map((k) => `<i class="g-${k}" style="width:${pct(u.by[k])}%" title="${k}: ${EF.fmtSize(u.by[k])}"></i>`).join('')}</div>
      <div class="st-legend">${[['audio', 'Audio'], ['video', 'Video'], ['image', 'Images'], ['doc', 'Docs'], ['other', 'Other']].map(([k, l]) => `<span><i class="g-${k}"></i>${l}</span>`).join('')}</div>`;
  }
  function treeHTML(id, depth) {
    const kids = st.children(id).filter((c) => c.type === 'folder').sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
    if (!kids.length) return '';
    return kids.map((f) => {
      const hasKids = st.children(f.id).some((c) => c.type === 'folder');
      const open = expanded.has(f.id);
      const active = S.view === 'files' && S.folder === f.id;
      return `<div class="tnode" role="treeitem" aria-expanded="${hasKids ? open : ''}">
        <a href="${routeHash({ view: 'files', folder: f.id })}" class="trow${active ? ' active' : ''}" data-tree="${f.id}" data-drop="${f.id}" style="--d:${depth}">
          <span class="caret${hasKids ? '' : ' none'}${open ? ' open' : ''}" data-caret="${f.id}">${hasKids ? I('chevR') : ''}</span>
          ${folderIcon(f, 'sm')}<span class="tname">${esc(f.name)}</span>
        </a>
        ${hasKids && open ? `<div class="tkids">${treeHTML(f.id, depth + 1)}</div>` : ''}
      </div>`;
    }).join('');
  }

  function crumbsHTML() {
    const path = st.path(S.folder);
    let parts = path.map((p) => ({ id: p.id, name: p.name }));
    let hidden = [];
    if (parts.length > 4) { hidden = parts.slice(1, -2); parts = [parts[0], { id: '…', name: '…' }, ...parts.slice(-2)]; }
    const html = parts.map((p, i) => {
      const last = i === parts.length - 1;
      if (p.id === '…') return `<button class="crumb more-crumb" data-hidden='${esc(JSON.stringify(hidden.map((h) => h.id)))}' aria-label="Show hidden folders">…</button>`;
      return last ? `<h1 class="crumb current" data-drop="${p.id}">${esc(p.name)}</h1>`
        : `<a class="crumb" href="${routeHash({ view: 'files', folder: p.id })}" data-crumb="${p.id}" data-drop="${p.id}">${esc(p.name)}</a>`;
    });
    return html.join(`<span class="sep">${I('chevR')}</span>`);
  }
  function renderHead() {
    const back = S.histIdx > 0, fwd = S.histIdx < S.histMax;
    let title;
    if (S.view === 'files') title = `<nav class="crumbs" aria-label="Breadcrumb">${crumbsHTML()}</nav>`;
    else if (S.view === 'search') title = `<h1 class="crumb current">Results for “${esc(S.query)}”</h1>`;
    else if (S.view === 'browse') title = `<div class="br-title"><h1 class="crumb current">Browse</h1><span class="head-sub">${C.all().length.toLocaleString()} sounds from ${C.packs().length} packs, shared by the community</span></div>`;
    else title = `<h1 class="crumb current">${VIEWS[S.view].title}</h1>`;
    let actions = '';
    if (S.view === 'files') {
      const f = st.get(S.folder);
      actions = `${S.folder !== 'root' ? `<button class="btn ghost" data-head="share">${I('share')}<span>Share</span></button>` : ''}
        <button class="btn ghost" data-head="newfolder">${I('folderPlus')}<span>New folder</span></button>
        <button class="btn primary" data-head="upload">${I('upload')}<span>Upload</span></button>
        ${S.folder !== 'root' ? `<button class="icon-btn" data-head="more" aria-label="Folder options">${I('more')}</button>` : ''}`;
      void f;
    } else if (S.view === 'trash' && st.trashed().length) {
      actions = `<button class="btn danger-ghost" data-head="empty">${I('trash')}<span>Empty deleted files</span></button>`;
    }
    $('#pagehead').innerHTML = `
      <div class="hist">
        <button class="icon-btn sm" data-head="back" ${back ? '' : 'disabled'} aria-label="Back">${I('chevL')}</button>
        <button class="icon-btn sm" data-head="fwd" ${fwd ? '' : 'disabled'} aria-label="Forward">${I('chevR')}</button>
      </div>
      <div class="title">${title}</div>
      <div class="head-actions">${actions}</div>`;
  }

  const CHIPS = [['all', 'All'], ['folder', 'Folders'], ['audio', 'Audio'], ['image', 'Images'], ['video', 'Video'], ['doc', 'Docs']];
  const SORTS = [['name', 'Name'], ['modified', 'Modified'], ['size', 'Size'], ['kind', 'Kind']];
  function renderToolbar() {
    const n = S.sel.size;
    const tb = $('#toolbar');
    tb.hidden = S.view === 'browse';
    if (S.view === 'browse') { tb.innerHTML = ''; return; }
    tb.classList.toggle('selecting', n > 0);
    let left;
    if (n) {
      const ids = [...S.sel], one = n === 1 ? st.get(ids[0]) : null;
      const allStar = ids.every((id) => st.get(id) && st.get(id).starred);
      left = S.view === 'trash'
        ? `<div class="selbar"><button class="icon-btn sm" data-sb="clear" aria-label="Clear selection">${I('x')}</button><b>${n} selected</b>
            <button class="btn ghost sm" data-sb="restore">${I('restore')}<span>Restore</span></button>
            <button class="btn danger-ghost sm" data-sb="purge">${I('trash')}<span>Delete forever</span></button></div>`
        : `<div class="selbar"><button class="icon-btn sm" data-sb="clear" aria-label="Clear selection">${I('x')}</button><b>${n} selected</b>
            ${one ? `<button class="btn ghost sm" data-sb="share">${I('share')}<span>Share</span></button>` : `<button class="btn ghost sm" data-sb="links">${I('link')}<span>Copy links</span></button>`}
            <button class="btn ghost sm" data-sb="download">${I('download')}<span>Download</span></button>
            <button class="btn ghost sm" data-sb="move">${I('move')}<span>Move</span></button>
            <button class="btn ghost sm hide-narrow" data-sb="copy">${I('copy')}<span>Copy</span></button>
            ${one ? `<button class="btn ghost sm hide-narrow" data-sb="rename">${I('edit')}<span>Rename</span></button>` : ''}
            <button class="icon-btn sm" data-sb="star" aria-label="${allStar ? 'Unstar' : 'Star'}" title="${allStar ? 'Unstar' : 'Star'}">${I(allStar ? 'starFill' : 'star')}</button>
            <button class="icon-btn sm danger" data-sb="trash" aria-label="Delete" title="Delete">${I('trash')}</button>
            <button class="icon-btn sm" data-sb="more" aria-label="More actions">${I('more')}</button></div>`;
    } else {
      left = `<div class="chips" role="tablist">${CHIPS.map(([k, l]) => `<button class="chip${S.kind === k ? ' on' : ''}" data-chip="${k}" role="tab" aria-selected="${S.kind === k}">${l}</button>`).join('')}</div>`;
    }
    const sortLabel = SORTS.find((s) => s[0] === prefs.sort.key)[1];
    tb.innerHTML = `${left}
      <div class="tb-right">
        ${S.view === 'recents' ? '' : `<button class="btn ghost sm" id="sortBtn" aria-haspopup="menu">${I(prefs.sort.dir > 0 ? 'arrowUp' : 'arrowDown')}<span>${sortLabel}</span></button>`}
        <div class="seg" role="group" aria-label="Layout">
          <button class="${prefs.layout === 'grid' ? 'on' : ''}" data-layout="grid" aria-label="Grid view" title="Grid (V)">${I('grid')}</button>
          <button class="${prefs.layout === 'list' ? 'on' : ''}" data-layout="list" aria-label="List view" title="List (V)">${I('list')}</button>
        </div>
        <button class="icon-btn sm${prefs.details ? ' on' : ''}" data-tb="details" aria-label="Details panel" title="Details (I)">${I('panel')}</button>
      </div>`;
  }

  function renderContent() {
    current = listItems();
    const ws = $('.workspace');
    ws.classList.toggle('with-details', prefs.details && S.view !== 'browse');
    content.classList.toggle('browse', S.view === 'browse');
    if (S.view === 'browse') { content.innerHTML = renderBrowse(); content.dataset.drop = ''; return; }
    let html = '';
    if (S.view === 'files' && S.folder === 'root' && S.kind === 'all') html += suggestedHTML();
    if (!current.length) html += emptyHTML();
    else if (prefs.layout === 'grid') {
      const folders = current.filter((i) => i.type === 'folder'), files = current.filter((i) => i.type !== 'folder');
      if (folders.length) html += `${files.length ? '<div class="sec-h">Folders</div>' : ''}<div class="grid folders">${folders.map(tileHTML).join('')}</div>`;
      if (files.length) html += `${folders.length ? '<div class="sec-h">Files</div>' : ''}<div class="grid">${files.map(tileHTML).join('')}</div>`;
    } else html += listHTML();
    content.innerHTML = html + '<div class="band" id="band" hidden></div>';
    content.dataset.drop = S.view === 'files' ? S.folder : '';
    if (S.renaming) {
      const inp = content.querySelector('input.rename');
      if (inp) {
        inp.focus();
        const dot = inp.value.lastIndexOf('.');
        const it = st.get(S.renaming);
        inp.setSelectionRange(0, it && it.type === 'file' && dot > 0 ? dot : inp.value.length);
      }
    }
    paintSelection();
  }
  function suggestedHTML() {
    const rec = st.recents().slice(0, 4);
    if (!rec.length) return '';
    return `<section class="suggested"><div class="sec-h">${I('spark')} Picked up where you left off</div><div class="sug-row">
      ${rec.map((it) => `<button class="sug" data-open="${it.id}">
        <span class="sug-t">${it.kind === 'image' ? `<span class="mini-art" style="${artStyle(it.name)}"></span>` : it.kind === 'audio' ? `<span class="mini-wave">${waveSVG(A.peaks(it), '', 24)}</span>` : fileIcon(it)}</span>
        <span class="sug-n"><b>${esc(it.name)}</b><small>${esc(st.pathText(it.id))} · ${EF.fmtDate(Math.max(it.opened || 0, it.modified))}</small></span></button>`).join('')}
    </div></section>`;
  }
  function emptyHTML() {
    let ic, h, p, cta = '';
    if (S.view === 'files') {
      if (S.kind !== 'all') { ic = 'filter'; h = 'Nothing matches this filter'; p = 'Try another type, or show everything.'; cta = `<button class="btn ghost" data-chip="all">Show all</button>`; }
      else { ic = 'upload'; h = 'This folder is empty'; p = 'Drop files or folders anywhere on this page, or use Upload.'; cta = `<button class="btn primary" data-head="upload">${I('upload')}<span>Upload files</span></button><button class="btn ghost" data-head="newfolder">${I('folderPlus')}<span>New folder</span></button>`; }
    } else if (S.view === 'search') { ic = 'search'; h = `No results for “${esc(S.query)}”`; p = 'Check the spelling or try fewer words.'; }
    else [ic, h, p] = VIEWS[S.view].empty;
    return `<div class="empty"><div class="empty-art"><svg viewBox="0 0 200 80" aria-hidden="true"><path d="M0 40c25-22 50-22 75 0s50 22 75 0 37-16 50-8" /><path d="M0 55c25-22 50-22 75 0s50 22 75 0 37-16 50-8" opacity=".5"/></svg><span>${I(ic)}</span></div>
      <h2>${h}</h2><p>${p}</p><div class="empty-cta">${cta}</div></div>`;
  }
  function tileHTML(it) {
    return `<div class="item tile${it.type === 'folder' ? ' is-folder' : ''}${isCut(it.id) ? ' cut' : ''}${it.progress != null ? ' uploading' : ''}" data-id="${it.id}" ${it.type === 'folder' && S.view !== 'trash' ? `data-drop="${it.id}"` : ''} draggable="${S.view !== 'trash' && S.renaming !== it.id}" role="option" aria-selected="false" tabindex="-1">
      ${thumb(it)}
      <button class="check" data-act="check" aria-label="Select ${esc(it.name)}" tabindex="-1">${I('check')}</button>
      <div class="badges">${badges(it)}</div>
      <div class="tmeta"><div class="name">${it.type === 'folder' ? '' : fileIcon(it, 'xs')}${nameHTML(it)}</div>
        <div class="sub">${showLocation() ? `<span class="loc">${esc(st.pathText(it.id))}</span>` : metaLine(it)}</div></div>
      <button class="more" data-act="more" aria-label="More actions for ${esc(it.name)}" tabindex="-1">${I('more')}</button>
      ${progressBar(it)}
    </div>`;
  }
  function listHTML() {
    const sortHead = (key, label, cls = '') => {
      const on = prefs.sort.key === key && S.view !== 'recents';
      return `<button class="lh ${cls}${on ? ' on' : ''}" data-sort="${key}" ${S.view === 'recents' ? 'disabled' : ''}>${label}${on ? I(prefs.sort.dir > 0 ? 'arrowUp' : 'arrowDown') : ''}</button>`;
    };
    const all = current.length && current.every((i) => S.sel.has(i.id));
    return `<div class="list" role="listbox" aria-multiselectable="true">
      <div class="lhead">
        <button class="check${all ? ' on' : ''}" data-act="checkall" aria-label="Select all">${I('check')}</button>
        ${sortHead('name', 'Name', 'c-name')}
        ${showLocation() ? '<span class="lh c-loc">Location</span>' : ''}
        ${sortHead('modified', S.view === 'trash' ? 'Deleted' : 'Modified', 'c-mod')}
        ${sortHead('size', 'Size', 'c-size')}
        ${sortHead('kind', 'Kind', 'c-kind')}
        <span class="lh c-act"></span>
      </div>
      ${current.map((it) => `<div class="item row${isCut(it.id) ? ' cut' : ''}${it.progress != null ? ' uploading' : ''}" data-id="${it.id}" ${it.type === 'folder' && S.view !== 'trash' ? `data-drop="${it.id}"` : ''} draggable="${S.view !== 'trash' && S.renaming !== it.id}" role="option" aria-selected="false" tabindex="-1">
        <button class="check" data-act="check" aria-label="Select ${esc(it.name)}" tabindex="-1">${I('check')}</button>
        <div class="c-name">${it.kind === 'audio' && P.canPlay(it) ? `<button class="row-play${P.id === it.id && P.playing ? ' on' : ''}" data-act="play" aria-label="Play">${I(P.id === it.id && P.playing ? 'pause' : 'play')}</button>` : it.kind === 'image' && !st.blobs.get(it.id) ? `<span class="mini-art" style="${artStyle(it.name)}"></span>` : it.kind === 'image' ? `<img class="mini-img" src="${st.blobs.get(it.id).url}" alt="">` : fileIcon(it, 'sm')}
          ${nameHTML(it)}<span class="badges inline">${badges(it)}</span>${progressBar(it)}</div>
        ${showLocation() ? `<div class="c-loc"><a href="${routeHash({ view: 'files', folder: it.parent })}" data-reveal="${it.id}">${esc(st.pathText(it.id))}</a></div>` : ''}
        <div class="c-mod">${EF.fmtDate(S.view === 'trash' ? it.trashedAt || it.modified : it.modified)}</div>
        <div class="c-size">${it.type === 'folder' ? `${st.children(it.id).length} items` : EF.fmtSize(it.size)}</div>
        <div class="c-kind">${EF.LABEL[it.type === 'folder' ? 'folder' : it.kind]}</div>
        <div class="c-act">
          ${S.view === 'trash' ? `<button class="icon-btn sm" data-act="restore" aria-label="Restore" title="Restore">${I('restore')}</button>`
            : `<button class="icon-btn sm" data-act="share" aria-label="Share" title="Share">${I('share')}</button>
               <button class="icon-btn sm${it.starred ? ' star-on' : ''}" data-act="star" aria-label="${it.starred ? 'Unstar' : 'Star'}" title="${it.starred ? 'Unstar' : 'Star'}">${I(it.starred ? 'starFill' : 'star')}</button>`}
          <button class="icon-btn sm" data-act="more" aria-label="More actions">${I('more')}</button>
        </div>
      </div>`).join('')}
    </div>`;
  }
  const isCut = (id) => S.clip && S.clip.mode === 'cut' && S.clip.ids.includes(id);

  function paintSelection() {
    for (const el of content.querySelectorAll('.item')) {
      const on = S.sel.has(el.dataset.id);
      el.classList.toggle('sel', on);
      el.classList.toggle('focus', S.focus === el.dataset.id);
      el.setAttribute('aria-selected', on);
    }
    const ca = content.querySelector('[data-act="checkall"]');
    if (ca) ca.classList.toggle('on', current.length > 0 && current.every((i) => S.sel.has(i.id)));
    content.classList.toggle('has-sel', S.sel.size > 0);
  }
  function selChanged() { paintSelection(); renderToolbar(); renderDetails(); }

  function renderDetails() {
    const d = $('#details');
    if (!prefs.details || S.view === 'browse') { d.innerHTML = ''; return; }
    const ids = [...S.sel];
    let it = ids.length === 1 ? st.get(ids[0]) : !ids.length && S.view === 'files' ? st.get(S.folder) : null;
    if (ids.length > 1) {
      const items = ids.map((id) => st.get(id)).filter(Boolean);
      const size = items.reduce((s, i) => s + (i.type === 'folder' ? st.folderStats(i.id).size : i.size || 0), 0);
      d.innerHTML = `<div class="d-head"><b>${items.length} items selected</b><button class="icon-btn sm" data-d="close" aria-label="Close details">${I('x')}</button></div>
        <div class="d-stack">${items.slice(0, 5).map((i, n) => `<div class="d-card" style="--n:${n}">${thumb(i)}</div>`).join('')}</div>
        <dl class="d-props"><dt>Total size</dt><dd>${EF.fmtSize(size)}</dd>
        <dt>Contains</dt><dd>${items.filter((i) => i.type === 'folder').length} folders, ${items.filter((i) => i.type !== 'folder').length} files</dd></dl>`;
      return;
    }
    if (!it) { d.innerHTML = `<div class="d-head"><b>${VIEWS[S.view].title}</b><button class="icon-btn sm" data-d="close" aria-label="Close details">${I('x')}</button></div><p class="d-hint">Select a file or folder to see its details.</p>`; return; }
    const isRoot = it.id === 'root';
    const stats = it.type === 'folder' ? st.folderStats(it.id) : null;
    const tags = it.kind === 'audio' ? EF.musicTags(it.name) : {};
    const dur = it.kind === 'audio' ? A.duration(it) : null;
    d.innerHTML = `
      <div class="d-head"><b title="${esc(it.name)}">${esc(it.name)}</b><button class="icon-btn sm" data-d="close" aria-label="Close details">${I('x')}</button></div>
      <div class="d-thumb">${thumb(it)}</div>
      ${isRoot ? '' : `<div class="d-actions">
        <button class="btn ghost sm" data-d="share">${I('share')}<span>Share</span></button>
        ${it.type === 'file' ? `<button class="btn ghost sm" data-d="open">${I('eye')}<span>Preview</span></button>` : `<button class="btn ghost sm" data-d="open">${I('open')}<span>Open</span></button>`}
        <button class="icon-btn sm${it.starred ? ' star-on' : ''}" data-d="star" aria-label="Star">${I(it.starred ? 'starFill' : 'star')}</button>
      </div>`}
      <dl class="d-props">
        <dt>Kind</dt><dd>${EF.LABEL[it.type === 'folder' ? 'folder' : it.kind]}${it.type === 'file' && EF.ext(it.name) ? ` (.${esc(EF.ext(it.name))})` : ''}</dd>
        <dt>Size</dt><dd>${stats ? `${EF.fmtSize(stats.size)} · ${stats.files} files, ${stats.folders} folders` : EF.fmtSize(it.size)}</dd>
        ${dur ? `<dt>Length</dt><dd>${EF.fmtTime(dur, true)}</dd>` : ''}
        ${tags.bpm ? `<dt>Tempo</dt><dd>${tags.bpm} BPM</dd>` : ''}
        ${tags.key ? `<dt>Key</dt><dd>${tags.key}</dd>` : ''}
        ${isRoot ? '' : `<dt>Location</dt><dd><a href="${routeHash({ view: 'files', folder: it.parent })}" data-reveal="${it.id}">${esc(st.pathText(it.id))}</a></dd>`}
        <dt>Modified</dt><dd>${EF.fmtDate(it.modified, true)}</dd>
        <dt>Created</dt><dd>${EF.fmtDate(it.created, true)}</dd>
        ${it.uploaded && !st.blobs.has(it.id) ? '<dt>Bytes</dt><dd class="muted">Not stored (prototype — storage comes later)</dd>' : ''}
      </dl>
      ${isRoot ? '' : `<div class="d-sec"><h3>Sharing</h3>
        <div class="d-people"><span class="av" style="--c:${avatarColor('you')}" title="You (owner)">YS</span>
        ${(it.shared || []).map((p) => `<span class="av" style="--c:${avatarColor(p.email)}" title="${esc(p.name || p.email)} · can ${p.role}">${initials(p.name || p.email)}</span>`).join('')}
        <button class="av add" data-d="share" aria-label="Share">${I('plus')}</button></div>
        <p class="d-small">${it.link ? `${I('globe')} Anyone with the link can ${it.link.access}` : `${I('lock')} Only people invited`}</p></div>
      <div class="d-sec"><h3>Activity</h3><ol class="d-act">${(it.activity || []).slice().reverse().map((a) => `<li><span>${esc(a.text)}</span><time>${EF.fmtDate(a.t)}</time></li>`).join('')}</ol></div>`}`;
  }

  /* ======================================================================
     Selection & pointer interactions
     ====================================================================== */
  function selectOnly(id) { S.sel.clear(); if (id) S.sel.add(id); S.anchor = S.focus = id; }
  function selectRange(to) {
    const ids = current.map((i) => i.id);
    const a = ids.indexOf(S.anchor), b = ids.indexOf(to);
    if (a < 0) { selectOnly(to); return; }
    S.sel.clear();
    for (let i = Math.min(a, b); i <= Math.max(a, b); i++) S.sel.add(ids[i]);
    S.focus = to;
  }
  let pendingSingle = null, dragMoved = false;

  content.addEventListener('mousedown', (e) => {
    if (e.button !== 0) return;
    const el = e.target.closest('.item');
    if (e.target.closest('input.rename')) return;
    if (el) {
      if (e.target.closest('[data-act]')) return;
      const id = el.dataset.id;
      pendingSingle = null;
      if (e.metaKey || e.ctrlKey) { S.sel.has(id) ? S.sel.delete(id) : S.sel.add(id); S.anchor = S.focus = id; }
      else if (e.shiftKey) selectRange(id);
      else if (!S.sel.has(id)) selectOnly(id);
      else { pendingSingle = id; S.focus = id; }
      selChanged();
      return;
    }
    if (S.view === 'browse' || e.target.closest('button, a, input, .suggested, .lhead, .empty')) return;
    startBand(e);
  });
  content.addEventListener('click', (e) => {
    const act = e.target.closest('[data-act]');
    const el = e.target.closest('.item');
    if (act) {
      const id = el && el.dataset.id;
      const a = act.dataset.act;
      e.stopPropagation();
      if (a === 'check') { S.sel.has(id) ? S.sel.delete(id) : S.sel.add(id); S.anchor = S.focus = id; selChanged(); }
      else if (a === 'checkall') { const all = current.every((i) => S.sel.has(i.id)); S.sel.clear(); if (!all) current.forEach((i) => S.sel.add(i.id)); selChanged(); }
      else if (a === 'play') { P.toggle(st.get(id)); }
      else if (a === 'star') { toggleStar([id]); }
      else if (a === 'share') { openShare(id); }
      else if (a === 'restore') { restore([id]); }
      else if (a === 'more') {
        if (!S.sel.has(id)) { selectOnly(id); selChanged(); }
        const r = act.getBoundingClientRect();
        showMenu(r.right - 4, r.bottom + 4, itemMenu([...S.sel]), { align: 'right' });
      }
      return;
    }
    if (el && pendingSingle === el.dataset.id && !e.metaKey && !e.ctrlKey && !e.shiftKey && !dragMoved) { selectOnly(el.dataset.id); selChanged(); }
    pendingSingle = null;
    // touch devices: single tap opens
    if (el && matchMedia('(pointer: coarse)').matches && !S.renaming) openItem(el.dataset.id);
  });
  content.addEventListener('dblclick', (e) => {
    const el = e.target.closest('.item');
    if (!el || e.target.closest('[data-act], input')) return;
    openItem(el.dataset.id);
  });
  content.addEventListener('contextmenu', (e) => {
    if (e.target.closest('input')) return;
    if (S.view === 'browse') {
      const row = e.target.closest('.brow'); if (!row) return;
      e.preventDefault(); focusSample(row.dataset.sid);
      showMenu(e.clientX, e.clientY, browseMenu(C.get(row.dataset.sid))); return;
    }
    e.preventDefault();
    const el = e.target.closest('.item');
    if (el) {
      if (!S.sel.has(el.dataset.id)) { selectOnly(el.dataset.id); selChanged(); }
      showMenu(e.clientX, e.clientY, itemMenu([...S.sel]));
    } else {
      if (S.sel.size) { S.sel.clear(); selChanged(); }
      showMenu(e.clientX, e.clientY, backgroundMenu());
    }
  });
  // header row sorting / suggested cards / location links / empty-state buttons inside content
  content.addEventListener('click', (e) => {
    const s = e.target.closest('[data-sort]');
    if (s) setSort(s.dataset.sort, true);
    const o = e.target.closest('[data-open]');
    if (o) openItem(o.dataset.open);
    const rv = e.target.closest('[data-reveal]');
    if (rv) { e.preventDefault(); reveal(rv.dataset.reveal); }
    const c = e.target.closest('[data-chip]');
    if (c) { S.kind = c.dataset.chip; render(); }
    const h = e.target.closest('[data-head]');
    if (h) headAction(h.dataset.head);
  });

  /* rubber-band selection */
  function startBand(e) {
    const band = $('#band');
    const box = content.getBoundingClientRect();
    const x0 = e.clientX - box.left + content.scrollLeft, y0 = e.clientY - box.top + content.scrollTop;
    const base = e.shiftKey || e.metaKey || e.ctrlKey ? new Set(S.sel) : new Set();
    if (!base.size && S.sel.size) { S.sel.clear(); S.anchor = S.focus = null; selChanged(); }
    content.focus({ preventScroll: true });
    let moved = false;
    const els = $$('.item', content).map((el) => ({ id: el.dataset.id, el }));
    const move = (ev) => {
      const b = content.getBoundingClientRect();
      const x1 = ev.clientX - b.left + content.scrollLeft, y1 = ev.clientY - b.top + content.scrollTop;
      if (!moved && Math.hypot(x1 - x0, y1 - y0) < 4) return;
      moved = true;
      // auto-scroll near edges
      if (ev.clientY > b.bottom - 30) content.scrollTop += 14; else if (ev.clientY < b.top + 30) content.scrollTop -= 14;
      const L = Math.min(x0, x1), T = Math.min(y0, y1), W = Math.abs(x1 - x0), H = Math.abs(y1 - y0);
      Object.assign(band.style, { left: L + 'px', top: T + 'px', width: W + 'px', height: H + 'px' });
      band.hidden = false;
      S.sel = new Set(base);
      for (const { id, el } of els) {
        const r = el.getBoundingClientRect();
        const rx = r.left - b.left + content.scrollLeft, ry = r.top - b.top + content.scrollTop;
        if (rx < L + W && rx + r.width > L && ry < T + H && ry + r.height > T) {
          base.has(id) && (e.metaKey || e.ctrlKey) ? S.sel.delete(id) : S.sel.add(id);
        }
      }
      paintSelection();
    };
    const up = () => {
      document.removeEventListener('mousemove', move);
      document.removeEventListener('mouseup', up);
      band.hidden = true;
      if (moved) { const last = [...S.sel].pop(); S.focus = S.anchor = last || null; selChanged(); }
    };
    document.addEventListener('mousemove', move);
    document.addEventListener('mouseup', up);
  }

  /* ======================================================================
     Drag & drop — moving items, spring-loaded folders, external uploads
     ====================================================================== */
  let dragIds = null, dragSample = null, springTimer = null, springTarget = null;
  const dragGhost = document.createElement('div');
  dragGhost.className = 'drag-ghost';
  document.body.appendChild(dragGhost);

  document.addEventListener('dragstart', (e) => {
    const brow = e.target.closest && e.target.closest('.brow');
    if (brow) { // a community sample: drop on a folder to add it, or on your desktop / DAW for a real WAV
      const s = C.get(brow.dataset.sid);
      dragSample = s;
      dragGhost.innerHTML = `<span class="ficon k-audio sm">${I('music')}</span><span>${esc(s.name)}</span>`;
      const url = URL.createObjectURL(A.wav(s));
      e.dataTransfer.setData('DownloadURL', `audio/wav:${s.name}:${url}`);
      e.dataTransfer.setData('text/plain', s.name);
      e.dataTransfer.effectAllowed = 'copy';
      e.dataTransfer.setDragImage(dragGhost, 16, 16);
      setTimeout(() => URL.revokeObjectURL(url), 60000);
      return;
    }
    const el = e.target.closest && e.target.closest('.item');
    if (!el) return;
    const id = el.dataset.id;
    if (!S.sel.has(id)) { selectOnly(id); selChanged(); }
    dragIds = [...S.sel];
    dragMoved = true;
    const first = st.get(dragIds[0]);
    dragGhost.innerHTML = `${fileIcon(first, 'sm')}<span>${dragIds.length > 1 ? `${dragIds.length} items` : esc(first.name)}</span>`;
    e.dataTransfer.setData('application/x-evenflow', JSON.stringify(dragIds));
    e.dataTransfer.setData('text/plain', dragIds.map((i) => st.get(i).name).join('\n'));
    e.dataTransfer.effectAllowed = 'copyMove';
    e.dataTransfer.setDragImage(dragGhost, 16, 16);
    requestAnimationFrame(() => dragIds && dragIds.forEach((i) => { const n = itemEl(i); n && n.classList.add('dragging'); }));
  });
  document.addEventListener('dragend', () => {
    dragIds = null; dragSample = null; clearDropMarks(); setTimeout(() => (dragMoved = false), 0);
    $$('.dragging').forEach((n) => n.classList.remove('dragging'));
  });
  const isExternal = (e) => e.dataTransfer && [...e.dataTransfer.types].includes('Files') && !dragIds && !dragSample;
  function dropTargetFor(e) {
    const t = e.target.closest && e.target.closest('[data-drop]');
    if (!t) return null;
    const target = t.dataset.drop;
    if (!target) return null;
    if (dragSample) return target === 'trash' ? null : { el: t, target };
    if (dragIds) {
      if (target === 'trash') return S.view === 'trash' ? null : { el: t, target };
      if (dragIds.includes(target) || dragIds.some((id) => !st.canMove(id, target))) return null;
      if (dragIds.every((id) => st.get(id).parent === target)) return null;
    } else if (target === 'trash') return null;
    return { el: t, target };
  }
  function clearDropMarks() {
    $$('.drop-ok').forEach((n) => n.classList.remove('drop-ok'));
    document.body.classList.remove('ext-drag');
    $('#dropHint').classList.remove('show');
    clearTimeout(springTimer); springTarget = null;
  }
  document.addEventListener('dragover', (e) => {
    const ext = isExternal(e);
    if (!dragIds && !dragSample && !ext) return;
    const t = dropTargetFor(e);
    $$('.drop-ok').forEach((n) => n !== (t && t.el) && n.classList.remove('drop-ok'));
    if (ext) {
      e.preventDefault();
      const target = t ? t.target : S.view === 'files' ? S.folder : 'root';
      document.body.classList.add('ext-drag');
      const hint = $('#dropHint');
      hint.innerHTML = `${I('upload')}<span>Drop to upload to <b>${esc(st.get(target).name)}</b></span>`;
      hint.classList.add('show');
      e.dataTransfer.dropEffect = 'copy';
    }
    if (!t) { if (dragIds || dragSample) e.dataTransfer.dropEffect = 'none'; clearTimeout(springTimer); springTarget = null; return; }
    e.preventDefault();
    if (dragIds) e.dataTransfer.dropEffect = e.altKey ? 'copy' : 'move';
    if (dragSample) e.dataTransfer.dropEffect = 'copy';
    t.el.classList.add('drop-ok');
    // spring-loaded folders: hover over a folder to open it
    if (springTarget !== t.target) {
      clearTimeout(springTimer); springTarget = t.target;
      if (t.target !== 'trash' && t.el.classList.contains('item')) {
        springTimer = setTimeout(() => { if (springTarget === t.target) goFolder(t.target); }, 1100);
      }
    }
  });
  document.addEventListener('dragleave', (e) => {
    if (!e.relatedTarget) { if (!dragIds) clearDropMarks(); }
  });
  document.addEventListener('drop', async (e) => {
    const t = dropTargetFor(e);
    if (dragSample) {
      e.preventDefault();
      const s = dragSample; dragSample = null; clearDropMarks();
      if (t) addSamples([s], { target: t.target });
      return;
    }
    if (dragIds) {
      e.preventDefault();
      const ids = dragIds;
      clearDropMarks();
      if (!t) return;
      if (t.target === 'trash') trash(ids);
      else if (e.altKey) copyTo(ids, t.target);
      else moveTo(ids, t.target);
      return;
    }
    if (!isExternal(e)) return;
    e.preventDefault();
    const target = t ? t.target : S.view === 'files' ? S.folder : 'root';
    clearDropMarks();
    const entries = await collectDropped(e.dataTransfer);
    if (entries.length) upload(entries, target);
  });
  async function collectDropped(dt) {
    const out = [];
    const items = [...(dt.items || [])].filter((i) => i.kind === 'file');
    const entries = items.map((i) => i.webkitGetAsEntry && i.webkitGetAsEntry()).filter(Boolean);
    if (!entries.length) return [...dt.files].map((f) => ({ file: f, path: '' }));
    const readAll = (reader) => new Promise((res) => { const all = []; const step = () => reader.readEntries((b) => { if (!b.length) res(all); else { all.push(...b); step(); } }, () => res(all)); step(); });
    const walk = async (entry, path) => {
      if (entry.isFile) await new Promise((res) => entry.file((f) => { out.push({ file: f, path }); res(); }, res));
      else if (entry.isDirectory) {
        out.push({ dir: true, path: path ? `${path}/${entry.name}` : entry.name });
        for (const ch of await readAll(entry.createReader())) await walk(ch, path ? `${path}/${entry.name}` : entry.name);
      }
    };
    for (const en of entries) await walk(en, '');
    return out;
  }

  /* ======================================================================
     Uploads (simulated transfer — files stay in this browser session)
     ====================================================================== */
  const uploads = [];
  let upTimer = null, trayCollapsed = false;
  function ensureFolderPath(target, path, created) {
    let parent = target;
    for (const seg of path.split('/').filter(Boolean)) {
      let f = st.children(parent).find((c) => c.type === 'folder' && c.name === seg);
      if (!f) { f = st.create({ name: seg, type: 'folder', parent }); st.log(f, 'You uploaded this folder'); created.push(f.id); }
      parent = f.id;
    }
    return parent;
  }
  function upload(entries, target) {
    if (!entries.length) return;
    st.checkpoint('upload');
    const created = [], topLevel = new Set();
    for (const en of entries) {
      if (en.dir) { const id = ensureFolderPath(target, en.path, created); if (!en.path.includes('/')) topLevel.add(id); continue; }
      const parent = en.path ? ensureFolderPath(target, en.path, created) : target;
      if (en.path) topLevel.add(ensureFolderPath(target, en.path.split('/')[0], created));
      const f = en.file;
      const it = st.create({ name: f.name || 'Untitled', type: 'file', parent, size: f.size, uploaded: true, progress: 0 });
      st.log(it, 'You uploaded this file');
      st.blobs.set(it.id, { url: URL.createObjectURL(f), file: f });
      if (!en.path) topLevel.add(it.id);
      if (it.kind === 'audio') A.analyze(f).then((r) => { it.peaks = r.peaks; it.duration = r.duration; st.save(); softRefresh(); }).catch(() => {});
      if ((it.kind === 'text' || it.kind === 'code') && f.size < 512 * 1024) f.text().then((t) => { it.content = t; st.save(); softRefresh(); });
      uploads.push({ id: it.id, name: it.name, size: f.size, target: parent, done: 0, rate: 4e6 + Math.random() * 10e6, status: 'queued' });
    }
    trayCollapsed = false;
    if (S.view === 'files' && S.folder === target) { S.sel = new Set(topLevel); S.focus = S.anchor = [...topLevel].pop() || null; }
    render(); renderTray();
    if (!upTimer) upTimer = setInterval(tickUploads, 100);
  }
  function tickUploads() {
    const active = uploads.filter((u) => u.status === 'uploading');
    for (const u of uploads) { if (active.length >= 3) break; if (u.status === 'queued') { u.status = 'uploading'; active.push(u); } }
    for (const u of active) {
      const it = st.get(u.id);
      if (!it) { u.status = 'cancelled'; continue; }
      const step = Math.min(Math.max(u.rate * 0.1, u.size * 0.04), Math.max(u.size * 0.5, 1));
      u.done = Math.min(u.size, u.done + step);
      it.progress = u.size ? u.done / u.size : 1;
      if (it.progress >= 1) { delete it.progress; u.status = 'done'; st.save(); }
    }
    if (!uploads.some((u) => u.status === 'uploading' || u.status === 'queued')) {
      clearInterval(upTimer); upTimer = null;
      const n = uploads.filter((u) => u.status === 'done').length;
      if (n) toast(`${n} upload${n === 1 ? '' : 's'} complete`, { icon: 'check' });
    }
    softRefresh(); renderTray();
  }
  function softRefresh() { // update progress bars without killing interactions
    for (const it of current) {
      const el = itemEl(it.id); if (!el) continue;
      const bar = el.querySelector('.up-prog i');
      if (it.progress != null && bar) bar.style.width = Math.round(it.progress * 100) + '%';
      else if (it.progress == null && el.classList.contains('uploading')) {
        el.classList.remove('uploading'); const p = el.querySelector('.up-prog'); p && p.remove();
      }
      if (it.kind === 'audio' && el.querySelector('.wave-missing') && it.peaks) { if (!S.renaming) { renderContent(); return; } }
    }
    renderSidebar();
  }
  function renderTray() {
    let tray = $('#tray');
    const live = uploads.filter((u) => u.status !== 'cancelled');
    if (!live.length) { tray && tray.remove(); return; }
    if (!tray) { tray = document.createElement('div'); tray.id = 'tray'; tray.className = 'tray'; $('#layer').appendChild(tray); }
    const left = live.filter((u) => u.status !== 'done').length;
    const total = live.reduce((s, u) => s + u.size, 0), done = live.reduce((s, u) => s + u.done, 0);
    tray.classList.toggle('collapsed', trayCollapsed);
    tray.innerHTML = `
      <div class="tray-h">
        <div class="tray-ring" style="--p:${total ? done / total : 1}">${left ? '' : I('check')}</div>
        <b>${left ? `Uploading ${live.length - left + 1 > live.length ? live.length : live.length - left + 1} of ${live.length}` : `${live.length} upload${live.length === 1 ? '' : 's'} complete`}</b>
        <button class="icon-btn sm" data-tray="toggle" aria-label="${trayCollapsed ? 'Expand' : 'Collapse'} uploads">${I(trayCollapsed ? 'chevU' : 'chevD')}</button>
        <button class="icon-btn sm" data-tray="close" aria-label="${left ? 'Cancel all uploads' : 'Close'}">${I('x')}</button>
      </div>
      <div class="tray-list">${live.slice().reverse().map((u) => {
        const it = st.get(u.id);
        return `<div class="tray-row${u.status === 'done' ? ' done' : ''}" data-up="${u.id}">
          ${it ? fileIcon(it, 'sm') : ''}<div class="tr-main"><span class="tr-name">${esc(u.name)}</span>
          <span class="tr-sub">${u.status === 'done' ? `Uploaded to ${esc(st.get(u.target) ? st.get(u.target).name : 'Home')}` : u.status === 'queued' ? 'Waiting…' : `${EF.fmtSize(u.done)} of ${EF.fmtSize(u.size)}`}</span>
          ${u.status !== 'done' ? `<span class="tr-bar"><i style="width:${(u.size ? u.done / u.size : 0) * 100}%"></i></span>` : ''}</div>
          ${u.status === 'done' ? `<span class="tr-ok">${I('check')}</span>` : `<button class="icon-btn sm" data-tray="cancel" aria-label="Cancel upload">${I('x')}</button>`}
        </div>`;
      }).join('')}</div>`;
  }
  document.addEventListener('click', (e) => {
    const b = e.target.closest('#tray [data-tray]');
    const row = e.target.closest('#tray .tray-row.done');
    if (b) {
      const a = b.dataset.tray;
      if (a === 'toggle') { trayCollapsed = !trayCollapsed; renderTray(); }
      if (a === 'close') {
        for (const u of uploads) if (u.status !== 'done') { st.purge([u.id]); u.status = 'cancelled'; }
        uploads.length = 0; renderTray(); render();
      }
      if (a === 'cancel') {
        const id = b.closest('[data-up]').dataset.up, u = uploads.find((x) => x.id === id);
        if (u) { u.status = 'cancelled'; st.purge([id]); toast(`Cancelled ${u.name}`); render(); renderTray(); }
      }
    } else if (row) reveal(row.dataset.up);
  });
  function pickFiles(folder) {
    const inp = $(folder ? '#folderInput' : '#fileInput');
    inp.value = '';
    inp.onchange = () => {
      const target = S.view === 'files' ? S.folder : 'root';
      const entries = [...inp.files].map((f) => ({ file: f, path: (f.webkitRelativePath || '').split('/').slice(0, -1).join('/') }));
      if (S.view !== 'files') goFolder('root');
      upload(entries, target);
    };
    inp.click();
  }

  /* ======================================================================
     Actions
     ====================================================================== */
  const names = (ids) => (ids.length === 1 ? `“${st.get(ids[0]).name}”` : `${ids.length} items`);
  function undo() {
    const label = st.undo();
    if (!label) { toast('Nothing to undo'); return; }
    S.sel = new Set([...S.sel].filter((id) => st.get(id)));
    if (S.view === 'files' && (!st.get(S.folder) || st.isHidden(S.folder))) S.folder = 'root';
    render();
    toast(`Undid ${label}`, { icon: 'undo' });
  }
  const undoAction = { label: 'Undo', fn: undo };

  function openItem(id) {
    const it = st.get(id); if (!it || it.progress != null) return;
    if (S.view === 'trash') { toast('Restore this item to open it', { action: { label: 'Restore', fn: () => restore([id]) } }); return; }
    if (it.type === 'folder') goFolder(id);
    else openPreview(id);
  }
  function newFolder() {
    if (S.view !== 'files') goFolder('root');
    st.checkpoint('new folder');
    const f = st.create({ name: 'Untitled folder', type: 'folder', parent: S.folder });
    st.log(f, 'You created this folder');
    expanded.add(S.folder);
    if (S.kind !== 'all' && S.kind !== 'folder') S.kind = 'all';
    selectOnly(f.id); S.renaming = f.id;
    render();
  }
  function startRename(id) {
    if (!id || S.view === 'trash') return;
    S.renaming = id; selectOnly(id); renderContent(); renderToolbar();
  }
  function commitRename(value, cancel) {
    const id = S.renaming; if (!id) return;
    S.renaming = null;
    const it = st.get(id);
    const v = value.trim();
    if (!cancel && it && v && v !== it.name) {
      if (/[\/\\]/.test(v)) toast('Names can’t contain / or \\', { icon: 'info' });
      else if (st.nameTaken(it.parent, v, id)) toast(`There’s already something called “${v}” here`, { icon: 'info' });
      else { st.checkpoint('rename'); st.rename(id, v); toast(`Renamed to “${v}”`, { action: undoAction }); }
    }
    render();
    content.focus({ preventScroll: true });
  }
  content.addEventListener('keydown', (e) => {
    if (!e.target.matches('input.rename')) return;
    e.stopPropagation();
    if (e.key === 'Enter') commitRename(e.target.value);
    if (e.key === 'Escape') commitRename('', true);
  });
  content.addEventListener('focusout', (e) => {
    if (e.target.matches('input.rename') && S.renaming) commitRename(e.target.value);
  });

  function trash(ids) {
    ids = ids.filter((id) => id !== 'root' && st.get(id)); if (!ids.length) return;
    const label = names(ids);
    st.checkpoint('delete');
    if (ids.includes(P.id) || ids.some((id) => P.id && st.isAncestor(id, P.id))) P.stop();
    st.trash(ids);
    ids.forEach((id) => S.sel.delete(id));
    if (S.view === 'files' && st.isHidden(S.folder)) S.folder = 'root';
    render();
    toast(`Moved ${label} to Deleted files`, { icon: 'trash', action: undoAction });
  }
  function restore(ids) {
    st.checkpoint('restore');
    const out = st.restore(ids);
    S.sel.clear(); render();
    toast(`Restored ${out.length === 1 ? `“${out[0].name}”` : `${out.length} items`}`, { icon: 'restore', action: { label: 'Show', fn: () => reveal(out[0].id) } });
  }
  async function purge(ids) {
    const ok = await confirmDialog({ title: `Delete ${names(ids)} forever?`, text: 'This can’t be undone. Anyone you shared with will lose access too.', ok: 'Delete forever', danger: true });
    if (!ok) return;
    st.purge(ids); S.sel.clear(); render();
    toast(`Permanently deleted ${ids.length === 1 ? '1 item' : ids.length + ' items'}`);
  }
  async function emptyTrash() {
    const all = st.trashed().map((i) => i.id);
    const ok = await confirmDialog({ title: 'Empty Deleted files?', text: `${all.length} item${all.length === 1 ? '' : 's'} will be removed for good. This can’t be undone.`, ok: 'Empty', danger: true });
    if (!ok) return;
    st.purge(all); S.sel.clear(); render(); toast('Deleted files emptied');
  }
  function moveTo(ids, target) {
    const bad = ids.find((id) => !st.canMove(id, target));
    if (bad) { toast(`Can’t move “${st.get(bad).name}” into itself`, { icon: 'info' }); return; }
    st.checkpoint('move');
    const moved = st.move(ids, target);
    if (!moved.length) return;
    S.sel = new Set([...S.sel].filter((id) => !moved.find((m) => m.id === id) || S.view !== 'files' || S.folder === target));
    expanded.add(target);
    render();
    toast(`Moved ${moved.length === 1 ? `“${moved[0].name}”` : `${moved.length} items`} to ${st.get(target).name}`, { icon: 'move', action: undoAction, action2: { label: 'Go', fn: () => goFolder(target, { select: moved.map((m) => m.id) }) } });
  }
  function copyTo(ids, target) {
    const bad = ids.find((id) => st.get(id).type === 'folder' && st.isAncestor(id, target));
    if (bad) { toast(`Can’t copy “${st.get(bad).name}” into itself`, { icon: 'info' }); return; }
    st.checkpoint('copy');
    const out = st.copy(ids, target, false);
    render();
    toast(`Copied ${out.length === 1 ? `“${out[0].name}”` : `${out.length} items`} to ${st.get(target).name}`, { icon: 'copy', action: undoAction });
  }
  function duplicate(ids) {
    st.checkpoint('duplicate');
    const out = [];
    for (const id of ids) out.push(...st.copy([id], st.get(id).parent, true));
    if (S.view === 'files') { S.sel = new Set(out.map((o) => o.id)); S.focus = out[out.length - 1].id; }
    render();
    toast(`Duplicated ${names(ids)}`, { icon: 'duplicate', action: undoAction });
  }
  function toggleStar(ids) {
    const on = !ids.every((id) => st.get(id).starred);
    st.checkpoint(on ? 'star' : 'unstar');
    st.setStar(ids, on);
    render();
    toast(on ? `Starred ${names(ids)}` : `Removed ${names(ids)} from Starred`, { icon: on ? 'starFill' : 'star' });
  }
  function setClip(mode, ids) {
    S.clip = { mode, ids: ids.slice() };
    renderContent();
    toast(`${mode === 'cut' ? 'Cut' : 'Copied'} ${names(ids)} — paste with ${MOD}V`, { icon: mode === 'cut' ? 'cut' : 'copy' });
  }
  function paste() {
    if (!S.clip) return;
    const target = S.view === 'files' ? S.folder : 'root';
    const ids = S.clip.ids.filter((id) => st.get(id) && !st.isHidden(id));
    if (!ids.length) { S.clip = null; return; }
    if (S.clip.mode === 'cut') { moveTo(ids, target); S.clip = null; renderContent(); }
    else copyTo(ids, target);
  }
  function shareLink(it) {
    if (!it.link) { st.checkpoint('create link'); it.link = { id: EF.uid().slice(0, 6), access: 'view' }; st.log(it, 'You created a share link'); st.save(); }
    return `https://evenflow.app/s/${it.link.id}/${encodeURIComponent(it.name)}`;
  }
  async function copyText(text) {
    try { await navigator.clipboard.writeText(text); return true; }
    catch { const t = document.createElement('textarea'); t.value = text; document.body.appendChild(t); t.select(); const ok = document.execCommand('copy'); t.remove(); return ok; }
  }
  async function copyLinks(ids) {
    const links = ids.map((id) => shareLink(st.get(id)));
    await copyText(links.join('\n'));
    render();
    toast(ids.length === 1 ? 'Link copied — anyone with it can view' : `${ids.length} links copied`, { icon: 'link' });
  }
  function download(ids) {
    const items = ids.map((id) => st.get(id)).filter(Boolean);
    if (items.length > 1 || items[0].type === 'folder') {
      const name = items.length > 1 ? 'Evenflow download.zip' : `${items[0].name}.zip`;
      toast(`Zipping “${name}”… (prototype — nothing is stored yet, so no file is made)`, { icon: 'archive' });
      return;
    }
    const it = items[0];
    const blob = st.blobs.get(it.id);
    let url, revoke = false;
    if (blob) url = blob.url;
    else if (it.kind === 'audio' && !it.uploaded) { url = URL.createObjectURL(A.wav(it)); revoke = true; }
    else if (it.content) { url = URL.createObjectURL(new Blob([it.content], { type: 'text/plain' })); revoke = true; }
    if (!url) { toast(`“${it.name}” has no stored bytes in this prototype`, { icon: 'info' }); return; }
    const a = document.createElement('a');
    a.href = url; a.download = it.kind === 'audio' && !blob && !/\.wav$/i.test(it.name) ? it.name.replace(/\.[^.]+$/, '') + '.wav' : it.name;
    document.body.appendChild(a); a.click(); a.remove();
    if (revoke) setTimeout(() => URL.revokeObjectURL(url), 4000);
    toast(`Downloading “${it.name}”`, { icon: 'download' });
  }
  function setSort(key, fromHeader) {
    if (prefs.sort.key === key && fromHeader) prefs.sort.dir *= -1;
    else { prefs.sort.key = key; prefs.sort.dir = key === 'modified' || key === 'size' ? -1 : 1; }
    savePrefs(); renderContent(); renderToolbar();
  }
  function setLayout(l) { prefs.layout = l; savePrefs(); renderContent(); renderToolbar(); }
  function toggleDetails(on = !prefs.details) { prefs.details = on; savePrefs(); renderContent(); renderToolbar(); renderDetails(); }
  function setTheme(t) { prefs.theme = t; savePrefs(); document.documentElement.dataset.theme = t; $('#themeBtn').innerHTML = I(t === 'dark' ? 'sun' : 'moon'); }

  /* ======================================================================
     Menus
     ====================================================================== */
  function itemMenu(ids) {
    const items = ids.map((id) => st.get(id)).filter(Boolean);
    if (!items.length) return [];
    const one = items.length === 1 ? items[0] : null;
    if (S.view === 'trash') return [
      { label: 'Restore', icon: 'restore', fn: () => restore(ids) },
      '-',
      { label: 'Delete forever', icon: 'trash', danger: true, fn: () => purge(ids) },
    ];
    const allStar = items.every((i) => i.starred);
    return [
      one && { label: one.type === 'folder' ? 'Open' : 'Preview', icon: one.type === 'folder' ? 'open' : 'eye', kbd: one.type === 'folder' ? '↵' : 'Space', fn: () => openItem(one.id) },
      one && one.kind === 'audio' && P.canPlay(one) && { label: P.id === one.id && P.playing ? 'Pause' : 'Play', icon: P.id === one.id && P.playing ? 'pause' : 'play', fn: () => P.toggle(one) },
      one && { label: 'Share…', icon: 'share', fn: () => openShare(one.id) },
      { label: one ? 'Copy link' : 'Copy links', icon: 'link', fn: () => copyLinks(ids) },
      '-',
      { label: 'Download', icon: 'download', fn: () => download(ids) },
      one && { label: 'Rename', icon: 'edit', kbd: 'F2', fn: () => startRename(one.id) },
      { label: 'Move to…', icon: 'move', fn: () => openPicker('move', ids) },
      { label: 'Copy to…', icon: 'copy', fn: () => openPicker('copy', ids) },
      { label: 'Duplicate', icon: 'duplicate', kbd: `${MOD}D`, fn: () => duplicate(ids) },
      { label: 'Cut', icon: 'cut', kbd: `${MOD}X`, fn: () => setClip('cut', ids) },
      '-',
      { label: allStar ? 'Unstar' : 'Star', icon: allStar ? 'starFill' : 'star', kbd: 'S', fn: () => toggleStar(ids) },
      { label: 'Details', icon: 'info', kbd: 'I', fn: () => toggleDetails(true) },
      S.view !== 'files' && one && { label: 'Show in folder', icon: 'folder', fn: () => reveal(one.id) },
      '-',
      { label: 'Delete', icon: 'trash', danger: true, kbd: isMac ? '⌘⌫' : 'Del', fn: () => trash(ids) },
    ].filter(Boolean);
  }
  function backgroundMenu() {
    if (S.view === 'trash') return [{ label: 'Empty Deleted files', icon: 'trash', danger: true, disabled: !st.trashed().length, fn: emptyTrash }];
    return [
      { label: 'New folder', icon: 'folderPlus', kbd: `${MOD}⇧N`, fn: newFolder },
      { label: 'Upload files', icon: 'upload', kbd: `${MOD}U`, fn: () => pickFiles(false) },
      { label: 'Upload folder', icon: 'folderUp', fn: () => pickFiles(true) },
      S.clip && { label: `Paste ${S.clip.ids.length === 1 ? 'item' : S.clip.ids.length + ' items'}`, icon: 'paste', kbd: `${MOD}V`, fn: paste },
      '-',
      { label: 'Select all', icon: 'select', kbd: `${MOD}A`, disabled: !current.length, fn: () => { current.forEach((i) => S.sel.add(i.id)); selChanged(); } },
      { label: prefs.layout === 'grid' ? 'View as list' : 'View as grid', icon: prefs.layout === 'grid' ? 'list' : 'grid', kbd: 'V', fn: () => setLayout(prefs.layout === 'grid' ? 'list' : 'grid') },
      { label: 'Sort by…', icon: 'sort', sub: sortMenu() },
    ].filter(Boolean);
  }
  function sortMenu() {
    return [
      ...SORTS.map(([k, l]) => ({ label: l, check: prefs.sort.key === k, fn: () => setSort(k) })),
      '-',
      { label: 'Ascending', check: prefs.sort.dir > 0, fn: () => { prefs.sort.dir = 1; savePrefs(); renderContent(); renderToolbar(); } },
      { label: 'Descending', check: prefs.sort.dir < 0, fn: () => { prefs.sort.dir = -1; savePrefs(); renderContent(); renderToolbar(); } },
    ];
  }

  let menuEl = null, menuClose = null;
  function closeMenu() { if (menuEl) { menuEl.remove(); menuEl = null; const c = menuClose; menuClose = null; c && c(); } }
  function showMenu(x, y, items, { align = 'left', onClose, sub = false, parent = null } = {}) {
    if (!sub) closeMenu();
    const m = document.createElement('div');
    m.className = 'menu' + (sub ? ' sub' : '');
    m.setAttribute('role', 'menu');
    m.innerHTML = items.map((it, i) => it === '-' ? '<div class="m-sep" role="separator"></div>'
      : it.header ? `<div class="m-head">${it.header}</div>`
      : `<button class="m-item${it.danger ? ' danger' : ''}" role="menuitem" data-i="${i}" ${it.disabled ? 'disabled' : ''}>
          <span class="m-ico">${it.check !== undefined ? (it.check ? I('check') : '') : it.icon ? I(it.icon) : ''}</span>
          <span class="m-label">${esc(it.label)}</span>${it.kbd ? `<kbd>${it.kbd}</kbd>` : ''}${it.sub ? I('chevR', 'm-sub') : ''}</button>`).join('');
    $('#layer').appendChild(m);
    const r = m.getBoundingClientRect();
    let left = align === 'right' ? x - r.width : x;
    left = Math.max(8, Math.min(left, innerWidth - r.width - 8));
    let top = y; if (top + r.height > innerHeight - 8) top = Math.max(8, y - r.height);
    Object.assign(m.style, { left: left + 'px', top: top + 'px' });
    const btns = $$('.m-item:not([disabled])', m);
    const focusAt = (i) => btns[(i + btns.length) % btns.length] && btns[(i + btns.length) % btns.length].focus();
    let subMenu = null;
    const openSub = (btn) => {
      const it = items[+btn.dataset.i];
      if (subMenu) { subMenu.remove(); subMenu = null; }
      if (!it || !it.sub) return;
      const br = btn.getBoundingClientRect();
      subMenu = showMenu(br.right - 2, br.top - 5, it.sub, { sub: true, parent: m });
    };
    m.addEventListener('click', (e) => {
      const b = e.target.closest('.m-item'); if (!b) return;
      const it = items[+b.dataset.i];
      if (it.sub) { openSub(b); return; }
      closeMenu(); it.fn && it.fn();
    });
    m.addEventListener('mouseover', (e) => { const b = e.target.closest('.m-item'); if (b && !b.disabled) { b.focus({ preventScroll: true }); if (!sub) openSub(b); } });
    m.addEventListener('keydown', (e) => {
      const i = btns.indexOf(document.activeElement);
      if (e.key === 'ArrowDown') { e.preventDefault(); focusAt(i + 1); }
      else if (e.key === 'ArrowUp') { e.preventDefault(); focusAt(i - 1); }
      else if (e.key === 'ArrowRight' && !sub) { const b = btns[i]; if (b) { openSub(b); subMenu && subMenu.querySelector('.m-item').focus(); } }
      else if (e.key === 'ArrowLeft' && sub) { m.remove(); parent && parent.querySelector('.m-item:focus, .m-item') && parent.querySelector('.m-item').focus(); }
      else if (e.key === 'Escape') { e.stopPropagation(); closeMenu(); }
      else if (e.key === 'Tab') e.preventDefault();
    });
    if (sub) { if (parent) parent._sub = m; return m; }
    menuEl = m; menuClose = () => { onClose && onClose(); };
    m._removeSub = () => subMenu && subMenu.remove();
    const oldRemove = m.remove.bind(m);
    m.remove = () => { subMenu && subMenu.remove(); oldRemove(); };
    requestAnimationFrame(() => focusAt(0));
    return m;
  }
  document.addEventListener('mousedown', (e) => { if (menuEl && !e.target.closest('.menu')) closeMenu(); }, true);
  window.addEventListener('resize', closeMenu);
  content.addEventListener('scroll', closeMenu);

  /* ======================================================================
     Modals, confirm, toasts
     ====================================================================== */
  const modals = [];
  function openModal({ title, body, foot = '', cls = '', onMount, onClose, label }) {
    closeMenu();
    const wrap = document.createElement('div');
    wrap.className = 'modal-wrap';
    wrap.innerHTML = `<div class="modal ${cls}" role="dialog" aria-modal="true" aria-label="${esc(label || title || 'Dialog')}">
      ${title !== undefined ? `<div class="modal-h"><h2>${title}</h2><button class="icon-btn sm" data-close aria-label="Close">${I('x')}</button></div>` : ''}
      <div class="modal-b">${body}</div>${foot ? `<div class="modal-f">${foot}</div>` : ''}</div>`;
    $('#layer').appendChild(wrap);
    const prevFocus = document.activeElement;
    const api = {
      el: wrap.firstElementChild,
      close(v) {
        if (!wrap.isConnected) return;
        wrap.classList.add('out');
        setTimeout(() => wrap.remove(), 140);
        modals.splice(modals.indexOf(api), 1);
        onClose && onClose(v);
        prevFocus && prevFocus.focus && prevFocus.focus({ preventScroll: true });
      },
    };
    wrap.addEventListener('mousedown', (e) => { if (e.target === wrap) api.close(); });
    wrap.addEventListener('click', (e) => { if (e.target.closest('[data-close]')) api.close(); });
    wrap.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') { e.stopPropagation(); api.close(); }
      if (e.key === 'Tab') { // keep focus inside
        const f = $$('button:not([disabled]), input, select, textarea, [tabindex="0"]', api.el).filter((n) => n.offsetParent);
        if (!f.length) return;
        if (e.shiftKey && document.activeElement === f[0]) { e.preventDefault(); f[f.length - 1].focus(); }
        else if (!e.shiftKey && document.activeElement === f[f.length - 1]) { e.preventDefault(); f[0].focus(); }
      }
    });
    modals.push(api);
    onMount && onMount(api);
    if (!api.el.contains(document.activeElement)) (api.el.querySelector('[autofocus]') || api.el.querySelector('input, button.primary, button')).focus();
    return api;
  }
  function confirmDialog({ title, text, ok = 'OK', danger }) {
    return new Promise((res) => {
      let v = false;
      openModal({
        title, cls: 'confirm', body: `<p>${text}</p>`,
        foot: `<button class="btn ghost" data-close>Cancel</button><button class="btn ${danger ? 'danger' : 'primary'}" data-ok autofocus>${ok}</button>`,
        onMount: (m) => m.el.querySelector('[data-ok]').addEventListener('click', () => { v = true; m.close(); }),
        onClose: () => res(v),
      });
    });
  }
  function toast(msg, { icon, action, action2, timeout = 5200 } = {}) {
    let box = $('#toasts');
    if (!box) { box = document.createElement('div'); box.id = 'toasts'; box.className = 'toasts'; box.setAttribute('aria-live', 'polite'); $('#layer').appendChild(box); }
    const t = document.createElement('div');
    t.className = 'toast';
    t.innerHTML = `${icon ? I(icon) : ''}<span>${esc(msg)}</span>${action ? `<button data-t="a">${action.label}</button>` : ''}${action2 ? `<button data-t="b">${action2.label}</button>` : ''}<button class="t-x" data-t="x" aria-label="Dismiss">${I('x')}</button>`;
    box.appendChild(t);
    while (box.children.length > 3) box.firstElementChild.remove();
    const kill = () => { t.classList.add('out'); setTimeout(() => t.remove(), 180); };
    let timer = setTimeout(kill, timeout);
    t.addEventListener('mouseenter', () => clearTimeout(timer));
    t.addEventListener('mouseleave', () => (timer = setTimeout(kill, 2200)));
    t.addEventListener('click', (e) => {
      const b = e.target.closest('[data-t]'); if (!b) return;
      if (b.dataset.t === 'a') action.fn(); if (b.dataset.t === 'b') action2.fn();
      kill();
    });
  }

  /* ---------- Share dialog ---------- */
  const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
  function openShare(id) {
    const it = st.get(id); if (!it) return;
    let chips = [];
    const people = () => `
      <div class="person"><span class="av" style="--c:${avatarColor('you')}">YS</span><div><b>You</b><small>Your Studio</small></div><span class="role-fixed">Owner</span></div>
      ${(it.shared || []).map((p, i) => `<div class="person"><span class="av" style="--c:${avatarColor(p.email)}">${initials(p.name || p.email)}</span>
        <div><b>${esc(p.name || p.email.split('@')[0])}</b><small>${esc(p.email)}</small></div>
        <select data-role="${i}" aria-label="Access for ${esc(p.email)}"><option value="edit" ${p.role === 'edit' ? 'selected' : ''}>Can edit</option><option value="view" ${p.role === 'view' ? 'selected' : ''}>Can view</option><option value="remove">Remove</option></select></div>`).join('')}`;
    const linkRow = () => `
      <div class="link-ico ${it.link ? 'on' : ''}">${I(it.link ? 'globe' : 'lock')}</div>
      <div class="link-txt"><select id="linkAccess" aria-label="Link access">
        <option value="off" ${!it.link ? 'selected' : ''}>Only people invited</option>
        <option value="view" ${it.link && it.link.access === 'view' ? 'selected' : ''}>Anyone with the link can view</option>
        <option value="edit" ${it.link && it.link.access === 'edit' ? 'selected' : ''}>Anyone with the link can edit</option></select>
        <small>${it.link ? `evenflow.app/s/${it.link.id}` : 'Create a link to share outside your team'}</small></div>
      <button class="btn ghost sm" id="copyLink">${I('link')}<span>${it.link ? 'Copy link' : 'Create link'}</span></button>`;
    openModal({
      title: `Share “${esc(it.name)}”`, cls: 'share', label: `Share ${it.name}`,
      body: `
        <div class="share-add">
          <div class="chips-input" id="chipsIn"><input id="emailIn" placeholder="Add people by email" autocomplete="off" aria-label="Email addresses"></div>
          <select id="newRole" aria-label="Access"><option value="edit">Can edit</option><option value="view">Can view</option></select>
        </div>
        <div class="contacts" id="contacts"></div>
        <textarea id="shareMsg" rows="2" placeholder="Add a message (optional)" hidden></textarea>
        <h3 class="share-h">Who has access</h3>
        <div class="people" id="people">${people()}</div>
        <h3 class="share-h">Link</h3>
        <div class="link-row" id="linkRow">${linkRow()}</div>`,
      foot: `<span class="foot-note">${I('lock')} Prototype — no one is actually emailed</span><button class="btn ghost" data-close>Done</button><button class="btn primary" id="sendShare" disabled>Share</button>`,
      onMount(m) {
        const inp = m.el.querySelector('#emailIn'), box = m.el.querySelector('#chipsIn'), send = m.el.querySelector('#sendShare');
        const drawChips = () => {
          $$('.echip', box).forEach((c) => c.remove());
          chips.forEach((c, i) => inp.insertAdjacentHTML('beforebegin', `<span class="echip${EMAIL.test(c) ? '' : ' bad'}">${esc(c)}<button data-chip-x="${i}" aria-label="Remove ${esc(c)}">${I('x')}</button></span>`));
          send.disabled = !chips.length || chips.some((c) => !EMAIL.test(c));
          m.el.querySelector('#shareMsg').hidden = !chips.length;
        };
        const suggest = () => {
          const q = inp.value.trim().toLowerCase();
          const list = st.PEOPLE.filter((p) => !chips.includes(p.email) && !(it.shared || []).some((s) => s.email === p.email) && (!q || p.name.toLowerCase().includes(q) || p.email.includes(q)));
          m.el.querySelector('#contacts').innerHTML = q || document.activeElement === inp ? list.slice(0, 4).map((p) => `<button class="contact" data-email="${p.email}"><span class="av" style="--c:${avatarColor(p.email)}">${initials(p.name)}</span><b>${esc(p.name)}</b><small>${esc(p.email)}</small></button>`).join('') : '';
        };
        const addChip = (v) => { v = v.trim().replace(/[,;]$/, ''); if (v && !chips.includes(v)) chips.push(v); inp.value = ''; drawChips(); suggest(); };
        inp.addEventListener('keydown', (e) => {
          if ((e.key === 'Enter' || e.key === ',' || e.key === ';' || e.key === 'Tab') && inp.value.trim()) { e.preventDefault(); addChip(inp.value); }
          else if (e.key === 'Enter' && !inp.value && !send.disabled) send.click();
          else if (e.key === 'Backspace' && !inp.value && chips.length) { chips.pop(); drawChips(); }
        });
        inp.addEventListener('input', suggest);
        inp.addEventListener('focus', suggest);
        inp.addEventListener('paste', (e) => { const t = e.clipboardData.getData('text'); if (/[,;\s]/.test(t.trim())) { e.preventDefault(); t.split(/[,;\s]+/).forEach((v) => v && addChip(v)); } });
        box.addEventListener('click', (e) => { const x = e.target.closest('[data-chip-x]'); if (x) { chips.splice(+x.dataset.chipX, 1); drawChips(); } inp.focus(); });
        m.el.querySelector('#contacts').addEventListener('click', (e) => { const c = e.target.closest('[data-email]'); if (c) { addChip(c.dataset.email); inp.focus(); } });
        send.addEventListener('click', () => {
          st.checkpoint('share');
          const role = m.el.querySelector('#newRole').value;
          it.shared = it.shared || [];
          for (const email of chips) {
            const known = st.PEOPLE.find((p) => p.email === email);
            it.shared.push({ name: known ? known.name : '', email, role });
          }
          st.log(it, `You shared with ${chips.length === 1 ? chips[0] : chips.length + ' people'}`);
          st.save();
          toast(`Shared “${it.name}” with ${chips.length === 1 ? chips[0] : chips.length + ' people'}`, { icon: 'users', action: undoAction });
          chips = []; drawChips(); suggest();
          m.el.querySelector('#people').innerHTML = people();
          render();
        });
        m.el.querySelector('#people').addEventListener('change', (e) => {
          const s = e.target.closest('[data-role]'); if (!s) return;
          st.checkpoint('change access');
          const i = +s.dataset.role;
          if (s.value === 'remove') { const p = it.shared.splice(i, 1)[0]; st.log(it, `You removed ${p.name || p.email}`); toast(`Removed ${p.name || p.email}`, { action: undoAction }); }
          else it.shared[i].role = s.value;
          st.save(); m.el.querySelector('#people').innerHTML = people(); render();
        });
        const row = m.el.querySelector('#linkRow');
        row.addEventListener('change', (e) => {
          if (e.target.id !== 'linkAccess') return;
          st.checkpoint('link access');
          if (e.target.value === 'off') { it.link = null; st.log(it, 'You turned off the share link'); }
          else { shareLink(it); it.link.access = e.target.value; }
          st.save(); row.innerHTML = linkRow(); render();
        });
        row.addEventListener('click', async (e) => {
          if (!e.target.closest('#copyLink')) return;
          await copyText(shareLink(it)); st.save();
          row.innerHTML = linkRow(); render();
          const b = row.querySelector('#copyLink'); b.classList.add('copied'); b.querySelector('span').textContent = 'Copied!';
          toast('Link copied', { icon: 'link' });
        });
        inp.focus();
      },
    });
  }

  /* ---------- Move / copy picker ---------- */
  function openPicker(mode, ids) {
    ids = ids.filter((id) => st.get(id));
    if (!ids.length) return;
    const first = st.get(ids[0]);
    let chosen = S.view === 'files' ? S.folder : first.parent;
    const open = new Set(st.path(chosen).map((p) => p.id));
    const valid = (t) => mode === 'copy' ? ids.every((id) => st.get(id).type === 'file' || !st.isAncestor(id, t)) : ids.every((id) => st.canMove(id, t));
    const node = (id, depth) => {
      const f = st.get(id);
      const kids = st.children(id).filter((c) => c.type === 'folder').sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
      const isOpen = open.has(id) || id === 'root';
      const ok = valid(id);
      return `<div class="pk-node"><button class="pk-row${chosen === id ? ' on' : ''}${ok ? '' : ' no'}" data-pk="${id}" style="--d:${depth}" ${ok ? '' : 'aria-disabled="true"'}>
        <span class="caret${kids.length ? '' : ' none'}${isOpen ? ' open' : ''}" data-pk-caret="${id}">${kids.length && id !== 'root' ? I('chevR') : ''}</span>
        ${id === 'root' ? `<span class="pk-home">${I('home')}</span>` : folderIcon(f, 'sm')}<span>${esc(f.name)}</span></button>
        ${isOpen ? kids.map((k) => node(k.id, depth + 1)).join('') : ''}</div>`;
    };
    const what = ids.length === 1 ? `“${esc(first.name)}”` : `${ids.length} items`;
    openModal({
      title: `${mode === 'move' ? 'Move' : 'Copy'} ${what}`, cls: 'picker',
      body: `<div class="pk-tree" id="pkTree" tabindex="0"></div>`,
      foot: `<button class="btn ghost" id="pkNew">${I('folderPlus')}<span>New folder</span></button><span class="grow"></span><button class="btn ghost" data-close>Cancel</button><button class="btn primary" id="pkGo"></button>`,
      onMount(m) {
        const tree = m.el.querySelector('#pkTree'), goBtn = m.el.querySelector('#pkGo');
        const draw = () => {
          tree.innerHTML = node('root', 0);
          const same = mode === 'move' && ids.every((id) => st.get(id).parent === chosen);
          goBtn.disabled = !valid(chosen) || same;
          goBtn.textContent = same ? 'Already here' : `${mode === 'move' ? 'Move' : 'Copy'} to ${st.get(chosen).name}`;
          const on = tree.querySelector('.pk-row.on'); on && on.scrollIntoView({ block: 'nearest' });
        };
        tree.addEventListener('click', (e) => {
          const c = e.target.closest('[data-pk-caret]');
          if (c && c.dataset.pkCaret !== 'root') { const id = c.dataset.pkCaret; open.has(id) ? open.delete(id) : open.add(id); draw(); return; }
          const r = e.target.closest('[data-pk]');
          if (r && r.getAttribute('aria-disabled') !== 'true') { chosen = r.dataset.pk; open.add(chosen); draw(); }
        });
        tree.addEventListener('dblclick', (e) => { if (e.target.closest('[data-pk]') && !goBtn.disabled) goBtn.click(); });
        m.el.querySelector('#pkNew').addEventListener('click', () => {
          st.checkpoint('new folder');
          const f = st.create({ name: 'New folder', type: 'folder', parent: chosen });
          st.log(f, 'You created this folder');
          open.add(chosen); chosen = f.id; draw(); renderSidebar();
        });
        goBtn.addEventListener('click', () => { const t = chosen; m.close(); mode === 'move' ? moveTo(ids, t) : copyTo(ids, t); });
        draw();
        tree.focus();
      },
    });
  }

  /* ---------- Quick look / preview ---------- */
  let previewApi = null;
  function openPreview(id) {
    const files = current.filter((i) => i.type === 'file');
    let list = files.some((f) => f.id === id) ? files : [st.get(id)];
    let idx = list.findIndex((f) => f.id === id);
    if (previewApi) previewApi.close();
    const draw = (m) => {
      const it = list[idx];
      it.opened = Date.now(); st.save();
      m.el.innerHTML = `
        <div class="pv-top">
          ${fileIcon(it, 'sm')}<div class="pv-title"><b>${esc(it.name)}</b><small>${esc(st.pathText(it.id))} · ${EF.fmtSize(it.size)}${list.length > 1 ? ` · ${idx + 1} of ${list.length}` : ''}</small></div>
          <button class="btn ghost sm" data-pv="share">${I('share')}<span>Share</span></button>
          <button class="icon-btn sm" data-pv="download" aria-label="Download" title="Download">${I('download')}</button>
          <button class="icon-btn sm${it.starred ? ' star-on' : ''}" data-pv="star" aria-label="Star" title="Star">${I(it.starred ? 'starFill' : 'star')}</button>
          <button class="icon-btn sm" data-pv="more" aria-label="More">${I('more')}</button>
          <button class="icon-btn sm" data-close aria-label="Close preview">${I('x')}</button>
        </div>
        <div class="pv-body">
          ${list.length > 1 ? `<button class="pv-nav prev" data-pv="prev" aria-label="Previous file">${I('chevL')}</button><button class="pv-nav next" data-pv="next" aria-label="Next file">${I('chevR')}</button>` : ''}
          <div class="pv-stage">${previewBody(it)}</div>
        </div>`;
      if (it.kind === 'audio' && P.canPlay(it) && P.id !== it.id) P.play(it);
      wirePreviewWave(m);
    };
    previewApi = openModal({
      cls: 'preview', label: 'Preview', body: '',
      onMount(m) {
        draw(m);
        m.el.addEventListener('click', (e) => {
          const b = e.target.closest('[data-pv]'); if (!b) return;
          const it = list[idx];
          switch (b.dataset.pv) {
            case 'prev': idx = (idx - 1 + list.length) % list.length; draw(m); break;
            case 'next': idx = (idx + 1) % list.length; draw(m); break;
            case 'share': openShare(it.id); break;
            case 'download': download([it.id]); break;
            case 'star': toggleStar([it.id]); draw(m); break;
            case 'play': P.toggle(it); break;
            case 'loop': P.setLoop(!P.loop); break;
            case 'more': { const r = b.getBoundingClientRect(); selectOnly(it.id); showMenu(r.right, r.bottom + 4, itemMenu([it.id]).filter((x) => x === '-' || !/^(Preview|Details)$/.test(x.label)), { align: 'right' }); break; }
          }
        });
        m.el.addEventListener('keydown', (e) => {
          if (e.target.matches('input, textarea, select')) return;
          if (e.key === 'ArrowLeft' && list.length > 1) { idx = (idx - 1 + list.length) % list.length; draw(m); }
          if (e.key === 'ArrowRight' && list.length > 1) { idx = (idx + 1) % list.length; draw(m); }
          if (e.key === ' ') { e.preventDefault(); const it = list[idx]; it.kind === 'audio' ? P.toggle(it) : m.close(); }
        });
        m.el.tabIndex = -1; m.el.focus();
      },
      onClose() {
        previewApi = null;
        const it = list[idx];
        if (it && S.view !== 'trash' && current.some((c) => c.id === it.id)) { selectOnly(it.id); selChanged(); const el = itemEl(it.id); el && el.scrollIntoView({ block: 'nearest' }); }
        renderContent();
      },
    });
  }
  function previewBody(it) {
    const blob = st.blobs.get(it.id);
    const tags = EF.musicTags(it.name);
    const missing = (msg) => `<div class="pv-missing">${fileIcon(it, 'huge')}<h3>${esc(it.name)}</h3><p>${msg}</p></div>`;
    switch (it.kind) {
      case 'image':
        return blob ? `<img class="pv-img" src="${blob.url}" alt="${esc(it.name)}">` : `<div class="pv-art" style="${artStyle(it.name)}"><span>${esc(it.name.replace(/\.[^.]+$/, ''))}</span></div>`;
      case 'video':
        return blob ? `<video class="pv-video" src="${blob.url}" controls autoplay></video>`
          : `<div class="pv-art video" style="${artStyle(it.name + 'v')}"><span class="vid-badge big">${I('play')}</span><small>Video preview arrives with real storage</small></div>`;
      case 'audio': {
        if (!P.canPlay(it)) return missing('This upload’s audio isn’t stored in this prototype, so it can’t be played after a reload.');
        const dur = A.duration(it);
        return `<div class="pv-audio">
          <div class="pv-cover" style="${artStyle(it.name)}">${I('music')}</div>
          <h2>${esc(it.name.replace(/\.[^.]+$/, ''))}</h2>
          <div class="pv-tags">${tags.bpm ? `<span class="tag">${tags.bpm} BPM</span>` : ''}${tags.key ? `<span class="tag">${tags.key}</span>` : ''}<span class="tag">${EF.ext(it.name).toUpperCase()}</span>${dur ? `<span class="tag">${EF.fmtTime(dur, true)}</span>` : ''}</div>
          <div class="pv-wave" id="pvWave" style="--p:0">${waveSVG(A.peaks(it), 'base', 120)}<div class="pv-wave-fill">${waveSVG(A.peaks(it), 'fill', 120)}</div></div>
          <div class="pv-ctrls"><span class="t-now" id="pvNow">0:00</span>
            <button class="pv-loop${P.loop ? ' on' : ''}" data-pv="loop" aria-label="Loop" title="Loop">${I('loop')}</button>
            <button class="pv-play" data-pv="play" aria-label="Play/pause">${I(P.id === it.id && P.playing ? 'pause' : 'play')}</button>
            <span class="pv-spacer"></span><span class="t-dur">${dur ? EF.fmtTime(dur, true) : '–:––'}</span></div>
          <p class="pv-hint">${it.uploaded ? 'Your upload, playing locally.' : 'Demo sample — the sound is generated in your browser.'} Space to play/pause, ← → for next file.</p></div>`;
      }
      case 'text': case 'code':
        if (it.content != null) return `<div class="pv-text"><pre>${esc(it.content)}</pre></div>`;
        return missing('Text preview needs the file’s contents, which aren’t stored in this prototype.');
      case 'pdf': case 'doc': case 'sheet':
        if (blob && it.kind === 'pdf') return `<iframe class="pv-pdf" src="${blob.url}" title="${esc(it.name)}"></iframe>`;
        return `<div class="pv-pages">${[0, 1, 2].map((p) => `<div class="pv-page k-${it.kind}">${p === 0 ? `<h1>${esc(it.name.replace(/\.[^.]+$/, ''))}</h1><h4>${EF.LABEL[it.kind]} · ${EF.fmtDate(it.modified, true)}</h4>` : ''}${it.kind === 'sheet' ? `<div class="pv-cells">${'<i></i>'.repeat(48)}</div>` : '<p></p>'.repeat(p === 0 ? 9 : 14)}</div>`).join('')}<div class="pv-note">${I('info')} Placeholder pages — real document rendering comes with storage.</div></div>`;
      default:
        return missing(`No preview for .${esc(EF.ext(it.name) || 'file')} files yet. You can still download, share or move it.`);
    }
  }
  function wirePreviewWave(m) {
    const w = m.el.querySelector('#pvWave'); if (!w) return;
    const seek = (e) => { const r = w.getBoundingClientRect(); P.seek((e.clientX - r.left) / r.width); };
    w.addEventListener('mousedown', (e) => {
      seek(e);
      const mv = (ev) => seek(ev), up = () => { document.removeEventListener('mousemove', mv); document.removeEventListener('mouseup', up); };
      document.addEventListener('mousemove', mv); document.addEventListener('mouseup', up);
    });
  }

  /* ---------- Shortcuts dialog ---------- */
  function openShortcuts() {
    const rows = [
      ['Navigate', [['↑ ↓ ← →', 'Move between items'], ['↵', 'Open folder / preview file'], ['Space', 'Quick look'], ['⌫', 'Up one folder'], [isMac ? '⌘[  ⌘]' : 'Alt+← Alt+→', 'Back / forward'], ['/', 'Search']]],
      ['Select', [['Click', 'Select'], [`${MOD}Click`, 'Add to selection'], ['⇧Click', 'Select a range'], ['Drag on empty space', 'Box-select'], [`${MOD}A`, 'Select all'], ['Esc', 'Clear selection']]],
      ['Edit', [['F2', 'Rename'], [`${MOD}D`, 'Duplicate'], [`${MOD}C  ${MOD}X  ${MOD}V`, 'Copy, cut, paste'], [isMac ? '⌘⌫' : 'Del', 'Delete'], [`${MOD}Z`, 'Undo'], ['S', 'Star / unstar']]],
      ['Browse', [['↑ ↓', 'Audition the next / previous sound'], ['Space', 'Play / pause'], ['L', 'Like'], ['A', 'Add to your library'], ['Drag a sound', 'Onto a folder, or out to your desktop or DAW']]],
      ['Make & view', [[`${MOD}⇧N`, 'New folder'], [`${MOD}U`, 'Upload files'], ['V', 'Grid / list'], ['I', 'Details panel'], ['Drag onto a folder', 'Move (hold Alt to copy)'], ['?', 'This list']]],
    ];
    openModal({
      title: 'Keyboard shortcuts', cls: 'shortcuts',
      body: `<div class="sc-grid">${rows.map(([h, list]) => `<section><h3>${h}</h3>${list.map(([k, d]) => `<div class="sc"><span>${d}</span><kbd>${k}</kbd></div>`).join('')}</section>`).join('')}</div>`,
    });
  }

  /* ======================================================================
     Player bar
     ====================================================================== */
  const playerEl = $('#player');
  function renderPlayer() {
    const it = P.id && EF.lookup(P.id);
    playerEl.hidden = !it;
    document.body.classList.toggle('has-player', !!it);
    if (!it) return;
    const tags = EF.musicTags(it.name);
    playerEl.innerHTML = `
      <button class="pl-play" data-pl="toggle" aria-label="${P.playing ? 'Pause' : 'Play'}">${I(P.playing ? 'pause' : 'play')}</button>
      <div class="pl-cover" style="${artStyle(it.name)}"></div>
      <div class="pl-info"><b title="${esc(it.name)}">${esc(it.name)}</b><a href="#" data-pl="reveal">${esc(it.catalog ? `${it.packTitle} · ${it.creator}` : st.pathText(it.id))}</a></div>
      <div class="pl-tags">${tags.bpm ? `<span class="tag">${tags.bpm} BPM</span>` : ''}${tags.key ? `<span class="tag">${tags.key}</span>` : ''}</div>
      <span class="pl-t" id="plNow">0:00</span>
      <div class="pl-wave" id="plWave" style="--p:0">${waveSVG(A.peaks(it), 'base', 90)}<div class="pv-wave-fill">${waveSVG(A.peaks(it), 'fill', 90)}</div></div>
      <span class="pl-t">${EF.fmtTime(P.duration() || A.duration(it) || 0, true)}</span>
      <button class="icon-btn sm${P.loop ? ' on' : ''}" data-pl="loop" aria-label="Loop" title="Loop">${I('loop')}</button>
      <button class="icon-btn sm" data-pl="close" aria-label="Close player">${I('x')}</button>`;
  }
  playerEl.addEventListener('click', (e) => {
    const b = e.target.closest('[data-pl]'); if (!b) return;
    e.preventDefault();
    const a = b.dataset.pl;
    if (a === 'toggle') P.toggle();
    if (a === 'loop') P.setLoop(!P.loop);
    if (a === 'close') P.stop();
    if (a === 'reveal') { const it = EF.lookup(P.id); it && it.catalog ? openPack(it.pack) : reveal(P.id); }
  });
  playerEl.addEventListener('mousedown', (e) => {
    const w = e.target.closest('#plWave'); if (!w) return;
    const seek = (ev) => { const r = w.getBoundingClientRect(); P.seek((ev.clientX - r.left) / r.width); };
    seek(e);
    const mv = (ev) => seek(ev), up = () => { document.removeEventListener('mousemove', mv); document.removeEventListener('mouseup', up); };
    document.addEventListener('mousemove', mv); document.addEventListener('mouseup', up);
  });
  let lastPlayState = '';
  P.on(() => {
    const key = `${P.id}|${P.playing}|${P.loop}`;
    if (key !== lastPlayState) {
      lastPlayState = key;
      renderPlayer();
      // update play buttons in place
      $$('.brow', content).forEach((r) => {
        const cur = r.dataset.sid === P.id, on = cur && P.playing;
        r.classList.toggle('current', cur); r.classList.toggle('playing', on);
        const b = r.querySelector('.bplay'); b.innerHTML = I(on ? 'pause' : 'play');
        if (!cur) r.querySelector('.bwave').style.setProperty('--p', 0);
      });
      $$('[data-act="play"]', content).forEach((b) => {
        const on = P.playing && b.closest('.item').dataset.id === P.id;
        b.classList.toggle('on', on); b.innerHTML = I(on ? 'pause' : 'play');
      });
      const pv = $('.modal.preview');
      if (pv) { const pb = pv.querySelector('.pv-play'); pb && (pb.innerHTML = I(P.playing ? 'pause' : 'play')); const lb = pv.querySelector('.pv-loop'); lb && lb.classList.toggle('on', P.loop); }
    }
  });
  (function tick() {
    if (P.id) {
      const d = P.duration() || 1, pos = P.position(), p = Math.min(1, pos / d);
      const pw = $('#plWave'); pw && pw.style.setProperty('--p', p);
      const pn = $('#plNow'); pn && (pn.textContent = EF.fmtTime(pos));
      const vw = $('#pvWave'); vw && vw.style.setProperty('--p', p);
      const vn = $('#pvNow'); vn && (vn.textContent = EF.fmtTime(pos));
      const bw = S.view === 'browse' && content.querySelector(`.brow[data-sid="${P.id}"] .bwave`); bw && bw.style.setProperty('--p', p);
    }
    requestAnimationFrame(tick);
  })();

  /* ======================================================================
     Search
     ====================================================================== */
  const sInput = $('#searchInput'), sugg = $('#suggest');
  let sIdx = -1, sList = [];
  function drawSuggest() {
    const q = sInput.value.trim();
    sList = q ? st.search(q).sort((a, b) => (a.type === b.type ? 0 : a.type === 'folder' ? -1 : 1)).slice(0, 7) : [];
    sIdx = Math.min(sIdx, sList.length - 1);
    if (!q) { sugg.innerHTML = ''; sugg.classList.remove('show'); return; }
    const hl = (name) => { let h = esc(name); for (const t of q.split(/\s+/).filter(Boolean)) h = h.replace(new RegExp(`(${t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')})`, 'ig'), '<mark>$1</mark>'); return h; };
    sugg.innerHTML = (sList.length ? sList.map((it, i) => `<button class="sg${i === sIdx ? ' on' : ''}" data-sg="${it.id}" role="option">${fileIcon(it, 'sm')}<span class="sg-n">${hl(it.name)}</span><small>${esc(st.pathText(it.id))}</small></button>`).join('') : `<div class="sg-none">No matches yet</div>`) +
      `<button class="sg all${sIdx === sList.length ? ' on' : ''}" data-sg="*">${I('search')}<span>See all results for “${esc(q)}”</span><kbd>↵</kbd></button>`;
    sugg.classList.add('show');
  }
  function pickSuggestion(id) {
    sugg.classList.remove('show');
    if (id === '*' || !id) { const q = sInput.value.trim(); if (q) go({ view: 'search', query: q }); sInput.value = q; sInput.blur(); return; }
    const it = st.get(id);
    sInput.value = ''; sInput.blur();
    if (it.type === 'folder') goFolder(id); else { reveal(id); openPreview(id); }
  }
  sInput.addEventListener('input', () => { sIdx = -1; drawSuggest(); });
  sInput.addEventListener('focus', drawSuggest);
  sInput.addEventListener('blur', () => setTimeout(() => sugg.classList.remove('show'), 150));
  sInput.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowDown') { e.preventDefault(); sIdx = Math.min(sList.length, sIdx + 1); drawSuggest(); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); sIdx = Math.max(-1, sIdx - 1); drawSuggest(); }
    else if (e.key === 'Enter') { e.preventDefault(); pickSuggestion(sIdx >= 0 && sIdx < sList.length ? sList[sIdx].id : '*'); }
    else if (e.key === 'Escape') { if (sInput.value) { sInput.value = ''; drawSuggest(); } else sInput.blur(); }
  });
  sugg.addEventListener('mousedown', (e) => { const b = e.target.closest('[data-sg]'); if (b) { e.preventDefault(); pickSuggestion(b.dataset.sg); } });

  /* ======================================================================
     Chrome: sidebar, head, toolbar, topbar wiring
     ====================================================================== */
  $('#nav').addEventListener('click', (e) => {
    const a = e.target.closest('[data-nav]'); if (!a) return;
    e.preventDefault();
    go({ view: a.dataset.nav, folder: 'root' });
  });
  $('#tree').addEventListener('click', (e) => {
    const c = e.target.closest('[data-caret]');
    if (c && !c.classList.contains('none')) {
      e.preventDefault(); e.stopPropagation();
      const id = c.dataset.caret; expanded.has(id) ? expanded.delete(id) : expanded.add(id);
      prefs.expanded = [...expanded]; savePrefs(); renderSidebar(); return;
    }
    const r = e.target.closest('[data-tree]'); if (!r) return;
    e.preventDefault(); goFolder(r.dataset.tree);
  });
  $('#tree').addEventListener('contextmenu', (e) => {
    const r = e.target.closest('[data-tree]'); if (!r) return;
    e.preventDefault();
    const id = r.dataset.tree;
    showMenu(e.clientX, e.clientY, [
      { label: 'Open', icon: 'open', fn: () => goFolder(id) },
      { label: 'Share…', icon: 'share', fn: () => openShare(id) },
      { label: 'Rename', icon: 'edit', fn: () => reveal(id) || setTimeout(() => startRename(id), 0) },
      { label: 'Move to…', icon: 'move', fn: () => openPicker('move', [id]) },
      '-',
      { label: 'Delete', icon: 'trash', danger: true, fn: () => trash([id]) },
    ]);
  });
  const newMenu = () => [
    { label: 'Upload files', icon: 'upload', kbd: `${MOD}U`, fn: () => pickFiles(false) },
    { label: 'Upload folder', icon: 'folderUp', fn: () => pickFiles(true) },
    '-',
    { label: 'New folder', icon: 'folderPlus', kbd: `${MOD}⇧N`, fn: newFolder },
  ];
  $('#newBtn').addEventListener('click', (e) => { const r = e.currentTarget.getBoundingClientRect(); showMenu(r.left, r.bottom + 6, newMenu()); });
  $('#uploadTop').innerHTML = `${I('upload')}<span>Upload</span>`;
  $('#uploadTop').addEventListener('click', () => pickFiles(false));
  $('#helpBtn').innerHTML = I('keyboard');
  $('#helpBtn').addEventListener('click', openShortcuts);
  $('#themeBtn').addEventListener('click', () => setTheme(prefs.theme === 'dark' ? 'light' : 'dark'));
  $('#menuBtn').innerHTML = I('menu');
  $('#menuBtn').addEventListener('click', () => document.body.classList.toggle('drawer'));
  $('#scrim').addEventListener('click', closeDrawer);
  function closeDrawer() { document.body.classList.remove('drawer'); }
  $('.search-ico').innerHTML = I('search');
  $('#avatarBtn').addEventListener('click', (e) => {
    const r = e.currentTarget.getBoundingClientRect();
    showMenu(r.right, r.bottom + 6, [
      { header: '<b>Your Studio</b><small>Studio plan · 50 GB</small>' },
      '-',
      { label: prefs.theme === 'dark' ? 'Light theme' : 'Dark theme', icon: prefs.theme === 'dark' ? 'sun' : 'moon', fn: () => setTheme(prefs.theme === 'dark' ? 'light' : 'dark') },
      { label: 'Keyboard shortcuts', icon: 'keyboard', kbd: '?', fn: openShortcuts },
      '-',
      { label: 'Reset demo data', icon: 'reset', fn: async () => { if (await confirmDialog({ title: 'Reset demo data?', text: 'Puts the sample files back and removes your uploads and changes.', ok: 'Reset' })) { P.stop(); st.reset(); S.sel.clear(); S.clip = null; goFolder('root'); toast('Demo data reset', { icon: 'reset' }); } } },
    ], { align: 'right' });
  });

  $('#pagehead').addEventListener('click', (e) => {
    const b = e.target.closest('[data-head]'); if (b) { headAction(b.dataset.head, b); return; }
    const c = e.target.closest('[data-crumb]'); if (c) { e.preventDefault(); goFolder(c.dataset.crumb); return; }
    const m = e.target.closest('.more-crumb');
    if (m) { const r = m.getBoundingClientRect(); showMenu(r.left, r.bottom + 4, JSON.parse(m.dataset.hidden).map((id) => ({ label: st.get(id).name, icon: 'folder', fn: () => goFolder(id) }))); }
  });
  function headAction(a, btn) {
    switch (a) {
      case 'back': history.back(); break;
      case 'fwd': history.forward(); break;
      case 'share': openShare(S.folder); break;
      case 'newfolder': newFolder(); break;
      case 'upload': {
        const r = (btn || $('[data-head="upload"]')).getBoundingClientRect();
        showMenu(r.right, r.bottom + 6, newMenu().slice(0, 2), { align: 'right' }); break;
      }
      case 'empty': emptyTrash(); break;
      case 'more': {
        const r = btn.getBoundingClientRect(), id = S.folder;
        showMenu(r.right, r.bottom + 6, itemMenu([id]).filter((x) => x === '-' || !/^(Open|Show in folder|Cut)$/.test(x.label)), { align: 'right' }); break;
      }
    }
  }
  $('#toolbar').addEventListener('click', (e) => {
    const chip = e.target.closest('[data-chip]'); if (chip) { S.kind = chip.dataset.chip; S.sel.clear(); render(); return; }
    const lay = e.target.closest('[data-layout]'); if (lay) { setLayout(lay.dataset.layout); return; }
    if (e.target.closest('[data-tb="details"]')) { toggleDetails(); return; }
    if (e.target.closest('#sortBtn')) { const r = e.target.closest('#sortBtn').getBoundingClientRect(); showMenu(r.right, r.bottom + 6, sortMenu(), { align: 'right' }); return; }
    const sb = e.target.closest('[data-sb]'); if (!sb) return;
    const ids = [...S.sel];
    switch (sb.dataset.sb) {
      case 'clear': S.sel.clear(); selChanged(); break;
      case 'share': openShare(ids[0]); break;
      case 'links': copyLinks(ids); break;
      case 'download': download(ids); break;
      case 'move': openPicker('move', ids); break;
      case 'copy': openPicker('copy', ids); break;
      case 'rename': startRename(ids[0]); break;
      case 'star': toggleStar(ids); break;
      case 'trash': trash(ids); break;
      case 'restore': restore(ids); break;
      case 'purge': purge(ids); break;
      case 'more': { const r = sb.getBoundingClientRect(); showMenu(r.right, r.bottom + 6, itemMenu(ids), { align: 'right' }); break; }
    }
  });
  $('#details').addEventListener('click', (e) => {
    const rv = e.target.closest('[data-reveal]'); if (rv) { e.preventDefault(); reveal(rv.dataset.reveal); return; }
    const b = e.target.closest('[data-d]'); if (!b) return;
    const id = S.sel.size === 1 ? [...S.sel][0] : S.folder;
    switch (b.dataset.d) {
      case 'close': toggleDetails(false); break;
      case 'share': openShare(id); break;
      case 'open': openItem(id); break;
      case 'star': toggleStar([id]); break;
    }
  });

  /* ======================================================================
     Browse — community samples (Splice-style discovery)
     ====================================================================== */
  const C = EF.catalog;
  const B = { facet: 'inst', q: '', inst: new Set(), genre: new Set(), type: 'all', key: '', bpmMin: '', bpmMax: '', liked: false, pack: null, sort: 'popular', shown: 40, focus: null, seed: 1 };
  const instLabel = (id) => C.INSTRUMENTS.find((x) => x.id === id).label;
  const genreLabel = (id) => C.GENRES.find((x) => x.id === id).label;
  const BSORTS = [['popular', 'Most popular'], ['newest', 'Newest'], ['bpmUp', 'BPM: low to high'], ['bpmDown', 'BPM: high to low'], ['name', 'Name'], ['random', 'Shuffle']];

  function browseMatch(s, except) {
    if (except !== 'inst' && B.inst.size && !B.inst.has(s.instrument)) return false;
    if (except !== 'genre' && B.genre.size && !B.genre.has(s.genre)) return false;
    if (B.type !== 'all' && (B.type === 'loop') !== s.loop) return false;
    if (B.key && s.key !== B.key) return false;
    if (B.bpmMin && (!s.bpm || s.bpm < +B.bpmMin)) return false;
    if (B.bpmMax && (!s.bpm || s.bpm > +B.bpmMax)) return false;
    if (B.liked && !C.isLiked(s.id)) return false;
    if (B.pack && s.pack !== B.pack) return false;
    if (B.q) {
      const hay = `${s.name} ${s.packTitle} ${s.creator} ${s.tags.join(' ')} ${instLabel(s.instrument)} ${genreLabel(s.genre)} ${s.loop ? 'loop' : 'one-shot oneshot'} ${s.key || ''}`.toLowerCase();
      if (!B.q.toLowerCase().split(/\s+/).filter(Boolean).every((t) => hay.includes(t))) return false;
    }
    return true;
  }
  function browseResults() {
    const list = C.all().filter((s) => browseMatch(s));
    const by = {
      popular: (a, b) => b.downloads - a.downloads,
      newest: (a, b) => b.added - a.added,
      bpmUp: (a, b) => (a.bpm || 999) - (b.bpm || 999),
      bpmDown: (a, b) => (b.bpm || 0) - (a.bpm || 0),
      name: (a, b) => a.name.localeCompare(b.name),
    }[B.sort];
    if (by) return list.sort(by);
    const r = EF.rnd('shuffle' + B.seed);
    return list.map((s) => [r(), s]).sort((a, b) => a[0] - b[0]).map((x) => x[1]);
  }
  const filtersOn = () => B.q || B.inst.size || B.genre.size || B.type !== 'all' || B.key || B.bpmMin || B.bpmMax || B.liked || B.pack;
  function libraryIndex() {
    const map = new Map();
    for (const it of st.live()) if (it.source) map.set(it.source, it.id);
    return map;
  }
  const fmtCount = (n) => (n >= 1000 ? (n / 1000).toFixed(n >= 10000 ? 0 : 1) + 'k' : String(n));
  const displayName = (s) => s.name.replace(/\.wav$/i, '');

  function packCard(p) {
    return `<button class="pack" data-bpack="${p.id}">
      <span class="pack-cover" style="${artStyle(p.title)}"><span class="pack-code">${esc(p.code)}</span></span>
      <b>${esc(p.title)}</b><small>${esc(p.creator)} · ${genreLabel(p.genre)}</small><small class="dim">${C.packCount(p.id)} sounds</small></button>`;
  }
  function renderBrowse() {
    const pk = B.pack && C.pack(B.pack);
    const packs = C.packs().slice().sort((a, b) => b.added - a.added);
    return `<div class="br">
      ${pk ? `<section class="pack-hero">
          <div class="ph-cover" style="${artStyle(pk.title)}"><span class="pack-code">${esc(pk.code)}</span></div>
          <div class="ph-txt"><span class="kicker">Sample pack</span><h2>${esc(pk.title)}</h2>
            <p class="ph-by"><span class="av" style="--c:${avatarColor(pk.creator)}">${initials(pk.creator)}</span>${esc(pk.creator)} · ${genreLabel(pk.genre)} · ${C.packCount(pk.id)} sounds</p>
            <p class="ph-blurb">${esc(pk.blurb)}</p>
            <div class="ph-act"><button class="btn primary" data-b="addpack">${I('plus')}<span>Add pack to library</span></button>
            <button class="btn ghost" data-b="clearpack">${I('arrowL')}<span>All sounds</span></button></div></div>
        </section>`
      : `<section class="br-packs"><div class="sec-h">${I('disc')} Fresh packs from the community</div>
          <div class="pack-row">${packs.map(packCard).join('')}</div></section>`}
      <div class="br-search">${I('search')}<input id="brQ" type="search" value="${esc(B.q)}" placeholder="Search sounds, packs, creators or tags — try “dusty keys”" autocomplete="off" spellcheck="false" aria-label="Search community sounds"></div>
      <div id="brFacets">${facetsHTML()}</div>
      <div class="refine">
        <div class="seg text" role="group" aria-label="Sound type">
          ${[['all', 'All'], ['one', 'One-shots'], ['loop', 'Loops']].map(([k, l]) => `<button class="${B.type === k ? 'on' : ''}" data-btype="${k}">${l}</button>`).join('')}
        </div>
        <label class="rf"><span>Key</span><select id="brKey" aria-label="Key"><option value="">Any</option>
          ${C.NOTES.flatMap((n) => [`${n} maj`, `${n} min`]).map((k) => `<option ${B.key === k ? 'selected' : ''}>${k}</option>`).join('')}</select></label>
        <label class="rf"><span>BPM</span><input id="brMin" type="number" min="40" max="220" placeholder="min" value="${esc(B.bpmMin)}" aria-label="Minimum BPM"><i>–</i><input id="brMax" type="number" min="40" max="220" placeholder="max" value="${esc(B.bpmMax)}" aria-label="Maximum BPM"></label>
        <button class="chip like-chip${B.liked ? ' on' : ''}" data-b="liked">${I(B.liked ? 'heartFill' : 'heart')}<span>Liked</span><em>${C.likedCount()}</em></button>
        <span class="grow"></span>
        <button class="btn ghost sm" data-b="clear" ${filtersOn() ? '' : 'disabled'}>${I('x')}<span>Clear filters</span></button>
      </div>
      <div id="brBody">${browseBodyHTML()}</div>
    </div>`;
  }
  function facetsHTML() {
    const counts = (facet, keyOf) => { const m = {}; for (const s of C.all()) if (browseMatch(s, facet)) m[keyOf(s)] = (m[keyOf(s)] || 0) + 1; return m; };
    const ic = counts('inst', (s) => s.instrument), gc = counts('genre', (s) => s.genre);
    const chips = (list, set, cnt, attr) => list.map((x) => `<button class="fchip${set.has(x.id) ? ' on' : ''}${cnt[x.id] ? '' : ' zero'}" data-${attr}="${x.id}" aria-pressed="${set.has(x.id)}">${x.label}<em>${cnt[x.id] || 0}</em></button>`).join('');
    // one facet open at a time; the other folds into its tab (still filtering, with a count of what's picked)
    const tab = (id, label, set) => `<button class="ftab${B.facet === id ? ' on' : ''}" data-bfacet="${id}" role="tab" aria-selected="${B.facet === id}">${label}${set.size ? `<em>${set.size}</em>` : ''}</button>`;
    return `<div class="facets">
      <div class="ftabs" role="tablist" aria-label="Filter by">${tab('inst', 'Instrument', B.inst)}${tab('genre', 'Genre', B.genre)}</div>
      <div class="fchips" role="tabpanel">${B.facet === 'inst' ? chips(C.INSTRUMENTS, B.inst, ic, 'binst') : chips(C.GENRES, B.genre, gc, 'bgenre')}</div>
    </div>`;
  }
  function browseBodyHTML() {
    const res = browseResults();
    const lib = libraryIndex();
    const shown = res.slice(0, B.shown);
    const pills = [
      ...[...B.inst].map((v) => ['inst', v, instLabel(v)]), ...[...B.genre].map((v) => ['genre', v, genreLabel(v)]),
      B.type !== 'all' && ['type', '', B.type === 'loop' ? 'Loops' : 'One-shots'], B.key && ['key', '', B.key],
      (B.bpmMin || B.bpmMax) && ['bpm', '', `${B.bpmMin || '…'}–${B.bpmMax || '…'} BPM`], B.q && ['q', '', `“${B.q}”`],
    ].filter(Boolean);
    return `<div class="br-head"><b>${res.length.toLocaleString()} sound${res.length === 1 ? '' : 's'}</b>
        <div class="pills">${pills.map(([f, v, l]) => `<button class="pill" data-bpill="${f}" data-v="${v}">${esc(l)}${I('x')}</button>`).join('')}</div>
        <span class="grow"></span>
        <button class="btn ghost sm" id="brSort">${I(B.sort === 'random' ? 'shuffle' : 'sort')}<span>${BSORTS.find((x) => x[0] === B.sort)[1]}</span></button></div>
      ${res.length ? `<div class="br-list" role="list">
        <div class="bhead"><span></span><span></span><span>Sound</span><span class="c-wave"></span><span class="c-tags">Instrument · Genre</span><span>Key</span><span>BPM</span><span class="c-dur">Time</span><span></span></div>
        ${shown.map((s) => browseRow(s, lib)).join('')}</div>
        ${res.length > B.shown ? `<button class="btn ghost load-more" data-b="loadmore">Show more (${(res.length - B.shown).toLocaleString()} left)</button>` : ''}`
      : `<div class="empty"><div class="empty-art"><svg viewBox="0 0 200 80" aria-hidden="true"><path d="M0 40c25-22 50-22 75 0s50 22 75 0 37-16 50-8" /><path d="M0 55c25-22 50-22 75 0s50 22 75 0 37-16 50-8" opacity=".5"/></svg><span>${I(B.liked ? 'heart' : 'search')}</span></div>
          <h2>${B.liked && !C.likedCount() ? 'No liked sounds yet' : 'No sounds match'}</h2><p>${B.liked && !C.likedCount() ? 'Tap the heart on any sound to save it here.' : 'Loosen a filter or two and try again.'}</p>
          <div class="empty-cta"><button class="btn ghost" data-b="clear">Clear filters</button></div></div>`}`;
  }
  function browseRow(s, lib) {
    const playing = P.id === s.id && P.playing, liked = C.isLiked(s.id), inLib = lib.has(s.id);
    const dur = A.duration(s);
    return `<div class="brow${P.id === s.id ? ' current' : ''}${playing ? ' playing' : ''}${B.focus === s.id ? ' focus' : ''}" data-sid="${s.id}" draggable="true" role="listitem" tabindex="-1" title="Click to play · drag to a folder or your desktop">
      <button class="bplay" data-b="play" aria-label="${playing ? 'Pause' : 'Play'} ${esc(s.name)}">${I(playing ? 'pause' : 'play')}</button>
      <span class="bcover" style="${artStyle(s.packTitle)}"></span>
      <div class="bname"><b>${esc(displayName(s))}</b><small><a href="#/browse" data-bpack="${s.pack}">${esc(s.packTitle)}</a> · ${esc(s.creator)} · ${fmtCount(s.downloads)} downloads</small></div>
      <div class="bwave c-wave" style="--p:${P.id === s.id ? Math.min(1, P.position() / (P.duration() || 1)) : 0}">${waveSVG(A.peaks(s), 'base', 64)}<div class="pv-wave-fill">${waveSVG(A.peaks(s), 'fill', 64)}</div></div>
      <div class="btags c-tags"><span class="tag t-${s.instrument}">${instLabel(s.instrument)}</span><span class="tag">${genreLabel(s.genre)}</span>${s.loop ? '' : '<span class="tag dim">one-shot</span>'}</div>
      <div class="bkey">${s.key || '<span class="dim">—</span>'}</div>
      <div class="bbpm">${s.bpm || '<span class="dim">—</span>'}</div>
      <div class="bdur c-dur">${EF.fmtTime(dur, true)}</div>
      <div class="bact">
        <button class="icon-btn sm${liked ? ' liked' : ''}" data-b="like" aria-label="${liked ? 'Unlike' : 'Like'}" title="${liked ? 'Unlike' : 'Like'} (L)">${I(liked ? 'heartFill' : 'heart')}</button>
        <button class="icon-btn sm${inLib ? ' in-lib' : ''}" data-b="add" aria-label="${inLib ? 'In your library — show it' : 'Add to library'}" title="${inLib ? 'In your library — show it' : 'Add to library (A)'}">${I(inLib ? 'check' : 'plus')}</button>
        <button class="icon-btn sm" data-b="more" aria-label="More">${I('more')}</button>
      </div>
    </div>`;
  }
  function updateBrowse() { // re-render results without touching the inputs being typed in
    const f = $('#brFacets'), b = $('#brBody');
    if (!f || !b) return renderContent();
    f.innerHTML = facetsHTML(); b.innerHTML = browseBodyHTML();
    const clr = $('[data-b="clear"]', content); clr && (clr.disabled = !filtersOn());
  }
  function rerenderBrowse() { const y = content.scrollTop; renderContent(); content.scrollTop = y; }

  function libraryFolder() {
    let f = st.children('root').find((c) => c.type === 'folder' && c.name === 'From Browse');
    if (!f) { f = st.create({ name: 'From Browse', type: 'folder', parent: 'root' }); st.log(f, 'Evenflow made this folder for sounds you add from Browse'); }
    return f;
  }
  function addSamples(list, { target, folderName } = {}) {
    st.checkpoint('add from Browse');
    let parent = target || libraryFolder().id;
    if (folderName) { const f = st.create({ name: folderName, type: 'folder', parent }); st.log(f, 'You added this pack from Browse'); parent = f.id; }
    const lib = libraryIndex(), added = [];
    for (const s of list) {
      if (!folderName && lib.has(s.id) && st.get(lib.get(s.id)).parent === parent) continue;
      const it = st.create({ name: s.name, type: 'file', kind: 'audio', parent, size: s.size, source: s.id });
      st.log(it, `You added this from Browse — ${s.packTitle} by ${s.creator}`);
      added.push(it);
    }
    if (!added.length) { toast('Already in that folder', { icon: 'check' }); return; }
    const where = st.get(folderName ? st.get(parent).parent : parent).name;
    render();
    toast(`Added ${added.length === 1 ? `“${added[0].name}”` : `${added.length} sounds`} to ${folderName ? `${where} / ${folderName}` : where}`, {
      icon: 'check', action: undoAction,
      action2: { label: 'Show', fn: () => goFolder(added[0].parent, { select: added.map((a) => a.id) }) },
    });
  }
  function browseMenu(s) {
    const lib = libraryIndex();
    return [
      { label: P.id === s.id && P.playing ? 'Pause' : 'Play', icon: P.id === s.id && P.playing ? 'pause' : 'play', kbd: 'Space', fn: () => P.toggle(s) },
      { label: C.isLiked(s.id) ? 'Unlike' : 'Like', icon: C.isLiked(s.id) ? 'heartFill' : 'heart', kbd: 'L', fn: () => likeSample(s) },
      lib.has(s.id) ? { label: 'Show in your library', icon: 'folder', fn: () => reveal(lib.get(s.id)) } : { label: 'Add to library', icon: 'plus', kbd: 'A', fn: () => addSamples([s]) },
      { label: 'Add to folder…', icon: 'move', fn: () => pickFolderFor([s]) },
      { label: 'Download WAV', icon: 'download', fn: () => downloadSample(s) },
      '-',
      { label: 'Find similar sounds', icon: 'spark', fn: () => { B.q = ''; B.pack = null; B.inst = new Set([s.instrument]); B.genre = new Set([s.genre]); B.key = s.key || ''; B.type = s.loop ? 'loop' : 'one'; B.shown = 40; rerenderBrowse(); content.scrollTop = 0; } },
      { label: `Open pack “${s.packTitle}”`, icon: 'disc', fn: () => openPack(s.pack) },
      { label: 'Copy link', icon: 'link', fn: async () => { await copyText(`https://evenflow.app/sounds/${s.id}`); toast('Link copied', { icon: 'link' }); } },
    ];
  }
  function pickFolderFor(list) {
    // reuse the move/copy picker UI with a custom action
    let chosen = libraryFolder().id;
    render();
    const open = new Set(['root']);
    const node = (id, depth) => {
      const f = st.get(id);
      const kids = st.children(id).filter((c) => c.type === 'folder').sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
      const isOpen = open.has(id) || id === 'root';
      return `<div class="pk-node"><button class="pk-row${chosen === id ? ' on' : ''}" data-pk="${id}" style="--d:${depth}">
        <span class="caret${kids.length ? '' : ' none'}${isOpen ? ' open' : ''}" data-pk-caret="${id}">${kids.length && id !== 'root' ? I('chevR') : ''}</span>
        ${id === 'root' ? `<span class="pk-home">${I('home')}</span>` : folderIcon(f, 'sm')}<span>${esc(f.name)}</span></button>
        ${isOpen ? kids.map((k) => node(k.id, depth + 1)).join('') : ''}</div>`;
    };
    openModal({
      title: `Add ${list.length === 1 ? `“${esc(list[0].name)}”` : `${list.length} sounds`}`, cls: 'picker',
      body: `<div class="pk-tree" id="pkTree" tabindex="0"></div>`,
      foot: `<span class="grow"></span><button class="btn ghost" data-close>Cancel</button><button class="btn primary" id="pkGo"></button>`,
      onMount(m) {
        const tree = m.el.querySelector('#pkTree'), goBtn = m.el.querySelector('#pkGo');
        const draw = () => { tree.innerHTML = node('root', 0); goBtn.textContent = `Add to ${st.get(chosen).name}`; };
        tree.addEventListener('click', (e) => {
          const c = e.target.closest('[data-pk-caret]');
          if (c && c.dataset.pkCaret !== 'root') { const id = c.dataset.pkCaret; open.has(id) ? open.delete(id) : open.add(id); draw(); return; }
          const r = e.target.closest('[data-pk]'); if (r) { chosen = r.dataset.pk; open.add(chosen); draw(); }
        });
        goBtn.addEventListener('click', () => { m.close(); addSamples(list, { target: chosen }); });
        draw();
      },
    });
  }
  function downloadSample(s) {
    const url = URL.createObjectURL(A.wav(s));
    const a = document.createElement('a'); a.href = url; a.download = s.name;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 4000);
    toast(`Downloading “${s.name}”`, { icon: 'download' });
  }
  function likeSample(s) {
    const on = C.toggleLike(s.id);
    if (S.view === 'browse') {
      const row = content.querySelector(`.brow[data-sid="${s.id}"] [data-b="like"]`);
      if (row && !B.liked) { row.classList.toggle('liked', on); row.innerHTML = I(on ? 'heartFill' : 'heart'); const em = $('.like-chip em', content); em && (em.textContent = C.likedCount()); }
      else rerenderBrowse();
    }
    toast(on ? `Liked “${displayName(s)}”` : `Removed “${displayName(s)}” from Liked`, { icon: on ? 'heartFill' : 'heart' });
  }
  function openPack(id) {
    if (S.view !== 'browse') go({ view: 'browse' });
    Object.assign(B, { pack: id, shown: 60, q: '', inst: new Set(), genre: new Set(), type: 'all', key: '', bpmMin: '', bpmMax: '', liked: false });
    rerenderBrowse(); content.scrollTop = 0;
  }
  function focusSample(id, play) {
    B.focus = id;
    $$('.brow', content).forEach((r) => r.classList.toggle('focus', r.dataset.sid === id));
    const row = content.querySelector(`.brow[data-sid="${id}"]`);
    row && row.scrollIntoView({ block: 'nearest' });
    if (play) P.play(C.get(id));
  }

  // browse events (content is re-rendered, so delegate)
  content.addEventListener('click', (e) => {
    if (S.view !== 'browse') return;
    const t = e.target;
    const pack = t.closest('[data-bpack]'); if (pack) { e.preventDefault(); openPack(pack.dataset.bpack); return; }
    const ft = t.closest('[data-bfacet]'); if (ft) { B.facet = ft.dataset.bfacet; $('#brFacets').innerHTML = facetsHTML(); $('#brFacets .facets').classList.add('swap'); return; }
    const inst = t.closest('[data-binst]'); if (inst) { const v = inst.dataset.binst; B.inst.has(v) ? B.inst.delete(v) : B.inst.add(v); B.shown = 40; rerenderBrowse(); return; }
    const gen = t.closest('[data-bgenre]'); if (gen) { const v = gen.dataset.bgenre; B.genre.has(v) ? B.genre.delete(v) : B.genre.add(v); B.shown = 40; rerenderBrowse(); return; }
    const ty = t.closest('[data-btype]'); if (ty) { B.type = ty.dataset.btype; rerenderBrowse(); return; }
    const pill = t.closest('[data-bpill]');
    if (pill) {
      const f = pill.dataset.bpill, v = pill.dataset.v;
      if (f === 'inst') B.inst.delete(v); if (f === 'genre') B.genre.delete(v); if (f === 'type') B.type = 'all';
      if (f === 'key') B.key = ''; if (f === 'bpm') B.bpmMin = B.bpmMax = ''; if (f === 'q') B.q = '';
      rerenderBrowse(); return;
    }
    if (t.closest('#brSort')) {
      const r = t.closest('#brSort').getBoundingClientRect();
      showMenu(r.right, r.bottom + 6, BSORTS.map(([k, l]) => ({ label: l, check: B.sort === k, fn: () => { B.sort = k; if (k === 'random') B.seed++; rerenderBrowse(); } })), { align: 'right' });
      return;
    }
    const b = t.closest('[data-b]');
    const row = t.closest('.brow');
    const s = row && C.get(row.dataset.sid);
    if (b) {
      switch (b.dataset.b) {
        case 'play': focusSample(s.id); P.toggle(s); break;
        case 'like': likeSample(s); break;
        case 'add': { const lib = libraryIndex(); lib.has(s.id) ? reveal(lib.get(s.id)) : addSamples([s]); break; }
        case 'more': { focusSample(s.id); const r = b.getBoundingClientRect(); showMenu(r.right, r.bottom + 4, browseMenu(s), { align: 'right' }); break; }
        case 'liked': B.liked = !B.liked; rerenderBrowse(); break;
        case 'clear': Object.assign(B, { q: '', inst: new Set(), genre: new Set(), type: 'all', key: '', bpmMin: '', bpmMax: '', liked: false, pack: null, shown: 40 }); rerenderBrowse(); break;
        case 'clearpack': B.pack = null; rerenderBrowse(); content.scrollTop = 0; break;
        case 'addpack': { const pk = C.pack(B.pack); addSamples(C.all().filter((x) => x.pack === pk.id), { folderName: pk.title }); break; }
        case 'loadmore': B.shown += 40; updateBrowse(); break;
      }
      return;
    }
    const wave = t.closest('.bwave');
    if (row && wave && P.id === s.id) { const r = wave.getBoundingClientRect(); P.seek((e.clientX - r.left) / r.width); return; }
    if (row) { focusSample(s.id); P.id === s.id ? P.toggle(s) : P.play(s); }
  });
  content.addEventListener('input', (e) => {
    if (S.view !== 'browse') return;
    if (e.target.id === 'brQ') { B.q = e.target.value.trim(); B.shown = 40; updateBrowse(); }
    if (e.target.id === 'brMin') { B.bpmMin = e.target.value; updateBrowse(); }
    if (e.target.id === 'brMax') { B.bpmMax = e.target.value; updateBrowse(); }
  });
  content.addEventListener('change', (e) => {
    if (S.view === 'browse' && e.target.id === 'brKey') { B.key = e.target.value; updateBrowse(); }
  });
  content.addEventListener('keydown', (e) => {
    if (S.view === 'browse' && e.target.id === 'brQ' && e.key === 'ArrowDown') {
      e.preventDefault(); e.target.blur();
      const first = content.querySelector('.brow'); first && focusSample(first.dataset.sid, true);
    }
  });
  function browseKey(e) {
    const rows = $$('.brow', content).map((r) => r.dataset.sid);
    const i = rows.indexOf(B.focus);
    const s = B.focus && C.get(B.focus);
    switch (e.key) {
      case 'ArrowDown': e.preventDefault(); if (rows.length) focusSample(rows[Math.min(rows.length - 1, i + 1)], true); return true;
      case 'ArrowUp': e.preventDefault(); if (rows.length) focusSample(rows[Math.max(0, i - 1)], true); return true;
      case ' ': case 'Enter': e.preventDefault(); if (s) P.toggle(s); else if (rows.length) focusSample(rows[0], true); return true;
      case 'l': case 'L': if (s) likeSample(s); return true;
      case 'a': case 'A': if (s && !e.metaKey && !e.ctrlKey) { addSamples([s]); return true; } return false;
      case 'Escape': if (B.pack) { B.pack = null; rerenderBrowse(); } else P.pause(); return true;
    }
    return false;
  }

  /* ======================================================================
     Keyboard
     ====================================================================== */
  function moveFocus(dir, extend) {
    if (!current.length) return;
    const ids = current.map((i) => i.id);
    let i = ids.indexOf(S.focus);
    if (i < 0) { selectOnly(ids[0]); selChanged(); return; }
    let next = i;
    if (dir === 'left') next = Math.max(0, i - 1);
    else if (dir === 'right') next = Math.min(ids.length - 1, i + 1);
    else {
      // geometric: closest item in the next row up/down
      const r0 = itemEl(ids[i]).getBoundingClientRect(), cx = r0.left + r0.width / 2;
      let best = null, bestScore = Infinity;
      ids.forEach((id, j) => {
        if (j === i) return;
        const r = itemEl(id).getBoundingClientRect();
        const dy = dir === 'down' ? r.top - r0.bottom + 1 : r0.top - r.bottom + 1;
        if (dy < -2) return;
        const score = Math.round(dy) * 10000 + Math.abs(r.left + r.width / 2 - cx);
        if (score < bestScore) { bestScore = score; best = j; }
      });
      if (best == null) return;
      next = best;
    }
    const id = ids[next];
    if (extend) { if (!S.anchor) S.anchor = ids[i]; selectRange(id); } else selectOnly(id);
    selChanged();
    const el = itemEl(id); el && el.scrollIntoView({ block: 'nearest' });
  }
  const typing = (t) => t && t.matches && (t.matches('input, textarea, select') || t.isContentEditable);
  document.addEventListener('keydown', (e) => {
    const mod = e.metaKey || e.ctrlKey;
    if (mod && e.key.toLowerCase() === 'k') { e.preventDefault(); sInput.focus(); sInput.select(); return; }
    if (modals.length && e.key === 'Escape') { modals[modals.length - 1].close(); return; }
    if (modals.length || menuEl || typing(e.target)) return;
    if (S.view === 'browse' && browseKey(e)) return;
    const ids = [...S.sel];
    const k = e.key;
    if (k === '/' ) { e.preventDefault(); sInput.focus(); return; }
    if (k === '?') { openShortcuts(); return; }
    if (k.startsWith('Arrow') && !mod && !e.altKey) { e.preventDefault(); moveFocus(k.slice(5).toLowerCase(), e.shiftKey); return; }
    if ((isMac && mod && k === '[') || (e.altKey && k === 'ArrowLeft')) { e.preventDefault(); history.back(); return; }
    if ((isMac && mod && k === ']') || (e.altKey && k === 'ArrowRight')) { e.preventDefault(); history.forward(); return; }
    if ((mod || e.altKey) && k === 'ArrowUp') { e.preventDefault(); goUp(); return; }
    if (mod && k.toLowerCase() === 'a') { e.preventDefault(); current.forEach((i) => S.sel.add(i.id)); selChanged(); return; }
    if (mod && k.toLowerCase() === 'z') { e.preventDefault(); undo(); return; }
    if (mod && e.shiftKey && k.toLowerCase() === 'n') { e.preventDefault(); newFolder(); return; }
    if (mod && k.toLowerCase() === 'u') { e.preventDefault(); pickFiles(false); return; }
    if (mod && k.toLowerCase() === 'v') { e.preventDefault(); paste(); return; }
    if (k === 'Escape') { if (S.clip) { S.clip = null; renderContent(); } if (S.sel.size) { S.sel.clear(); S.anchor = S.focus = null; selChanged(); } return; }
    if (!ids.length) {
      if (k === 'Backspace') { e.preventDefault(); goUp(); }
      else if (k.toLowerCase() === 'v' && !mod) setLayout(prefs.layout === 'grid' ? 'list' : 'grid');
      else if (k.toLowerCase() === 'i' && !mod) toggleDetails();
      return;
    }
    if (S.view === 'trash') {
      if (k === 'Delete' || (mod && k === 'Backspace')) { e.preventDefault(); purge(ids); }
      else if (k === 'Enter') restore(ids);
      return;
    }
    if (k === 'Enter') { e.preventDefault(); openItem(S.focus || ids[0]); }
    else if (k === ' ') { e.preventDefault(); const it = st.get(S.focus || ids[0]); it.type === 'file' ? openPreview(it.id) : openItem(it.id); }
    else if (k === 'F2') { e.preventDefault(); startRename(S.focus || ids[0]); }
    else if (k === 'Delete' || (mod && k === 'Backspace')) { e.preventDefault(); trash(ids); }
    else if (k === 'Backspace') { e.preventDefault(); goUp(); }
    else if (mod && k.toLowerCase() === 'c') { e.preventDefault(); setClip('copy', ids); }
    else if (mod && k.toLowerCase() === 'x') { e.preventDefault(); setClip('cut', ids); }
    else if (mod && k.toLowerCase() === 'd') { e.preventDefault(); duplicate(ids); }
    else if (!mod && k.toLowerCase() === 's') toggleStar(ids);
    else if (!mod && k.toLowerCase() === 'i') toggleDetails();
    else if (!mod && k.toLowerCase() === 'v') setLayout(prefs.layout === 'grid' ? 'list' : 'grid');
    else if (!mod && k.toLowerCase() === 'p') { const it = st.get(S.focus || ids[0]); it && it.kind === 'audio' && P.toggle(it); }
  });

  /* ======================================================================
     Boot
     ====================================================================== */
  setTheme(prefs.theme);
  if (innerWidth < 1000) prefs.details = false; // details panel overlays content on small screens
  const start = parseHash();
  history.replaceState({ ...start, folder: start.folder || 'root', query: start.query || '', idx: 0 }, '', location.hash || '#/');
  go(start, { push: false });
  renderPlayer();

  EF.app = { S, go, render, toast }; // handy for debugging in the console
})(window.EF);
