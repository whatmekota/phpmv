import type { App } from './app'
import type { Cut } from './planner'
import type { SteerRule, Zone } from './steer'
import type { MusicAnalysis } from './types'
import { beatIntensity, downbeats } from './cuts'
import { h } from './dom'
import { ruleWords, snapZone } from './steer'
import { ruleControls } from './steerUi'
import { apart, clampPps, fitPps, followScroll, pinchFactor, tickStep, visibleRange, wheelFactor, ZOOM_STEP, zoomAbout } from './zoom'

/**
 * The timeline's view: zoom (Ctrl + wheel, a pinch, the buttons, Fit),
 * panning (drag, a swipe, Shift + wheel), following the playhead, and what
 * is drawn only for the part in view, more of it the closer in: ticks, the
 * beats and bar lines, your device's stroke bottoms and each clip's own,
 * the cuts' marks and the song's energy. And painting a stretch on the
 * strip at its foot, with its rule.
 *
 * Everything else on the track is placed by `--pps` (pixels a second), so
 * zooming sets one number and the browser moves it all; nothing is rebuilt.
 */

export interface TimelineDeps {
  app: App
  timeline: HTMLElement
  track: HTMLElement
  /** Where popovers go (positioned over the timeline). */
  wrap: HTMLElement
  duration: () => number
  clock: (t: number, fine?: boolean) => string
  whyWords: (c: Cut) => string
  knownTags: () => readonly string[]
}

/** A position on the track, by pixels a second. */
export const X = (t: number) => `calc(var(--pps) * ${t.toFixed(3)}px)`
/** A width on the track, at least `min` px, less `gap` px. */
export const W = (d: number, min: number, gap = 0) => `max(${min}px, calc(var(--pps) * ${d.toFixed(3)}px - ${gap}px))`

const svg = (body: string) => `<svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${body}</svg>`
const ICON = {
  out: svg('<circle cx="7" cy="7" r="4.5"/><path d="M10.5 10.5L14 14M5 7h4"/>'),
  in: svg('<circle cx="7" cy="7" r="4.5"/><path d="M10.5 10.5L14 14M5 7h4M7 5v4"/>'),
  fit: svg('<path d="M2 5V2.5h2.5M11.5 2.5H14V5M14 11v2.5h-2.5M4.5 13.5H2V11M5 8h6M5 8l1.5-1.5M5 8l1.5 1.5M11 8l-1.5-1.5M11 8l-1.5 1.5"/>'),
  follow: svg('<path d="M8 2v12M4 6l4-4 4 4" transform="rotate(90 8 8)"/><path d="M2.5 3v10"/>'),
}

