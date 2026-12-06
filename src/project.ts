import type { Caption } from './captions'
import type { Transitions } from './fx'
import type { Cut } from './planner'
import type { PoolFilter } from './pool'
import type { Frame } from './render'
import type { Pace, Rules } from './rules'
import type { BeatSource } from './scriptBeats'
import type { Parts, Pin, Zone } from './steer'
import { readCaptions } from './captions'
import { FX_PRESETS, readTransitions } from './fx'
import { inTurn } from './lanes'
import { MAX_CLIP } from './mix'
import { NO_FILTER } from './pool'
import { PRESETS, presetOf, readRules } from './rules'
import { NO_PARTS, readDensity, readParts, readPins, readZones } from './steer'

/**
 * The setup form's values, and saved projects: a cut list with what made it
 * (settings, seed, the song or PMV), so a good PMV can be played again.
 * Everything read back from storage is checked, field by field: a project
 * saved by another version, or damaged, loads what it can or nothing.
 */

export type Mode = 'make' | 'revideo'
/** What the device plays: 'auto' is the music's script (Make) or the PMV's own (Re-video); 'clips' follows the clips. */
export type DeviceSource = 'auto' | 'clips'

export interface Settings {
  mode: Mode
  pool: PoolFilter
  /** The cut rules' preset, or 'custom': always what `rules` are (presetOf). */
  pace: Pace
  rules: Rules
  /** Transitions at the cuts. */
  fx: Transitions
  device: DeviceSource
  /** Re-video: where the beats come from. */
  beats: BeatSource
  /** Re-video: strokes travelling less than this share of the range (0–0.6) aren't beats. */
  skip: number
  /** Crop clips to fill the frame, or show them whole. */
  fill: boolean
  /** The picture's shape: landscape (16:9) or portrait (9:16), on the page and in an export. */
  frame: Frame
  /** Slow camera moves on long shots (Ken Burns), and how far they go (0–1). */
  camera: { on: boolean, strength: number }
  /** Make: device strokes per beat (the music script's rate), held under the speed ceiling. */
  spb: 0.5 | 1 | 2
  /** The beat grid as found, or at half or double (for a song heard an octave off). */
  tempo: 0.5 | 1 | 2
  /** The clip on screen's own sound under the music, 0–2 (up to 200%); 0 (off) by default. */
  clipSound: number
  /** Even out the clips' sound: each clip brought towards one loudness, measured over the stretches the PMV uses (loudness.ts). */
  evenClips: boolean
  /** Make, the device on the music: now and then two quick strokes in the time of one, and some short ones, 0–1. */
  vary: number
  /** Make, the device on the music: its strokes' depth and where they start; null is as playhound's Motion settings have it. */
  depth: StrokeDepth | null
  /** Cuts: fewer (−2, four times as long) to more (2, a quarter as long) than the pace sets them (steer.ts). */
  density: number
  /** The song's parts (drops, builds, breakdowns, the rest): busier or calmer cuts, and which clips, in each. */
  parts: Parts
}

/** How deep the music's strokes go, as playhound's music motion sets it. */
export interface StrokeDepth {
  /** The shallowest (the quietest passages) and the deepest, 0–1. */
  min: number
  max: number
  /** Depth follows the loudness; off, every stroke at `max`. */
  follows: boolean
  /** Strokes around the centre, or each from the bottom up. */
  anchor: 'centre' | 'bottom'
}

/** playhound's own defaults, where "set here" starts from. */
export const DEFAULT_DEPTH: StrokeDepth = { min: 0.35, max: 0.95, follows: true, anchor: 'centre' }

export function readDepth(x: unknown): StrokeDepth | null {
  if (!isObj(x))
    return null
  const d = DEFAULT_DEPTH
  const max = Math.max(0.05, Math.min(1, num(x.max, d.max)))
  return {
    min: Math.max(0, Math.min(max, num(x.min, d.min))),
    max,
    follows: typeof x.follows === 'boolean' ? x.follows : d.follows,
    anchor: oneOf(x.anchor, ['centre', 'bottom'] as const, d.anchor),
  }
}

