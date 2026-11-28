import type { Cam } from './camera'
import type { Look } from './look'
import type { Rect } from './render'
import { camWindow } from './camera'
import { hash01 } from './look'
import { fitRect } from './render'

/**
 * The picture, drawn: the clips on screen (a cut, or a split screen's
 * panels), each where its box and its camera put it, then the transitions
 * over them (look.ts says how they look at the moment). The page's player
 * and the export both draw with this, so the two look the same.
 *
 * WebGL where there is one: each group of panels is drawn into a picture of
 * its own, then one pass puts the shot and the one it blends with together
 * with the motion and zoom blur, the RGB split, the glitch, the light leak,
 * the flash and the dip to black. Without WebGL (or once a clip turns out to
 * be one the page may show but not read, from a site that gives no CORS),
 * a plain 2D canvas draws the same moves, fades, slides, leaks and flashes,
 * without the blurs, splits and glitches.
 */

export interface Layer {
  /** A video element, a VideoFrame or a canvas. */
  src: TexImageSource & CanvasImageSource
  /** Its picture's size. */
  vw: number
  vh: number
  /** Where it goes in the frame, px. */
  box: Rect
  /** Fill its box (cropped), or whole inside it. */
  cover: boolean
  cam: Cam
  /** Which texture it goes in (the deck): one each, reused frame to frame. */
  slot: number
}

export interface DrawInput {
  /** The shot on screen's panels (empty: black). */
  cur: readonly Layer[]
  /** The other shot's, for a blend or a slide. */
  other: readonly Layer[] | null
  look: Look
  /** CSS colour. */
  flashColor: string
}

export interface Compositor {
  readonly canvas: HTMLCanvasElement
  /** What it draws with now. */
  readonly kind: 'webgl' | '2d'
  resize: (width: number, height: number) => void
  draw: (input: DrawInput) => void
  destroy: () => void
}

const VERT = `
attribute vec2 aPos;
uniform vec4 uBox;
uniform vec4 uWin;
uniform vec2 uRes;
varying vec2 vUv;
void main() {
  vec2 px = uBox.xy + aPos * uBox.zw;
  gl_Position = vec4(px.x / uRes.x * 2.0 - 1.0, 1.0 - px.y / uRes.y * 2.0, 0.0, 1.0);
  vUv = uWin.xy + aPos * uWin.zw;
}`

const LAYER = `
precision mediump float;
varying vec2 vUv;
uniform sampler2D uTex;
void main() { gl_FragColor = vec4(texture2D(uTex, vUv).rgb, 1.0); }`

const FINAL_VERT = `
attribute vec2 aPos;
varying vec2 vUv;
void main() { gl_Position = vec4(aPos * 2.0 - 1.0, 0.0, 1.0); vUv = aPos; }`

