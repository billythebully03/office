import { useEffect, useRef } from 'react'
import * as THREE from 'three'

// Порт LiquidGlass из референса (Bum-main): тот же шейдер, те же параметры.
// Фон берётся из скрытого canvas (sceneCanvasRef), в который
// useSceneCapture периодически кладёт снимок страницы: текст и картинки
// за стеклом преломляются.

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

uniform vec2 uResolution;
uniform vec2 uGlassCenter;
uniform vec2 uGlassSize;
uniform float uRadius;
uniform float uBezel;
uniform float uThickness;
uniform float uIOR;
uniform float uBlur;
uniform float uSpecular;
uniform float uRimGlow;
uniform float uTint;
uniform float uShadow;
uniform float uIsPill;
uniform float uShadowK;
uniform float uContour;

uniform sampler2D uSceneTex;
uniform vec2 uScreenResolution;
uniform vec2 uGlobalOffset;
uniform float uHasSceneTex;

float sdRoundedRect(vec2 p, vec2 halfSize, float r) {
  vec2 q = abs(p) - halfSize + r;
  return min(max(q.x, q.y), 0.0) + length(max(q, 0.0)) - r;
}

float surfaceHeight(float t) {
  float s = 1.0 - t;
  return pow(1.0 - s * s * s * s, 0.25);
}

vec3 sampleBackground(vec2 px) {
  vec3 defaultBg = vec3(0.1098, 0.1098, 0.1176);

  if (uHasSceneTex < 0.5) {
    return defaultBg;
  }

  vec2 globalPx = uGlobalOffset + px;
  vec2 sceneUv = vec2(globalPx.x / uScreenResolution.x, 1.0 - (globalPx.y / uScreenResolution.y));

  if (sceneUv.x < 0.0 || sceneUv.x > 1.0 || sceneUv.y < 0.0 || sceneUv.y > 1.0) {
    return defaultBg;
  }

  if (uBlur > 0.05) {
    float b = uBlur * 1.6;
    vec2 uv1 = vec2((globalPx.x + b) / uScreenResolution.x, 1.0 - ((globalPx.y + b) / uScreenResolution.y));
    vec2 uv2 = vec2((globalPx.x - b) / uScreenResolution.x, 1.0 - ((globalPx.y + b) / uScreenResolution.y));
    vec2 uv3 = vec2((globalPx.x + b) / uScreenResolution.x, 1.0 - ((globalPx.y - b) / uScreenResolution.y));
    vec2 uv4 = vec2((globalPx.x - b) / uScreenResolution.x, 1.0 - ((globalPx.y - b) / uScreenResolution.y));

    vec4 c0 = texture2D(uSceneTex, sceneUv);
    vec4 c1 = texture2D(uSceneTex, uv1);
    vec4 c2 = texture2D(uSceneTex, uv2);
    vec4 c3 = texture2D(uSceneTex, uv3);
    vec4 c4 = texture2D(uSceneTex, uv4);

    vec4 avgColor = c0 * 0.36 + (c1 + c2 + c3 + c4) * 0.16;
    return mix(defaultBg, avgColor.rgb, avgColor.a);
  }

  vec4 sceneColor = texture2D(uSceneTex, sceneUv);
  return mix(defaultBg, sceneColor.rgb, sceneColor.a);
}

