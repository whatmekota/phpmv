import { makeupUndo, softClipCurve } from './loudness'

/**
 * The clips' own sound through WebAudio, where it can go past full volume:
 * a media element's own volume stops at 100%, a GainNode doesn't. The
 * export always mixes this way; the page only once a clip is to be heard
 * above 100% (turned up, or evened out), and keeps the elements' own
 * volume until then.
 */

/** The limiter's threshold (dBFS) and ratio: it catches the peaks a clip turned up would clip on, and leaves the rest. */
const THRESHOLD_DB = -2
const RATIO = 20
/** The soft ceiling after it takes peaks up to this (×) that slip past the limiter's attack. */
const CEILING_RANGE = 2

/**
 * The clips' sound on its way to `into`: a limiter, then a soft ceiling at
 * full scale, so a loud clip turned up bends instead of crackling. Under
 * the threshold it comes out as it went in. Returns what the clips connect
 * to.
 */
export function clipLimiter(ac: BaseAudioContext, into: AudioNode): AudioNode {
  const comp = ac.createDynamicsCompressor()
  comp.threshold.value = THRESHOLD_DB
  comp.knee.value = 0
  comp.ratio.value = RATIO
  comp.attack.value = 0.002
  comp.release.value = 0.2
  // Its own make-up gain undone, and the signal scaled into the shaper's −1…1.
  const trim = ac.createGain()
  trim.gain.value = makeupUndo(THRESHOLD_DB, RATIO) / CEILING_RANGE
  const ceiling = ac.createWaveShaper()
  ceiling.curve = softClipCurve(2049, CEILING_RANGE)
  ceiling.oversample = '2x'
  comp.connect(trim).connect(ceiling).connect(into)
  return comp
}

/** The page's clip mix: each deck through a gain of its own and the limiter, to the speakers. */
export interface ClipBus {
  readonly ac: AudioContext
  /** Deck i's level (a factor, may be over 1), eased in over a few ms so a cut doesn't click. */
  set: (deck: number, level: number) => void
  close: () => void
}

/** Routes the decks through WebAudio for good (a media element can't be taken back out). Throws where WebAudio isn't there. */
export function openClipBus(decks: readonly HTMLMediaElement[]): ClipBus {
  const ac = new AudioContext()
  const out = clipLimiter(ac, ac.destination)
  const last: number[] = []
  const gains = decks.map((el) => {
    // The gain does the muting from now on: the element plays at full.
    el.muted = false
    el.volume = 1
    const g = ac.createGain()
    g.gain.value = 0
    ac.createMediaElementSource(el).connect(g).connect(out)
    return g
  })
  if (ac.state !== 'running')
    void ac.resume().catch(() => {})
  return {
    ac,
    set(deck, level) {
      const g = gains[deck]
      if (!g || last[deck] === level)
        return
      last[deck] = level
      g.gain.setTargetAtTime(level, ac.currentTime, 0.008)
    },
    close() {
      void ac.close().catch(() => {})
    },
  }
}
