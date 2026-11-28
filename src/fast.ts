import type { Bytes, Movie, Track } from './demux'
import type { Cut } from './planner'
import type { MediaHandle } from './types'
import { clipLimiter } from './bus'
import { keyBefore, readMovie } from './demux'
import { deckGains } from './mix'
import { offlineSpans } from './offline'

/**
 * The fast export's reading and decoding: each clip read in pieces (its
 * index, then its samples as they're needed), its picture decoded with
 * WebCodecs straight to the frame each moment needs, and the sound mixed
 * offline. Nothing plays: the export draws frame after frame as fast as the
 * computer goes, usually several times faster than real time.
 *
 * Whatever this can't read (a clip that isn't an MP4, a picture the
 * computer can't decode this way, a site that won't be read in pieces), it
 * says why, and the export records in real time instead.
 */

// ─── Bytes ───────────────────────────────────────────────────────────────────

/** How much is read at once, past what is asked for: the next samples are usually right after. */
const WINDOW = 4 << 20

/** A file read in pieces: by ranged requests where it takes them (a blob: link, playhound's stream proxy), else a Blob. */
export async function openBytes(url: string): Promise<Bytes | null> {
  try {
    const r = await fetch(url, { headers: { Range: 'bytes=0-15' } })
    if (r.status === 206) {
      const total = Number((r.headers.get('Content-Range') ?? '').split('/')[1])
      await r.arrayBuffer()
      if (Number.isFinite(total) && total > 0) {
        return {
          size: total,
          async read(o, n) {
            const end = Math.min(total, o + n) - 1
            if (end < o)
              return new Uint8Array(0)
            const res = await fetch(url, { headers: { Range: `bytes=${o}-${end}` } })
            if (res.status !== 206 && !(res.status === 200 && o === 0))
              throw new Error(`reading the clip answered ${res.status}`)
            return new Uint8Array(await res.arrayBuffer())
          },
        }
      }
    }
    if (url.startsWith('blob:') && r.ok) {
      const blob = r.status === 206 ? await (await fetch(url)).blob() : await r.blob()
      return { size: blob.size, read: async (o, n) => new Uint8Array(await blob.slice(o, o + n).arrayBuffer()) }
    }
    await r.body?.cancel().catch(() => {})
  }
  catch {}
  return null
}

/** The same file with a window of it kept: one read serves the samples after it. */
export function windowed(base: Bytes, size = WINDOW): Bytes {
  let start = 0
  let data: Uint8Array | null = null
  return {
    size: base.size,
    async read(o, n) {
      if (data && o >= start && o + n <= start + data.length)
        return data.subarray(o - start, o - start + n)
      if (n >= size)
        return base.read(o, n)
      start = o
      data = await base.read(o, Math.min(size, base.size - o))
      return data.subarray(0, n)
    },
  }
}

// ─── Clips ───────────────────────────────────────────────────────────────────

export interface FastClip {
  video: string
  handle: MediaHandle
  bytes: Bytes
  movie: Movie
  config: VideoDecoderConfig
  /** Null when it has no sound (or the export doesn't need it). */
  audio: AudioDecoderConfig | null
}

const videoConfig = (t: Track): VideoDecoderConfig => ({
  codec: t.codec,
  ...(t.description ? { description: t.description } : {}),
  codedWidth: t.width,
  codedHeight: t.height,
  optimizeForLatency: true,
})

const audioConfig = (t: Track): AudioDecoderConfig => ({
  codec: t.codec,
  sampleRate: t.sampleRate,
  numberOfChannels: t.channels || 2,
  ...(t.description ? { description: t.description } : {}),
})

/** What a codec string is, for telling someone why it can't be read. */
export function codecName(codec: string): string {
  return codec.startsWith('hvc1') || codec.startsWith('hev1') ? 'HEVC' : codec.startsWith('avc') ? 'H.264' : codec.startsWith('vp09') ? 'VP9' : codec.startsWith('av01') ? 'AV1' : codec
}

/**
 * A clip opened for the fast export, or why it can't be: `sound` when its
 * sound is needed too.
 */