const FINAL = `
precision highp float;
varying vec2 vUv;
uniform sampler2D uCur;
uniform sampler2D uOther;
uniform vec2 uRes;
uniform vec4 uCurX;
uniform vec4 uOthX;
uniform int uMode;
uniform float uMix;
uniform float uSoft;
uniform vec2 uBlur;
uniform float uZoomBlur;
uniform float uBlurOn;
uniform float uChroma;
uniform float uGlitch;
uniform float uGlitchSeed;
uniform vec3 uFlashColor;
uniform float uFlash;
uniform float uDark;
uniform float uLeak;
uniform vec3 uLeakP;
uniform vec3 uLeakC;

vec2 xf(vec2 uv, vec4 X) {
  float a = uRes.x / uRes.y;
  vec2 c = uv - 0.5 - X.yz;
  c.x *= a;
  float cs = cos(X.w);
  float sn = sin(X.w);
  c = vec2(cs * c.x - sn * c.y, sn * c.x + cs * c.y);
  c.x /= a;
  return c / X.x + 0.5;
}
vec3 tex(sampler2D t, vec2 uv) {
  if (uv.x < 0.0 || uv.y < 0.0 || uv.x > 1.0 || uv.y > 1.0) return vec3(0.0);
  return texture2D(t, uv).rgb;
}
vec3 pic(vec2 uv) {
  vec2 pa = xf(uv, uCurX);
  vec3 a = tex(uCur, pa);
  if (uMode == 0) return a;
  vec3 b = tex(uOther, xf(uv, uOthX));
  if (uMode == 1) return mix(a, b, uMix);
  if (uMode == 2) {
    // A sweep from the bottom left, its edge shaped by the old shot's light: the dark parts go first.
    float key = dot(b, vec3(0.299, 0.587, 0.114)) * 0.45 + ((1.0 - uv.y) * 0.45 + uv.x * 0.55) * 0.55;
    float m = smoothstep(key - uSoft, key + uSoft, uMix);
    return mix(b, a, m);
  }
  return (pa.x >= 0.0 && pa.x <= 1.0) ? a : b;
}
vec3 picC(vec2 uv, float ch) {
  if (ch < 0.00005) return pic(uv);
  return vec3(pic(uv + vec2(ch, 0.0)).r, pic(uv).g, pic(uv - vec2(ch, 0.0)).b);
}
float h1(float n) { return fract(sin(n * 12.9898 + uGlitchSeed * 0.0731) * 43758.5453); }
void main() {
  vec2 uv = vUv;
  float ch = uChroma;
  if (uGlitch > 0.0) {
    float bands = 6.0 + floor(h1(1.0) * 16.0);
    float b = floor((1.0 - uv.y) * bands);
    float on = step(1.0 - uGlitch * 0.7, h1(b + 3.0));
    float fine = floor(uv.y * uRes.y / 3.0);
    uv.x += (h1(b + 11.0) - 0.5) * 0.22 * uGlitch * on + (h1(fine * 0.37 + 5.0) - 0.5) * 0.006 * uGlitch;
    ch += on * uGlitch * 0.018;
  }
  vec3 col;
  if (uBlurOn > 0.5) {
    vec3 acc = vec3(0.0);
    float wsum = 0.0;
    // Each pixel's taps a little offset from its neighbours': a smooth smear instead of steps.
    float j = fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453);
    for (int i = 0; i < 16; i++) {
      float f = (float(i) + j) / 16.0 - 0.5;
      float w = 1.0 - abs(f) * 0.8;
      vec2 q = uv + uBlur * f + (uv - 0.5) * uZoomBlur * f;
      acc += picC(q, ch) * w;
      wsum += w;
    }
    col = acc / wsum;
  }
  else {
    col = picC(uv, ch);
  }
  if (uLeak > 0.0) {
    float a = uRes.x / uRes.y;
    vec2 p = vec2(uv.x * a, uv.y);
    vec2 c1 = vec2(mix(-0.35, 1.35, uLeakP.x) * a, uLeakP.y);
    vec2 c2 = vec2(mix(1.3, -0.2, uLeakP.x) * a, 1.0 - uLeakP.y * 0.8);
    float r = 0.35 + 0.25 * uLeakP.z;
    float g1 = exp(-dot(p - c1, p - c1) / (r * r));
    float g2 = exp(-dot(p - c2, p - c2) / (r * r * 0.6));
    float edge = smoothstep(0.55, 0.0, uv.x) * 0.35;
    vec3 glow = uLeakC * g1 + vec3(1.0, 0.78, 0.45) * g2 * 0.6 + uLeakC * edge;
    glow = clamp(glow * uLeak, 0.0, 1.0);
    col = 1.0 - (1.0 - col) * (1.0 - glow);
  }
  if (uFlash > 0.0) {
    vec3 f = uFlashColor * uFlash;
    col = 1.0 - (1.0 - col) * (1.0 - f);
    col = mix(col, uFlashColor, uFlash * 0.3);
  }
  col *= 1.0 - uDark;
  gl_FragColor = vec4(col, 1.0);
}`

