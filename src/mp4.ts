/**
 * A small MP4 writer for the export's own encoders (codecs.ts): one H.264
 * track and one AAC track, the samples kept in the order the encoders hand
 * them out (sound and picture interleaved as they come) and the index (moov)
 * put in front of them at the end, so the file starts playing before it has
 * all loaded and any player can seek in it.
 *
 * Pure: the caller keeps the samples' bytes, in the order it added them; this
 * works out where each lands in the file and writes the boxes around them.
 * Every sample is its own chunk (one offset each), which keeps the tables
 * simple at the cost of a few bytes per sample.
 */

export interface Mp4Video {
  width: number
  height: number
  /** The encoder's avcC (WebCodecs' decoderConfig.description). */
  config: Uint8Array
  /** The last frame's length, µs (the others run to the next one). */
  frame: number
}

export interface Mp4Audio {
  sampleRate: number
  channels: number
  /** The encoder's AudioSpecificConfig (decoderConfig.description). */
  config: Uint8Array
  /** Samples of encoder delay (priming) at the start: an edit list skips them. */
  skip: number
  /** Bits a second, for the decoder's buffer hints. */
  bitrate: number
}

interface Sample {
  size: number
  /** Presentation time, µs. */
  time: number
  key: boolean
  /** Where its bytes start, counted from the first sample's. */
  at: number
}

/** The picture's clock: 90 kHz divides every common frame rate's frame into whole ticks. */
const VIDEO_SCALE = 90_000
/** The movie's own clock (durations in the header and the edit lists), ms. */
const MOVIE_SCALE = 1000

// ─── Bytes ───────────────────────────────────────────────────────────────────

class Out {
  readonly a: number[] = []
  u8(...v: number[]) {
    for (const x of v)
      this.a.push(x & 255)
    return this
  }

  u16(v: number) {
    this.a.push((v >>> 8) & 255, v & 255)
    return this
  }

  u32(v: number) {
    this.a.push((v >>> 24) & 255, (v >>> 16) & 255, (v >>> 8) & 255, v & 255)
    return this
  }

  u64(v: number) {
    return this.u32(Math.floor(v / 2 ** 32)).u32(v % 2 ** 32)
  }

  str(s: string) {
    for (let i = 0; i < s.length; i++)
      this.a.push(s.charCodeAt(i) & 255)
    return this
  }

  bytes(...parts: Uint8Array[]) {
    for (const b of parts) {
      for (let i = 0; i < b.length; i++)
        this.a.push(b[i])
    }
    return this
  }
}

const bytes = (fn: (o: Out) => void): Uint8Array => {
  const o = new Out()
  fn(o)
  return Uint8Array.from(o.a)
}

function box(type: string, ...parts: Uint8Array[]): Uint8Array {
  const n = parts.reduce((s, p) => s + p.length, 8)
  const out = new Uint8Array(n)
  new DataView(out.buffer).setUint32(0, n)
  for (let i = 0; i < 4; i++)
    out[4 + i] = type.charCodeAt(i)
  let at = 8
  for (const p of parts) {
    out.set(p, at)
    at += p.length
  }
  return out
}

const full = (type: string, version: number, flags: number, ...parts: Uint8Array[]) =>
  box(type, bytes(o => o.u8(version, flags >>> 16, flags >>> 8, flags)), ...parts)

const MATRIX = [0x10000, 0, 0, 0, 0x10000, 0, 0, 0, 0x40000000]
const matrix = (o: Out) => MATRIX.forEach(x => o.u32(x))

/** An MPEG-4 descriptor (esds), its length in the four-byte form players all take. */
function descriptor(tag: number, ...parts: Uint8Array[]): Uint8Array {
  const n = parts.reduce((s, p) => s + p.length, 0)
  return bytes(o => o.u8(tag, 0x80 | ((n >>> 21) & 127), 0x80 | ((n >>> 14) & 127), 0x80 | ((n >>> 7) & 127), n & 127).bytes(...parts))
}

// ─── Timing ──────────────────────────────────────────────────────────────────

interface Timing {
  /** Decode-time steps, one per sample, in the track's units. */
  deltas: number[]
  /** Presentation minus decode time, per sample (all 0 without reordered frames). */
  offsets: number[]
  /** Where the track's presentation starts in its own timeline (skipped by an edit list). */
  start: number
  /** Its first picture or sound in the movie, in the track's units (an empty edit before it). */
  lead: number
}

