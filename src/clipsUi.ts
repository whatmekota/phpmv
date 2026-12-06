import type { App } from './app'
import type { PoolFilter } from './pool'
import type { LibraryVideo } from './types'
import { clipAdvice, groupClips, pickClips } from './clipPool'
import { check, field, h, segmented, select } from './dom'

/**
 * The Clips step's other source: your clips (playhound 2.3.2), all of them
 * or one clip list, each lending only its stretch. On an older playhound
 * the step says it's there to have, and stays as it was.
 */

export interface ClipsStepDeps {
  app: App
  /** The library as the page has it. */
  lib: readonly LibraryVideo[]
  setPool: (patch: Partial<PoolFilter>) => void
  thumbBg: (el: HTMLElement, id: string) => void
  hue: (id: string) => number
}

/** Library or your clips, as the step's first choice. */
export function sourceSwitch(pool: PoolFilter, setPool: (patch: Partial<PoolFilter>) => void): HTMLElement {
  return segmented(pool.source, [
    { value: 'library', label: 'Library', title: 'Scripted videos, by tags, playlist, folder or stars' },
    { value: 'clips', label: 'Your clips', title: 'The clips you saved in playhound (A–B, Save as clip): only those stretches are cut' },
  ], v => setPool({ source: v }), 'Where the clips come from')
}

/** For an older playhound: one line on what a newer one adds. */
export const clipsLater = () => h('p', { class: 'phpmv-hint' }, 'With playhound 2.3.2 or newer you can also make a PMV from just the clips you saved there.')

const clock = (s: number) => {
  const t = Math.max(0, Math.round(s))
  return `${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}`
}

/**
 * Your clips, under the step's head and the source switch: which list, how
 * many clips and how much video they add up to, a few of them, and a word
 * when that's thin for the song. Resolves to how many clips can be used.
 */
export async function renderYourClips(el: HTMLElement, deps: ClipsStepDeps): Promise<number> {
  const { app } = deps
  const st = app.state()
  const pool = st.settings.pool
  const data = await app.clipLibrary().catch(() => ({ clips: [], lists: [] }))
  const body = h('div', { class: 'phpmv-clipsrc' })
  el.append(body)
  if (!data.clips.length) {
    body.append(h('div', { class: 'phpmv-advice phpmv-warn' }, 'No clips yet. In playhound’s player, loop a stretch with A and B, then Save as clip (Shift + A). Your clips show here and in playhound’s Clips view.'))
    return 0
  }
  const exists = !pool.clipList || data.lists.some(l => l.id === pool.clipList)
  const options: [string, string][] = [['', `All clips (${data.clips.length})`], ...data.lists.map(l => [l.id, `${l.name} (${l.clipIds.length})`] as [string, string])]
  if (!exists)
    options.push([pool.clipList, 'A list that’s gone'])
  body.append(field('From', select(pool.clipList, options, v => deps.setPool({ clipList: v }), 'Clip list')))
  body.append(check(pool.useAll, 'Use every clip', v => deps.setPool({ useAll: v }), 'Each of these clips gets at least one cut when the song has room for them all, even one that fits the music badly'))
  const chosen = pickClips(data.clips, data.lists, pool.clipList)
  if (!chosen) {
    body.append(h('div', { class: 'phpmv-advice phpmv-error' }, 'That clip list is gone. Pick another, or all your clips.'))
    return 0
  }
  const exclude = new Set(app.unplayable())
  if (st.settings.mode === 'revideo' && st.pmv)
    exclude.add(st.pmv)
  const g = groupClips(chosen, deps.lib, exclude)
  // A few of them: a thumbnail of each clip's video, spread over the list.
  const strip = h('div', { class: 'phpmv-pool-strip' })
  const usable = chosen.filter(c => g.byVideo.has(c.videoId))
  const step = Math.max(1, Math.floor(usable.length / 8))
  for (let i = 0; i < usable.length && strip.childElementCount < 8; i += step) {
    const c = usable[i]
    const th = h('div', { class: 'phpmv-thumb phpmv-thumb-xs', title: `${c.label} · ${app.title(c.videoId)} · ${clock(c.start)}–${clock(c.end)}`, style: `--hue:${deps.hue(c.videoId)}` })
    deps.thumbBg(th, c.videoId)
    strip.append(th)
  }
  const advice = clipAdvice(g, st.analysis?.duration ?? 0)
  body.append(h('div', { class: 'phpmv-pool' },
    h('div', { class: 'phpmv-pool-count' },
      h('strong', { class: 'phpmv-num' }, String(g.usable)), ` clip${g.usable === 1 ? '' : 's'}`,
      h('span', { class: 'phpmv-muted' }, ` from ${g.byVideo.size} video${g.byVideo.size === 1 ? '' : 's'} · ${clock(g.seconds)} in all`),
      g.missing ? h('span', { class: 'phpmv-muted', title: 'Their video isn’t in the library, has no script, or won’t play here' }, ` · ${g.missing} left out`) : null),
    usable.length ? strip : null,
    advice ? h('div', { class: `phpmv-advice phpmv-${advice.level}` }, advice.text) : null,
    h('p', { class: 'phpmv-hint' }, 'Each clip lends only its own stretch. Short clips make short cuts, and with few of them each comes back now and then.')))
  return g.usable
}
