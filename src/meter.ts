import { BLOCK_S, gatedLoudness } from './loudness'

/**
 * Measures how loud a stretch of a clip is, for evening out the clips'
 * sound. A browser can't decode a piece of a video file on its own, so the
 * clip plays, unheard, at 4× (the fastest a browser keeps the sound at)
 * through WebAudio: K-weighting filters and a worklet that sums the power,
 * 400 ms of the clip at a time (BS.1770, roughly: loudness.ts gates it).
 * A stretch of 12 s takes about 3 s; app.ts keeps every result.
 */

/** How fast the clip plays while measured. Chrome mutes the sound past 4×. */
const RATE = 4
/** Clips measured at once. */
const LANES = 2
/** Giving up on a clip that won't load, seek or play, ms. */
const LOAD_MS = 15_000
const STALL_MS = 5_000

const METER = `
class PhpmvMeter extends AudioWorkletProcessor {
  constructor() {
    super()
    this.ss = 0
    this.n = 0
    this.on = true
    this.port.onmessage = () => { this.on = false }
  }
  process(inputs) {
    const ch = inputs[0] || []
    const len = ch.length ? ch[0].length : 128
    for (const c of ch) {
      let s = 0
      for (let i = 0; i < c.length; i++)
        s += c[i] * c[i]
      this.ss += s
    }
    this.n += len
    if (this.n >= 1024) {
      this.port.postMessage({ ss: this.ss, n: this.n })
      this.ss = 0
      this.n = 0
    }
    return this.on
  }
}
registerProcessor('phpmv-meter', PhpmvMeter)
`

export interface Meter {
  /**
   * The rough loudness (LUFS) of `url` from `from` to `to` seconds; null
   * when it's silent (or has no sound), undefined when it couldn't be
   * measured (it wouldn't load or play, or another site won't let its sound
   * be read).
   */
  measure: (url: string, from: number, to: number) => Promise<number | null | undefined>
  /** Let the clips and the AudioContext go. */
  close: () => void
}

interface Lane {
  el: HTMLAudioElement
  node: AudioWorkletNode
  src: string
  busy: boolean
}

function isLocal(url: string) {
  return url.startsWith('blob:') || url.startsWith('data:') || (typeof location !== 'undefined' && url.startsWith(location.origin))
}

/** Resolves on `ok`, rejects on `bad` or after `ms`. */
function once(el: HTMLMediaElement, ok: string, ms: number): Promise<void> {
  return new Promise((resolve, reject) => {
    const off = () => {
      clearTimeout(timer)
      el.removeEventListener(ok, yes)
      el.removeEventListener('error', no)
    }
    const yes = () => {
      off()
      resolve()
    }
    const no = () => {
      off()
      reject(new Error(el.error?.message || 'it would not load'))
    }
    const timer = setTimeout(() => {
      off()
      reject(new Error(`no ${ok} in ${ms / 1000} s`))
    }, ms)
    el.addEventListener(ok, yes)
    el.addEventListener('error', no)
  })
}

