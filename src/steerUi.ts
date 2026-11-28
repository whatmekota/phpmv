import type { App } from './app'
import type { Settings } from './project'
import type { CutsWord, PartKind, SteerRule } from './steer'
import { check, field, h, segmented, tagChips, xButton } from './dom'
import { DENSITY_MAX, DENSITY_MIN, ruleSet, ruleWords } from './steer'

/**
 * Steering in the Style step: Cuts (fewer to more, under the pace cards),
 * and Advanced: by part of the song (each part's cuts and clips, the pinned
 * pieces, the painted stretches). Every change plans again at once, locked
 * cuts kept.
 */

export interface SteerDeps {
  app: App
  /** The library's tags, most used first. */
  knownTags: readonly string[]
  set: (patch: Partial<Settings>) => void
}

const DENSITY_WORDS: Record<number, string> = { [-2]: 'Far fewer', [-1]: 'Fewer', 0: 'As the pace sets them', 1: 'More', 2: 'Far more' }

/** Cuts: fewer to more than the pace sets them. */
export function densityRow(deps: SteerDeps): HTMLElement {
  const d = deps.app.state().settings.density
  const val = h('span', { class: 'phpmv-num phpmv-val phpmv-val-wide' }, DENSITY_WORDS[d])
  const range = h('input', { 'type': 'range', 'min': String(DENSITY_MIN), 'max': String(DENSITY_MAX), 'step': '1', 'value': String(d), 'class': 'phpmv-range', 'aria-label': 'Cuts: fewer or more', 'oninput': () => {
    val.textContent = DENSITY_WORDS[Number(range.value)]
  }, 'onchange': () => deps.set({ density: Number(range.value) }) })
  return field('Cuts', h('div', { class: 'phpmv-row' }, range, val), 'Fewer, longer cuts or more, shorter ones than the pace sets, everywhere. A step halves or doubles them.')
}

const PART_NAMES: Record<PartKind, string> = { drop: 'Drops', build: 'Builds', breakdown: 'Breakdowns', other: 'The rest' }
const PART_ONE: Record<PartKind, string> = { drop: 'the drops', build: 'the builds', breakdown: 'the breakdowns', other: 'the rest' }
const PIN_WORDS: Record<'drop' | 'build' | 'breakdown', string> = { drop: 'opens every drop', build: 'opens every build', breakdown: 'opens every breakdown' }

export const CUTS_OPTIONS: { value: CutsWord, label: string, title: string }[] = [
  { value: 'set', label: 'As set', title: 'As the pace and the cut rules set them' },
  { value: 'busier', label: 'Busier', title: 'Cuts half as long' },
  { value: 'calmer', label: 'Calmer', title: 'Cuts twice as long' },
  { value: 'hold', label: 'Hold', title: 'Cuts as long as they go, and no flash cuts' },
]

const clock = (s: number) => {
  const t = Math.max(0, Math.round(s))
  return `${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}`
}

/** One rule's controls: how busy the cuts are, which clips, and whether those stay here. */
export function ruleControls(rule: SteerRule, where: string, known: readonly string[], onChange: (r: SteerRule) => void): HTMLElement[] {
  return [
    field('Cuts', segmented(rule.cuts, CUTS_OPTIONS, v => onChange({ ...rule, cuts: v }), `Cuts in ${where}`)),
    field('Only clips tagged', tagChips(rule.tags, known, tags => onChange({ ...rule, tags, keep: tags.length ? rule.keep : false }), 'Any clips: type a tag', `Tags for ${where}`)),
    rule.tags.length ? check(rule.keep, `Keep these for ${where}`, v => onChange({ ...rule, keep: v }), 'Clips with these tags appear nowhere else') : null,
  ].filter((x): x is HTMLElement => !!x)
}

/** Advanced: by part of the song. */
export function partsFold(deps: SteerDeps): HTMLElement {
  const { app } = deps
  const st = app.state()
  const parts = st.settings.parts
  const kinds = new Set(app.partSpans().map(s => s.kind))
  const known = st.analysis !== null
  const groups = (['drop', 'build', 'breakdown', 'other'] as PartKind[]).map((k) => {
    const r = parts[k]
    const none = known && k !== 'other' && !kinds.has(k)
    const words = ruleWords(r)
    return h('details', { class: 'phpmv-group' },
      h('summary', { title: none ? `This song has no ${PART_ONE[k].replace('the ', '')}` : '' }, PART_NAMES[k], words ? h('span', { class: 'phpmv-sum-note' }, words) : none ? h('span', { class: 'phpmv-sum-note phpmv-muted' }, 'none in this song') : null),
      ...ruleControls(r, PART_ONE[k], deps.knownTags, next => deps.set({ parts: { ...app.state().settings.parts, [k]: next } })))
  })
  const anySet = Object.values(parts).some(ruleSet)

  const pins = st.pins.length
    ? h('div', { class: 'phpmv-prefs' }, ...st.pins.map(p => h('div', { class: 'phpmv-pref' },
        h('span', { class: 'phpmv-pref-title', title: p.title ?? p.video }, p.title ?? p.video),
        h('span', { class: 'phpmv-muted phpmv-num' }, `${clock(p.from)}–${clock(p.to)} ${PIN_WORDS[p.part]}`),
        xButton('Unpin', () => void app.unpin(p.id)))))
    : h('p', { class: 'phpmv-hint' }, 'Pick a cut and Pin it, and that piece opens every drop (or build, or breakdown).')
  const zones = st.zones.length
    ? h('div', { class: 'phpmv-prefs' }, ...st.zones.map(z => h('div', { class: 'phpmv-pref' },
        h('span', { class: 'phpmv-pref-title phpmv-num' }, `${clock(z.start)}–${clock(z.end)}`),
        h('span', { class: 'phpmv-muted' }, ruleWords(z) || 'as set'),
        xButton('Clear this stretch', () => void app.paint({ id: z.id }, true)))))
    : null

  return h('details', { class: 'phpmv-more' },
    h('summary', { title: 'Busier or calmer cuts and other clips in the drops, builds and breakdowns' }, 'Advanced: by part of the song', anySet || st.pins.length || st.zones.length ? h('span', { class: 'phpmv-dot', title: 'Something is set here' }) : null),
    h('p', { class: 'phpmv-hint' }, 'Steer each part of the song without touching a cut: busier, calmer or held, and which clips. It plans again at once; locked cuts stay, and Reshuffle keeps all of it.'),
    ...groups,
    h('div', { class: 'phpmv-sub' }, 'Pinned pieces'), pins,
    h('div', { class: 'phpmv-sub' }, 'Painted stretches'),
    zones ?? h('p', { class: 'phpmv-hint' }, 'Drag along the strip at the foot of the timeline to paint a stretch: busier, calmer, held, or only some clips there.'),
  )
}
