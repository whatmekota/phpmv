import type { App } from './app'
import type { FxKind, FxPresetId, Transitions } from './fx'
import type { Cut } from './planner'
import type { DeviceSource, Project } from './project'
import type { PoolFilter } from './pool'
import type { Pace, Rules } from './rules'
import type { BeatSource } from './scriptBeats'
import type { LibraryVideo } from './types'
import { FX_KINDS, FX_NAMES, FX_PRESET_NAMES, FX_PRESETS, fxPresetOf } from './fx'
import { filterPool, folders, looksLikePmv, parseTags } from './pool'
import { PRESET_NAMES } from './rules'
import { clock } from './schedule'

/**
 * The page: the setup on the left (mode, song or PMV, clip pool, cuts,
 * projects), the picture with its transport on the right, the cut timeline
 * and the picked cut's details under it.
 *
 * Plain DOM. The setup is built once per mount (and again when the mode or
 * the library changes), so typing isn't interrupted; the rest updates in
 * place when the app says something changed, and the playhead every frame.
 */

export interface PageDeps {
  app: App
  thumbnail: (id: string) => Promise<string | null>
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
  return el
}

function select(value: string, options: [string, string][], onChange: (v: string) => void, cls = ''): HTMLSelectElement {
  const s = h('select', { class: `phpmv-input ${cls}`, onchange: () => onChange(s.value) }, ...options.map(([v, label]) => h('option', { value: v }, label)))
  s.value = value
  return s
}

function field(label: string, control: Node, hint?: string): HTMLElement {
  return h('label', { class: 'phpmv-field' }, h('span', { class: 'phpmv-label' }, label), control, hint ? h('span', { class: 'phpmv-hint' }, hint) : null)
}

/** A colour of its own for each clip, so the timeline shows where a clip comes back. */
export function clipHue(id: string): number {
  let x = 2166136261
  for (let i = 0; i < id.length; i++)
    x = Math.imul(x ^ id.charCodeAt(i), 16777619)
  return (x >>> 0) % 360
}

const ICON = {
  play: '<svg viewBox="0 0 16 16" width="16" height="16" fill="currentColor" aria-hidden="true"><path d="M4 2.5v11l9-5.5z"/></svg>',
  pause: '<svg viewBox="0 0 16 16" width="16" height="16" fill="currentColor" aria-hidden="true"><path d="M3.5 2.5h3v11h-3zM9.5 2.5h3v11h-3z"/></svg>',
  stop: '<svg viewBox="0 0 16 16" width="16" height="16" fill="currentColor" aria-hidden="true"><rect x="3" y="3" width="10" height="10" rx="1"/></svg>',
  full: '<svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" aria-hidden="true"><path d="M2.5 6V2.5H6M10 2.5h3.5V6M13.5 10v3.5H10M6 13.5H2.5V10"/></svg>',
  lock: '<svg viewBox="0 0 16 16" width="12" height="12" fill="currentColor" aria-hidden="true"><path d="M5 7V5a3 3 0 0 1 6 0v2h.5A1.5 1.5 0 0 1 13 8.5v5a1.5 1.5 0 0 1-1.5 1.5h-7A1.5 1.5 0 0 1 3 13.5v-5A1.5 1.5 0 0 1 4.5 7zm1.5 0h3V5a1.5 1.5 0 0 0-3 0z"/></svg>',
}

const iconBtn = (svg: string, title: string, onclick: () => void, cls = '') => {
  const b = h('button', { 'class': `phpmv-btn phpmv-icon ${cls}`, title, 'aria-label': title, onclick })
  b.innerHTML = svg
  return b
}

function fitWords(c: Cut, mode: string, device: string): string {
  if (!c.ratio)
    return c.spm ? 'held shot: no beat to follow' : 'no steady action fitted: shown at its own pace'
  const per = mode === 'revideo' || device === 'auto' ? 'device stroke' : 'beat'
  const how = c.ratio === 1 ? `a stroke per ${per}` : c.ratio < 1 ? `a stroke every other ${per}` : `two strokes per ${per}`
  const on = c.error < 0.05 ? 'on the beat' : c.error < 0.15 ? 'close to the beat' : 'loosely on the beat'
  return `${how} · ${c.spm} strokes/min · ${on}`
}

