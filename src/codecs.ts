import { createMp4 } from './mp4'

/**
 * The export's own encoders, where WebCodecs has them (Chromium, so
 * Electron): H.264 and AAC, put into an MP4 by mp4.ts.
 *
 * Why not MediaRecorder, which the export falls back to: it stamps each
 * frame with the moment the page captured it, and the page captures when
 * the screen refreshes, so on a 144 Hz screen a 60 fps file came out with
 * its frames 14 and 21 ms apart by turns (judder), and where the screen
 * stalled a moment (a clip being opened) the file had a hole. Its frames
 * also reached the file 70 to 140 ms after their sound, a different amount
 * every time. Here the caller stamps every frame with the song's time
 * (frame n is the picture at n / fps seconds of song), and places the sound
 * by the song's time too: the frames are evenly spaced, nothing is missing,
 * and the song starts exactly at the file's start.
 */

export interface Codecs {
  /** The canvas as it is now, as frame `n`. */
  frame: (canvas: HTMLCanvasElement, n: number) => void
  /** Frame `n` the same picture as the one before (nothing new was drawn in its time). */
  hold: (n: number) => void
  /** Whether a frame has been given yet. */
  readonly started: boolean
  /** Sound from frame `at` of the file's sound on, a Float32Array per channel. */
  sound: (planes: readonly Float32Array[], at: number) => void
  /** Waits while more than `max` frames (or blocks of sound) wait for their encoder: the fast export never has one left out. */
  ready: (max: number) => Promise<void>
  readonly sampleRate: number
  /** Everything encoded, and the file put together. */
  finish: () => Promise<{ blob: Blob, mime: string, dropped: number }>
  close: () => void
  /** What it encodes with, for the log. */
  label: string
}

export interface CodecOptions {
  width: number
  height: number
  fps: number
  /** H.264 codec strings to try, best first. */
  video: string[]
  bitrate: number
  sampleRate: number
  audioBitrate: number
  onError: (err: Error) => void
  log: (...args: unknown[]) => void
}

const CHANNELS = 2
/** A keyframe every this many seconds: any player can seek in the file quickly. */
const KEY_EVERY = 2
/**
 * Frames waiting for the encoder before more are left out: each holds a
 * picture on the GPU (8 MB at 1080p), and an encoder this far behind isn't
 * catching up. A hardware encoder at 1080p60 backed up to 12 for a third of
 * a second now and then, while a clip was opened; it caught up after. A
 * frame left out makes the one before last longer: the timing stays right.
 */
const MAX_QUEUE = 24

const copy = (d: AllowSharedBufferSource): Uint8Array =>
  d instanceof ArrayBuffer || (typeof SharedArrayBuffer !== 'undefined' && d instanceof SharedArrayBuffer)
    ? new Uint8Array(d.slice(0))
    : new Uint8Array((d as ArrayBufferView).buffer.slice((d as ArrayBufferView).byteOffset, (d as ArrayBufferView).byteOffset + (d as ArrayBufferView).byteLength))

function withTimeout<T>(p: Promise<T>, ms: number, what: string): Promise<T> {
  return Promise.race([p, new Promise<T>((_, rej) => setTimeout(() => rej(new Error(`${what} took too long`)), ms))])
}

