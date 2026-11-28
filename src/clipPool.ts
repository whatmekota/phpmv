import type { ClipProfile } from './strokes'
import type { LibraryClip, LibraryClipList, LibraryVideo } from './types'
import { chainEnds, runsOf } from './strokes'

/**
 * A pool made of the user's clips (playhound 2.3.2, plugin API 9): stretches
 * of library videos saved from the player's A–B loop, all of them or one
 * clip list. Each clip lends only its stretch: a video's profile keeps the
 * strokes inside its clips' stretches (overlapping ones joined), the steady
 * runs are found again within them, and a piece never runs out of the
 * stretch it starts in (strokes.roomOf). Pure.
 */

export interface Stretch { start: number, end: number }

/** Two stretches this close are one (the same scene saved twice, or end to end). */
const JOIN_S = 0.05

/** Stretches sorted, held to [0, duration], those that overlap or touch joined; slivers dropped. */
export function mergeStretches(list: readonly Stretch[], duration: number): Stretch[] {
  const d = duration > 0 ? duration : Number.POSITIVE_INFINITY
  const clean = list
    .map(s => ({ start: Math.max(0, Math.min(s.start, s.end)), end: Math.min(d, Math.max(s.start, s.end)) }))
    .filter(s => Number.isFinite(s.start) && Number.isFinite(s.end) && s.end - s.start >= 0.2)
    .sort((a, b) => a.start - b.start)
  const out: Stretch[] = []
  for (const s of clean) {
    const last = out[out.length - 1]
    if (last && s.start <= last.end + JOIN_S)
      last.end = Math.max(last.end, s.end)
    else
      out.push({ ...s })
  }
  return out
}

/** A stroke this close past a stretch's edge still counts as inside (scripts and A–B marks are rounded). */
const EDGE_S = 0.03

/**
 * A video's profile cut down to its clips' stretches: only the strokes
 * inside one, runs and chains found again among them (a run of 2 strokes
 * counts: a short clip is still worth a short cut), and which stretch each
 * stroke is in. Its script's points stay whole (match cuts read them).
 */
export function boundProfile(p: ClipProfile, stretches: readonly Stretch[]): ClipProfile {
  const windows = mergeStretches(stretches, p.duration)
  const strokes: ClipProfile['strokes'] = []
  const winOf: number[] = []
  let w = 0
  for (const s of p.strokes) {
    while (w < windows.length && windows[w].end + EDGE_S < s.end)
      w++
    if (w >= windows.length)
      break
    if (s.start >= windows[w].start - EDGE_S && s.end <= windows[w].end + EDGE_S) {
      strokes.push(s)
      winOf.push(w)
    }
  }
  const runs = runsOf(strokes, { minStrokes: 2 })
  // A chain never crosses from one stretch into the next, even where two touch.
  const chainEnd = chainEnds(strokes)
  for (let i = strokes.length - 1; i >= 0; i--) {
    // chainEnd[i] > i: it runs on into the next stroke (that one's own end is already redone).
    const linked = chainEnd[i] > i && winOf[i + 1] === winOf[i]
    chainEnd[i] = linked ? chainEnd[i + 1] : i
  }
  const split = runs.flatMap((r) => {
    const out: typeof runs = []
    let from = r.from
    for (let k = r.from + 1; k <= r.to + 1; k++) {
      if (k > r.to || winOf[k] !== winOf[from]) {
        if (k - from >= 2)
          out.push(from === r.from && k - 1 === r.to ? r : { ...r, from, to: k - 1, start: strokes[from].start, end: strokes[k - 1].end })
        from = k
      }
    }
    return out
  })
  return { ...p, strokes, runs: split, chainEnd, windows, winOf }
}

/** The clips a pool takes: one list's, in its order, or every clip. Null when that list is gone. */
export function pickClips(clips: readonly LibraryClip[], lists: readonly LibraryClipList[], listId: string): LibraryClip[] | null {
  if (!listId)
    return [...clips]
  const list = lists.find(l => l.id === listId)
  if (!list)
    return null
  const byId = new Map(clips.map(c => [c.id, c]))
  return list.clipIds.map(id => byId.get(id)).filter((c): c is LibraryClip => !!c)
}

export interface ClipGroups {
  /** The stretches of each scripted library video, by its id. */
  byVideo: Map<string, Stretch[]>
  /** Clips whose video is in the library with a script. */
  usable: number
  /** Clips left out: their video isn't in the library, has no script, or won't play here. */
  missing: number
  /** Seconds of video the usable clips cover, overlaps counted once. */
  seconds: number
  /** The usable clips' lengths, seconds. */
  lengths: number[]
}

/** The clips by the library video they're stretches of, with what was left out. */
export function groupClips(clips: readonly LibraryClip[], videos: readonly LibraryVideo[], exclude: ReadonlySet<string> = new Set()): ClipGroups {
  const lib = new Map(videos.map(v => [v.id, v]))
  const byVideo = new Map<string, Stretch[]>()
  const lengths: number[] = []
  let missing = 0
  for (const c of clips) {
    const v = lib.get(c.videoId)
    if (!v || !v.hasScript || exclude.has(v.id) || !(c.end > c.start)) {
      missing++
      continue
    }
    const list = byVideo.get(v.id) ?? []
    list.push({ start: c.start, end: c.end })
    byVideo.set(v.id, list)
    lengths.push(c.end - c.start)
  }
  let seconds = 0
  for (const [id, list] of byVideo) {
    for (const s of mergeStretches(list, lib.get(id)?.durationS ?? 0))
      seconds += s.end - s.start
  }
  return { byVideo, usable: lengths.length, missing, seconds, lengths }
}

/**
 * The longest a cut should be with these clip lengths (seconds), or null
 * when the clips are long enough for any cut: a length that at least a
 * third of the clips (and 3, when there are that many) can cover at the
 * fastest the speed nudge plays them. Longer cuts would leave only a few
 * clips to fill them, over and over.
 */
export function clipCap(lengths: readonly number[], nudge: number, longest = 9): number | null {
  const sorted = lengths.filter(x => x > 0).sort((a, b) => b - a)
  if (!sorted.length)
    return null
  const k = Math.min(sorted.length - 1, Math.max(2, Math.floor(sorted.length / 3)))
  const reach = sorted[k] / (1 + Math.max(0, nudge)) - 0.15
  return reach >= longest ? null : Math.max(0.35, reach)
}

/** A word on a clips pool for a song this long: null when it's fine. */
export function clipAdvice(g: Pick<ClipGroups, 'usable' | 'seconds' | 'lengths'>, songS: number): { level: 'error' | 'warn', text: string } | null {
  if (!g.usable)
    return { level: 'error', text: 'None of these clips can be used: their videos need a script, in the library.' }
  if (g.usable < 3)
    return { level: 'warn', text: `Only ${g.usable} clip${g.usable === 1 ? '' : 's'}: the same ones will keep coming back.` }
  if (songS > 0 && g.seconds < songS) {
    const times = Math.max(2, Math.round(songS / Math.max(1, g.seconds)))
    return { level: 'warn', text: `Your clips add up to ${clock(g.seconds)} for a ${clock(songS)} song: each bit will be shown about ${times} times. More clips, or longer ones, give more variety.` }
  }
  const short = g.lengths.filter(x => x < 2).length
  if (short * 2 > g.lengths.length)
    return { level: 'warn', text: 'Most of these clips are under 2 s, so the cuts will be short too.' }
  return null
}

function clock(s: number): string {
  const t = Math.max(0, Math.round(s))
  return `${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}`
}
