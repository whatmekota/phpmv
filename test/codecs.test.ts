import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { createMp4, trackTiming } from '../src/mp4.ts'
import { avcCodecs, createSongClock, frameAt, median, placeSound, songOffset } from '../src/render.ts'

const near = (a: number, b: number, eps = 1e-6) => assert.ok(Math.abs(a - b) < eps, `${a} ≉ ${b}`)

describe('export: the file’s clock', () => {
  it('asks WebCodecs for H.264 at the level the size and rate need, High first', () => {
    assert.deepEqual(avcCodecs('1080p', 60), ['avc1.64002A', 'avc1.4D402A', 'avc1.42E02A'])
    assert.deepEqual(avcCodecs('720p', 30), ['avc1.64001F', 'avc1.4D401F', 'avc1.42E01F'])
  })

  it('stamps frame n with n / fps seconds of song', () => {
    assert.equal(frameAt(0, 60), 0)
    assert.equal(frameAt(0.0166, 60), 0)
    // A moment exactly on a frame counts as that frame, float error or not.
    assert.equal(frameAt(1 / 60, 60), 1)
    assert.equal(frameAt(0.1, 30), 3)
    assert.equal(frameAt(70, 60), 4200)
  })

  it('takes the middle reading', () => {
    assert.ok(Number.isNaN(median([])))
    assert.equal(median([3, 1, 2]), 2)
    assert.equal(median([4, 1, 3, 2]), 2.5)
  })

  it('steadies the song’s clock against performance.now()', () => {
    const c = createSongClock(5)
    assert.equal(c.at(1000), null)
    // The song started at 1000 ms; its readings a few ms off either way.
    for (const [now, off] of [[1100, 3], [1117, -2], [1133, 1], [1150, -4], [1167, 0]])
      c.read(now, (now - 1000 + off) / 1000)
    near(c.at(1500)!, 0.5)
    near(c.when(2)!, 3000)
    // Only the last few count: the song stalled 100 ms and the clock follows.
    for (const now of [1300, 1317, 1333, 1350, 1367])
      c.read(now, (now - 1100) / 1000)
    near(c.at(1600)!, 0.5)
  })

  it('settles where the song is in the mix, and moves only when it has really moved', () => {
    assert.equal(songOffset([0.5, 0.5], null, 3), null)
    const first = [0.501, 0.499, 0.5, 0.52]
    assert.equal(songOffset(first, null, 3), 0.5)
    // Jitter within the tolerance: kept.
    assert.equal(songOffset([...first, 0.51, 0.505, 0.509], 0.5, 3, 0.02), 0.5)
    // The song stalled 80 ms while the mix ran on: the last readings agree.
    assert.equal(songOffset([...first, 0.58, 0.581, 0.579], 0.5, 3, 0.02), 0.58)
  })

  it('places captured sound by the song’s time', () => {
    // Before the song: what lands before frame 0 is dropped.
    assert.deepEqual(placeSound(-500, 2048, 0, 1e6), { pad: 0, skip: 500, take: 1548 })
    // Straight on.
    assert.deepEqual(placeSound(2048, 2048, 2048, 1e6), { pad: 0, skip: 0, take: 2048 })
    // A gap (the song moved on): silence first.
    assert.deepEqual(placeSound(5000, 2048, 4096, 1e6), { pad: 904, skip: 0, take: 2048 })
    // Overlap (the song stalled): what's written stays.
    assert.deepEqual(placeSound(3000, 2048, 4096, 1e6), { pad: 0, skip: 1096, take: 952 })
    assert.deepEqual(placeSound(0, 2048, 4096, 1e6), { pad: 0, skip: 2048, take: 0 })
    // Nothing past the song's end.
    assert.deepEqual(placeSound(9000, 2048, 9000, 10000), { pad: 0, skip: 0, take: 1000 })
    assert.deepEqual(placeSound(12000, 2048, 9000, 10000), { pad: 1000, skip: 0, take: 0 })
  })
})

// ─── Reading the MP4 back ────────────────────────────────────────────────────

interface Box { type: string, start: number, size: number, body: DataView }
const CONTAINERS = new Set(['moov', 'trak', 'mdia', 'minf', 'stbl', 'edts', 'dinf'])

function boxes(b: Uint8Array, from = 0, to = b.length): Box[] {
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength)
  const out: Box[] = []
  for (let at = from; at < to;) {
    let size = v.getUint32(at)
    const type = String.fromCharCode(...b.subarray(at + 4, at + 8))
    let head = 8
    if (size === 1) {
      size = Number(v.getBigUint64(at + 8))
      head = 16
    }
    // The mdat's payload isn't in the head we are given.
    const end = Math.min(at + size, b.length)
    out.push({ type, start: at, size, body: new DataView(b.buffer, b.byteOffset + at + head, end - at - head) })
    if (CONTAINERS.has(type))
      out.push(...boxes(b, at + head, end))
    at += size
  }
  return out
}
const u32s = (d: DataView, from: number, n: number) => Array.from({ length: n }, (_, i) => d.getUint32(from + 4 * i))

