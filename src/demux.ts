/**
 * Reading an MP4 (or MOV) for the fast export: where each sample of the
 * picture and the sound is, when it shows, which are keyframes, and what
 * WebCodecs needs to decode them (the codec string and its configuration).
 * Only the index (moov) is read; the samples are read as they are needed.
 *
 * Pure but for the reading: give it a way to read bytes. A fragmented MP4
 * (its samples indexed in fragments, not in moov) isn't read here: the
 * export records such a clip in real time instead.
 */

export interface Sample {
  /** Byte offset and size in the file. */
  offset: number
  size: number
  /** Presentation time, seconds (on the clip's own timeline, as a video element shows it). */
  time: number
  /** Its length, seconds. */
  duration: number
  key: boolean
}

export interface Track {
  kind: 'video' | 'audio'
  /** The WebCodecs codec string: avc1.64001f, hvc1.1.6.L120.90, vp09.00.40.08, av01.0.08M.08, mp4a.40.2. */
  codec: string
  /** avcC, hvcC, av1C or the AudioSpecificConfig. */
  description?: Uint8Array
  /** In decode order (the file's). */
  samples: Sample[]
  width: number
  height: number
  sampleRate: number
  channels: number
  /** Seconds. */
  duration: number
}

export interface Movie {
  video: Track | null
  audio: Track | null
}

export interface Bytes {
  size: number
  read: (offset: number, length: number) => Promise<Uint8Array>
}

class R {
  constructor(public b: Uint8Array, public p = 0) {}
  get left() {
    return this.b.length - this.p
  }

  u8() {
    return this.b[this.p++]
  }

  u16() {
    const v = (this.b[this.p] << 8) | this.b[this.p + 1]
    this.p += 2
    return v
  }

  u24() {
    const v = (this.b[this.p] << 16) | (this.b[this.p + 1] << 8) | this.b[this.p + 2]
    this.p += 3
    return v
  }

  u32() {
    const v = ((this.b[this.p] << 24) >>> 0) + ((this.b[this.p + 1] << 16) | (this.b[this.p + 2] << 8) | this.b[this.p + 3])
    this.p += 4
    return v
  }

  i32() {
    const v = this.u32()
    return v > 0x7FFFFFFF ? v - 0x100000000 : v
  }

  u64() {
    return this.u32() * 2 ** 32 + this.u32()
  }

  str(n: number) {
    let s = ''
    for (let i = 0; i < n; i++)
      s += String.fromCharCode(this.b[this.p + i])
    this.p += n
    return s
  }

  skip(n: number) {
    this.p += n
  }

  bytes(n: number) {
    const out = this.b.subarray(this.p, this.p + n)
    this.p += n
    return out
  }
}

interface Box { type: string, start: number, end: number, body: number }

/** The boxes inside b from `from` to `to`. */
function boxes(b: Uint8Array, from = 0, to = b.length): Box[] {
  const out: Box[] = []
  let p = from
  while (p + 8 <= to) {
    const r = new R(b, p)
    let size = r.u32()
    const type = r.str(4)
    if (size === 1) {
      size = r.u64()
    }
    else if (size === 0) {
      size = to - p
    }
    if (size < 8 || p + size > to)
      break
    out.push({ type, start: p, end: p + size, body: r.p })
    p += size
  }
  return out
}

const child = (b: Uint8Array, box: Box, type: string, skip = 0) => boxes(b, box.body + skip, box.end).find(x => x.type === type)

const hex2 = (n: number) => n.toString(16).padStart(2, '0')

/** The codec string for an avcC: avc1.PPCCLL. */
export function avcCodec(avcC: Uint8Array, entry = 'avc1'): string {
  return `${entry === 'avc3' ? 'avc3' : 'avc1'}.${hex2(avcC[1])}${hex2(avcC[2])}${hex2(avcC[3])}`
}

