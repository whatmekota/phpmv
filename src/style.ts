/** The page's look, on playhound's theme variables. */
export const CSS = `
.phpmv-root { display: flex; min-height: 0; outline: none; }
.phpmv { --muted: color-mix(in srgb, var(--text) 62%, transparent); --faint: color-mix(in srgb, var(--text) 10%, transparent);
  flex: 1; display: flex; flex-direction: column; min-height: 0; min-width: 0; color: var(--text); font-size: 13px; line-height: 1.45; }
.phpmv h2 { margin: 0; font-size: 14px; font-weight: 600; }
.phpmv h3 { margin: 0 0 8px; font-size: 11px; font-weight: 600; letter-spacing: .06em; text-transform: uppercase; color: var(--muted); }
.phpmv h4 { margin: 6px 0 0; font-size: 12px; font-weight: 600; }
.phpmv p { margin: 0; }

/* Header */
.phpmv-head { display: flex; flex-wrap: wrap; align-items: center; gap: 8px 12px; padding: 10px 14px; border-bottom: 1px solid var(--border); flex: none; }
.phpmv-brand { font-weight: 700; font-size: 16px; letter-spacing: .01em; }
.phpmv-proj, .phpmv-help-wrap { position: relative; }
.phpmv-proj-btn { max-width: 280px; }
.phpmv-proj-name { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.phpmv-dirty { color: var(--accent); font-size: 10px; }
.phpmv-status { flex: 1 1 60px; min-width: 0; display: flex; align-items: center; gap: 10px; color: var(--muted); white-space: nowrap; overflow: hidden; }
.phpmv-status .phpmv-progress { flex: 0 1 200px; }
.phpmv-pop { position: absolute; top: calc(100% + 6px); z-index: 30; background: var(--bg-850, #18151d); border: 1px solid var(--border); border-radius: var(--radius-md, 10px); padding: 12px; box-shadow: 0 12px 32px rgba(0,0,0,.4); }
.phpmv-pop[hidden] { display: none; }
.phpmv-proj-menu { left: 0; width: min(380px, calc(100vw - 24px)); display: flex; flex-direction: column; gap: 10px; }
.phpmv-help { right: 0; width: min(340px, calc(100vw - 24px)); max-height: min(560px, calc(100vh - 80px)); overflow-y: auto; }
.phpmv-help-h { margin-top: 12px !important; }
.phpmv-legend { position: relative; display: inline-flex; align-items: center; justify-content: center; width: 60px; height: 16px; font-size: 11px; }
.phpmv-legend .phpmv-mark { position: relative; }
.phpmv-key { display: grid; grid-template-columns: 96px 1fr; gap: 8px; align-items: center; padding: 3px 0; }
.phpmv kbd { font: 11px ui-monospace, SFMono-Regular, Consolas, monospace; padding: 2px 6px; border: 1px solid var(--border); border-bottom-width: 2px; border-radius: 5px; background: var(--bg-900, rgba(0,0,0,.2)); justify-self: start; }
.phpmv-projects { display: flex; flex-direction: column; gap: 4px; max-height: 340px; overflow-y: auto; }
.phpmv-project { display: flex; align-items: center; gap: 10px; padding: 4px 6px; border-radius: 7px; border: 1px solid transparent; }
.phpmv-project:hover { background: var(--faint); }
.phpmv-project.phpmv-cur { border-color: var(--accent); }
.phpmv-project-open { flex: 1; min-width: 0; text-align: left; border: 0; background: none; color: var(--text); font: inherit; cursor: pointer; padding: 2px 0; }
.phpmv-project-open > div { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.phpmv-project-name { font-weight: 600; }

/* Layout */
.phpmv-main { flex: 1; display: grid; grid-template-columns: minmax(300px, 380px) minmax(0, 1fr); min-height: 0; }
.phpmv-side { display: flex; flex-direction: column; min-height: 0; border-right: 1px solid var(--border); }
.phpmv-steps { flex: 1; overflow-y: auto; padding: 12px; display: flex; flex-direction: column; gap: 12px; }
/* The stage: the picture takes what the transport, the timeline and the inspector leave (it shrinks first); a very short window scrolls. */
.phpmv-stage { container-type: inline-size; display: flex; flex-direction: column; gap: 8px; padding: 10px 14px; min-width: 0; min-height: 0; overflow-y: auto; }
.phpmv-root.phpmv-narrow { overflow-y: auto; }
.phpmv-narrow .phpmv { min-height: max-content; }
.phpmv-narrow .phpmv-main { grid-template-columns: minmax(0, 1fr); flex: none; min-height: auto; }
.phpmv-narrow .phpmv-side { min-height: auto; }
.phpmv-narrow .phpmv-side { border-right: 0; border-bottom: 1px solid var(--border); }
.phpmv-narrow .phpmv-steps { flex: none; overflow: visible; display: grid; grid-template-columns: repeat(auto-fit, minmax(min(300px, 100%), 1fr)); align-items: start; }
.phpmv-narrow .phpmv-step { min-width: 0; }
.phpmv-narrow .phpmv-foot { position: sticky; bottom: 0; z-index: 5; }
.phpmv-narrow .phpmv-stage { overflow: visible; }
.phpmv-narrow .phpmv-player { flex: none; }
.phpmv-narrow .phpmv-screen-area { flex: none; container-type: normal; display: block; }
.phpmv-narrow .phpmv-screen-wrap { width: 100%; }

/* Steps */
.phpmv-step { background: var(--bg-850, rgba(255,255,255,.03)); border: 1px solid var(--border); border-radius: var(--radius-md, 10px); padding: 12px; display: flex; flex-direction: column; gap: 10px; }
.phpmv-step-head { display: flex; align-items: center; gap: 9px; }
.phpmv-badge { width: 22px; height: 22px; flex: none; border-radius: 50%; display: inline-flex; align-items: center; justify-content: center; font-size: 12px; font-weight: 700; border: 1.5px solid var(--border); color: var(--muted); }
.phpmv-badge.phpmv-done { background: var(--accent); border-color: var(--accent); color: var(--accent-contrast, #fff); }
.phpmv-sub { font-size: 11px; font-weight: 600; letter-spacing: .05em; text-transform: uppercase; color: var(--muted); margin-top: 4px; }
.phpmv-drop { position: relative; display: flex; flex-direction: column; align-items: center; gap: 4px; padding: 18px 12px; border: 1.5px dashed color-mix(in srgb, var(--accent) 55%, var(--border)); border-radius: 10px; text-align: center; cursor: pointer; }
.phpmv-drop:hover { background: color-mix(in srgb, var(--accent) 8%, transparent); }
.phpmv-drop strong { font-size: 14px; }
.phpmv-song { display: flex; flex-direction: column; gap: 8px; }
.phpmv-song-name { font-weight: 600; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.phpmv-pmv { display: flex; gap: 10px; align-items: center; }
.phpmv-grow { flex: 1; min-width: 0; }
.phpmv-tempo { display: flex; flex-direction: column; gap: 8px; }
.phpmv-warn-text { color: color-mix(in srgb, #e8b339 75%, var(--text)); }
.phpmv-energy { width: 100%; height: 32px; display: block; border-radius: 6px; background: var(--bg-900, rgba(0,0,0,.2)); }

.phpmv-thumb { width: 72px; aspect-ratio: 16 / 9; flex: none; border-radius: 5px; background: hsl(var(--hue, 330) 35% 25%) center / cover no-repeat; }
.phpmv-thumb-sm { width: 56px; }
.phpmv-thumb-xs { width: auto; flex: 0 0 calc((100% - 28px) / 8); min-width: 0; border-radius: 4px; }
.phpmv-thumb-lg { width: 120px; }
.phpmv-picks { display: flex; flex-direction: column; max-height: 300px; overflow-y: auto; border: 1px solid var(--border); border-radius: 8px; }
.phpmv-pick { display: flex; align-items: center; gap: 8px; text-align: left; padding: 5px 8px; border: 0; border-bottom: 1px solid var(--border); background: none; color: var(--text); font: inherit; cursor: pointer; }
.phpmv-pick:last-child { border-bottom: 0; }
.phpmv-pick:hover { background: color-mix(in srgb, var(--accent) 12%, transparent); }
.phpmv-pick.phpmv-cur { background: color-mix(in srgb, var(--accent) 22%, transparent); }
.phpmv-pick-title { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.phpmv-tag { font-size: 10px; font-weight: 700; padding: 1px 5px; border-radius: 4px; background: color-mix(in srgb, var(--accent) 25%, transparent); color: var(--text); }

/* Clips */
.phpmv-tagrow { display: flex; gap: 6px; align-items: flex-start; }
.phpmv-chips { flex: 1; min-width: 0; display: flex; flex-wrap: wrap; gap: 4px; padding: 3px 4px; min-height: 30px; border: 1px solid var(--border); border-radius: 7px; background: var(--bg-900, transparent); cursor: text; }
.phpmv-chips:focus-within { border-color: var(--accent); }
.phpmv-chip { display: inline-flex; align-items: center; gap: 2px; height: 22px; padding: 0 2px 0 8px; border-radius: 11px; background: color-mix(in srgb, var(--accent) 22%, transparent); font-size: 12px; }
.phpmv-chip-x { width: 18px; height: 18px; display: inline-flex; align-items: center; justify-content: center; border: 0; border-radius: 50%; background: none; color: var(--text); cursor: pointer; padding: 0; }
.phpmv-chip-x:hover { background: var(--faint); }
.phpmv-chip-input { flex: 1; min-width: 90px; height: 22px; border: 0; outline: none; background: none; color: var(--text); font: inherit; }
.phpmv-pool { display: flex; flex-direction: column; gap: 6px; }
.phpmv-pool-strip { display: flex; gap: 4px; }
.phpmv-advice { font-size: 12px; padding: 6px 8px; border-radius: 6px; }
.phpmv-warn { background: color-mix(in srgb, #e8b339 16%, transparent); color: color-mix(in srgb, #e8b339 70%, var(--text)); }
.phpmv-error { background: color-mix(in srgb, #e5484d 16%, transparent); color: color-mix(in srgb, #e5484d 70%, var(--text)); }

/* Style */
.phpmv-paces { display: grid; grid-template-columns: repeat(auto-fit, minmax(128px, 1fr)); gap: 6px; }
.phpmv-pace { display: flex; flex-direction: column; align-items: flex-start; gap: 1px; padding: 7px 9px; text-align: left; border: 1px solid var(--border); border-radius: 8px; background: none; color: var(--text); font: inherit; cursor: pointer; }
.phpmv-pace span { font-size: 11.5px; color: var(--muted); line-height: 1.3; }
.phpmv-pace:hover { border-color: color-mix(in srgb, var(--accent) 60%, var(--border)); }
.phpmv-pace.phpmv-on { border-color: var(--accent); background: color-mix(in srgb, var(--accent) 14%, transparent); }
/* A row of choices; too many for the width, they wrap rather than being cut off. */
.phpmv-seg { display: inline-flex; flex-wrap: wrap; border: 1px solid var(--border); border-radius: 8px; overflow: hidden; flex: none; max-width: 100%; gap: 1px; background: var(--border); }
.phpmv-seg button { flex: 1 0 auto; height: 28px; padding: 0 12px; border: 0; background: var(--bg-850, #18151d); color: var(--text); font: inherit; cursor: pointer; white-space: nowrap; }
.phpmv-seg button:hover:not(.phpmv-on) { background: color-mix(in srgb, var(--text) 10%, var(--bg-850, #18151d)); }
.phpmv-seg button.phpmv-on { background: var(--accent); color: var(--accent-contrast, #fff); }
.phpmv-step > .phpmv-seg, .phpmv-field > .phpmv-seg { align-self: flex-start; }
.phpmv-modes .phpmv-seg button { height: 30px; padding: 0 16px; }
/* An effect: its name, then its strength and its length, each labelled; the two wrap when the panel is narrow. */
.phpmv-fx { display: flex; flex-direction: column; gap: 2px; }
.phpmv-fx-set { display: flex; flex-wrap: wrap; gap: 2px 14px; align-items: center; padding-left: 22px; }
.phpmv-fx-off { opacity: .55; }
.phpmv-fx-part { display: inline-flex; gap: 6px; align-items: center; min-width: 0; }
.phpmv-fx-strength { flex: 1 1 170px; }
.phpmv-fx-part .phpmv-val { min-width: 34px; }
.phpmv-ms { width: 64px; height: 26px; }

/* Controls */
.phpmv-row { display: flex; gap: 6px; align-items: center; }
.phpmv-row > .phpmv-input { flex: 1; min-width: 0; }
.phpmv-between { justify-content: space-between; }
.phpmv-field { display: flex; flex-direction: column; gap: 3px; min-width: 0; }
.phpmv-field-check { justify-content: flex-end; padding-bottom: 5px; }
.phpmv-label { font-size: 12px; color: var(--muted); }
.phpmv-hint { font-size: 11.5px; color: color-mix(in srgb, var(--text) 55%, transparent); }
.phpmv-input { box-sizing: border-box; height: 30px; padding: 0 8px; border-radius: 7px; border: 1px solid var(--border); background: var(--bg-900, transparent); color: var(--text); font: inherit; min-width: 0; width: 100%; }
.phpmv-input:focus { outline: none; border-color: var(--accent); }
.phpmv-val { min-width: 40px; text-align: right; }
.phpmv-range { flex: 1; min-width: 0; accent-color: var(--accent); }
.phpmv-check { display: inline-flex; gap: 7px; align-items: center; cursor: pointer; }
.phpmv-check input { accent-color: var(--accent); }
.phpmv-grid2, .phpmv-grid3 { display: grid; gap: 8px; }
.phpmv-grid2 { grid-template-columns: repeat(auto-fit, minmax(120px, 1fr)); }
.phpmv-grid3 { grid-template-columns: repeat(auto-fit, minmax(84px, 1fr)); }
.phpmv-more { display: flex; flex-direction: column; gap: 8px; border-top: 1px solid var(--border); padding-top: 8px; }
.phpmv-more > summary { cursor: pointer; color: var(--accent); list-style-position: inside; }
.phpmv-more[open] > summary { margin-bottom: 4px; }
/* A group of rules inside Advanced, folded until wanted. */
.phpmv-group { border: 1px solid var(--border); border-radius: 8px; padding: 0 9px; }
.phpmv-group > summary { cursor: pointer; font-weight: 600; font-size: 12.5px; padding: 7px 0; list-style-position: inside; }
.phpmv-group[open] { padding-bottom: 9px; display: flex; flex-direction: column; gap: 8px; }
.phpmv-group[open] > summary { color: var(--accent); padding-bottom: 0; }
.phpmv-keep[hidden] { display: none; }
.phpmv-btn { height: 30px; padding: 0 12px; border-radius: 7px; border: 1px solid var(--border); background: var(--bg-800, rgba(255,255,255,.06)); color: var(--text); font: inherit; font-weight: 500; cursor: pointer; display: inline-flex; align-items: center; justify-content: center; gap: 6px; white-space: nowrap; }
.phpmv-btn:hover:not(:disabled) { border-color: var(--accent); }
.phpmv-btn:disabled { opacity: .45; cursor: default; }
.phpmv-btn.phpmv-pressed { border-color: var(--accent); color: var(--accent); }
.phpmv-small { height: 26px; padding: 0 9px; font-size: 12px; }
.phpmv-primary { background: var(--accent); border-color: var(--accent); color: var(--accent-contrast, #fff); }
.phpmv-icon { width: 32px; padding: 0; flex: none; }
.phpmv-file { position: relative; overflow: hidden; }
.phpmv-file-input { position: absolute; inset: 0; opacity: 0; cursor: pointer; }
.phpmv-link { border: 0; background: none; padding: 0; color: var(--accent); font: inherit; cursor: pointer; align-self: flex-start; }
.phpmv-link:hover { text-decoration: underline; }
.phpmv-danger { color: #e5484d; }
.phpmv-muted { color: var(--muted); }
.phpmv-num { font-variant-numeric: tabular-nums; }
.phpmv-pad { padding: 8px; }
.phpmv :is(button, input, select, summary):focus-visible { outline: 2px solid var(--accent); outline-offset: 1px; }

/* The primary action, always at the foot of the sidebar */
.phpmv-foot { flex: none; display: flex; flex-direction: column; gap: 8px; padding: 12px; border-top: 1px solid var(--border); background: var(--bg-900, #121016); }
.phpmv-foot .phpmv-row > .phpmv-btn { flex: 1; }
.phpmv-make { height: 42px; font-size: 15px; font-weight: 700; letter-spacing: .01em; }
.phpmv-foot-hint { font-size: 12px; color: var(--muted); }
.phpmv-foot-hint.phpmv-reason { color: color-mix(in srgb, #e8b339 70%, var(--text)); }

/* The picture: decks stacked, the one on top showing; the guide over it until there's a plan. */
.phpmv-player { display: flex; flex-direction: column; gap: 6px; flex: 1 1 0; min-height: 170px; }
.phpmv-screen-area { flex: 1 1 0; min-height: 0; container-type: size; display: flex; align-items: center; justify-content: center; }
.phpmv-screen-wrap { position: relative; width: min(100cqw, calc(100cqh * 16 / 9)); aspect-ratio: 16 / 9; background: #000; border-radius: var(--radius-md, 10px); overflow: hidden; }
.phpmv-player:fullscreen { background: #000; padding: 0 12px 10px; gap: 6px; }
.phpmv-player:fullscreen .phpmv-screen-wrap { width: 100%; height: 100%; aspect-ratio: auto; border-radius: 0; }
.phpmv-player:fullscreen .phpmv-transport { color: #fff; }
.phpmv-screen { position: absolute; inset: 0; container-type: inline-size; }
.phpmv-deck { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: contain; background: #000; z-index: 1; }
.phpmv-deck.phpmv-on { z-index: 3; }
.phpmv-deck.phpmv-under { z-index: 2; }
/* A deck that isn't on top is not painted at all: it gets its next clip ready (a new source, a seek, its first frames) without the page's frames waiting on it, which showed as a stutter in the device's motion a moment after each cut. */
.phpmv-deck:not(.phpmv-on):not(.phpmv-under) { visibility: hidden; }
.phpmv-flash { position: absolute; inset: 0; z-index: 4; opacity: 0; pointer-events: none; background: #fff; }
.phpmv-screen.phpmv-fill .phpmv-deck, .phpmv-deck.phpmv-panel { object-fit: cover; }
/* Captions: big words on the beat, readable on any clip. */
.phpmv-caps { position: absolute; inset: 0; z-index: 5; pointer-events: none; display: flex; flex-direction: column; align-items: center; padding: 6% 5%; }
.phpmv-cap { position: absolute; left: 5%; right: 5%; text-align: center; font-family: inherit; font-weight: 900; text-transform: uppercase; letter-spacing: .03em; line-height: 1.05; color: #fff; font-size: clamp(22px, 9cqi, 120px); overflow-wrap: anywhere; }
.phpmv-cap-top { top: 7%; }
.phpmv-cap-center { top: 50%; translate: 0 -50%; }
.phpmv-cap-bottom { bottom: 9%; }
.phpmv-cap-impact { text-shadow: 0 3px 0 #000, 0 0 18px rgba(0,0,0,.75); -webkit-text-stroke: 2px #000; paint-order: stroke fill; }
.phpmv-cap-outline { color: transparent; -webkit-text-stroke: 3px #fff; text-shadow: 0 0 14px rgba(0,0,0,.6); }
.phpmv-cap-glow { color: #fff; text-shadow: 0 0 6px var(--accent), 0 0 18px var(--accent), 0 0 36px var(--accent), 0 2px 2px rgba(0,0,0,.6); }
.phpmv-screen-note { position: absolute; inset: 0; display: flex; align-items: center; justify-content: center; z-index: 5; color: rgba(255,255,255,.7); pointer-events: none; text-align: center; padding: 16px; }
.phpmv-screen-note[hidden] { display: none; }
.phpmv-guide { position: absolute; inset: 0; z-index: 6; display: flex; align-items: center; justify-content: center; padding: 20px; background: radial-gradient(ellipse at center, color-mix(in srgb, var(--accent) 10%, var(--bg-900, #121016)), var(--bg-900, #121016)); }
.phpmv-guide[hidden] { display: none; }
.phpmv-guide-card { max-width: 520px; width: 100%; display: flex; flex-direction: column; gap: 14px; align-items: center; text-align: center; color: var(--text); }
.phpmv-guide-title { font-size: 18px; font-weight: 700; overflow-wrap: anywhere; }
.phpmv-guide-steps { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 10px; text-align: left; align-self: stretch; }
.phpmv-guide-steps li { display: flex; gap: 10px; align-items: center; }
.phpmv-facts { display: flex; flex-wrap: wrap; justify-content: center; gap: 8px; }
.phpmv-fact { display: flex; flex-direction: column; align-items: center; min-width: 76px; padding: 8px 10px; border-radius: 8px; background: var(--faint); }
.phpmv-fact strong { font-size: 16px; font-variant-numeric: tabular-nums; }
.phpmv-fact span { font-size: 11px; color: var(--muted); }
.phpmv-progress { height: 4px; border-radius: 2px; background: var(--faint); overflow: hidden; }
.phpmv-progress-lg { width: 260px; height: 6px; }
.phpmv-progress > div { height: 100%; background: var(--accent); transition: width .2s; }
.phpmv-spinner { width: 28px; height: 28px; border-radius: 50%; border: 3px solid var(--faint); border-top-color: var(--accent); animation: phpmv-spin .9s linear infinite; }
@keyframes phpmv-spin { to { transform: rotate(360deg); } }

.phpmv-transport { display: flex; align-items: center; gap: 8px; flex: none; min-width: 0; }
.phpmv-time { min-width: 86px; }
.phpmv-seek { flex: 1; min-width: 80px; accent-color: var(--accent); }
.phpmv-vol { display: flex; align-items: center; gap: 2px; }
.phpmv-volume { width: 84px; accent-color: var(--accent); }
.phpmv-follow { font-size: 12px; color: var(--muted); white-space: nowrap; }
.phpmv-follow.phpmv-following::before { content: ''; display: inline-block; width: 7px; height: 7px; border-radius: 50%; background: #3ecf8e; margin-right: 6px; box-shadow: 0 0 0 3px color-mix(in srgb, #3ecf8e 25%, transparent); }
@container (max-width: 640px) {
  .phpmv-follow, .phpmv-transport .phpmv-btn:not(.phpmv-icon) { display: none; }
}

/* The timeline: cuts over the song's energy, breakdowns shaded, drops marked. */
.phpmv-tl-wrap { position: relative; flex: none; }
.phpmv-tl-tools { display: flex; align-items: center; gap: 6px; margin-bottom: 6px; min-width: 0; }
.phpmv-tl-hint { flex: 1 1 120px; text-align: right; font-size: 12px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; min-width: 0; }
.phpmv-capmenu { position: absolute; z-index: 25; padding: 4px; min-width: 130px; display: flex; flex-direction: column; }
.phpmv-menu-item { display: flex; align-items: center; gap: 8px; height: 28px; padding: 0 10px; border: 0; border-radius: 6px; background: none; color: var(--text); font: inherit; text-align: left; cursor: pointer; }
.phpmv-menu-item:hover { background: var(--faint); }
.phpmv-menu-item.phpmv-danger { color: #e5484d; }
.phpmv-tl { position: relative; height: 150px; overflow-x: auto; overflow-y: hidden; border: 1px solid var(--border); border-radius: var(--radius-md, 10px); background: var(--bg-900, rgba(0,0,0,.2)); }
.phpmv-tl-track { position: relative; height: 100%; min-width: 100%; }
.phpmv-tick { position: absolute; top: 0; height: 100%; padding: 1px 0 0 3px; border-left: 1px dashed var(--faint); font-size: 10px; color: color-mix(in srgb, var(--text) 50%, transparent); pointer-events: none; font-variant-numeric: tabular-nums; }
.phpmv-breakdown { position: absolute; top: 16px; bottom: 0; background: repeating-linear-gradient(135deg, transparent 0 6px, var(--faint) 6px 7px); pointer-events: auto; }
/* A build into a drop: rising. */
.phpmv-build { position: absolute; top: 16px; bottom: 0; background: linear-gradient(to top right, transparent 50%, color-mix(in srgb, var(--accent) 16%, transparent)); pointer-events: auto; }
.phpmv-dropmark { position: absolute; top: 0; bottom: 0; width: 2px; margin-left: -1px; background: color-mix(in srgb, var(--accent) 80%, #fff); z-index: 3; pointer-events: none; }
.phpmv-dropmark span { position: absolute; top: 1px; right: 5px; font-size: 9.5px; font-weight: 700; text-transform: uppercase; letter-spacing: .05em; color: var(--accent); }
.phpmv-tl-energy { position: absolute; left: 0; bottom: 0; height: 28px; pointer-events: none; }
.phpmv-block { position: absolute; top: 46px; bottom: 34px; padding: 0; border: 0; border-radius: 4px; cursor: pointer; color: #fff; background-color: hsl(var(--hue) 45% 32%); background-size: cover; background-position: center; box-shadow: inset 0 -5px 0 hsl(var(--hue) 75% 58%); display: flex; align-items: flex-start; justify-content: flex-end; z-index: 2; }
.phpmv-block:hover { filter: brightness(1.18); }
.phpmv-block.phpmv-run { top: calc(46px + (100% - 80px) * var(--row) / var(--rows)); bottom: auto; height: calc((100% - 80px) / var(--rows) - 2px); box-shadow: inset 0 -3px 0 hsl(var(--hue) 75% 58%); }
.phpmv-block.phpmv-held { box-shadow: inset 0 -5px 0 hsl(var(--hue) 20% 55%); }
.phpmv-block.phpmv-sel { outline: 2px solid var(--accent); outline-offset: 1px; z-index: 4; }
.phpmv-block svg { margin: 3px; filter: drop-shadow(0 0 2px rgba(0,0,0,.8)); }
/* Strokes only loosely on the beat: an amber edge on top. */
.phpmv-block.phpmv-loose { border-top: 2px solid #e8b339; }
.phpmv-mark-loose { display: inline-block; width: 26px; height: 10px; border-radius: 3px; border-top: 2px solid #e8b339; background: var(--faint); }
.phpmv-mark-int { display: inline-block; width: 26px; height: 2px; border-radius: 1px; background: var(--text); opacity: .8; }
/* A clip's strokes a minute, on the block. */
.phpmv-rate { position: absolute; left: 2px; bottom: 7px; max-width: calc(100% - 4px); padding: 0 3px; border-radius: 3px; background: rgba(0,0,0,.62); color: #fff; font-size: 9.5px; line-height: 13px; white-space: nowrap; overflow: hidden; pointer-events: none; }
.phpmv-run .phpmv-rate { bottom: 4px; line-height: 11px; }
/* The cuts as shown, a mark each: why it is there, and a dot when it lands on a stroke bottom. */
.phpmv-marks { position: absolute; left: 0; right: 0; top: 36px; height: 9px; z-index: 3; pointer-events: none; }
.phpmv-mark { position: absolute; top: 0; width: 2px; height: 9px; margin-left: -1px; border-radius: 1px; background: color-mix(in srgb, var(--text) 70%, transparent); pointer-events: auto; }
.phpmv-mark-beat { height: 5px; top: 4px; background: color-mix(in srgb, var(--text) 38%, transparent); }
.phpmv-mark-drop { width: 4px; margin-left: -2px; background: var(--accent); }
.phpmv-mark-held { width: 6px; margin-left: 0; height: 2px; top: 7px; background: color-mix(in srgb, var(--text) 38%, transparent); }
.phpmv-mark-stroke::after { content: ''; position: absolute; left: 50%; top: -3px; width: 4px; height: 4px; margin-left: -2px; border-radius: 50%; background: #3ecf8e; }
.phpmv-playhead { position: absolute; top: 0; bottom: 0; left: 0; width: 2px; margin-left: -1px; background: #fff; box-shadow: 0 0 0 1px rgba(0,0,0,.4); pointer-events: none; z-index: 5; }
.phpmv-caplane { position: absolute; left: 0; right: 0; top: 16px; height: 19px; cursor: copy; border-bottom: 1px dashed var(--faint); z-index: 1; }
.phpmv-caplane:hover { background: var(--faint); }
.phpmv-capchip { position: absolute; top: 1px; height: 17px; max-width: 120px; padding: 0 6px; border: 1px solid var(--accent); border-radius: 9px; background: color-mix(in srgb, var(--accent) 30%, var(--bg-900, #111)); color: var(--text); font: 600 10.5px/15px inherit; text-transform: uppercase; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; cursor: pointer; }
.phpmv-capchip.phpmv-sel { background: var(--accent); color: var(--accent-contrast, #fff); }
.phpmv-int { position: absolute; height: 2px; background: var(--text); opacity: .8; border-radius: 1px; pointer-events: auto; z-index: 3; }
.phpmv-capedit { flex: 1; display: flex; flex-direction: column; gap: 8px; min-width: 0; }
.phpmv-capedit .phpmv-row > .phpmv-input { flex: 1; }
.phpmv-capopts { display: flex; flex-wrap: wrap; gap: 8px 14px; }
.phpmv-prefs-wrap, .phpmv-prefs { display: flex; flex-direction: column; gap: 4px; }
.phpmv-pref { display: flex; align-items: center; gap: 8px; font-size: 12px; }
.phpmv-pref-title { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.phpmv-empty { position: absolute; top: 64px; left: 0; right: 0; text-align: center; }
.phpmv-tip { position: absolute; z-index: 20; width: min(230px, 100%); padding: 8px 10px; border-radius: 8px; background: var(--bg-850, #18151d); border: 1px solid var(--border); box-shadow: 0 8px 24px rgba(0,0,0,.4); pointer-events: none; font-size: 12px; display: flex; flex-direction: column; gap: 2px; }
.phpmv-tip[hidden] { display: none; }
.phpmv-tip strong { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }

/* The inspector of the picked cut */
/* The inspector: one compact row; the words cut short (a tooltip has them whole), the buttons down to icons when narrow. */
.phpmv-insp { display: flex; align-items: center; gap: 8px; height: 62px; padding: 6px 8px; border: 1px solid var(--border); border-radius: var(--radius-md, 10px); flex: none; min-width: 0; }
.phpmv-insp.phpmv-insp-cap { height: auto; }
.phpmv-insp-empty { padding: 0 6px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.phpmv-insp:empty { display: none; }
.phpmv-thumb-md { width: 84px; }
.phpmv-insp-text { flex: 1; min-width: 0; }
.phpmv-insp-title, .phpmv-insp-meta { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.phpmv-insp-title { font-weight: 600; }
.phpmv-insp-meta { font-size: 12px; }
.phpmv-insp-actions { display: flex; gap: 4px; flex: none; }
.phpmv-act { padding: 0 9px; }
@container (max-width: 1500px) {
  .phpmv-act .phpmv-lbl { display: none; }
  .phpmv-act { width: 32px; padding: 0; }
}
@container (max-width: 640px) {
  .phpmv-insp { height: auto; flex-wrap: wrap; }
  .phpmv-insp-actions { order: 5; flex-basis: 100%; flex-wrap: wrap; }
}
/* Phone width: everything in one column, nothing cut off; rows wrap. */
.phpmv-phone .phpmv-head { padding: 8px 10px; }
/* The export: a card over the page, the frame being recorded in it. */
.phpmv-modal { position: fixed; inset: 0; z-index: 60; display: flex; align-items: center; justify-content: center; padding: 16px; background: rgba(0,0,0,.55); }
.phpmv-modal[hidden] { display: none; }
.phpmv-modal-card { width: min(520px, 100%); max-height: 100%; overflow-y: auto; display: flex; flex-direction: column; gap: 10px; padding: 16px; background: var(--bg-850, #18151d); border: 1px solid var(--border); border-radius: var(--radius-md, 10px); box-shadow: 0 16px 48px rgba(0,0,0,.5); }
.phpmv-modal-card > h3 { margin: 0; }
.phpmv-modal-card .phpmv-field > .phpmv-seg { align-self: flex-start; }
.phpmv-modal-actions { justify-content: flex-end; flex-wrap: wrap; }
.phpmv-export-preview { aspect-ratio: 16 / 9; background: #000; border-radius: 8px; overflow: hidden; }
.phpmv-export-canvas { display: block; width: 100%; height: 100%; }
.phpmv-export-bar { height: 6px; }
.phpmv-phone .phpmv-brand { display: none; }
.phpmv-phone .phpmv-status { flex-basis: 100%; order: 9; }
.phpmv-phone .phpmv-status:empty { display: none; }
.phpmv-phone .phpmv-proj, .phpmv-phone .phpmv-help-wrap { position: static; }
.phpmv-phone .phpmv-head { position: relative; }
.phpmv-phone .phpmv-pop.phpmv-proj-menu, .phpmv-phone .phpmv-pop.phpmv-help { left: 8px; right: 8px; top: calc(100% + 4px); width: auto; }
.phpmv-phone .phpmv-proj-btn { max-width: 150px; }
.phpmv-phone .phpmv-help-wrap { margin-left: auto; }
.phpmv-phone .phpmv-steps { padding: 8px; gap: 8px; }
.phpmv-phone .phpmv-step { padding: 10px; }
.phpmv-phone .phpmv-stage { padding: 8px; }
.phpmv-phone .phpmv-foot { padding: 8px; gap: 6px; flex-direction: row; flex-wrap: wrap; align-items: center; }
.phpmv-phone .phpmv-foot-hint { flex-basis: 100%; }
.phpmv-phone .phpmv-foot-hint:not(.phpmv-reason) { display: none; }
.phpmv-phone .phpmv-make { height: 36px; flex: 1 1 120px; font-size: 14px; }
.phpmv-phone .phpmv-foot .phpmv-row { flex: 2 1 180px; }
.phpmv-phone .phpmv-foot .phpmv-btn { padding: 0 6px; min-width: 0; }
.phpmv-phone .phpmv-transport { flex-wrap: wrap; }
.phpmv-phone .phpmv-seek { order: 9; flex-basis: 100%; }
.phpmv-phone .phpmv-vol { margin-left: auto; }
.phpmv-phone .phpmv-tl-tools { flex-wrap: wrap; }
.phpmv-phone .phpmv-tl-hint { flex-basis: 100%; text-align: left; white-space: normal; }
.phpmv-phone .phpmv-player { min-height: 0; }
.phpmv-phone .phpmv-capedit .phpmv-row { flex-wrap: wrap; }
.phpmv-phone .phpmv-insp-meta { white-space: normal; }
@media (prefers-reduced-motion: reduce) {
  .phpmv-progress > div { transition: none; }
  .phpmv-spinner { animation-duration: 3s; }
}
`