export function mountPage(root: HTMLElement, deps: PageDeps): () => void {
  const { app } = deps
  const player = app.player
  root.classList.add('phpmv-root')

  // ─── Skeleton ────────────────────────────────────────────────────────────
  const modeMake = h('button', { class: 'phpmv-seg', onclick: () => app.setSettings({ mode: 'make' }) }, 'Make')
  const modeRe = h('button', { class: 'phpmv-seg', onclick: () => app.setSettings({ mode: 'revideo' }) }, 'Re-video')
  const status = h('div', { class: 'phpmv-status' })
  const statusBar = h('div', { class: 'phpmv-progress' }, h('div'))
  const head = h('header', { class: 'phpmv-head' }, h('div', { class: 'phpmv-title' }, 'phpmv'), h('div', { class: 'phpmv-segs', role: 'group' }, modeMake, modeRe), h('div', { class: 'phpmv-status-wrap' }, status, statusBar))

  const setup = h('aside', { class: 'phpmv-setup' })
  const screenWrap = h('div', { class: 'phpmv-screen-wrap', ondblclick: () => fullscreen() }, player.el)
  const playBtn = iconBtn(ICON.play, 'Play', () => void app.play(), 'phpmv-primary')
  const stopBtn = iconBtn(ICON.stop, 'Stop', () => app.stop())
  const timeLabel = h('span', { class: 'phpmv-time phpmv-num' }, '0:00 / 0:00')
  const seek = h('input', { type: 'range', class: 'phpmv-seek', min: '0', max: '1000', value: '0', step: '1', oninput: () => {
    const d = player.state().duration
    if (d)
      app.seek((Number(seek.value) / 1000) * d)
  } })
  const follow = h('span', { class: 'phpmv-follow' })
  const fullBtn = iconBtn(ICON.full, 'Full screen (double-click the picture)', () => fullscreen())
  const saveScript = h('button', { class: 'phpmv-btn', onclick: () => void app.saveFunscript() }, 'Save funscript')
  const transport = h('div', { class: 'phpmv-transport' }, playBtn, stopBtn, timeLabel, seek, follow, fullBtn, saveScript)
  const track = h('div', { class: 'phpmv-tl-track' })
  const timeline = h('div', { class: 'phpmv-tl', tabindex: '0' }, track)
  const details = h('div', { class: 'phpmv-cut' })
  const stage = h('section', { class: 'phpmv-stage' }, screenWrap, transport, timeline, details)
  const main = h('div', { class: 'phpmv-main' }, setup, stage)
  const page = h('div', { class: 'phpmv' }, head, main)
  root.append(page)

  function fullscreen() {
    if (document.fullscreenElement)
      void document.exitFullscreen().catch(() => {})
    else
      void screenWrap.requestFullscreen().catch(() => {})
  }

  // ─── Library-backed lists ────────────────────────────────────────────────
  let lib: LibraryVideo[] = []
  let projects: Project[] = []

  async function loadLists() {
    try {
      lib = await app.videos()
    }
    catch {
      lib = []
    }
    projects = await app.projects().catch(() => [])
    buildSetup()
  }

  // ─── Setup ───────────────────────────────────────────────────────────────
  let countLine: HTMLElement | null = null
  let planBtn: HTMLButtonElement | null = null
  let shuffleBtn: HTMLButtonElement | null = null
  let songInfo: HTMLElement | null = null
  let builtMode = ''

  function poolCount(): string {
    const st = app.state()
    const s = st.settings
    const bad = app.unplayable()
    const exclude = new Set(bad)
    if (s.mode === 'revideo' && st.pmv)
      exclude.add(st.pmv)
    // The shape is checked when planning: sizes may need reading from the files.
    const n = filterPool(lib, { ...s.pool, shape: 'any' }, exclude).length
    const shape = s.pool.shape === 'any' ? '' : ` (${s.pool.shape} only: checked when planning)`
    return `${n} scripted video${n === 1 ? '' : 's'} match${shape}${bad.size ? ` · ${bad.size} that won’t play here left out` : ''}`
  }

  /** Build the setup again, keeping its scroll and which folds are open. */
  function rebuild() {
    const open = [...setup.querySelectorAll('details')].map(d => d.open)
    const top = setup.scrollTop
    buildSetup()
    setup.querySelectorAll('details').forEach((d, i) => (d.open = open[i] ?? false))
    setup.scrollTop = top
  }

  function buildSetup() {
    const st = app.state()
    const s = st.settings
    builtMode = s.mode
    setup.replaceChildren()
    const set = (patch: Parameters<App['setSettings']>[0]) => {
      app.setSettings(patch)
      if (countLine)
        countLine.textContent = poolCount()
      // The pace and transition pickers show Custom (or a preset) as the values change.
      if (patch.rules || patch.pace || patch.fx)
        rebuild()
    }

    function skipField() {
      const val = h('span', { class: 'phpmv-num phpmv-val' }, `${Math.round(s.skip * 100)}%`)
      const range = h('input', { 'type': 'range', 'min': '0', 'max': '60', 'step': '5', 'value': String(Math.round(s.skip * 100)), 'class': 'phpmv-range', 'aria-label': 'Skip strokes shorter than', 'oninput': () => {
        val.textContent = `${range.value}%`
      }, 'onchange': () => set({ skip: Number(range.value) / 100 }) })
      return field('Skip strokes shorter than', h('div', { class: 'phpmv-row' }, range, val), 'A stroke that travels less than this much of the range isn’t a beat: a small flick or bounce becomes part of the stroke around it. 0% counts every stroke.')
    }

    // Source
    if (s.mode === 'make') {
      const input = h('input', { type: 'file', accept: 'audio/*,video/*', class: 'phpmv-file-input', onchange: () => {
        const f = input.files?.[0]
        if (f)
          void app.pickSong(f)
        input.value = ''
      } })
      songInfo = h('div', { class: 'phpmv-muted' })
      setup.append(h('div', { class: 'phpmv-card' }, h('h3', {}, 'Song'), h('label', { class: 'phpmv-btn phpmv-file' }, input, 'Pick a song…'), songInfo))
    }
    else {
      const picked = h('div', { class: 'phpmv-picked' })
      const list = h('div', { class: 'phpmv-picks' })
      const search = h('input', { type: 'search', class: 'phpmv-input', placeholder: 'Search your scripted videos', oninput: () => fill() })
      const fill = () => {
        const q = search.value.trim().toLowerCase()
        const all = lib.filter(v => v.hasScript && (!q || v.title.toLowerCase().includes(q) || v.tags.some(t => t.includes(q))))
        all.sort((a, b) => Number(looksLikePmv(b)) - Number(looksLikePmv(a)) || a.title.localeCompare(b.title))
        list.replaceChildren(...all.slice(0, 60).map(v => h('button', { class: `phpmv-pick${v.id === app.state().pmv ? ' phpmv-cur' : ''}`, title: v.path, onclick: () => {
          void app.pickPmv(v.id)
          fill()
        } }, h('span', { class: 'phpmv-pick-title' }, v.title), h('span', { class: 'phpmv-muted phpmv-num' }, clock(v.durationS ?? 0)))))
        if (!all.length)
          list.append(h('div', { class: 'phpmv-muted phpmv-pad' }, lib.length ? 'Nothing matches.' : 'The library is empty.'))
        const cur = lib.find(v => v.id === app.state().pmv)
        picked.textContent = cur ? cur.title : 'No PMV picked yet.'
      }
      fill()
      songInfo = h('div', { class: 'phpmv-muted' })
      setup.append(h('div', { class: 'phpmv-card' }, h('h3', {}, 'PMV to re-video'), picked, search, list, songInfo, field('Cut on the beats of', select(s.beats, [['auto', 'Its soundtrack if clear, else its script'], ['audio', 'Its soundtrack'], ['script', 'Its script']], v => set({ beats: v as BeatSource }))), skipField()))
    }

    // Pool
    const tagCount = new Map<string, number>()
    for (const v of lib) {
      if (v.hasScript)
        v.tags.forEach(t => tagCount.set(t, (tagCount.get(t) ?? 0) + 1))
    }
    const tagList = h('datalist', { id: 'phpmv-tags' }, ...[...tagCount].sort((a, b) => b[1] - a[1]).slice(0, 300).map(([t]) => h('option', { value: t })))
    const tags = h('input', { 'class': 'phpmv-input', 'list': 'phpmv-tags', 'placeholder': 'Any tags (comma separated)', 'value': s.pool.tags.join(', '), 'onchange': () => set({ pool: { ...app.state().settings.pool, tags: parseTags(tags.value) } }), 'aria-label': 'Tags' })
    const playlists = [...new Set(lib.flatMap(v => v.playlists))].sort((a, b) => a.localeCompare(b))
    const dirs = folders(lib)
    countLine = h('div', { class: 'phpmv-muted phpmv-count' }, poolCount())
    const pool = s.pool
    setup.append(h('div', { class: 'phpmv-card' }, h('h3', {}, 'Clips'),
      h('div', { class: 'phpmv-row' }, tags, select(pool.tagMode, [['any', 'any'], ['all', 'all']], v => set({ pool: { ...app.state().settings.pool, tagMode: v as PoolFilter['tagMode'] } }), 'phpmv-narrow')),
      tagList,
      field('Playlist', select(pool.playlist, [['', 'Any'], ...playlists.map(p => [p, p] as [string, string])], v => set({ pool: { ...app.state().settings.pool, playlist: v } }))),
      field('Folder', select(pool.folder, [['', 'Anywhere'], ...dirs.map(d => [d, d] as [string, string])], v => set({ pool: { ...app.state().settings.pool, folder: v } }))),
      field('Shape', select(pool.shape, [['any', 'Any'], ['landscape', 'Landscape'], ['portrait', 'Portrait']], v => set({ pool: { ...app.state().settings.pool, shape: v as PoolFilter['shape'] } }))),
      h('label', { class: 'phpmv-check' }, h('input', { type: 'checkbox', checked: pool.starred, onchange: (e: Event) => set({ pool: { ...app.state().settings.pool, starred: (e.target as HTMLInputElement).checked } }) }), 'Starred only'),
      countLine,
    ))

    // Cuts, device, picture
    const r = s.rules
    const setRules = (patch: Partial<Rules>) => set({ rules: { ...app.state().settings.rules, ...patch } })
    const opts = (list: number[], unit: (n: number) => string): [string, string][] => list.map(n => [String(n), unit(n)])
    const beatsLabel = (n: number) => (n % 4 === 0 ? `${n / 4} bar${n === 4 ? '' : 's'}` : `${n} beat${n === 1 ? '' : 's'}`)
    const LENGTHS = [1, 2, 4, 8, 16, 32]
    const lengthSelect = (key: 'calmBeats' | 'midBeats' | 'intenseBeats' | 'minBeats' | 'maxBeats') =>
      select(String(r[key]), opts(LENGTHS.includes(r[key]) ? LENGTHS : [...LENGTHS, r[key]].sort((x, y) => x - y), beatsLabel), v => setRules({ [key]: Number(v) }))
    const percent = (key: 'calmBelow' | 'intenseFrom' | 'nudge', max: number, label: (n: number) => string) => {
      const val = h('span', { class: 'phpmv-num phpmv-val' }, label(Math.round(r[key] * 100)))
      const range = h('input', { type: 'range', min: '0', max: String(max), step: '1', value: String(Math.round(r[key] * 100)), class: 'phpmv-range', oninput: () => {
        val.textContent = label(Number(range.value))
      }, onchange: () => setRules({ [key]: Number(range.value) / 100 }) })
      return h('div', { class: 'phpmv-row' }, range, val)
    }
    const check = (on: boolean, label: string, onchange: (v: boolean) => void) =>
      h('label', { class: 'phpmv-check' }, h('input', { type: 'checkbox', checked: on, onchange: (e: Event) => onchange((e.target as HTMLInputElement).checked) }), label)
    const minCut = h('input', { 'type': 'number', 'class': 'phpmv-input', 'min': '0.25', 'max': '4', 'step': '0.05', 'value': String(r.minCutS), 'aria-label': 'Never shorter than, seconds', 'onchange': () => setRules({ minCutS: Number(minCut.value) || 0.25 }) })

    const paceNames = Object.entries(PRESET_NAMES).filter(([id]) => id !== 'custom' || s.pace === 'custom') as [string, string][]
    const advanced = h('details', { class: 'phpmv-more' }, h('summary', {}, 'Cut rules'),
      h('p', { class: 'phpmv-hint' }, 'Changing any of these makes the pace Custom.'),
      h('div', { class: 'phpmv-grid3' },
        field('Calm', lengthSelect('calmBeats')),
        field('In between', lengthSelect('midBeats')),
        field('Intense', lengthSelect('intenseBeats'))),
      h('p', { class: 'phpmv-hint' }, 'How long a cut lasts where the music is calm, in between and intense (loudness and punch, against the rest of the song).'),
      field('Calm below', percent('calmBelow', 100, n => `${n}%`)),
      field('Intense from', percent('intenseFrom', 100, n => `${n}%`), 'Lower both to let loudness shorten the cuts sooner.'),
      h('div', { class: 'phpmv-grid2' },
        field('Shortest cut', lengthSelect('minBeats')),
        field('Longest cut', lengthSelect('maxBeats'))),
      field('Never shorter than (seconds)', minCut, 'A fast song gets longer cuts rather than ones too quick to see. At least 0.25 s.'),
      field('Cuts start on', select(r.snap, [['bar', 'Bar lines (keeps to the phrase)'], ['beat', 'Any beat']], v => setRules({ snap: v as Rules['snap'] }))),
      check(r.drops, 'Cut on the drop (a sudden jump in loudness)', v => setRules({ drops: v })),
      field('Where there’s no beat', select(r.gaps, [['hold', 'Hold one shot'], ['cut', 'Keep cutting (in-between length)']], v => setRules({ gaps: v as Rules['gaps'] }))),
      h('h4', {}, 'Flash cuts'),
      field('A clip change every beat or two', select(r.flash, [['off', 'Off'], ['intense', 'In intense, steady parts (the kicks of a drop)'], ['always', 'Everywhere the beat is steady']], v => setRules({ flash: v as Rules['flash'] }))),
      h('div', { class: 'phpmv-grid3' },
        field('Every', select(String(r.flashBeats), opts([1, 2, 4], beatsLabel), v => setRules({ flashBeats: Number(v) }))),
        field('Clips taking turns', select(String(r.decks), opts([2, 3, 4], n => String(n)), v => setRules({ decks: Number(v) }))),
        field('Each changes clip every', select(String(r.deckBars), opts([1, 2, 4, 8, 16], n => `${n} bar${n === 1 ? '' : 's'}`), v => setRules({ deckBars: Number(v) })))),
      h('p', { class: 'phpmv-hint' }, 'A few clips keep playing and take turns on top, each lined up so its strokes land on the beat. 3 or more hide each clip change.'),
      h('h4', {}, 'Clip choice'),
      field('Speed nudge', percent('nudge', 25, n => `±${n}%`), 'How far a clip may be sped up or slowed down so its strokes land on the beat.'),
      check(r.half, 'Allow half time (a stroke every two beats)', v => setRules({ half: v })),
      check(r.double, 'Allow double time (two strokes a beat, slow songs)', v => setRules({ double: v })),
      field('A video may come back after', select(String(r.repeatAfter), opts([1, 2, 3, 4, 6, 8], n => `${n} cut${n === 1 ? '' : 's'}`), v => setRules({ repeatAfter: Number(v) }))),
    )
    const deviceOptions: [string, string][] = s.mode === 'make'
      ? [['auto', 'Strokes to the music (playhound’s music script)'], ['clips', 'Follows the clips’ own scripts']]
      : [['auto', 'The PMV’s own script'], ['clips', 'Follows the clips’ own scripts']]
    setup.append(h('div', { class: 'phpmv-card' }, h('h3', {}, 'Cuts'),
      field('Pace', select(s.pace, paceNames, v => set({ pace: v as Pace }))),
      advanced,
      field('Your device', select(s.device, deviceOptions, v => set({ device: v as DeviceSource }))),
      h('label', { class: 'phpmv-check' }, h('input', { type: 'checkbox', checked: s.fill, onchange: (e: Event) => set({ fill: (e.target as HTMLInputElement).checked }) }), 'Fill the frame (crop the clips)'),
    ))

    // Transitions
    const t = s.fx
    const setFx = (patch: Partial<Transitions>) => set({ fx: { ...app.state().settings.fx, ...patch } })
    const setOne = (k: FxKind, patch: Partial<Transitions['fx'][FxKind]>) => setFx({ fx: { ...app.state().settings.fx.fx, [k]: { ...app.state().settings.fx.fx[k], ...patch } } })
    const fxPreset = fxPresetOf(t)
    const fxRows = FX_KINDS.map((k) => {
      const f = t.fx[k]
      const strength = h('input', { 'type': 'range', 'min': '0', 'max': '100', 'step': '5', 'value': String(Math.round(f.strength * 100)), 'class': 'phpmv-range', 'aria-label': `${FX_NAMES[k]} strength`, 'onchange': () => setOne(k, { strength: Number(strength.value) / 100 }) })
      const ms = h('input', { 'type': 'number', 'min': '50', 'max': '400', 'step': '10', 'value': String(f.ms), 'class': 'phpmv-input phpmv-ms', 'aria-label': `${FX_NAMES[k]} length, ms`, 'onchange': () => setOne(k, { ms: Number(ms.value) || 150 }) })
      return h('div', { class: 'phpmv-fx' }, check(f.on, FX_NAMES[k], v => setOne(k, { on: v })), strength, ms, h('span', { class: 'phpmv-muted' }, 'ms'))
    })
    const fxPresetNames = Object.entries(FX_PRESET_NAMES).filter(([id]) => id !== 'custom' || fxPreset === 'custom') as [string, string][]
    setup.append(h('div', { class: 'phpmv-card' }, h('h3', {}, 'Transitions'),
      field('At the cuts', select(fxPreset, fxPresetNames, (v) => {
        if (v !== 'custom')
          set({ fx: { ...FX_PRESETS[v as FxPresetId], reduceFlashing: app.state().settings.fx.reduceFlashing } })
      })),
      h('details', { class: 'phpmv-more' }, h('summary', {}, 'Effects'),
        h('p', { class: 'phpmv-hint' }, 'Changing any of these makes them Custom. Strength, and length in ms.'),
        ...fxRows,
        field('On which cuts', select(t.when, [['every', 'Every cut'], ['downbeat', 'Cuts on a bar line'], ['drop', 'The first cut after a break (the drop)'], ['chance', 'By chance']], v => setFx({ when: v as Transitions['when'] }))),
        t.when === 'chance' ? field('Chance', h('input', { type: 'range', min: '0', max: '100', step: '5', value: String(Math.round(t.chance * 100)), class: 'phpmv-range', onchange: (e: Event) => setFx({ chance: Number((e.target as HTMLInputElement).value) / 100 }) })) : null,
        check(t.mix, 'Mix: one random effect per cut (else all of them together)', v => setFx({ mix: v })),
        check(t.followMusic, 'Stronger when the music is louder', v => setFx({ followMusic: v })),
        field('Flash colour', select(t.flashColor, [['white', 'White'], ['accent', 'The theme’s accent']], v => setFx({ flashColor: v as Transitions['flashColor'] }))),
      ),
      check(t.reduceFlashing, 'Reduce flashing', v => setFx({ reduceFlashing: v })),
      h('p', { class: 'phpmv-hint' }, 'Flashes are held to 3 a second whatever the settings. Reduce flashing (on by itself when your system asks for less motion) leaves out flashes, strobes and shakes.'),
    ))

    planBtn = h('button', { class: 'phpmv-btn phpmv-primary', onclick: () => void app.plan() }, 'Plan')
    shuffleBtn = h('button', { class: 'phpmv-btn', title: 'Other clips for the same cuts (locked cuts stay)', onclick: () => void app.reshuffle() }, 'Reshuffle')
    setup.append(h('div', { class: 'phpmv-row phpmv-actions' }, planBtn, shuffleBtn))

    // Projects
    const name = h('input', { 'class': 'phpmv-input', 'placeholder': 'Name', 'value': st.project?.name ?? '', 'aria-label': 'Project name' })
    const save = h('button', { class: 'phpmv-btn', onclick: async () => {
      await app.saveProject(name.value)
      projects = await app.projects()
      fillProjects()
    } }, 'Save project')
    const plist = h('div', { class: 'phpmv-projects' })
    const fillProjects = () => {
      plist.replaceChildren(...projects.map(p => h('div', { class: `phpmv-project${app.state().project?.id === p.id ? ' phpmv-cur' : ''}` },
        h('div', { class: 'phpmv-project-name' }, h('div', {}, p.name), h('div', { class: 'phpmv-muted' }, `${p.settings.mode === 'make' ? p.song?.name ?? 'a song' : 'Re-video'} · ${p.cuts.length} cuts · ${new Date(p.savedAt).toLocaleDateString()}`)),
        h('button', { class: 'phpmv-link', onclick: () => void app.openProject(p).then(buildSetup) }, 'Open'),
        h('button', { class: 'phpmv-link phpmv-danger', onclick: async () => {
          await app.deleteProject(p.id)
          projects = await app.projects()
          fillProjects()
        } }, 'Delete'),
      )))
      if (!projects.length)
        plist.append(h('div', { class: 'phpmv-muted' }, 'Save a plan you like to play it again later.'))
    }
    fillProjects()
    setup.append(h('div', { class: 'phpmv-card' }, h('h3', {}, 'Projects'), h('div', { class: 'phpmv-row' }, name, save), plist))
    update()
  }

  // ─── Timeline ────────────────────────────────────────────────────────────
  let drawnCuts: readonly Cut[] | null = null
  let drawnSelected = -2
  let pps = 12
  const blocks: HTMLElement[] = []
  const byVideo = new Map<string, HTMLElement[]>()
  const thumbs = new Map<string, string | null>()
  const queue: string[] = []
  let loading = 0
  const playhead = h('div', { class: 'phpmv-playhead' })

  function pumpThumbs() {
    while (loading < 3 && queue.length) {
      const id = queue.shift()!
      if (thumbs.has(id))
        continue
      loading++
      deps.thumbnail(id).catch(() => null).then((url) => {
        loading--
        thumbs.set(id, url)
        for (const el of byVideo.get(id) ?? []) {
          if (url)
            el.style.backgroundImage = `url("${url}")`
        }
        const st = app.state()
        if (url && st.cuts[st.selected]?.video === id)
          drawDetails()
        pumpThumbs()
      })
    }
  }

  function drawTimeline() {
    const st = app.state()
    // The plan: a block per cut, and in flash parts a row per deck with its runs of one clip.
    const cuts = st.shots
    drawnCuts = cuts
    const decks = st.settings.rules.decks
    blocks.length = 0
    byVideo.clear()
    const duration = player.state().duration || (cuts.length ? cuts[cuts.length - 1].end : 0)
    pps = Math.max(12, (timeline.clientWidth - 2) / Math.max(1, duration))
    track.style.width = `${Math.ceil(duration * pps)}px`
    track.replaceChildren()
    // A tick every 10 s (30 s for a long song).
    const every = duration > 300 ? 30 : 10
    for (let t = 0; t < duration; t += every)
      track.append(h('div', { class: 'phpmv-tick', style: `left:${t * pps}px` }, clock(t)))
    cuts.forEach((c, i) => {
      const hue = clipHue(c.video)
      const b = h('button', {
        'class': `phpmv-block${c.locked ? ' phpmv-locked' : ''}${c.bars === 0 ? ' phpmv-held' : ''}${c.lane !== undefined ? ' phpmv-run' : ''}`,
        'style': `left:${c.start * pps}px;width:${Math.max(3, (c.end - c.start) * pps - 1)}px;--hue:${hue}${c.lane !== undefined ? `;--row:${c.lane};--rows:${decks}` : ''}`,
        'title': `${c.lane !== undefined ? `Deck ${c.lane + 1}: ` : ''}${app.title(c.video)} · ${clock(c.start, true)}–${clock(c.end, true)}`,
        'aria-label': `Cut ${i + 1}: ${app.title(c.video)}`,
        'onclick': () => app.select(i),
        'ondblclick': () => app.playFrom(i),
      })
      if (c.locked)
        b.innerHTML = ICON.lock
      const url = thumbs.get(c.video)
      if (url)
        b.style.backgroundImage = `url("${url}")`
      else if (!thumbs.has(c.video) && !queue.includes(c.video))
        queue.push(c.video)
      const list = byVideo.get(c.video) ?? []
      list.push(b)
      byVideo.set(c.video, list)
      blocks.push(b)
      track.append(b)
    })
    track.append(playhead)
    if (!cuts.length)
      track.append(h('div', { class: 'phpmv-muted phpmv-pad phpmv-empty' }, 'The planned cuts show here: each a clip, coloured by clip. Click one to see it, double-click to play from it.'))
    pumpThumbs()
    drawnSelected = -2
  }

  function drawDetails() {
    const st = app.state()
    drawnSelected = st.selected
    blocks.forEach((b, i) => b.classList.toggle('phpmv-sel', i === st.selected))
    const c = st.shots[st.selected]
    if (!c) {
      const flash = st.shots.some(x => x.lane !== undefined)
      details.replaceChildren(h('div', { class: 'phpmv-muted' }, st.cuts.length ? `${st.cuts.length} cuts${flash ? ', with flash cuts between clips taking turns (a row each)' : ''}. Click one in the timeline to see it, lock it or swap its clip.` : ''))
      return
    }
    const i = st.selected
    const thumb = h('div', { class: 'phpmv-cut-thumb', style: `--hue:${clipHue(c.video)}` })
    const url = thumbs.get(c.video)
    if (url)
      thumb.style.backgroundImage = `url("${url}")`
    const beats = Math.round(c.bars * 4)
    const length = c.bars ? (beats % 4 === 0 ? `${beats / 4} bar${beats === 4 ? '' : 's'}` : `${beats} beat${beats === 1 ? '' : 's'}`) : 'held'
    const onTop = st.cuts.filter(x => x.shot === i).length
    const head = c.lane !== undefined
      ? `Deck ${c.lane + 1} of ${st.settings.rules.decks} · ${clock(c.start, true)}–${clock(c.end, true)} · on top for ${onTop} cut${onTop === 1 ? '' : 's'}`
      : `Cut ${i + 1} of ${st.shots.length} · ${clock(c.start, true)}–${clock(c.end, true)} · ${length}`
    details.replaceChildren(
      thumb,
      h('div', { class: 'phpmv-cut-text' },
        h('div', { class: 'phpmv-muted phpmv-num' }, head),
        h('div', { class: 'phpmv-cut-title' }, app.title(c.video)),
        h('div', { class: 'phpmv-muted phpmv-num' }, `from ${clock(c.from, true)} at ${c.rate.toFixed(2)}× · ${fitWords(c, st.settings.mode, st.settings.device)}`),
      ),
      h('div', { class: 'phpmv-cut-actions' },
        h('button', { class: 'phpmv-btn', onclick: () => app.toggleLock(i) }, c.locked ? 'Unlock' : 'Lock'),
        h('button', { class: 'phpmv-btn', title: 'Another clip for this cut', onclick: () => void app.another(i) }, 'Another clip'),
        h('button', { class: 'phpmv-btn', onclick: () => app.playFrom(i) }, 'Play from here'),
      ),
    )
  }

  // ─── Updates ─────────────────────────────────────────────────────────────
  function update() {
    const st = app.state()
    if (st.settings.mode !== builtMode) {
      buildSetup()
      return
    }
    modeMake.classList.toggle('phpmv-on', st.settings.mode === 'make')
    modeRe.classList.toggle('phpmv-on', st.settings.mode === 'revideo')
    status.textContent = st.busy?.text ?? ''
    statusBar.hidden = !st.busy || st.busy.progress === null
    ;(statusBar.firstElementChild as HTMLElement).style.width = `${Math.round((st.busy?.progress ?? 0) * 100)}%`
    const busy = !!st.busy
    const hasSource = st.settings.mode === 'make' ? st.songLoaded : !!st.pmv
    if (planBtn)
      planBtn.disabled = busy || !hasSource
    if (shuffleBtn)
      shuffleBtn.disabled = busy || !hasSource || !st.cuts.length
    if (songInfo) {
      const a = st.analysis
      const beats = a ? `${Math.round(a.bpm)} bpm · ${clock(a.duration)} · beats ${a.confidence >= 0.5 ? 'clear' : a.confidence >= 0.25 ? 'fairly clear' : 'unclear'}${st.settings.mode === 'revideo' && st.beatsFrom ? ` (from its ${st.beatsFrom === 'audio' ? 'soundtrack' : 'script'})` : ''}` : ''
      if (st.settings.mode === 'make')
        songInfo.textContent = st.song ? (st.songLoaded ? `${st.song.name}${beats ? ` · ${beats}` : ''}` : `Pick “${st.song.name}” to play this project.`) : 'An audio file, or a video to take the sound from.'
      else
        songInfo.textContent = beats
    }
    const p = player.state()
    const playable = st.cuts.length > 0 && !p.empty
    playBtn.disabled = !playable
    stopBtn.disabled = p.empty
    seek.disabled = p.empty
    saveScript.disabled = !st.cuts.length || busy
    playBtn.innerHTML = p.playing ? ICON.pause : ICON.play
    playBtn.title = p.playing ? 'Pause' : 'Play'
    follow.textContent = st.following ? 'Device following' : ''
    follow.classList.toggle('phpmv-following', st.following)
    if (drawnCuts !== st.shots)
      drawTimeline()
    if (drawnSelected !== st.selected)
      drawDetails()
  }

  let lastScroll = 0
  let raf = requestAnimationFrame(function frame() {
    raf = requestAnimationFrame(frame)
    const p = player.state()
    timeLabel.textContent = `${clock(p.time)} / ${clock(p.duration)}`
    if (document.activeElement !== seek)
      seek.value = String(p.duration ? Math.round((p.time / p.duration) * 1000) : 0)
    const x = p.time * pps
    playhead.style.transform = `translateX(${x}px)`
    // Keep the playhead in view while playing, unless the user just scrolled.
    if (p.playing && performance.now() - lastScroll > 3000) {
      const left = timeline.scrollLeft
      if (x < left || x > left + timeline.clientWidth - 40)
        timeline.scrollLeft = Math.max(0, x - 80)
    }
  })
  timeline.addEventListener('wheel', () => (lastScroll = performance.now()), { passive: true })
  timeline.addEventListener('pointerdown', () => (lastScroll = performance.now()))

  const unsubscribe = app.onChange(() => {
    const st = app.state()
    // An opened project brings its own settings: rebuild the form for them.
    if (st.settings.mode !== builtMode)
      buildSetup()
    else
      update()
  })
  const ro = new ResizeObserver(() => {
    if (drawnCuts?.length)
      drawTimeline()
  })
  ro.observe(timeline)

  buildSetup()
  void loadLists()

  return () => {
    cancelAnimationFrame(raf)
    unsubscribe()
    ro.disconnect()
    if (document.fullscreenElement === screenWrap)
      void document.exitFullscreen().catch(() => {})
    player.el.remove()
    page.remove()
    root.classList.remove('phpmv-root')
  }
}
