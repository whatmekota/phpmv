import type { App } from './app'
import type { FxKind, FxPresetId, Transitions } from './fx'
import type { Caption } from './captions'
import type { Cut } from './planner'
import type { DeviceSource, Project } from './project'
import { DEFAULT_DEPTH } from './project'
import type { Pace, PresetId, Rules } from './rules'
import type { BeatSource } from './scriptBeats'
import type { LibraryVideo } from './types'
import type { ExportFps, ExportSize, Frame } from './render'
import { nearestBeat } from './captions'
import { cutCounts, cutNumber, energyBins, keyAction, localBpm, neighbourShot, planSummary, poolAdvice, songFacts, summaryWords, whyWords } from './facts'
import { FX_HINTS, FX_KINDS, FX_NAMES, FX_PRESETS, fxPresetOf } from './fx'
import { speedLabel } from './offline'
import { filterPool, folders, looksLikePmv } from './pool'
import { PRESETS } from './rules'
import { estimateBytes, sizeLabel, sizesFor } from './render'
import { dbWords } from './loudness'
import { MAX_CLIP } from './mix'
import { clock } from './schedule'
import { clipsLater, renderYourClips, sourceSwitch } from './clipsUi'
import { densityRow, partsFold } from './steerUi'
import { createTimelineView, W, X } from './tlZoom'

/**
 * The page. A sidebar of three steps (1 the song or PMV, 2 the clips, 3 the
 * style) with the primary action, Make PMV, always at its foot; the picture
 * beside it (a guide, the song's facts or the progress until there's a
 * plan), the transport, the timeline (cuts over the song's energy, drops
 * marked) and an inspector for the picked cut. Projects and the keys are in
 * the header.
 *
 * Plain DOM. Each part is built by its own function and built again only
 * when what it shows changes, so typing and open folds aren't disturbed;
 * the playhead and the clock move every frame.
 */

export interface PageDeps {
  app: App
  thumbnail: (id: string) => Promise<string | null>
  /** The theme changed, its colours already in the CSS variables: what is drawn on a canvas is drawn again. Returns an unsubscribe. */
  onTheme?: (fn: () => void) => () => void
}

type Kid = Node | string | null | false | undefined

function h<K extends keyof HTMLElementTagNameMap>(tag: K, props: Record<string, unknown> = {}, ...kids: Kid[]): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag)
  for (const [k, v] of Object.entries(props)) {
    if (k === 'class')
      el.className = String(v)
    else if (k.startsWith('on') && typeof v === 'function')
      el.addEventListener(k.slice(2), v as EventListener)
    else if (k === 'value' && 'value' in el)
      (el as HTMLInputElement).value = String(v)
    else if (k === 'checked' && 'checked' in el)
      (el as HTMLInputElement).checked = !!v
    else if (v !== undefined && v !== null && v !== false)
      el.setAttribute(k, v === true ? '' : String(v))
  }
  for (const c of kids) {
    if (c !== null && c !== false && c !== undefined)
      el.append(c)
  }
  // A slider's track fills up to its value, as playhound's do.
  if (el instanceof HTMLInputElement && el.type === 'range') {
    fillRange(el)
    el.addEventListener('input', () => fillRange(el))
  }
  return el
}

/** How far along a slider is, for its filled track (--pct). Call after setting its value in code. */
function fillRange(el: HTMLInputElement) {
  const lo = Number(el.min || 0)
  const hi = Number(el.max || 100)
  const f = hi > lo ? (Number(el.value) - lo) / (hi - lo) : 0
  el.style.setProperty('--pct', `${Math.round(Math.max(0, Math.min(1, f)) * 1000) / 10}%`)
}

function select(value: string, options: [string, string][], onChange: (v: string) => void, label?: string): HTMLSelectElement {
  const s = h('select', { 'class': 'phpmv-input', 'aria-label': label, 'onchange': () => onChange(s.value) }, ...options.map(([v, l]) => h('option', { value: v }, l)))
  s.value = value
  return s
}

function field(label: string, control: Node, hint?: string): HTMLElement {
  return h('label', { class: 'phpmv-field' }, h('span', { class: 'phpmv-label' }, label), control, hint ? h('span', { class: 'phpmv-hint' }, hint) : null)
}

/** An on/off setting: its words, then a switch, as playhound's settings have them. */
function check(on: boolean, label: string, onchange: (v: boolean) => void, title?: string) {
  return h('label', { class: 'phpmv-check', title }, h('span', { class: 'phpmv-check-text' }, label), h('input', { 'type': 'checkbox', 'role': 'switch', 'class': 'phpmv-switch', 'checked': on, 'aria-checked': String(on), 'onchange': (e: Event) => onchange((e.target as HTMLInputElement).checked) }))
}

/** A row of buttons, one pressed. */
function segmented<T extends string>(value: T, options: { value: T, label: string, title?: string }[], onPick: (v: T) => void, label: string): HTMLElement {
  return h('div', { 'class': 'phpmv-seg', 'role': 'radiogroup', 'aria-label': label }, ...options.map(o =>
    h('button', { 'type': 'button', 'role': 'radio', 'aria-checked': String(o.value === value), 'class': o.value === value ? 'phpmv-on' : '', 'title': o.title, 'onclick': () => onPick(o.value) }, o.label)))
}

/** A colour of its own for each clip, so the timeline shows where a clip comes back. */
export function clipHue(id: string): number {
  let x = 2166136261
  for (let i = 0; i < id.length; i++)
    x = Math.imul(x ^ id.charCodeAt(i), 16777619)
  return (x >>> 0) % 360
}

const svg = (body: string, size = 16, fill = false) => `<svg viewBox="0 0 16 16" width="${size}" height="${size}" ${fill ? 'fill="currentColor"' : 'fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"'} aria-hidden="true">${body}</svg>`
const ICON = {
  play: svg('<path d="M4 2.5v11l9-5.5z"/>', 16, true),
  pause: svg('<path d="M3.5 2.5h3v11h-3zM9.5 2.5h3v11h-3z"/>', 16, true),
  stop: svg('<rect x="3" y="3" width="10" height="10" rx="1"/>', 16, true),
  full: svg('<path d="M2.5 6V2.5H6M10 2.5h3.5V6M13.5 10v3.5H10M6 13.5H2.5V10"/>'),
  lock: svg('<path d="M5 7V5a3 3 0 0 1 6 0v2h.5A1.5 1.5 0 0 1 13 8.5v5a1.5 1.5 0 0 1-1.5 1.5h-7A1.5 1.5 0 0 1 3 13.5v-5A1.5 1.5 0 0 1 4.5 7zm1.5 0h3V5a1.5 1.5 0 0 0-3 0z"/>', 12, true),
  check: svg('<path d="M3.5 8.5l3 3 6-7"/>', 14),
  shuffle: svg('<path d="M2 4.5h2.5c2 0 3 1.5 4 3.5s2 3.5 4 3.5H14M2 11.5h2.5c1.2 0 2-.6 2.7-1.5M10 4.5h4M12 2.5l2 2-2 2M12 9.5l2 2-2 2"/>'),
  folder: svg('<path d="M2 4.5h4l1.5 1.5H14v6.5H2z"/>'),
  prev: svg('<path d="M10 3.5L5.5 8l4.5 4.5"/>'),
  next: svg('<path d="M6 3.5l4.5 4.5L6 12.5"/>'),
  open: svg('<path d="M9 2.5h4.5V7M13.5 2.5L7.5 8.5M12 9.5v4H2.5V4h4"/>'),
  x: svg('<path d="M4 4l8 8M12 4l-8 8"/>', 12),
  shuffle1: svg('<path d="M2.5 5h8l-2-2M13.5 11h-8l2 2"/>'),
  playFrom: svg('<path d="M5 3.5v9l7-4.5z"/>', 16, true),
  up: svg('<path d="M5.5 7.5V13.5H3V7.5zM5.5 7.5l3-5c1.2 0 1.8.8 1.5 2l-.5 2h3.3c.9 0 1.4.8 1.2 1.6l-1.3 4.6c-.2.6-.7.8-1.2.8H5.5"/>'),
  down: svg('<path d="M5.5 8.5V2.5H3v6zM5.5 8.5l3 5c1.2 0 1.8-.8 1.5-2l-.5-2h3.3c.9 0 1.4-.8 1.2-1.6L12.7 3.3c-.2-.6-.7-.8-1.2-.8H5.5"/>'),
  caption: svg('<path d="M2.5 3.5h11v9h-11z"/><path d="M5 7h6M5 9.5h4"/>'),
  trash: svg('<path d="M3 4.5h10M6.5 4.5V3h3v1.5M4.5 4.5l.7 8.5h5.6l.7-8.5"/>'),
  undo: svg('<path d="M5 6.5H10a3 3 0 0 1 0 6H6.5M5 6.5L7.5 4M5 6.5L7.5 9"/>'),
  vol: svg('<path d="M2.5 6v4h2.5l3.5 3V3L5 6Z"/><path d="M11 5.5a3.5 3.5 0 0 1 0 5M12.8 3.8a6 6 0 0 1 0 8.4"/>'),
  muted: svg('<path d="M2.5 6v4h2.5l3.5 3V3L5 6Z"/><path d="M11 6l3.5 4M14.5 6L11 10"/>'),
  film: svg('<rect x="2" y="3" width="12" height="10" rx="1.5"/><path d="M2 6h12M2 10h12M5.5 3v3M10.5 3v3M5.5 10v3M10.5 10v3"/>'),
  skipBack: svg('<path d="M3.5 3v10"/><path d="M13 3.2v9.6L5.5 8z" fill="currentColor"/>'),
  skipFwd: svg('<path d="M12.5 3v10"/><path d="M3 3.2v9.6L10.5 8z" fill="currentColor"/>'),
  clip: svg('<rect x="1.5" y="4" width="8" height="8" rx="1.5"/><path d="M12 6.2a2.6 2.6 0 0 1 0 3.6M13.7 4.5a5 5 0 0 1 0 7"/>'),
  clipOff: svg('<rect x="1.5" y="4" width="8" height="8" rx="1.5"/><path d="M11.5 6.3l3.2 3.4M14.7 6.3l-3.2 3.4"/>'),
  clipOffSm: svg('<path d="M2.5 6v4h2.5l3.5 3V3L5 6Z"/><path d="M11 6l3.5 4M14.5 6L11 10"/>', 12),
  clipLow: svg('<path d="M2.5 6v4h2.5l3.5 3V3L5 6Z"/><path d="M11 6a2.6 2.6 0 0 1 0 4"/>', 12),
  clipHigh: svg('<path d="M2.5 6v4h2.5l3.5 3V3L5 6Z"/><path d="M11 6a2.6 2.6 0 0 1 0 4M12.8 4.2a5 5 0 0 1 0 7.6"/>', 12),
  save: svg('<path d="M3 2.5h7.5L13.5 5.5v8H3z"/><path d="M5.5 2.5v3h4.5v-3M5.5 13.5V9.5h5v4"/>'),
  script: svg('<path d="M4 1.5h5.5l3 3v10H4z"/><path d="M6 10.5l1.2-2.2 1.5 2.7 1.3-3.2"/>'),
  spark: svg('<path d="M8 1.5l1.5 4.6 4.7 1.5-4.7 1.5L8 13.8l-1.5-4.7L1.8 7.6l4.7-1.5z"/>', 16, true),
  likeSm: svg('<path d="M5.5 7.5V13.5H3V7.5zM5.5 7.5l3-5c1.2 0 1.8.8 1.5 2l-.5 2h3.3c.9 0 1.4.8 1.2 1.6l-1.3 4.6c-.2.6-.7.8-1.2.8H5.5"/>', 12),
  keys: svg('<rect x="1.5" y="4" width="13" height="8" rx="1.5"/><path d="M4 6.5h.01M6.5 6.5h.01M9 6.5h.01M11.5 6.5h.01M5 9.5h6"/>'),
  reshufflePart: svg('<path d="M1.5 3v10M14.5 3v10"/><path d="M4 5.5h3c1.5 0 2 1 2.6 2.5S11 10.5 12.5 10.5M4 10.5h2.2M10 5.5h2.5M11.3 4.2l1.3 1.3-1.3 1.3M11.3 9.2l1.3 1.3-1.3 1.3"/>'),
  pin: svg('<path d="M6 2.5h4M7 2.5v4L4.5 9h7L9 6.5v-4M8 9v4.5"/>'),
}

const iconBtn = (icon: string, title: string, onclick: () => void, cls = '') => {
  const b = h('button', { 'type': 'button', 'class': `phpmv-btn phpmv-icon ${cls}`, title, 'aria-label': title, onclick })
  b.innerHTML = icon
  return b
}

const PACE_CARDS: { id: Pace, name: string, desc: string }[] = [
  { id: 'calm', name: 'Calm', desc: '2–4 bars a cut' },
  { id: 'normal', name: 'Normal', desc: '1–4 bars, by loudness' },
  { id: 'frantic', name: 'Frantic', desc: 'Half a bar to 2' },
  { id: 'kick', name: 'Every kick', desc: 'Flash cuts in the drops, long in breakdowns' },
  { id: 'beat', name: 'Every beat', desc: 'Flash cuts wherever the beat is steady' },
  { id: 'beat2', name: 'Every 2 beats', desc: 'Flash cuts, a little calmer' },
  { id: 'custom', name: 'Custom', desc: 'Your own cut rules (Advanced)' },
]

function fitWords(c: Cut, mode: string, device: string): string {
  if (!c.ratio)
    return c.spm ? 'held shot: no beat to follow' : 'no steady action fitted: shown at its own pace'
  const per = mode === 'revideo' || device === 'auto' ? 'device stroke' : 'beat'
  const how = c.ratio === 1 ? `a stroke per ${per}` : c.ratio < 1 ? `a stroke every other ${per}` : `two strokes per ${per}`
  return `${how} · ${c.spm} strokes/min · ${onBeat(c)}`
}

/** A cut's stroke rate against the music under it: "142 strokes/min to 143 bpm". */
function rateWords(c: Cut, bpm: number): string {
  if (!c.ratio || !c.spm)
    return ''
  const per = c.ratio === 1 ? 'one a beat' : c.ratio < 1 ? 'one every other beat' : 'two a beat'
  return bpm > 0 ? `${c.spm} strokes/min to ${Math.round(bpm)} bpm` : `${c.spm} strokes/min, ${per}`
}

/** What a block says about its strokes when it's wide enough: "142", "71 ½", "240 ×2". */
const rateLabel = (c: Cut) => (!c.ratio || !c.spm ? '' : `${c.spm}${c.ratio === 1 ? '' : c.ratio < 1 ? ' ½' : ' ×2'}`)

const onBeat = (c: Cut) => (!c.ratio ? 'no beat' : c.error < 0.05 ? 'on the beat' : c.error < 0.15 ? 'close to the beat' : 'loosely on the beat')

function lengthWords(c: Cut): string {
  const beats = Math.round(c.bars * 4)
  const n = !c.bars ? 'held' : beats % 4 === 0 ? `${beats / 4} bar${beats === 4 ? '' : 's'}` : `${beats} beat${beats === 1 ? '' : 's'}`
  return `${n} (${(c.end - c.start).toFixed(1)} s)`
}