void main() {
  vec2 screenPx = vec2(vUv.x, 1.0 - vUv.y) * uResolution;
  vec2 p = screenPx - uGlassCenter;
  vec2 halfSize = uGlassSize * 0.5;

  float safeRadius = min(uRadius, min(halfSize.x, halfSize.y) - 1.0);
  safeRadius = max(safeRadius, 0.0);

  float sd = sdRoundedRect(p, halfSize, safeRadius);

  if (sd > 0.0) {
    float shadowFalloff = exp(-sd * sd / 220.0);
    float shadowStrength = (uIsPill > 0.5 ? 0.038 : uShadow * 0.1) * uShadowK;
    gl_FragColor = vec4(0.0, 0.0, 0.0, shadowStrength * shadowFalloff);
    return;
  }

  float distFromEdge = -sd;
  float bezel = min(uBezel, min(safeRadius, min(halfSize.x, halfSize.y)) - 1.0);
  bezel = max(bezel, 1.0);

  float t = clamp(distFromEdge / bezel, 0.0, 1.0);
  float h = surfaceHeight(t);
  float dt = 0.001;
  float h2 = surfaceHeight(min(t + dt, 1.0));
  float dh = (h2 - h) / dt;

  float slopeAngle = atan(dh * (uThickness / bezel));
  float sinR = clamp(sin(slopeAngle) / uIOR, -1.0, 1.0);
  float thetaR = asin(sinR);
  float displacement = h * uThickness * (tan(slopeAngle) - tan(thetaR));

  vec2 grad;
  float eps = 0.5;
  grad.x = sdRoundedRect(p + vec2(eps, 0.0), halfSize, safeRadius) - sdRoundedRect(p - vec2(eps, 0.0), halfSize, safeRadius);
  grad.y = sdRoundedRect(p + vec2(0.0, eps), halfSize, safeRadius) - sdRoundedRect(p - vec2(0.0, eps), halfSize, safeRadius);

  float gradLen = length(grad);
  grad = gradLen > 0.0001 ? grad / gradLen : vec2(0.0);

  float dispSpread = 0.045;
  vec2 offsetR = -grad * (displacement * (1.0 + dispSpread));
  vec2 offsetG = -grad * displacement;
  vec2 offsetB = -grad * (displacement * (1.0 - dispSpread));

  float colR = sampleBackground(screenPx + offsetR).r;
  float colG = sampleBackground(screenPx + offsetG).g;
  float colB = sampleBackground(screenPx + offsetB).b;
  vec3 color = vec3(colR, colG, colB);

  vec2 lightDir = normalize(vec2(0.5, -0.7));
  float rimDot = abs(dot(grad, lightDir));
  float rimFalloff = 1.0 - smoothstep(0.0, bezel * 0.45, distFromEdge);
  float specHighlight = pow(rimDot * rimFalloff, 1.5);
  color += vec3(specHighlight * uSpecular * uRimGlow);

  float innerRim = smoothstep(0.35, 1.2, distFromEdge) * (1.0 - smoothstep(1.2, 2.1, distFromEdge));
  color += vec3(innerRim * 0.055 * uSpecular);

  float angle = atan(grad.y, grad.x) * 1.4;
  vec3 rainbow = 0.5 + 0.5 * cos(angle + vec3(0.0, 2.05, 4.1));
  float rainbowStrength = (specHighlight * 0.65 + innerRim * 0.45) * uSpecular;
  color += rainbow * rainbowStrength;

  float edgeLine = 1.0 - smoothstep(0.0, uContour, distFromEdge);
  if (uIsPill > 0.5) {
    vec3 pillContour = vec3(0.24, 0.24, 0.27);
    color = mix(color, pillContour, edgeLine * 0.55);
  } else {
    color += vec3(edgeLine * uSpecular * 0.34);
    color += rainbow * (edgeLine * 0.28 * uSpecular);
  }

  color = mix(color, vec3(1.0), uTint);
  float alpha = smoothstep(0.0, 1.5, distFromEdge);

  gl_FragColor = vec4(color, alpha);
}
`

export function LiquidGlass({
  radius = 26,
  bezel,
  thickness,
  isPill = true,
  blur = 0.0,
  sceneCanvasRef,
  glow = 1, // 0 — без бликов и свечения
  shadow = 1, // 0 — без тени
  contour = 1.45, // ширина контура в px
}) {
  const containerRef = useRef(null)
  const canvasRef = useRef(null)

  const activeBezel = bezel ?? (isPill ? 17.0 : 20.0)
  const activeThickness = thickness ?? (isPill ? 22.0 : 24.0)

  useEffect(() => {
    const container = containerRef.current
    const canvas = canvasRef.current
    const sceneCanvas = sceneCanvasRef?.current
    if (!container || !canvas) return

    const margin = 26

    const measure = () => {
      const style = getComputedStyle(container)
      const rect = container.getBoundingClientRect()
      return { width: Math.round((parseFloat(style.width) || rect.width) * 100) / 100 || 1, height: Math.round((parseFloat(style.height) || rect.height) * 100) / 100 || 1 }
    }
    const initial = measure()
    let baseW = initial.width
    let baseH = initial.height
    let totalW = baseW + margin * 2
    let totalH = baseH + margin * 2

    let renderer
    try {
      renderer = new THREE.WebGLRenderer({
        canvas,
        alpha: true,
        antialias: false,
        powerPreference: 'high-performance',
      })
    } catch {
      container.classList.add('glass-fallback')
      return () => container.classList.remove('glass-fallback')
    }
    let pixelRatio = Math.min(window.devicePixelRatio || 1, 2)
    renderer.setPixelRatio(pixelRatio)
    renderer.setSize(totalW, totalH)

    const scene = new THREE.Scene()
    const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1)

    let sceneTexture = null
    let textureWidth = 0
    let textureHeight = 0
    const createSceneTexture = () => {
      const texture = new THREE.CanvasTexture(sceneCanvas)
      texture.generateMipmaps = false
      texture.minFilter = THREE.LinearFilter
      texture.magFilter = THREE.LinearFilter
      textureWidth = sceneCanvas.width
      textureHeight = sceneCanvas.height
      return texture
    }
    if (sceneCanvas) sceneTexture = createSceneTexture()

    const uniforms = {
      uResolution: { value: new THREE.Vector2(totalW, totalH) },
      uGlassCenter: { value: new THREE.Vector2(totalW / 2, totalH / 2) },
      uGlassSize: { value: new THREE.Vector2(baseW, baseH) },
      uRadius: { value: radius },
      uThickness: { value: activeThickness },
      uBezel: { value: activeBezel },
      uIOR: { value: isPill ? 2.35 : 2.7 },
      uBlur: { value: blur },
      uSpecular: { value: 0.52 * glow },
      uRimGlow: { value: 0.03 },
      uTint: { value: 0.07 },
      uShadow: { value: 0.035 },
      uShadowK: { value: shadow },
      uContour: { value: contour },
      uIsPill: { value: isPill ? 1.0 : 0.0 },
      uSceneTex: { value: sceneTexture || new THREE.Texture() },
      uScreenResolution: { value: new THREE.Vector2(window.innerWidth, window.innerHeight) },
      uGlobalOffset: { value: new THREE.Vector2(0, 0) },
      uHasSceneTex: { value: sceneTexture ? 1.0 : 0.0 },
    }

    const material = new THREE.ShaderMaterial({
      vertexShader,
      fragmentShader,
      transparent: true,
      depthTest: false,
      uniforms,
    })

    const geometry = new THREE.PlaneGeometry(2, 2)
    scene.add(new THREE.Mesh(geometry, material))

    let frameId
    let sceneVersion = -1
    let rendered = false
    let lastOffsetX = NaN
    let lastOffsetY = NaN
    let lastScreenW = NaN
    let lastScreenH = NaN
    const render = () => {
      let changed = !rendered
      const nextPixelRatio = Math.min(window.devicePixelRatio || 1, 2)
      if (nextPixelRatio !== pixelRatio) {
        pixelRatio = nextPixelRatio
        renderer.setPixelRatio(pixelRatio)
        changed = true
      }
      const { width: curW, height: curH } = measure()
      if (curW > 0 && curH > 0 && (curW !== baseW || curH !== baseH)) {
        baseW = curW
        baseH = curH
        totalW = baseW + margin * 2
        totalH = baseH + margin * 2
        renderer.setSize(totalW, totalH)
        uniforms.uResolution.value.set(totalW, totalH)
        uniforms.uGlassCenter.value.set(totalW / 2, totalH / 2)
        uniforms.uGlassSize.value.set(baseW, baseH)
        changed = true
      }

      const rect = container.getBoundingClientRect()
      const sceneRect = sceneCanvas?.getBoundingClientRect()
      const offsetX = rect.left - margin - (sceneRect?.left || 0)
      const offsetY = rect.top - margin - (sceneRect?.top || 0)
      const screenW = sceneRect?.width || window.innerWidth || 1
      const screenH = sceneRect?.height || window.innerHeight || 1
      if (offsetX !== lastOffsetX || offsetY !== lastOffsetY || screenW !== lastScreenW || screenH !== lastScreenH) {
        uniforms.uGlobalOffset.value.set(offsetX, offsetY)
        uniforms.uScreenResolution.value.set(screenW, screenH)
        lastOffsetX = offsetX
        lastOffsetY = offsetY
        lastScreenW = screenW
        lastScreenH = screenH
        changed = true
      }

      // Размер canvas меняется вместе с клавиатурой; хранилище WebGL нужно перевыделить.
      if (sceneTexture && (sceneCanvas.width !== textureWidth || sceneCanvas.height !== textureHeight)) {
        sceneTexture.dispose()
        sceneTexture = createSceneTexture()
        uniforms.uSceneTex.value = sceneTexture
        sceneVersion = -1
        changed = true
      }
      const version = sceneCanvas?.sceneVersion
      if (sceneTexture && (version === undefined || version !== sceneVersion)) {
        sceneTexture.needsUpdate = true
        sceneVersion = version
        changed = true
      }

      if (changed) {
        renderer.render(scene, camera)
        rendered = true
      }
      frameId = requestAnimationFrame(render)
    }
    render()

    return () => {
      cancelAnimationFrame(frameId)
      sceneTexture?.dispose()
      renderer.dispose()
      material.dispose()
      geometry.dispose()
    }
  }, [radius, activeBezel, activeThickness, isPill, blur, sceneCanvasRef, glow, shadow, contour])

  const margin = 26

  return (
    <div
      ref={containerRef}
      aria-hidden="true"
      style={{
        position: 'absolute',
        top: 0,
        left: 0,
        width: '100%',
        height: '100%',
        pointerEvents: 'none',
        borderRadius: 'inherit',
      }}
    >
      <canvas
        ref={canvasRef}
        style={{
          position: 'absolute',
          top: -margin,
          left: -margin,
          width: `calc(100% + ${margin * 2}px)`,
          height: `calc(100% + ${margin * 2}px)`,
          display: 'block',
          pointerEvents: 'none',
        }}
      />
    </div>
  )
}