/** A CSS colour as 0–1 RGB (#rgb, #rrggbb, rgb(); anything else white). */
export function rgbOf(css: string): [number, number, number] {
  const s = css.trim()
  let m = /^#([0-9a-f]{3})$/i.exec(s)
  if (m)
    return [0, 1, 2].map(i => Number.parseInt(m![1][i] + m![1][i], 16) / 255) as [number, number, number]
  m = /^#([0-9a-f]{6})/i.exec(s)
  if (m)
    return [0, 2, 4].map(i => Number.parseInt(m![1].slice(i, i + 2), 16) / 255) as [number, number, number]
  const r = /rgba?\(\s*([\d.]+)[\s,]+([\d.]+)[\s,]+([\d.]+)/i.exec(s)
  if (r)
    return [Number(r[1]) / 255, Number(r[2]) / 255, Number(r[3]) / 255]
  return [1, 1, 1]
}

/** A light leak's colour for its seed: amber, rose or gold. */
export function leakColor(seed: number): [number, number, number] {
  const k = hash01(seed + 17)
  return k < 0.4 ? [1, 0.45, 0.12] : k < 0.75 ? [1, 0.28, 0.42] : [1, 0.68, 0.2]
}

/** Where a layer's picture comes from (s, a part of its picture) and goes (d, in the frame). */
export function layerRects(l: Layer): { sx: number, sy: number, sw: number, sh: number, dx: number, dy: number, dw: number, dh: number } {
  const f = fitRect(l.vw, l.vh, l.box, l.cover)
  const w = camWindow(f, l.vw, l.vh, l.cam)
  return { ...f, sx: w.sx, sy: w.sy, sw: w.sw, sh: w.sh }
}

export function createCompositor(canvas: HTMLCanvasElement = document.createElement('canvas'), opts: { prefer2d?: boolean, log?: (...a: unknown[]) => void } = {}): Compositor {
  let gl: WebGLRenderingContext | null = null
  if (!opts.prefer2d) {
    const attrs: WebGLContextAttributes = { alpha: false, antialias: false, depth: false, stencil: false, premultipliedAlpha: false, preserveDrawingBuffer: false, powerPreference: 'high-performance' }
    try {
      gl = (canvas.getContext('webgl2', attrs) ?? canvas.getContext('webgl', attrs)) as WebGLRenderingContext | null
    }
    catch {
      gl = null
    }
  }
  const glc = gl ? makeGl(canvas, gl, opts.log) : null
  if (glc)
    return glc
  return make2d(canvas)
}

// ─── WebGL ──────────────────────────────────────────────────────────────────

function makeGl(canvas: HTMLCanvasElement, gl: WebGLRenderingContext, log?: (...a: unknown[]) => void): Compositor | null {
  const shader = (type: number, src: string) => {
    const s = gl.createShader(type)!
    gl.shaderSource(s, src)
    gl.compileShader(s)
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS))
      throw new Error(gl.getShaderInfoLog(s) || 'shader')
    return s
  }
  const program = (vs: string, fs: string) => {
    const p = gl.createProgram()!
    gl.attachShader(p, shader(gl.VERTEX_SHADER, vs))
    gl.attachShader(p, shader(gl.FRAGMENT_SHADER, fs))
    gl.bindAttribLocation(p, 0, 'aPos')
    gl.linkProgram(p)
    if (!gl.getProgramParameter(p, gl.LINK_STATUS))
      throw new Error(gl.getProgramInfoLog(p) || 'program')
    return p
  }
  let layerProg: WebGLProgram
  let finalProg: WebGLProgram
  try {
    layerProg = program(VERT, LAYER)
    finalProg = program(FINAL_VERT, FINAL)
  }
  catch (err) {
    log?.('compositor: WebGL shaders failed, drawing in 2D:', err)
    return null
  }
  const U = (p: WebGLProgram, names: string[]) => Object.fromEntries(names.map(n => [n, gl.getUniformLocation(p, n)])) as Record<string, WebGLUniformLocation | null>
  const lu = U(layerProg, ['uBox', 'uWin', 'uRes', 'uTex'])
  const fu = U(finalProg, ['uCur', 'uOther', 'uRes', 'uCurX', 'uOthX', 'uMode', 'uMix', 'uSoft', 'uBlur', 'uZoomBlur', 'uBlurOn', 'uChroma', 'uGlitch', 'uGlitchSeed', 'uFlashColor', 'uFlash', 'uDark', 'uLeak', 'uLeakP', 'uLeakC'])
  const quad = gl.createBuffer()
  gl.bindBuffer(gl.ARRAY_BUFFER, quad)
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([0, 0, 1, 0, 0, 1, 1, 1]), gl.STATIC_DRAW)

  const texture = () => {
    const t = gl.createTexture()!
    gl.bindTexture(gl.TEXTURE_2D, t)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
    return t
  }
  const sources = new Map<number, WebGLTexture>()
  /** The two pictures (the shot, the other), each a texture drawn into. */
  const targets = [0, 1].map(() => ({ tex: texture(), fb: gl.createFramebuffer()! }))
  let W = 0
  let H = 0
  let fallback: Compositor | null = null
  let lost = false
  canvas.addEventListener('webglcontextlost', (e) => {
    e.preventDefault()
    lost = true
  })

  function resize(w: number, h: number) {
    w = Math.max(2, Math.round(w))
    h = Math.max(2, Math.round(h))
    if (fallback)
      return fallback.resize(w, h)
    if (w === W && h === H)
      return
    W = w
    H = h
    canvas.width = w
    canvas.height = h
    for (const t of targets) {
      gl.bindTexture(gl.TEXTURE_2D, t.tex)
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null)
      gl.bindFramebuffer(gl.FRAMEBUFFER, t.fb)
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t.tex, 0)
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, null)
  }

  /** A group's panels into picture `k`; false if a clip can't be read (no CORS): the 2D canvas takes over. */
  function picture(k: number, layers: readonly Layer[], uploaded: Set<number>): boolean {
    gl.bindFramebuffer(gl.FRAMEBUFFER, targets[k].fb)
    gl.viewport(0, 0, W, H)
    gl.clearColor(0, 0, 0, 1)
    gl.clear(gl.COLOR_BUFFER_BIT)
    gl.useProgram(layerProg)
    gl.uniform2f(lu.uRes, W, H)
    gl.uniform1i(lu.uTex, 0)
    gl.activeTexture(gl.TEXTURE0)
    for (const l of layers) {
      if (!(l.vw > 0) || !(l.vh > 0))
        continue
      let t = sources.get(l.slot)
      if (!t) {
        t = texture()
        sources.set(l.slot, t)
      }
      gl.bindTexture(gl.TEXTURE_2D, t)
      if (!uploaded.has(l.slot)) {
        try {
          gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, l.src)
        }
        catch (err) {
          if ((err as DOMException)?.name === 'SecurityError')
            return false
          continue
        }
        uploaded.add(l.slot)
      }
      const r = layerRects(l)
      // Both in rows from the top: the frame's (the vertex shader turns them round) and the picture's (as uploaded).
      gl.uniform4f(lu.uBox, r.dx, r.dy, r.dw, r.dh)
      gl.uniform4f(lu.uWin, r.sx / l.vw, r.sy / l.vh, r.sw / l.vw, r.sh / l.vh)
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4)
    }
    return true
  }

  function draw(input: DrawInput) {
    if (fallback)
      return fallback.draw(input)
    // Not sized yet (the page not laid out): its pictures have nothing to draw into.
    if (lost || gl.isContextLost() || !W || !H)
      return
    const L = input.look
    gl.bindBuffer(gl.ARRAY_BUFFER, quad)
    gl.enableVertexAttribArray(0)
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0)
    const uploaded = new Set<number>()
    // A slide with nothing to slide in shows black beside the shot.
    const useOther = L.mode !== 'none' && (!!input.other || L.mode === 'slide')
    let ok = picture(0, input.cur, uploaded)
    if (ok && useOther)
      ok = picture(1, input.other ?? [], uploaded)
    if (!ok) {
      log?.('compositor: a clip is from a site that gives no CORS: drawing in 2D from now on')
      fallback = make2d(document.createElement('canvas'))
      fallback.resize(W, H)
      // On the page: the 2D canvas takes this one's place.
      fallback.canvas.className = canvas.className
      canvas.replaceWith(fallback.canvas)
      fallback.draw(input)
      return
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, null)
    gl.viewport(0, 0, W, H)
    gl.useProgram(finalProg)
    gl.activeTexture(gl.TEXTURE0)
    gl.bindTexture(gl.TEXTURE_2D, targets[0].tex)
    gl.uniform1i(fu.uCur, 0)
    gl.activeTexture(gl.TEXTURE1)
    gl.bindTexture(gl.TEXTURE_2D, targets[useOther ? 1 : 0].tex)
    gl.uniform1i(fu.uOther, 1)
    const ar = W / H
    gl.uniform2f(fu.uRes, W, H)
    gl.uniform4f(fu.uCurX, L.cur.scale, L.cur.dx / 1000, -L.cur.dy / 1000 * ar, L.cur.rot)
    gl.uniform4f(fu.uOthX, L.other.scale, L.other.dx / 1000, -L.other.dy / 1000 * ar, L.other.rot)
    gl.uniform1i(fu.uMode, useOther ? ({ none: 0, fade: 1, luma: 2, slide: 3 } as const)[L.mode] : 0)
    gl.uniform1f(fu.uMix, L.mix)
    gl.uniform1f(fu.uSoft, Math.max(0.01, L.soft))
    gl.uniform2f(fu.uBlur, L.blurX / 1000, -L.blurY / 1000 * ar)
    gl.uniform1f(fu.uZoomBlur, L.zoomBlur)
    gl.uniform1f(fu.uBlurOn, Math.abs(L.blurX) + Math.abs(L.blurY) > 0.5 || L.zoomBlur > 0.004 ? 1 : 0)
    gl.uniform1f(fu.uChroma, L.chroma / 1000)
    gl.uniform1f(fu.uGlitch, L.glitch)
    gl.uniform1f(fu.uGlitchSeed, L.glitchSeed)
    const fc = rgbOf(input.flashColor)
    gl.uniform3f(fu.uFlashColor, fc[0], fc[1], fc[2])
    gl.uniform1f(fu.uFlash, L.flash)
    gl.uniform1f(fu.uDark, L.dark)
    gl.uniform1f(fu.uLeak, L.leak)
    gl.uniform3f(fu.uLeakP, L.leakAt, 0.25 + 0.5 * hash01(L.leakSeed), hash01(L.leakSeed + 5))
    const lc = leakColor(L.leakSeed)
    gl.uniform3f(fu.uLeakC, lc[0], lc[1], lc[2])
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4)
  }

  return {
    get canvas() {
      return fallback ? fallback.canvas : canvas
    },
    get kind() {
      return fallback ? '2d' : 'webgl'
    },
    resize,
    draw,
    destroy() {
      fallback?.destroy()
      gl.getExtension('WEBGL_lose_context')?.loseContext()
    },
  } as Compositor
}

