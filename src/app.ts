import type { Feats } from './achievements'
import type { Slot } from './cuts'
import type { Player } from './player'
import type { Cut, Planned } from './planner'
import type { Project, Settings } from './project'
import type { Action, ClipProfile } from './strokes'
import type { Target } from './targets'
import type { Prefs } from './taste'
import type { Caption } from './captions'
import type { ExternalCommand, ExternalPlayback, LibraryClip, LibraryClipList, LibraryScript, LibraryVideo, MediaHandle, MusicAnalysis, PluginContext } from './types'
import type { PartSpan, Pin, Zone } from './steer'
import type { BeatHit, Cue, FxPlay } from './fx'
import type { ExportRun } from './exporter'
import type { ExportFormat, ExportFps, ExportSize } from './render'
import { createPlayWatch, createTrophies, emptyFeats, FULL_PLAY, madeKey, readFeats } from './achievements'
import { downbeats, laneRunSlots, panelsFor, placeCuts, refineCuts, splitSlots } from './cuts'
import { leftNotice, songFacts } from './facts'
import { buildUps, clipRamp, speedRamp } from './ramps'
import { addPref, intensityTargets, NO_PREFS, readPrefs, speedRange, tasteSlack } from './taste'
import { CAPTION_DEFAULTS, captionEnd, captionsOnDrops, dropIfEmpty } from './captions'
import { createUndo } from './undo'
import { scaleTempo, strokeBand, strokeRate } from './tempo'
import { beatFx, beatHits, scheduleFx } from './fx'
import { assignLanes } from './lanes'
import { createPlayer } from './player'
import { startExport } from './exporter'
import type { ClipLevel } from './mix'
import { clipLevel, heardAt, MAX_CLIP, readClipLevels } from './mix'
import type { Measured } from './loudness'
import { combineLoudness, evenGain, MEASURE_MAX_S, readMeasured, stretchKey, trimMeasured } from './loudness'
import { createMeter } from './meter'
import { varyActions } from './vary'
import { fileBase, pickFormat, shiftActions } from './render'
import { planFull, repick, sourceSpan } from './planner'
import { filterPool, needsSize } from './pool'
import { boundProfile, clipCap, groupClips, pickClips } from './clipPool'
import { beatSteer, partAround, partSpans, pinSlots, readZones, slotPools } from './steer'
import { DEFAULT_SETTINGS, parseProjects, projectSignature, readSettings, upsert } from './project'
import { PRESETS } from './rules'
import { newSeed, rng } from './rng'
import { clock } from './schedule'
import { analysisFromScript, beatStrokes, chooseBeats } from './scriptBeats'
import { funscript, stitch } from './stitch'
import type { Stroke } from './strokes'
import { cleanActions, firstStrokeFrom, median, profileClip, profileFromStrokes, strokesOf } from './strokes'
import { targetsFor } from './targets'

/**
 * Everything phpmv knows and does, without the page: the song or PMV and
 * its beats, the clip pool, the plan, the player, and playhound following
 * it. It lives as long as the plugin is on, so leaving the page and coming
 * back keeps the plan; leaving it stops playback (the picture lives on the
 * page).
 */

/** At most this many clips are read for one plan; a bigger pool is sampled (by the seed). */
export const MAX_POOL = 400
/** Clips remembered as unplayable (HLS, broken). */
const MAX_UNPLAYABLE = 500
/** Clip stretches whose loudness is kept (evening out), the newest. */
const MAX_MEASURED = 4000
/** What playhound calls where the PMV plays: "Playing in PMV maker". */
const LABEL = 'PMV maker'

/** The video export, from its start until its file is saved or put away. */
export interface ExportState {
  phase: 'opening' | 'recording' | 'finishing' | 'done' | 'failed'
  size: ExportSize
  fps: ExportFps
  format: ExportFormat
  /** Song seconds recorded, of `duration`. */
  time: number
  duration: number
  /** The files' name, without the extension. */
  name: string
  /** Done: the file's size in bytes, seconds where a clip came late, clips left out (titles). */
  bytes?: number
  lateS?: number
  skipped?: string[]
  /** Whether there is a device script to save beside it. */
  hasScript: boolean
  savedVideo?: boolean
  savedScript?: boolean
  error?: string
  /** Fast (drawn frame by frame) or in real time; how many times faster than real time; why real time; what it's doing while opening. */
  mode?: 'fast' | 'realtime' | null
  speed?: number
  why?: string
  step?: string
  /** Done: how long it took, seconds. */
  took?: number
}

export interface Busy {
  text: string
  /** 0–1, or null when it can't say. */
  progress: number | null
}

export interface AppState {
  settings: Settings
  /** Make: the song picked (just its name and size while a project waits for it). */
  song: { name: string, size: number } | null
  songLoaded: boolean
  /** Re-video: the PMV's library id. */
  pmv: string | null
  analysis: MusicAnalysis | null
  /** Where the beats came from. */
  beatsFrom: 'audio' | 'script' | null
  /** The plan: what locks and swaps act on (see Project.shots). */
  shots: Cut[]
  /** The cuts as shown, each with its deck. */
  cuts: Cut[]
  /** Words on the beats. */
  captions: Caption[]
  seed: number
  /** The planned cut (shot) picked in the timeline, or -1. */
  selected: number
  busy: Busy | null
  /** The open project, if any. */
  project: { id: string, name: string } | null
  following: boolean
  /** Clips in the pool at the last plan, and how many of them had usable action. */
  poolSize: number
  poolUsable: number
  export: ExportState | null
  /** Evening out the clips' sound: measuring the stretches not measured yet, this many of so many. */
  evening: { done: number, total: number } | null
  /** Stretches painted on the timeline, each with its rule (steer.ts): kept with the plan, like captions. */
  zones: Zone[]
  /** Pieces pinned to open every drop, build or breakdown. */
  pins: Pin[]
  /** A clips pool at the last plan: the longest a cut could be for its clips' lengths, or null. */
  clipCapS: number | null
}

export type App = ReturnType<typeof createApp>

/** The beat period around t, seconds (the median spacing of the beats nearby). */
function localBeat(a: MusicAnalysis, t: number): number {
  const b = a.beats
  let i = b.findIndex(x => x >= t)
  if (i < 0)
    i = b.length - 1
  const d: number[] = []
  for (let k = Math.max(1, i - 4); k <= Math.min(b.length - 1, i + 4); k++)
    d.push(b[k] - b[k - 1])
  return d.length ? median(d) : a.bpm > 0 ? 60 / a.bpm : 0.5
}

/** Run `fn` over `items`, `n` at a time. */
async function eachLimit<T>(items: readonly T[], n: number, fn: (item: T) => Promise<void>, progress?: (done: number) => void): Promise<void> {
  let next = 0
  let done = 0
  async function worker() {
    while (next < items.length) {
      const item = items[next++]
      try {
        await fn(item)
      }
      catch {}
      progress?.(++done)
    }
  }
  await Promise.all(Array.from({ length: Math.min(n, items.length) }, worker))
}

/** The stroke axis of a video's scripts: L0, not an alternate take. */
function strokeAxis(scripts: readonly LibraryScript[] | null): Action[] | null {
  if (!scripts?.length)
    return null
  const main = scripts.find(s => s.axis === 'L0' && !s.alt) ?? scripts.find(s => s.axis === 'L0')
  return main ? cleanActions(main.actions) : null
}