export const DEFAULT_SETTINGS: Settings = {
  mode: 'make',
  pool: NO_FILTER,
  pace: 'normal',
  rules: PRESETS.normal,
  fx: FX_PRESETS.none,
  device: 'auto',
  beats: 'auto',
  skip: 0,
  fill: true,
  frame: 'landscape',
  camera: { on: false, strength: 0.5 },
  spb: 1,
  tempo: 1,
  clipSound: 0,
  evenClips: false,
  vary: 0,
  depth: null,
  density: 0,
  parts: NO_PARTS,
}

export interface Project {
  v: 1
  id: string
  name: string
  /** ms since epoch. */
  savedAt: number
  settings: Settings
  seed: number
  /** Make: the song file, to ask for again by name. */
  song: { name: string, size: number } | null
  /** Re-video: the PMV's library id. */
  pmv: string | null
  /** Seconds. */
  duration: number
  /** The plan: a clip piece per cut, and per deck run in flash cuts. Locks and swaps act on these. */
  shots: Cut[]
  /** The cuts as shown, each with its deck. */
  cuts: Cut[]
  /** Words on the beats. */
  captions: Caption[]
  /** Stretches painted on the timeline, each with its own rule (steer.ts). */
  zones: Zone[]
  /** Pieces pinned to open every drop, build or breakdown. */
  pins: Pin[]
}

/** Projects kept; the oldest go past this. */
export const MAX_PROJECTS = 40

const isObj = (x: unknown): x is Record<string, unknown> => typeof x === 'object' && x !== null && !Array.isArray(x)
const num = (x: unknown, d: number) => (typeof x === 'number' && Number.isFinite(x) ? x : d)
const str = (x: unknown, d: string) => (typeof x === 'string' ? x : d)
const oneOf = <T extends string>(x: unknown, list: readonly T[], d: T): T => (list.includes(x as T) ? (x as T) : d)

export function readPool(x: unknown): PoolFilter {
  const o = isObj(x) ? x : {}
  return {
    tags: Array.isArray(o.tags) ? o.tags.filter((t): t is string => typeof t === 'string').map(t => t.toLowerCase()) : [],
    tagMode: oneOf(o.tagMode, ['any', 'all'] as const, 'any'),
    playlist: str(o.playlist, ''),
    folder: str(o.folder, ''),
    starred: o.starred === true,
    shape: oneOf(o.shape, ['any', 'landscape', 'portrait'] as const, 'any'),
    source: oneOf(o.source, ['library', 'clips'] as const, 'library'),
    clipList: str(o.clipList, ''),
    useAll: o.useAll === true,
  }
}

export function readSettings(x: unknown): Settings {
  const o = isObj(x) ? x : {}
  const d = DEFAULT_SETTINGS
  // 0.1.0 saved a pace (calm, normal, frantic) and a nudge; now rules carry both.
  const oldPace = oneOf(o.pace, ['calm', 'normal', 'frantic', 'kick', 'beat', 'beat2'] as const, 'normal')
  let rules = readRules(o.rules, PRESETS[oldPace])
  if (!isObj(o.rules) && typeof o.nudge === 'number')
    rules = readRules({ ...rules, nudge: o.nudge })
  return {
    mode: oneOf(o.mode, ['make', 'revideo'] as const, d.mode),
    pool: readPool(o.pool),
    pace: presetOf(rules),
    rules,
    fx: readTransitions(o.fx),
    device: oneOf(o.device, ['auto', 'clips'] as const, d.device),
    beats: oneOf(o.beats, ['auto', 'audio', 'script'] as const, d.beats),
    skip: Math.max(0, Math.min(0.6, num(o.skip, d.skip))),
    fill: typeof o.fill === 'boolean' ? o.fill : d.fill,
    frame: oneOf(o.frame, ['landscape', 'portrait'] as const, d.frame),
    camera: {
      on: isObj(o.camera) && typeof o.camera.on === 'boolean' ? o.camera.on : d.camera.on,
      strength: Math.round(Math.max(0, Math.min(1, num(isObj(o.camera) ? o.camera.strength : undefined, d.camera.strength))) * 100) / 100,
    },
    spb: o.spb === 0.5 || o.spb === 2 ? o.spb : 1,
    tempo: o.tempo === 0.5 || o.tempo === 2 ? o.tempo : 1,
    clipSound: Math.round(Math.max(0, Math.min(MAX_CLIP, num(o.clipSound, d.clipSound))) * 100) / 100,
    evenClips: o.evenClips === true,
    vary: Math.round(Math.max(0, Math.min(1, num(o.vary, d.vary))) * 100) / 100,
    depth: readDepth(o.depth),
    density: readDensity(o.density),
    parts: readParts(o.parts),
  }
}

