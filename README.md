# Evenflow

A calm home for your sounds and files. **Interface prototype** — the first piece of a better place for producers to keep, share and find samples.

Nothing is stored on a server yet: the demo library lives in your browser (`localStorage`), and files you upload stay in the tab until you reload. Demo audio is generated in the browser, so every sample really plays.

## Run it

No build step. Serve the folder and open it:

```bash
python3 -m http.server 5317
```

Then visit http://localhost:5317.

## What works

- **Browse** — folder tree, breadcrumbs (drop targets too), back/forward (browser history works), Home with "picked up where you left off"
- **Views** — Recents, Starred, Shared, Deleted files, search with live suggestions; grid or list; sort by name, modified, size or kind; type filters
- **Select** — click, ⌘/Ctrl-click, Shift-click ranges, drag a box on empty space, select all
- **Organise** — new folder, inline rename, move/copy dialog, duplicate, cut/copy/paste, star, delete + restore + delete forever, undo (⌘Z) for everything
- **Drag & drop** — drag items onto folders, crumbs, the sidebar or Deleted files; hover a folder to spring it open; hold Alt to copy; drop files or whole folders from your desktop to upload
- **Upload** — files or folders, with a progress tray (simulated transfer)
- **Share** — invite by email with contact suggestions, roles, remove people, share links with view/edit access, copy link
- **Preview** — images, audio (waveform, scrub, loop), text, documents; ← → to step through files
- **Audio** — play from any tile or row, a persistent player bar, BPM/key tags read from sample names, WAV download of demo samples
- **Browse** — a Splice-style library of community sounds: featured packs and pack pages, filters for instrument, genre, one-shot/loop, key and BPM, search, sort, likes, arrow-key auditioning, add to your library (or drag onto any folder), and drag a sound out to your desktop or DAW as a real WAV
- **Details panel** — size, location, tempo/key, sharing, activity
- Light and dark themes, keyboard shortcuts (press `?`), works on phones

## Structure

```
index.html
css/evenflow.css   all styles, themed with CSS variables
js/icons.js        icon set + logo
js/data.js         seed library, store, persistence, undo
js/audio.js        procedural sample synth, waveforms, player, WAV export
js/catalog.js      generated community sample catalog for Browse
img/space.jpg      the night-sky backdrop (dark theme), painted by tools/make-space.html
js/app.js          the interface
```