/**
 * Decode and presentation times from the samples' presentation times, in
 * decode order. An encoder that reorders frames hands them out with their
 * times out of order: the decode times are then the presentation times
 * sorted, held back far enough that no frame shows before it is decoded,
 * and an edit list takes that hold back off again.
 */
export function trackTiming(times: readonly number[], scale: number, last: number): Timing {
  const pts = times.map(t => Math.round(t * scale / 1e6))
  if (!pts.length)
    return { deltas: [], offsets: [], start: 0, lead: 0 }
  const sorted = [...pts].sort((a, b) => a - b)
  let hold = 0
  pts.forEach((p, k) => (hold = Math.max(hold, sorted[k] - p)))
  const deltas = sorted.map((d, k) => (k + 1 < sorted.length ? sorted[k + 1] - d : Math.max(1, Math.round(last * scale / 1e6))))
  const offsets = pts.map((p, k) => p - sorted[k] + hold)
  return { deltas, offsets, start: hold, lead: Math.max(0, sorted[0]) }
}

/** [count, value] runs, as stts and ctts store them. */
function runs(values: readonly number[]): [number, number][] {
  const out: [number, number][] = []
  for (const v of values) {
    const r = out[out.length - 1]
    if (r && r[1] === v)
      r[0]++
    else
      out.push([1, v])
  }
  return out
}

// ─── The writer ──────────────────────────────────────────────────────────────

export interface Mp4Writer {
  /** A sample of track 0 (the picture) or 1 (the sound), in the order it will sit in the file. */
  add: (track: 0 | 1, size: number, time: number, key: boolean) => void
  /** Bytes of samples so far. */
  readonly size: number
  /** How many samples each track has. */
  counts: () => [number, number]
  /** What goes before the samples: ftyp, moov and the mdat header. */
  head: (video: Mp4Video, audio: Mp4Audio | null) => Uint8Array
}

