import * as THREE from 'three'

export const ZONE_PX = 150
export const MAX_BLUR = 9

// Одно и то же распределение используется для верхнего и нижнего края.
export function blurRadius(distance, zone = ZONE_PX, max = MAX_BLUR) {
  if (zone <= 0 || distance >= zone) return 0
  const t = Math.max(0, 1 - distance / zone)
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

void main() {
  float edge = min(vUv.y, 1.0 - vUv.y) * uResolution.y;
  float t = clamp(1.0 - edge / uZone, 0.0, 1.0);
  float radius = uMaxBlur * t * t * (3.0 - 2.0 * t);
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

  bands(zone, draw) {
    this.renderer.setScissorTest(false)
    this.renderer.clear()
    this.renderer.setScissorTest(true)
    this.renderer.setScissor(0, this.height - zone, this.width, zone)
    draw()
    this.renderer.setScissor(0, 0, this.width, zone)
    draw()
    this.renderer.setScissorTest(false)
  }

  apply(ctx, scale) {
    const { width, height } = this
    const zone = Math.max(1, Math.ceil(Math.min(ZONE_PX * scale, height / 2)))
    if (!this.renderer) {
      this.applyFallback(ctx, scale)
      return
    }

    const { renderer, uniforms, texture, target } = this
    uniforms.uZone.value = Math.min(ZONE_PX * scale, height / 2)
    uniforms.uMaxBlur.value = MAX_BLUR * scale
    texture.needsUpdate = true
    uniforms.uSource.value = texture
    uniforms.uDirection.value.set(1, 0)
    renderer.setRenderTarget(target)
    this.bands(zone, () => renderer.render(this.scene, this.camera))

    uniforms.uSource.value = target.texture
    uniforms.uDirection.value.set(0, 1)
    renderer.setRenderTarget(null)
    this.bands(zone, () => renderer.render(this.scene, this.camera))

    ctx.drawImage(this.canvas, 0, 0, width, zone, 0, 0, width, zone)
    ctx.drawImage(this.canvas, 0, height - zone, width, zone, 0, height - zone, width, zone)
  }

  applyFallback(ctx, scale) {
    const { width, height, source } = this
    const w = Math.max(1, Math.round(width / scale))
    const h = Math.max(1, Math.round(height / scale))
    const z = Math.min(h / 2, ZONE_PX)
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

      mask.clearRect(0, 0, w, h)
      mask.globalCompositeOperation = 'source-over'
      mask.drawImage(this.blurred, 0, 0)
      mask.globalCompositeOperation = 'destination-in'

      const start = 1 - (i + 1) / FALLBACK_LEVELS.length
      const end = 1 - i / FALLBACK_LEVELS.length
      const gradient = mask.createLinearGradient(0, 0, 0, h)
      const stops = [
        [0, '#fff'],
        [start * z / h, '#fff'],
        [end * z / h, 'transparent'],
        [1 - end * z / h, 'transparent'],
        [1 - start * z / h, '#fff'],
        [1, '#fff'],
      ]
      let previous = -1
      for (const [position, color] of stops) {
        if (position !== previous) gradient.addColorStop(position, color)
        previous = position
      }
      mask.fillStyle = gradient
      mask.fillRect(0, 0, w, h)
      mask.globalCompositeOperation = 'source-over'
      ctx.imageSmoothingEnabled = true
      ctx.imageSmoothingQuality = 'high'
      ctx.drawImage(this.mask, 0, 0, w, h, 0, 0, width, height)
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