export async function openClip(video: string, open: (id: string) => Promise<MediaHandle | null>, sound: boolean): Promise<FastClip | { why: string }> {
  const handle = await open(video).catch(() => null)
  if (!handle)
    return { why: 'isn’t in the library any more' }
  const fail = (why: string) => {
    handle.close()
    return { why }
  }
  if (handle.kind === 'hls')
    return fail('streams as HLS')
  const bytes = await openBytes(handle.url)
  if (!bytes)
    return fail('comes from a site that won’t let it be read in pieces')
  const movie = await readMovie(windowed(bytes, 1 << 20)).catch(() => null)
  if (!movie?.video)
    return fail('isn’t an MP4 phpmv can read')
  const config = videoConfig(movie.video)
  try {
    if (!(await VideoDecoder.isConfigSupported(config)).supported)
      return fail(`is ${codecName(movie.video.codec)}, which this computer can’t decode that way`)
  }
  catch {
    return fail(`is ${codecName(movie.video.codec)}, which this computer can’t decode that way`)
  }
  let audio: AudioDecoderConfig | null = null
  if (sound && movie.audio) {
    audio = audioConfig(movie.audio)
    try {
      if (!(await AudioDecoder.isConfigSupported(audio)).supported)
        return fail('has sound this computer can’t decode that way')
    }
    catch {
      return fail('has sound this computer can’t decode that way')
    }
  }
  return { video, handle, bytes, movie, config, audio }
}

// ─── Pictures ────────────────────────────────────────────────────────────────

/** Within this of a frame's time counts as at it, seconds. */
const EPS = 1e-4

/**
 * One deck's decoder: hands out the frame for a moment of its clip, going
 * forward from where it is, or from the keyframe before when it has to jump
 * (backwards, or far enough ahead that starting over is quicker).
 * Calls run one after another. The frame handed out stays good until the
 * next call.
 */
export class FrameReader {
  private clip: FastClip | null = null
  private bytes: Bytes | null = null
  private dec: VideoDecoder | null = null
  private next = 0
  private frames: VideoFrame[] = []
  private best: VideoFrame | null = null
  private flushing = false
  private ended = false
  private gen = 0
  private error: Error | null = null
  private wake: (() => void) | null = null
  private chain: Promise<unknown> = Promise.resolve()
  /** Song time it was last used, for letting an idle decoder go. */
  used = 0

  get video(): string | null {
    return this.clip?.video ?? null
  }

  /** The frame at time s of `clip` (its own timeline), or null if it has none. */
  at(clip: FastClip, s: number): Promise<VideoFrame | null> {
    const p = this.chain.then(() => this.frameAt(clip, s))
    this.chain = p.catch(() => {})
    return p
  }

  private ping() {
    const w = this.wake
    this.wake = null
    w?.()
  }

  private start(clip: FastClip) {
    this.drop()
    this.dec?.close()
    this.clip = clip
    this.bytes = windowed(clip.bytes)
    const gen = ++this.gen
    this.dec = new VideoDecoder({
      output: (f) => {
        if (gen !== this.gen) {
          f.close()
          return
        }
        let i = this.frames.length
        while (i > 0 && this.frames[i - 1].timestamp > f.timestamp)
          i--
        this.frames.splice(i, 0, f)
        this.ping()
      },
      error: (e) => {
        this.error = new Error(`decoding ${clip.video} stopped: ${e?.message || 'the decoder failed'}`)
        this.ping()
      },
    })
    this.dec.addEventListener('dequeue', () => this.ping())
    this.dec.configure(clip.config)
    this.next = 0
    this.flushing = false
    this.ended = false
  }

  private drop() {
    for (const f of this.frames)
      f.close()
    this.frames = []
    this.best?.close()
    this.best = null
  }

  /** A new decoder from the keyframe before s (outputs on their way from the old one are dropped). */
  private seek(s: number) {
    this.start(this.clip!)
    this.next = keyBefore(this.clip!.movie.video!.samples, s)
  }

  private async feed() {
    const dec = this.dec!
    const samples = this.clip!.movie.video!.samples
    while (dec.decodeQueueSize < 6 && this.frames.length < 6 && this.next < samples.length) {
      const smp = samples[this.next++]
      const data = await this.bytes!.read(smp.offset, smp.size)
      if (this.error || dec.state !== 'configured')
        return
      dec.decode(new EncodedVideoChunk({ type: smp.key ? 'key' : 'delta', timestamp: Math.round(smp.time * 1e6), duration: Math.round(smp.duration * 1e6), data }))
    }
    if (this.next >= samples.length && !this.flushing) {
      this.flushing = true
      const gen = this.gen
      dec.flush().then(() => {
        if (gen === this.gen) {
          this.ended = true
          this.ping()
        }
      }, () => {})
    }
  }

