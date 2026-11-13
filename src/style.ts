/** The page's look, on playhound's theme variables. */
export const CSS = `
.phpmv-root { display: flex; min-height: 0; }
.phpmv { flex: 1; display: flex; flex-direction: column; gap: 10px; padding: 12px; min-height: 0; min-width: 0; color: var(--text); font-size: 13px; line-height: 1.45; }
.phpmv h3 { margin: 0 0 8px; font-size: 11px; font-weight: 600; letter-spacing: .06em; text-transform: uppercase; color: color-mix(in srgb, var(--text) 60%, transparent); }
.phpmv-head { display: flex; align-items: center; gap: 14px; flex-wrap: wrap; }
.phpmv-title { font-weight: 700; font-size: 16px; letter-spacing: .01em; }
.phpmv-segs { display: inline-flex; border: 1px solid var(--border); border-radius: 8px; overflow: hidden; }
.phpmv-seg { height: 28px; padding: 0 14px; border: 0; background: none; color: var(--text); font: inherit; cursor: pointer; }
.phpmv-seg + .phpmv-seg { border-left: 1px solid var(--border); }
.phpmv-seg.phpmv-on { background: var(--accent); color: var(--accent-contrast, #fff); }
.phpmv-status-wrap { flex: 1; min-width: 160px; display: flex; flex-direction: column; gap: 3px; }
.phpmv-status { color: color-mix(in srgb, var(--text) 70%, transparent); min-height: 1.45em; }
.phpmv-progress { height: 3px; border-radius: 2px; background: color-mix(in srgb, var(--text) 12%, transparent); overflow: hidden; max-width: 320px; }
.phpmv-progress[hidden] { display: none; }
.phpmv-progress > div { height: 100%; width: 0; background: var(--accent); transition: width .2s; }

.phpmv-main { flex: 1; display: grid; grid-template-columns: minmax(280px, 340px) minmax(0, 1fr); gap: 12px; min-height: 0; }
.phpmv-setup { display: flex; flex-direction: column; gap: 10px; overflow-y: auto; min-height: 0; padding-right: 2px; }
.phpmv-stage { display: flex; flex-direction: column; gap: 8px; min-width: 0; min-height: 0; overflow-y: auto; }
@media (max-width: 900px) {
  .phpmv-main { grid-template-columns: minmax(0, 1fr); overflow-y: auto; }
  .phpmv-setup, .phpmv-stage { overflow: visible; }
}

.phpmv-card { background: var(--bg-850, rgba(255,255,255,.03)); border: 1px solid var(--border); border-radius: var(--radius-md, 10px); padding: 12px; display: flex; flex-direction: column; gap: 8px; }
.phpmv-row { display: flex; gap: 6px; align-items: center; }
.phpmv-row > .phpmv-input { flex: 1; min-width: 0; }
.phpmv-actions .phpmv-btn { flex: 1; }
.phpmv-field { display: flex; flex-direction: column; gap: 3px; }
.phpmv-label { font-size: 12px; color: color-mix(in srgb, var(--text) 70%, transparent); }
.phpmv-hint { font-size: 11.5px; color: color-mix(in srgb, var(--text) 55%, transparent); }
.phpmv-input { height: 30px; padding: 0 8px; border-radius: 7px; border: 1px solid var(--border); background: var(--bg-900, transparent); color: var(--text); font: inherit; min-width: 0; }
.phpmv-input:focus { outline: none; border-color: var(--accent); }
.phpmv-narrow { flex: 0 0 64px; }
.phpmv-val { min-width: 44px; text-align: right; }
.phpmv-grid2, .phpmv-grid3 { display: grid; gap: 6px; }
.phpmv-grid2 { grid-template-columns: 1fr 1fr; }
.phpmv-grid3 { grid-template-columns: 1fr 1fr 1fr; }
.phpmv-more { display: flex; flex-direction: column; gap: 8px; }
.phpmv-more > summary { cursor: pointer; color: var(--accent); }
.phpmv-more[open] { padding-bottom: 4px; }
.phpmv-more h4 { margin: 12px 0 0; font-size: 12px; font-weight: 600; }
.phpmv-more p.phpmv-hint, .phpmv-card > p.phpmv-hint { margin: 0; }
.phpmv-fx { display: grid; grid-template-columns: minmax(0, 1.3fr) minmax(0, 1fr) 64px auto; gap: 6px; align-items: center; }
.phpmv-ms { width: 64px; }
.phpmv-range { flex: 1; accent-color: var(--accent); }
.phpmv-check { display: inline-flex; gap: 7px; align-items: center; cursor: pointer; }
.phpmv-check input { accent-color: var(--accent); }
.phpmv-btn { height: 30px; padding: 0 12px; border-radius: 7px; border: 1px solid var(--border); background: var(--bg-800, rgba(255,255,255,.06)); color: var(--text); font: inherit; font-weight: 500; cursor: pointer; display: inline-flex; align-items: center; justify-content: center; gap: 6px; white-space: nowrap; }
.phpmv-btn:hover:not(:disabled) { border-color: var(--accent); }
.phpmv-btn:disabled { opacity: .45; cursor: default; }
.phpmv-btn:focus-visible, .phpmv-seg:focus-visible, .phpmv-block:focus-visible, .phpmv-pick:focus-visible { outline: 2px solid var(--accent); outline-offset: 1px; }
.phpmv-primary { background: var(--accent); border-color: var(--accent); color: var(--accent-contrast, #fff); }
.phpmv-icon { width: 34px; padding: 0; flex: none; }
.phpmv-file { position: relative; overflow: hidden; }
.phpmv-file-input { position: absolute; inset: 0; opacity: 0; cursor: pointer; }
.phpmv-link { border: 0; background: none; padding: 0; color: var(--accent); font: inherit; cursor: pointer; }
.phpmv-link:hover { text-decoration: underline; }
.phpmv-danger { color: #e5484d; }
.phpmv-muted { color: color-mix(in srgb, var(--text) 62%, transparent); }
.phpmv-num { font-variant-numeric: tabular-nums; }
.phpmv-pad { padding: 8px; }
.phpmv-count { font-size: 12px; }

.phpmv-picked { font-weight: 600; overflow-wrap: anywhere; }
.phpmv-picks { display: flex; flex-direction: column; max-height: 220px; overflow-y: auto; border: 1px solid var(--border); border-radius: 7px; }
.phpmv-pick { display: flex; justify-content: space-between; gap: 8px; text-align: left; padding: 5px 8px; border: 0; border-bottom: 1px solid var(--border); background: none; color: var(--text); font: inherit; cursor: pointer; }
.phpmv-pick:last-child { border-bottom: 0; }
.phpmv-pick:hover { background: color-mix(in srgb, var(--accent) 14%, transparent); }
.phpmv-pick.phpmv-cur { background: color-mix(in srgb, var(--accent) 22%, transparent); }
.phpmv-pick-title { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }

.phpmv-projects { display: flex; flex-direction: column; gap: 6px; }
.phpmv-project { display: flex; align-items: center; gap: 10px; padding: 6px 8px; border-radius: 7px; border: 1px solid var(--border); }
.phpmv-project.phpmv-cur { border-color: var(--accent); }
.phpmv-project-name { flex: 1; min-width: 0; }
.phpmv-project-name > div { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }

/* The picture: decks stacked, the one on top showing. */
.phpmv-screen-wrap { position: relative; width: 100%; aspect-ratio: 16 / 9; max-height: 58vh; background: #000; border-radius: var(--radius-md, 10px); overflow: hidden; flex: none; }
.phpmv-screen-wrap:fullscreen { max-height: none; aspect-ratio: auto; border-radius: 0; }
.phpmv-screen { position: absolute; inset: 0; }
.phpmv-deck { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: contain; background: #000; z-index: 1; }
.phpmv-deck.phpmv-on { z-index: 3; }
.phpmv-deck.phpmv-under { z-index: 2; }
.phpmv-flash { position: absolute; inset: 0; z-index: 4; opacity: 0; pointer-events: none; background: #fff; }
.phpmv-screen.phpmv-fill .phpmv-deck { object-fit: cover; }
.phpmv-screen-note { position: absolute; inset: 0; display: flex; align-items: center; justify-content: center; z-index: 5; color: rgba(255,255,255,.7); pointer-events: none; text-align: center; padding: 16px; }
.phpmv-screen-note[hidden] { display: none; }

.phpmv-transport { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.phpmv-time { min-width: 92px; }
.phpmv-seek { flex: 1; min-width: 120px; accent-color: var(--accent); }
.phpmv-follow { font-size: 12px; color: color-mix(in srgb, var(--text) 62%, transparent); }
.phpmv-follow.phpmv-following::before { content: ''; display: inline-block; width: 7px; height: 7px; border-radius: 50%; background: #3ecf8e; margin-right: 6px; box-shadow: 0 0 0 3px color-mix(in srgb, #3ecf8e 25%, transparent); }

/* The timeline: a block per cut, the clip's thumbnail with its colour along the bottom. */
.phpmv-tl { position: relative; height: 96px; overflow-x: auto; overflow-y: hidden; border: 1px solid var(--border); border-radius: var(--radius-md, 10px); background: var(--bg-900, rgba(0,0,0,.2)); flex: none; }
.phpmv-tl-track { position: relative; height: 100%; min-width: 100%; }
.phpmv-tick { position: absolute; top: 0; height: 100%; padding: 1px 0 0 3px; border-left: 1px dashed color-mix(in srgb, var(--text) 14%, transparent); font-size: 10px; color: color-mix(in srgb, var(--text) 50%, transparent); pointer-events: none; font-variant-numeric: tabular-nums; }
.phpmv-block { position: absolute; top: 18px; bottom: 8px; padding: 0; border: 0; border-radius: 4px; cursor: pointer; color: #fff; background-color: hsl(var(--hue) 45% 32%); background-size: cover; background-position: center; box-shadow: inset 0 -5px 0 hsl(var(--hue) 75% 58%); display: flex; align-items: flex-start; justify-content: flex-end; }
.phpmv-block:hover { filter: brightness(1.15); }
.phpmv-block.phpmv-run { top: calc(18px + (100% - 26px) * var(--row) / var(--rows)); bottom: auto; height: calc((100% - 26px) / var(--rows) - 2px); box-shadow: inset 0 -3px 0 hsl(var(--hue) 75% 58%); }
.phpmv-block.phpmv-held { box-shadow: inset 0 -5px 0 hsl(var(--hue) 20% 55%); }
.phpmv-block.phpmv-sel { outline: 2px solid var(--accent); outline-offset: 1px; z-index: 2; }
.phpmv-block svg { margin: 3px; filter: drop-shadow(0 0 2px rgba(0,0,0,.8)); }
.phpmv-playhead { position: absolute; top: 0; bottom: 0; left: 0; width: 2px; margin-left: -1px; background: var(--accent); pointer-events: none; z-index: 4; }
.phpmv-empty { position: absolute; top: 24px; left: 0; right: 0; text-align: center; }

.phpmv-cut { display: grid; grid-template-columns: 128px minmax(0, 1fr) auto; gap: 12px; align-items: center; min-height: 72px; }
.phpmv-cut > .phpmv-muted:only-child { grid-column: 1 / -1; }
.phpmv-cut-thumb { width: 128px; aspect-ratio: 16 / 9; border-radius: 6px; background-color: hsl(var(--hue) 45% 32%); background-size: cover; background-position: center; box-shadow: inset 0 -4px 0 hsl(var(--hue) 75% 58%); }
.phpmv-cut-title { font-weight: 600; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.phpmv-cut-actions { display: flex; gap: 6px; flex-wrap: wrap; justify-content: flex-end; }
@media (max-width: 700px) {
  .phpmv-cut { grid-template-columns: 96px minmax(0, 1fr); }
  .phpmv-cut-thumb { width: 96px; }
  .phpmv-cut-actions { grid-column: 1 / -1; justify-content: flex-start; }
}
@media (prefers-reduced-motion: reduce) {
  .phpmv-progress > div { transition: none; }
}
`