/** The video encoder settings that work here, tried with a frame for real (a "supported" one can still fail to start). */
async function pickVideo(o: CodecOptions, probe: HTMLCanvasElement): Promise<VideoEncoderConfig | null> {
  for (const hardwareAcceleration of ['prefer-hardware', 'no-preference'] as const) {
    for (const codec of o.video) {
      const config: VideoEncoderConfig = {
        codec,
        width: o.width,
        height: o.height,
        bitrate: o.bitrate,
        framerate: o.fps,
        hardwareAcceleration,
        latencyMode: 'quality',
        bitrateMode: 'variable',
        avc: { format: 'avc' },
      }
      try {
        if (!(await VideoEncoder.isConfigSupported(config)).supported)
          continue
        let got = false
        let failed: unknown = null
        const enc = new VideoEncoder({
          output: (_, meta) => (got ||= !!meta?.decoderConfig?.description),
          error: e => (failed = e),
        })
        enc.configure(config)
        const f = new VideoFrame(probe, { timestamp: 0 })
        enc.encode(f, { keyFrame: true })
        f.close()
        await withTimeout(enc.flush(), 5000, 'The video encoder')
        enc.close()
        if (got && !failed)
          return config
      }
      catch (err) {
        o.log(`export: ${codec} (${hardwareAcceleration}) won't encode here:`, err)
      }
    }
  }
  return null
}

/**
 * How many samples the AAC encoder puts before the sound (its priming): a
 * click encoded and decoded again comes out that much later. The file's
 * edit list takes them off, or the sound would run that much behind the
 * picture and the script.
 */
async function audioDelay(config: AudioEncoderConfig): Promise<number> {
  const n = 8192
  const at = 1000
  const data = new Float32Array(n * config.numberOfChannels)
  for (let c = 0; c < config.numberOfChannels; c++)
    data[c * n + at] = 0.9
  const chunks: EncodedAudioChunk[] = []
  let decoderConfig: AudioDecoderConfig | undefined
  const enc = new AudioEncoder({
    output: (chunk, meta) => {
      chunks.push(chunk)
      decoderConfig ??= meta?.decoderConfig
    },
    error: () => {},
  })
  enc.configure(config)
  const a = new AudioData({ format: 'f32-planar', sampleRate: config.sampleRate, numberOfFrames: n, numberOfChannels: config.numberOfChannels, timestamp: 0, data })
  enc.encode(a)
  a.close()
  await withTimeout(enc.flush(), 5000, 'The audio encoder')
  enc.close()
  if (!decoderConfig || !chunks.length)
    throw new Error('the audio encoder gave nothing')
  const out: Float32Array[] = []
  const dec = new AudioDecoder({
    output: (d) => {
      const b = new Float32Array(d.numberOfFrames)
      d.copyTo(b, { planeIndex: 0, format: 'f32-planar' })
      out.push(b)
      d.close()
    },
    error: () => {},
  })
  dec.configure(decoderConfig)
  for (const c of chunks)
    dec.decode(c)
  await withTimeout(dec.flush(), 5000, 'The audio decoder')
  dec.close()
  let best = -1
  let peak = 0
  let i = 0
  for (const b of out) {
    for (let k = 0; k < b.length; k++, i++) {
      if (Math.abs(b[k]) > peak) {
        peak = Math.abs(b[k])
        best = i
      }
    }
  }
  if (best < 0 || peak < 0.1)
    throw new Error('the click did not come back')
  return Math.max(0, best - at)
}