  private waitOutput(): Promise<void> {
    return new Promise<void>((res, rej) => {
      const timer = setTimeout(() => {
        this.wake = null
        rej(new Error(`decoding ${this.clip?.video} got stuck`))
      }, 15_000)
      this.wake = () => {
        clearTimeout(timer)
        res()
      }
    })
  }

  private async frameAt(clip: FastClip, s: number): Promise<VideoFrame | null> {
    if (this.error)
      throw this.error
    if (this.clip !== clip || !this.dec || this.dec.state === 'closed')
      this.start(clip)
    const samples = clip.movie.video!.samples
    const us = (s + EPS) * 1e6
    // Backwards, or a keyframe ahead before s: start again from the keyframe before s.
    const pos = this.best ? this.best.timestamp : this.frames[0]?.timestamp ?? -Infinity
    const key = keyBefore(samples, s)
    if (pos > us || key > this.next + 4 || (!this.best && !this.frames.length && this.next === 0 && key > 0))
      this.seek(s)
    for (;;) {
      if (this.error)
        throw this.error
      while (this.frames.length && this.frames[0].timestamp <= us) {
        this.best?.close()
        this.best = this.frames.shift()!
      }
      if (this.frames.length)
        return this.best ?? this.frames[0]
      if (this.ended)
        return this.best
      const before = this.frames.length
      await this.feed()
      if (this.frames.length === before && !this.ended && !this.error)
        await this.waitOutput()
    }
  }

  /** Let the decoder go (it starts again when next asked). */
  sleep() {
    const p = this.chain.then(() => {
      this.drop()
      this.dec?.close()
      this.dec = null
      this.clip = null
    })
    this.chain = p.catch(() => {})
  }

  close() {
    this.gen++
    this.drop()
    try {
      this.dec?.close()
    }
    catch {}
    this.dec = null
  }
}

// ─── Sound ───────────────────────────────────────────────────────────────────

/** Planes of float samples. */
interface Planes { rate: number, data: Float32Array<ArrayBuffer>[], start: number }

/** A track's sound from `from` to `to` seconds (all of it with no range), decoded. */
export async function decodeSound(bytes: Bytes, track: Track, config: AudioDecoderConfig, from = 0, to = Infinity): Promise<Planes> {
  const samples = track.samples
  let i0 = 0
  while (i0 < samples.length && samples[i0].time + samples[i0].duration < from)
    i0++
  // Two frames before, decoded and thrown away: a sound decoder needs the frame before to start clean.
  const lead = Math.min(i0, 2)
  i0 -= lead
  let i1 = i0
  while (i1 < samples.length && samples[i1].time <= to)
    i1++
  const out: Float32Array[][] = []
  let frames = 0
  let rate = track.sampleRate
  let skipped = 0
  let err: Error | null = null
  const dec = new AudioDecoder({
    output: (d) => {
      if (skipped < lead) {
        skipped++
        d.close()
        return
      }
      rate = d.sampleRate
      const ch: Float32Array[] = []
      for (let c = 0; c < Math.max(2, d.numberOfChannels); c++) {
        const b = new Float32Array(d.numberOfFrames)
        d.copyTo(b, { planeIndex: Math.min(c, d.numberOfChannels - 1), format: 'f32-planar' })
        ch.push(b)
      }
      frames += d.numberOfFrames
      out.push(ch)
      d.close()
    },
    error: e => (err = new Error(e?.message || 'the sound decoder failed')),
  })
  dec.configure(config)
  const win = windowed(bytes)
  for (let i = i0; i < i1; i++) {
    const s = samples[i]
    const data = await win.read(s.offset, s.size)
    dec.decode(new EncodedAudioChunk({ type: 'key', timestamp: Math.round(s.time * 1e6), duration: Math.round(s.duration * 1e6), data }))
    if (dec.decodeQueueSize > 64)
      await new Promise<void>(r => dec.addEventListener('dequeue', () => r(), { once: true }))
    if (err)
      break
  }
  await dec.flush().catch(() => {})
  dec.close()
  if (err)
    throw err
  const data = [new Float32Array(frames), new Float32Array(frames)]
  let at = 0
  for (const ch of out) {
    data[0].set(ch[0], at)
    data[1].set(ch[1], at)
    at += ch[0].length
  }
  return { rate, data, start: samples[i0 + lead]?.time ?? from }
}