export function createMeter(log: (...args: unknown[]) => void): Meter {
  let ac: AudioContext | null = null
  let lanes: Lane[] = []
  let opening: Promise<void> | null = null
  const waiting: (() => void)[] = []
  let closed = false

  async function open() {
    ac = new AudioContext({ latencyHint: 'playback' })
    const url = URL.createObjectURL(new Blob([METER], { type: 'text/javascript' }))
    try {
      await ac.audioWorklet.addModule(url)
    }
    finally {
      URL.revokeObjectURL(url)
    }
    for (let i = 0; i < LANES; i++) {
      const el = new Audio()
      el.preload = 'auto'
      // K-weighting (BS.1770): the low end rolled off, the top lifted 4 dB.
      const low = ac.createBiquadFilter()
      low.type = 'highpass'
      low.frequency.value = 38.13
      low.Q.value = 0.5
      const top = ac.createBiquadFilter()
      top.type = 'highshelf'
      top.frequency.value = 1681.97
      top.gain.value = 4
      const node = new AudioWorkletNode(ac, 'phpmv-meter', { numberOfInputs: 1, numberOfOutputs: 1, outputChannelCount: [1], channelCountMode: 'max' })
      ac.createMediaElementSource(el).connect(low).connect(top).connect(node)
      // Silence out (the worklet writes nothing), connected only so it runs.
      node.connect(ac.destination)
      lanes.push({ el, node, src: '', busy: false })
    }
  }

  async function take(): Promise<Lane | null> {
    if (closed)
      return null
    opening ??= open()
    await opening
    for (;;) {
      if (closed)
        return null
      const free = lanes.find(l => !l.busy)
      if (free) {
        free.busy = true
        return free
      }
      await new Promise<void>(r => waiting.push(r))
    }
  }
  function give(lane: Lane) {
    lane.busy = false
    waiting.shift()?.()
  }

  async function run(lane: Lane, url: string, from: number, to: number): Promise<number | null | undefined> {
    const ctx = ac!
    if (ctx.state !== 'running')
      await ctx.resume().catch(() => {})
    if (ctx.state !== 'running')
      return undefined
    const { el, node } = lane
    if (lane.src !== url) {
      lane.src = url
      // Another site's sound reads as silence without CORS: ask for it, and fail rather than measure nothing.
      el.crossOrigin = isLocal(url) ? null : 'anonymous'
      el.src = url
      await once(el, 'loadedmetadata', LOAD_MS)
    }
    const end = Math.min(to, Number.isFinite(el.duration) ? el.duration : to)
    if (!(end - from > 0.05))
      return undefined
    el.pause()
    el.preservesPitch = true
    el.defaultPlaybackRate = RATE
    el.playbackRate = RATE
    el.currentTime = from
    await once(el, 'seeked', LOAD_MS)
    const blockFrames = Math.max(256, Math.round((BLOCK_S * ctx.sampleRate) / RATE))
    const blocks: number[] = []
    let ss = 0
    let n = 0
    let started = false
    return new Promise((resolve) => {
      let lastT = el.currentTime
      let lastMove = performance.now()
      const done = (v: number | null | undefined) => {
        clearInterval(watch)
        node.port.onmessage = null
        el.pause()
        resolve(v)
      }
      node.port.onmessage = (e: MessageEvent<{ ss: number, n: number }>) => {
        if (!started)
          return
        ss += e.data.ss
        n += e.data.n
        if (n >= blockFrames) {
          blocks.push(ss / n)
          ss = 0
          n = 0
        }
        if (el.currentTime >= end - 0.02 || el.ended) {
          if (n > blockFrames / 4)
            blocks.push(ss / n)
          done(gatedLoudness(blocks))
        }
      }
      const watch = setInterval(() => {
        if (el.currentTime !== lastT) {
          lastT = el.currentTime
          lastMove = performance.now()
        }
        else if (performance.now() - lastMove > STALL_MS) {
          done(undefined)
        }
      }, 250)
      el.play().then(() => {
        started = true
      }, (err) => {
        log('meter: would not play', err)
        done(undefined)
      })
    })
  }

  return {
    async measure(url, from, to) {
      const lane = await take().catch((err) => {
        log('meter: no WebAudio here', err)
        return null
      })
      if (!lane)
        return undefined
      try {
        return await run(lane, url, Math.max(0, from), to)
      }
      catch (err) {
        log('meter: could not measure', err)
        lane.src = ''
        return undefined
      }
      finally {
        give(lane)
      }
    },
    close() {
      closed = true
      for (const l of lanes) {
        l.node.port.postMessage('stop')
        l.node.port.onmessage = null
        l.el.pause()
        l.el.removeAttribute('src')
        l.el.load()
      }
      lanes = []
      while (waiting.length)
        waiting.shift()?.()
      void ac?.close().catch(() => {})
      ac = null
    },
  }
}