export function createApp(ctx: PluginContext) {
  const st: AppState = {
    settings: DEFAULT_SETTINGS,
    song: null,
    songLoaded: false,
    pmv: null,
    analysis: null,
    beatsFrom: null,
    shots: [],
    cuts: [],
    captions: [],
    seed: newSeed(),
    selected: -1,
    busy: null,
    project: null,
    following: false,
    poolSize: 0,
    poolUsable: 0,
    export: null,
    evening: null,
    zones: [],
    pins: [],
    clipCapS: null,
  }
  const listeners = new Set<() => void>()
  const changed = () => {
    for (const fn of listeners)
      fn()
  }

  let songFile: File | null = null
  let songUrl: string | null = null
  let pmvHandle: MediaHandle | null = null
  let pmvActions: Action[] | null = null
  /** What the analysis was made from, so it's redone only when that changes. */
  let analysisKey = ''
  /** The analysis as found; st.analysis is it at the chosen beat detection (half, double). */
  let rawAnalysis: MusicAnalysis | null = null
  function applyTempo() {
    const t = st.settings.tempo
    // Re-video on its script's beats: those are read at a beat level already.
    st.analysis = rawAnalysis && t !== 1 && (st.settings.mode === 'make' || st.beatsFrom === 'audio') ? scaleTempo(rawAnalysis, t) : rawAnalysis
  }
  let musicKey = ''
  let musicActions: Action[] | null = null
  /** The strokes that script is made of, when playhound hands them over (music.plan, API 5); else read off the script. */
  let musicStrokes: Stroke[] | null = null
  /** The cuts' places as shown, and the planner's slots (the cuts outside flash parts, and the decks' runs in them). */
  let display: Slot[] = []
  let slots: Slot[] = []
  let targets: Target[] = []
  let clips: ClipProfile[] = []
  /** Each slot's own pool (a part's or a painted stretch's tags, a pin), by slot index (steer.ts). */
  let pools: (readonly ClipProfile[] | null)[] = []
  /** Use every video, at the last pool read: videos whose script couldn't be read, and how many a pool over MAX_POOL left out. */
  let unread: string[] = []
  let sampledOut = 0
  /** The song's drops, builds and breakdowns, at the last plan. */
  let spans: PartSpan[] = []
  /** Where the device's strokes bottom out (song seconds), at the last plan: drawn on the timeline zoomed in. */
  let bottoms: number[] = []
  let library: LibraryVideo[] | null = null
  const sizes = new Map<string, { width: number | null, height: number | null }>()
  const profiles = new Map<string, ClipProfile | null>()
  /** Stroke scripts of the clips in the plan, for "follow the clips". */
  const clipActions = new Map<string, Action[]>()
  const unplayable = new Set<string>()
  const repicks = new Map<number, number>()
  let ext: ExternalPlayback | null = null
  let extTimer: ReturnType<typeof setInterval> | undefined
  /** Bumped by anything that makes a running plan stale. */
  let generation = 0
  /** What the open project was when last saved or opened (projectSignature). */
  let savedSig: string | null = null
  /** The pool's stroke speed range (taste.speedRange), for clip intensity. */
  let range = { lo: Math.log(150), hi: Math.log(900) }
  /** Average colours of clips (match cuts), by library id; null when unreadable. */
  const colors = new Map<string, number[] | null>()
  /** Fingerprints by library id (likes and bans are kept by them). */
  const fps = new Map<string, string>()
  let prefs: Prefs = NO_PREFS
  /** Each clip's own sound (its volume, muted), by fingerprint like the likes and bans. */
  let levels: Record<string, ClipLevel> = {}
  /** How loud each stretch of a clip measured (loudness.ts), by stretchKey: kept, so a stretch is measured once. */
  let measured: Record<string, Measured> = {}
  /** Evening out: the gain each clip of the plan gets, by library id (1 left out), and the clips measured (some of them, at least). */
  const evenGains = new Map<string, number>()
  const evenKnown = new Set<string>()
  /** Stretches that couldn't be measured this session (another site's, a clip that won't play): not tried again. */
  const unmeasurable = new Set<string>()
  let evenGen = 0
  let evenRun: Promise<void> | null = null
  /** Undo for cut and caption edits (and reshuffles): what they changed, before. */
  interface Snapshot { shots: Cut[], cuts: Cut[], captions: Caption[], prefs: Prefs, settings?: Settings, zones: Zone[], pins: Pin[] }
  const undos = createUndo<Snapshot>(30)
  const snapshot = (label: string, settings?: Settings) => undos.push({ shots: st.shots, cuts: st.cuts, captions: st.captions, prefs, zones: st.zones, pins: st.pins, ...(settings ? { settings } : {}) }, label)
  /** The settings before a strokes-per-beat or beat-detection change, for its undo step. */
  let settingsBefore: Settings | undefined
  /** The caption whose text is being typed: one undo step for all of it. */
  let typingCaption: string | null = null

  // ─── Achievements ────────────────────────────────────────────────────────
  const trophies = createTrophies(ctx.achievements, (...a) => ctx.log(...a))
  let feats: Feats = emptyFeats()
  /** How much of what plays was heard with the device following, for "All the way". */
  const watch = createPlayWatch()
  function note(change: (f: Feats) => void) {
    change(feats)
    trophies.sync(feats)
    void ctx.storage.set('feats', feats).catch(() => {})
  }

  // ─── Saved bits ──────────────────────────────────────────────────────────
  const ready = (async () => {
    st.settings = readSettings(await ctx.storage.get('settings'))
    applyClipSound()
    prefs = readPrefs(await ctx.storage.get('prefs'))
    levels = readClipLevels(await ctx.storage.get('clipLevels'))
    measured = readMeasured(await ctx.storage.get('loudness'))
    const col = await ctx.storage.get<Record<string, number[]>>('colors')
    if (col && typeof col === 'object') {
      for (const [k, v] of Object.entries(col)) {
        if (Array.isArray(v) && v.length === 3)
          colors.set(k, v)
      }
    }
    const bad = await ctx.storage.get<string[]>('unplayable')
    if (Array.isArray(bad))
      bad.forEach(id => typeof id === 'string' && unplayable.add(id))
    try {
      feats = readFeats(await ctx.storage.get('feats'), parseProjects(await ctx.storage.get('projects')))
      trophies.sync(feats)
    }
    catch (err) {
      ctx.log('could not read the achievement counts:', err)
    }
    changed()
  })()

  const saveSettings = () => ctx.storage.set('settings', st.settings).catch(() => {})

  // The sound's volume and mute, kept across sessions.
  let vol = { volume: 1, muted: false }
  let volTimer: ReturnType<typeof setTimeout> | undefined
  /** The clip on screen heard at the Clip sound level, under the song's own volume and mute. */
  function applyClipSound() {
    player.setClipSound(clipLevel(st.settings.clipSound, vol.volume, vol.muted))
  }
  function applyVolume() {
    player.setVolume(vol.volume, vol.muted)
    applyClipSound()
    clearTimeout(volTimer)
    volTimer = setTimeout(() => void ctx.storage.set('volume', vol).catch(() => {}), 300)
    changed()
  }

  // ─── The export ──────────────────────────────────────────────────────────
  /** The recording under way, and the video made (with the device script to save beside it). */
  let exportRun: ExportRun | null = null
  let exportFile: { blob: Blob, offsetMs: number, actions: Action[] | null } | null = null

  // ─── The player ──────────────────────────────────────────────────────────
  const titles = new Map<string, string>()
  const player: Player = createPlayer({
    open: id => ctx.library.open(id),
    unplayable(id, why) {
      if (unplayable.has(id))
        return
      unplayable.add(id)
      ctx.storage.set('unplayable', [...unplayable].slice(-MAX_UNPLAYABLE)).catch(() => {})
      ctx.ui.toast(`Skipping ${titles.get(id) ?? id}: ${why}`, { detail: 'It is left out of the next plans.' })
    },
    log: (...a) => ctx.log(...a),
  })
  player.setFill(st.settings.fill)
  player.setPicture({ frame: st.settings.frame })
  player.onChange(() => changed())
  void ctx.storage.get<{ volume?: unknown, muted?: unknown }>('volume').then((v) => {
    if (v && typeof v === 'object') {
      vol = { volume: typeof v.volume === 'number' && Number.isFinite(v.volume) ? Math.max(0, Math.min(1, v.volume)) : 1, muted: v.muted === true }
      player.setVolume(vol.volume, vol.muted)
      applyClipSound()
      changed()
    }
  }).catch(() => {})
  player.onEnded(() => {
    sendUpdate()
    // Most of it heard, the device following all the while: played to the end.
    const d = player.state().duration
    if (ext?.active && d > 0 && watch.heard() >= d * FULL_PLAY)
      note(f => void f.fullPlays++)
    watch.reset()
  })

  // ─── Library ─────────────────────────────────────────────────────────────
  async function videos(): Promise<LibraryVideo[]> {
    if (!library) {
      library = await ctx.library.list()
      for (const v of library)
        titles.set(v.id, v.title)
    }
    return library.map(v => (sizes.has(v.id) ? { ...v, ...sizes.get(v.id) } : v))
  }
  let libraryVersion = 0
  ctx.library.onChange(() => {
    libraryVersion++
    library = null
    profiles.clear()
    changed()
  })

  // ─── Your clips (playhound 2.3.2, plugin API 9) ───────────────────────────
  /** playhound keeps clips and hands them over: older ones don't, and the option says so. */
  const clipsApi = typeof ctx.library.clips === 'function' && typeof ctx.library.clipLists === 'function'
  let clipData: { clips: LibraryClip[], lists: LibraryClipList[] } | null = null
  let clipsVersion = 0
  if (clipsApi && typeof ctx.library.onClipsChange === 'function') {
    ctx.library.onClipsChange(() => {
      clipData = null
      clipsVersion++
      changed()
    })
  }
  async function clipLibrary(): Promise<{ clips: LibraryClip[], lists: LibraryClipList[] }> {
    if (!clipsApi)
      return { clips: [], lists: [] }
    if (!clipData) {
      const [list, lists] = await Promise.all([ctx.library.clips(), ctx.library.clipLists()])
      clipData = { clips: Array.isArray(list) ? list : [], lists: Array.isArray(lists) ? lists : [] }
    }
    return clipData
  }

  function setBusy(text: string | null, progress: number | null = null) {
    st.busy = text ? { text, progress } : null
    changed()
  }

  // ─── The music ───────────────────────────────────────────────────────────
  async function songAnalysis(): Promise<MusicAnalysis | null> {
    if (!songFile)
      return null
    const key = `song:${songFile.name}:${songFile.size}:${songFile.lastModified}`
    if (analysisKey === key && rawAnalysis) {
      applyTempo()
      return st.analysis
    }
    setBusy('Finding the beats…', 0)
    const a = await ctx.music.analyse(songFile, { onProgress: f => setBusy('Finding the beats…', f) })
    if (!a)
      throw new Error('Couldn’t read the music in that file.')
    rawAnalysis = a
    st.beatsFrom = 'audio'
    analysisKey = key
    musicActions = null
    applyTempo()
    return st.analysis
  }

  async function pmvScript(): Promise<Action[] | null> {
    if (!st.pmv)
      return null
    if (!pmvActions)
      pmvActions = strokeAxis(await ctx.library.scripts(st.pmv))
    return pmvActions
  }

  async function pmvAnalysis(): Promise<MusicAnalysis | null> {
    const id = st.pmv
    if (!id)
      return null
    const pref = st.settings.beats
    const key = `pmv:${id}:${pref}:${st.settings.skip}`
    if (analysisKey === key && rawAnalysis) {
      applyTempo()
      return st.analysis
    }
    const all = await videos()
    const v = all.find(x => x.id === id)
    const actions = await pmvScript()
    const fromScript = actions ? analysisFromScript(actions, v?.durationS ?? 0, st.settings.skip) : null
    let fromAudio: MusicAnalysis | null = null
    if (pref !== 'script' || !fromScript) {
      setBusy('Finding the beats in its soundtrack…', 0)
      fromAudio = await ctx.music.analyse({ video: id }, { onProgress: f => setBusy('Finding the beats in its soundtrack…', f) }).catch(() => null)
    }
    const pick = chooseBeats(fromAudio, fromScript, pref)
    if (!pick)
      throw new Error('Couldn’t find beats in that PMV: no soundtrack to read and too little script.')
    rawAnalysis = pick.analysis
    st.beatsFrom = pick.from
    analysisKey = key
    applyTempo()
    return st.analysis
  }

  /** The music's script, as playhound makes it: what the device plays in Make. */
  function musicScript(a: MusicAnalysis): Action[] {
    const r = strokeInfo(a)
    const d = st.settings.depth
    const opts = { ...strokeBand(r.rate), ...(d ? { minDepth: d.min, maxDepth: d.max, depthFollows: d.follows, anchor: d.anchor } : {}) }
    const key = `${a.bpm}|${a.beats.length}|${r.rate}|${JSON.stringify(d)}`
    if (!musicActions || musicKey !== key) {
      // A band around the chosen rate, so it strokes at that subdivision.
      musicStrokes = null
      planStrokes = []
      let actions: { at: number, pos: number }[] | null = null
      // playhound 2.2.4 on: the script with its strokes, so cuts land on the very bottoms it was made from.
      if (typeof ctx.music.plan === 'function') {
        try {
          const p = ctx.music.plan(a, opts)
          if (Array.isArray(p?.actions) && Array.isArray(p?.strokes)) {
            actions = p.actions
            planStrokes = p.strokes.filter(s => Number.isFinite(s.at) && Number.isFinite(s.top) && Number.isFinite(s.end))
            musicStrokes = p.strokes
              .filter(s => Number.isFinite(s.at) && Number.isFinite(s.end) && s.end > s.at)
              .map(s => ({ start: s.at / 1000, end: s.end / 1000, amp: Math.round(Math.max(0, Math.min(1, s.depth)) * 100), pos: 0 }))
          }
        }
        catch (err) {
          ctx.log('music.plan failed, reading the strokes off the script instead:', err)
          musicStrokes = null
        }
      }
      musicActions = cleanActions(actions ?? ctx.music.script(a, opts))
      musicKey = key
      varied = null
    }
    return musicActions
  }

  /** The strokes music.plan made the script from (playhound 2.2.4 on), for variation. */
  let planStrokes: { at: number, top: number, end: number }[] = []
  let varied: { key: string, actions: Action[] } | null = null
  /** What the device plays on the music: its script, with the variation set (Make). */
  function deviceMusic(a: MusicAnalysis): Action[] {
    const base = musicScript(a)
    const amount = st.settings.vary
    if (!(amount > 0) || !planStrokes.length)
      return base
    const ceiling = strokeInfo(a).ceiling
    const key = `${musicKey}|${amount}|${ceiling}|${st.seed}`
    if (varied?.key !== key)
      varied = { key, actions: varyActions(base, planStrokes, amount, ceiling, st.seed) }
    return varied.actions
  }

  /** The device's stroke rate for the chosen strokes per beat, under the user's speed ceiling. */
  function strokeInfo(a: MusicAnalysis | null = st.analysis) {
    let ceiling = 150
    try {
      ceiling = ctx.motion.readout().maxSpm || 150
    }
    catch {}
    const bpm = a?.bpm ?? 0
    return { bpm, asked: st.settings.spb, ceiling, ...strokeRate(bpm, st.settings.spb, ceiling) }
  }

  // ─── The pool ────────────────────────────────────────────────────────────
  async function loadPool(seed: number): Promise<ClipProfile[]> {
    const s = st.settings
    if (s.pool.source === 'clips' && clipsApi)
      return loadClipPool(seed)
    const exclude = new Set(unplayable)
    if (st.settings.mode === 'revideo' && st.pmv)
      exclude.add(st.pmv)
    let list = filterPool(await videos(), s.pool, exclude)
    const unknown = needsSize(list, s.pool).filter(v => !sizes.has(v.id))
    if (unknown.length) {
      setBusy('Reading picture sizes…', 0)
      await eachLimit(unknown, 4, async (v) => {
        const m = await ctx.library.media(v.id)
        sizes.set(v.id, { width: m?.width ?? null, height: m?.height ?? null })
      }, done => setBusy('Reading picture sizes…', done / unknown.length))
      list = filterPool(await videos(), s.pool, exclude)
    }
    // Still unknown after reading: can't tell its shape, leave it out.
    if (s.pool.shape !== 'any')
      list = list.filter(v => (sizes.get(v.id)?.width ?? v.width) && (sizes.get(v.id)?.height ?? v.height))
    st.poolSize = list.length
    st.clipCapS = null
    sampledOut = Math.max(0, list.length - MAX_POOL)
    if (list.length > MAX_POOL) {
      const r = rng(seed ^ 0x5BD1E995)
      list = list.map(v => ({ v, k: r() })).sort((a, b) => a.k - b.k).slice(0, MAX_POOL).map(x => x.v)
    }
    await readProfiles(list)
    const out: ClipProfile[] = []
    unread = []
    for (const v of list) {
      const p = profiles.get(v.id)
      if (!p && s.pool.useAll)
        unread.push(v.id)
      // Use every video: one with no steady run comes too, for its liveliest stretch (planner.useEvery).
      if (!p || (!p.runs.length && !s.pool.useAll))
        continue
      p.portrait = portraitOf(v)
      out.push(p)
    }
    st.poolUsable = out.filter(p => p.runs.length).length
    return out
  }

  /** Whether a video's picture is portrait, as far as is known. */
  function portraitOf(v: LibraryVideo): boolean {
    const w = sizes.get(v.id)?.width ?? v.width
    const h = sizes.get(v.id)?.height ?? v.height
    return !!w && !!h && h > w
  }

  /**
   * A pool of the user's clips: each scripted video they're stretches of,
   * cut down to those stretches (clipPool.ts). The longest a cut should be
   * for the clips' lengths is worked out here too (st.clipCapS).
   */
  async function loadClipPool(seed: number): Promise<ClipProfile[]> {
    const s = st.settings
    const data = await clipLibrary()
    const chosen = pickClips(data.clips, data.lists, s.pool.clipList)
    if (!chosen)
      throw new Error('That clip list is gone: pick another under Clips.')
    const exclude = new Set(unplayable)
    if (s.mode === 'revideo' && st.pmv)
      exclude.add(st.pmv)
    const all = await videos()
    const g = groupClips(chosen, all, exclude)
    st.poolSize = g.usable
    let list = all.filter(v => g.byVideo.has(v.id))
    sampledOut = Math.max(0, list.length - MAX_POOL)
    if (list.length > MAX_POOL) {
      const r = rng(seed ^ 0x5BD1E995)
      list = list.map(v => ({ v, k: r() })).sort((a, b) => a.k - b.k).slice(0, MAX_POOL).map(x => x.v)
    }
    await readProfiles(list)
    const out: ClipProfile[] = []
    const lengths: number[] = []
    let usable = 0
    unread = []
    for (const v of list) {
      const p = profiles.get(v.id)
      if (!p) {
        if (s.pool.useAll)
          unread.push(v.id)
        continue
      }
      const b = boundProfile(p, g.byVideo.get(v.id) ?? [])
      // Use every clip: one with no steady run comes too, for its liveliest stretch (planner.useEvery).
      if (!b.runs.length && !s.pool.useAll)
        continue
      b.portrait = portraitOf(v)
      out.push(b)
      // The stretches with steady action in them: the ones that will be cut.
      const used = new Set(b.runs.map(r => b.winOf![r.from]))
      for (const w of used) {
        lengths.push(b.windows![w].end - b.windows![w].start)
        usable++
      }
    }
    st.poolUsable = usable
    st.clipCapS = clipCap(lengths, s.rules.nudge)
    return out
  }

  /** The profiles of these videos not read yet, and their picture sizes when split screen needs them. */
  async function readProfiles(list: readonly LibraryVideo[]): Promise<void> {
    const s = st.settings
    const todo = list.filter(v => !profiles.has(v.id))
    if (todo.length) {
      // playhound 2.2.4 on keeps every video's strokes (library.strokes): no script to read and parse per
      // clip. The scripts themselves are read later, only for the clips picked (the device following them).
      const strokesOfVideo = typeof ctx.library.strokes === 'function' ? ctx.library.strokes : null
      const what = strokesOfVideo ? 'Reading the clips’ strokes…' : 'Reading the clips’ scripts…'
      setBusy(what, 0)
      await eachLimit(todo, strokesOfVideo ? 8 : 6, async (v) => {
        if (strokesOfVideo) {
          try {
            const p = await strokesOfVideo(v.id)
            if (p && Array.isArray(p.strokes)) {
              profiles.set(v.id, profileFromStrokes(v.id, p, v.durationS))
              return
            }
          }
          catch {}
        }
        const actions = strokeAxis(await ctx.library.scripts(v.id))
        profiles.set(v.id, actions ? profileClip(v.id, actions, v.durationS) : null)
      }, done => setBusy(what, done / todo.length))
    }
    // The clips' shapes, for split screen: read the sizes not known yet (a few hundred at most).
    if (s.rules.split !== 'off') {
      const unknownShape = list.filter(v => !(sizes.get(v.id)?.width ?? v.width)).filter(v => !sizes.has(v.id)).slice(0, 200)
      if (unknownShape.length) {
        setBusy('Reading picture sizes…', 0)
        await eachLimit(unknownShape, 4, async (v) => {
          const m = await ctx.library.media(v.id)
          sizes.set(v.id, { width: m?.width ?? null, height: m?.height ?? null })
        }, done => setBusy('Reading picture sizes…', done / unknownShape.length))
      }
    }
  }

  /**
   * A pinned piece as a pool of one: its video's profile around the piece.
   * In a clips pool, only within the clips' stretches: a piece pinned from
   * elsewhere opens nothing there.
   */
  async function pinProfile(pin: Pin): Promise<ClipProfile | null> {
    const v = (await videos()).find(x => x.id === pin.video)
    if (!v || unplayable.has(v.id))
      return null
    await readProfiles([v])
    const p = profiles.get(v.id)
    if (!p)
      return null
    // A little room either side, so it can still be lined up with the beat.
    let room = [{ start: pin.from - 1.5, end: pin.to + 1.5 }]
    if (st.settings.pool.source === 'clips' && clipsApi) {
      const own = clips.find(c => c.id === v.id)?.windows ?? []
      room = own.map(w => ({ start: Math.max(w.start, room[0].start), end: Math.min(w.end, room[0].end) })).filter(w => w.end - w.start > 0.3)
      if (!room.length)
        return null
    }
    const b = boundProfile(p, room)
    b.portrait = portraitOf(v)
    return b.runs.length ? b : null
  }

  // ─── Colours, for match cuts ─────────────────────────────────────────────
  /** A picture's average colour, from its thumbnail. */
  async function averageColor(url: string): Promise<number[] | null> {
    const img = new Image()
    img.crossOrigin = 'anonymous'
    img.src = url
    try {
      await img.decode()
      const c = document.createElement('canvas')
      c.width = 8
      c.height = 8
      const g = c.getContext('2d', { willReadFrequently: true })
      if (!g)
        return null
      g.drawImage(img, 0, 0, 8, 8)
      const d = g.getImageData(0, 0, 8, 8).data
      const sum = [0, 0, 0]
      for (let i = 0; i < d.length; i += 4) {
        sum[0] += d[i]
        sum[1] += d[i + 1]
        sum[2] += d[i + 2]
      }
      return sum.map(x => Math.round(x / 64))
    }
    catch {
      return null
    }
  }

  /** Colours for the pool's clips not known yet, while there's time (a few seconds), for a pool small enough. */
  async function loadColors(pool: readonly ClipProfile[]) {
    if (pool.length > 150)
      return
    const todo = pool.filter(c => !colors.has(c.id))
    if (!todo.length)
      return
    const until = performance.now() + 4000
    setBusy('Looking at the clips’ colours…', 0)
    let done = 0
    await eachLimit(todo, 4, async (c) => {
      if (performance.now() > until)
        return
      const url = await ctx.library.thumbnail(c.id)
      const rgb = url ? await averageColor(url) : null
      colors.set(c.id, rgb)
    }, () => setBusy('Looking at the clips’ colours…', ++done / todo.length))
    void ctx.storage.set('colors', Object.fromEntries([...colors].filter(([, v]) => v))).catch(() => {})
  }

  // ─── Likes and bans, kept by the video's fingerprint ──────────────────────
  async function keyFor(id: string): Promise<string> {
    if (!fps.has(id))
      fps.set(id, await ctx.library.fingerprint(id).catch(() => null) ?? id)
    return fps.get(id)!
  }

  async function loadKeys(pool: readonly ClipProfile[]) {
    if (!prefs.likes.length && !prefs.bans.length && !Object.keys(levels).length)
      return
    const todo = pool.filter(c => !fps.has(c.id))
    if (!todo.length)
      return
    setBusy('Matching your likes and bans…', 0)
    let done = 0
    await eachLimit(todo, 6, async (c) => {
      await keyFor(c.id)
    }, () => setBusy('Matching your likes and bans…', ++done / todo.length))
  }

  function savePrefs() {
    void ctx.storage.set('prefs', prefs).catch(() => {})
  }

  // ─── Each clip's own sound ───────────────────────────────────────────────
  /**
   * The levels by library id, what the player (and an export) mixes by: a
   * clip's own volume (for those whose fingerprint is known), times what
   * evening out gives it.
   */
  function levelMap(): Map<string, number> {
    const out = new Map<string, number>()
    for (const id of new Set([...fps.keys(), ...evenGains.keys()])) {
      const key = fps.get(id)
      const g = (key ? heardAt(levels[key]) : 1) * (evenGains.get(id) ?? 1)
      if (g !== 1)
        out.set(id, g)
    }
    return out
  }
  function pushLevels() {
    player.setClipLevels(levelMap())
  }
  /** The plan's clips' fingerprints, so their levels apply (a project opened, a clip swapped in). */
  let keysGen = 0
  async function planKeys() {
    if (!Object.keys(levels).length)
      return
    const gen = ++keysGen
    const todo = [...new Set(st.shots.map(c => c.video))].filter(v => !fps.has(v))
    await eachLimit(todo, 6, async (v) => {
      await keyFor(v)
    })
    if (gen === keysGen && todo.length) {
      pushLevels()
      changed()
    }
  }

  // ─── Evening out the clips' sound ─────────────────────────────────────────
  /** The stretch of a planned cut's clip that is measured: from its start, up to MEASURE_MAX_S. */
  function stretchOf(c: Cut) {
    const secs = Math.max(0, Math.min(sourceSpan(c), MEASURE_MAX_S))
    return { from: c.from, to: c.from + secs, secs }
  }
  /** Each clip's gain from what's measured of its stretches in the plan (none with the switch off). */
  function applyEven() {
    evenGains.clear()
    evenKnown.clear()
    if (st.settings.evenClips) {
      const parts = new Map<string, { lufs: number | null, secs: number }[]>()
      for (const c of st.shots) {
        const fp = fps.get(c.video)
        const x = stretchOf(c)
        const m = fp ? measured[stretchKey(fp, x.from, x.to)] : undefined
        if (!m)
          continue
        const list = parts.get(c.video) ?? []
        list.push({ lufs: m.l, secs: x.secs })
        parts.set(c.video, list)
      }
      for (const [video, list] of parts) {
        evenKnown.add(video)
        const g = evenGain(combineLoudness(list))
        if (g !== 1)
          evenGains.set(video, g)
      }
    }
    pushLevels()
  }
  /**
   * Even out the clips' sound: measure the plan's stretches not measured
   * yet (two clips at a time, unheard, in about a quarter of their length),
   * the gains following as they come in. Only with the switch on and Clip
   * sound up; a newer call takes over from one still going.
   */
  async function evenOut(): Promise<void> {
    const gen = ++evenGen
    if (!st.settings.evenClips || !(st.settings.clipSound > 0) || !st.shots.length) {
      st.evening = null
      applyEven()
      return
    }
    const run = (async () => {
      // Measurements are kept by the videos' fingerprints.
      const videos = [...new Set(st.shots.map(c => c.video))].filter(v => !unplayable.has(v))
      await eachLimit(videos, 6, async (v) => {
        await keyFor(v)
      })
      if (gen !== evenGen)
        return
      applyEven()
      const todo = new Map<string, { from: number, to: number, key: string }[]>()
      for (const c of st.shots) {
        const fp = fps.get(c.video)
        // A muted clip isn't heard: nothing to even out.
        if (!fp || unplayable.has(c.video) || heardAt(levels[fp]) === 0)
          continue
        const x = stretchOf(c)
        const key = stretchKey(fp, x.from, x.to)
        if (x.secs < 0.2 || measured[key] || unmeasurable.has(key))
          continue
        const list = todo.get(c.video) ?? []
        if (!list.some(y => y.key === key))
          list.push({ from: x.from, to: x.to, key })
        todo.set(c.video, list)
      }
      const total = [...todo.values()].reduce((n, l) => n + l.length, 0)
      if (!total) {
        st.evening = null
        changed()
        return
      }
      st.evening = { done: 0, total }
      changed()
      const meter = createMeter((...a) => ctx.log(...a))
      try {
        await eachLimit([...todo], 2, async ([video, list]) => {
          if (gen !== evenGen)
            return
          const h = await ctx.library.open(video).catch(() => null)
          try {
            for (const x of list) {
              if (gen !== evenGen)
                return
              const l = h && h.kind !== 'hls' ? await meter.measure(h.url, x.from, x.to) : undefined
              if (l === undefined)
                unmeasurable.add(x.key)
              else
                measured[x.key] = { l, at: Date.now() }
              if (gen === evenGen && st.evening) {
                st.evening = { ...st.evening, done: st.evening.done + 1 }
                applyEven()
                changed()
              }
            }
          }
          finally {
            h?.close()
          }
        })
      }
      finally {
        meter.close()
      }
      measured = trimMeasured(measured, MAX_MEASURED)
      void ctx.storage.set('loudness', measured).catch(() => {})
      if (gen === evenGen) {
        st.evening = null
        applyEven()
        changed()
      }
    })()
    evenRun = run
    try {
      await run
    }
    finally {
      if (evenRun === run)
        evenRun = null
    }
  }
  /** Evening out done for the plan as it is (an export mixes the gains as they are when it starts). */
  async function evenDone() {
    if (!st.settings.evenClips || !(st.settings.clipSound > 0))
      return
    if (!evenRun)
      await evenOut()
    while (evenRun) {
      const r = evenRun
      await r
      if (evenRun === r)
        break
    }
  }

  // ─── Planning ────────────────────────────────────────────────────────────
  /** The beats, the cut slots, their targets and the pool, for planning or re-picking. */
  async function prepare(seed: number): Promise<void> {
    const s = st.settings
    const a = s.mode === 'make' ? await songAnalysis() : await pmvAnalysis()
    if (!a)
      throw new Error(s.mode === 'make' ? 'Pick a song first.' : 'Pick a PMV first.')
    let ref: Action[] | null = null
    if (s.mode === 'make' && s.device === 'auto')
      ref = musicScript(a)
    else if (s.mode === 'revideo')
      ref = await pmvScript()
    const r = s.rules
    // The device's strokes are the targets: the music's script as made, or
    // the PMV's read as beats (short flicks skipped, off-beats folded).
    const refStrokes = !ref ? null : s.mode === 'revideo' ? beatStrokes(ref, s.skip) : musicStrokes?.length ? musicStrokes : strokesOf(ref, { minAmp: 6 })
    clips = await loadPool(seed)
    const fromClips = s.pool.source === 'clips' && clipsApi
    // The clips with steady action: the ones the plan is made from (Use every video adds the rest only to fill in).
    const cuttable = clips.filter(c => c.runs.length)
    if (!cuttable.length) {
      if (fromClips)
        throw new Error(st.poolSize ? 'None of these clips has steady enough action to cut.' : 'No clips to cut: their videos need a script, in the library.')
      throw new Error(st.poolSize ? 'None of the clips in the pool has steady enough action to cut.' : 'No scripted videos match the clip filters.')
    }
    const beat = a.bpm > 0 ? 60 / a.bpm : 0.5
    // A pool of short clips: no cut longer than most of them, nor a deck's run in flash cuts.
    const cap = fromClips ? st.clipCapS : null
    const rr = cap ? { ...r, deckBars: Math.max(1, Math.min(r.deckBars, Math.floor(cap / (4 * beat)))) } : r
    // Split screen when the pool's clips are the other shape: portrait ones side by side, or landscape ones stacked in a portrait frame.
    const tall = s.frame === 'portrait'
    const panels = panelsFor(r.split, cuttable.filter(c => (tall ? !c.portrait : c.portrait)).length, cuttable.length)
    // The cuts by the music (busier or calmer where the parts and painted stretches say), then onto the drops and the device's stroke bottoms.
    const facts = songFacts(a)
    spans = partSpans(facts)
    const steer = beatSteer(a, spans, s.parts, st.zones, s.density)
    bottoms = refStrokes?.map(x => x.start) ?? []
    const placed = refineCuts(a, placeCuts(a, rr, { ...steer, ...(cap ? { maxCutS: cap } : {}) }), rr, { bottoms, drops: facts.drops })
    display = splitSlots(placed, panels, r.splitIntense, r.intenseFrom)
    const runs = laneRunSlots(a, display, rr)
    slots = [...display.filter(d => !d.flash), ...runs].sort((x, y) => x.start - y.start || (x.lane ?? -1) - (y.lane ?? -1) || (x.panel ?? -1) - (y.panel ?? -1))
    targets = targetsFor(slots, refStrokes, r)
    // Which clips each slot may take (a part's or a painted stretch's tags), and the pinned pieces.
    const tags = new Map((await videos()).map(v => [v.id, v.tags]))
    pools = slotPools(slots, clips, id => tags.get(id) ?? [], spans, s.parts, st.zones)
    for (const pin of st.pins) {
      const at = pinSlots(slots, spans, pin)
      const one = at.length ? await pinProfile(pin) : null
      if (one)
        at.forEach(i => (pools[i] = [one]))
    }
    // How hard each clip should go, and the speed ramps into the drops.
    const want = intensityTargets(slots, facts, beat)
    const global = speedRamp(facts, t => localBeat(a, t), r.ramps)
    const ups = buildUps(facts, t => localBeat(a, t), r.ramps, r.nudge)
    slots.forEach((x, i) => {
      x.want = want[i]
      const ramp = global.length ? clipRamp(global, x.start, x.end) : undefined
      // A held shot into a drop slows too (it has no beat to keep).
      if (ramp)
        x.ramp = ramp
      else
        delete x.ramp
      const mid = (x.start + x.end) / 2
      const up = ups.find(u => mid >= u.start && mid < u.end)
      if (up && !x.inGap)
        x.lean = up.lean
      else
        delete x.lean
    })
    range = speedRange(clips)
    if (r.match > 0)
      await loadColors(clips)
    await loadKeys(clips)
  }

  function planInput(seed: number, keep?: Cut[]) {
    const r = st.settings.rules
    // Runs on several decks play at once: none of them may share a video.
    const flash = slots.some(x => x.lane !== undefined)
    // Split screen: the panels together, and the next cut's, all different videos.
    const panels = slots.reduce((m, x) => Math.max(m, x.panels ?? 1), 1)
    return {
      panelShape: st.settings.frame === 'portrait' ? 'landscape' as const : 'portrait' as const,
      slots,
      targets,
      clips,
      seed,
      fit: { maxNudge: r.nudge, intensity: { weight: r.intensity, ...range } },
      keep,
      repeatAfter: Math.max(r.repeatAfter, flash ? r.decks - 1 : 1, panels > 1 ? 2 * panels - 1 : 1),
      match: r.match,
      fresh: r.fresh,
      tasteSlack: tasteSlack(Math.max(r.intensity, r.match)),
      colorOf: (id: string) => colors.get(id),
      prefs,
      keyOf: (id: string) => fps.get(id) ?? id,
      slotPools: pools,
      useAll: st.settings.pool.useAll,
    }
  }

  async function run(what: string, fn: (gen: number) => Promise<void>) {
    if (st.busy)
      return
    const gen = ++generation
    try {
      await ready
      await fn(gen)
    }
    catch (err) {
      ctx.log(`${what} failed:`, err)
      ctx.ui.toast(err instanceof Error ? err.message : String(err), { tone: 'error' })
    }
    finally {
      setBusy(null)
    }
  }

  /** A new plan (or a changed part of one): the cuts as shown follow from it. */
  function setShots(shots: Cut[], cuts?: Cut[]) {
    st.shots = shots
    st.cuts = cuts ?? assignLanes(display, shots, st.settings.rules.decks)
    clipActions.clear()
    if (st.selected >= shots.length)
      st.selected = -1
    player.setCuts(st.cuts)
    pushLevels()
    void planKeys()
    void evenOut()
    scheduleTransitions()
    showCaptions()
    if (ext?.active && st.settings.device === 'clips')
      refollow()
    changed()
  }

  // ─── Captions ────────────────────────────────────────────────────────────
  /** The captions as shown, with when each goes, and whether their entrances are calm: the export draws the same. */
  let captionPlan: { c: Caption, end: number }[] = []
  let calmCaptions = false
  function showCaptions() {
    const beats = st.analysis?.beats ?? []
    const starts = [...new Set(st.cuts.map(c => c.start))].sort((a, b) => a - b)
    const reduced = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches
    captionPlan = st.captions.map(c => ({ c, end: captionEnd(c, beats, starts) }))
    calmCaptions = st.settings.fx.reduceFlashing || reduced
    player.setCaptions(captionPlan, calmCaptions)
  }
  let captionSeq = 0
  const captionId = () => `${Date.now().toString(36)}${(captionSeq++).toString(36)}`
  function setCaptions(list: Caption[]) {
    st.captions = [...list].sort((a, b) => a.at - b.at)
    showCaptions()
    changed()
  }

  // ─── Transitions ─────────────────────────────────────────────────────────
  function scheduleTransitions() {
    const a = st.analysis
    const downs = a ? new Set(downbeats(a)) : null
    const cues: Cue[] = st.cuts.map((c, i) => {
      const slot = display.find(d => Math.abs(d.start - c.start) < 0.03)
      const prev = st.cuts[i - 1]
      const shot = c.shot !== undefined ? st.shots[c.shot] : undefined
      return {
        start: c.start,
        energy: slot?.energy ?? 0.5,
        // On a bar line: its nearest beat is a downbeat. A cut moved onto a
        // stroke bottom (Land on the stroke) sits up to half a beat off it.
        downbeat: a && downs ? onDownbeat(a.beats, downs, c.start) : c.bars >= 1,
        afterBreak: !!prev && prev.bars === 0 && c.bars > 0,
        flash: slot?.flash ?? shot?.lane !== undefined,
        len: c.end - c.start,
        prevLen: prev ? c.start - prev.start : undefined,
      }
    })
    const reduced = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches
    const accent = getComputedStyle(document.documentElement).getPropertyValue('--accent').trim() || '#e0559a'
    const t = st.settings.fx
    fxPlan = scheduleFx(cues, t, st.seed, reduced)
    flashColor = t.flashColor === 'accent' ? accent : '#fff'
    player.setFx(fxPlan, flashColor)
    // The beat effects, on every beat, and the camera moves (none when the system asks for less motion).
    beatPlan = beatFx(t, reduced)
    hitPlan = a && beatPlan.length ? beatHits(a.beats, a.energy, a.strength, downs ?? undefined, t.followMusic) : []
    cameraPlan = st.settings.camera.on && !reduced ? st.settings.camera.strength : 0
    player.setPicture({ beat: beatPlan, hits: hitPlan, camera: cameraPlan, frame: st.settings.frame, fill: st.settings.fill })
  }
  let beatPlan: FxPlay[] = []
  let hitPlan: BeatHit[] = []
  let cameraPlan = 0
  /** Whether t is nearer a downbeat than any other beat, within 0.4 of a beat. */
  function onDownbeat(beats: readonly number[], downs: ReadonlySet<number>, t: number): boolean {
    let lo = 0
    let hi = beats.length
    while (lo < hi) {
      const mid = (lo + hi) >> 1
      if (beats[mid] < t)
        lo = mid + 1
      else
        hi = mid
    }
    const i = lo > 0 && (lo >= beats.length || t - beats[lo - 1] < beats[lo] - t) ? lo - 1 : lo
    if (i < 0 || i >= beats.length || !downs.has(i))
      return false
    const prev = i > 0 ? beats[i] - beats[i - 1] : Number.POSITIVE_INFINITY
    const next = i + 1 < beats.length ? beats[i + 1] - beats[i] : Number.POSITIVE_INFINITY
    const beat = Math.min(prev, next)
    return Math.abs(beats[i] - t) <= 0.4 * (Number.isFinite(beat) ? beat : 0.5)
  }
  /** The transitions as scheduled, for the export. */
  let fxPlan: FxPlay[][] = []
  let flashColor = '#fff'

  async function makePlan(seed: number, label?: string, snap = true) {
    await run('Planning', async (gen) => {
      await prepare(seed)
      if (gen !== generation)
        return
      setBusy('Planning the cuts…')
      // Let the page paint the notice before the (synchronous) planning.
      await new Promise(r => setTimeout(r, 30))
      const planned = planFull(planInput(seed, st.shots.filter(c => c.locked)))
      const shots = planned.cuts
      const before = settingsBefore
      if (st.shots.length && snap)
        snapshot(label ?? (seed === st.seed ? 'Make again' : 'Reshuffle'), label ? before : undefined)
      st.seed = seed
      repicks.clear()
      // The sound already loaded (the song picked, or an earlier plan) stays where it is.
      const loaded = !player.state().empty
      setShots(shots)
      if (!loaded)
        await loadPlayer()
      if (!shots.length)
        ctx.ui.toast('No clip fits these cuts.', { tone: 'error' })
      else
        tellLeft(planned)
      const made = shots.length ? madeKey(st, st.settings.mode) : null
      if (made && !feats.made.includes(made))
        note(f => void f.made.push(made))
    })
  }

  /** Use every video: say which videos (a clips pool's clips) got no cut anyway, and why. */
  function tellLeft(planned: Planned) {
    if (!st.settings.pool.useAll)
      return
    const note = leftNotice(planned.left, planned.room, {
      clips: st.settings.pool.source === 'clips' && clipsApi,
      name: l => `${titles.get(l.video) ?? l.video}${l.stretch ? ` (${clock(l.stretch.start)}–${clock(l.stretch.end)})` : ''}`,
      unread: unread.map(id => titles.get(id) ?? id),
      sampled: sampledOut,
      max: MAX_POOL,
    })
    if (note)
      ctx.ui.toast(note.text, note.detail ? { detail: note.detail } : undefined)
  }

  /** Point the player at the song (Make) or the PMV's sound (Re-video). */
  async function loadPlayer() {
    watch.reset()
    let src: string | null = null
    let duration = st.analysis?.duration ?? 0
    if (st.settings.mode === 'make') {
      src = songUrl
    }
    else if (st.pmv) {
      if (!pmvHandle) {
        const h = await ctx.library.open(st.pmv)
        if (!h)
          throw new Error('That PMV isn’t in the library any more.')
        if (h.kind === 'hls') {
          h.close()
          throw new Error('That PMV streams as HLS: phpmv can’t play its sound.')
        }
        pmvHandle = h
      }
      src = pmvHandle.url
      const v = (await videos()).find(x => x.id === st.pmv)
      duration = v?.durationS ?? duration
    }
    if (!src) {
      player.unload()
      return
    }
    if (!duration && st.cuts.length)
      duration = st.cuts[st.cuts.length - 1].end
    player.load(src, st.cuts, duration)
  }

  // ─── Following: the device plays along ───────────────────────────────────
  async function deviceScripts(): Promise<{ video?: string, scripts?: { axis: string, name: string, actions: Action[] }[] }> {
    const s = st.settings
    if (s.device === 'clips') {
      const missing = [...new Set(st.cuts.map(c => c.video))].filter(v => !clipActions.has(v))
      await eachLimit(missing, 6, async (v) => {
        clipActions.set(v, strokeAxis(await ctx.library.scripts(v)) ?? [])
      })
      const actions = stitch(st.cuts, v => clipActions.get(v) ?? [])
      const scripts = [{ axis: 'L0', name: 'phpmv (the clips)', actions }]
      return s.mode === 'revideo' && st.pmv ? { video: st.pmv, scripts } : { scripts }
    }
    if (s.mode === 'revideo' && st.pmv)
      return { video: st.pmv }
    if (!st.analysis)
      throw new Error('Pick the song again to play this project.')
    return { scripts: [{ axis: 'L0', name: 'phpmv (the music)', actions: deviceMusic(st.analysis) }] }
  }

  /** The script the device plays, as actions: what Save funscript saves. */
  async function deviceActions(): Promise<Action[] | null> {
    const dev = await deviceScripts()
    let actions = dev.scripts?.[0]?.actions
    if (!actions && st.pmv)
      actions = (await pmvScript()) ?? undefined
    return actions?.length ? actions : null
  }

  function title(): string {
    if (st.settings.mode === 'revideo' && st.pmv)
      return `${titles.get(st.pmv) ?? st.pmv} (re-videoed)`
    return `PMV: ${(st.song?.name ?? 'song').replace(/\.[^.]+$/, '')}`
  }

  function sendUpdate() {
    if (!ext?.active)
      return
    const p = player.state()
    ext.update({ time: p.time, playing: p.playing, rate: p.rate, duration: p.duration || undefined })
    watch.tick(p.time, p.playing)
  }

  function onCommand(cmd: ExternalCommand) {
    if (cmd.type === 'play')
      void player.play()
    else if (cmd.type === 'pause')
      player.pause()
    else if (cmd.type === 'seek')
      player.seek(cmd.time)
    else if (cmd.type === 'rate')
      player.setRate(cmd.rate)
    sendUpdate()
  }

  async function follow(): Promise<boolean> {
    if (ext?.active)
      return true
    const dev = await deviceScripts()
    const e = await ctx.playback.external({
      label: LABEL,
      title: title(),
      ...dev,
      duration: player.state().duration || undefined,
      onCommand,
    })
    if (!e)
      return false
    ext = e
    st.following = true
    e.onEnd((reason) => {
      if (ext !== e)
        return
      ext = null
      st.following = false
      clearInterval(extTimer)
      // The user's Stop following, or playhound playing something else: the
      // PMV stops too, since its sound would play over whatever comes next.
      if (reason !== 'ended')
        player.pause()
      changed()
    })
    clearInterval(extTimer)
    extTimer = setInterval(sendUpdate, 250)
    sendUpdate()
    changed()
    return true
  }

  function unfollow() {
    clearInterval(extTimer)
    const e = ext
    ext = null
    st.following = false
    if (e?.active)
      e.end()
  }

  let refollowTimer: ReturnType<typeof setTimeout> | undefined
  /** The device script changed (a cut re-picked while following the clips): hand playhound the new one. */
  function refollow() {
    clearTimeout(refollowTimer)
    refollowTimer = setTimeout(async () => {
      if (!ext?.active)
        return
      unfollow()
      try {
        await follow()
      }
      catch (err) {
        ctx.log('could not follow again:', err)
      }
    }, 400)
  }

  ctx.safety.onPanic(() => player.pause())

  // ─── What the page calls ─────────────────────────────────────────────────
  const app = {
    state: () => st,
    player,
    onChange(fn: () => void) {
      listeners.add(fn)
      return () => listeners.delete(fn)
    },
    videos,
    title: (id: string) => titles.get(id) ?? id,
    /** Goes up whenever the library changes: the page reads its lists again. */
    libraryVersion: () => libraryVersion,
    unplayable: () => unplayable as ReadonlySet<string>,
    /** Forget which clips wouldn't play: they may be picked again (one that still won't is left out again). */
    retryUnplayable() {
      unplayable.clear()
      ctx.storage.set('unplayable', []).catch(() => {})
      changed()
    },

    volume: () => vol,
    /** The device's strokes for the song (Make): the chosen strokes per beat, the rate it gets, the ceiling. */
    strokes: () => strokeInfo(),
    /** The tempo as found, before beat detection's half or double. */
    rawBpm: () => rawAnalysis?.bpm ?? null,
    setVolume(v: number) {
      vol = { volume: Math.max(0, Math.min(1, Math.round(v * 100) / 100)), muted: false }
      applyVolume()
    },
    setMuted(muted: boolean) {
      vol = { ...vol, muted }
      applyVolume()
    },

    setSettings(patch: Partial<Settings>) {
      const before = st.settings
      // Picking a preset sets its rules; changing a rule makes the pace Custom (readSettings).
      if (patch.pace && patch.pace !== 'custom')
        patch = { ...patch, rules: PRESETS[patch.pace] }
      st.settings = readSettings({ ...st.settings, ...patch })
      saveSettings()
      applyClipSound()
      if (st.settings.evenClips !== before.evenClips || (st.settings.clipSound > 0) !== (before.clipSound > 0))
        void evenOut()
      if (patch.fill !== undefined)
        player.setFill(st.settings.fill)
      // A new mode means another song: what was planned no longer plays.
      if (st.settings.mode !== before.mode) {
        app.stop()
        st.shots = []
        st.cuts = []
        st.captions = []
        st.zones = []
        st.pins = []
        undos.clear()
        st.selected = -1
        st.project = null
        st.analysis = null
        rawAnalysis = null
        analysisKey = ''
        player.unload()
        void loadPlayer().catch(() => {})
      }
      if (patch.fx || patch.camera || patch.frame) {
        scheduleTransitions()
        showCaptions()
      }
      // Split screen depends on the frame's shape (portrait clips side by side, landscape ones stacked): plan again.
      if (st.settings.frame !== before.frame && st.shots.length && st.settings.rules.split !== 'off') {
        settingsBefore = before
        void makePlan(st.seed, 'Frame').then(() => {
          settingsBefore = undefined
        })
      }
      if (st.settings.spb !== before.spb || st.settings.tempo !== before.tempo) {
        applyTempo()
        musicActions = null
        // The device's strokes (and the clips lined up with them) change: plan again, locked cuts kept where they still fit.
        if (st.shots.length) {
          settingsBefore = before
          void makePlan(st.seed, st.settings.tempo !== before.tempo ? 'Beat detection' : 'Strokes per beat').then(() => {
            settingsBefore = undefined
          })
        }
        if (ext?.active)
          refollow()
      }
      // Busier or calmer cuts, by part or overall, or other clips in a part: planned again, locked cuts kept.
      if (st.shots.length && (st.settings.density !== before.density || JSON.stringify(st.settings.parts) !== JSON.stringify(before.parts))) {
        settingsBefore = before
        void makePlan(st.seed, st.settings.density !== before.density ? 'Cuts' : 'By part').then(() => {
          settingsBefore = undefined
        })
      }
      if (st.settings.device !== before.device) {
        musicActions = null
        if (ext?.active)
          refollow()
      }
      else if (st.settings.vary !== before.vary || JSON.stringify(st.settings.depth) !== JSON.stringify(before.depth)) {
        if (JSON.stringify(st.settings.depth) !== JSON.stringify(before.depth))
          musicActions = null
        if (ext?.active && st.settings.mode === 'make' && st.settings.device === 'auto')
          refollow()
      }
      changed()
    },

    async pickSong(file: File) {
      await ready
      const want = st.song && !st.songLoaded ? st.song : null
      app.stop()
      if (songUrl)
        URL.revokeObjectURL(songUrl)
      songFile = file
      songUrl = URL.createObjectURL(file)
      st.song = { name: file.name, size: file.size }
      st.songLoaded = true
      if (!want) {
        st.shots = []
        st.cuts = []
        st.captions = []
        st.zones = []
        st.pins = []
        undos.clear()
        st.selected = -1
        st.project = null
      }
      else if (want.name !== file.name || want.size !== file.size) {
        ctx.ui.toast('That isn’t the song this project was made with', { detail: 'The cuts are kept, but may not land on its beats.' })
      }
      changed()
      await run('Reading the song', async () => {
        await songAnalysis()
        await loadPlayer()
      })
    },

    async pickPmv(id: string) {
      await ready
      app.stop()
      pmvHandle?.close()
      pmvHandle = null
      pmvActions = null
      st.pmv = id
      st.shots = []
      st.cuts = []
      st.captions = []
      st.zones = []
      st.pins = []
      undos.clear()
      st.selected = -1
      st.project = null
      st.analysis = null
      rawAnalysis = null
      analysisKey = ''
      player.unload()
      changed()
    },

    plan: () => makePlan(st.seed),
    reshuffle: () => makePlan(newSeed()),

    select(i: number) {
      st.selected = i
      changed()
    },

    toggleLock(i: number) {
      const c = st.shots[i]
      if (!c)
        return
      snapshot(c.locked ? 'Unlock' : 'Lock')
      const shots = [...st.shots]
      shots[i] = { ...c, locked: !c.locked }
      if (!shots[i].locked)
        delete shots[i].locked
      // The cuts as shown don't change: only what a reshuffle may touch.
      setShots(shots, st.cuts)
    },

    async another(i: number, quiet = false) {
      await run('Picking another clip', async (gen) => {
        if (!clips.length)
          await prepare(st.seed)
        if (gen !== generation)
          return
        const attempt = (repicks.get(i) ?? 0) + 1
        repicks.set(i, attempt)
        const c = repick(planInput(st.seed), st.shots, i, attempt)
        if (!c) {
          ctx.ui.toast('No other clip fits this cut.')
          return
        }
        if (!quiet)
          snapshot('Another clip')
        const shots = [...st.shots]
        shots[i] = c
        setShots(shots)
      })
    },

    async play() {
      if (!st.cuts.length || player.state().empty)
        return
      if (exportRun) {
        ctx.ui.toast('A video is being exported', { detail: 'The PMV plays here again once the export is done or cancelled.' })
        return
      }
      if (player.state().playing) {
        player.pause()
        sendUpdate()
        return
      }
      try {
        if (!(await follow()))
          ctx.ui.toast('playhound won’t follow it right now, so your device stays still', { detail: 'It may be keeping unsaved script edits. The picture and the sound play anyway.' })
      }
      catch (err) {
        ctx.ui.toast(err instanceof Error ? err.message : String(err), { tone: 'error' })
        return
      }
      await player.play()
      sendUpdate()
    },

    seek(t: number) {
      player.seek(t)
      sendUpdate()
    },

    /** Play from planned cut (or deck run) i. */
    playFrom(i: number) {
      const c = st.shots[i]
      if (!c)
        return
      player.seek(c.start)
      sendUpdate()
      if (!player.state().playing)
        void app.play()
    },

    /** The theme or its accent changed: a flash in the accent takes the new colour. An export keeps the one it began with. */
    retheme() {
      if (st.export || st.settings.fx.flashColor !== 'accent' || !st.cuts.length)
        return
      const accent = getComputedStyle(document.documentElement).getPropertyValue('--accent').trim() || '#e0559a'
      if (accent === flashColor)
        return
      flashColor = accent
      player.setFx(fxPlan, flashColor)
    },

    stop() {
      player.stop()
      unfollow()
      changed()
    },

    async saveFunscript() {
      try {
        const actions = await deviceActions()
        if (!actions) {
          ctx.ui.toast('There is no script to save yet.')
          return
        }
        const name = fileBase(st.project?.name ?? title())
        const ok = await ctx.files.save(`${name}.funscript`, funscript(actions, name), { mime: 'application/json' })
        if (ok)
          ctx.ui.toast('Script saved', { tone: 'success' })
      }
      catch (err) {
        ctx.ui.toast(err instanceof Error ? err.message : String(err), { tone: 'error' })
      }
    },

    // ─── Export ────────────────────────────────────────────────────────────
    /** The video format the recorder here takes for that size and rate, or null when it can't record. */
    exportFormat(size: ExportSize, fps: ExportFps): ExportFormat | null {
      const MR = typeof MediaRecorder === 'function' ? MediaRecorder : null
      return pickFormat(MR ? m => MR.isTypeSupported(m) : null, size, fps)
    },
    /** What is being recorded, for a preview; null when nothing is. */
    exportCanvas: () => exportRun?.canvas ?? null,

    /** Record the PMV to a video file, in real time. Its device script is kept to save beside it. */
    async startExport(size: ExportSize, fps: ExportFps, realtime = false) {
      // One at a time: st.export is there from the first click until it's put away.
      if (exportRun || st.export || !st.cuts.length || st.busy)
        return
      const format = app.exportFormat(size, fps)
      if (!format) {
        ctx.ui.toast('This version of playhound can’t record video.', { tone: 'error' })
        return
      }
      if (st.settings.mode === 'make' && !songFile) {
        ctx.ui.toast(st.song ? `Pick “${st.song.name}” again to export this project.` : 'Pick a song first.')
        return
      }
      const duration = player.state().duration || st.analysis?.duration || st.cuts[st.cuts.length - 1].end
      const name = fileBase(st.project?.name ?? title())
      exportFile = null
      st.export = { phase: 'opening', size, fps, format, time: 0, duration, name, hasScript: false }
      changed()
      // The sound on a link of its own: the page's player and the export don't share one.
      let src: string
      let release: () => void
      if (st.settings.mode === 'make') {
        src = URL.createObjectURL(songFile!)
        release = () => URL.revokeObjectURL(src)
      }
      else {
        const h = st.pmv ? await ctx.library.open(st.pmv) : null
        if (!h || h.kind === 'hls') {
          h?.close()
          st.export = null
          changed()
          ctx.ui.toast(h ? 'That PMV streams as HLS: phpmv can’t record its sound.' : 'That PMV isn’t in the library any more.', { tone: 'error' })
          return
        }
        src = h.url
        release = () => h.close()
      }
      // The script as the device plays it now: what goes beside the video.
      let actions: Action[] | null = null
      try {
        actions = await deviceActions()
      }
      catch (err) {
        ctx.log('no device script for the export:', err)
      }
      // Evening out the clips' sound: every clip measured first, so the file has them all evened.
      await evenDone().catch(err => ctx.log('evening out before the export:', err))
      // Cancelled (or put away) while getting ready.
      if (!st.export) {
        release()
        return
      }
      app.stop()
      st.export = { ...st.export, hasScript: !!actions }
      const css = getComputedStyle(document.documentElement)
      let run: ExportRun
      try {
        run = startExport({
          src,
          cuts: st.cuts,
          duration,
          fx: fxPlan,
          flashColor,
          captions: captionPlan,
          calm: calmCaptions,
          fill: st.settings.fill,
          clipSound: st.settings.clipSound,
          clipLevels: levelMap(),
          size,
          fps,
          format,
          font: getComputedStyle(document.body).fontFamily || 'sans-serif',
          accent: css.getPropertyValue('--accent').trim() || '#e0559a',
          camera: cameraPlan,
          beat: beatPlan,
          hits: hitPlan,
          song: st.settings.mode === 'make' ? songFile ?? undefined : undefined,
          fast: !realtime,
        }, {
          open: id => ctx.library.open(id),
          log: (...a) => ctx.log(...a),
          title: id => titles.get(id) ?? id,
          onProgress(p) {
            if (!st.export || exportRun !== run)
              return
            st.export = { ...st.export, phase: p.phase, time: p.time, mode: p.mode, speed: p.speed, why: p.why, step: p.step }
            changed()
          },
        })
      }
      catch (err) {
        release()
        st.export = { ...st.export, phase: 'failed', error: err instanceof Error ? err.message : String(err) }
        changed()
        return
      }
      exportRun = run
      changed()
      try {
        const r = await run.done
        if (!r) {
          st.export = null
          return
        }
        exportFile = { blob: r.blob, offsetMs: r.offsetMs, actions }
        st.export = { ...st.export!, phase: 'done', time: duration, bytes: r.blob.size, lateS: r.lateS, skipped: r.skipped.map(id => titles.get(id) ?? id), mode: r.fast ? 'fast' : 'realtime', why: r.why, took: r.took }
        ctx.log(`exported ${format.mime} (${r.mime}), ${r.blob.size} bytes ${r.fast ? 'the fast way' : `in real time${r.why ? ` (${r.why})` : ''}`} in ${r.took.toFixed(1)} s; the song starts ${r.offsetMs} ms in; ${r.lateS.toFixed(2)} s late`)
        ctx.ui.toast('Your PMV video is ready to save', { tone: 'success' })
      }
      catch (err) {
        ctx.log('export failed:', err)
        if (st.export)
          st.export = { ...st.export, phase: 'failed', error: err instanceof Error ? err.message : String(err) }
      }
      finally {
        if (exportRun === run)
          exportRun = null
        release()
        changed()
      }
    },

    /** Stop recording; nothing is kept. */
    cancelExport() {
      if (exportRun) {
        exportRun.cancel()
      }
      else if (st.export?.phase === 'opening') {
        st.export = null
        changed()
      }
    },

    /** Save the exported video where the user picks (from a click). */
    async saveExportVideo() {
      const e = st.export
      if (!exportFile || !e)
        return
      try {
        if (await ctx.files.save(`${e.name}.${e.format.ext}`, exportFile.blob, { mime: exportFile.blob.type })) {
          st.export = { ...e, savedVideo: true }
          ctx.ui.toast('Video saved', { tone: 'success' })
          changed()
        }
      }
      catch (err) {
        ctx.ui.toast(err instanceof Error ? err.message : String(err), { tone: 'error' })
      }
    },

    /** Save the device script beside it, lined up with the video's start (from a click). */
    async saveExportScript() {
      const e = st.export
      if (!exportFile?.actions || !e)
        return
      try {
        const text = funscript(shiftActions(exportFile.actions, exportFile.offsetMs), e.name)
        if (await ctx.files.save(`${e.name}.funscript`, text, { mime: 'application/json' })) {
          st.export = { ...e, savedScript: true }
          ctx.ui.toast('Script saved', { tone: 'success' })
          changed()
        }
      }
      catch (err) {
        ctx.ui.toast(err instanceof Error ? err.message : String(err), { tone: 'error' })
      }
    },

    /** Put the export away: a running one is cancelled, a made video let go. */
    closeExport() {
      exportRun?.cancel()
      exportFile = null
      st.export = null
      changed()
    },

    // ─── Projects ──────────────────────────────────────────────────────────
    async projects(): Promise<Project[]> {
      return parseProjects(await ctx.storage.get('projects'))
    },

    /** There are cuts not saved as they are (a new plan, a swap, a lock, other settings). */
    dirty: () => st.shots.length > 0 && projectSignature(st.settings, st.seed, st.shots, st.captions, st.zones, st.pins) !== savedSig,

    /** Save the plan: over the open project, or as a new one. */
    async saveProject(name: string, asNew = false) {
      if (!st.cuts.length)
        return
      const list = await app.projects()
      const id = st.project?.id && !asNew ? st.project.id : `${Date.now().toString(36)}${Math.floor(Math.random() * 1e6).toString(36)}`
      const p: Project = {
        v: 1,
        id,
        name: name.trim() || title(),
        savedAt: Date.now(),
        settings: st.settings,
        seed: st.seed,
        song: st.settings.mode === 'make' ? st.song : null,
        pmv: st.settings.mode === 'revideo' ? st.pmv : null,
        duration: player.state().duration || st.cuts[st.cuts.length - 1].end,
        shots: st.shots,
        cuts: st.cuts,
        captions: st.captions,
        zones: st.zones,
        pins: st.pins,
      }
      await ctx.storage.set('projects', upsert(list, p))
      note(f => void f.saved++)
      st.project = { id: p.id, name: p.name }
      savedSig = projectSignature(st.settings, st.seed, st.shots, st.captions, st.zones, st.pins)
      ctx.ui.toast(`Saved “${p.name}”`, { tone: 'success' })
      changed()
    },

    async renameProject(id: string, name: string) {
      const list = await app.projects()
      const p = list.find(q => q.id === id)
      if (!p || !name.trim())
        return
      p.name = name.trim().slice(0, 120)
      await ctx.storage.set('projects', list)
      if (st.project?.id === id)
        st.project = { id, name: p.name }
      changed()
    },

    async deleteProject(id: string) {
      const list = (await app.projects()).filter(p => p.id !== id)
      await ctx.storage.set('projects', list)
      if (st.project?.id === id)
        st.project = null
      changed()
    },

    async openProject(p: Project) {
      await ready
      app.stop()
      st.settings = { ...p.settings }
      player.setFill(st.settings.fill)
      applyClipSound()
      saveSettings()
      st.seed = p.seed
      st.project = { id: p.id, name: p.name }
      st.selected = -1
      st.captions = p.captions
      st.zones = p.zones
      st.pins = p.pins
      undos.clear()
      clips = []
      display = []
      repicks.clear()
      if (p.settings.mode === 'revideo' && p.pmv) {
        pmvHandle?.close()
        pmvHandle = null
        pmvActions = null
        st.pmv = p.pmv
        st.analysis = null
        rawAnalysis = null
        analysisKey = ''
        player.unload()
        setShots(p.shots, p.cuts)
        await run('Opening the project', async () => {
          await pmvAnalysis()
          await loadPlayer()
        })
      }
      else if (p.song) {
        const same = songFile && songFile.name === p.song.name && songFile.size === p.song.size
        setShots(p.shots, p.cuts)
        if (same) {
          await loadPlayer()
        }
        else {
          songFile = null
          if (songUrl)
            URL.revokeObjectURL(songUrl)
          songUrl = null
          st.song = p.song
          st.songLoaded = false
          st.analysis = null
          rawAnalysis = null
          analysisKey = ''
          player.unload()
          ctx.ui.toast(`Pick “${p.song.name}” to play this project`)
        }
        player.setCuts(st.cuts)
      }
      savedSig = projectSignature(st.settings, st.seed, st.shots, st.captions, st.zones, st.pins)
      changed()
    },

    // ─── Your clips ────────────────────────────────────────────────────────
    /** Whether this playhound hands over the user's clips (2.3.2, plugin API 9). */
    clipsApi,
    /** The user's clips and clip lists (empty on an older playhound). */
    clipLibrary,
    /** Goes up whenever a clip or a list changes: the page reads them again. */
    clipsVersion: () => clipsVersion,

    // ─── Steering ──────────────────────────────────────────────────────────
    /** The song's drops, builds and breakdowns (from the analysis, before a plan too). */
    partSpans(): PartSpan[] {
      return st.analysis ? partSpans(songFacts(st.analysis)) : spans
    },
    /**
     * Paint a stretch of the timeline with a rule (a new one, or a change to
     * one by its id), or with null take it away; the plan follows at once,
     * locked cuts kept, and Ctrl+Z puts it back.
     */
    async paint(zone: Partial<Zone> & { id?: string }, remove = false): Promise<string | null> {
      const was = zone.id ? st.zones.find(z => z.id === zone.id) : undefined
      if (remove && !was)
        return null
      let id: string | null = null
      if (remove) {
        snapshot('Stretch cleared')
        st.zones = st.zones.filter(z => z.id !== was!.id)
      }
      else {
        const next = readZones([{ ...(was ?? { cuts: 'set', tags: [], keep: false }), ...zone, id: was?.id ?? `${Date.now().toString(36)}${Math.floor(Math.random() * 1e4).toString(36)}` }])[0]
        if (!next)
          return null
        snapshot(was ? 'Stretch changed' : 'Stretch painted')
        st.zones = was ? st.zones.map(z => (z.id === was.id ? next : z)) : [...st.zones, next]
        id = next.id
      }
      changed()
      if (st.shots.length)
        await makePlan(st.seed, undefined, false)
      return id
    },
    /** Pin the planned cut i's piece to open every drop, build or breakdown; the plan follows. */
    async pin(i: number, part: Pin['part']) {
      const c = st.shots[i]
      if (!c)
        return
      snapshot('Pinned')
      const id = `${Date.now().toString(36)}${Math.floor(Math.random() * 1e4).toString(36)}`
      st.pins = [...st.pins.filter(p => !(p.part === part && p.video === c.video && Math.abs(p.from - c.from) < 1)), { id, video: c.video, from: c.from, to: c.from + sourceSpan(c), part, title: titles.get(c.video) ?? c.video }]
      changed()
      await makePlan(st.seed, undefined, false)
    },
    async unpin(id: string) {
      if (!st.pins.some(p => p.id === id))
        return
      snapshot('Unpinned')
      st.pins = st.pins.filter(p => p.id !== id)
      changed()
      if (st.shots.length)
        await makePlan(st.seed, undefined, false)
    },
    /** The part of the song around t that "Reshuffle this part" plans again. */
    partAround(t: number) {
      const d = player.state().duration || st.analysis?.duration || 0
      return partAround(t, app.partSpans(), st.zones, d)
    },
    /** Other clips for the part of the song around t (a drop, a painted stretch…); the rest, and locked cuts, stay. */
    async reshufflePart(t: number) {
      const part = app.partAround(t)
      await run('Planning', async (gen) => {
        if (!clips.length)
          await prepare(st.seed)
        if (gen !== generation)
          return
        const outside = (c: Cut) => c.end <= part.start + 0.02 || c.start >= part.end - 0.02
        // Kept for this plan only: the cuts outside the part, as if locked.
        const held = new Set<string>()
        const key = (c: Cut) => `${c.start.toFixed(3)}|${c.lane ?? -1}|${c.panel ?? -1}`
        const keep = st.shots.filter(c => c.locked || outside(c)).map((c) => {
          if (!c.locked)
            held.add(key(c))
          return { ...c, locked: true }
        })
        if (keep.length === st.shots.length) {
          ctx.ui.toast('Every cut there is locked.')
          return
        }
        const planned = planFull(planInput(newSeed(), keep))
        const shots = planned.cuts.map((c) => {
          if (!held.has(key(c)))
            return c
          const { locked: _l, ...rest } = c
          return rest
        })
        snapshot('Reshuffle this part')
        repicks.clear()
        setShots(shots)
        tellLeft(planned)
      })
    },
    /** Where the planned cut's clip strokes bottom out, song seconds (for the timeline, zoomed in). */
    strokeTimes(c: Cut): number[] {
      const p = profiles.get(c.video)
      if (!p || !c.ratio)
        return []
      const out: number[] = []
      const span = sourceSpan(c)
      for (let k = firstStrokeFrom(p.strokes, c.from - 0.02); k < p.strokes.length && p.strokes[k].start <= c.from + span; k++) {
        const t = c.start + (p.strokes[k].start - c.from) / c.rate
        if (t >= c.start - 0.02 && t <= c.end)
          out.push(t)
      }
      return out
    },
    /** Where the device's strokes bottom out at the last plan, song seconds. */
    deviceBottoms: () => bottoms,

    // ─── Captions ──────────────────────────────────────────────────────────
    /** Add a caption at `at` (song seconds); returns its id. */
    addCaption(at: number, text = '', patch: Partial<Caption> = {}): string {
      const c: Caption = { ...CAPTION_DEFAULTS, id: captionId(), at: Math.max(0, at), text, ...patch }
      snapshot('Caption added')
      typingCaption = null
      setCaptions([...st.captions, c])
      return c.id
    },
    updateCaption(id: string, patch: Partial<Caption>) {
      // Typing is one step; anything else is a step of its own.
      const typing = Object.keys(patch).length === 1 && patch.text !== undefined
      if (!typing || typingCaption !== id)
        snapshot('Caption changed')
      typingCaption = typing ? id : null
      setCaptions(st.captions.map(c => (c.id === id ? { ...c, ...patch, id } : c)))
    },
    removeCaption(id: string) {
      if (!st.captions.some(c => c.id === id))
        return
      snapshot('Caption removed')
      typingCaption = null
      setCaptions(st.captions.filter(c => c.id !== id))
      ctx.ui.toast('Caption removed', { detail: 'Ctrl+Z brings it back.' })
    },
    /** A caption left blank goes when its editor closes (its adding isn't worth an undo step). */
    dropIfEmpty(id: string | null) {
      const left = dropIfEmpty(st.captions, id)
      if (left.length === st.captions.length)
        return false
      if (undos.peek() === 'Caption added' || undos.peek() === 'Caption changed')
        undos.undo()
      typingCaption = null
      setCaptions(left)
      return true
    },
    /** A caption on every drop without one. Returns how many were added. */
    captionDrops(text = 'DROP'): number {
      if (!st.analysis)
        return 0
      const next = captionsOnDrops(songFacts(st.analysis).drops, st.captions, text, () => captionId())
      if (next.length === st.captions.length)
        return 0
      snapshot('Captions on every drop')
      const before = st.captions.length
      setCaptions(next)
      return st.captions.length - before
    },
    removeAllCaptions() {
      if (!st.captions.length)
        return
      snapshot('All captions removed')
      setCaptions([])
      ctx.ui.toast('All captions removed', { detail: 'Ctrl+Z brings them back.' })
    },

    /** Undo the last cut or caption edit (or reshuffle). What it undid, or null. */
    undo(): string | null {
      const u = undos.undo()
      if (!u)
        return null
      typingCaption = null
      prefs = u.state.prefs
      savePrefs()
      if (u.state.settings) {
        st.settings = u.state.settings
        saveSettings()
        applyClipSound()
        applyTempo()
        musicActions = null
        if (ext?.active)
          refollow()
      }
      st.captions = u.state.captions
      st.zones = u.state.zones
      st.pins = u.state.pins
      setShots(u.state.shots, u.state.cuts)
      ctx.ui.toast(`Undone: ${u.label}`)
      return u.label
    },
    canUndo: () => undos.peek(),

    // ─── Likes and bans ────────────────────────────────────────────────────
    prefs: () => prefs,
    /** More like this: the planned cut i's video, and that piece of it, come up more in later plans. */
    async like(i: number) {
      const c = st.shots[i]
      if (!c)
        return
      prefs = { ...prefs, likes: addPref(prefs.likes, { key: await keyFor(c.video), from: c.from, to: c.from + sourceSpan(c), title: titles.get(c.video) ?? c.video }) }
      savePrefs()
      ctx.ui.toast('More like this, from now on', { tone: 'success', detail: titles.get(c.video) })
      changed()
    },
    /** Never this bit: that piece of the video is left out from now on, and this cut gets another clip. */
    async ban(i: number) {
      const c = st.shots[i]
      if (!c)
        return
      snapshot('Never this bit')
      prefs = { ...prefs, bans: addPref(prefs.bans, { key: await keyFor(c.video), from: c.from, to: c.from + sourceSpan(c), title: titles.get(c.video) ?? c.video }) }
      savePrefs()
      changed()
      await app.another(i, true)
    },
    /** Whether the planned cut i's piece is one of the likes (once its video's fingerprint is known). */
    liked(i: number): boolean {
      const c = st.shots[i]
      const key = c && fps.get(c.video)
      if (!c || !key)
        return false
      const to = c.from + sourceSpan(c)
      return prefs.likes.some(p => p.key === key && p.from < to && c.from < p.to)
    },

    // ─── Each clip's own sound ─────────────────────────────────────────────
    /** The planned cut i's clip's own sound: its volume and whether it's muted (full and on for one never set). */
    clipLevel(i: number): ClipLevel {
      const c = st.shots[i]
      const key = c && fps.get(c.video)
      return (key && levels[key]) || { level: 1 }
    },
    /**
     * Set the planned cut i's clip's own sound, for every PMV it's in (by its
     * video's fingerprint). Unmuting a clip turned down to nothing brings it
     * back to full; turning one up unmutes it.
     */
    async setClipLevel(i: number, patch: { level?: number, muted?: boolean }) {
      const c = st.shots[i]
      if (!c)
        return
      const key = await keyFor(c.video)
      const was = levels[key] ?? { level: 1 }
      let level = Math.round(Math.max(0, Math.min(MAX_CLIP, patch.level ?? was.level)) * 100) / 100
      let muted = patch.muted ?? was.muted ?? false
      if (patch.level !== undefined && level > 0)
        muted = false
      if (patch.muted === false && level <= 0)
        level = 1
      const next = { ...levels }
      if (level === 1 && !muted)
        delete next[key]
      else
        next[key] = { level, ...(muted ? { muted } : {}), title: titles.get(c.video) ?? c.video }
      const unmuted = heardAt(levels[key]) === 0 && heardAt(next[key]) > 0
      levels = next
      void ctx.storage.set('clipLevels', levels).catch(() => {})
      pushLevels()
      // A muted clip isn't measured: it is once it's heard again.
      if (unmuted && st.settings.evenClips)
        void evenOut()
      changed()
    },
    /** Every clip whose sound was set, to look over. */
    clipLevels: () => levels,
    /** What evening out gives the planned cut i's clip (a factor), or null when it isn't evened (off, or not measured yet). */
    evenGain(i: number): number | null {
      const c = st.shots[i]
      return c && evenKnown.has(c.video) ? evenGains.get(c.video) ?? 1 : null
    },
    /** Back to full and unmuted: one clip (by its key in clipLevels) or every one. */
    resetClipLevels(key?: string) {
      const next = { ...levels }
      if (key)
        delete next[key]
      levels = key ? next : {}
      void ctx.storage.set('clipLevels', levels).catch(() => {})
      pushLevels()
      if (st.settings.evenClips)
        void evenOut()
      changed()
    },
    removePref(kind: 'likes' | 'bans', index: number) {
      prefs = { ...prefs, [kind]: prefs[kind].filter((_, k) => k !== index) }
      savePrefs()
      changed()
    },
    clearPrefs(kind: 'likes' | 'bans') {
      prefs = { ...prefs, [kind]: [] }
      savePrefs()
      changed()
    },

    /** Forget the song (Make): back to step 1. */
    removeSong() {
      app.stop()
      if (songUrl)
        URL.revokeObjectURL(songUrl)
      songUrl = null
      songFile = null
      st.song = null
      st.songLoaded = false
      st.analysis = null
      rawAnalysis = null
      analysisKey = ''
      st.shots = []
      st.cuts = []
      st.captions = []
      st.zones = []
      st.pins = []
      undos.clear()
      st.selected = -1
      st.project = null
      player.unload()
      changed()
    },

    /** Play a clip's source video in playhound's own player, from `at` seconds. Stops the PMV. */
    async openSource(video: string, at: number) {
      app.stop()
      try {
        if (!(await ctx.playback.play(video))) {
          ctx.ui.toast('That video isn’t in the library any more.', { tone: 'error' })
          return
        }
        setTimeout(() => ctx.player.seek(at), 600)
      }
      catch (err) {
        ctx.ui.toast(err instanceof Error ? err.message : String(err), { tone: 'error' })
      }
    },

    destroy() {
      // A measuring run still going stops at its next clip.
      evenGen++
      exportRun?.cancel()
      exportRun = null
      exportFile = null
      unfollow()
      clearTimeout(refollowTimer)
      player.destroy()
      pmvHandle?.close()
      pmvHandle = null
      if (songUrl)
        URL.revokeObjectURL(songUrl)
      songUrl = null
      listeners.clear()
    },
  }
  return app
}