// ─── 2D ─────────────────────────────────────────────────────────────────────

function make2d(canvas: HTMLCanvasElement): Compositor {
  const g = canvas.getContext('2d', { alpha: false })!
  let W = canvas.width || 2
  let H = canvas.height || 2

  function group(layers: readonly Layer[], x: Look['cur']) {
    g.save()
    g.translate(W / 2 + (x.dx / 1000) * W, H / 2 + (x.dy / 1000) * W)
    g.rotate(x.rot)
    g.scale(x.scale, x.scale)
    g.translate(-W / 2, -H / 2)
    for (const l of layers) {
      if (!(l.vw > 0) || !(l.vh > 0))
        continue
      const r = layerRects(l)
      g.save()
      g.beginPath()
      g.rect(l.box.x, l.box.y, l.box.w, l.box.h)
      g.clip()
      try {
        g.drawImage(l.src, r.sx, r.sy, r.sw, r.sh, r.dx, r.dy, r.dw, r.dh)
      }
      catch {}
      g.restore()
    }
    g.restore()
  }

  return {
    canvas,
    kind: '2d',
    resize(w, h) {
      w = Math.max(2, Math.round(w))
      h = Math.max(2, Math.round(h))
      if (w !== canvas.width || h !== canvas.height) {
        canvas.width = w
        canvas.height = h
      }
      W = w
      H = h
    },
    draw(input) {
      const L = input.look
      g.setTransform(1, 0, 0, 1, 0, 0)
      g.globalAlpha = 1
      g.globalCompositeOperation = 'source-over'
      g.fillStyle = '#000'
      g.fillRect(0, 0, W, H)
      const other = L.mode !== 'none' ? input.other : null
      if (L.mode === 'slide') {
        if (other)
          group(other, L.other)
        group(input.cur, L.cur)
      }
      else {
        group(input.cur, L.cur)
        if (other && (L.mode === 'fade' || L.mode === 'luma')) {
          const a = L.mode === 'fade' ? L.mix : 1 - Math.max(0, Math.min(1, (L.mix + L.soft) / (1 + 2 * L.soft)))
          if (a > 0.003) {
            g.globalAlpha = a
            group(other, L.other)
            g.globalAlpha = 1
          }
        }
      }
      if (L.leak > 0.005) {
        const [r, gg, b] = leakColor(L.leakSeed).map(v => Math.round(v * 255))
        const cx = (-0.35 + 1.7 * L.leakAt) * W
        const cy = (1 - (0.25 + 0.5 * hash01(L.leakSeed))) * H
        const grad = g.createRadialGradient(cx, cy, 0, cx, cy, 0.6 * H)
        grad.addColorStop(0, `rgba(${r},${gg},${b},${L.leak})`)
        grad.addColorStop(1, `rgba(${r},${gg},${b},0)`)
        g.globalCompositeOperation = 'screen'
        g.fillStyle = grad
        g.fillRect(0, 0, W, H)
        g.globalCompositeOperation = 'source-over'
      }
      if (L.flash > 0.005) {
        g.globalCompositeOperation = 'screen'
        g.globalAlpha = Math.min(1, L.flash)
        g.fillStyle = input.flashColor
        g.fillRect(0, 0, W, H)
        g.globalCompositeOperation = 'source-over'
        g.globalAlpha = 1
      }
      if (L.dark > 0.005) {
        g.globalAlpha = Math.min(1, L.dark)
        g.fillStyle = '#000'
        g.fillRect(0, 0, W, H)
        g.globalAlpha = 1
      }
    },
    destroy() {},
  }
}