export function mountPage(root: HTMLElement, deps: PageDeps): () => void {
  const { app } = deps
  const player = app.player
  root.classList.add('phpmv-root')
  root.tabIndex = 0

  // ─── Thumbnails, cached, a few at a time ─────────────────────────────────
  const thumbs = new Map<string, string | null>()
  const waiting = new Map<string, ((url: string | null) => void)[]>()
  const queue: string[] = []
  let loading = 0
  function thumb(id: string, apply: (url: string | null) => void) {
    if (thumbs.has(id)) {
      apply(thumbs.get(id)!)
      return
    }
    const list = waiting.get(id)
    if (list) {
      list.push(apply)
      return
    }
    waiting.set(id, [apply])
    queue.push(id)
    pump()
  }
  function pump() {
    while (loading < 3 && queue.length) {
      const id = queue.shift()!
      loading++
      deps.thumbnail(id).catch(() => null).then((url) => {
        loading--
        thumbs.set(id, url)
        for (const fn of waiting.get(id) ?? [])
          fn(url)
        waiting.delete(id)
        pump()
      })
    }
  }
  const thumbBg = (el: HTMLElement, id: string) => thumb(id, (url) => {
    if (url)
      el.style.backgroundImage = `url("${url}")`
  })

  // ─── Skeleton ────────────────────────────────────────────────────────────
  const modeSeg = h('div', { class: 'phpmv-modes' })
  const projBtn = h('button', { 'type': 'button', 'class': 'phpmv-btn phpmv-proj-btn', 'aria-haspopup': 'true', 'onclick': () => toggleProjects() })
  const projMenu = h('div', { class: 'phpmv-pop phpmv-proj-menu', hidden: true })
  const status = h('div', { class: 'phpmv-status' })
  const helpBtn = iconBtn(ICON.keys, 'Keys and the timeline (?)', () => toggleHelp(), 'phpmv-ghost')
  const helpPop = h('div', { class: 'phpmv-pop phpmv-help', hidden: true },
    h('h3', {}, 'Keys'),
    ...([['Space', 'Play or pause'], ['R', 'Reshuffle (locked cuts stay)'], ['L', 'Lock or unlock the picked cut'], ['← →', 'The cut before or after'], ['U', 'More like this (the picked cut)'], ['D', 'Never this bit (the picked cut)'], ['M', 'Mute the picked cut’s clip, everywhere it plays (the music, with no cut picked)'], ['[ ]', 'The picked cut’s clip quieter or louder'], ['Shift + M', 'Mute the music'], ['↑ ↓ or + −', 'The music louder or quieter'], ['Ctrl + Z', 'Undo the last cut or caption change'], ['Delete', 'Delete the picked caption'], ['Double-click', 'The caption row: add a caption'], ['Right-click', 'A caption: edit or delete it'], ['Ctrl + wheel', 'Zoom the timeline (or pinch, or its buttons); drag it to move along'], ['?', 'This list'], ['Esc', 'Panic, as everywhere in playhound']] as const)
      .map(([k, d]) => h('div', { class: 'phpmv-key' }, h('kbd', {}, k), h('span', {}, d))),
    h('h3', { class: 'phpmv-help-h' }, 'Reading the timeline'),
    ...([['phpmv-mark-drop', 'A cut on a drop'], ['phpmv-mark-bar', 'A cut on a bar line'], ['phpmv-mark-beat', 'A cut on a beat'], ['phpmv-mark-held', 'A held shot: no beat there'], ['phpmv-mark-bar phpmv-mark-stroke', 'A dot: the cut lands as your device’s stroke bottoms out']] as const)
      .map(([cls, d]) => h('div', { class: 'phpmv-key' }, h('span', { class: 'phpmv-legend' }, h('i', { class: `phpmv-mark ${cls}` })), h('span', {}, d))),
    h('div', { class: 'phpmv-key' }, h('span', { class: 'phpmv-legend phpmv-num' }, '142 ½'), h('span', {}, 'On a clip: its strokes a minute as shown; ½ a stroke every other beat, ×2 two a beat')),
    h('div', { class: 'phpmv-key' }, h('span', { class: 'phpmv-legend' }, h('i', { class: 'phpmv-mark-loose' })), h('span', {}, 'An amber edge: its strokes are only loosely on the beat')),
    h('div', { class: 'phpmv-key' }, h('span', { class: 'phpmv-legend' }, h('i', { class: 'phpmv-mark-int' })), h('span', {}, 'The thin line at the foot: how hard each clip goes, over the music’s energy')),
    h('div', { class: 'phpmv-key' }, h('span', { class: 'phpmv-legend' }, h('i', { class: 'phpmv-legend-dev' }), h('i', { class: 'phpmv-legend-clip' })), h('span', {}, 'Zoomed in: a dot where your device’s stroke bottoms out, a tick where the clip’s does')),
    h('div', { class: 'phpmv-key' }, h('span', { class: 'phpmv-legend' }, h('i', { class: 'phpmv-legend-zone' })), h('span', {}, 'A painted stretch: drag along the strip at the foot to paint one')))
  const brand = h('div', { class: 'phpmv-brand' }, h('span', { class: 'phpmv-brand-mark' }), h('span', {}, 'PMV maker'))
  brand.firstElementChild!.innerHTML = ICON.spark
  const head = h('header', { class: 'phpmv-head' },
    brand,
    modeSeg,
    h('div', { class: 'phpmv-proj' }, projBtn, projMenu),
    status,
    h('div', { class: 'phpmv-help-wrap' }, helpBtn, helpPop))

  const steps = h('div', { class: 'phpmv-steps' })
  const stepSource = h('section', { class: 'phpmv-step' })
  const stepClips = h('section', { class: 'phpmv-step' })
  const stepStyle = h('section', { class: 'phpmv-step' })
  steps.append(stepSource, stepClips, stepStyle)
  const makeBtn = h('button', { type: 'button', class: 'phpmv-btn phpmv-primary phpmv-make', onclick: () => void app.plan() }, 'Make PMV')
  const shuffleBtn = h('button', { type: 'button', class: 'phpmv-btn', title: 'Other clips for the same cuts; locked cuts stay (R)', onclick: () => void app.reshuffle() })
  shuffleBtn.innerHTML = `${ICON.shuffle}<span class="phpmv-lbl">Reshuffle</span>`
  const footPlay = h('button', { type: 'button', class: 'phpmv-btn phpmv-icon', onclick: () => void app.play() })
  const footHint = h('div', { class: 'phpmv-foot-hint' })
  // Keeping it: the project (to play again) and the device's script (to use anywhere).
  const keepProject = h('button', { type: 'button', class: 'phpmv-btn', title: 'Save this PMV as a project, to open and play again', onclick: () => {
    const st = app.state()
    if (st.project) {
      void app.saveProject(st.project.name).then(buildHeadProject)
      return
    }
    toggleProjects(true)
    head.scrollIntoView({ block: 'nearest' })
    requestAnimationFrame(() => projMenu.querySelector<HTMLInputElement>('input')?.focus())
  } })
  const keepScript = h('button', { type: 'button', class: 'phpmv-btn', title: 'Save the script your device plays as a .funscript', onclick: () => void app.saveFunscript() })
  keepScript.innerHTML = `${ICON.script}<span>Funscript</span>`
  // The PMV as a video file, to play like any scripted video (with playhound's overlays).
  const exportBtn = h('button', { type: 'button', class: 'phpmv-btn', title: 'Record this PMV to a video file, to save with its funscript', onclick: () => toggleExport(true) })
  const keepRow = h('div', { class: 'phpmv-row phpmv-keep', hidden: true }, keepProject, keepScript, exportBtn)
  const foot = h('div', { class: 'phpmv-foot' }, footHint, h('div', { class: 'phpmv-row phpmv-make-row' }, makeBtn, shuffleBtn, footPlay), keepRow)
  const sidebar = h('aside', { class: 'phpmv-side' }, steps, foot)

  const guide = h('div', { class: 'phpmv-guide' })
  const screenWrap = h('div', { class: 'phpmv-screen-wrap', ondblclick: () => fullscreen() }, player.el, guide)
  /** The picture and its transport: what goes full screen, so the controls (and the volume) come along. */
  // The picture's area takes whatever height the transport, the timeline and
  // the inspector leave; the 16:9 picture fits in it by width and height.
  const screenArea = h('div', { class: 'phpmv-screen-area' }, screenWrap)
  const playerBox = h('div', { class: 'phpmv-player' }, screenArea)
  // The transport, as playhound's player has it: a thin seek line across the
  // top, the time either side of a round play button with the cut before and
  // after, and the mix on the right (the music, and the clips' own sound).
  const playBtn = h('button', { 'type': 'button', 'class': 'phpmv-play', 'aria-label': 'Play (Space)', 'title': 'Play (Space)', 'onclick': () => void app.play() })
  playBtn.innerHTML = ICON.play
  const stopBtn = iconBtn(ICON.stop, 'Stop: back to the start', () => app.stop(), 'phpmv-ghost phpmv-sm')
  const prevCutBtn = iconBtn(ICON.skipBack, 'The cut before', () => skipCut(-1), 'phpmv-ghost')
  const nextCutBtn = iconBtn(ICON.skipFwd, 'The cut after', () => skipCut(1), 'phpmv-ghost')
  const timeLabel = h('span', { class: 'phpmv-time phpmv-num' }, '0:00')
  const durLabel = h('span', { class: 'phpmv-time phpmv-time-end phpmv-num' }, '0:00')
  const seek = h('input', { 'type': 'range', 'class': 'phpmv-seek', 'min': '0', 'max': '1000', 'value': '0', 'step': '1', 'aria-label': 'Position', 'oninput': () => {
    const d = player.state().duration
    if (d)
      app.seek((Number(seek.value) / 1000) * d)
  } })
  // Held while dragging: the line stops following the playhead until let go.
  let seekHeld = false
  seek.addEventListener('pointerdown', () => (seekHeld = true))
  const letGo = () => (seekHeld = false)
  document.addEventListener('pointerup', letGo)
  seek.addEventListener('blur', () => (seekHeld = false))
  const follow = h('span', { class: 'phpmv-follow' })
  const fullBtn = iconBtn(ICON.full, 'Full screen (double-click the picture)', () => fullscreen(), 'phpmv-ghost')
  const saveScript = h('button', { type: 'button', class: 'phpmv-btn', title: 'Save the script your device plays as a .funscript', onclick: () => void app.saveFunscript() }, 'Save funscript')
  // The music's volume (the song, or the PMV's own).
  const muteBtn = iconBtn(ICON.vol, 'Mute the music (Shift+M)', () => app.setMuted(!app.volume().muted), 'phpmv-ghost')
  const volume = h('input', { 'type': 'range', 'class': 'phpmv-volume', 'min': '0', 'max': '100', 'step': '1', 'aria-label': 'Music volume', 'title': 'Music volume (↑ ↓)', 'oninput': () => app.setVolume(Number(volume.value) / 100) })
  volume.addEventListener('wheel', (e) => {
    e.preventDefault()
    app.setVolume(app.volume().volume + (e.deltaY < 0 ? 0.05 : -0.05))
  }, { passive: false })
  // The clips' own sound under it: the Clip sound setting (saved with the project).
  let clipSoundBefore = 0.6
  const clipsBtn = iconBtn(ICON.clipOff, 'Clip sound', () => {
    const now = settings().clipSound
    if (now > 0)
      clipSoundBefore = now
    set({ clipSound: now > 0 ? 0 : clipSoundBefore })
  }, 'phpmv-ghost')
  const clipsVol = h('input', { 'type': 'range', 'class': 'phpmv-volume', 'min': '0', 'max': '200', 'step': '5', 'aria-label': 'Clip sound', 'title': 'The clips’ own sound under the music, up to 200%', 'oninput': () => app.setSettings({ clipSound: Number(clipsVol.value) / 100 }), 'onchange': () => set({ clipSound: Number(clipsVol.value) / 100 }) })
  const transport = h('div', { class: 'phpmv-transport' },
    h('div', { class: 'phpmv-scrub' }, seek),
    h('div', { class: 'phpmv-bar' },
      h('div', { class: 'phpmv-bar-left' }, timeLabel, follow),
      h('div', { class: 'phpmv-bar-mid' }, stopBtn, prevCutBtn, playBtn, nextCutBtn),
      h('div', { class: 'phpmv-bar-right' },
        h('div', { class: 'phpmv-vol', title: 'The music' }, muteBtn, volume),
        h('div', { class: 'phpmv-vol', title: 'The clips’ own sound' }, clipsBtn, clipsVol),
        durLabel, fullBtn)))
  /** The playhead to the start of the cut before or after the one playing. */
  function skipCut(dir: 1 | -1) {
    const starts = [...new Set(app.state().cuts.map(c => c.start))].sort((a, b) => a - b)
    const t = player.state().time
    const to = dir > 0 ? starts.find(s => s > t + 0.05) : [...starts].reverse().find(s => s < t - 0.6)
    app.seek(to ?? (dir > 0 ? t : 0))
  }

  const track = h('div', { class: 'phpmv-tl-track' })
  const timeline = h('div', { 'class': 'phpmv-tl', 'aria-label': 'Timeline' }, track)
  const tip = h('div', { class: 'phpmv-tip', hidden: true })
  const addCapBtn = h('button', { type: 'button', class: 'phpmv-btn phpmv-small', title: 'A caption on the beat at the playhead (or click the caption row)', onclick: () => addCaptionAt(player.state().time) }, '+ Caption')
  const dropCapsBtn = h('button', { type: 'button', class: 'phpmv-btn phpmv-small', title: 'A caption on every drop found in the song', onclick: () => {
    const n = app.captionDrops()
    if (!n)
      flashHint('Every drop has a caption already (or no drops were found).')
  } }, 'Captions on every drop')
  const clearCapsBtn = h('button', { type: 'button', class: 'phpmv-btn phpmv-small', title: 'Remove every caption (Ctrl+Z brings them back)', onclick: () => {
    leaveCaption()
    app.removeAllCaptions()
    drawInspector()
  } }, 'Remove all captions')
  const CAPTION_HINT = 'Double-click the caption row to add one; right-click one to edit or delete it.'
  const toolHint = h('span', { class: 'phpmv-muted phpmv-tl-hint phpmv-num' }, CAPTION_HINT)
  const tlTools = h('div', { class: 'phpmv-tl-tools' }, addCapBtn, dropCapsBtn, clearCapsBtn, toolHint)
  function flashHint(text: string) {
    const was = toolHint.textContent
    toolHint.textContent = text
    setTimeout(() => {
      if (toolHint.textContent === text)
        toolHint.textContent = was
    }, 3000)
  }
  const tlWrap = h('div', { class: 'phpmv-tl-wrap' }, tlTools, timeline, tip)
  /** Zoom, panning, following the playhead, what's drawn for the part in view, and painting stretches. */
  const view = createTimelineView({
    app,
    timeline,
    track,
    wrap: tlWrap,
    duration: () => duration(),
    clock,
    whyWords,
    knownTags: () => libTags(),
  })
  tlTools.append(view.controls)
  const inspector = h('div', { class: 'phpmv-insp' })
  playerBox.append(transport)
  const stage = h('section', { class: 'phpmv-stage' }, playerBox, tlWrap, inspector)
  const main = h('div', { class: 'phpmv-main' }, sidebar, stage)
  const exportCard = h('div', { 'class': 'phpmv-modal-card', 'role': 'dialog', 'aria-modal': 'true', 'aria-label': 'Export video' })
  const exportModal = h('div', { class: 'phpmv-modal', hidden: true }, exportCard)
  exportModal.addEventListener('pointerdown', (e) => {
    // A click on the backdrop puts it away (a running export carries on).
    if (e.target === exportModal)
      toggleExport(false)
  })
  const page = h('div', { class: 'phpmv' }, head, main, exportModal)
  root.append(page)

  function fullscreen() {
    if (document.fullscreenElement)
      void document.exitFullscreen().catch(() => {})
    else
      void playerBox.requestFullscreen().catch(() => {})
  }

  // ─── Library-backed lists ────────────────────────────────────────────────
  let lib: LibraryVideo[] = []
  let projects: Project[] = []
  async function loadLists() {
    lib = await app.videos().catch(() => [])
    projects = await app.projects().catch(() => [])
    buildAll()
  }

  /** The library's tags, most used first. */
  let tagsOf: { lib: LibraryVideo[], tags: string[] } | null = null
  function libTags(): string[] {
    if (tagsOf?.lib !== lib) {
      const n = new Map<string, number>()
      for (const v of lib) {
        if (v.hasScript)
          v.tags.forEach(t => n.set(t, (n.get(t) ?? 0) + 1))
      }
      tagsOf = { lib, tags: [...n].sort((x, y) => y[1] - x[1]).map(([t]) => t) }
    }
    return tagsOf.tags
  }

  const settings = () => app.state().settings
  /** Settings changes from the sidebar. The steps that show them are built again. */
  function set(patch: Parameters<App['setSettings']>[0]) {
    app.setSettings(patch)
    if (patch.pool)
      buildClips()
    if (patch.rules || patch.pace || patch.fx || patch.device || patch.fill !== undefined || patch.frame || patch.camera || patch.clipSound !== undefined || patch.vary !== undefined || patch.depth !== undefined || patch.density !== undefined || patch.parts)
      keepFolds(stepStyle, buildStyle)
    if (patch.beats !== undefined || patch.skip !== undefined || patch.spb !== undefined || patch.tempo !== undefined)
      buildSource()
  }

  /** Build a part again, keeping which of its folds are open. */
  function keepFolds(el: HTMLElement, build: () => void) {
    const open = [...el.querySelectorAll('details')].map(d => d.open)
    build()
    el.querySelectorAll('details').forEach((d, i) => (d.open = open[i] ?? false))
  }

  function stepHead(n: number, title: string, done: boolean, extra?: Node): HTMLElement {
    const badge = h('span', { class: `phpmv-badge${done ? ' phpmv-done' : ''}`, title: done ? 'Done' : 'To do' })
    badge.innerHTML = done ? ICON.check : String(n)
    return h('div', { class: 'phpmv-step-head' }, badge, h('h2', {}, title), extra ?? null)
  }

  // ─── Step 1: the song, or the PMV ────────────────────────────────────────
  let pickerOpen = false
  let pickerQuery = ''
  let sourceKey = ''

  function energyStrip(height: number, drops: number[], duration: number): HTMLCanvasElement {
    const c = h('canvas', { 'class': 'phpmv-energy', 'height': String(height), 'aria-hidden': 'true' })
    requestAnimationFrame(() => drawEnergy(c, drops, duration))
    strips.set(c, () => drawEnergy(c, drops, duration))
    return c
  }
  /** The energy strips on the page, to draw again in a new theme's colours (the ones gone from the page are dropped then). */
  const strips = new Map<HTMLCanvasElement, () => void>()
  function retheme() {
    for (const [c, draw] of strips) {
      if (c.isConnected)
        draw()
      else
        strips.delete(c)
    }
    view.redraw()
    app.retheme()
  }

  function drawEnergy(c: HTMLCanvasElement, drops: number[], duration: number) {
    const a = app.state().analysis
    const w = Math.max(1, Math.min(16000, Math.round(c.clientWidth || 300)))
    const dpr = Math.min(2, window.devicePixelRatio || 1)
    const hh = c.clientHeight || Number(c.getAttribute('height')) || 30
    c.width = Math.round(w * dpr)
    c.height = Math.round(hh * dpr)
    const g = c.getContext('2d')
    if (!g || !a)
      return
    const cs = getComputedStyle(document.documentElement)
    const accent = cs.getPropertyValue('--accent').trim() || '#e0559a'
    const text = cs.getPropertyValue('--text').trim() || '#eee'
    g.scale(dpr, dpr)
    const bins = energyBins(a, Math.max(1, Math.round(w / 3)))
    const bw = w / bins.length
    g.fillStyle = accent
    g.globalAlpha = 0.55
    bins.forEach((x, i) => {
      const bh = Math.max(x > 0 ? 2 : 0, x * (hh - 2))
      g.fillRect(i * bw, hh - bh, Math.max(1, bw - 1), bh)
    })
    g.globalAlpha = 0.9
    g.fillStyle = text
    for (const t of drops) {
      const x = (t / (duration || a.duration)) * w
      g.fillRect(Math.round(x), 0, 2, hh)
    }
  }

  /**
   * The song's tempo: how many strokes a beat the device makes (Make, on the
   * music), held under the speed ceiling; and the beat grid as found, or at
   * half or double for a song heard an octave off.
   */
  function tempoControls(): HTMLElement | null {
    const st = app.state()
    const a = st.analysis
    const raw = app.rawBpm()
    const s = st.settings
    if (!a || !raw)
      return null
    const out = h('div', { class: 'phpmv-tempo' })
    if (s.mode === 'make' && s.device === 'auto') {
      const k = app.strokes()
      const per = (v: number) => (v === 0.5 ? 'every other beat' : v === 1 ? 'every beat' : 'twice a beat')
      const note = k.limited
        ? `Your speed ceiling is ${Math.round(k.ceiling)}/min: raise it in Device settings to stroke ${per(k.asked)}. Strokes ${per(k.spb)} (${Math.round(k.rate)}/min) for now.`
        : `Your device strokes ${per(k.spb)}: ${Math.round(k.rate)} a minute.`
      const opt = (v: 0.5 | 1 | 2, label: string) => ({ value: String(v) as '0.5' | '1' | '2', label: `${label} \u00b7 ${Math.round(a.bpm * v)}`, title: `${Math.round(a.bpm * v)} strokes a minute${a.bpm * v > k.ceiling ? ' (over your speed ceiling)' : ''}` })
      const hint = h('span', { class: `phpmv-hint${k.limited ? ' phpmv-warn-text' : ''}` }, note)
      out.append(h('div', { class: 'phpmv-field' }, h('span', { class: 'phpmv-label' }, 'Strokes per beat'),
        segmented(String(s.spb) as '0.5' | '1' | '2', [opt(0.5, '\u00bd'), opt(1, '1'), opt(2, '2')], v => set({ spb: Number(v) as 0.5 | 1 | 2 }), 'Strokes per beat'), hint))
    }
    if (s.mode === 'make' || st.beatsFrom === 'audio') {
      out.append(field('Beat detection', segmented(String(s.tempo) as '0.5' | '1' | '2', [
        { value: '0.5', label: 'Half', title: `${Math.round(raw / 2)} bpm` },
        { value: '1', label: `As found \u00b7 ${Math.round(raw)}`, title: `${Math.round(raw)} bpm, as the beats were found` },
        { value: '2', label: 'Double', title: `${Math.round(raw * 2)} bpm` },
      ], v => set({ tempo: Number(v) as 0.5 | 1 | 2 }), 'Beat detection'), 'Only if the beats were heard an octave off: the cuts, bars and strokes follow the new grid.'))
    }
    return out.childElementCount ? out : null
  }

  function buildSource() {
    const st = app.state()
    const s = st.settings
    const a = st.analysis
    const facts = a ? songFacts(a) : null
    sourceKey = `${s.mode}|${st.song?.name}|${st.songLoaded}|${st.pmv}|${a ? a.duration : 0}|${st.beatsFrom}|${pickerOpen}`
    stepSource.replaceChildren()
    const factLine = facts
      ? `${clock(facts.duration)} · ${Math.round(facts.bpm)} bpm · beats ${facts.clarity}${facts.breakdowns.length ? ` · ${facts.breakdowns.length} breakdown${facts.breakdowns.length === 1 ? '' : 's'}` : ''}${facts.drops.length ? ` · ${facts.drops.length} drop${facts.drops.length === 1 ? '' : 's'}` : ''}`
      : ''
    if (s.mode === 'make') {
      const done = st.songLoaded && !!a
      stepSource.append(stepHead(1, 'Song', done))
      const input = h('input', { 'type': 'file', 'accept': 'audio/*,video/*', 'class': 'phpmv-file-input', 'aria-label': 'Pick a song', 'onchange': () => {
        const f = input.files?.[0]
        if (f)
          void app.pickSong(f)
        input.value = ''
      } })
      if (!st.song) {
        stepSource.append(h('label', { class: 'phpmv-drop' }, input, h('strong', {}, 'Pick a song…'), h('span', { class: 'phpmv-muted' }, 'An audio file, or a video to take its sound from.')))
      }
      else {
        const card = h('div', { class: 'phpmv-song' },
          h('div', { class: 'phpmv-song-name', title: st.song.name }, st.song.name),
          h('div', { class: 'phpmv-muted phpmv-num' }, !st.songLoaded ? 'Pick this song again to play the project.' : factLine || 'Finding the beats…'))
        if (a && st.songLoaded)
          card.append(energyStrip(32, facts!.drops, a.duration))
        const tempo = tempoControls()
        if (tempo && st.songLoaded)
          card.append(tempo)
        card.append(h('div', { class: 'phpmv-row' },
          h('label', { class: 'phpmv-btn phpmv-file' }, input, st.songLoaded ? 'Change…' : 'Pick it…'),
          h('button', { type: 'button', class: 'phpmv-btn', onclick: () => app.removeSong() }, 'Remove')))
        stepSource.append(card)
      }
      return
    }

    // Re-video: the PMV, picked from a searchable list with thumbnails.
    const cur = lib.find(v => v.id === st.pmv)
    stepSource.append(stepHead(1, 'PMV to re-video', !!cur && !!a))
    if (cur && !pickerOpen) {
      const th = h('div', { class: 'phpmv-thumb' })
      thumbBg(th, cur.id)
      stepSource.append(h('div', { class: 'phpmv-song' },
        h('div', { class: 'phpmv-pmv' }, th, h('div', { class: 'phpmv-grow' },
          h('div', { class: 'phpmv-song-name', title: cur.title }, cur.title),
          h('div', { class: 'phpmv-muted phpmv-num' }, factLine || `${clock(cur.durationS ?? 0)} · beats found when you make it`))),
        a ? energyStrip(32, facts!.drops, a.duration) : null,
        h('div', { class: 'phpmv-row' }, h('button', { type: 'button', class: 'phpmv-btn', onclick: () => {
          pickerOpen = true
          buildSource()
        } }, 'Change…'))))
    }
    else {
      const list = h('div', { class: 'phpmv-picks' })
      const fill = () => {
        const q = pickerQuery.trim().toLowerCase()
        const all = lib.filter(v => v.hasScript && (!q || v.title.toLowerCase().includes(q) || v.tags.some(t => t.includes(q))))
        all.sort((x, y) => Number(looksLikePmv(y)) - Number(looksLikePmv(x)) || x.title.localeCompare(y.title))
        list.replaceChildren(...all.slice(0, 40).map((v) => {
          const th = h('div', { class: 'phpmv-thumb phpmv-thumb-sm' })
          thumbBg(th, v.id)
          return h('button', { type: 'button', class: `phpmv-pick${v.id === st.pmv ? ' phpmv-cur' : ''}`, title: v.path, onclick: () => {
            pickerOpen = false
            void app.pickPmv(v.id)
          } }, th, h('span', { class: 'phpmv-pick-title' }, v.title), looksLikePmv(v) ? h('span', { class: 'phpmv-tag' }, 'PMV') : null, h('span', { class: 'phpmv-muted phpmv-num' }, clock(v.durationS ?? 0)))
        }))
        if (!all.length)
          list.append(h('div', { class: 'phpmv-muted phpmv-pad' }, lib.length ? 'Nothing matches.' : 'No scripted videos in the library yet.'))
      }
      const search = h('input', { 'type': 'search', 'class': 'phpmv-input', 'placeholder': 'Search your scripted videos', 'value': pickerQuery, 'aria-label': 'Search', 'oninput': () => {
        pickerQuery = search.value
        fill()
      } })
      fill()
      stepSource.append(search, list)
      if (cur)
        stepSource.append(h('button', { type: 'button', class: 'phpmv-link', onclick: () => {
          pickerOpen = false
          buildSource()
        } }, 'Keep the one picked'))
    }
    const skipVal = h('span', { class: 'phpmv-num phpmv-val' }, `${Math.round(s.skip * 100)}%`)
    const skip = h('input', { 'type': 'range', 'min': '0', 'max': '60', 'step': '5', 'value': String(Math.round(s.skip * 100)), 'class': 'phpmv-range', 'aria-label': 'Skip strokes shorter than', 'oninput': () => {
      skipVal.textContent = `${skip.value}%`
    }, 'onchange': () => set({ skip: Number(skip.value) / 100 }) })
    stepSource.append(h('details', { class: 'phpmv-more' }, h('summary', {}, 'Reading its beats'),
      field('Cut on the beats of', select(s.beats, [['auto', 'Its soundtrack if clear, else its script'], ['audio', 'Its soundtrack'], ['script', 'Its script']], v => set({ beats: v as BeatSource }))),
      field('Skip strokes shorter than', h('div', { class: 'phpmv-row' }, skip, skipVal), 'A stroke that travels less than this much of the range isn’t a beat: a small flick or bounce becomes part of the stroke around it. 0% counts every stroke.'),
      tempoControls()))
  }

  // ─── Step 2: the clips ───────────────────────────────────────────────────
  function poolList(): LibraryVideo[] {
    const st = app.state()
    const exclude = new Set(app.unplayable())
    if (st.settings.mode === 'revideo' && st.pmv)
      exclude.add(st.pmv)
    // The shape is checked when making it: sizes may need reading from the files.
    return filterPool(lib, { ...st.settings.pool, shape: 'any' }, exclude)
  }

  /** How many of your clips can be used, when the pool is your clips (the foot says when there are none). */
  let clipsUsable = 0
  let clipsSeen = app.clipsVersion()
  let clipsBuild = 0
  function buildClips() {
    const pool = settings().pool
    const list = poolList()
    const setPool = (patch: Partial<typeof pool>) => set({ pool: { ...settings().pool, ...patch } })
    // Your clips (playhound 2.3.2): only their stretches are cut.
    if (app.clipsApi && pool.source === 'clips') {
      const n = ++clipsBuild
      const head = stepHead(2, 'Clips', clipsUsable > 0)
      stepClips.replaceChildren(head, sourceSwitch(pool, setPool))
      void renderYourClips(stepClips, { app, lib, setPool, thumbBg, hue: clipHue }).then((usable) => {
        if (n !== clipsBuild)
          return
        if ((usable > 0) !== (clipsUsable > 0))
          head.replaceWith(stepHead(2, 'Clips', usable > 0))
        clipsUsable = usable
        updateFoot()
      })
      return
    }
    stepClips.replaceChildren(stepHead(2, 'Clips', list.length > 0), ...(app.clipsApi ? [sourceSwitch(pool, setPool)] : []))

    // Tags as chips, with the library's tags to pick from.
    const tagCount = new Map<string, number>()
    for (const v of lib) {
      if (v.hasScript)
        v.tags.forEach(t => tagCount.set(t, (tagCount.get(t) ?? 0) + 1))
    }
    const datalist = h('datalist', { id: 'phpmv-tags' }, ...[...tagCount].sort((x, y) => y[1] - x[1]).slice(0, 400).filter(([t]) => !pool.tags.includes(t)).map(([t, n]) => h('option', { value: t }, `${n}`)))
    const add = (text: string) => {
      const t = text.trim().toLowerCase().replace(/,$/, '').trim()
      if (t && !pool.tags.includes(t))
        setPool({ tags: [...pool.tags, t] })
    }
    const input = h('input', { 'class': 'phpmv-chip-input', 'list': 'phpmv-tags', 'placeholder': pool.tags.length ? 'Add a tag' : 'Any tags: type to add', 'aria-label': 'Tags', 'onkeydown': (e: KeyboardEvent) => {
      if ((e.key === 'Enter' || e.key === ',') && input.value.trim()) {
        e.preventDefault()
        add(input.value)
      }
      else if (e.key === 'Backspace' && !input.value && pool.tags.length) {
        setPool({ tags: pool.tags.slice(0, -1) })
      }
    }, 'onchange': () => {
      // Picked from the suggestions.
      if (input.value.trim() && tagCount.has(input.value.trim().toLowerCase()))
        add(input.value)
    } })
    const chips = h('div', { class: 'phpmv-chips', onclick: () => input.focus() }, ...pool.tags.map((t) => {
      const x = h('button', { 'type': 'button', 'class': 'phpmv-chip-x', 'aria-label': `Remove ${t}`, 'onclick': () => setPool({ tags: pool.tags.filter(y => y !== t) }) })
      x.innerHTML = ICON.x
      return h('span', { class: 'phpmv-chip' }, t, x)
    }), input, datalist)
    const playlists = [...new Set(lib.flatMap(v => v.playlists))].sort((x, y) => x.localeCompare(y))
    stepClips.append(
      h('div', { class: 'phpmv-tagrow' }, chips, segmented(pool.tagMode, [{ value: 'any', label: 'Any', title: 'A clip needs any of the tags' }, { value: 'all', label: 'All', title: 'A clip needs all of the tags' }], v => setPool({ tagMode: v }), 'Tags to match')),
      h('div', { class: 'phpmv-grid2' },
        field('Playlist', select(pool.playlist, [['', 'Any'], ...playlists.map(p => [p, p] as [string, string])], v => setPool({ playlist: v }))),
        field('Folder', select(pool.folder, [['', 'Anywhere'], ...folders(lib).map(d => [d, d] as [string, string])], v => setPool({ folder: v }))),
        field('Shape', select(pool.shape, [['any', 'Any'], ['landscape', 'Landscape'], ['portrait', 'Portrait']], v => setPool({ shape: v as typeof pool.shape }))),
        h('div', { class: 'phpmv-field phpmv-field-check' }, check(pool.starred, 'Starred only', v => setPool({ starred: v }))),
        h('div', { class: 'phpmv-field phpmv-field-check' }, check(pool.useAll, 'Use every video', v => setPool({ useAll: v }), 'Each of these videos gets at least one cut when the song has room for them all, even one that fits the music badly'))))

    // The pool: how many, a few of them, and a word if it's too small.
    const strip = h('div', { class: 'phpmv-pool-strip' })
    const step = Math.max(1, Math.floor(list.length / 8))
    for (let i = 0; i < list.length && strip.childElementCount < 8; i += step) {
      const th = h('div', { class: 'phpmv-thumb phpmv-thumb-xs', title: list[i].title, style: `--hue:${clipHue(list[i].id)}` })
      thumbBg(th, list[i].id)
      strip.append(th)
    }
    const bad = app.unplayable().size
    const duration = app.state().analysis?.duration ?? 0
    const advice = poolAdvice(list.length, duration)
    stepClips.append(h('div', { class: 'phpmv-pool' },
      h('div', { class: 'phpmv-pool-count' }, h('strong', { class: 'phpmv-num' }, String(list.length)), ` scripted video${list.length === 1 ? '' : 's'}`,
        pool.shape !== 'any' ? h('span', { class: 'phpmv-muted' }, ` · ${pool.shape} checked when you make it`) : null,
        bad ? h('span', { class: 'phpmv-muted' }, ` · ${bad} that won’t play here left out `) : null,
        bad ? h('button', { type: 'button', class: 'phpmv-link', title: 'Forget which clips wouldn’t play and let them be picked again; one that still won’t is left out again', onclick: () => {
          app.retryUnplayable()
          buildClips()
        } }, 'Try them again') : null),
      list.length ? strip : null,
      advice ? h('div', { class: `phpmv-advice phpmv-${advice.level}` }, advice.text) : null))
    if (!app.clipsApi)
      stepClips.append(clipsLater())
  }

  // ─── Step 3: the style ───────────────────────────────────────────────────
  /** The preset the rules were last reset to, for "Reset to preset". */
  let basePreset: PresetId = settings().pace === 'custom' ? 'normal' : settings().pace as PresetId

  function buildStyle() {
    const s = settings()
    const r = s.rules
    if (s.pace !== 'custom')
      basePreset = s.pace as PresetId
    stepStyle.replaceChildren(stepHead(3, 'Style', true))

    // Pace as cards.
    const cards = h('div', { 'class': 'phpmv-paces', 'role': 'radiogroup', 'aria-label': 'Pace' }, ...PACE_CARDS.filter(c => c.id !== 'custom' || s.pace === 'custom').map(c =>
      h('button', { 'type': 'button', 'role': 'radio', 'aria-checked': String(s.pace === c.id), 'class': `phpmv-pace${s.pace === c.id ? ' phpmv-on' : ''}`, 'onclick': () => {
        if (c.id !== 'custom')
          set({ pace: c.id })
      } }, h('strong', {}, c.name), h('span', {}, c.desc))))

    const setRules = (patch: Partial<Rules>) => set({ rules: { ...settings().rules, ...patch } })
    const opts = (list: number[], unit: (n: number) => string): [string, string][] => list.map(n => [String(n), unit(n)])
    const beatsLabel = (n: number) => (n % 4 === 0 ? `${n / 4} bar${n === 4 ? '' : 's'}` : `${n} beat${n === 1 ? '' : 's'}`)
    const LENGTHS = [1, 2, 4, 8, 16, 32]
    const lengthSelect = (key: 'calmBeats' | 'midBeats' | 'intenseBeats' | 'minBeats' | 'maxBeats', label: string) =>
      select(String(r[key]), opts(LENGTHS.includes(r[key]) ? LENGTHS : [...LENGTHS, r[key]].sort((x, y) => x - y), beatsLabel), v => setRules({ [key]: Number(v) }), label)
    const percent = (key: 'calmBelow' | 'intenseFrom' | 'nudge' | 'intensity' | 'match' | 'fresh', max: number, label: (n: number) => string, aria: string) => {
      const val = h('span', { class: 'phpmv-num phpmv-val' }, label(Math.round(r[key] * 100)))
      const range = h('input', { 'type': 'range', 'min': '0', 'max': String(max), 'step': '1', 'value': String(Math.round(r[key] * 100)), 'class': 'phpmv-range', 'aria-label': aria, 'oninput': () => {
        val.textContent = label(Number(range.value))
      }, 'onchange': () => setRules({ [key]: Number(range.value) / 100 }) })
      return h('div', { class: 'phpmv-row' }, range, val)
    }
    const minCut = h('input', { 'type': 'number', 'class': 'phpmv-input', 'min': '0.25', 'max': '4', 'step': '0.05', 'value': String(r.minCutS), 'aria-label': 'Never shorter than, seconds', 'onchange': () => setRules({ minCutS: Number(minCut.value) || 0.25 }) })
    const resetRules = h('button', { type: 'button', class: 'phpmv-btn phpmv-small', disabled: s.pace !== 'custom', onclick: () => set({ pace: basePreset }) }, `Reset to ${PACE_CARDS.find(c => c.id === basePreset)?.name ?? 'preset'}`)
    // The rules by what they decide, each group folded: the main view stays the pace cards.
    const group = (title: string, about: string, ...kids: (Node | null)[]) =>
      h('details', { class: 'phpmv-group' }, h('summary', { title: about }, title), h('p', { class: 'phpmv-hint' }, about), ...kids)
    const device1 = s.mode === 'revideo' || s.device === 'auto'
    const strokeNote = device1 ? '' : ' Your device follows the clips here, so there are no strokes of its own to land on.'
    const advanced = h('details', { class: 'phpmv-more' }, h('summary', { title: 'Every rule that places the cuts and picks the clips' }, 'Advanced: cut rules'),
      h('div', { class: 'phpmv-row phpmv-between' }, h('span', { class: 'phpmv-hint' }, 'Changing any of these makes the pace Custom.'), resetRules),
      group('How long a cut lasts', 'Where the music is calm, in between and intense (its loudness and punch, against the rest of the song).',
        h('div', { class: 'phpmv-grid3' },
          field('Calm', lengthSelect('calmBeats', 'Cut length when calm')),
          field('In between', lengthSelect('midBeats', 'Cut length in between')),
          field('Intense', lengthSelect('intenseBeats', 'Cut length when intense'))),
        h('div', { class: 'phpmv-grid2' },
          field('Calm below', percent('calmBelow', 100, n => `${n}%`, 'Calm below')),
          field('Intense from', percent('intenseFrom', 100, n => `${n}%`, 'Intense from'))),
        h('div', { class: 'phpmv-grid3' },
          field('Shortest', lengthSelect('minBeats', 'Shortest cut')),
          field('Longest', lengthSelect('maxBeats', 'Longest cut')),
          field('At least (s)', minCut)),
        check(r.sections, 'Follow the song’s sections', v => setRules({ sections: v }), 'Short cuts through a drop, long through a breakdown, shortening through a build'),
        h('p', { class: 'phpmv-hint' }, app.state().analysis && songFacts(app.state().analysis!).sections
          ? 'playhound named this song’s drops, builds and breakdowns: a drop cuts short whatever its loudness, a breakdown long, and a build shortens as it goes.'
          : 'playhound names a song’s drops, builds and breakdowns, and the cuts go by them. Without them (a PMV cut on its script, a song too even to tell) phpmv goes by loudness and finds the drops itself.')),
      group('Where a cut lands', 'On the music’s bar lines or beats, on its drops, and on your device’s strokes.',
        field('Cuts start on', segmented(r.snap, [{ value: 'bar', label: 'Bar lines', title: 'Keeps to the phrase: a 2-bar cut starts on an even bar' }, { value: 'beat', label: 'Any beat', title: 'Cut lengths counted in beats from wherever the last cut ended' }], v => setRules({ snap: v }), 'Cuts start on')),
        check(r.onStrokes, 'Land on the stroke', v => setRules({ onStrokes: v }), 'A cut moves onto the nearest stroke bottom of your device’s script when one is within half a beat'),
        h('p', { class: 'phpmv-hint' }, `A cut moves onto your device’s nearest stroke bottom (within half a beat), so the picture changes as the stroke lands and not a moment off it.${strokeNote}`),
        check(r.drops, 'Cut on the drop', v => setRules({ drops: v }), 'A cut right where the beat comes back in after a breakdown, and on a sudden jump in loudness'),
        field('Where there’s no beat', segmented(r.gaps, [{ value: 'hold', label: 'Hold one shot', title: 'One long shot through a break' }, { value: 'cut', label: 'Keep cutting', title: 'Cuts at the in-between length' }], v => setRules({ gaps: v }), 'Where there’s no beat'))),
      group('Flash cuts', 'A clip change every beat or two. A few clips keep playing and take turns on top, each lined up so its strokes land on the beat; 3 or more hide each clip change.',
        field('Where', segmented(r.flash, [{ value: 'off', label: 'Off' }, { value: 'intense', label: 'Intense parts', title: 'Intense, steady parts: the kicks of a drop' }, { value: 'always', label: 'Steady beat', title: 'Everywhere the beat is steady' }], v => setRules({ flash: v }), 'Flash cuts')),
        field('Change clip on', segmented(r.flashOn, [{ value: 'stroke', label: 'Stroke bottoms', title: 'Every stroke bottom of your device (never faster than the beats would): a device stroking every other beat gets a change on each bottom, none on the way up' }, { value: 'beat', label: 'Beats', title: 'Every beat (or two), whatever your device is doing' }], v => setRules({ flashOn: v }), 'Flash cuts change clip on'), `Stroke bottoms: where your device strokes slower than the flash cuts, the clip changes on every bottom and never mid-stroke.${strokeNote}`),
        h('div', { class: 'phpmv-grid3' },
          field('Every', select(String(r.flashBeats), opts([1, 2, 4], beatsLabel), v => setRules({ flashBeats: Number(v) }), 'Flash cut every')),
          field('Clips at once', select(String(r.decks), opts([2, 3, 4], n => String(n)), v => setRules({ decks: Number(v) }), 'Clips taking turns')),
          field('Each changes every', select(String(r.deckBars), opts([1, 2, 4, 8, 16], n => `${n} bar${n === 1 ? '' : 's'}`), v => setRules({ deckBars: Number(v) }), 'Each clip changes every')))),
      group('Which clip', 'How a clip is fitted to the beat, and what else is weighed.',
        field('Speed nudge', percent('nudge', 25, n => `±${n}%`, 'Speed nudge'), 'How far a clip may be sped up or slowed down so its strokes land on the beat. The stretch of a clip that needs the least is found first.'),
        check(r.half, 'Allow half time (a stroke every two beats)', v => setRules({ half: v })),
        check(r.double, 'Allow double time (two strokes a beat, slow songs)', v => setRules({ double: v })),
        field('A video may come back after', select(String(r.repeatAfter), opts([1, 2, 3, 4, 6, 8], n => `${n} cut${n === 1 ? '' : 's'}`), v => setRules({ repeatAfter: Number(v) }))),
        field('Fresh pieces', percent('fresh', 100, n => (n === 0 ? 'Repeat freely' : n === 100 ? 'Always fresh' : `${n}%`), 'Fresh pieces'), 'For a small pool. Low: a piece already shown comes back when it lands on the beat best. High: a piece not shown yet is taken even if it fits worse. In the middle a repeat is taken only over a piece that would be plainly off the beat.'),
        field('Clip intensity follows the music', percent('intensity', 100, n => `${n}%`, 'Clip intensity follows the music'), 'Calm clips in breakdowns, the hardest on the drops, rising through the build-up.'),
        field('Match cuts', percent('match', 100, n => `${n}%`, 'Match cuts'), 'The next clip picks up where the last left off: the stroke at the same place, moving the same way, a similar picture.'),
        h('p', { class: 'phpmv-hint' }, 'Up to the middle, intensity and match cuts only choose among clips that land on the beat as well; above, they may give up a little of that.')),
      group('Speed ramps', 'A short slow-down into each drop, snapping back on the first kick, and a little faster through the build-up. The strokes still land on the beat.',
        segmented(r.ramps, [{ value: 'off', label: 'Off' }, { value: 'subtle', label: 'Subtle', title: 'Half speed over the last beat into a drop' }, { value: 'strong', label: 'Strong', title: 'Half speed over the last two beats' }], v => setRules({ ramps: v }), 'Speed ramps')),
      group('Split screen', 'Portrait clips side by side to fill the frame, each lined up on the beat.',
        segmented(r.split, [{ value: 'off', label: 'Off' }, { value: 'auto', label: 'Auto', title: 'When most clips are portrait' }, { value: '2', label: '2 side by side' }, { value: '3', label: '3 side by side' }], v => setRules({ split: v }), 'Split screen'),
        check(r.splitIntense, 'Only where the music is intense', v => setRules({ splitIntense: v }))),
      group('Your likes, bans and clip sound', 'From More like this, Never this bit and a clip’s own sound on a cut; kept for every PMV, by the video’s fingerprint.', prefsSection()),
    )

    const device = segmented(s.device, s.mode === 'make'
      ? [{ value: 'auto', label: 'The music', title: 'Strokes to the music: playhound’s own music script' }, { value: 'clips', label: 'The clips', title: 'Follows the clips’ own scripts, stitched together' }]
      : [{ value: 'auto', label: 'The PMV’s script', title: 'The PMV’s own script, as it always played' }, { value: 'clips', label: 'The clips', title: 'Follows the clips’ own scripts, stitched together' }], v => set({ device: v as DeviceSource }), 'Your device follows')

    // Transitions.
    const t = s.fx
    const fxPreset = fxPresetOf(t)
    const setFx = (patch: Partial<Transitions>) => set({ fx: { ...settings().fx, ...patch } })
    const setOne = (k: FxKind, patch: Partial<Transitions['fx'][FxKind]>) => setFx({ fx: { ...settings().fx.fx, [k]: { ...settings().fx.fx[k], ...patch } } })
    const fxRows = FX_KINDS.map((k) => {
      const f = t.fx[k]
      // Two things to set per effect, each named: how strong, and for how long.
      const strengthVal = h('span', { class: 'phpmv-num phpmv-val' }, `${Math.round(f.strength * 100)}%`)
      const strength = h('input', { 'type': 'range', 'min': '0', 'max': '100', 'step': '5', 'value': String(Math.round(f.strength * 100)), 'class': 'phpmv-range', 'aria-label': `${FX_NAMES[k]} strength`, 'oninput': () => {
        strengthVal.textContent = `${strength.value}%`
      }, 'onchange': () => setOne(k, { strength: Number(strength.value) / 100 }) })
      const ms = h('input', { 'type': 'number', 'min': '50', 'max': '800', 'step': '10', 'value': String(f.ms), 'class': 'phpmv-input phpmv-ms', 'aria-label': `${FX_NAMES[k]} length, ms`, 'onchange': () => setOne(k, { ms: Number(ms.value) || 150 }) })
      return h('div', { class: 'phpmv-fx' }, check(f.on, FX_NAMES[k], v => setOne(k, { on: v }), FX_HINTS[k]),
        h('div', { class: f.on ? 'phpmv-fx-set' : 'phpmv-fx-set phpmv-fx-off' },
          h('label', { class: 'phpmv-fx-part phpmv-fx-strength', title: 'How strong the effect is' }, h('span', { class: 'phpmv-label' }, 'Strength'), strength, strengthVal),
          h('label', { class: 'phpmv-fx-part', title: 'How long the effect lasts, 50 to 800 ms' }, h('span', { class: 'phpmv-label' }, 'Length'), ms, h('span', { class: 'phpmv-label' }, 'ms'))))
    })
    const fxSeg = segmented<FxPresetId | 'custom'>(fxPreset, [
      { value: 'none', label: 'None' },
      { value: 'subtle', label: 'Subtle', title: 'A small zoom on bar lines' },
      { value: 'smooth', label: 'Smooth', title: 'Crossfades, luma wipes, zooms through, light leaks and dips on bar lines, and a soft bounce on the beat' },
      { value: 'club', label: 'Club', title: 'Flash, zoom or RGB split on bar lines' },
      { value: 'glitch', label: 'Glitch', title: 'Glitches, RGB splits, whip pans and zooms on every cut, and a colour pulse on the beat' },
      { value: 'hard', label: 'Hard', title: 'Flash, zoom, shake, RGB split, strobe on every cut' },
      ...(fxPreset === 'custom' ? [{ value: 'custom' as const, label: 'Custom' }] : []),
    ], (v) => {
      if (v !== 'custom')
        set({ fx: { ...FX_PRESETS[v], reduceFlashing: settings().fx.reduceFlashing } })
    }, 'Transitions')
    let fxBase: FxPresetId = fxPreset === 'custom' ? 'none' : fxPreset
    if (fxPreset !== 'custom')
      fxBase = fxPreset
    const chanceVal = h('span', { class: 'phpmv-num phpmv-val' }, `${Math.round(t.chance * 100)}%`)
    const chance = h('input', { 'type': 'range', 'min': '0', 'max': '100', 'step': '5', 'value': String(Math.round(t.chance * 100)), 'class': 'phpmv-range', 'aria-label': 'Chance', 'oninput': () => {
      chanceVal.textContent = `${chance.value}%`
    }, 'onchange': () => setFx({ chance: Number(chance.value) / 100 }) })
    const effects = h('details', { class: 'phpmv-more' }, h('summary', {}, 'Advanced: effects'),
      h('div', { class: 'phpmv-row phpmv-between' }, h('span', { class: 'phpmv-hint' }, 'How strong each effect is and how long it lasts. Changing any makes them Custom.'),
        h('button', { type: 'button', class: 'phpmv-btn phpmv-small', disabled: fxPreset !== 'custom', onclick: () => set({ fx: { ...FX_PRESETS[lastFx], reduceFlashing: settings().fx.reduceFlashing } }) }, 'Reset')),
      ...fxRows,
      field('On which cuts', segmented(t.when, [{ value: 'every', label: 'Every' }, { value: 'downbeat', label: 'Bar lines' }, { value: 'drop', label: 'The drop', title: 'The first cut after a break' }, { value: 'chance', label: 'By chance' }], v => setFx({ when: v }), 'On which cuts')),
      t.when === 'chance' ? field('Chance', h('div', { class: 'phpmv-row' }, chance, chanceVal)) : null,
      check(t.mix, 'Mix: one effect per cut, picked for the music there (else all together)', v => setFx({ mix: v }), 'Calm parts get the soft ones, loud parts and drops the hard ones; now and then a second that goes with it'),
      check(t.followMusic, 'Stronger when the music is louder', v => setFx({ followMusic: v })),
      field('Flash colour', segmented(t.flashColor, [{ value: 'white', label: 'White' }, { value: 'accent', label: 'Accent' }], v => setFx({ flashColor: v }), 'Flash colour')))
    if (fxPreset !== 'custom')
      lastFx = fxBase

    // The clips' own sound under the music.
    const soundWords = (n: number) => (n === 0 ? 'Off' : `${n}%`)
    const clipVal = h('span', { class: 'phpmv-num phpmv-val' }, soundWords(Math.round(s.clipSound * 100)))
    const clipRange = h('input', { 'type': 'range', 'min': '0', 'max': '200', 'step': '5', 'value': String(Math.round(s.clipSound * 100)), 'class': 'phpmv-range', 'aria-label': 'Clip sound', 'oninput': () => {
      clipVal.textContent = soundWords(Number(clipRange.value))
    }, 'onchange': () => set({ clipSound: Number(clipRange.value) / 100 }) })

    // The device's strokes on the music (Make): variation and depth, as playhound's music motion has them.
    let strokesPart: HTMLElement | null = null
    if (s.mode === 'make' && s.device === 'auto') {
      const varyWords = (n: number) => (n ? `${n}%` : 'Off')
      const varyVal = h('span', { class: 'phpmv-num phpmv-val' }, varyWords(Math.round(s.vary * 100)))
      const vary = h('input', { 'type': 'range', 'min': '0', 'max': '100', 'step': '5', 'value': String(Math.round(s.vary * 100)), 'class': 'phpmv-range', 'aria-label': 'Variation', 'oninput': () => {
        varyVal.textContent = varyWords(Number(vary.value))
      }, 'onchange': () => set({ vary: Number(vary.value) / 100 }) })
      const d = s.depth
      const depthSlider = (key: 'min' | 'max', label: string) => {
        const val = h('span', { class: 'phpmv-num phpmv-val' }, `${Math.round((d?.[key] ?? 0) * 100)}%`)
        const r = h('input', { 'type': 'range', 'min': key === 'max' ? '5' : '0', 'max': '100', 'step': '5', 'value': String(Math.round((d?.[key] ?? 0) * 100)), 'class': 'phpmv-range', 'aria-label': label, 'disabled': key === 'min' && !d?.follows, 'oninput': () => {
          val.textContent = `${r.value}%`
        }, 'onchange': () => d && set({ depth: { ...d, [key]: Number(r.value) / 100, ...(key === 'max' && d.min > Number(r.value) / 100 ? { min: Number(r.value) / 100 } : {}), ...(key === 'min' && d.max < Number(r.value) / 100 ? { max: Number(r.value) / 100 } : {}) } }) })
        return field(label, h('div', { class: 'phpmv-row' }, r, val))
      }
      strokesPart = h('div', { class: 'phpmv-subcard' },
        field('Variation', h('div', { class: 'phpmv-row' }, vary, varyVal), 'Now and then two quick strokes in the time of one, the way a fill does, and some shorter ones. Never past your speed ceiling, and the cuts stay where they are.'),
        field('Depth', segmented(d ? 'own' : 'motion', [{ value: 'motion', label: 'As in Motion settings', title: 'playhound’s own music motion settings (Motion panel, Music)' }, { value: 'own', label: 'Set here', title: 'This PMV’s own depth' }], v => set({ depth: v === 'own' ? { ...DEFAULT_DEPTH } : null }), 'Stroke depth')),
        d ? check(d.follows, 'Depth follows the music', v => set({ depth: { ...d, follows: v } }), 'Quiet parts stroke at the shallowest, loud ones at the deepest') : null,
        d ? h('div', { class: 'phpmv-grid2' }, depthSlider('min', 'Shallowest'), depthSlider('max', 'Deepest')) : null,
        d ? field('Strokes start at', segmented(d.anchor, [{ value: 'centre', label: 'The centre' }, { value: 'bottom', label: 'The bottom', title: 'Each stroke runs from the bottom of the range up to its depth' }], v => set({ depth: { ...d, anchor: v } }), 'Strokes start at')) : null)
    }

    const steerDeps = { app, knownTags: libTags(), set }
    // The picture's shape, and the camera moves.
    const frameSeg = segmented<Frame>(s.frame, [
      { value: 'landscape', label: 'Landscape 16:9' },
      { value: 'portrait', label: 'Portrait 9:16', title: 'Stands up, for a phone: portrait clips fill it, landscape ones are cropped to the middle or stacked' },
    ], v => set({ frame: v }), 'Frame')
    const camVal = h('span', { class: 'phpmv-num phpmv-val' }, `${Math.round(s.camera.strength * 100)}%`)
    const camRange = h('input', { 'type': 'range', 'min': '5', 'max': '100', 'step': '5', 'value': String(Math.round(s.camera.strength * 100)), 'class': 'phpmv-range', 'aria-label': 'Camera move strength', 'disabled': !s.camera.on, 'oninput': () => {
      camVal.textContent = `${camRange.value}%`
    }, 'onchange': () => set({ camera: { ...settings().camera, strength: Number(camRange.value) / 100 } }) })
    const framePart = h('div', {},
      field('Frame', frameSeg, s.frame === 'portrait'
        ? 'Portrait clips fill it. Landscape clips are stacked two or three high where Split screen (Advanced: cut rules) is on, else cropped to the middle. Changing it plans again when Split screen is on.'
        : 'The shape of the picture here and in an exported video.'),
      check(s.camera.on, 'Camera moves on long shots', v => set({ camera: { ...settings().camera, on: v } }), 'A slow zoom or pan over a held shot or a long cut, timed to the bars'),
      s.camera.on ? field('How far they move', h('div', { class: 'phpmv-row' }, camRange, camVal)) : null,
      s.camera.on && systemCalm() ? h('p', { class: 'phpmv-hint phpmv-warn-text' }, 'Your system asks for less motion, so the camera stays still.') : null)

    stepStyle.append(
      h('div', { class: 'phpmv-sub' }, 'Pace'), cards, densityRow(steerDeps), advanced, partsFold(steerDeps),
      h('div', { class: 'phpmv-sub' }, 'Your device follows'), device, ...(strokesPart ? [strokesPart] : []),
      check(s.fill, 'Fill the frame (crop the clips)', v => set({ fill: v })),
      framePart,
      field('Clip sound', h('div', { class: 'phpmv-row' }, clipRange, clipVal), 'The clip on screen plays its own sound (moans and all) under the music, at this volume; the clips waiting out of sight stay silent. Off by default; past 100% it turns them up. Saved with the project, and it goes into an exported video. A clip with music of its own: pick its cut and press M to mute it, or turn it down with the slider by the cut.'),
      check(s.evenClips, 'Even out the clips’ sound', v => set({ evenClips: v }), 'Quiet clips up and loud ones down, towards one level'),
      h('p', { class: 'phpmv-hint' }, 'Each clip is measured over the bits the PMV uses (a few seconds a clip, the first time), then brought towards one level: quiet ones up, at most 4×, loud ones down. A clip that’s near silence stays as it is, and a clip’s own volume still applies on top.'),
      h('div', { class: 'phpmv-sub' }, 'Transitions at the cuts'), fxSeg, effects,
      check(t.reduceFlashing, 'Reduce flashing', v => setFx({ reduceFlashing: v }), 'Leaves out flashes, strobes, shakes, glitches and light leaks'),
      h('p', { class: 'phpmv-hint' }, 'Flashes are held to 3 a second whatever the settings (a strobe counts twice, a light leak or a glitch once). Reduce flashing (on by itself when your system asks for less motion) leaves out flashes, strobes, shakes, glitches and light leaks.'),
      ...(systemCalm() && fxPreset !== 'none' ? [h('p', { class: 'phpmv-hint phpmv-warn-text' }, 'Your system asks for less motion, so flashes, strobes, shakes, glitches, light leaks and the beat bounce are left out whatever these say, and the camera stays still: zooms, RGB splits, whip pans, fades and wipes still play. On Windows it is Settings, Accessibility, Visual effects, Animation effects.')] : []))
  }
  let lastFx: FxPresetId = 'none'
  /** The system asks for less motion (prefers-reduced-motion). */
  const systemCalm = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches
  let drawnPrefs: unknown = null

  /** The likes and bans, to look over and clear. */
  function prefsSection(): HTMLElement {
    const p = app.prefs()
    const list = (kind: 'likes' | 'bans', title: string) => {
      const items = p[kind]
      return h('div', { class: 'phpmv-prefs' },
        h('div', { class: 'phpmv-row phpmv-between' }, h('span', { class: 'phpmv-label' }, `${title} (${items.length})`),
          items.length ? h('button', { type: 'button', class: 'phpmv-link phpmv-danger', onclick: () => {
            app.clearPrefs(kind)
            keepFolds(stepStyle, buildStyle)
          } }, 'Clear all') : null),
        ...items.slice(-30).reverse().map((x) => {
          const idx = items.indexOf(x)
          const del = h('button', { 'type': 'button', 'class': 'phpmv-chip-x', 'aria-label': 'Remove', 'onclick': () => {
            app.removePref(kind, idx)
            keepFolds(stepStyle, buildStyle)
          } })
          del.innerHTML = ICON.x
          return h('div', { class: 'phpmv-pref' }, h('span', { class: 'phpmv-pref-title', title: x.title ?? x.key }, x.title ?? x.key), h('span', { class: 'phpmv-muted phpmv-num' }, `${clock(x.from)}–${clock(x.to)}`), del)
        }))
    }
    // The clips whose own sound was set (muted, or turned down).
    const lv = Object.entries(app.clipLevels())
    const sounds = h('div', { class: 'phpmv-prefs' },
      h('div', { class: 'phpmv-row phpmv-between' }, h('span', { class: 'phpmv-label' }, `Clip sound set (${lv.length})`),
        lv.length ? h('button', { type: 'button', class: 'phpmv-link phpmv-danger', onclick: () => {
          app.resetClipLevels()
          keepFolds(stepStyle, buildStyle)
        } }, 'Reset all') : null),
      ...lv.slice(-30).reverse().map(([key, x]) => {
        const del = h('button', { 'type': 'button', 'class': 'phpmv-chip-x', 'aria-label': 'Back to 100%', 'title': 'Back to 100%', 'onclick': () => {
          app.resetClipLevels(key)
          keepFolds(stepStyle, buildStyle)
        } })
        del.innerHTML = ICON.x
        return h('div', { class: 'phpmv-pref' }, h('span', { class: 'phpmv-pref-title', title: x.title ?? key }, x.title ?? key), h('span', { class: 'phpmv-muted phpmv-num' }, x.muted ? 'muted' : `${Math.round(x.level * 100)}%`), del)
      }))
    return h('div', { class: 'phpmv-prefs-wrap' }, list('likes', 'More like this'), list('bans', 'Never these bits'), sounds)
  }

  // ─── Header: mode, projects, help ────────────────────────────────────────
  function buildHead() {
    const s = settings()
    modeSeg.replaceChildren(segmented(s.mode, [{ value: 'make', label: 'Make', title: 'A PMV from a song and your clips' }, { value: 'revideo', label: 'Re-video', title: 'A PMV’s music and script, with your clips as the picture' }], v => app.setSettings({ mode: v }), 'Mode'))
  }

  function toggleHelp(force?: boolean) {
    helpPop.hidden = force === undefined ? !helpPop.hidden : !force
    if (!helpPop.hidden)
      projMenu.hidden = true
  }

  function toggleProjects(force?: boolean) {
    projMenu.hidden = force === undefined ? !projMenu.hidden : !force
    if (!projMenu.hidden) {
      helpPop.hidden = true
      void app.projects().then((p) => {
        projects = p
        buildProjects()
      })
    }
  }

  let renaming: string | null = null
  function buildProjects() {
    const st = app.state()
    const name = h('input', { 'class': 'phpmv-input', 'placeholder': 'Name', 'value': st.project?.name ?? '', 'aria-label': 'Project name' })
    const save = async (asNew: boolean) => {
      await app.saveProject(name.value, asNew)
      projects = await app.projects()
      buildProjects()
    }
    projMenu.replaceChildren(
      h('h3', {}, 'Projects'),
      h('div', { class: 'phpmv-row' }, name,
        h('button', { type: 'button', class: 'phpmv-btn phpmv-primary', disabled: !st.cuts.length, onclick: () => void save(false) }, st.project ? 'Save' : 'Save as…'),
        st.project ? h('button', { type: 'button', class: 'phpmv-btn', disabled: !st.cuts.length, onclick: () => void save(true) }, 'Save as new') : null),
      h('div', { class: 'phpmv-projects' }, ...projects.map((p) => {
        if (renaming === p.id) {
          const input = h('input', { 'class': 'phpmv-input', 'value': p.name, 'aria-label': 'New name', 'onkeydown': (e: KeyboardEvent) => {
            if (e.key === 'Enter')
              done()
          } })
          const done = async () => {
            await app.renameProject(p.id, input.value)
            renaming = null
            projects = await app.projects()
            buildProjects()
            buildHeadProject()
          }
          requestAnimationFrame(() => input.select())
          return h('div', { class: 'phpmv-project' }, input, h('button', { type: 'button', class: 'phpmv-btn phpmv-small', onclick: () => void done() }, 'OK'))
        }
        return h('div', { class: `phpmv-project${st.project?.id === p.id ? ' phpmv-cur' : ''}` },
          h('button', { type: 'button', class: 'phpmv-project-open', title: 'Open', onclick: () => {
            toggleProjects(false)
            void app.openProject(p).then(buildAll)
          } }, h('div', { class: 'phpmv-project-name' }, p.name), h('div', { class: 'phpmv-muted' }, `${p.settings.mode === 'make' ? p.song?.name ?? 'a song' : 'Re-video'} · ${p.shots.length} cuts · ${new Date(p.savedAt).toLocaleDateString()}`)),
          h('button', { type: 'button', class: 'phpmv-link', onclick: () => {
            renaming = p.id
            buildProjects()
          } }, 'Rename'),
          h('button', { type: 'button', class: 'phpmv-link phpmv-danger', onclick: async () => {
            await app.deleteProject(p.id)
            projects = await app.projects()
            buildProjects()
          } }, 'Delete'))
      })))
    if (!projects.length)
      projMenu.append(h('div', { class: 'phpmv-muted' }, 'Save a PMV you like to play it again later.'))
  }

  function buildHeadProject() {
    const st = app.state()
    const dirty = app.dirty()
    projBtn.replaceChildren()
    projBtn.innerHTML = ICON.folder
    projBtn.append(h('span', { class: 'phpmv-proj-name' }, st.project?.name ?? (st.shots.length ? 'Unsaved PMV' : 'Projects')))
    if (dirty)
      projBtn.append(h('span', { class: 'phpmv-dirty', title: 'Unsaved changes' }, '●'))
    projBtn.title = dirty ? 'Projects: this PMV has unsaved changes' : 'Projects'
  }

  // ─── The picture's guide ─────────────────────────────────────────────────
  let guideKey = ''
  /** The guide fades off the picture when the plan arrives, and is back at once when it's needed. */
  let guideTimer: ReturnType<typeof setTimeout> | null = null
  function showGuide(show: boolean) {
    if (show) {
      if (guideTimer)
        clearTimeout(guideTimer)
      guideTimer = null
      guide.classList.remove('phpmv-out')
      guide.hidden = false
      return
    }
    if (guide.hidden || guideTimer)
      return
    guide.classList.add('phpmv-out')
    guideTimer = setTimeout(() => {
      guideTimer = null
      guide.hidden = true
      guide.classList.remove('phpmv-out')
    }, 220)
  }

  function buildGuide() {
    const st = app.state()
    const a = st.analysis
    const hasSource = st.settings.mode === 'make' ? st.songLoaded : !!st.pmv
    const key = `${st.busy?.text}|${st.cuts.length > 0}|${hasSource}|${!!a}|${poolList().length > 0}|${st.settings.mode}`
    if (key === guideKey && !st.busy)
      return
    guideKey = key
    const gone = st.cuts.length > 0 && !st.busy
    showGuide(!gone)
    if (gone)
      return
    if (st.busy) {
      const bar = h('div', { class: 'phpmv-progress phpmv-progress-lg' }, h('div', { style: `width:${Math.round((st.busy.progress ?? 0) * 100)}%` }))
      guide.replaceChildren(h('div', { class: 'phpmv-guide-card' }, h('div', { class: 'phpmv-spinner' }), h('div', { class: 'phpmv-guide-title' }, st.busy.text), st.busy.progress !== null ? bar : null))
      return
    }
    if (a && hasSource) {
      const f = songFacts(a)
      const name = st.settings.mode === 'make' ? st.song?.name : lib.find(v => v.id === st.pmv)?.title
      guide.replaceChildren(h('div', { class: 'phpmv-guide-card' },
        h('div', { class: 'phpmv-guide-title' }, name ?? 'Ready'),
        h('div', { class: 'phpmv-facts' },
          ...[[clock(f.duration), 'long'], [String(Math.round(f.bpm)), 'bpm'], [f.clarity, 'beats'], [String(f.breakdowns.length), f.breakdowns.length === 1 ? 'breakdown' : 'breakdowns'], [String(f.drops.length), f.drops.length === 1 ? 'drop' : 'drops']]
            .map(([v, l]) => h('div', { class: 'phpmv-fact' }, h('strong', {}, v), h('span', {}, l)))),
        h('div', { class: 'phpmv-muted' }, 'Pick your clips and a style, then Make PMV.')))
      return
    }
    const item = (n: number, text: string, done: boolean) => {
      const b = h('span', { class: `phpmv-badge${done ? ' phpmv-done' : ''}` })
      b.innerHTML = done ? ICON.check : String(n)
      return h('li', {}, b, h('span', {}, text))
    }
    guide.replaceChildren(h('div', { class: 'phpmv-guide-card' },
      h('div', { class: 'phpmv-guide-title' }, st.settings.mode === 'make' ? 'Make a PMV from your scripted clips' : 'Give a PMV new pictures'),
      h('ol', { class: 'phpmv-guide-steps' },
        item(1, st.settings.mode === 'make' ? 'Pick a song: its beats and drops are found for you.' : 'Pick a scripted PMV: its music and script stay.', hasSource),
        item(2, 'Choose the clips: by tags, playlist, folder or stars.', poolList().length > 0),
        item(3, 'Pick a style, then Make PMV. Each clip is cut so its strokes land on the beat.', false)),
      h('div', { class: 'phpmv-muted' }, 'Your device follows along through playhound, with all your safety settings.')))
  }

  // ─── Footer: the primary action ──────────────────────────────────────────
  function updateFoot() {
    const st = app.state()
    const hasSource = st.settings.mode === 'make' ? st.songLoaded : !!st.pmv
    const fromClips = app.clipsApi && st.settings.pool.source === 'clips'
    const pool = fromClips ? clipsUsable : poolList().length
    let reason = ''
    if (st.busy)
      reason = st.busy.text
    else if (!hasSource)
      reason = st.settings.mode === 'make' ? 'Pick a song first (step 1).' : 'Pick a PMV first (step 1).'
    else if (!pool)
      reason = fromClips ? 'No clips to use: save some in playhound, or pick another list (step 2).' : 'No clips match: loosen the filters (step 2).'
    makeBtn.disabled = !!reason
    makeBtn.innerHTML = `${ICON.spark}<span>${st.cuts.length ? 'Make again' : 'Make PMV'}</span>`
    makeBtn.title = st.cuts.length ? 'Plan again with these settings (locked cuts stay)' : 'Plan the cuts and pick the clips'
    const n = cutCounts(st.shots, st.cuts)
    const counted = n.changes > n.cuts ? `${n.cuts} cuts · ${n.changes} clip changes` : `${n.cuts} cuts`
    footHint.textContent = reason || (st.cuts.length ? `${counted}. Play it, lock the cuts you like, reshuffle the rest.` : 'Takes a few seconds: the cuts land on the beat, each clip lined up with them.')
    footHint.classList.toggle('phpmv-reason', !!reason && !st.busy)
    shuffleBtn.disabled = !!st.busy || !st.cuts.length
    keepProject.disabled = keepScript.disabled = !!st.busy
    const ex = st.export
    keepRow.hidden = !st.cuts.length && !ex
    const pct = ex && ex.duration ? Math.round(Math.min(1, ex.time / ex.duration) * 100) : 0
    const exportText = !ex
      ? 'Export video'
      : ex.phase === 'done'
        ? (ex.savedVideo ? 'Video saved' : 'Video ready: save it')
        : ex.phase === 'failed'
          ? 'The export stopped'
          : `Exporting… ${pct}%`
    exportBtn.innerHTML = `${ICON.film}<span></span>`
    exportBtn.lastElementChild!.textContent = exportText
    exportBtn.classList.toggle('phpmv-primary', ex?.phase === 'done' && !ex.savedVideo)
    keepProject.innerHTML = `${ICON.save}<span>${st.project ? (app.dirty() ? 'Save' : 'Saved') : 'Save'}</span>`
    keepProject.title = st.project ? (app.dirty() ? `Save the changes to “${st.project.name}”` : `“${st.project.name}” is saved`) : 'Save this PMV as a project, to open and play again'
    const p = player.state()
    footPlay.disabled = !st.cuts.length || p.empty
    footPlay.innerHTML = p.playing ? ICON.pause : ICON.play
    footPlay.title = p.playing ? 'Pause (Space)' : 'Play (Space)'
    footPlay.setAttribute('aria-label', footPlay.title)
  }

  // ─── Export ──────────────────────────────────────────────────────────────
  let exportOpen = false
  let exportSize: ExportSize = '1080p'
  /** The size picked for each frame shape. */
  const exportSizes: Record<Frame, ExportSize> = { landscape: '1080p', portrait: '1080x1920' }
  let exportFps: ExportFps = 30
  /** Record in real time even where the fast way would do. */
  let exportRealtime = false
  let exportKey = ''
  const exportBar = h('div', { class: 'phpmv-progress phpmv-export-bar' }, h('div', { style: 'width:0%' }))
  const exportLine = h('div', { class: 'phpmv-num' })
  const exportPreview = h('div', { class: 'phpmv-export-preview' })

  function toggleExport(force?: boolean) {
    exportOpen = force ?? !exportOpen
    exportKey = ''
    drawExport()
    if (exportOpen)
      requestAnimationFrame(() => exportCard.querySelector<HTMLButtonElement>('.phpmv-primary:not(:disabled)')?.focus())
  }

  const setKids = (el: HTMLElement, ...kids: Kid[]) => el.replaceChildren(...kids.filter((k): k is Node | string => k !== null && k !== false && k !== undefined))
  const btn = (label: string, onclick: () => void, opts: { primary?: boolean, disabled?: boolean, title?: string } = {}) =>
    h('button', { type: 'button', class: `phpmv-btn${opts.primary ? ' phpmv-primary' : ''}`, disabled: !!opts.disabled, title: opts.title, onclick }, label)

  function buildExportCard() {
    const st = app.state()
    const e = st.export
    if (!e) {
      const dur = duration()
      const frame = st.settings.frame
      exportSize = exportSizes[frame]
      const fmt = app.exportFormat(exportSize, exportFps)
      const mb = Math.max(1, Math.round(estimateBytes(dur, exportSize, exportFps) / 1e6))
      const android = typeof navigator !== 'undefined' && /Android/i.test(navigator.userAgent)
      setKids(exportCard, 
        h('h3', {}, 'Export video'),
        h('p', {}, 'phpmv makes the PMV into a video file: the cuts, split screens, transitions, camera moves and captions, with the song and the clip sound. Where it can read every clip itself it draws the video frame by frame, several times faster than real time; otherwise it plays the PMV once and records it, as long as the PMV takes.'),
        h('div', { class: 'phpmv-grid2' },
          field(frame === 'portrait' ? 'Size (portrait)' : 'Size', segmented(exportSize, sizesFor(frame).map(v => ({ value: v, label: sizeLabel(v) })), (v) => {
            exportSize = v
            exportSizes[frame] = v
            drawExport()
          }, 'Size')),
          field('Frame rate', segmented(String(exportFps) as '30' | '60', [{ value: '30', label: '30 fps' }, { value: '60', label: '60 fps', title: 'Smoother, a bigger file and more work for the computer' }], (v) => {
            exportFps = Number(v) as ExportFps
            drawExport()
          }, 'Frame rate'))),
        fmt
          ? h('p', { class: 'phpmv-muted phpmv-num' }, `${fmt.label} · ${clock(dur)} long · about ${mb} MB`)
          : h('p', { class: 'phpmv-warn-text' }, 'This version of playhound can’t record video: it has no video recorder.'),
        st.settings.clipSound > 0 ? null : h('p', { class: 'phpmv-hint' }, 'Clip sound is off, so only the music is heard. Turn it up under Style to mix the clips’ own sound in.'),
        h('p', { class: 'phpmv-hint' }, 'Then save the video and its funscript under the same name, in the same folder: playhound, or any other player, plays them together as a scripted PMV, overlays and all. Keep playhound open while it records; you can leave this page.'),
        h('p', { class: 'phpmv-hint' }, 'A clip that streams from a site that won’t allow recording it is left out: the shot before stays on.'),
        android ? h('p', { class: 'phpmv-hint phpmv-warn-text' }, 'On Android the video goes out through the share sheet, which may not take a long one: 720p at 30 fps keeps it smallest.') : null,
        check(exportRealtime, 'Record in real time instead', (v) => {
          exportRealtime = v
        }, 'Slower, as long as the PMV: plays it once and records it. For a fast export that came out wrong.'),
        h('div', { class: 'phpmv-row phpmv-modal-actions' },
          btn('Cancel', () => toggleExport(false)),
          btn('Start export', () => void app.startExport(exportSize, exportFps, exportRealtime), { primary: true, disabled: !fmt || !st.cuts.length || !!st.busy, title: st.busy ? st.busy.text : undefined })))
      return
    }
    if (e.phase === 'opening' || e.phase === 'recording' || e.phase === 'finishing') {
      const c = app.exportCanvas()
      exportPreview.replaceChildren(...(c ? [c] : []))
      setKids(exportCard, 
        h('h3', {}, 'Exporting video'),
        exportPreview,
        exportBar,
        exportLine,
        h('p', { class: 'phpmv-hint' }, `${sizeLabel(e.size)} at ${e.fps} fps, ${e.format.label}. ${e.mode === 'realtime' ? 'It records in real time' : 'It runs on its own'}: you can hide this or leave the page, but keep playhound open.`),
        e.mode === 'realtime' && e.why ? h('p', { class: 'phpmv-hint phpmv-warn-text' }, `In real time, since ${e.why}.`) : null,
        h('div', { class: 'phpmv-row phpmv-modal-actions' },
          btn('Hide', () => toggleExport(false)),
          btn('Cancel export', () => app.cancelExport())))
      return
    }
    if (e.phase === 'failed') {
      setKids(exportCard, 
        h('h3', {}, 'The export stopped'),
        h('p', {}, e.error || 'Something went wrong while recording.'),
        h('div', { class: 'phpmv-row phpmv-modal-actions' }, btn('Close', () => {
          app.closeExport()
          toggleExport(false)
        }, { primary: true })))
      return
    }
    const mb = (e.bytes ?? 0) / 1e6
    const skipped = e.skipped ?? []
    setKids(exportCard, 
      h('h3', {}, 'Your video is ready'),
      h('p', { class: 'phpmv-num' }, `${clock(e.duration)} · ${sizeLabel(e.size)} at ${e.fps} fps · ${e.format.label} · ${mb < 10 ? mb.toFixed(1) : Math.round(mb)} MB`),
      e.took ? h('p', { class: 'phpmv-muted phpmv-num' }, `Made in ${clock(e.took)}${e.mode === 'fast' && e.took > 0 ? `, ${speedLabel(e.duration / e.took)}` : ' (in real time)'}.`) : null,
      e.mode === 'realtime' && e.why ? h('p', { class: 'phpmv-hint' }, `It was recorded in real time, since ${e.why}.`) : null,
      (e.lateS ?? 0) >= 0.5 ? h('p', { class: 'phpmv-warn-text' }, `Some clips came late (${(e.lateS ?? 0).toFixed(1)} s in all), and the shot before stayed on there. 720p or 30 fps gives the computer more time.`) : null,
      skipped.length ? h('p', { class: 'phpmv-warn-text' }, `Left out, since ${skipped.length === 1 ? 'it' : 'they'} wouldn’t play here: ${skipped.slice(0, 5).join(', ')}${skipped.length > 5 ? ` and ${skipped.length - 5} more` : ''}.`) : null,
      h('p', { class: 'phpmv-hint' }, e.hasScript
        ? 'Save both under the same name, in the same folder, and playhound plays the video with its script like any scripted video. The script is lined up with the video’s start.'
        : 'There is no device script to save with it.'),
      h('div', { class: 'phpmv-row phpmv-modal-actions' },
        btn(e.savedVideo ? 'Video saved' : 'Save video', () => void app.saveExportVideo(), { primary: !e.savedVideo }),
        btn(e.savedScript ? 'Funscript saved' : 'Save funscript', () => void app.saveExportScript(), { primary: !!e.savedVideo && !e.savedScript, disabled: !e.hasScript })),
      h('div', { class: 'phpmv-row phpmv-modal-actions' },
        e.savedVideo ? null : btn('Hide', () => toggleExport(false), { title: 'Keep the video to save later' }),
        btn(e.savedVideo ? 'Done' : 'Discard video', () => {
          app.closeExport()
          toggleExport(false)
        })))
  }

  /** The export card, built again only when its state changes; the progress moves in place. */
  function drawExport() {
    const st = app.state()
    const e = st.export
    exportModal.hidden = !exportOpen
    if (!exportOpen)
      return
    const key = `${e?.phase ?? 'setup'}|${e?.mode}|${st.settings.frame}|${exportSizes[st.settings.frame]}|${exportFps}|${e?.savedVideo}|${e?.savedScript}|${st.settings.clipSound > 0}|${st.cuts.length > 0}|${!!st.busy}|${!!app.exportCanvas()}`
    if (key !== exportKey) {
      exportKey = key
      buildExportCard()
    }
    if (e && (e.phase === 'opening' || e.phase === 'recording' || e.phase === 'finishing')) {
      const f = e.duration ? Math.min(1, e.time / e.duration) : 0;
      (exportBar.firstElementChild as HTMLElement).style.width = `${Math.round(f * 100)}%`
      const left = e.mode === 'fast' && e.speed ? Math.max(0, e.duration - e.time) / e.speed : Math.max(0, e.duration - e.time)
      exportLine.textContent = e.phase === 'opening'
        ? (e.step ?? 'Opening the first clips…')
        : e.phase === 'finishing'
          ? 'Finishing the file…'
          : e.mode === 'fast'
            ? `Drawing ${clock(e.time)} of ${clock(e.duration)}${e.speed ? ` · ${speedLabel(e.speed)} · about ${clock(left)} left` : ''}`
            : `Recording ${clock(e.time)} of ${clock(e.duration)} · ${clock(left)} left`
    }
  }

  // ─── Timeline ────────────────────────────────────────────────────────────
  let drawnShots: readonly Cut[] | null = null
  let drawnSelected = -2
  let drawnZones: unknown = null
  const blocks = new Map<number, HTMLElement>()
  const playhead = h('div', { class: 'phpmv-playhead' })

  function duration(): number {
    const st = app.state()
    return player.state().duration || st.analysis?.duration || (st.cuts.length ? st.cuts[st.cuts.length - 1].end : 0)
  }

  function drawTimeline() {
    const st = app.state()
    const shots = st.shots
    drawnShots = shots
    blocks.clear()
    // Everything is placed by --pps (the zoom), so zooming moves it all without drawing it again.
    view.layout()
    track.replaceChildren()
    const a = st.analysis
    const facts = a ? songFacts(a) : null
    if (facts) {
      for (const b of facts.builds)
        track.append(h('div', { class: 'phpmv-build', style: `left:${X(b.start)};width:${W(b.end - b.start, 0)}`, title: `Build ${clock(b.start)}–${clock(b.end)}: cuts shorten and clips go harder into the drop` }))
      for (const b of facts.breakdowns)
        track.append(h('div', { class: 'phpmv-breakdown', style: `left:${X(b.start)};width:${W(b.end - b.start, 0)}`, title: `Breakdown ${clock(b.start)}–${clock(b.end)}` }))
      for (const t of facts.drops)
        track.append(h('div', { class: 'phpmv-dropmark', style: `left:${X(t)}`, title: `Drop at ${clock(t, true)}` }, h('span', {}, 'drop')))
    }
    // How hard each cut's clip goes, a mark over the music's energy.
    for (const c of shots) {
      if (c.intensity !== undefined && c.lane === undefined && !c.panel)
        track.append(h('div', { class: 'phpmv-int', style: `left:${X(c.start)};width:${W(c.end - c.start, 2, 1)};bottom:${2 + c.intensity * 22}px`, title: `Clip intensity ${Math.round(c.intensity * 100)}%` }))
    }
    // The caption row: click it to add one on the nearest beat.
    capLane = h('div', { class: 'phpmv-caplane', title: 'Double-click to add a caption here', ondblclick: (e: MouseEvent) => {
      const r = track.getBoundingClientRect()
      addCaptionAt((e.clientX - r.left) / view.pps())
    } })
    track.append(capLane)
    drawCaptionLane()
    const decks = st.settings.rules.decks
    shots.forEach((c, i) => {
      const b = h('button', {
        'type': 'button',
        'class': `phpmv-block${c.locked ? ' phpmv-locked' : ''}${c.bars === 0 ? ' phpmv-held' : ''}${c.lane !== undefined || c.panels ? ' phpmv-run' : ''}${c.ratio > 0 && c.error >= 0.15 ? ' phpmv-loose' : ''}`,
        'style': `left:${X(c.start)};width:${W(c.end - c.start, 3, 1)};--hue:${clipHue(c.video)}${c.lane !== undefined ? `;--row:${c.lane};--rows:${decks}` : c.panels ? `;--row:${c.panel ?? 0};--rows:${c.panels}` : ''}`,
        'aria-label': `${c.lane !== undefined ? `Deck ${c.lane + 1}` : c.panels ? `Panel ${(c.panel ?? 0) + 1} of ${c.panels}` : `Cut ${i + 1}`}: ${app.title(c.video)}`,
        'onclick': () => {
          leaveCaption()
          app.select(i)
          drawInspector()
        },
        'ondblclick': () => app.playFrom(i),
        'onmouseenter': (e: MouseEvent) => showTip(c, e),
        'onmousemove': (e: MouseEvent) => moveTip(e),
        'onmouseleave': () => (tip.hidden = true),
      })
      // Its strokes a minute, and zoomed in its clip and where in it: each shows once the cut is wide enough to read it.
      const label = rateLabel(c)
      if (label)
        b.append(h('span', { class: 'phpmv-rate phpmv-num' }, label))
      b.append(h('span', { class: 'phpmv-btitle' }, app.title(c.video)), h('span', { class: 'phpmv-bmeta phpmv-num' }, `${clock(c.from)} · ${c.rate.toFixed(2)}×${c.locked ? ' · locked' : ''}`))
      thumbBg(b, c.video)
      blocks.set(i, b)
      track.append(b)
    })
    // The cuts' marks, the ticks, the beats and the energy are the view's, drawn for the part in view.
    track.append(playhead)
    view.attach()
    drawnZones = st.zones
    drawFlags()
    drawnCaps = st.captions
    const summary = summaryWords(planSummary(shots, st.cuts))
    toolHint.textContent = summary || CAPTION_HINT
    toolHint.title = summary ? `${summary}. How the plan came out: strokes within a twentieth of a period of the beat, the clips’ mean speed change, videos used, pieces shown twice, cuts landing on a stroke of your device. ${CAPTION_HINT}` : ''
    if (!shots.length)
      track.append(h('div', { class: 'phpmv-muted phpmv-empty' }, facts ? 'The cuts show here over the song’s energy, drops marked.' : 'The cuts show here once you make a PMV.'))
    view.syncButtons()
    drawnSelected = -2
  }

  let drawnLevels: unknown = null
  let drawnLikes: unknown = null
  /** What evening out gave the picked cut's clip when its bar was drawn. */
  let drawnEven: number | null = null
  /** The marks on each block: locked, its clip muted or turned down, a piece you like. */
  function drawFlags() {
    const shots = app.state().shots
    blocks.forEach((b, i) => {
      const c = shots[i]
      if (!c)
        return
      const own = app.clipLevel(i)
      const parts: [string, string][] = []
      if (c.locked)
        parts.push(['lock', ICON.lock])
      if (own.muted || own.level === 0)
        parts.push(['muted', ICON.clipOffSm])
      else if (own.level < 1)
        parts.push(['low', ICON.clipLow])
      else if (own.level > 1)
        parts.push(['high', ICON.clipHigh])
      if (app.liked(i))
        parts.push(['liked', ICON.likeSm])
      const key = parts.map(x => x[0]).join(' ')
      let f = b.querySelector<HTMLElement>('.phpmv-flags')
      if (!key) {
        f?.remove()
        return
      }
      if (!f) {
        f = h('span', { class: 'phpmv-flags' })
        b.prepend(f)
      }
      if (f.dataset.k !== key) {
        f.dataset.k = key
        f.innerHTML = parts.map(x => x[1]).join('')
      }
    })
  }

  function showTip(c: Cut, e: MouseEvent) {
    const st = app.state()
    const why = whyWords(c)
    const rate = rateWords(c, st.analysis ? localBpm(st.analysis, c.start, c.end) : 0)
    const lines: (HTMLElement | null)[] = [
      h('strong', {}, app.title(c.video)),
      h('div', {}, `${c.lane !== undefined ? `Deck ${c.lane + 1} · ` : ''}${clock(c.start, true)} · ${lengthWords(c)}`),
      why ? h('div', {}, why[0].toUpperCase() + why.slice(1)) : null,
      rate ? h('div', {}, rate) : null,
      h('div', {}, `${onBeat(c)} · ${c.rate.toFixed(2)}×${c.again ? ' · shown before' : ''}${c.locked ? ' · locked' : ''}`),
      h('div', { class: 'phpmv-muted' }, 'Click to inspect, double-click to play'),
    ]
    tip.replaceChildren(...lines.filter((x): x is HTMLElement => !!x))
    tip.hidden = false
    moveTip(e)
  }

  function moveTip(e: MouseEvent) {
    const box = tlWrap.getBoundingClientRect()
    const x = Math.min(box.width - 240, Math.max(0, e.clientX - box.left + 12))
    tip.style.left = `${Math.max(0, x)}px`
    tip.style.top = `${Math.max(0, e.clientY - box.top - 110)}px`
  }

  function scrollTo(i: number) {
    const c = app.state().shots[i]
    if (!c)
      return
    const x = c.start * view.pps()
    if (x < timeline.scrollLeft || x > timeline.scrollLeft + timeline.clientWidth - 60)
      timeline.scrollLeft = Math.max(0, x - 80)
  }

  function drawInspector() {
    const st = app.state()
    drawnSelected = st.selected
    blocks.forEach((b, i) => b.classList.toggle('phpmv-sel', i === st.selected && !selCaption))
    capLane?.querySelectorAll<HTMLElement>('.phpmv-capchip').forEach(el => el.classList.toggle('phpmv-sel', el.dataset.id === selCaption))
    const cap = st.captions.find(x => x.id === selCaption)
    if (cap) {
      drawCaptionEditor(cap)
      return
    }
    const c = st.shots[st.selected]
    inspector.classList.remove('phpmv-insp-cap')
    if (!c) {
      inspector.replaceChildren()
      if (st.shots.length)
        inspector.append(h('div', { class: 'phpmv-muted phpmv-insp-empty' }, 'Click a cut to inspect it, lock it or swap its clip. ← → move between cuts, L locks, R reshuffles, Space plays. ? lists the keys.'))
      return
    }
    const i = st.selected
    const th = h('button', { 'type': 'button', 'class': 'phpmv-thumb phpmv-thumb-md', 'style': `--hue:${clipHue(c.video)}`, 'title': 'Play from this cut', 'aria-label': 'Play from this cut', 'onclick': () => app.playFrom(st.selected) })
    th.innerHTML = ICON.play
    thumbBg(th, c.video)
    const onTop = st.cuts.filter(x => x.shot === i).length
    const n = cutCounts(st.shots, st.cuts)
    const where = c.lane !== undefined
      ? `Deck ${c.lane + 1} of ${st.settings.rules.decks} · ${clock(c.start, true)}–${clock(c.end, true)} · on top for ${onTop} flash cut${onTop === 1 ? '' : 's'}`
      : `Cut ${cutNumber(st.shots, i)} of ${n.cuts}${c.panels ? ` · panel ${(c.panel ?? 0) + 1} of ${c.panels}` : ''} · ${clock(c.start, true)}–${clock(c.end, true)} · ${lengthWords(c)}`
    const why = whyWords(c)
    const meta = `${where}${why ? ` · ${why}` : ''} · from ${clock(c.from, true)} at ${c.rate.toFixed(2)}× · ${fitWords(c, st.settings.mode, st.settings.device)}${c.again ? ' · this piece was shown before' : ''}`
    // The facts that matter at a glance, as chips; the whole line in the tooltip.
    const beat = !c.ratio ? null : c.error < 0.05 ? 'ok' : c.error < 0.15 ? 'close' : 'loose'
    const chip = (text: string, tone = '', title?: string) => h('span', { class: `phpmv-chip-s${tone ? ` phpmv-tone-${tone}` : ''}`, title }, text)
    const chips = h('div', { class: 'phpmv-insp-chips phpmv-num', title: meta },
      chip(c.lane !== undefined ? `Deck ${c.lane + 1}` : `Cut ${cutNumber(st.shots, i)} / ${n.cuts}`),
      chip(clock(c.start, true)),
      chip(lengthWords(c)),
      beat ? chip(onBeat(c), beat === 'ok' ? 'ok' : beat === 'close' ? '' : 'warn', fitWords(c, st.settings.mode, st.settings.device)) : null,
      c.ratio && c.spm ? chip(`${c.spm}/min`, '', rateWords(c, st.analysis ? localBpm(st.analysis, c.start, c.end) : 0)) : null,
      Math.abs(c.rate - 1) >= 0.005 ? chip(`${c.rate.toFixed(2)}×`, '', 'Played this much faster or slower, so its strokes land on the beat') : null,
      c.why === 'drop' ? chip('on the drop', 'accent') : null,
      c.again ? chip('shown before', '', 'This piece of the clip was shown earlier in the PMV') : null)

    // Icon buttons in groups, a tooltip each with its key; pressed ones lit.
    const act = (icon: string, label: string, title: string, onclick: () => void, on = false, cls = '') => {
      const b = h('button', { 'type': 'button', 'class': `phpmv-ibtn${on ? ' phpmv-on' : ''} ${cls}`, title, 'aria-label': label, 'aria-pressed': on ? 'true' : undefined, onclick })
      b.innerHTML = icon
      return b
    }
    const group = (...kids: Node[]) => h('div', { class: 'phpmv-insp-group' }, ...kids)

    // The clip's own sound: a mute and its volume, for this clip wherever it plays.
    const own = app.clipLevel(i)
    const soundOn = st.settings.clipSound > 0
    const heard = own.muted ? 0 : own.level
    const even = app.evenGain(i)
    const levelVal = h('span', { class: 'phpmv-num phpmv-insp-level', title: even === null ? '' : `Evened out: ${dbWords(even)}, on top of its own volume` }, own.muted ? 'Muted' : `${Math.round(own.level * 100)}%${even === null ? '' : ` · ${dbWords(even)}`}`)
    const level = h('input', { 'type': 'range', 'class': 'phpmv-clip-level', 'min': '0', 'max': '200', 'step': '5', 'value': String(Math.round(heard * 100)), 'aria-label': 'This clip’s volume', 'title': 'This clip’s own volume, wherever it plays, up to 200% ([ ])', 'oninput': () => {
      levelVal.textContent = `${level.value}%${even === null ? '' : ` · ${dbWords(even)}`}`
    }, 'onchange': () => void app.setClipLevel(i, { level: Number(level.value) / 100 }) })
    const mute = act(own.muted || heard === 0 ? ICON.clipOff : ICON.clip, own.muted ? 'Unmute this clip' : 'Mute this clip', `${own.muted ? 'Unmute' : 'Mute'} this clip’s own sound, wherever it plays (M)`, () => void app.setClipLevel(i, { muted: !own.muted }), own.muted, 'phpmv-mute')
    const sound = h('div', { class: `phpmv-insp-group phpmv-insp-sound${soundOn ? '' : ' phpmv-dim'}`, title: soundOn ? '' : 'Clip sound is off: turn up the clips next to the music volume to hear them' }, mute, level, levelVal)

    inspector.replaceChildren(
      iconBtn(ICON.prev, 'The cut before (←)', () => move(-1), 'phpmv-ghost phpmv-nav'),
      th,
      h('div', { class: 'phpmv-insp-text' },
        h('div', { class: 'phpmv-insp-title', title: app.title(c.video) }, app.title(c.video)),
        chips),
      h('div', { class: 'phpmv-insp-actions' },
        group(
          act(ICON.lock, c.locked ? 'Unlock' : 'Lock', c.locked ? 'Locked: kept through a reshuffle. Click to unlock (L)' : 'Lock: keep this cut through a reshuffle (L)', () => app.toggleLock(i), !!c.locked),
          act(ICON.shuffle1, 'Another clip', 'Another clip for this cut', () => void app.another(i)),
          act(ICON.playFrom, 'Play from here', 'Play from this cut (double-click it on the timeline)', () => app.playFrom(i))),
        group(
          act(ICON.reshufflePart, 'Reshuffle this part', `Other clips for ${partWords(c)}; the rest stay`, () => void app.reshufflePart(c.start + 0.01)),
          act(ICON.pin, 'Pin', pinTitle(c), () => pinMenu(i, c), isPinned(c), 'phpmv-pin')),
        group(
          act(ICON.up, 'More like this', app.liked(i) ? 'You like this piece: it comes up more in later plans (U adds more)' : 'More like this: this video, and this piece of it, come up more in later plans (U)', () => void app.like(i), app.liked(i), 'phpmv-like'),
          act(ICON.down, 'Never this bit', 'Never this bit: leave this piece out from now on, and swap it now (D)', () => void app.ban(i), false, 'phpmv-ban')),
        sound,
        group(
          act(ICON.caption, 'Caption', 'A caption at this cut, until the next one', () => {
            selCaption = app.addCaption(c.start, '', { until: 'cut' })
            newCaption = selCaption
            drawInspector()
            focusCaption()
          }),
          act(ICON.open, 'Source', 'Play this clip’s video in playhound’s player, from here (stops the PMV)', () => void app.openSource(c.video, c.from)))),
      iconBtn(ICON.next, 'The cut after (→)', () => move(1), 'phpmv-ghost phpmv-nav'))
  }

  /** The part "Reshuffle this part" would plan again around a cut, in words. */
  function partWords(c: Cut): string {
    const p = app.partAround(c.start + 0.01)
    const names: Record<string, string> = { drop: 'this drop', build: 'this build', breakdown: 'this breakdown', zone: 'this painted stretch', other: 'this part of the song' }
    return `${names[p.kind]} (${clock(p.start)}–${clock(p.end)})`
  }
  const isPinned = (c: Cut) => app.state().pins.some(p => p.video === c.video && Math.abs(p.from - c.from) < 1)
  function pinTitle(c: Cut): string {
    const p = app.state().pins.filter(x => x.video === c.video && Math.abs(x.from - c.from) < 1)
    return p.length ? `Pinned: opens every ${p.map(x => x.part).join(' and ')}. Click to change` : 'Pin this piece to open every drop, build or breakdown'
  }
  /** Pin: which part this piece opens, every time; or unpin it. */
  const pinPop = h('div', { class: 'phpmv-pop phpmv-capmenu phpmv-pinmenu', hidden: true })
  function pinMenu(i: number, c: Cut) {
    const kinds = new Set(app.partSpans().map(s => s.kind))
    const words = { drop: 'Open every drop', build: 'Open every build', breakdown: 'Open every breakdown' } as const
    const pinned = app.state().pins.filter(x => x.video === c.video && Math.abs(x.from - c.from) < 1)
    const items = (['drop', 'build', 'breakdown'] as const).filter(k => kinds.has(k)).map(k => h('button', { type: 'button', class: `phpmv-menu-item${pinned.some(x => x.part === k) ? ' phpmv-on' : ''}`, onclick: () => {
      pinPop.hidden = true
      const had = pinned.find(x => x.part === k)
      void (had ? app.unpin(had.id) : app.pin(i, k))
    } }, `${pinned.some(x => x.part === k) ? '✓ ' : ''}${words[k]} with this`))
    pinPop.replaceChildren(...(items.length ? items : [h('div', { class: 'phpmv-hint phpmv-pin-none' }, 'This song has no drops, builds or breakdowns to pin to.')]))
    const box = tlWrap.getBoundingClientRect()
    const btn = inspector.querySelector<HTMLElement>('.phpmv-pin')?.getBoundingClientRect()
    // Over the button: the inspector sits at the foot of the page.
    pinPop.style.left = `${Math.max(0, Math.min(box.width - 220, (btn?.left ?? box.left) - box.left))}px`
    pinPop.style.top = 'auto'
    pinPop.style.bottom = `${box.bottom - (btn?.top ?? box.bottom) + 6}px`
    pinPop.hidden = false
  }
  tlWrap.append(pinPop)

  // ─── Captions ────────────────────────────────────────────────────────────
  let selCaption: string | null = null
  let capLane: HTMLElement | null = null
  let drawnCaps: unknown = null

  function addCaptionAt(t: number) {
    const st = app.state()
    if (!st.cuts.length && !st.analysis) {
      flashHint('Make the PMV first, then add captions.')
      return
    }
    const at = nearestBeat(st.analysis?.beats ?? [], Math.max(0, t))
    leaveCaption()
    selCaption = app.addCaption(at)
    newCaption = selCaption
    drawInspector()
    focusCaption()
  }

  /** The caption being written: left empty, it goes. */
  let newCaption: string | null = null
  function focusCaption() {
    requestAnimationFrame(() => inspector.querySelector<HTMLInputElement>('.phpmv-cap-text')?.focus())
  }

  /** Close the caption editor; a caption left without words goes. */
  function leaveCaption() {
    if (selCaption)
      app.dropIfEmpty(selCaption)
    selCaption = null
    newCaption = null
  }

  function deleteCaption(id: string) {
    app.removeCaption(id)
    if (selCaption === id)
      selCaption = null
    drawInspector()
  }

  /** Right-click on a caption: Edit or Delete. */
  const capMenu = h('div', { class: 'phpmv-pop phpmv-capmenu', hidden: true })
  function captionMenu(c: Caption, e: MouseEvent) {
    e.preventDefault()
    const box = tlWrap.getBoundingClientRect()
    capMenu.style.left = `${Math.min(box.width - 140, e.clientX - box.left)}px`
    capMenu.style.top = `${e.clientY - box.top}px`
    const del = h('button', { type: 'button', class: 'phpmv-menu-item phpmv-danger', onclick: () => {
      capMenu.hidden = true
      deleteCaption(c.id)
    } })
    del.innerHTML = `${ICON.trash}<span>Delete</span>`
    capMenu.replaceChildren(
      h('button', { type: 'button', class: 'phpmv-menu-item', onclick: () => {
        capMenu.hidden = true
        leaveCaption()
        selCaption = c.id
        drawInspector()
        focusCaption()
      } }, 'Edit'),
      del)
    capMenu.hidden = false
  }
  tlWrap.append(capMenu)

  function drawCaptionLane() {
    if (!capLane)
      return
    const st = app.state()
    drawnCaps = st.captions
    capLane.replaceChildren(...st.captions.map((c, k) => h('button', {
      'type': 'button',
      'class': `phpmv-capchip${c.id === selCaption ? ' phpmv-sel' : ''}`,
      'data-id': c.id,
      'style': `left:${X(c.at)};--room:${Math.max(0.1, (st.captions[k + 1]?.at ?? c.at + 30) - c.at).toFixed(2)}`,
      'title': `${c.text} at ${clock(c.at, true)}`,
      'onclick': (e: MouseEvent) => {
        e.stopPropagation()
        if (selCaption !== c.id)
          leaveCaption()
        selCaption = c.id
        drawInspector()
      },
      'ondblclick': (e: MouseEvent) => e.stopPropagation(),
      'oncontextmenu': (e: MouseEvent) => captionMenu(c, e),
    }, c.text || '…')))
  }

  function drawCaptionEditor(c: Caption) {
    const set = (patch: Partial<Caption>, redraw = true) => {
      app.updateCaption(c.id, patch)
      if (redraw)
        drawInspector()
    }
    const text = h('input', { 'class': 'phpmv-input phpmv-cap-text', 'value': c.text, 'maxlength': '80', 'placeholder': 'Type the words (left empty, it goes)', 'aria-label': 'Caption text', 'oninput': () => set({ text: text.value }, false), 'onkeydown': (e: KeyboardEvent) => {
      // Enter or Esc closes it (Esc still panics in playhound, as everywhere).
      if (e.key === 'Enter' || e.key === 'Escape') {
        leaveCaption()
        drawInspector()
      }
    }, 'onblur': () => {
      // Clicked away from a caption left empty: it goes.
      setTimeout(() => {
        if (selCaption === c.id && !inspector.contains(document.activeElement) && !app.state().captions.find(x => x.id === c.id)?.text.trim()) {
          leaveCaption()
          drawInspector()
        }
      }, 150)
    } })
    inspector.classList.add('phpmv-insp-cap')
    const lasts = c.until === 'beats' ? String(c.beats) : c.until
    inspector.replaceChildren(
      h('div', { class: 'phpmv-capedit' },
        h('div', { class: 'phpmv-row' }, h('strong', {}, `Caption at ${clock(c.at, true)}`),
          iconBtn(ICON.prev, 'A beat earlier', () => set({ at: shiftBeat(c.at, -1) })),
          iconBtn(ICON.next, 'A beat later', () => set({ at: shiftBeat(c.at, 1) })),
          text),
        h('div', { class: 'phpmv-capopts' },
          field('Look', segmented(c.style, [{ value: 'impact', label: 'Impact' }, { value: 'outline', label: 'Outline' }, { value: 'glow', label: 'Glow' }], v => set({ style: v }), 'Look')),
          field('Where', segmented(c.pos, [{ value: 'top', label: 'Top' }, { value: 'center', label: 'Middle' }, { value: 'bottom', label: 'Bottom' }], v => set({ pos: v }), 'Where')),
          field('Lasts', select(lasts, [['beat', 'One beat'], ['2', '2 beats'], ['4', '4 beats'], ['8', '8 beats'], ['cut', 'Until the next cut']], v => set(v === 'beat' || v === 'cut' ? { until: v } : { until: 'beats', beats: Number(v) }), 'Lasts')),
          field('Comes in', segmented(c.anim, [{ value: 'pop', label: 'Pop' }, { value: 'shake', label: 'Shake' }, { value: 'flash', label: 'Flash', title: 'Pops instead with Reduce flashing' }], v => set({ anim: v }), 'Comes in'))),
        h('div', { class: 'phpmv-row' },
          h('button', { type: 'button', class: 'phpmv-btn', onclick: () => {
            app.seek(Math.max(0, c.at - 1))
            if (!player.state().playing)
              void app.play()
          } }, 'Play it'),
          trashBtn(() => deleteCaption(c.id)),
          h('button', { type: 'button', class: 'phpmv-btn', onclick: () => {
            leaveCaption()
            drawInspector()
          } }, 'Done'))))
  }

  function trashBtn(onclick: () => void) {
    const b = h('button', { type: 'button', class: 'phpmv-btn phpmv-danger', title: 'Delete this caption (Delete)', onclick })
    b.innerHTML = `${ICON.trash}<span>Delete</span>`
    return b
  }

  /** A beat earlier or later than t. */
  function shiftBeat(t: number, dir: 1 | -1): number {
    const beats = app.state().analysis?.beats ?? []
    if (!beats.length)
      return Math.max(0, t + dir * 0.5)
    const i = beats.findIndex(b => b > t + 0.02)
    if (dir > 0)
      return i >= 0 ? beats[i] : t
    const prev = beats.filter(b => b < t - 0.02)
    return prev.length ? prev[prev.length - 1] : t
  }

  function move(dir: 1 | -1) {
    const st = app.state()
    const i = neighbourShot(st.shots, st.selected, dir, player.state().time)
    leaveCaption()
    if (i >= 0) {
      app.select(i)
      scrollTo(i)
      // The focus follows, so its ring is on the cut picked.
      blocks.get(i)?.focus({ preventScroll: true })
    }
  }

  // ─── Keys ────────────────────────────────────────────────────────────────
  function onKey(e: KeyboardEvent) {
    // Ours while the page shows and the focus is in it, or nowhere (a cut redrawn under it).
    const focus = document.activeElement
    if (!root.isConnected || (focus && focus !== document.body && !root.contains(focus)))
      return
    // The export card is open: its buttons take the keys.
    if (exportOpen)
      return
    const t = e.target as HTMLElement | null
    const typing = !!t && (t.isContentEditable || /^(?:INPUT|TEXTAREA|SELECT)$/.test(t.tagName))
    const act = keyAction(e, typing)
    if (!act)
      return
    e.preventDefault()
    e.stopPropagation()
    const st = app.state()
    if (act === 'play')
      void app.play()
    else if (act === 'reshuffle' && st.cuts.length && !st.busy)
      void app.reshuffle()
    else if (act === 'lock' && st.selected >= 0)
      app.toggleLock(st.selected)
    else if (act === 'prev' || act === 'next')
      move(act === 'next' ? 1 : -1)
    else if (act === 'help')
      toggleHelp()
    else if (act === 'undo') {
      if (!app.undo())
        flashHint('Nothing to undo.')
      // An undone strokes-per-beat or beat-detection change: the song card and the style show it.
      buildSource()
      keepFolds(stepStyle, buildStyle)
      selCaption = st.captions.some(c => c.id === selCaption) ? selCaption : null
      drawInspector()
    }
    else if (act === 'delete' && selCaption)
      deleteCaption(selCaption)
    else if (act === 'like' && st.selected >= 0)
      void app.like(st.selected)
    else if (act === 'ban' && st.selected >= 0)
      void app.ban(st.selected)
    else if (act === 'mute' && st.selected >= 0 && !selCaption) {
      void app.setClipLevel(st.selected, { muted: !app.clipLevel(st.selected).muted })
      if (!(st.settings.clipSound > 0))
        flashHint('Clip sound is off, so no clip is heard: turn up the clips next to the music volume.')
    }
    else if (act === 'mute' || act === 'muteMusic')
      app.setMuted(!app.volume().muted)
    else if ((act === 'clipLouder' || act === 'clipQuieter') && st.selected >= 0) {
      const own = app.clipLevel(st.selected)
      const from = own.muted ? 0 : own.level
      void app.setClipLevel(st.selected, { level: Math.max(0, Math.min(MAX_CLIP, Math.round((from + (act === 'clipLouder' ? 0.1 : -0.1)) * 10) / 10)) })
    }
    else if (act === 'louder' || act === 'quieter')
      app.setVolume(app.volume().volume + (act === 'louder' ? 0.05 : -0.05))
  }
  // On the document, first (capture): keys still work after a redraw took the focused element away.
  document.addEventListener('keydown', onKey, true)
  // Clicks outside a popover close it.
  const onDown = (e: PointerEvent) => {
    const t = e.target as Node
    if (!projMenu.hidden && !projMenu.contains(t) && !projBtn.contains(t))
      projMenu.hidden = true
    if (!helpPop.hidden && !helpPop.contains(t) && !helpBtn.contains(t))
      helpPop.hidden = true
    if (!capMenu.hidden && !capMenu.contains(t))
      capMenu.hidden = true
    if (!pinPop.hidden && !pinPop.contains(t) && !(t instanceof Element && t.closest('.phpmv-pin')))
      pinPop.hidden = true
    // Clicked away from a caption being written, still empty: it goes.
    if (selCaption && !inspector.contains(t) && !(capLane?.contains(t)) && !capMenu.contains(t) && !app.state().captions.find(x => x.id === selCaption)?.text.trim()) {
      leaveCaption()
      drawInspector()
    }
  }
  document.addEventListener('pointerdown', onDown, true)

  // ─── Updates ─────────────────────────────────────────────────────────────
  let builtMode = ''
  function buildAll() {
    builtMode = settings().mode
    buildHead()
    buildSource()
    buildClips()
    keepFolds(stepStyle, buildStyle)
    buildHeadProject()
    buildGuide()
    update()
  }

  let lastAnalysis: unknown = null
  let drawnPins: unknown = null
  let libSeen = app.libraryVersion()
  function update() {
    const st = app.state()
    // Videos added, removed or newly scripted while the page is open: the clip count and the PMV list follow.
    if (libSeen !== app.libraryVersion()) {
      libSeen = app.libraryVersion()
      void loadLists()
    }
    if (st.settings.mode !== builtMode) {
      pickerOpen = false
      buildAll()
      return
    }
    status.replaceChildren()
    if (st.busy) {
      status.append(h('span', {}, st.busy.text))
      if (st.busy.progress !== null)
        status.append(h('div', { class: 'phpmv-progress' }, h('div', { style: `width:${Math.round(st.busy.progress * 100)}%` })))
    }
    else if (st.evening) {
      status.append(h('span', {}, `Evening out the clips’ sound: ${st.evening.done} of ${st.evening.total}`))
      status.append(h('div', { class: 'phpmv-progress' }, h('div', { style: `width:${Math.round((st.evening.done / st.evening.total) * 100)}%` })))
    }
    const key = `${st.settings.mode}|${st.song?.name}|${st.songLoaded}|${st.pmv}|${st.analysis ? st.analysis.duration : 0}|${st.beatsFrom}|${pickerOpen}`
    if (key !== sourceKey)
      buildSource()
    if (st.analysis !== lastAnalysis) {
      lastAnalysis = st.analysis
      buildClips()
      drawnShots = null
    }
    // A clip saved, or a list changed, in playhound while the page is open.
    if (clipsSeen !== app.clipsVersion()) {
      clipsSeen = app.clipsVersion()
      buildClips()
    }
    // A stretch painted or a piece pinned: the strip shows them, and Advanced: by part of the song lists them.
    if (drawnZones !== st.zones || drawnPins !== st.pins) {
      drawnZones = st.zones
      drawnPins = st.pins
      view.drawZones()
      keepFolds(stepStyle, buildStyle)
    }
    buildHeadProject()
    buildGuide()
    updateFoot()
    drawExport()
    const p = player.state()
    playBtn.disabled = !st.cuts.length || p.empty
    stopBtn.disabled = p.empty
    seek.disabled = p.empty
    saveScript.disabled = !st.cuts.length || !!st.busy
    playBtn.innerHTML = p.playing ? ICON.pause : ICON.play
    playBtn.title = p.playing ? 'Pause (Space)' : 'Play (Space)'
    const v = app.volume()
    if (document.activeElement !== volume) {
      volume.value = String(v.muted ? 0 : Math.round(v.volume * 100))
      fillRange(volume)
    }
    muteBtn.innerHTML = v.muted || v.volume === 0 ? ICON.muted : ICON.vol
    muteBtn.title = v.muted ? 'Unmute the music (Shift+M)' : 'Mute the music (Shift+M)'
    muteBtn.classList.toggle('phpmv-on', v.muted)
    const cs = st.settings.clipSound
    if (document.activeElement !== clipsVol) {
      clipsVol.value = String(Math.round(cs * 100))
      fillRange(clipsVol)
    }
    clipsBtn.innerHTML = cs > 0 ? ICON.clip : ICON.clipOff
    clipsBtn.title = cs > 0 ? `Clip sound ${Math.round(cs * 100)}%: the clip on screen is heard under the music. Click to turn it off` : 'Clip sound is off: click to hear the clips under the music'
    follow.textContent = st.following ? 'Device following' : ''
    follow.classList.toggle('phpmv-following', st.following)
    follow.hidden = !st.following
    // A clip's sound, or a like, changed: the inspector and the timeline's marks show it.
    if (drawnLevels !== app.clipLevels() || drawnLikes !== app.prefs()) {
      drawnLevels = app.clipLevels()
      drawnLikes = app.prefs()
      drawFlags()
      drawInspector()
    }
    // Evening out measured the picked cut's clip: its bar says what it got.
    const even = st.selected >= 0 ? app.evenGain(st.selected) : null
    if (even !== drawnEven) {
      drawnEven = even
      drawInspector()
    }
    if (drawnShots !== st.shots)
      drawTimeline()
    if (drawnSelected !== st.selected)
      drawInspector()
    if (drawnCaps !== st.captions)
      drawCaptionLane()
    // Likes and bans changed (U, D): their list in Advanced.
    if (drawnPrefs !== app.prefs()) {
      drawnPrefs = app.prefs()
      keepFolds(stepStyle, buildStyle)
    }
  }

  let shownTime = ''
  let shownDur = ''
  let shownX = -1
  let raf = requestAnimationFrame(function frame() {
    raf = requestAnimationFrame(frame)
    const p = player.state()
    // The page is only written where what it shows changed: paused, a frame writes nothing,
    // and playing, the two clocks are written once a second.
    const now = clock(p.time)
    if (now !== shownTime)
      timeLabel.textContent = shownTime = now
    const total = clock(p.duration)
    if (total !== shownDur)
      durLabel.textContent = shownDur = total
    if (!seekHeld) {
      // Against the slider itself, since a drag moves it too.
      const at = String(p.duration ? Math.round((p.time / p.duration) * 1000) : 0)
      if (seek.value !== at) {
        seek.value = at
        fillRange(seek)
      }
    }
    const x = p.time * view.pps()
    if (x !== shownX) {
      shownX = x
      playhead.style.transform = `translateX(${x}px)`
    }
    // Keep the playhead in view while playing (Follow), unless the user just moved the view.
    view.follow(x, p.playing)
  })

  const unsubscribe = app.onChange(update)
  const offTheme = deps.onTheme?.(retheme)
  // Narrow: the sidebar goes above the picture.
  const ro = new ResizeObserver(() => {
    root.classList.toggle('phpmv-narrow', root.clientWidth < 1100)
    root.classList.toggle('phpmv-phone', root.clientWidth < 620)
    if (drawnShots) {
      view.layout()
      view.redraw()
      view.syncButtons()
    }
    drawInspector()
  })
  ro.observe(root)

  buildAll()
  void loadLists()
  requestAnimationFrame(() => root.focus({ preventScroll: true }))

  return () => {
    cancelAnimationFrame(raf)
    if (guideTimer)
      clearTimeout(guideTimer)
    view.destroy()
    unsubscribe()
    offTheme?.()
    ro.disconnect()
    document.removeEventListener('keydown', onKey, true)
    document.removeEventListener('pointerdown', onDown, true)
    document.removeEventListener('pointerup', letGo)
    if (document.fullscreenElement === playerBox)
      void document.exitFullscreen().catch(() => {})
    player.el.remove()
    page.remove()
    root.classList.remove('phpmv-root', 'phpmv-narrow', 'phpmv-phone')
  }
}
