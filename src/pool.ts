import type { LibraryVideo } from './types'

/** Which library videos make up the clip pool. */
export interface PoolFilter {
  /** Lower-case tags; empty for no tag filter. */
  tags: string[]
  /** A video needs any of the tags, or all of them. */
  tagMode: 'any' | 'all'
  /** A playlist's name, or '' for any. */
  playlist: string
  /** A folder (as in the video's path, "Videos/sub"), or '' for anywhere. Subfolders count. */
  folder: string
  starred: boolean
  /** The picture's shape. A video whose size isn't known yet is let through (see `needsSize`). */
  shape: 'any' | 'landscape' | 'portrait'
  /**
   * Where the clips come from: the library's scripted videos (by the filters
   * above), or the user's saved clips (playhound 2.3.2), each lending only
   * its stretch (clipPool.ts).
   */
  source: 'library' | 'clips'
  /** Your clips: one clip list's id, or '' for every clip. */
  clipList: string
  /**
   * Use every video (with your clips, every clip) at least once, as far as
   * the song has cuts for them, even one that fits the music badly or has no
   * steady action (planner.useEvery). Off by default.
   */
  useAll: boolean
}

export const NO_FILTER: PoolFilter = { tags: [], tagMode: 'any', playlist: '', folder: '', starred: false, shape: 'any', source: 'library', clipList: '', useAll: false }

/** Tags as typed: comma separated, any case. */
export function parseTags(text: string): string[] {
  return [...new Set(text.split(',').map(t => t.trim().toLowerCase()).filter(Boolean))]
}

/** The folder part of a library path ("Videos/sub/clip.mp4" → "Videos/sub"). */
export function folderOf(path: string): string {
  const p = path.replace(/\\/g, '/')
  const i = p.lastIndexOf('/')
  return i > 0 ? p.slice(0, i) : ''
}

/** Every folder that holds a scripted video, with its parents, sorted. */
export function folders(videos: readonly LibraryVideo[]): string[] {
  const set = new Set<string>()
  for (const v of videos) {
    if (!v.hasScript)
      continue
    let f = folderOf(v.path)
    while (f) {
      set.add(f)
      f = folderOf(f)
    }
  }
  return [...set].sort((a, b) => a.localeCompare(b))
}

export function inFolder(path: string, folder: string): boolean {
  if (!folder)
    return true
  const f = folderOf(path)
  return f === folder || f.startsWith(`${folder}/`)
}

function shapeOk(v: LibraryVideo, shape: PoolFilter['shape']): boolean {
  if (shape === 'any' || !v.width || !v.height)
    return true
  return shape === 'portrait' ? v.height > v.width : v.width >= v.height
}

/** The scripted videos the filter lets through, minus `exclude` (the PMV being re-videoed, unplayable ones). */
export function filterPool(videos: readonly LibraryVideo[], f: PoolFilter, exclude: ReadonlySet<string> = new Set()): LibraryVideo[] {
  return videos.filter((v) => {
    if (!v.hasScript || exclude.has(v.id))
      return false
    if (f.starred && !v.starred)
      return false
    if (f.playlist && !v.playlists.includes(f.playlist))
      return false
    if (!inFolder(v.path, f.folder))
      return false
    if (f.tags.length) {
      const has = (t: string) => v.tags.includes(t)
      if (f.tagMode === 'all' ? !f.tags.every(has) : !f.tags.some(has))
        return false
    }
    return shapeOk(v, f.shape)
  })
}

/** Videos whose shape the filter needs but the library doesn't know yet. */
export function needsSize(videos: readonly LibraryVideo[], f: PoolFilter): LibraryVideo[] {
  return f.shape === 'any' ? [] : videos.filter(v => !v.width || !v.height)
}

/** Likely PMVs first (for picking one to re-video): "pmv" in the title or tags. */
export function looksLikePmv(v: LibraryVideo): boolean {
  return /\bpmv\b|\bhmv\b|cock ?hero|\bcompilation\b/i.test(v.title) || v.tags.some(t => /pmv|hmv|cock ?hero|compilation/.test(t))
}
