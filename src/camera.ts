import type { Cut } from './planner'
import { easeInOutSine, hash01 } from './look'

/**
 * Camera moves: a slow zoom or pan over a long shot (Ken Burns), so a held
 * shot or a breakdown's long cut doesn't sit still. Pure: the page and the
 * export move the same way.
 *
 * A long cut is split into phrases of two bars (a held shot, of about four
 * seconds), and each phrase moves the camera on from where the last left it
 * (in, out, across, up or down, never the same twice running), slowing
 * towards each bar line between them and never stopping dead. Which way
 * goes by the clip's piece, so the same piece moves the same way every
 * time. A move zooms into the picture (the frame stays where it is), so it
 * works the same with Fill the frame on or off, and in a split screen's
 * panels each moves on its own.
 */

export interface Cam {
  /** 1 or more: how far in. */
  zoom: number
  /** -1 to 1: where across and down, as a share of the room there is to move (0 is the middle). */
  x: number
  y: number
}

export const STILL_CAM: Cam = { zoom: 1, x: 0, y: 0 }

/** A cut this long or longer moves, seconds. */
export const MOVE_FROM_S = 2.2

/** The most a move zooms in, at strength 0 to 1. */
export function maxZoom(strength: number): number {
  return 1 + 0.05 + 0.13 * Math.max(0, Math.min(1, strength))
}

/** A number for the clip's piece (its video, where it starts, its panel): the move's seed. */
function pieceKey(cut: Cut): number {
  let h = 2166136261
  const s = `${cut.video}|${Math.round(cut.from * 10)}|${cut.panel ?? 0}`
  for (let i = 0; i < s.length; i++)
    h = Math.imul(h ^ s.charCodeAt(i), 16777619)
  return h >>> 0
}

/** How many phrases a cut's move has: a two-bar phrase each, up to four. */
export function phrases(cut: Cut): number {
  const dur = cut.end - cut.start
  if (cut.bars >= 4)
    return Math.min(4, Math.floor(cut.bars / 2))
  if (cut.bars > 0)
    return 1
  return Math.max(1, Math.min(3, Math.round(dur / 4)))
}

type Move = 'in' | 'out' | 'across' | 'down' | 'drift'

/** The camera at each phrase's start and the end (phrases + 1 of them). */
export function cameraKeys(cut: Cut, strength: number): Cam[] {
  const n = phrases(cut)
  const top = maxZoom(strength)
  const z = top - 1
  const key = pieceKey(cut)
  const r = (k: number) => hash01(key + k * 101)
  const moves: Move[] = ['in', 'out', 'across', 'down', 'drift']
  // Where it starts: zoomed out for a move in, in for a move out, part way for a pan.
  let last: Move = moves[Math.floor(r(0) * moves.length)]
  const sign = () => (r(97) < 0.5 ? -1 : 1)
  let cam: Cam = last === 'in'
    ? { zoom: 1, x: 0, y: 0 }
    : last === 'out'
      ? { zoom: top, x: (r(1) - 0.5) * 0.6, y: (r(2) - 0.5) * 0.4 }
      : { zoom: 1 + z * 0.7, x: last === 'across' ? -0.7 * sign() : (r(3) - 0.5) * 0.6, y: last === 'down' ? -0.6 * sign() : (r(4) - 0.5) * 0.4 }
  const keys: Cam[] = [cam]
  for (let k = 0; k < n; k++) {
    const move: Move = k === 0 ? last : moves.filter(m => m !== last)[Math.floor(r(10 + k) * (moves.length - 1))]
    last = move
    const next: Cam = { ...cam }
    if (move === 'in') {
      next.zoom = Math.min(top, cam.zoom + z * (0.6 + 0.4 * r(20 + k)))
      next.x = cam.x * 0.5 + (r(30 + k) - 0.5) * 0.5
      next.y = cam.y * 0.5 + (r(40 + k) - 0.5) * 0.3
    }
    else if (move === 'out') {
      next.zoom = Math.max(1, cam.zoom - z * (0.6 + 0.4 * r(20 + k)))
      next.x = cam.x * 0.5
      next.y = cam.y * 0.5
    }
    else if (move === 'across') {
      next.zoom = Math.max(cam.zoom, 1 + z * 0.6)
      next.x = cam.x > 0.2 ? -0.7 : cam.x < -0.2 ? 0.7 : (r(50 + k) < 0.5 ? -0.7 : 0.7)
    }
    else if (move === 'down') {
      next.zoom = Math.max(cam.zoom, 1 + z * 0.6)
      next.y = cam.y > 0.2 ? -0.6 : cam.y < -0.2 ? 0.6 : (r(60 + k) < 0.5 ? -0.6 : 0.6)
    }
    else {
      next.zoom = Math.min(top, Math.max(1, cam.zoom + (r(70 + k) - 0.5) * z * 0.8))
      next.x = Math.max(-1, Math.min(1, cam.x + (r(80 + k) - 0.5) * 1.0))
      next.y = Math.max(-1, Math.min(1, cam.y + (r(90 + k) - 0.5) * 0.8))
    }
    keys.push(next)
    cam = next
  }
  return keys
}

/** A phrase's progress, eased: slower towards its ends (the bar lines), never quite still. */
function ease(p: number): number {
  return 0.35 * p + 0.65 * easeInOutSine(p)
}

/** Whether a cut moves: long enough, and the moves on. */
export function moves(cut: Cut, strength: number): boolean {
  return strength > 0 && cut.end - cut.start >= MOVE_FROM_S
}

/** Where the camera is at song time t on a cut (STILL_CAM for a cut that doesn't move). */
export function cameraAt(cut: Cut, t: number, strength: number): Cam {
  if (!moves(cut, strength))
    return STILL_CAM
  const keys = cameraKeys(cut, strength)
  const n = keys.length - 1
  const f = Math.max(0, Math.min(1, (t - cut.start) / (cut.end - cut.start))) * n
  const k = Math.min(n - 1, Math.floor(f))
  const e = ease(f - k)
  const a = keys[k]
  const b = keys[k + 1]
  return { zoom: a.zoom + (b.zoom - a.zoom) * e, x: a.x + (b.x - a.x) * e, y: a.y + (b.y - a.y) * e }
}

/** The part of a picture to draw, as fitRect gives it. */
export interface Window { sx: number, sy: number, sw: number, sh: number }

/**
 * The part of a vw × vh picture to draw with the camera at `cam`, from the
 * part fitRect picked: zoomed into it, and moved within the room the zoom
 * leaves, plus some of what a cropped (cover) picture leaves out each side.
 */
export function camWindow(w: Window, vw: number, vh: number, cam: Cam, margin = 0.35): Window {
  if (cam.zoom === 1 && !cam.x && !cam.y)
    return w
  const sw = w.sw / cam.zoom
  const sh = w.sh / cam.zoom
  const left = Math.max(0, w.sx)
  const right = Math.max(0, vw - w.sx - w.sw)
  const top = Math.max(0, w.sy)
  const bottom = Math.max(0, vh - w.sy - w.sh)
  const roomX = (w.sw - sw) / 2 + Math.min(left, right) * margin
  const roomY = (w.sh - sh) / 2 + Math.min(top, bottom) * margin
  const cx = w.sx + w.sw / 2 + Math.max(-1, Math.min(1, cam.x)) * roomX
  const cy = w.sy + w.sh / 2 + Math.max(-1, Math.min(1, cam.y)) * roomY
  const sx = Math.max(0, Math.min(vw - sw, cx - sw / 2))
  const sy = Math.max(0, Math.min(vh - sh, cy - sh / 2))
  return { sx, sy, sw, sh }
}
