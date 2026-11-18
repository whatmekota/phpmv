import type { Project } from './project'
import type { PluginAchievement, PluginContext } from './types'

/**
 * phpmv's own achievements (plugin API 7), in Stats → Achievements under
 * its name: making PMVs, re-videoing one, playing one through and keeping
 * one. Worked out from a few counts kept in the plugin's storage; projects
 * saved before 0.7.0 count as made and kept.
 */
export const ACHIEVEMENTS: PluginAchievement[] = [
  { id: 'first-pmv', title: 'First cut', description: 'Make your first PMV', icon: '🎬', tier: 1 },
  { id: 'made-10', title: 'Mixtape', description: 'Make 10 PMVs, each to a different song', icon: '🎶', target: 10, tier: 2 },
  { id: 'made-25', title: 'Resident DJ', description: 'Make 25 PMVs, each to a different song', icon: '🎧', target: 25, tier: 3 },
  { id: 'revideo', title: 'Second take', description: 'Re-video a PMV with your own clips', icon: '🔁', tier: 1 },
  { id: 'full-play', title: 'All the way', description: 'Play a PMV to the end with your device following', icon: '🏁', tier: 2 },
  { id: 'keeper', title: 'A keeper', description: 'Save a PMV as a project', icon: '💾', tier: 1 },
]

/** The counts kept for them. */
export interface Feats {
  /** PMVs made, each once: madeKey's. */
  made: string[]
  /** PMVs played to the end with the device following. */
  fullPlays: number
  /** Projects saved. */
  saved: number
}

export const emptyFeats = (): Feats => ({ made: [], fullPlays: 0, saved: 0 })

/** Which PMV a plan is, for counting each once: the song (Make) or the PMV re-videoed. */
export function madeKey(p: { song: { name: string, size: number } | null, pmv: string | null }, mode: 'make' | 'revideo'): string | null {
  if (mode === 'revideo')
    return p.pmv ? `pmv:${p.pmv}` : null
  return p.song ? `song:${p.song.name}:${p.song.size}` : null
}

/** A stored value read back as feats, with what saved projects say (made before 0.7.0 counted nothing). */
export function readFeats(raw: unknown, projects: readonly Project[] = []): Feats {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>
  const count = (v: unknown) => (Number.isFinite(v) && (v as number) > 0 ? Math.floor(v as number) : 0)
  const made = Array.isArray(r.made) ? r.made.filter((k): k is string => typeof k === 'string') : []
  for (const p of projects) {
    const k = madeKey(p, p.settings.mode)
    if (k)
      made.push(k)
  }
  return { made: [...new Set(made)], fullPlays: count(r.fullPlays), saved: Math.max(count(r.saved), projects.length) }
}

const targetOf = new Map(ACHIEVEMENTS.filter(a => a.target).map(a => [a.id, a.target!]))

/** The count for each counted achievement (at most its target), and the others that are earned. */
export function standing(f: Feats): { progress: Record<string, number>, earned: string[] } {
  const counts: Record<string, number> = {
    'made-10': f.made.length,
    'made-25': f.made.length,
  }
  const progress: Record<string, number> = {}
  for (const [id, n] of Object.entries(counts))
    progress[id] = Math.min(n, targetOf.get(id) ?? n)
  const done: Record<string, boolean> = {
    'first-pmv': f.made.length > 0,
    'revideo': f.made.some(k => k.startsWith('pmv:')),
    'full-play': f.fullPlays > 0,
    'keeper': f.saved > 0,
  }
  return { progress, earned: Object.keys(done).filter(id => done[id]) }
}

/**
 * How much of a PMV was heard while the device followed: the song's time
 * moving forward a little at a time (a seek or a stall doesn't count), so
 * playing it at another speed counts the same.
 */
export function createPlayWatch() {
  let heard = 0
  let last: number | null = null
  return {
    /** Where the song is now, and whether it plays and the device follows. */
    tick(time: number, counting: boolean) {
      if (counting && last !== null) {
        const d = time - last
        if (d > 0 && d < 2)
          heard += d
      }
      last = counting ? time : null
    },
    /** Seconds heard so far. */
    heard: () => heard,
    reset() {
      heard = 0
      last = null
    },
  }
}

/** A PMV counts as played to the end when this much of it was heard. */
export const FULL_PLAY = 0.8

/**
 * Declares the achievements, and sync() hands over only what changed since
 * it last did. A failure is logged, never thrown: achievements must not get
 * in the way of a PMV.
 */
export function createTrophies(api: PluginContext['achievements'] | undefined, log: (...args: unknown[]) => void = () => {}) {
  if (!api)
    return { sync: (_f: Feats) => {} }
  try {
    api.define(ACHIEVEMENTS)
  }
  catch (err) {
    log('declaring the achievements failed', err)
  }
  const sent = new Map<string, number>()
  return {
    sync(f: Feats) {
      const now = standing(f)
      try {
        for (const [id, n] of Object.entries(now.progress)) {
          if (sent.get(id) !== n) {
            sent.set(id, n)
            api.progress(id, n)
          }
        }
        for (const id of now.earned) {
          if (!sent.has(id)) {
            sent.set(id, 1)
            api.unlock(id)
          }
        }
      }
      catch (err) {
        log('updating the achievements failed', err)
      }
    },
  }
}