/** WebCodecs' encoders for the export, or null where they (or H.264 and AAC) aren't to be had. */
export async function openCodecs(o: CodecOptions, probe: HTMLCanvasElement): Promise<Codecs | null> {
  if (typeof VideoEncoder !== 'function' || typeof AudioEncoder !== 'function' || typeof VideoFrame !== 'function' || typeof AudioData !== 'function')
    return null
  const audioConfig: AudioEncoderConfig = { codec: 'mp4a.40.2', sampleRate: o.sampleRate, numberOfChannels: CHANNELS, bitrate: o.audioBitrate }
  try {
    if (!(await AudioEncoder.isConfigSupported(audioConfig)).supported)
      return null
  }
  catch {
    return null
  }
  const videoConfig = await pickVideo(o, probe)
  if (!videoConfig)
    return null
  let skip = 0
  try {
    skip = typeof AudioDecoder === 'function' ? await audioDelay(audioConfig) : 0
  }
  catch (err) {
    // Not knowing it costs the sound a few tens of ms against the picture, not the export.
    o.log('export: the AAC encoder’s delay could not be measured:', err)
  }

  const frameUs = 1e6 / o.fps
  const stamp = (n: number) => Math.round(n * frameUs)
  const mux = createMp4()
  /** The samples' bytes in the order the writer was given them: arrays, gathered into Blobs as they pile up. */
  const parts: Blob[] = []
  let pending: Uint8Array[] = []
  let pendingBytes = 0
  const keep = (b: Uint8Array) => {
    pending.push(b)
    pendingBytes += b.length
    if (pendingBytes > 16 << 20)
      gather()
  }
  const gather = () => {
    if (pending.length)
      parts.push(new Blob(pending as BlobPart[]))
    pending = []
    pendingBytes = 0
  }
  let avcC: Uint8Array | null = null
  let asc: Uint8Array | null = null
  let failed = false
  const fail = (what: string) => (e: DOMException) => {
    if (failed)
      return
    failed = true
    o.onError(new Error(`The ${what} encoder stopped: ${e?.message || 'it failed'}.`))
  }

  const venc = new VideoEncoder({
    output(chunk, meta) {
      if (meta?.decoderConfig?.description)
        avcC = copy(meta.decoderConfig.description)
      const b = new Uint8Array(chunk.byteLength)
      chunk.copyTo(b)
      mux.add(0, b.length, chunk.timestamp, chunk.type === 'key')
      keep(b)
    },
    error: fail('video'),
  })
  venc.configure(videoConfig)
  const aenc = new AudioEncoder({
    output(chunk, meta) {
      if (meta?.decoderConfig?.description)
        asc = copy(meta.decoderConfig.description)
      const b = new Uint8Array(chunk.byteLength)
      chunk.copyTo(b)
      mux.add(1, b.length, chunk.timestamp, true)
      keep(b)
    },
    error: fail('audio'),
  })
  aenc.configure(audioConfig)

  let last: VideoFrame | null = null
  let lastKey = -Infinity
  let keyDue = true
  let dropped = 0
  let closed = false
  const keyEvery = KEY_EVERY * o.fps

  /** A frame to the encoder, unless it is too far behind (then it is left out). */
  function encode(f: VideoFrame, n: number): void {
    if (venc.encodeQueueSize > MAX_QUEUE) {
      dropped++
      return
    }
    const key = keyDue || n - lastKey >= keyEvery
    venc.encode(f, { keyFrame: key })
    if (key) {
      lastKey = n
      keyDue = false
    }
  }

  function close() {
    if (closed)
      return
    closed = true
    last?.close()
    last = null
    for (const enc of [venc, aenc]) {
      try {
        if (enc.state !== 'closed')
          enc.close()
      }
      catch {}
    }
  }

  return {
    label: `WebCodecs ${videoConfig.codec} (${videoConfig.hardwareAcceleration}), AAC (delay ${skip})`,
    sampleRate: o.sampleRate,
    get started() {
      return !!last
    },
    frame(canvas, n) {
      if (closed || failed)
        return
      const f = new VideoFrame(canvas, { timestamp: stamp(n), duration: Math.round(frameUs) })
      encode(f, n)
      last?.close()
      last = f
    },
    hold(n) {
      if (closed || failed || !last)
        return
      const f = new VideoFrame(last, { timestamp: stamp(n), duration: Math.round(frameUs) })
      encode(f, n)
      f.close()
    },
    async ready(max) {
      while (!closed && !failed && (venc.encodeQueueSize > max || aenc.encodeQueueSize > max * 4)) {
        await new Promise<void>((res) => {
          const done = () => {
            venc.removeEventListener('dequeue', done)
            aenc.removeEventListener('dequeue', done)
            res()
          }
          venc.addEventListener('dequeue', done)
          aenc.addEventListener('dequeue', done)
          setTimeout(done, 50)
        })
      }
    },
    sound(planes, at) {
      if (closed || failed || !planes.length || !planes[0].length)
        return
      const n = planes[0].length
      const data = new Float32Array(n * CHANNELS)
      for (let c = 0; c < CHANNELS; c++)
        data.set(planes[Math.min(c, planes.length - 1)], c * n)
      const a = new AudioData({ format: 'f32-planar', sampleRate: o.sampleRate, numberOfFrames: n, numberOfChannels: CHANNELS, timestamp: Math.round(at * 1e6 / o.sampleRate), data })
      aenc.encode(a)
      a.close()
    },
    async finish() {
      last?.close()
      last = null
      await venc.flush()
      await aenc.flush()
      close()
      if (!avcC)
        throw new Error('The video encoder gave nothing.')
      gather()
      const head = mux.head(
        { width: o.width, height: o.height, config: avcC, frame: frameUs },
        asc ? { sampleRate: o.sampleRate, channels: CHANNELS, config: asc, skip, bitrate: o.audioBitrate } : null,
      )
      return { blob: new Blob([head as BlobPart, ...parts], { type: 'video/mp4' }), mime: `video/mp4;codecs=${videoConfig.codec},mp4a.40.2`, dropped }
    },
    close,
  }
}

