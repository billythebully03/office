import * as THREE from 'three'

export const ZONE_PX = 150
export const MAX_BLUR = 9
export const BOTTOM_BLUR_GAP = 3
export const BOTTOM_BLUR_RAMP = 12
export const GLASS_MARGIN = 26

export function blurRadius(distance, zone = ZONE_PX, max = MAX_BLUR) {
  if (zone <= 0 || distance >= zone) return 0
  const t = Math.max(0, 1 - distance / zone)
  return max * t * t * (3 - 2 * t)
}

export function bottomBlurRadius(distance, ramp = BOTTOM_BLUR_RAMP, max = MAX_BLUR) {
  if (distance <= 0 || ramp <= 0) return 0
  const t = Math.min(distance / ramp, 1)
  return max * t * t * (3 - 2 * t)
}

const vertexShader = `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = vec4(position, 1.0);
}
`

const fragmentShader = `
precision highp float;
varying vec2 vUv;
uniform sampler2D uSource;
uniform vec2 uResolution;
uniform vec2 uDirection;
uniform float uZone;
uniform float uMaxBlur;
uniform float uTopEdge;
uniform float uBottomStart;
uniform float uBottomRamp;

void main() {
  float y = (1.0 - vUv.y) * uResolution.y;
  float top = clamp(1.0 - (y - uTopEdge) / uZone, 0.0, 1.0);
  float bottom = clamp((y - uBottomStart) / uBottomRamp, 0.0, 1.0);
  float topRadius = uMaxBlur * top * top * (3.0 - 2.0 * top);
  float bottomRadius = uMaxBlur * bottom * bottom * (3.0 - 2.0 * bottom);
  float radius = max(topRadius, bottomRadius);
  if (radius < 0.05) {
    gl_FragColor = texture2D(uSource, vUv);
    return;
  }

  // 25 samples per axis: small steps avoid ghosts from thin letter strokes.
  vec2 step = uDirection * (radius * 0.25) / uResolution;
  vec4 color = texture2D(uSource, vUv);
  float total = 1.0;
  for (int i = 1; i <= 12; i++) {
    float d = float(i) * 0.25;
    float weight = exp(-0.5 * d * d);
    vec2 offset = step * float(i);
    color += (texture2D(uSource, clamp(vUv + offset, 0.0, 1.0)) +
              texture2D(uSource, clamp(vUv - offset, 0.0, 1.0))) * weight;
    total += 2.0 * weight;
  }
  gl_FragColor = color / total;
}
`

const FALLBACK_LEVELS = Array.from({ length: 6 }, (_, i) => MAX_BLUR * (i + 1) / 6)

function boxSizes(sigma) {
  const n = 3
  const ideal = Math.sqrt(12 * sigma * sigma / n + 1)
  let lower = Math.floor(ideal)
  if (lower % 2 === 0) lower--
  const upper = lower + 2
  const count = Math.round((12 * sigma * sigma - n * lower * lower - 4 * n * lower - 3 * n) / (-4 * lower - 4))
  return Array.from({ length: n }, (_, i) => i < count ? lower : upper)
}

function boxPass(source, target, width, height, radius, horizontal) {
  const size = radius * 2 + 1
  const outer = horizontal ? height : width
  const inner = horizontal ? width : height
  const index = (a, b) => (horizontal ? b * width + a : a * width + b) * 4
  for (let b = 0; b < outer; b++) {
    const sums = [0, 0, 0, 0]
    for (let d = -radius; d <= radius; d++) {
      const i = index(Math.min(inner - 1, Math.max(0, d)), b)
      for (let c = 0; c < 4; c++) sums[c] += source[i + c]
    }
    for (let a = 0; a < inner; a++) {
      const i = index(a, b)
      for (let c = 0; c < 4; c++) target[i + c] = sums[c] / size
      const old = index(Math.max(0, a - radius), b)
      const next = index(Math.min(inner - 1, a + radius + 1), b)
      for (let c = 0; c < 4; c++) sums[c] += source[next + c] - source[old + c]
    }
  }
}

function gaussianPixels(image, sigma) {
  const { width, height } = image
  const result = new ImageData(new Uint8ClampedArray(image.data), width, height)
  const temp = new Uint8ClampedArray(result.data.length)
  for (const size of boxSizes(sigma)) {
    const radius = Math.max(0, (size - 1) / 2)
    if (!radius) continue
    boxPass(result.data, temp, width, height, radius, true)
    boxPass(temp, result.data, width, height, radius, false)
  }
  return result
}

function canvas() {
  return document.createElement('canvas')
}