/** The codec string for an hvcC (ISO 14496-15, annex E): hvc1.1.6.L120.90. */
export function hevcCodec(hvcC: Uint8Array, entry = 'hvc1'): string {
  const r = new R(hvcC, 1)
  const b = r.u8()
  const space = b >> 6
  const tier = (b >> 5) & 1
  const profile = b & 31
  const compat = r.u32()
  const constraints = [...r.bytes(6)]
  const level = r.u8()
  // The compatibility flags with their bits in reverse order.
  let rev = 0
  for (let i = 0; i < 32; i++)
    rev = (rev * 2) + ((compat >>> i) & 1)
  while (constraints.length && constraints[constraints.length - 1] === 0)
    constraints.pop()
  const prefix = entry === 'hev1' ? 'hev1' : 'hvc1'
  const sp = space ? String.fromCharCode(64 + space) : ''
  const tail = constraints.length ? `.${constraints.map(c => c.toString(16).toUpperCase()).join('.')}` : ''
  return `${prefix}.${sp}${profile}.${rev.toString(16).toUpperCase()}.${tier ? 'H' : 'L'}${level}${tail}`
}

/** The codec string for a vpcC: vp09.PP.LL.DD. */
function vp9Codec(vpcC: Uint8Array): string {
  const r = new R(vpcC, 4)
  const profile = r.u8()
  const level = r.u8()
  const depth = r.u8() >> 4
  return `vp09.${String(profile).padStart(2, '0')}.${String(level).padStart(2, '0')}.${String(depth).padStart(2, '0')}`
}

/** The codec string for an av1C: av01.P.LLT.DD. */
function av1Codec(av1C: Uint8Array): string {
  const profile = av1C[1] >> 5
  const level = av1C[1] & 31
  const tier = av1C[2] >> 7
  const high = (av1C[2] >> 6) & 1
  const twelve = (av1C[2] >> 5) & 1
  const depth = high ? (twelve ? 12 : 10) : 8
  return `av01.${profile}.${String(level).padStart(2, '0')}${tier ? 'H' : 'M'}.${String(depth).padStart(2, '0')}`
}

/** An MPEG-4 descriptor's tag and body. */
function descriptor(r: R): { tag: number, end: number } {
  const tag = r.u8()
  let size = 0
  for (let i = 0; i < 4; i++) {
    const c = r.u8()
    size = (size << 7) | (c & 127)
    if (!(c & 128))
      break
  }
  return { tag, end: r.p + size }
}

/** The AudioSpecificConfig in an esds box, and the codec string for it. */
function aacConfig(b: Uint8Array, esds: Box): { codec: string, asc: Uint8Array } | null {
  const r = new R(b.subarray(0, esds.end), esds.body + 4)
  let d = descriptor(r)
  if (d.tag !== 3)
    return null
  r.skip(2)
  const flags = r.u8()
  if (flags & 0x80)
    r.skip(2)
  if (flags & 0x40)
    r.skip(r.u8())
  if (flags & 0x20)
    r.skip(2)
  d = descriptor(r)
  if (d.tag !== 4)
    return null
  const oti = r.u8()
  r.skip(12)
  if (oti !== 0x40 && oti !== 0x66 && oti !== 0x67)
    return null
  d = descriptor(r)
  if (d.tag !== 5)
    return null
  const asc = r.bytes(d.end - r.p)
  let aot = asc[0] >> 3
  if (aot === 31)
    aot = 32 + (((asc[0] & 7) << 3) | (asc[1] >> 5))
  return { codec: `mp4a.40.${aot}`, asc: Uint8Array.from(asc) }
}