export function createMp4(): Mp4Writer {
  const tracks: [Sample[], Sample[]] = [[], []]
  let size = 0

  function stbl(entry: Uint8Array, list: Sample[], t: Timing, base: number, video: boolean): Uint8Array {
    const sync = video && list.some(s => !s.key) ? list.flatMap((s, i) => (s.key ? [i + 1] : [])) : null
    return box('stbl',
      full('stsd', 0, 0, bytes(o => o.u32(1)), entry),
      full('stts', 0, 0, bytes((o) => {
        const r = runs(t.deltas)
        o.u32(r.length)
        r.forEach(([n, d]) => o.u32(n).u32(d))
      })),
      ...(sync
        ? [full('stss', 0, 0, bytes((o) => {
            o.u32(sync.length)
            sync.forEach(n => o.u32(n))
          }))]
        : []),
      ...(t.offsets.some(x => x !== 0)
        ? [full('ctts', 0, 0, bytes((o) => {
            const r = runs(t.offsets)
            o.u32(r.length)
            r.forEach(([n, d]) => o.u32(n).u32(d))
          }))]
        : []),
      full('stsc', 0, 0, bytes(o => o.u32(1).u32(1).u32(1).u32(1))),
      full('stsz', 0, 0, bytes((o) => {
        o.u32(0).u32(list.length)
        list.forEach(s => o.u32(s.size))
      })),
      full('co64', 0, 0, bytes((o) => {
        o.u32(list.length)
        list.forEach(s => o.u64(base + s.at))
      })),
    )
  }

  /** The edit list: an empty stretch before a late first sample, then the track from `start` on. */
  function edts(t: Timing, scale: number, shown: number): Uint8Array | null {
    if (!t.start && !t.lead)
      return null
    const edits: [number, number][] = []
    if (t.lead)
      edits.push([Math.round(t.lead * MOVIE_SCALE / scale), -1])
    edits.push([shown, t.start])
    return box('edts', full('elst', 0, 0, bytes((o) => {
      o.u32(edits.length)
      edits.forEach(([d, m]) => o.u32(d).u32(m >>> 0).u16(1).u16(0))
    })))
  }

  function trak(id: number, kind: 'video' | 'audio', scale: number, t: Timing, entry: Uint8Array, base: number, width = 0, height = 0): { box: Uint8Array, shown: number } {
    const list = tracks[kind === 'video' ? 0 : 1]
    const media = t.deltas.reduce((s, d) => s + d, 0)
    const shown = Math.round(Math.max(0, media - t.start + t.lead) * MOVIE_SCALE / scale)
    const video = kind === 'video'
    const edit = edts(t, scale, Math.round(Math.max(0, media - t.start) * MOVIE_SCALE / scale))
    const b = box('trak',
      full('tkhd', 0, 3, bytes((o) => {
        o.u32(0).u32(0).u32(id).u32(0).u32(shown).u32(0).u32(0)
        o.u16(0).u16(video ? 0 : 1).u16(video ? 0 : 0x100).u16(0)
        matrix(o)
        o.u32(width * 0x10000).u32(height * 0x10000)
      })),
      ...(edit ? [edit] : []),
      box('mdia',
        full('mdhd', 0, 0, bytes(o => o.u32(0).u32(0).u32(scale).u32(media).u16(0x55C4).u16(0))),
        full('hdlr', 0, 0, bytes(o => o.u32(0).str(video ? 'vide' : 'soun').u32(0).u32(0).u32(0).str(video ? 'VideoHandler' : 'SoundHandler').u8(0))),
        box('minf',
          video ? full('vmhd', 0, 1, bytes(o => o.u16(0).u16(0).u16(0).u16(0))) : full('smhd', 0, 0, bytes(o => o.u16(0).u16(0))),
          box('dinf', full('dref', 0, 0, bytes(o => o.u32(1)), full('url ', 0, 1))),
          stbl(entry, list, t, base, video))))
    return { box: b, shown }
  }

  function moov(video: Mp4Video, audio: Mp4Audio | null, base: number): Uint8Array {
    const vt = trackTiming(tracks[0].map(s => s.time), VIDEO_SCALE, video.frame)
    const avc1 = box('avc1', bytes((o) => {
      o.u8(0, 0, 0, 0, 0, 0).u16(1).u16(0).u16(0).u32(0).u32(0).u32(0)
      o.u16(video.width).u16(video.height).u32(0x480000).u32(0x480000).u32(0).u16(1)
      o.bytes(new Uint8Array(32)).u16(0x18).u16(0xFFFF)
    }), box('avcC', video.config))
    const v = trak(1, 'video', VIDEO_SCALE, vt, avc1, base, video.width, video.height)
    const parts = [v.box]
    let shown = v.shown
    if (audio && tracks[1].length) {
      const sr = audio.sampleRate
      const at = trackTiming(tracks[1].map(s => s.time), sr, 1024 * 1e6 / sr)
      // The encoder's delay comes off the front, as well as any hold back.
      const timing = { ...at, start: at.start + Math.max(0, Math.round(audio.skip)) }
      const esds = full('esds', 0, 0, descriptor(3, bytes(o => o.u16(2).u8(0)),
        descriptor(4, bytes(o => o.u8(0x40, 0x15, 0, 0, 0).u32(audio.bitrate).u32(audio.bitrate)), descriptor(5, audio.config)),
        descriptor(6, bytes(o => o.u8(2)))))
      const mp4a = box('mp4a', bytes((o) => {
        o.u8(0, 0, 0, 0, 0, 0).u16(1).u32(0).u32(0)
        o.u16(audio.channels).u16(16).u16(0).u16(0).u32((sr % 65536) * 0x10000)
      }), esds)
      const a = trak(2, 'audio', sr, timing, mp4a, base)
      parts.push(a.box)
      shown = Math.max(shown, a.shown)
    }
    const mvhd = full('mvhd', 0, 0, bytes((o) => {
      o.u32(0).u32(0).u32(MOVIE_SCALE).u32(shown).u32(0x10000).u16(0x100).u16(0).u32(0).u32(0)
      matrix(o)
      for (let i = 0; i < 6; i++)
        o.u32(0)
      o.u32(parts.length + 1)
    }))
    return box('moov', mvhd, ...parts)
  }

  return {
    add(track, n, time, key) {
      tracks[track].push({ size: n, time, key, at: size })
      size += n
    },
    get size() {
      return size
    },
    counts: () => [tracks[0].length, tracks[1].length],
    head(video, audio) {
      const ftyp = box('ftyp', bytes(o => o.str('isom').u32(0x200).str('isom').str('iso2').str('avc1').str('mp41')))
      // The index's size doesn't depend on the offsets in it (all 64-bit): build it once to measure.
      const probe = moov(video, audio, 0)
      const base = ftyp.length + probe.length + 16
      const mdat = bytes(o => o.u32(1).str('mdat').u64(16 + size))
      const out = new Uint8Array(base)
      out.set(ftyp, 0)
      out.set(moov(video, audio, base), ftyp.length)
      out.set(mdat, ftyp.length + probe.length)
      return out
    },
  }
}
