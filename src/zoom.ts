/**
 * The timeline's zoom, as numbers: pixels a second from the whole song
 * fitting the view up to a beat as wide as a thumb; zooming about the
 * pointer (or a pinch's middle) so the moment under it stays put; ticks as
 * dense as there's room for; what's in view; and following the playhead.
 * Pure.
 */

/** Zoomed in all the way: this many pixels a second (a beat at 128 bpm is about 190 px). */
export const MAX_PPS = 400

/** Pixels a second that fit the whole song in `width`. */
export function fitPps(width: number, duration: number): number {
  return Math.max(0.05, (Math.max(40, width) - 2) / Math.max(1, duration))
}

/** Held between fitting the song and MAX_PPS (a song too short to need zooming out: its fit). */
export function clampPps(pps: number, fit: number): number {
  return Math.max(fit, Math.min(Math.max(fit, MAX_PPS), pps))
}

/**
 * Zoom by `factor` about a point `x` pixels into the view, so the moment
 * under it stays under it: the new pixels a second and where the view
 * scrolls to.
 */
export function zoomAbout(pps: number, factor: number, scrollLeft: number, x: number, fit: number): { pps: number, scrollLeft: number } {
  const t = (scrollLeft + x) / pps
  const next = clampPps(pps * factor, fit)
  return { pps: next, scrollLeft: Math.max(0, t * next - x) }
}

/** One step of the buttons, the keys and a wheel notch. */
export const ZOOM_STEP = 1.25

/** How much a wheel turn zooms: a notch (100 px) one step, a trackpad's small deltas smoothly. */
export function wheelFactor(deltaY: number, deltaMode = 0): number {
  const px = deltaMode === 1 ? deltaY * 33 : deltaMode === 2 ? deltaY * 400 : deltaY
  return ZOOM_STEP ** (-Math.max(-3, Math.min(3, px / 100)))
}

/** A pinch: how far apart the fingers are now against when it started. */
export function pinchFactor(startDist: number, dist: number): number {
  return startDist > 0 && dist > 0 ? dist / startDist : 1
}

/** Seconds between labelled ticks: the smallest nice step at least `minPx` apart. */
export function tickStep(pps: number, minPx = 64): number {
  for (const s of [0.5, 1, 2, 5, 10, 15, 30, 60, 120, 300, 600]) {
    if (s * pps >= minPx)
      return s
  }
  return 1200
}

/** The song seconds in view, with `pad` views either side so a short scroll needs nothing new. */
export function visibleRange(scrollLeft: number, width: number, pps: number, duration: number, pad = 0.5): { from: number, to: number } {
  const w = width / pps
  const from = Math.max(0, scrollLeft / pps - w * pad)
  const to = Math.min(duration, (scrollLeft + width) / pps + w * pad)
  return { from, to: Math.max(from, to) }
}

/** What draws at this zoom: beats once they're this far apart (px), a clip's strokes too. */
export const DETAIL_PX = 7

/** Whether marks this far apart (seconds) can be told apart at this zoom. */
export const apart = (seconds: number, pps: number, px = DETAIL_PX) => seconds * pps >= px

/**
 * Following the playhead at x (px into the track): where to scroll, or
 * null to stay. It turns the page when the playhead nears the right edge
 * (or is out of view), putting it a little in from the left.
 */
export function followScroll(x: number, scrollLeft: number, width: number, max = Number.POSITIVE_INFINITY): number | null {
  const lead = Math.min(80, width * 0.15)
  if (x >= scrollLeft + 4 && x <= scrollLeft + width - Math.min(40, width * 0.08))
    return null
  return Math.max(0, Math.min(max, x - lead))
}