/** One trak's track, or null for one that isn't a picture or a sound this reads. */
function readTrak(b: Uint8Array, trak: Box): Track | null {
  const mdia = child(b, trak, 'mdia')
  if (!mdia)
    return null
  const mdhd = child(b, mdia, 'mdhd')
  const hdlr = child(b, mdia, 'hdlr')
  const minf = child(b, mdia, 'minf')
  const stbl = minf && child(b, minf, 'stbl')
  if (!mdhd || !hdlr || !stbl)
    return null
  const handler = new R(b, hdlr.body + 8).str(4)
  if (handler !== 'vide' && handler !== 'soun')
    return null
  const mr = new R(b, mdhd.body)
  const v = mr.u8()
  mr.skip(3)
  if (v === 1)
    mr.skip(16)
  else
    mr.skip(8)
  const scale = mr.u32() || 1

  // The edit list: the first edit that isn't an empty stretch says where its media starts.
  let mediaStart = 0
  const edts = child(b, trak, 'edts')
  const elst = edts && child(b, edts, 'elst')
  if (elst) {
    const er = new R(b, elst.body)
    const ev = er.u8()
    er.skip(3)
    const n = er.u32()
    for (let i = 0; i < n; i++) {
      er.skip(ev === 1 ? 8 : 4)
      const mt = ev === 1 ? er.u64() : er.i32()
      er.skip(4)
      if (mt < 0 || mt >= 0xFFFFFFFF)
        continue
      mediaStart = mt
      break
    }
  }

  const stsd = child(b, stbl, 'stsd')
  if (!stsd)
    return null
  const entry = boxes(b, stsd.body + 8, stsd.end)[0]
  if (!entry)
    return null
  let codec = ''
  let description: Uint8Array | undefined
  let width = 0
  let height = 0
  let sampleRate = 0
  let channels = 0
  if (handler === 'vide') {
    const er = new R(b, entry.body + 24)
    width = er.u16()
    height = er.u16()
    const kids = entry.body + 78
    const find = (t: string) => boxes(b, kids, entry.end).find(x => x.type === t)
    const body = (x: Box) => Uint8Array.from(b.subarray(x.body, x.end))
    if (entry.type === 'avc1' || entry.type === 'avc3') {
      const c = find('avcC')
      if (!c)
        return null
      description = body(c)
      codec = avcCodec(description, entry.type)
    }
    else if (entry.type === 'hvc1' || entry.type === 'hev1') {
      const c = find('hvcC')
      if (!c)
        return null
      description = body(c)
      codec = hevcCodec(description, entry.type)
    }
    else if (entry.type === 'vp09') {
      const c = find('vpcC')
      if (!c)
        return null
      codec = vp9Codec(body(c))
    }
    else if (entry.type === 'av01') {
      const c = find('av1C')
      if (!c)
        return null
      description = body(c)
      codec = av1Codec(description)
    }
    else {
      return null
    }
  }
  else {
    if (entry.type !== 'mp4a')
      return null
    const er = new R(b, entry.body + 8)
    const version = er.u16()
    er.skip(6)
    channels = er.u16()
    er.skip(6)
    sampleRate = er.u32() / 65536
    const kids = entry.body + 28 + (version === 1 ? 16 : version === 2 ? 36 : 0)
    const esds = boxes(b, kids, entry.end).find(x => x.type === 'esds')
      ?? boxes(b, kids, entry.end).find(x => x.type === 'wave')
    if (!esds)
      return null
    const real = esds.type === 'wave' ? boxes(b, esds.body, esds.end).find(x => x.type === 'esds') : esds
    const cfg = real && aacConfig(b, real)
    if (!cfg)
      return null
    codec = cfg.codec
    description = cfg.asc
  }

  // The sample tables.
  const table = (t: string) => child(b, stbl, t)
  const stts = table('stts')
  const stsc = table('stsc')
  const stco = table('stco') ?? table('co64')
  const stsz = table('stsz') ?? table('stz2')
  if (!stts || !stsc || !stco || !stsz)
    return null
  const sizes: number[] = []
  {
    const r = new R(b, stsz.body + 4)
    if (stsz.type === 'stsz') {
      const fixed = r.u32()
      const n = r.u32()
      for (let i = 0; i < n; i++)
        sizes.push(fixed || r.u32())
    }
    else {
      r.skip(3)
      const field = r.u8()
      const n = r.u32()
      for (let i = 0; i < n; i++) {
        if (field === 4) {
          const byte = b[r.p + (i >> 1)]
          sizes.push(i & 1 ? byte & 15 : byte >> 4)
        }
        else {
          sizes.push(field === 8 ? r.u8() : r.u16())
        }
      }
    }
  }
  const n = sizes.length
  if (!n)
    return null
  const dts: number[] = []
  const durs: number[] = []
  {
    const r = new R(b, stts.body + 4)
    const runs = r.u32()
    let t = 0
    for (let i = 0; i < runs && dts.length < n; i++) {
      const count = r.u32()
      const delta = r.u32()
      for (let k = 0; k < count && dts.length < n; k++) {
        dts.push(t)
        durs.push(delta)
        t += delta
      }
    }
    while (dts.length < n) {
      dts.push(t)
      durs.push(durs[durs.length - 1] ?? 0)
    }
  }
  const cts = new Array<number>(n).fill(0)
  const ctts = table('ctts')
  if (ctts) {
    const r = new R(b, ctts.body)
    const cv = r.u8()
    r.skip(3)
    const runs = r.u32()
    let i = 0
    for (let k = 0; k < runs && i < n; k++) {
      const count = r.u32()
      const off = cv === 1 ? r.i32() : r.u32()
      for (let c = 0; c < count && i < n; c++)
        cts[i++] = off
    }
  }
  let keys: Set<number> | null = null
  const stss = table('stss')
  if (stss) {
    keys = new Set()
    const r = new R(b, stss.body + 4)
    const count = r.u32()
    for (let i = 0; i < count; i++)
      keys.add(r.u32() - 1)
  }
  const chunks: number[] = []
  {
    const r = new R(b, stco.body + 4)
    const count = r.u32()
    for (let i = 0; i < count; i++)
      chunks.push(stco.type === 'co64' ? r.u64() : r.u32())
  }
  const offsets: number[] = []
  {
    const r = new R(b, stsc.body + 4)
    const count = r.u32()
    const runs: [number, number][] = []
    for (let i = 0; i < count; i++) {
      const first = r.u32()
      const per = r.u32()
      r.skip(4)
      runs.push([first - 1, per])
    }
    let s = 0
    for (let k = 0; k < runs.length && s < n; k++) {
      const [first, per] = runs[k]
      const last = k + 1 < runs.length ? runs[k + 1][0] : chunks.length
      for (let c = first; c < last && s < n; c++) {
        let at = chunks[c]
        for (let j = 0; j < per && s < n; j++) {
          offsets.push(at)
          at += sizes[s++]
        }
      }
    }
    if (offsets.length < n)
      return null
  }
  // Where the presentation starts: the first edit's media time, or (none) the first sample's.
  const first = Math.min(...cts.slice(0, Math.min(n, 64)).map((c, i) => dts[i] + c))
  const start = elst ? mediaStart : first
  const samples: Sample[] = new Array(n)
  let end = 0
  for (let i = 0; i < n; i++) {
    const time = (dts[i] + cts[i] - start) / scale
    const duration = durs[i] / scale
    samples[i] = { offset: offsets[i], size: sizes[i], time, duration, key: keys ? keys.has(i) : true }
    end = Math.max(end, time + duration)
  }
  return { kind: handler === 'vide' ? 'video' : 'audio', codec, description, samples, width, height, sampleRate, channels, duration: end }
}