export class ProgressiveBlur {
  constructor(source) {
    this.source = source
    this.width = 0
    this.height = 0
    this.canvas = canvas()
    this.renderer = null

    try {
      this.renderer = new THREE.WebGLRenderer({
        canvas: this.canvas,
        alpha: true,
        antialias: false,
        preserveDrawingBuffer: true,
        powerPreference: 'high-performance',
      })
      this.renderer.setPixelRatio(1)
      this.renderer.autoClear = false
      this.renderer.setClearColor(0x000000, 0)
      this.texture = this.createSourceTexture()
      this.uniforms = {
        uSource: { value: this.texture },
        uResolution: { value: new THREE.Vector2() },
        uDirection: { value: new THREE.Vector2() },
        uZone: { value: 0 },
        uMaxBlur: { value: 0 },
        uTopEdge: { value: 0 },
        uBottomStart: { value: 0 },
        uBottomRamp: { value: 0 },
      }
      this.material = new THREE.ShaderMaterial({ vertexShader, fragmentShader, uniforms: this.uniforms, depthTest: false, depthWrite: false })
      this.geometry = new THREE.PlaneGeometry(2, 2)
      this.scene = new THREE.Scene()
      this.scene.add(new THREE.Mesh(this.geometry, this.material))
      this.camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1)
    } catch {
      // Старые браузеры без WebGL: используем Canvas 2D, не уменьшение картинки.
      this.renderer?.dispose()
      this.renderer = null
    }
  }

  createSourceTexture() {
    const texture = new THREE.CanvasTexture(this.source)
    texture.generateMipmaps = false
    texture.minFilter = THREE.LinearFilter
    texture.magFilter = THREE.LinearFilter
    texture.wrapS = THREE.ClampToEdgeWrapping
    texture.wrapT = THREE.ClampToEdgeWrapping
    this.textureWidth = this.source.width
    this.textureHeight = this.source.height
    return texture
  }

  resize(width, height) {
    // Three выделяет неизменяемое хранилище: после resize нужен новый CanvasTexture.
    if (this.renderer && (this.source.width !== this.textureWidth || this.source.height !== this.textureHeight)) {
      this.texture.dispose()
      this.texture = this.createSourceTexture()
    }
    if (this.width === width && this.height === height) return
    this.width = width
    this.height = height
    if (this.renderer) {
      this.renderer.setSize(width, height, false)
      this.target?.dispose()
      this.target = new THREE.WebGLRenderTarget(width, height, {
        minFilter: THREE.LinearFilter,
        magFilter: THREE.LinearFilter,
        depthBuffer: false,
        stencilBuffer: false,
      })
      this.target.texture.generateMipmaps = false
      this.target.texture.flipY = false
      this.uniforms.uResolution.value.set(width, height)
    }
  }

  bands(topEdge, topZone, bottomStart, bottomEnd, draw) {
    this.renderer.setScissorTest(false)
    this.renderer.clear()
    this.renderer.setScissorTest(true)
    if (topZone > 0) {
      this.renderer.setScissor(0, this.height - topEdge - topZone, this.width, topZone)
      draw()
    }
    if (bottomEnd > bottomStart) {
      this.renderer.setScissor(0, this.height - bottomEnd, this.width, bottomEnd - bottomStart)
      draw()
    }
    this.renderer.setScissorTest(false)
  }

  getGeometry(scale, topEdge = 0, bottomStart, bottomEnd) {
    const height = this.height / scale
    const start = Math.max(0, Math.min(height, bottomStart ?? height - 68))
    const end = Math.max(start, Math.min(height, bottomEnd ?? height))
    const edge = Math.max(0, Math.min(start, topEdge))
    const topZone = Math.min(ZONE_PX, Math.max(1, (start - edge) / 2))
    return { topEdge: edge, topZone, bottomStart: start, bottomEnd: end }
  }

  apply(ctx, scale, options = {}) {
    const { width, height } = this
    const geometry = this.getGeometry(scale, options.topEdge, options.bottomStart, options.bottomEnd)
    const topEdge = Math.floor(geometry.topEdge * scale)
    const topZone = Math.ceil(geometry.topZone * scale)
    const bottomStart = Math.floor(geometry.bottomStart * scale)
    const bottomEnd = Math.ceil(geometry.bottomEnd * scale)
    if (!this.renderer) {
      this.applyFallback(ctx, scale, geometry)
      return
    }

    const { renderer, uniforms, texture, target } = this
    uniforms.uZone.value = Math.max(1, geometry.topZone * scale)
    uniforms.uMaxBlur.value = MAX_BLUR * scale
    uniforms.uTopEdge.value = geometry.topEdge * scale
    uniforms.uBottomStart.value = geometry.bottomStart * scale
    uniforms.uBottomRamp.value = BOTTOM_BLUR_RAMP * scale
    texture.needsUpdate = true
    uniforms.uSource.value = texture
    uniforms.uDirection.value.set(1, 0)
    renderer.setRenderTarget(target)
    this.bands(topEdge, topZone, bottomStart, bottomEnd, () => renderer.render(this.scene, this.camera))

    uniforms.uSource.value = target.texture
    uniforms.uDirection.value.set(0, 1)
    renderer.setRenderTarget(null)
    this.bands(topEdge, topZone, bottomStart, bottomEnd, () => renderer.render(this.scene, this.camera))

    if (topZone > 0) ctx.drawImage(this.canvas, 0, topEdge, width, topZone, 0, topEdge, width, topZone)
    if (bottomEnd > bottomStart) ctx.drawImage(this.canvas, 0, bottomStart, width, bottomEnd - bottomStart, 0, bottomStart, width, bottomEnd - bottomStart)
  }

  applyFallback(ctx, scale, geometry) {
    const { width, height, source } = this
    const w = Math.max(1, Math.round(width / scale))
    const h = Math.max(1, Math.round(height / scale))
    const topEdge = Math.min(h, geometry.topEdge)
    const topZone = Math.min(h - topEdge, geometry.topZone)
    const bottomStart = Math.min(h, geometry.bottomStart)
    const bottomEnd = Math.min(h, geometry.bottomEnd)
    if (!this.work || this.work.width !== w || this.work.height !== h) {
      this.work = canvas()
      this.work.width = w
      this.work.height = h
      this.blurred = canvas()
      this.blurred.width = w
      this.blurred.height = h
      this.mask = canvas()
      this.mask.width = w
      this.mask.height = h
    }
    const work = this.work.getContext('2d')
    const blurred = this.blurred.getContext('2d')
    const mask = this.mask.getContext('2d')
    work.drawImage(source, 0, 0, w, h)
    const native = 'filter' in blurred
    const original = native ? null : work.getImageData(0, 0, w, h)

    for (let i = 0; i < FALLBACK_LEVELS.length; i++) {
      const radius = FALLBACK_LEVELS[i]
      blurred.clearRect(0, 0, w, h)
      if (native) {
        blurred.filter = 'none'
        blurred.fillStyle = '#1c1c1e'
        blurred.fillRect(0, 0, w, h)
        blurred.filter = `blur(${radius}px)`
        blurred.drawImage(this.work, 0, 0)
        blurred.filter = 'none'
      } else {
        blurred.putImageData(gaussianPixels(original, radius), 0, 0)
      }

      const drawBand = (y, bandHeight, gradient) => {
        if (bandHeight <= 0) return
        mask.clearRect(0, 0, w, h)
        mask.globalCompositeOperation = 'source-over'
        mask.drawImage(this.blurred, 0, 0)
        mask.globalCompositeOperation = 'destination-in'
        mask.fillStyle = gradient
        mask.fillRect(0, y, w, bandHeight)
        mask.globalCompositeOperation = 'source-over'
        ctx.imageSmoothingEnabled = true
        ctx.imageSmoothingQuality = 'high'
        ctx.drawImage(this.mask, 0, y, w, bandHeight, 0, y * scale, width, bandHeight * scale)
      }

      const start = 1 - (i + 1) / FALLBACK_LEVELS.length
      const end = 1 - i / FALLBACK_LEVELS.length
      if (topZone > 0) {
        const top = mask.createLinearGradient(0, topEdge, 0, topEdge + topZone)
        top.addColorStop(0, '#fff')
        if (start > 0) top.addColorStop(start, '#fff')
        if (end < 1) top.addColorStop(end, 'transparent')
        top.addColorStop(1, 'transparent')
        drawBand(topEdge, topZone, top)
      }

      if (bottomEnd > bottomStart) {
        const bottom = mask.createLinearGradient(0, bottomStart, 0, bottomStart + BOTTOM_BLUR_RAMP)
        bottom.addColorStop(0, 'transparent')
        if (i > 0) bottom.addColorStop(i / FALLBACK_LEVELS.length, 'transparent')
        if (i < FALLBACK_LEVELS.length - 1) bottom.addColorStop((i + 1) / FALLBACK_LEVELS.length, '#fff')
        bottom.addColorStop(1, '#fff')
        drawBand(bottomStart, bottomEnd - bottomStart, bottom)
      }
    }
  }

  dispose() {
    this.texture?.dispose()
    this.target?.dispose()
    this.material?.dispose()
    this.geometry?.dispose()
    this.renderer?.dispose()
    this.renderer?.forceContextLoss()
  }
}