export interface MixJob {
  cuts: readonly Cut[]
  /** The song as decoded. */
  song: AudioBuffer
  /** Seconds: the file's length. */
  length: number
  clipSound: number
  clipLevels: ReadonlyMap<string, number>
  clips: ReadonlyMap<string, FastClip>
  sampleRate: number
}

/**
 * The file's sound, mixed offline: the song, and the clip on screen's own
 * sound at the Clip sound level through the clips' limiter, as the page
 * mixes it (mix.ts), each clip at its cut's speed (resampled, as the
 * real-time export plays it).
 */
export async function mixSound(job: MixJob): Promise<AudioBuffer> {
  const frames = Math.max(1, Math.ceil(job.length * job.sampleRate))
  const ac = new OfflineAudioContext(2, frames, job.sampleRate)
  const song = ac.createBufferSource()
  song.buffer = job.song
  song.connect(ac.destination)
  song.start(0)
  if (job.clipSound > 0) {
    const out = clipLimiter(ac, ac.destination)
    for (const sp of offlineSpans(job.cuts, job.length)) {
      const own = sp.cuts.map(i => job.clipLevels.get(job.cuts[i].video) ?? 1)
      const gains = deckGains(sp.cuts.length, sp.cuts.map((_, k) => k), job.clipSound, own)
      for (let k = 0; k < sp.cuts.length; k++) {
        const cut = job.cuts[sp.cuts[k]]
        const clip = job.clips.get(cut.video)
        if (!(gains[k] > 0) || !clip?.audio || !clip.movie.audio)
          continue
        const p = await decodeSound(clip.bytes, clip.movie.audio, clip.audio, sp.from[k] - 0.1, sp.to[k] + 0.2)
        if (!p.data[0].length)
          continue
        const buf = ac.createBuffer(2, p.data[0].length, p.rate)
        buf.copyToChannel(p.data[0], 0)
        buf.copyToChannel(p.data[1], 1)
        const src = ac.createBufferSource()
        src.buffer = buf
        for (const [at, rate, ramp] of sp.rates[k]) {
          if (ramp)
            src.playbackRate.linearRampToValueAtTime(rate, at)
          else
            src.playbackRate.setValueAtTime(rate, at)
        }
        const g = ac.createGain()
        g.gain.value = 0
        g.gain.setTargetAtTime(gains[k], sp.start, 0.004)
        g.gain.setTargetAtTime(0, sp.end, 0.004)
        src.connect(g).connect(out)
        src.start(sp.start, Math.max(0, sp.from[k] - p.start))
        src.stop(Math.min(job.length, sp.end + 0.05))
      }
    }
  }
  return ac.startRendering()
}

/** A song (an audio file, or a video's sound) decoded at `rate`. */
export async function decodeSong(src: Blob | string, rate: number, log: (...a: unknown[]) => void): Promise<AudioBuffer | null> {
  const ac = new OfflineAudioContext(2, 1, rate)
  // A video's sound from its MP4, read in pieces: decodeAudioData would want all of a big file in memory.
  if (typeof src === 'string' || (src.size > 64 << 20)) {
    const bytes = typeof src === 'string' ? await openBytes(src) : { size: src.size, read: async (o: number, n: number) => new Uint8Array(await src.slice(o, o + n).arrayBuffer()) }
    if (bytes) {
      const movie = await readMovie(windowed(bytes, 1 << 20)).catch(() => null)
      if (movie?.audio) {
        try {
          const config = audioConfig(movie.audio)
          if ((await AudioDecoder.isConfigSupported(config)).supported) {
            const p = await decodeSound(bytes, movie.audio, config)
            // On the track's own timeline, as a player plays it: the encoder's priming before 0 cut off, a late start padded.
            const shift = Math.round(p.start * p.rate)
            const len = Math.max(1, p.data[0].length + shift)
            const buf = ac.createBuffer(2, len, p.rate)
            for (let c = 0; c < 2; c++) {
              const d = shift < 0 ? p.data[c].subarray(-shift) : p.data[c]
              buf.copyToChannel(d, c, Math.max(0, shift))
            }
            return buf
          }
        }
        catch (err) {
          log('export: the song’s sound could not be decoded from its MP4:', err)
        }
      }
      if (bytes.size > 400 << 20)
        return null
      const all = await bytes.read(0, bytes.size)
      return ac.decodeAudioData(all.slice().buffer).catch(() => null)
    }
    return null
  }
  return ac.decodeAudioData(await src.arrayBuffer()).catch(() => null)
}
