/**
 * The look of what 1.0 adds to the page: the timeline's zoom (its buttons,
 * the beats, stroke marks and labels that show as you zoom in), painted
 * stretches, steering in the Style step, and the clips step's own clips.
 * On the same theme variables as style.ts.
 */
export const PLAN_CSS = `
/* The timeline: a finger swipes it natively, two pinch it (tlZoom.ts). */
.phpmv-tl { touch-action: pan-x; }
.phpmv-tl.phpmv-panning, .phpmv-tl.phpmv-panning * { cursor: grabbing !important; }
.phpmv-tl-detail { position: absolute; inset: 0; pointer-events: none; }
.phpmv-zoom { display: flex; align-items: center; gap: 2px; flex: none; }
.phpmv-tl-tools .phpmv-zbtn { width: 28px; padding: 0; display: inline-flex; align-items: center; justify-content: center; }
.phpmv-tl-tools .phpmv-zbtn.phpmv-on { color: var(--acc); background: var(--soft); }
/* Zoomed in: bar lines and beats over the cuts, your device's stroke bottoms, each clip's own. */
.phpmv-gbar, .phpmv-gbeat { position: absolute; width: 1px; pointer-events: none; z-index: 3; }
.phpmv-gbar { top: 36px; bottom: 30px; background: color-mix(in srgb, #fff 30%, transparent); }
.phpmv-gbeat { top: 46px; bottom: 34px; background: color-mix(in srgb, #fff 13%, transparent); }
.phpmv-gdev { position: absolute; top: 40px; width: 5px; height: 5px; margin-left: -2.5px; border-radius: 50%; background: var(--acc); box-shadow: 0 0 0 1px rgba(0,0,0,.5); pointer-events: none; z-index: 4; }
.phpmv-gclip { position: absolute; bottom: 34px; width: 2px; height: 8px; margin-left: -1px; border-radius: 1px; background: #fff; box-shadow: 0 0 0 1px rgba(0,0,0,.45); pointer-events: none; z-index: 4; }
/* A cut's labels show once it's wide enough to read them. */
.phpmv-block { container-type: inline-size; }
.phpmv-rate { display: none; }
.phpmv-btitle, .phpmv-bmeta { display: none; position: absolute; left: 3px; max-width: calc(100% - 8px); padding: 0 5px; border-radius: 4px; background: rgba(0,0,0,.62); color: #fff; font-size: 10.5px; line-height: 15px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; pointer-events: none; text-align: left; }
.phpmv-btitle { top: 3px; font-weight: 600; }
.phpmv-bmeta { top: 20px; font-size: 9.5px; line-height: 13px; opacity: .9; }
@container (min-width: 34px) { .phpmv-rate { display: block; } }
@container (min-width: 110px) { .phpmv-btitle { display: block; max-width: calc(100% - 40px); } }
@container (min-width: 200px) { .phpmv-bmeta { display: block; } }
.phpmv-run .phpmv-bmeta { display: none !important; }
.phpmv-run .phpmv-btitle { top: 2px; font-size: 9.5px; line-height: 13px; }
/* Captions as wide as there's room before the next one, at this zoom. */
.phpmv-capchip { max-width: clamp(48px, calc(var(--pps, 8) * var(--room, 15) * 1px - 6px), 360px); }
/* Painting a stretch: the strip at the foot, the stretches on it, a tint over the cuts. */
.phpmv-paintlane { position: absolute; left: 0; right: 0; bottom: 0; height: 28px; z-index: 4; cursor: crosshair; }
.phpmv-paintlane:hover { background: color-mix(in srgb, var(--accent) 7%, transparent); }
.phpmv-paintsel { position: absolute; top: 2px; bottom: 2px; border-radius: 6px; background: color-mix(in srgb, var(--accent) 30%, transparent); box-shadow: inset 0 0 0 1px var(--accent); pointer-events: none; }
.phpmv-zone { position: absolute; bottom: 4px; height: 20px; box-sizing: border-box; padding: 0 7px; border: 1px solid color-mix(in srgb, var(--accent) 75%, transparent); border-radius: 999px; background: color-mix(in srgb, var(--accent) 24%, var(--s900)); color: var(--fg); font: 600 10px/18px inherit; text-align: left; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; cursor: pointer; }
.phpmv-zone:hover { background: color-mix(in srgb, var(--accent) 36%, var(--s900)); }
.phpmv-zone span { pointer-events: none; }
.phpmv-zone-tints { position: absolute; inset: 0; pointer-events: none; }
.phpmv-zone-tint { position: absolute; top: 16px; bottom: 28px; background: color-mix(in srgb, var(--accent) 9%, transparent); box-shadow: inset 1px 0 0 color-mix(in srgb, var(--accent) 55%, transparent), inset -1px 0 0 color-mix(in srgb, var(--accent) 55%, transparent); z-index: 1; }
.phpmv-zone-pop { top: auto; display: flex; flex-direction: column; gap: 10px; z-index: 30; box-sizing: border-box; }
.phpmv-zone-pop .phpmv-seg { align-self: flex-start; }
.phpmv-zone-acts { gap: 6px; flex-wrap: wrap; }
.phpmv-zone-acts .phpmv-danger { color: var(--danger-c); }
.phpmv-legend-dev, .phpmv-legend-clip, .phpmv-legend-zone { display: inline-block; }
.phpmv-legend-dev { width: 6px; height: 6px; border-radius: 50%; background: var(--acc); margin-right: 8px; }
.phpmv-legend-clip { width: 2px; height: 10px; border-radius: 1px; background: var(--fg); }
.phpmv-legend-zone { width: 40px; height: 12px; border-radius: 999px; border: 1px solid color-mix(in srgb, var(--accent) 75%, transparent); background: color-mix(in srgb, var(--accent) 24%, transparent); }
/* Pin and its menu. */
.phpmv-pinmenu { min-width: 200px; }
.phpmv-menu-item.phpmv-on { color: var(--acc); }
.phpmv-pin-none { padding: 6px 10px; max-width: 220px; }
/* Steering in the Style step. */
.phpmv-val-wide { min-width: 132px; text-align: left; }
.phpmv-sum-note { margin-left: auto; font-weight: 500; font-size: 11px; color: var(--muted); max-width: 55%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.phpmv-group[open] > summary .phpmv-sum-note { display: none; }
.phpmv-more > summary .phpmv-dot { width: 6px; height: 6px; border-radius: 50%; background: var(--acc); }
/* The clips step's own clips. */
.phpmv-clipsrc { display: flex; flex-direction: column; gap: 10px; }
.phpmv-step > .phpmv-seg { margin-bottom: 2px; }
`