// ─── The sound, as it is mixed ───────────────────────────────────────────────

/**
 * An AudioWorklet that hands the mix to the page in blocks, each with the
 * AudioContext frame it starts at: the exporter places them in the file by
 * the song's time. It outputs silence (it is connected only so it runs).
 */
const TAP = `
class PhpmvTap extends AudioWorkletProcessor {
  constructor() {
    super()
    this.on = true
    this.port.onmessage = () => { this.on = false }
    this.fresh()
  }
  fresh() {
    this.l = new Float32Array(2048)
    this.r = new Float32Array(2048)
    this.n = 0
    this.at = -1
  }
  send() {
    this.port.postMessage({ at: this.at, l: this.l.subarray(0, this.n), r: this.r.subarray(0, this.n) }, [this.l.buffer, this.r.buffer])
    this.fresh()
  }
  process(inputs) {
    const ch = inputs[0] || []
    const len = ch[0] ? ch[0].length : 128
    if (this.n + len > this.l.length)
      this.send()
    if (this.at < 0)
      this.at = currentFrame
    if (ch[0]) {
      this.l.set(ch[0], this.n)
      this.r.set(ch[1] || ch[0], this.n)
    }
    this.n += len
    if (this.n >= this.l.length)
      this.send()
    return this.on
  }
}
registerProcessor('phpmv-tap', PhpmvTap)
`

export interface Tap {
  /** What to capture: connect sources to it. */
  input: AudioNode
  stop: () => void
}

/** The tap on `ac`: every block of what reaches it, with the context frame it starts at. Null where there are no worklets. */
export async function openTap(ac: AudioContext, onBlock: (at: number, planes: Float32Array[]) => void): Promise<Tap | null> {
  if (!ac.audioWorklet)
    return null
  const url = URL.createObjectURL(new Blob([TAP], { type: 'text/javascript' }))
  try {
    await ac.audioWorklet.addModule(url)
  }
  finally {
    URL.revokeObjectURL(url)
  }
  const node = new AudioWorkletNode(ac, 'phpmv-tap', {
    numberOfInputs: 1,
    numberOfOutputs: 1,
    outputChannelCount: [1],
    channelCount: CHANNELS,
    channelCountMode: 'explicit',
    channelInterpretation: 'speakers',
  })
  node.port.onmessage = (e: MessageEvent<{ at: number, l: Float32Array, r: Float32Array }>) => onBlock(e.data.at, [e.data.l, e.data.r])
  // Silence out, but pulled along with everything else.
  node.connect(ac.destination)
  return {
    input: node,
    stop() {
      node.port.postMessage('stop')
      node.port.onmessage = null
      node.disconnect()
    },
  }
}
