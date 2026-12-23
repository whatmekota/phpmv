/**
 * The page's look, on playhound's theme variables, the way playhound's own
 * views are drawn: raised cards on the panel background, a sliding-pill
 * segmented control, switches, thin filled sliders, ghost icon buttons that
 * light up when on, and a player dock under the picture. Every variable has
 * a fallback for a theme (or an older playhound) without it.
 */
export const CSS = `
.phpmv-root { display: flex; min-height: 0; outline: none; }
.phpmv {
  --fg: var(--text);
  --muted: var(--text-muted, color-mix(in srgb, var(--text) 62%, transparent));
  --dimmer: var(--text-faint, color-mix(in srgb, var(--text) 40%, transparent));
  --faint: color-mix(in srgb, var(--text) 8%, transparent);
  --hover: color-mix(in srgb, var(--text) 7%, transparent);
  --line: var(--border, rgba(255,255,255,.07));
  --line-strong: var(--border-strong, color-mix(in srgb, var(--text) 13%, transparent));
  --soft: var(--accent-soft, color-mix(in srgb, var(--accent) 16%, transparent));
  --acc: var(--accent-light, var(--accent));
  --r-sm: var(--radius-sm, 6px);
  --r-md: var(--radius-md, 10px);
  --r-lg: var(--radius-lg, 14px);
  --sh-sm: var(--shadow-sm, 0 1px 2px rgba(0,0,0,.25));
  --sh-lg: var(--shadow-lg, 0 18px 48px -12px rgba(0,0,0,.55), 0 4px 12px -4px rgba(0,0,0,.3));
  --sh-pop: var(--shadow-pop, 0 0 0 1px var(--line-strong), 0 18px 48px -12px rgba(0,0,0,.55));
  --ease: var(--ease-out, cubic-bezier(.16, 1, .3, 1));
  --ok-c: var(--ok, #34d399);
  --warn-c: var(--warn, #fbbf24);
  --danger-c: var(--danger, #f43f5e);
  --s900: var(--bg-900, #0e0e12);
  --s850: var(--bg-850, #131318);
  --s800: var(--bg-800, #1a1a21);
  --s700: var(--bg-700, #24242d);
  --s600: var(--bg-600, #30303b);
  flex: 1; display: flex; flex-direction: column; min-height: 0; min-width: 0; color: var(--fg); font-size: 13px; line-height: 1.45; }
.phpmv h2 { margin: 0; font-size: 13.5px; font-weight: 600; letter-spacing: -.005em; }
.phpmv h3 { margin: 0 0 8px; font-size: 10.5px; font-weight: 600; letter-spacing: .08em; text-transform: uppercase; color: var(--dimmer); }
.phpmv h4 { margin: 6px 0 0; font-size: 12px; font-weight: 600; }
.phpmv p { margin: 0; }
.phpmv svg { flex: none; }

/* ── Header ─────────────────────────────────────────────────────────────── */
.phpmv-head { display: flex; flex-wrap: wrap; align-items: center; gap: 8px 12px; padding: 10px 16px; border-bottom: 1px solid var(--line); flex: none; }
.phpmv-brand { display: inline-flex; align-items: center; gap: 9px; font-weight: 650; font-size: 15px; letter-spacing: -.01em; white-space: nowrap; }
.phpmv-brand-mark { width: 28px; height: 28px; border-radius: var(--r-md); display: inline-flex; align-items: center; justify-content: center; color: var(--acc); background: var(--soft); box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--accent) 30%, transparent); }
.phpmv-proj, .phpmv-help-wrap { position: relative; }
.phpmv-proj-btn { max-width: 280px; }
.phpmv-proj-name { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.phpmv-dirty { color: var(--accent); font-size: 9px; }
.phpmv-status { flex: 1 1 60px; min-width: 0; display: flex; align-items: center; gap: 10px; color: var(--muted); white-space: nowrap; overflow: hidden; font-size: 12px; }
.phpmv-status .phpmv-progress { flex: 0 1 200px; }
.phpmv-pop { position: absolute; top: calc(100% + 6px); z-index: 30; background: var(--s850); border-radius: var(--r-lg); padding: 12px; box-shadow: var(--sh-pop); }
.phpmv-pop[hidden] { display: none; }
/* Popovers, the timeline's tip and the export dialog come in, as playhound's own do: opacity and transform only, and only on the way in. */
@keyframes phpmv-pop-in { from { opacity: 0; transform: translateY(4px) scale(.97); } }
@keyframes phpmv-fade-in { from { opacity: 0; } }
@keyframes phpmv-rise-in { from { opacity: 0; transform: translateY(12px) scale(.98); } }
.phpmv-pop:not([hidden]) { animation: phpmv-pop-in var(--dur-fast, 140ms) var(--ease); }
.phpmv-proj-menu { left: 0; width: min(380px, calc(100vw - 24px)); display: flex; flex-direction: column; gap: 10px; }
.phpmv-help { right: 0; width: min(360px, calc(100vw - 24px)); max-height: min(580px, calc(100vh - 80px)); overflow-y: auto; }
.phpmv-help-h { margin-top: 12px !important; }
.phpmv-legend { position: relative; display: inline-flex; align-items: center; justify-content: center; width: 60px; height: 16px; font-size: 11px; }
.phpmv-legend .phpmv-mark { position: relative; }
.phpmv-key { display: grid; grid-template-columns: 96px 1fr; gap: 8px; align-items: center; padding: 3px 0; font-size: 12.5px; }
.phpmv kbd { font: 500 11px ui-monospace, SFMono-Regular, Consolas, monospace; padding: 2px 6px; border: 1px solid var(--line-strong); border-bottom-width: 2px; border-radius: 5px; background: var(--s800); justify-self: start; white-space: nowrap; }
.phpmv-projects { display: flex; flex-direction: column; gap: 2px; max-height: 340px; overflow-y: auto; }
.phpmv-project { display: flex; align-items: center; gap: 10px; padding: 4px 8px; border-radius: var(--r-md); border: 1px solid transparent; transition: background-color .15s; }
.phpmv-project:hover { background: var(--hover); }
.phpmv-project.phpmv-cur { background: var(--soft); }
.phpmv-project-open { flex: 1; min-width: 0; text-align: left; border: 0; background: none; color: var(--fg); font: inherit; cursor: pointer; padding: 2px 0; }
.phpmv-project-open > div { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.phpmv-project-name { font-weight: 600; }

/* ── Layout ─────────────────────────────────────────────────────────────── */
.phpmv-main { flex: 1; display: grid; grid-template-columns: minmax(300px, 380px) minmax(0, 1fr); min-height: 0; }
.phpmv-side { display: flex; flex-direction: column; min-height: 0; border-right: 1px solid var(--line); background: color-mix(in srgb, var(--s900) 70%, transparent); }
.phpmv-steps { flex: 1; overflow-y: auto; overscroll-behavior: contain; padding: 12px; display: flex; flex-direction: column; gap: 10px; }
/* The stage: the picture takes what the transport, the timeline and the inspector leave (it shrinks first); a very short window scrolls. */
.phpmv-stage { container-type: inline-size; display: flex; flex-direction: column; gap: 10px; padding: 12px 16px; min-width: 0; min-height: 0; overflow-y: auto; }
.phpmv-root.phpmv-narrow { overflow-y: auto; }
.phpmv-narrow .phpmv { min-height: max-content; }
.phpmv-narrow .phpmv-main { grid-template-columns: minmax(0, 1fr); flex: none; min-height: auto; }
.phpmv-narrow .phpmv-side { min-height: auto; border-right: 0; border-bottom: 1px solid var(--line); }
.phpmv-narrow .phpmv-steps { flex: none; overflow: visible; display: grid; grid-template-columns: repeat(auto-fit, minmax(min(300px, 100%), 1fr)); align-items: start; }
.phpmv-narrow .phpmv-step { min-width: 0; }
.phpmv-narrow .phpmv-foot { position: sticky; bottom: 0; z-index: 5; }
.phpmv-narrow .phpmv-stage { overflow: visible; }
.phpmv-narrow .phpmv-player { flex: none; }
.phpmv-narrow .phpmv-screen-area { flex: none; container-type: normal; display: block; }
.phpmv-narrow .phpmv-screen-wrap { width: 100%; }

/* ── Steps: cards ───────────────────────────────────────────────────────── */
.phpmv-step { background: var(--s850); border: 1px solid var(--line); border-radius: var(--r-lg); padding: 14px; display: flex; flex-direction: column; gap: 12px; }
.phpmv-step-head { display: flex; align-items: center; gap: 9px; }
.phpmv-badge { width: 20px; height: 20px; flex: none; border-radius: 50%; display: inline-flex; align-items: center; justify-content: center; font-size: 11px; font-weight: 650; box-shadow: inset 0 0 0 1.5px var(--line-strong); color: var(--muted); }
.phpmv-badge.phpmv-done { background: var(--accent); box-shadow: 0 4px 12px -4px var(--accent); color: var(--accent-contrast, #fff); }
.phpmv-sub { font-size: 10.5px; font-weight: 600; letter-spacing: .08em; text-transform: uppercase; color: var(--dimmer); margin-top: 4px; }
.phpmv-subcard { display: flex; flex-direction: column; gap: 10px; padding: 10px; border-radius: var(--r-md); background: color-mix(in srgb, var(--s800) 70%, transparent); }
.phpmv-drop { position: relative; display: flex; flex-direction: column; align-items: center; gap: 4px; padding: 20px 12px; border: 1.5px dashed color-mix(in srgb, var(--accent) 50%, var(--line-strong)); border-radius: var(--r-lg); text-align: center; cursor: pointer; transition: background-color .15s, border-color .15s; }
.phpmv-drop:hover { background: var(--soft); border-color: var(--accent); }
.phpmv-drop strong { font-size: 14px; }
.phpmv-song { display: flex; flex-direction: column; gap: 10px; }
.phpmv-song-name { font-weight: 600; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.phpmv-pmv { display: flex; gap: 10px; align-items: center; }
.phpmv-grow { flex: 1; min-width: 0; }
.phpmv-tempo { display: flex; flex-direction: column; gap: 10px; }
.phpmv-warn-text { color: color-mix(in srgb, var(--warn-c) 80%, var(--fg)); }
.phpmv-energy { width: 100%; height: 32px; display: block; border-radius: var(--r-sm); background: var(--s900); }

.phpmv-thumb { width: 72px; aspect-ratio: 16 / 9; flex: none; border-radius: var(--r-sm); background: hsl(var(--hue, 330) 35% 25%) center / cover no-repeat; box-shadow: inset 0 0 0 1px var(--line); }
.phpmv-thumb-sm { width: 56px; }
.phpmv-thumb-xs { width: auto; flex: 0 0 calc((100% - 28px) / 8); min-width: 0; border-radius: 4px; }
.phpmv-thumb-lg { width: 120px; }
.phpmv-picks { display: flex; flex-direction: column; max-height: 300px; overflow-y: auto; border: 1px solid var(--line); border-radius: var(--r-md); padding: 3px; gap: 1px; }
.phpmv-pick { display: flex; align-items: center; gap: 8px; text-align: left; padding: 5px 7px; border: 0; border-radius: var(--r-sm); background: none; color: var(--fg); font: inherit; cursor: pointer; }
.phpmv-pick:hover { background: var(--hover); }
.phpmv-pick.phpmv-cur { background: var(--soft); }
.phpmv-pick-title { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.phpmv-tag { font-size: 10px; font-weight: 650; padding: 1px 6px; border-radius: 999px; background: var(--soft); color: var(--acc); }

/* Clips */
.phpmv-tagrow { display: flex; gap: 6px; align-items: flex-start; }
.phpmv-chips { flex: 1; min-width: 0; display: flex; flex-wrap: wrap; gap: 4px; padding: 4px; min-height: 32px; box-sizing: border-box; border: 1px solid var(--line-strong); border-radius: var(--r-md); background: var(--s900); cursor: text; transition: border-color .15s, box-shadow .15s; }
.phpmv-chips:focus-within { border-color: var(--accent); box-shadow: 0 0 0 3px var(--soft); }
.phpmv-chip { display: inline-flex; align-items: center; gap: 2px; height: 22px; padding: 0 2px 0 9px; border-radius: 999px; background: var(--soft); color: var(--acc); font-size: 12px; font-weight: 500; }
.phpmv-chip-x { width: 18px; height: 18px; display: inline-flex; align-items: center; justify-content: center; border: 0; border-radius: 50%; background: none; color: inherit; cursor: pointer; padding: 0; opacity: .7; }
.phpmv-chip-x:hover { background: var(--hover); opacity: 1; }
.phpmv-chip-input { flex: 1; min-width: 90px; height: 22px; border: 0; outline: none; background: none; color: var(--fg); font: inherit; padding: 0 4px; }
.phpmv-pool { display: flex; flex-direction: column; gap: 6px; }
.phpmv-pool-strip { display: flex; gap: 4px; }
.phpmv-advice { font-size: 12px; padding: 7px 9px; border-radius: var(--r-md); }
.phpmv-warn { background: color-mix(in srgb, var(--warn-c) 12%, transparent); color: color-mix(in srgb, var(--warn-c) 80%, var(--fg)); }
.phpmv-error { background: color-mix(in srgb, var(--danger-c) 12%, transparent); color: color-mix(in srgb, var(--danger-c) 80%, var(--fg)); }

/* Style */
.phpmv-paces { display: grid; grid-template-columns: repeat(auto-fit, minmax(128px, 1fr)); gap: 6px; }
.phpmv-pace { display: flex; flex-direction: column; align-items: flex-start; gap: 1px; padding: 8px 10px; text-align: left; border: 1px solid var(--line); border-radius: var(--r-md); background: none; color: var(--fg); font: inherit; cursor: pointer; transition: background-color .15s, border-color .15s, transform .15s; }
.phpmv-pace strong { font-size: 12.5px; font-weight: 600; }
.phpmv-pace span { font-size: 11px; color: var(--muted); line-height: 1.3; }
.phpmv-pace:hover { background: var(--hover); }
.phpmv-pace:active { transform: scale(.98); }
.phpmv-pace.phpmv-on { border-color: color-mix(in srgb, var(--accent) 55%, transparent); background: var(--soft); }
.phpmv-pace.phpmv-on strong { color: var(--acc); }
/* Segmented, as playhound's: a well with the picked option raised in it. Too many for the width, they wrap. */
.phpmv-seg { display: inline-flex; flex-wrap: wrap; gap: 2px; padding: 2px; border-radius: var(--r-md); background: color-mix(in srgb, var(--bg-base, #08080a) 60%, transparent); box-shadow: inset 0 0 0 1px var(--line); flex: none; max-width: 100%; box-sizing: border-box; }
.phpmv-seg button { flex: 1 0 auto; height: 26px; padding: 0 10px; border: 0; border-radius: calc(var(--r-md) - 2px); background: none; color: var(--muted); font: inherit; font-size: 12.5px; font-weight: 500; cursor: pointer; white-space: nowrap; transition: color .15s, background-color .2s, box-shadow .2s; }
.phpmv-seg button:hover:not(.phpmv-on) { color: var(--fg); }
.phpmv-seg button.phpmv-on { background: var(--s700); color: var(--fg); box-shadow: var(--sh-sm); }
.phpmv-step > .phpmv-seg, .phpmv-field > .phpmv-seg { align-self: flex-start; }
.phpmv-modes .phpmv-seg button { height: 28px; padding: 0 14px; }
/* An effect: its switch, then its strength and its length, each labelled; the two wrap when the panel is narrow. */
.phpmv-fx { display: flex; flex-direction: column; gap: 4px; }
.phpmv-fx-set { display: flex; flex-wrap: wrap; gap: 2px 14px; align-items: center; padding-left: 2px; }
.phpmv-fx-off { opacity: .45; }
.phpmv-fx-part { display: inline-flex; gap: 6px; align-items: center; min-width: 0; }
.phpmv-fx-strength { flex: 1 1 170px; }
.phpmv-fx-part .phpmv-val { min-width: 34px; }
.phpmv-ms { width: 64px; height: 26px !important; }

/* ── Controls ───────────────────────────────────────────────────────────── */
.phpmv-row { display: flex; gap: 6px; align-items: center; }
.phpmv-row > .phpmv-input { flex: 1; min-width: 0; }
.phpmv-between { justify-content: space-between; }
.phpmv-field { display: flex; flex-direction: column; gap: 5px; min-width: 0; }
.phpmv-field-check { justify-content: flex-end; padding-bottom: 6px; }
.phpmv-label { font-size: 12px; font-weight: 500; color: var(--muted); }
.phpmv-hint { font-size: 11.5px; line-height: 1.4; color: var(--dimmer); }
.phpmv-input { box-sizing: border-box; height: 32px; padding: 0 10px; border-radius: var(--r-md); border: 1px solid var(--line-strong); background: var(--s900); color: var(--fg); font: inherit; min-width: 0; width: 100%; transition: border-color .15s, box-shadow .15s; }
.phpmv-input:focus { outline: none; border-color: var(--accent); box-shadow: 0 0 0 3px var(--soft); }
select.phpmv-input { cursor: pointer; }
.phpmv-val { min-width: 40px; text-align: right; font-size: 11.5px; color: var(--fg); }
.phpmv-range { flex: 1; min-width: 0; }
/* Sliders: a thin track filled to the value (--pct), a round thumb. */
.phpmv input[type=range] { -webkit-appearance: none; appearance: none; background: transparent; height: 16px; margin: 0; cursor: pointer; min-width: 0; }
.phpmv input[type=range]::-webkit-slider-runnable-track { height: 4px; border-radius: 999px; background: linear-gradient(to right, var(--accent) 0%, var(--accent) var(--pct, 0%), var(--s700) var(--pct, 0%), var(--s700) 100%); }
.phpmv input[type=range]::-webkit-slider-thumb { -webkit-appearance: none; appearance: none; width: 14px; height: 14px; margin-top: -5px; border-radius: 50%; background: var(--surface-50, #f8f8fa); box-shadow: 0 0 0 1px rgba(0,0,0,.15), var(--sh-sm); transition: transform .12s var(--ease); }
.phpmv input[type=range]:hover::-webkit-slider-thumb { transform: scale(1.15); }
.phpmv input[type=range]:focus-visible { outline: none; }
.phpmv input[type=range]:focus-visible::-webkit-slider-thumb { box-shadow: 0 0 0 4px var(--soft); }
.phpmv input[type=range]:disabled { opacity: .4; cursor: default; }
.phpmv input[type=range]::-moz-range-track { height: 4px; border-radius: 999px; background: var(--s700); }
.phpmv input[type=range]::-moz-range-progress { height: 4px; border-radius: 999px; background: var(--accent); }
.phpmv input[type=range]::-moz-range-thumb { width: 14px; height: 14px; border: 0; border-radius: 50%; background: var(--surface-50, #f8f8fa); }
/* Switches: words on the left, the switch on the right. */
.phpmv-check { display: flex; gap: 12px; align-items: center; justify-content: space-between; cursor: pointer; font-size: 13px; min-width: 0; }
.phpmv-check-text { min-width: 0; }
/* Specific enough to beat playhound's own input[type=checkbox] (14 by 14), which squashed the track under the knob. */
.phpmv input[type=checkbox].phpmv-switch { -webkit-appearance: none; appearance: none; position: relative; flex: none; box-sizing: border-box; width: 28px; min-width: 28px; height: 16px; margin: 0; padding: 0; border: 0; border-radius: 999px; background: var(--s600); cursor: pointer; transition: background-color .2s; }
.phpmv input[type=checkbox].phpmv-switch::before { content: ''; position: absolute; top: 2px; left: 2px; width: 12px; height: 12px; border-radius: 50%; background: #fff; box-shadow: var(--sh-sm); transition: transform .25s var(--ease-spring, cubic-bezier(.34, 1.56, .64, 1)); }
.phpmv input[type=checkbox].phpmv-switch:checked { background: var(--accent); }
.phpmv input[type=checkbox].phpmv-switch:checked::before { transform: translateX(12px); }
.phpmv-grid2, .phpmv-grid3 { display: grid; gap: 10px; }
.phpmv-grid2 { grid-template-columns: repeat(auto-fit, minmax(120px, 1fr)); }
.phpmv-grid3 { grid-template-columns: repeat(auto-fit, minmax(84px, 1fr)); }
/* Folds: a chevron that turns, the words lit when open. */
.phpmv-more { display: flex; flex-direction: column; gap: 10px; border-top: 1px solid var(--line); padding-top: 10px; }
.phpmv-more > summary, .phpmv-group > summary { list-style: none; cursor: pointer; display: flex; align-items: center; gap: 7px; border-radius: var(--r-sm); transition: color .15s; }
.phpmv-more > summary::-webkit-details-marker, .phpmv-group > summary::-webkit-details-marker { display: none; }
.phpmv-more > summary::before, .phpmv-group > summary::before { content: ''; width: 5px; height: 5px; flex: none; border-right: 1.5px solid currentColor; border-bottom: 1.5px solid currentColor; transform: rotate(-45deg); transition: transform .2s var(--ease); margin: 0 2px; opacity: .7; }
.phpmv-more[open] > summary::before, .phpmv-group[open] > summary::before { transform: rotate(45deg); }
.phpmv-more > summary { font-size: 12.5px; font-weight: 500; color: var(--muted); }
.phpmv-more > summary:hover, .phpmv-more[open] > summary { color: var(--fg); }
/* A group of rules inside Advanced, folded until wanted. */
.phpmv-group { border-radius: var(--r-md); padding: 0 10px; background: color-mix(in srgb, var(--s800) 60%, transparent); }
.phpmv-group > summary { font-weight: 600; font-size: 12.5px; padding: 8px 0; }
.phpmv-group[open] { padding-bottom: 10px; display: flex; flex-direction: column; gap: 10px; }
.phpmv-group[open] > summary { color: var(--acc); padding-bottom: 0; }
.phpmv-keep[hidden] { display: none; }
/* Buttons: secondary by default; primary, ghost and on as playhound has them. */
.phpmv-btn { box-sizing: border-box; height: 32px; padding: 0 12px; border-radius: var(--r-md); border: 1px solid var(--line-strong); background: var(--s800); color: var(--fg); font: inherit; font-size: 12.5px; font-weight: 500; cursor: pointer; display: inline-flex; align-items: center; justify-content: center; gap: 6px; white-space: nowrap; transition: background-color .15s, color .15s, transform .15s, box-shadow .15s, filter .15s; }
.phpmv-btn:hover:not(:disabled) { background: var(--s700); }
.phpmv-btn:active:not(:disabled) { transform: scale(.97); }
.phpmv-btn:disabled { opacity: .4; cursor: default; }
.phpmv-btn.phpmv-pressed, .phpmv-btn.phpmv-on { color: var(--acc); background: var(--soft); border-color: transparent; }
.phpmv-small { height: 26px; padding: 0 9px; font-size: 12px; border-radius: var(--r-sm); }
.phpmv-primary { background: var(--accent) !important; border-color: transparent; color: var(--accent-contrast, #fff) !important; box-shadow: 0 1px 0 rgba(255,255,255,.18) inset, 0 6px 16px -6px var(--accent); }
.phpmv-primary:hover:not(:disabled) { filter: brightness(1.1); }
.phpmv-icon { width: 32px; padding: 0; flex: none; }
.phpmv-icon.phpmv-sm { width: 28px; height: 28px; }
.phpmv-ghost { background: none; border-color: transparent; color: var(--muted); }
.phpmv-ghost:hover:not(:disabled) { background: var(--hover); color: var(--fg); }
.phpmv-file { position: relative; overflow: hidden; }
.phpmv-file-input { position: absolute; inset: 0; opacity: 0; cursor: pointer; }
.phpmv-link { border: 0; background: none; padding: 0; color: var(--acc); font: inherit; cursor: pointer; align-self: flex-start; }
.phpmv-link:hover { text-decoration: underline; }
.phpmv-danger { color: var(--danger-c); }
.phpmv-muted { color: var(--muted); }
.phpmv-num { font-variant-numeric: tabular-nums; }
.phpmv-pad { padding: 8px; }
.phpmv :is(button, input, select, summary):focus-visible { outline: 2px solid color-mix(in srgb, var(--accent) 60%, transparent); outline-offset: 1px; }

/* ── The sidebar's foot: Make, and keeping it ───────────────────────────── */
.phpmv-foot { flex: none; display: flex; flex-direction: column; gap: 8px; padding: 12px; border-top: 1px solid var(--line); background: var(--s900); }
.phpmv-foot .phpmv-row > .phpmv-btn { flex: 1; min-width: 0; }
.phpmv-make-row > .phpmv-btn { height: 40px; }
.phpmv-make-row > .phpmv-make { flex: 1 1 auto; font-size: 14px; font-weight: 650; letter-spacing: .005em; }
.phpmv-make-row > .phpmv-btn:not(.phpmv-make) { flex: none; }
.phpmv-make-row > .phpmv-icon { width: 40px; }
.phpmv-keep > .phpmv-btn { height: 30px; font-size: 12px; padding: 0 8px; }
.phpmv-foot-hint { font-size: 12px; color: var(--muted); }
.phpmv-foot-hint.phpmv-reason { color: color-mix(in srgb, var(--warn-c) 80%, var(--fg)); }

/* ── The picture: decks stacked, the one on top showing; the guide over it until there's a plan. ── */
.phpmv-player { display: flex; flex-direction: column; gap: 8px; flex: 1 1 0; min-height: 170px; }
.phpmv-screen-area { flex: 1 1 0; min-height: 0; container-type: size; display: flex; align-items: center; justify-content: center; }
.phpmv-screen-wrap { position: relative; width: min(100cqw, calc(100cqh * 16 / 9)); aspect-ratio: 16 / 9; background: #000; border-radius: var(--r-lg); overflow: hidden; box-shadow: 0 0 0 1px var(--line), var(--sh-lg); }
.phpmv-player:fullscreen { background: #000; padding: 0 12px 10px; gap: 6px; }
.phpmv-player:fullscreen .phpmv-screen-wrap { width: 100%; height: 100%; aspect-ratio: auto; border-radius: 0; box-shadow: none; }
/* Always dark glass over the picture, so the theme's own colours are set dark here too (on the light theme the clock, the buttons and the slider's track would be dark on dark). */
.phpmv-player:fullscreen .phpmv-transport { --fg: #f3f3f6; --muted: rgba(243,243,246,.62); --dimmer: rgba(243,243,246,.36); --hover: rgba(255,255,255,.07); --faint: rgba(255,255,255,.08); --line: rgba(255,255,255,.07); --line-strong: rgba(255,255,255,.13); --s700: #24242d; --bg-700: #24242d; color: var(--fg); background: rgba(14,14,18,.72); }
.phpmv-screen { position: absolute; inset: 0; container-type: inline-size; }
.phpmv-deck { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: contain; background: #000; z-index: 1; }
.phpmv-deck.phpmv-on { z-index: 3; }
.phpmv-deck.phpmv-under { z-index: 2; }
/* A deck that isn't on top is not painted at all: it gets its next clip ready (a new source, a seek, its first frames) without the page's frames waiting on it, which showed as a stutter in the device's motion a moment after each cut. */
.phpmv-deck:not(.phpmv-on):not(.phpmv-under) { visibility: hidden; }
.phpmv-canvas { position: absolute; left: 0; top: 0; width: 100%; height: 100%; z-index: 3; display: block; pointer-events: none; }
.phpmv-screen.phpmv-drawn .phpmv-deck { visibility: hidden; }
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
.phpmv-guide { position: absolute; inset: 0; z-index: 6; display: flex; align-items: center; justify-content: center; padding: 20px; background: radial-gradient(120% 90% at 50% 0%, color-mix(in srgb, var(--accent) 14%, var(--s900)), var(--s900) 70%); }
.phpmv-guide[hidden] { display: none; }
.phpmv-guide { transition: opacity var(--dur, 200ms) ease-out; }
.phpmv-guide.phpmv-out { opacity: 0; pointer-events: none; }
.phpmv-guide-card { max-width: 520px; width: 100%; display: flex; flex-direction: column; gap: 14px; align-items: center; text-align: center; color: var(--fg); }
.phpmv-guide-title { font-size: 19px; font-weight: 650; letter-spacing: -.01em; overflow-wrap: anywhere; }
.phpmv-guide-steps { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 8px; text-align: left; align-self: stretch; }
.phpmv-guide-steps li { display: flex; gap: 10px; align-items: center; padding: 8px 10px; border-radius: var(--r-md); background: color-mix(in srgb, var(--s800) 70%, transparent); }
.phpmv-facts { display: flex; flex-wrap: wrap; justify-content: center; gap: 8px; }
.phpmv-fact { display: flex; flex-direction: column; align-items: center; min-width: 76px; padding: 9px 12px; border-radius: var(--r-md); background: color-mix(in srgb, var(--s800) 80%, transparent); box-shadow: inset 0 0 0 1px var(--line); }
.phpmv-fact strong { font-size: 17px; font-weight: 650; font-variant-numeric: tabular-nums; }
.phpmv-fact span { font-size: 10.5px; letter-spacing: .06em; text-transform: uppercase; color: var(--dimmer); }
.phpmv-progress { height: 4px; border-radius: 999px; background: var(--faint); overflow: hidden; }
.phpmv-progress-lg { width: 260px; height: 6px; }
.phpmv-progress > div { height: 100%; border-radius: inherit; background: var(--accent); transition: width .2s; }
.phpmv-spinner { width: 28px; height: 28px; border-radius: 50%; border: 3px solid var(--faint); border-top-color: var(--accent); animation: phpmv-spin .9s linear infinite; }
@keyframes phpmv-spin { to { transform: rotate(360deg); } }

/* ── The transport: playhound's dock under the picture ──────────────────── */
.phpmv-transport { flex: none; display: flex; flex-direction: column; min-width: 0; padding: 0 10px 6px; border-radius: var(--r-lg); background: var(--s850); border: 1px solid var(--line); }
.phpmv-scrub { display: flex; align-items: center; height: 14px; margin: 0 -4px; }
.phpmv-seek { flex: 1; height: 14px !important; }
.phpmv-seek::-webkit-slider-runnable-track { height: 3px !important; transition: height .15s; }
.phpmv-seek:hover::-webkit-slider-runnable-track { height: 5px !important; }
.phpmv-seek::-webkit-slider-thumb { width: 12px !important; height: 12px !important; margin-top: -4.5px !important; opacity: 0; transition: opacity .15s !important; }
.phpmv-seek:hover::-webkit-slider-thumb { opacity: 1; margin-top: -3.5px !important; }
.phpmv-bar { display: grid; grid-template-columns: minmax(0, 1fr) auto minmax(0, 1fr); align-items: center; gap: 12px; min-height: 44px; }
.phpmv-bar-left, .phpmv-bar-right { display: flex; align-items: center; gap: 8px; min-width: 0; }
.phpmv-bar-right { justify-content: flex-end; gap: 4px; }
.phpmv-bar-mid { display: flex; align-items: center; gap: 2px; }
.phpmv-time { font-size: 11.5px; color: var(--muted); min-width: 36px; }
.phpmv-time-end { color: var(--dimmer); text-align: right; margin: 0 4px; }
.phpmv-play { width: 40px; height: 40px; margin: 0 6px; flex: none; border: 0; border-radius: 50%; display: inline-flex; align-items: center; justify-content: center; background: var(--accent); color: var(--accent-contrast, #fff); cursor: pointer; box-shadow: 0 6px 18px -6px var(--accent); transition: transform .15s, filter .15s; }
.phpmv-play svg { width: 17px; height: 17px; }
.phpmv-play:hover:not(:disabled) { filter: brightness(1.1); }
.phpmv-play:active:not(:disabled) { transform: scale(.92); }
.phpmv-play:disabled { opacity: .4; cursor: default; box-shadow: none; }
.phpmv-vol { display: flex; align-items: center; gap: 0; }
.phpmv-volume { width: 76px; }
.phpmv-follow { display: inline-flex; align-items: center; gap: 6px; height: 22px; padding: 0 9px; border-radius: 999px; font-size: 11.5px; font-weight: 500; white-space: nowrap; color: var(--ok-c); background: color-mix(in srgb, var(--ok-c) 12%, transparent); }
.phpmv-follow[hidden] { display: none; }
.phpmv-follow.phpmv-following::before { content: ''; width: 6px; height: 6px; border-radius: 50%; background: currentColor; animation: phpmv-pulse 1.8s ease-out infinite; }
@keyframes phpmv-pulse { 0% { box-shadow: 0 0 0 0 color-mix(in srgb, var(--ok-c) 60%, transparent); } 100% { box-shadow: 0 0 0 7px transparent; } }
@container (max-width: 760px) {
  .phpmv-follow, .phpmv-bar-mid .phpmv-sm { display: none; }
  .phpmv-volume { width: 54px; }
}
@container (max-width: 560px) {
  .phpmv-bar { grid-template-columns: auto minmax(0, 1fr); }
  .phpmv-bar-left { display: none; }
  .phpmv-volume { display: none; }
}

/* ── The timeline: cuts over the song's energy, breakdowns shaded, drops marked ── */
.phpmv-tl-wrap { position: relative; flex: none; }
.phpmv-tl-tools { display: flex; align-items: center; gap: 6px; margin-bottom: 6px; min-width: 0; }
.phpmv-tl-tools .phpmv-btn { background: var(--hover); border-color: transparent; color: var(--muted); }
.phpmv-tl-tools .phpmv-btn:hover:not(:disabled) { background: color-mix(in srgb, var(--text) 11%, transparent); color: var(--fg); }
.phpmv-tl-hint { flex: 1 1 120px; text-align: right; font-size: 11.5px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; min-width: 0; color: var(--dimmer) !important; }
.phpmv-capmenu { position: absolute; z-index: 25; padding: 4px; min-width: 130px; display: flex; flex-direction: column; }
.phpmv-menu-item { display: flex; align-items: center; gap: 8px; height: 30px; padding: 0 10px; border: 0; border-radius: var(--r-sm); background: none; color: var(--fg); font: inherit; text-align: left; cursor: pointer; }
.phpmv-menu-item:hover { background: var(--hover); }
.phpmv-menu-item.phpmv-danger { color: var(--danger-c); }
.phpmv-tl { position: relative; height: 150px; overflow-x: auto; overflow-y: hidden; border: 1px solid var(--line); border-radius: var(--r-lg); background: var(--s900); }
.phpmv-tl-track { position: relative; height: 100%; min-width: 100%; }
.phpmv-tick { position: absolute; top: 0; height: 100%; padding: 2px 0 0 4px; border-left: 1px dashed var(--faint); font-size: 10px; color: var(--dimmer); pointer-events: none; font-variant-numeric: tabular-nums; }
.phpmv-breakdown { position: absolute; top: 16px; bottom: 0; background: repeating-linear-gradient(135deg, transparent 0 6px, var(--faint) 6px 7px); pointer-events: auto; }
/* A build into a drop: rising. */
.phpmv-build { position: absolute; top: 16px; bottom: 0; background: linear-gradient(to top right, transparent 50%, color-mix(in srgb, var(--accent) 16%, transparent)); pointer-events: auto; }
.phpmv-dropmark { position: absolute; top: 0; bottom: 0; width: 2px; margin-left: -1px; background: color-mix(in srgb, var(--accent) 80%, #fff); z-index: 3; pointer-events: none; }
.phpmv-dropmark span { position: absolute; top: 1px; right: 5px; font-size: 9.5px; font-weight: 700; text-transform: uppercase; letter-spacing: .06em; color: var(--acc); }
.phpmv-tl-energy { position: absolute; left: 0; bottom: 0; height: 28px; pointer-events: none; }
.phpmv-block { position: absolute; top: 46px; bottom: 34px; padding: 0; border: 0; border-radius: 5px; cursor: pointer; color: #fff; background-color: hsl(var(--hue) 45% 32%); background-size: cover; background-position: center; box-shadow: inset 0 -4px 0 hsl(var(--hue) 75% 58%); display: flex; align-items: flex-start; justify-content: flex-end; z-index: 2; transition: filter .12s; }
.phpmv-block:hover { filter: brightness(1.18); }
.phpmv-block.phpmv-run { top: calc(46px + (100% - 80px) * var(--row) / var(--rows)); bottom: auto; height: calc((100% - 80px) / var(--rows) - 2px); box-shadow: inset 0 -3px 0 hsl(var(--hue) 75% 58%); }
.phpmv-block.phpmv-held { box-shadow: inset 0 -4px 0 hsl(var(--hue) 20% 55%); }
.phpmv-block.phpmv-sel { outline: 2px solid var(--accent); outline-offset: 1px; z-index: 4; box-shadow: 0 0 0 5px var(--soft), inset 0 -4px 0 hsl(var(--hue) 75% 58%); }
/* What's set on a cut: locked, its clip muted or turned down, a piece you like. */
.phpmv-flags { position: absolute; top: 3px; right: 3px; display: flex; gap: 2px; padding: 2px 3px; border-radius: 4px; background: rgba(0,0,0,.6); color: #fff; pointer-events: none; }
.phpmv-flags svg { width: 11px; height: 11px; }
/* Strokes only loosely on the beat: an amber edge on top. */
.phpmv-block.phpmv-loose { border-top: 2px solid var(--warn-c); }
.phpmv-mark-loose { display: inline-block; width: 26px; height: 10px; border-radius: 3px; border-top: 2px solid var(--warn-c); background: var(--faint); }
.phpmv-mark-int { display: inline-block; width: 26px; height: 2px; border-radius: 1px; background: var(--fg); opacity: .8; }
/* A clip's strokes a minute, on the block. */
.phpmv-rate { position: absolute; left: 2px; bottom: 7px; max-width: calc(100% - 4px); padding: 0 4px; border-radius: 4px; background: rgba(0,0,0,.62); color: #fff; font-size: 9.5px; font-weight: 500; line-height: 14px; white-space: nowrap; overflow: hidden; pointer-events: none; }
.phpmv-run .phpmv-rate { bottom: 4px; line-height: 11px; }
/* The cuts as shown, a mark each: why it is there, and a dot when it lands on a stroke bottom. */
.phpmv-marks { position: absolute; left: 0; right: 0; top: 36px; height: 9px; z-index: 3; pointer-events: none; }
.phpmv-mark { position: absolute; top: 0; width: 2px; height: 9px; margin-left: -1px; border-radius: 1px; background: color-mix(in srgb, var(--text) 70%, transparent); pointer-events: auto; }
.phpmv-mark-beat { height: 5px; top: 4px; background: color-mix(in srgb, var(--text) 38%, transparent); }
.phpmv-mark-drop { width: 4px; margin-left: -2px; background: var(--accent); }
.phpmv-mark-held { width: 6px; margin-left: 0; height: 2px; top: 7px; background: color-mix(in srgb, var(--text) 38%, transparent); }
.phpmv-mark-stroke::after { content: ''; position: absolute; left: 50%; top: -3px; width: 4px; height: 4px; margin-left: -2px; border-radius: 50%; background: var(--ok-c); }
.phpmv-playhead { position: absolute; top: 0; bottom: 0; left: 0; width: 2px; margin-left: -1px; background: var(--fg); box-shadow: 0 0 0 1px color-mix(in srgb, var(--s900) 70%, transparent), 0 0 10px color-mix(in srgb, var(--fg) 30%, transparent); pointer-events: none; z-index: 5; }
.phpmv-caplane { position: absolute; left: 0; right: 0; top: 16px; height: 19px; cursor: copy; border-bottom: 1px dashed var(--faint); z-index: 1; }
.phpmv-caplane:hover { background: var(--faint); }
.phpmv-capchip { position: absolute; top: 1px; height: 17px; max-width: 120px; padding: 0 7px; border: 1px solid color-mix(in srgb, var(--accent) 70%, transparent); border-radius: 999px; background: color-mix(in srgb, var(--accent) 26%, var(--s900)); color: var(--fg); font: 600 10.5px/15px inherit; text-transform: uppercase; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; cursor: pointer; }
.phpmv-capchip.phpmv-sel { background: var(--accent); color: var(--accent-contrast, #fff); }
.phpmv-int { position: absolute; height: 2px; background: var(--fg); opacity: .8; border-radius: 1px; pointer-events: auto; z-index: 3; }
.phpmv-capedit { flex: 1; display: flex; flex-direction: column; gap: 10px; min-width: 0; }
.phpmv-capedit .phpmv-row > .phpmv-input { flex: 1; }
.phpmv-capopts { display: flex; flex-wrap: wrap; gap: 10px 16px; }
.phpmv-prefs-wrap, .phpmv-prefs { display: flex; flex-direction: column; gap: 4px; }
.phpmv-prefs-wrap { gap: 10px; }
.phpmv-pref { display: flex; align-items: center; gap: 8px; font-size: 12px; }
.phpmv-pref-title { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.phpmv-empty { position: absolute; top: 64px; left: 0; right: 0; text-align: center; }
.phpmv-tip { position: absolute; z-index: 20; width: min(240px, 100%); padding: 9px 11px; border-radius: var(--r-md); background: var(--s700); box-shadow: var(--sh-pop); pointer-events: none; font-size: 12px; display: flex; flex-direction: column; gap: 2px; }
.phpmv-tip[hidden] { display: none; }
.phpmv-tip:not([hidden]) { animation: phpmv-fade-in var(--dur-fast, 120ms) ease-out; }
.phpmv-tip strong { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }

/* ── The picked cut: its clip, what it is, and what you can do with it ──── */
.phpmv-insp { display: flex; align-items: center; gap: 10px; min-height: 64px; padding: 8px 10px; border: 1px solid var(--line); border-radius: var(--r-lg); background: var(--s850); flex: none; min-width: 0; box-sizing: border-box; }
.phpmv-insp.phpmv-insp-cap { height: auto; padding: 12px; }
.phpmv-insp-empty { padding: 0 6px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 12.5px; }
.phpmv-insp:empty { display: none; }
.phpmv-thumb-md { position: relative; width: 96px; border: 0; padding: 0; cursor: pointer; overflow: hidden; color: #fff; display: inline-flex; align-items: center; justify-content: center; box-shadow: inset 0 0 0 1px var(--line-strong); }
.phpmv-thumb-md svg { position: relative; z-index: 1; width: 18px; height: 18px; opacity: 0; transition: opacity .15s; filter: drop-shadow(0 1px 3px rgba(0,0,0,.6)); }
.phpmv-thumb-md::after { content: ''; position: absolute; inset: 0; background: rgba(0,0,0,.45); opacity: 0; transition: opacity .15s; }
.phpmv-thumb-md:hover svg, .phpmv-thumb-md:hover::after, .phpmv-thumb-md:focus-visible svg { opacity: 1; }
.phpmv-insp-text { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 5px; }
.phpmv-insp-title { font-weight: 600; font-size: 13.5px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.phpmv-insp-chips { display: flex; flex-wrap: wrap; gap: 4px; max-height: 20px; overflow: hidden; }
.phpmv-chip-s { display: inline-flex; align-items: center; height: 20px; padding: 0 7px; border-radius: 999px; background: var(--hover); color: var(--muted); font-size: 11px; font-weight: 500; white-space: nowrap; }
.phpmv-tone-ok { color: var(--ok-c); background: color-mix(in srgb, var(--ok-c) 12%, transparent); }
.phpmv-tone-warn { color: var(--warn-c); background: color-mix(in srgb, var(--warn-c) 12%, transparent); }
.phpmv-tone-accent { color: var(--acc); background: var(--soft); }
.phpmv-insp-actions { display: flex; align-items: center; gap: 6px; flex: none; }
.phpmv-insp-group { display: flex; align-items: center; gap: 1px; padding: 2px; border-radius: var(--r-md); background: color-mix(in srgb, var(--s800) 80%, transparent); box-shadow: inset 0 0 0 1px var(--line); }
.phpmv-ibtn { width: 30px; height: 30px; flex: none; display: inline-flex; align-items: center; justify-content: center; padding: 0; border: 0; border-radius: calc(var(--r-md) - 2px); background: none; color: var(--muted); cursor: pointer; transition: background-color .15s, color .15s, transform .15s; }
.phpmv-ibtn:hover { background: var(--hover); color: var(--fg); }
.phpmv-ibtn:active { transform: scale(.94); }
.phpmv-ibtn.phpmv-on { color: var(--acc); background: var(--soft); }
.phpmv-ibtn.phpmv-ban:hover { color: var(--danger-c); background: color-mix(in srgb, var(--danger-c) 12%, transparent); }
.phpmv-ibtn.phpmv-mute.phpmv-on { color: var(--warn-c); background: color-mix(in srgb, var(--warn-c) 14%, transparent); }
.phpmv-insp-sound { gap: 6px; padding-right: 8px; }
.phpmv-clip-level { width: 78px; }
.phpmv-insp-level { min-width: 40px; font-size: 11px; color: var(--muted); }
.phpmv-dim { opacity: .55; }
.phpmv-nav { width: 28px !important; height: 28px !important; }
@container (max-width: 860px) {
  .phpmv-insp { flex-wrap: wrap; row-gap: 8px; }
  .phpmv-insp-text { flex: 1 1 calc(100% - 200px); }
  .phpmv-insp > .phpmv-nav:last-child { order: 4; }
  .phpmv-insp-actions { order: 5; flex: 1 1 100%; flex-wrap: wrap; justify-content: center; }
}

/* ── The export: a card over the page, the frame being recorded in it ───── */
.phpmv-modal { position: fixed; inset: 0; z-index: 60; display: flex; align-items: center; justify-content: center; padding: 16px; background: rgba(0,0,0,.55); backdrop-filter: blur(4px); }
.phpmv-modal[hidden] { display: none; }
.phpmv-modal:not([hidden]) { animation: phpmv-fade-in var(--dur, 200ms) ease-out; }
.phpmv-modal:not([hidden]) > .phpmv-modal-card { animation: phpmv-rise-in var(--dur, 200ms) var(--ease); }
.phpmv-modal-card { width: min(540px, 100%); max-height: 100%; overflow-y: auto; display: flex; flex-direction: column; gap: 12px; padding: 18px; background: var(--s850); border-radius: var(--r-lg); box-shadow: var(--sh-pop); }
.phpmv-modal-card > h3 { margin: 0; font-size: 16px; font-weight: 650; letter-spacing: -.01em; text-transform: none; color: var(--fg); }
.phpmv-modal-card .phpmv-field > .phpmv-seg { align-self: flex-start; }
.phpmv-modal-actions { justify-content: flex-end; flex-wrap: wrap; }
.phpmv-export-preview { aspect-ratio: 16 / 9; background: #000; border-radius: var(--r-md); overflow: hidden; box-shadow: 0 0 0 1px var(--line); }
.phpmv-export-canvas { display: block; width: 100%; height: 100%; }
.phpmv-export-bar { height: 6px; }

/* ── Phone width: everything in one column, nothing cut off; rows wrap ──── */
.phpmv-phone .phpmv-head { padding: 8px 10px; position: relative; }
.phpmv-phone .phpmv-brand > span:last-child { display: none; }
.phpmv-phone .phpmv-status { flex-basis: 100%; order: 9; }
.phpmv-phone .phpmv-status:empty { display: none; }
.phpmv-phone .phpmv-proj, .phpmv-phone .phpmv-help-wrap { position: static; }
.phpmv-phone .phpmv-pop.phpmv-proj-menu, .phpmv-phone .phpmv-pop.phpmv-help { left: 8px; right: 8px; top: calc(100% + 4px); width: auto; }
.phpmv-phone .phpmv-proj-btn { max-width: 150px; }
.phpmv-phone .phpmv-help-wrap { margin-left: auto; }
.phpmv-phone .phpmv-steps { padding: 8px; gap: 8px; }
.phpmv-phone .phpmv-step { padding: 12px; }
.phpmv-phone .phpmv-stage { padding: 8px; }
.phpmv-phone .phpmv-foot { padding: 8px; gap: 6px; }
.phpmv-phone .phpmv-foot-hint:not(.phpmv-reason) { display: none; }
.phpmv-phone .phpmv-make-row > .phpmv-btn { height: 38px; }
.phpmv-phone .phpmv-make-row .phpmv-lbl { display: none; }
.phpmv-phone .phpmv-make-row > .phpmv-btn:not(.phpmv-make) { width: 38px; padding: 0; }
.phpmv-phone .phpmv-keep { flex-wrap: wrap; }
.phpmv-phone .phpmv-tl-tools { flex-wrap: wrap; }
.phpmv-phone .phpmv-tl-hint { flex-basis: 100%; text-align: left; white-space: normal; }
.phpmv-phone .phpmv-player { min-height: 0; }
.phpmv-phone .phpmv-capedit .phpmv-row { flex-wrap: wrap; }
.phpmv-phone .phpmv-insp-chips { max-height: none; }
.phpmv-phone .phpmv-insp-group { flex-wrap: wrap; }
@media (prefers-reduced-motion: reduce) {
  .phpmv-progress > div { transition: none; }
  .phpmv-spinner { animation-duration: 3s; }
  .phpmv-follow.phpmv-following::before { animation: none; }
  .phpmv-pop:not([hidden]), .phpmv-tip:not([hidden]), .phpmv-modal:not([hidden]), .phpmv-modal:not([hidden]) > .phpmv-modal-card { animation: none; }
  .phpmv-guide { transition: none; }
}
`