export function createTimelineView(d: TimelineDeps) {
  const { app, timeline, track } = d
  /** Pixels a second as a multiple of fitting the song; reset for a new song. */
  let rel = 1
  let pps = 8
  let lastDuration = -1
  let followOn = true
  /** The user scrolled, dragged or zoomed: the view doesn't follow the playhead for a moment. */
  let lastUser = 0
  const userMoved = () => (lastUser = performance.now())

  const detail = h('div', { class: 'phpmv-tl-detail', 'aria-hidden': 'true' })
  const energy = h('canvas', { 'class': 'phpmv-tl-energy', 'height': '28', 'aria-hidden': 'true' })
  const lane = h('div', { class: 'phpmv-paintlane', title: 'Drag here to paint a stretch: busier, calmer, held, or only some clips there' })
  const tints = h('div', { class: 'phpmv-zone-tints', 'aria-hidden': 'true' })

  /** Size the track for the zoom: `--pps` and its width. Call before placing anything on it. */
  function layout() {
    const dur = d.duration()
    const fit = fitPps(timeline.clientWidth, dur)
    if (Math.abs(dur - lastDuration) > 0.01) {
      // A new song: as before zoom existed, at least 8 px a second (fitting a short song).
      rel = Math.max(1, 8 / fit)
      lastDuration = dur
    }
    pps = clampPps(fit * rel, fit)
    track.style.setProperty('--pps', String(pps))
    track.style.width = `${Math.ceil(dur * pps)}px`
  }

  /** Put the view's own layers back on a track that was just rebuilt. */
  function attach() {
    track.append(tints, energy, detail, lane)
    drawZones()
    redraw()
  }

  function zoomTo(next: number, x?: number) {
    const dur = d.duration()
    if (!(dur > 0))
      return
    const fit = fitPps(timeline.clientWidth, dur)
    // About the playhead when it's in view, else the middle.
    const at = x ?? (() => {
      const ph = app.player.state().time * pps - timeline.scrollLeft
      return ph >= 0 && ph <= timeline.clientWidth ? ph : timeline.clientWidth / 2
    })()
    const z = zoomAbout(pps, next / pps, timeline.scrollLeft, at, fit)
    rel = z.pps / fit
    layout()
    timeline.scrollLeft = z.scrollLeft
    redraw()
    syncButtons()
  }
  const zoomBy = (factor: number, x?: number) => zoomTo(pps * factor, x)

  // ─── What's drawn for the part in view ──────────────────────────────────
  let raf = 0
  /** Draw the part in view again, at the next frame. */
  function redraw() {
    if (!raf)
      raf = requestAnimationFrame(drawDetail)
  }
  let intensityOf: { a: MusicAnalysis, x: number[] } | null = null
  function drawDetail() {
    raf = 0
    const st = app.state()
    const dur = d.duration()
    const view = visibleRange(timeline.scrollLeft, timeline.clientWidth, pps, dur)
    const kids: HTMLElement[] = []
    // Ticks as dense as there's room for.
    const every = tickStep(pps)
    for (let t = Math.floor(view.from / every) * every; t <= view.to; t += every)
      kids.push(h('div', { class: 'phpmv-tick', style: `left:${X(t)}` }, d.clock(t, every < 1)))
    const a = st.analysis
    if (a && st.shots.length) {
      const beat = a.bpm > 0 ? 60 / a.bpm : 0.5
      // Beats and bar lines over the cuts, once they're apart.
      if (apart(beat * 4, pps, 28)) {
        const downs = new Set(downbeats(a))
        const showBeats = apart(beat, pps, 12)
        a.beats.forEach((t, i) => {
          if (t < view.from || t > view.to)
            return
          if (downs.has(i))
            kids.push(h('div', { class: 'phpmv-gbar', style: `left:${X(t)}` }))
          else if (showBeats)
            kids.push(h('div', { class: 'phpmv-gbeat', style: `left:${X(t)}` }))
        })
      }
      // Your device's stroke bottoms, a dot each over the cuts' marks.
      const bottoms = app.deviceBottoms()
      if (bottoms.length > 1 && apart((bottoms[bottoms.length - 1] - bottoms[0]) / (bottoms.length - 1), pps, 9)) {
        for (const t of bottoms) {
          if (t >= view.from && t <= view.to)
            kids.push(h('div', { class: 'phpmv-gdev', style: `left:${X(t)}` }))
        }
      }
      // Each clip's own stroke bottoms, at the foot of its cut: on the beat, they line up with the dots.
      for (const c of st.shots) {
        if (c.end < view.from || c.start > view.to || !c.ratio || c.lane !== undefined || c.panels)
          continue
        const spm = c.spm || 0
        if (!(spm > 0) || !apart(60 / spm, pps, 9))
          continue
        for (const t of app.strokeTimes(c))
          kids.push(h('div', { class: 'phpmv-gclip', style: `left:${X(t)}` }))
      }
    }
    // The cuts' marks, by why each is there (the ones on a beat only where they can be told apart).
    const marks = h('div', { class: 'phpmv-marks' })
    let lastMark = -1
    for (const c of st.cuts) {
      if (!c.why || c.start - lastMark < 1e-3 || c.start < view.from || c.start > view.to)
        continue
      lastMark = c.start
      if (c.why === 'beat' && (c.end - c.start) * pps < 3)
        continue
      marks.append(h('i', { class: `phpmv-mark phpmv-mark-${c.why}${c.onStroke ? ' phpmv-mark-stroke' : ''}`, style: `left:${X(c.start)}`, title: `${d.clock(c.start, true)}: ${d.whyWords(c)}` }))
    }
    kids.push(marks)
    detail.replaceChildren(...kids)
    drawEnergy(a)
  }

  /** The song's energy under the part in view: the canvas is as wide as the view, so it's sharp at any zoom. */
  function drawEnergy(a: MusicAnalysis | null) {
    const w = Math.max(1, timeline.clientWidth)
    const left = timeline.scrollLeft
    energy.style.left = `${left}px`
    energy.style.width = `${w}px`
    const dpr = Math.min(2, window.devicePixelRatio || 1)
    const hh = 28
    energy.width = Math.round(w * dpr)
    energy.height = Math.round(hh * dpr)
    const g = energy.getContext('2d')
    if (!g || !a)
      return
    if (intensityOf?.a !== a)
      intensityOf = { a, x: beatIntensity(a) }
    const x = intensityOf.x
    g.scale(dpr, dpr)
    g.fillStyle = getComputedStyle(document.documentElement).getPropertyValue('--accent').trim() || '#e0559a'
    g.globalAlpha = 0.55
    const t0 = left / pps
    const t1 = (left + w) / pps
    const inGap = (t: number) => a.gaps.some(gp => t >= gp.start && t < gp.end)
    for (let i = 0; i < a.beats.length; i++) {
      const t = a.beats[i]
      const next = a.beats[i + 1] ?? Math.min(a.duration, t + 0.5)
      if (next < t0 || t > t1 || inGap(t))
        continue
      const bh = Math.max(2, x[i] * (hh - 2))
      const px = (t - t0) * pps
      g.fillRect(px, hh - bh, Math.max(1, (next - t) * pps - 1), bh)
    }
  }

  // ─── Zoom and pan ───────────────────────────────────────────────────────
  // Ctrl + wheel (and a trackpad's pinch, which comes as one) zooms about the pointer, a frame at a time.
  let wheelZoom: { factor: number, x: number } | null = null
  timeline.addEventListener('wheel', (e) => {
    userMoved()
    if (!e.ctrlKey || !app.state().shots.length)
      return
    e.preventDefault()
    const x = e.clientX - timeline.getBoundingClientRect().left
    wheelZoom = { factor: (wheelZoom?.factor ?? 1) * wheelFactor(e.deltaY, e.deltaMode), x }
    requestAnimationFrame(() => {
      if (!wheelZoom)
        return
      const z = wheelZoom
      wheelZoom = null
      zoomBy(z.factor, z.x)
    })
  }, { passive: false })
  timeline.addEventListener('scroll', redraw, { passive: true })

  // A drag on the track pans it (a mouse; a finger swipes natively); two fingers pinch.
  const touches = new Map<number, { x: number, y: number }>()
  let pinch: { dist: number, pps: number, x: number } | null = null
  let drag: { x: number, left: number, id: number, moved: boolean } | null = null
  let swallowClick = false
  const dist = () => {
    const [p, q] = [...touches.values()]
    return Math.hypot(p.x - q.x, p.y - q.y)
  }
  timeline.addEventListener('pointerdown', (e) => {
    userMoved()
    if (e.pointerType === 'touch') {
      touches.set(e.pointerId, { x: e.clientX, y: e.clientY })
      if (touches.size === 2) {
        const [p, q] = [...touches.values()]
        pinch = { dist: dist(), pps, x: (p.x + q.x) / 2 - timeline.getBoundingClientRect().left }
      }
      return
    }
    if (e.button !== 0 || lane.contains(e.target as Node) || (e.target as HTMLElement).closest('.phpmv-pop'))
      return
    drag = { x: e.clientX, left: timeline.scrollLeft, id: e.pointerId, moved: false }
  })
  timeline.addEventListener('pointermove', (e) => {
    if (e.pointerType === 'touch' && touches.has(e.pointerId)) {
      touches.set(e.pointerId, { x: e.clientX, y: e.clientY })
      if (pinch && touches.size === 2) {
        const target = pinch.pps * pinchFactor(pinch.dist, dist())
        const x = pinch.x
        requestAnimationFrame(() => zoomTo(target, x))
      }
      return
    }
    if (!drag || drag.id !== e.pointerId)
      return
    const dx = e.clientX - drag.x
    if (!drag.moved && Math.abs(dx) < 5)
      return
    if (!drag.moved) {
      drag.moved = true
      timeline.setPointerCapture(e.pointerId)
      timeline.classList.add('phpmv-panning')
    }
    timeline.scrollLeft = drag.left - dx
    userMoved()
  })
  const endPointer = (e: PointerEvent) => {
    touches.delete(e.pointerId)
    if (touches.size < 2)
      pinch = null
    if (drag?.id === e.pointerId) {
      if (drag.moved)
        swallowClick = true
      drag = null
      timeline.classList.remove('phpmv-panning')
    }
  }
  timeline.addEventListener('pointerup', endPointer)
  timeline.addEventListener('pointercancel', endPointer)
  // A drag that panned isn't a click on the cut it started on.
  timeline.addEventListener('click', (e) => {
    if (swallowClick) {
      swallowClick = false
      e.stopPropagation()
      e.preventDefault()
    }
  }, true)

  // ─── The buttons ────────────────────────────────────────────────────────
  const btn = (icon: string, title: string, onclick: () => void) => {
    const b = h('button', { 'type': 'button', 'class': 'phpmv-btn phpmv-small phpmv-zbtn', title, 'aria-label': title, onclick })
    b.innerHTML = icon
    return b
  }
  const outBtn = btn(ICON.out, 'Zoom out (Ctrl + wheel)', () => zoomBy(1 / ZOOM_STEP))
  const inBtn = btn(ICON.in, 'Zoom in (Ctrl + wheel, or pinch)', () => zoomBy(ZOOM_STEP))
  const fitBtn = btn(ICON.fit, 'Fit the whole song', () => {
    zoomTo(0)
    timeline.scrollLeft = 0
  })
  const followBtn = btn(ICON.follow, '', () => {
    followOn = !followOn
    lastUser = 0
    syncButtons()
  })
  const controls = h('div', { 'class': 'phpmv-zoom', 'role': 'group', 'aria-label': 'Timeline zoom' }, outBtn, inBtn, fitBtn, followBtn)
  function syncButtons() {
    const dur = d.duration()
    const fit = fitPps(timeline.clientWidth, dur)
    const empty = !app.state().shots.length || !(dur > 0)
    outBtn.disabled = empty || pps <= fit * 1.001
    inBtn.disabled = empty || pps >= clampPps(Number.POSITIVE_INFINITY, fit) * 0.999
    fitBtn.disabled = empty || pps <= fit * 1.001
    followBtn.classList.toggle('phpmv-on', followOn)
    followBtn.setAttribute('aria-pressed', String(followOn))
    followBtn.title = followOn ? 'Following the playhead while it plays: click to stop' : 'Follow the playhead while it plays'
  }

  /** Keep the playhead (x px into the track) in view while it plays, unless the user just moved the view. */
  function follow(x: number, playing: boolean) {
    if (!followOn || !playing || performance.now() - lastUser < 3000)
      return
    const to = followScroll(x, timeline.scrollLeft, timeline.clientWidth, Math.max(0, track.scrollWidth - timeline.clientWidth))
    if (to !== null)
      timeline.scrollLeft = to
  }

  // ─── Painting a stretch ─────────────────────────────────────────────────
  let painting: { x0: number, band: HTMLElement, id: number } | null = null
  const timeAt = (clientX: number) => Math.max(0, Math.min(d.duration(), (clientX - track.getBoundingClientRect().left) / pps))
  lane.addEventListener('pointerdown', (e) => {
    if (e.button !== 0 || !app.state().analysis)
      return
    e.preventDefault()
    e.stopPropagation()
    closeEditor()
    const band = h('div', { class: 'phpmv-paintsel' })
    lane.append(band)
    painting = { x0: timeAt(e.clientX), band, id: e.pointerId }
    lane.setPointerCapture(e.pointerId)
    band.style.left = X(painting.x0)
    band.style.width = '2px'
  })
  lane.addEventListener('pointermove', (e) => {
    if (!painting || painting.id !== e.pointerId)
      return
    const t = timeAt(e.clientX)
    painting.band.style.left = X(Math.min(t, painting.x0))
    painting.band.style.width = W(Math.abs(t - painting.x0), 2)
  })
  lane.addEventListener('pointerup', (e) => {
    if (!painting || painting.id !== e.pointerId)
      return
    const p = painting
    painting = null
    p.band.remove()
    const t = timeAt(e.clientX)
    const a = app.state().analysis
    if (!a || Math.abs(t - p.x0) < 0.4)
      return
    const s = snapZone(p.x0, t, a.beats, downbeats(a).map(i => a.beats[i]), d.duration())
    openEditor({ start: s.start, end: s.end, cuts: 'set', tags: [], keep: false })
  })

  /** The painted stretches: a pill on the strip each, and a tint over the cuts. */
  function drawZones() {
    const zones = app.state().zones
    tints.replaceChildren(...zones.map(z => h('div', { class: 'phpmv-zone-tint', style: `left:${X(z.start)};width:${W(z.end - z.start, 2)}` })))
    lane.replaceChildren(...zones.map((z) => {
      const words = ruleWords(z) || 'as set'
      return h('button', { 'type': 'button', 'class': 'phpmv-zone', 'style': `left:${X(z.start)};width:${W(z.end - z.start, 14)}`, 'title': `${d.clock(z.start)}–${d.clock(z.end)}: ${words}. Click to change it`, 'aria-label': `Painted stretch ${d.clock(z.start)} to ${d.clock(z.end)}: ${words}`, 'onpointerdown': (e: PointerEvent) => e.stopPropagation(), 'onclick': (e: MouseEvent) => {
        e.stopPropagation()
        openEditor(z)
      } }, h('span', {}, words))
    }))
  }

  // The editor of one stretch: a draft until something is set, then the zone itself.
  const editor = h('div', { 'class': 'phpmv-pop phpmv-zone-pop', 'role': 'dialog', 'aria-label': 'Painted stretch', 'hidden': true })
  d.wrap.append(editor)
  let editing: (Omit<Zone, 'id'> & { id?: string }) | null = null
  function openEditor(z: Omit<Zone, 'id'> & { id?: string }) {
    editing = { ...z }
    drawEditor()
    editor.hidden = false
    // Over the stretch, kept inside the timeline.
    const box = d.wrap.getBoundingClientRect()
    const tl = timeline.getBoundingClientRect()
    const mid = tl.left + (z.start + z.end) / 2 * pps - timeline.scrollLeft
    const w = Math.min(340, box.width - 16)
    editor.style.width = `${w}px`
    editor.style.left = `${Math.max(8, Math.min(box.width - w - 8, mid - box.left - w / 2))}px`
    editor.style.bottom = `${Math.max(8, box.bottom - tl.bottom + 30)}px`
  }
  function closeEditor() {
    editing = null
    editor.hidden = true
  }
  function drawEditor() {
    const z = editing
    if (!z)
      return
    const apply = async (rule: SteerRule) => {
      editing = { ...z, ...rule }
      drawEditor()
      const id = await app.paint({ ...(z.id ? { id: z.id } : {}), start: z.start, end: z.end, ...rule })
      if (editing && id)
        editing = { ...editing, id }
      drawEditor()
    }
    const close = h('button', { 'type': 'button', 'class': 'phpmv-chip-x', 'aria-label': 'Close', 'title': 'Close', 'onclick': closeEditor })
    close.innerHTML = '<svg viewBox="0 0 16 16" width="12" height="12" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" aria-hidden="true"><path d="M4 4l8 8M12 4l-8 8"/></svg>'
    const parts: (HTMLElement | null)[] = [
      h('div', { class: 'phpmv-row phpmv-between' }, h('strong', { class: 'phpmv-num' }, `Stretch ${d.clock(z.start)}–${d.clock(z.end)}`), close),
      ...ruleControls(z, 'this stretch', d.knownTags(), rule => void apply(rule)),
      h('div', { class: 'phpmv-row phpmv-zone-acts' },
        h('button', { type: 'button', class: 'phpmv-btn phpmv-small', title: 'Other clips for the cuts in this stretch; the rest stay', disabled: !app.state().shots.length, onclick: () => void app.reshufflePart((z.start + z.end) / 2) }, 'Reshuffle here'),
        z.id ? h('button', { type: 'button', class: 'phpmv-btn phpmv-small phpmv-danger', onclick: () => {
          void app.paint({ id: z.id }, true)
          closeEditor()
        } }, 'Clear') : null,
        h('button', { type: 'button', class: 'phpmv-btn phpmv-small', onclick: closeEditor }, 'Done')),
      z.id ? null : h('p', { class: 'phpmv-hint' }, 'Pick how this stretch cuts, or which clips it takes. Nothing is painted until you do.'),
    ]
    editor.replaceChildren(...parts.filter((x): x is HTMLElement => !!x))
  }
  const onDown = (e: PointerEvent) => {
    if (!editor.hidden && !editor.contains(e.target as Node) && !lane.contains(e.target as Node))
      closeEditor()
  }
  document.addEventListener('pointerdown', onDown, true)

  return {
    pps: () => pps,
    layout,
    attach,
    redraw,
    drawZones,
    controls,
    syncButtons,
    follow,
    userMoved,
    zoomBy,
    destroy() {
      cancelAnimationFrame(raf)
      document.removeEventListener('pointerdown', onDown, true)
      editor.remove()
    },
  }
}

export type TimelineView = ReturnType<typeof createTimelineView>