/** The movie's tracks from its moov box's bytes. */
export function readMoov(moov: Uint8Array): Movie | { fragmented: true } {
  const top = boxes(moov)
  const m = top.find(x => x.type === 'moov')
  if (!m)
    return { video: null, audio: null }
  let video: Track | null = null
  let audio: Track | null = null
  const traks = boxes(moov, m.body, m.end).filter(x => x.type === 'trak')
  for (const t of traks) {
    const tr = readTrak(moov, t)
    if (!tr)
      continue
    if (tr.kind === 'video' && !video)
      video = tr
    else if (tr.kind === 'audio' && !audio)
      audio = tr
  }
  if (!video && !audio && boxes(moov, m.body, m.end).some(x => x.type === 'mvex'))
    return { fragmented: true }
  return { video, audio }
}

/** Finds moov in a file by its top-level boxes, reads it, and the tracks in it. Null: not an MP4 this reads. */
export async function readMovie(bytes: Bytes): Promise<Movie | null> {
  let p = 0
  for (let guard = 0; guard < 64 && p + 8 <= bytes.size; guard++) {
    const head = await bytes.read(p, 16)
    const r = new R(head)
    let size = r.u32()
    const type = r.str(4)
    if (guard === 0 && type !== 'ftyp' && type !== 'moov' && type !== 'free' && type !== 'skip' && type !== 'wide' && type !== 'mdat')
      return null
    if (size === 1)
      size = r.u64()
    else if (size === 0)
      size = bytes.size - p
    if (size < 8)
      return null
    if (type === 'moov') {
      if (size > 256 << 20)
        return null
      const moov = await bytes.read(p, size)
      const movie = readMoov(moov)
      return 'fragmented' in movie ? null : movie
    }
    if (type === 'moof')
      return null
    p += size
  }
  return null
}

/** The index of the last keyframe at or before time t (in decode order), for starting to decode there. */
export function keyBefore(samples: readonly Sample[], t: number): number {
  let best = -1
  for (let i = 0; i < samples.length; i++) {
    const s = samples[i]
    if (!s.key)
      continue
    if (s.time <= t + 1e-6)
      best = i
    else if (best >= 0)
      break
  }
  return Math.max(0, best)
}