describe('export: the MP4', () => {
  it('times frames from their presentation times, in order or reordered', () => {
    const plain = trackTiming([0, 16667, 33333, 50000], 90000, 16667)
    assert.deepEqual(plain.deltas, [1500, 1500, 1500, 1500])
    assert.deepEqual(plain.offsets, [0, 0, 0, 0])
    assert.equal(plain.start, 0)
    // I P B B: decoded first, shown later.
    const re = trackTiming([0, 50000, 16667, 33333], 90000, 16667)
    assert.deepEqual(re.deltas, [1500, 1500, 1500, 1500])
    // Shown in order (I B B P), none before it is decoded; the frame's hold back comes off again.
    assert.equal(re.start, 1500)
    assert.deepEqual(re.offsets, [1500, 4500, 0, 0])
    const shown = re.offsets.map((o, k) => 1500 * k + o)
    assert.deepEqual([...shown].sort((a, b) => a - b).map(x => x - re.start), [0, 1500, 3000, 4500])
    assert.ok(shown.every((x, k) => x >= 1500 * k))
    // A late first frame: an empty stretch before it.
    assert.equal(trackTiming([20000, 36667], 90000, 16667).lead, 1800)
  })

  it('writes an index the samples sit behind, with every table in step', () => {
    const mux = createMp4()
    const sizes: [0 | 1, number, number, boolean][] = []
    // 6 frames at 60 fps, a keyframe every 3, and AAC frames of 1024 at 48 kHz, as they'd come.
    for (let i = 0; i < 6; i++) {
      sizes.push([0, 1000 + i, Math.round(i * 1e6 / 60), i % 3 === 0])
      if (i % 2 === 0)
        sizes.push([1, 300 + i, Math.round((i / 2) * 1024 * 1e6 / 48000), true])
    }
    for (const [t, n, time, key] of sizes)
      mux.add(t, n, time, key)
    assert.deepEqual(mux.counts(), [6, 3])
    const data = sizes.reduce((s, x) => s + x[1], 0)
    assert.equal(mux.size, data)
    const head = mux.head(
      { width: 1920, height: 1080, config: new Uint8Array([1, 0x64, 0, 0x2A, 0xFF]), frame: 1e6 / 60 },
      { sampleRate: 48000, channels: 2, config: new Uint8Array([0x11, 0x90]), skip: 1024, bitrate: 192000 },
    )
    const all = boxes(head)
    const top = all.filter(b => ['ftyp', 'moov', 'mdat'].includes(b.type) && b.start >= 0)
    assert.deepEqual(top.map(b => b.type).filter((t, i, a) => a.indexOf(t) === i), ['ftyp', 'moov', 'mdat'])
    const mdat = all.find(b => b.type === 'mdat')!
    // The mdat is the head's last 16 bytes, and runs to the end of the samples.
    assert.equal(mdat.start + 16, head.length)
    assert.equal(mdat.size, 16 + data)

    const traks = all.filter(b => b.type === 'trak')
    assert.equal(traks.length, 2)
    const inTrak = (k: number, type: string) => {
      const from = traks[k].start
      const to = from + traks[k].size
      return all.find(b => b.type === type && b.start > from && b.start < to)
    }
    // Offsets: each sample where it was added, behind the head.
    let at = head.length
    const want: [number[], number[]] = [[], []]
    for (const [t, n] of sizes) {
      want[t].push(at)
      at += n
    }
    for (const k of [0, 1]) {
      const co = inTrak(k, 'co64')!.body
      const n = co.getUint32(4)
      assert.equal(n, want[k].length)
      assert.deepEqual(Array.from({ length: n }, (_, i) => Number(co.getBigUint64(8 + 8 * i))), want[k])
      const sz = inTrak(k, 'stsz')!.body
      assert.deepEqual(u32s(sz, 12, sz.getUint32(8)), sizes.filter(x => x[0] === k).map(x => x[1]))
    }
    // Picture: 1500 ticks a frame at 90 kHz, keyframes 1 and 4, no reordering.
    const stts = inTrak(0, 'stts')!.body
    assert.deepEqual(u32s(stts, 4, 3), [1, 6, 1500])
    const stss = inTrak(0, 'stss')!.body
    assert.deepEqual(u32s(stss, 4, 3), [2, 1, 4])
    assert.equal(inTrak(0, 'ctts'), undefined)
    assert.equal(inTrak(0, 'elst'), undefined)
    // Sound: 1024 a frame, the encoder's delay skipped by the edit list.
    assert.deepEqual(u32s(inTrak(1, 'stts')!.body, 4, 3), [1, 3, 1024])
    const elst = inTrak(1, 'elst')!.body
    assert.equal(elst.getUint32(4), 1)
    assert.equal(elst.getInt32(12), 1024)
    // The AudioSpecificConfig and avcC go in as given.
    const bytes = Buffer.from(head)
    assert.ok(bytes.includes(Buffer.from([0x05, 0x80, 0x80, 0x80, 2, 0x11, 0x90])))
    assert.ok(bytes.includes(Buffer.from([0, 0, 0, 13, 0x61, 0x76, 0x63, 0x43, 1, 0x64, 0, 0x2A, 0xFF])))
  })
})