function readCut(x: unknown): Cut | null {
  if (!isObj(x))
    return null
  const start = num(x.start, Number.NaN)
  const end = num(x.end, Number.NaN)
  const from = num(x.from, Number.NaN)
  const rate = num(x.rate, Number.NaN)
  if (typeof x.video !== 'string' || !x.video || !(end > start) || !(start >= 0) || !(from >= 0) || !(rate > 0.2 && rate < 5))
    return null
  return {
    start,
    end,
    video: x.video,
    from,
    rate,
    ...(x.locked === true ? { locked: true } : {}),
    ...(Number.isInteger(x.lane) && (x.lane as number) >= 0 && (x.lane as number) < 4 ? { lane: x.lane as number } : {}),
    ...(Number.isInteger(x.shot) && (x.shot as number) >= 0 ? { shot: x.shot as number } : {}),
    ...(x.why === 'bar' || x.why === 'beat' || x.why === 'drop' || x.why === 'held' ? { why: x.why } : {}),
    ...(x.onStroke === true ? { onStroke: true } : {}),
    ...(x.again === true ? { again: true } : {}),
    bars: num(x.bars, 0),
    ratio: num(x.ratio, 0),
    spm: num(x.spm, 0),
    error: num(x.error, 0),
  }
}

export function parseProject(x: unknown): Project | null {
  if (!isObj(x) || x.v !== 1 || typeof x.id !== 'string')
    return null
  const read = (list: unknown) => (Array.isArray(list) ? list.map(readCut).filter((c): c is Cut => !!c).sort((a, b) => a.start - b.start) : [])
  let cuts = read(x.cuts)
  if (!cuts.length)
    return null
  let shots = read(x.shots)
  // Saved before decks: each cut is its own shot, the decks in turn.
  if (!shots.length || cuts.some(c => c.lane === undefined || c.shot === undefined || c.shot >= shots.length)) {
    shots = cuts.map(({ lane: _l, shot: _s, ...c }) => c)
    cuts = inTurn(shots)
  }
  const song = isObj(x.song) && typeof x.song.name === 'string' ? { name: x.song.name, size: num(x.song.size, 0) } : null
  const pmv = typeof x.pmv === 'string' && x.pmv ? x.pmv : null
  if (!song && !pmv)
    return null
  return {
    v: 1,
    id: x.id,
    name: str(x.name, 'Untitled').slice(0, 120) || 'Untitled',
    savedAt: num(x.savedAt, 0),
    settings: readSettings(x.settings),
    seed: Math.floor(num(x.seed, 1)),
    song,
    pmv,
    duration: num(x.duration, cuts[cuts.length - 1].end),
    shots,
    cuts,
    captions: readCaptions(x.captions),
    zones: readZones(x.zones),
    pins: readPins(x.pins),
  }
}

export function parseProjects(x: unknown): Project[] {
  return Array.isArray(x) ? x.map(parseProject).filter((p): p is Project => !!p) : []
}

/** Put a project in the list (replacing one with its id), newest first, within MAX_PROJECTS. */
export function upsert(list: readonly Project[], p: Project): Project[] {
  return [p, ...list.filter(q => q.id !== p.id)].sort((a, b) => b.savedAt - a.savedAt).slice(0, MAX_PROJECTS)
}

/**
 * What makes a project what it is, as one string: its settings, its seed and
 * its planned cuts. Unsaved changes show when it differs from the saved one.
 */
export function projectSignature(settings: Settings, seed: number, shots: readonly Cut[], captions: readonly Caption[] = [], zones: readonly Zone[] = [], pins: readonly Pin[] = []): string {
  return JSON.stringify([settings, seed, shots.map(c => [c.video, c.start.toFixed(2), c.from.toFixed(2), c.rate.toFixed(3), c.lane ?? -1, c.panel ?? -1, c.locked ? 1 : 0]), captions, zones, pins])
}
