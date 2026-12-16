import {
  AdditiveBlending,
  BoxGeometry,
  CanvasTexture,
  CircleGeometry,
  Color,
  DynamicDrawUsage,
  InstancedBufferAttribute,
  InstancedMesh,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  RingGeometry,
  SRGBColorSpace,
} from 'three'
import { SITE } from '../config.js'
import { mulberry32 } from '../textures.js'
import { canvas } from '../hub/paint.js'

// Shared pieces for the build site: one unit box every brick-like thing is an
// instance of (pile, carried stack, flying pieces, the house), and the one
// brick material they all use (white face with a soft bevel shade and grain,
// tinted per instance), so a brick looks the same wherever it is.

export const UNIT_BOX = new BoxGeometry(1, 1, 1)

// A face texture for a unit box: light centre, darker bevelled rim, speckles.
function paintBrickFace(size = 64) {
  const c = canvas(size, size)
  const ctx = c.getContext('2d')
  const img = ctx.createImageData(size, size)
  const rand = mulberry32(17)
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const e = Math.min(x, y, size - 1 - x, size - 1 - y) / (size * 0.12)
      const rim = Math.min(1, e)
      const top = y < size * 0.14 ? 0.06 : 0 // a hint of light on the upper edge
      const v = (0.72 + rim * 0.26 + top + (rand() - 0.5) * 0.08) * 255
      const i = (y * size + x) * 4
      img.data[i] = img.data[i + 1] = img.data[i + 2] = Math.max(0, Math.min(255, v))
      img.data[i + 3] = 255
    }
  }
  ctx.putImageData(img, 0, 0)
  const t = new CanvasTexture(c)
  t.colorSpace = SRGBColorSpace
  return t
}

const brickFace = paintBrickFace()
export function brickMaterial(extra = {}) {
  return new MeshStandardMaterial({ color: '#ffffff', map: brickFace, roughness: 0.85, metalness: 0, ...extra })
}

// --- Shiny bricks ---------------------------------------------------------------------
// kind: 0 plain, 1 gold, 2 diamond, 3 rainbow (SITE.special, in that order).
export const SPECIALS = [null, SITE.special.gold, SITE.special.diamond, SITE.special.rainbow]
export const specialMult = (kind) => SPECIALS[kind]?.mult ?? 1
export function rollKind(r = Math.random()) {
  let acc = 0
  for (let k = SPECIALS.length - 1; k >= 1; k--) {
    acc += SPECIALS[k].chance
    if (r < acc) return k
  }
  return 0
}
export const brickUniforms = { uTime: { value: 0 } }

// One material for every brick mesh that can hold shiny bricks: a per-instance
// `aKind` attribute turns an instance into polished metallic gold, a faceted
// twinkling diamond or a slowly cycling rainbow, each glowing a little with a
// shine streak sweeping across it, so it never passes for one of the house's
// plain yellow / cyan / magenta toy blocks. Plain bricks look exactly like
// brickMaterial().
let shiny = null
function shinyMaterial() {
  if (shiny) return shiny
  shiny = brickMaterial()
  const gold = new Color(SITE.special.gold.color)
  const diamond = new Color(SITE.special.diamond.color)
  shiny.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = brickUniforms.uTime
    shader.uniforms.uGold = { value: gold }
    shader.uniforms.uDiamond = { value: diamond }
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float aKind;\nattribute float aStyle;\nvarying float vKind;\nvarying float vStyle;\nvarying vec3 vLocal;\nvarying vec3 vSize;\nvarying float vPhase;')
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        vPhase = fract(float(gl_InstanceID) * 0.618);
        vKind = aKind;
        vStyle = aStyle;
        vLocal = position;
        #ifdef USE_INSTANCING
          vSize = vec3(length(instanceMatrix[0].xyz), length(instanceMatrix[1].xyz), length(instanceMatrix[2].xyz));
        #else
          vSize = vec3(1.0);
        #endif`,
      )
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        uniform float uTime;
        uniform vec3 uGold;
        uniform vec3 uDiamond;
        varying float vKind;
        varying float vStyle;
        varying vec3 vLocal;
        varying vec3 vSize;
        varying float vPhase;
        float hash2(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
        vec3 hue2rgb(float h) { return clamp(abs(mod(h * 6.0 + vec3(0.0, 4.0, 2.0), 6.0) - 3.0) - 1.0, 0.0, 1.0); }
        vec3 shinyColor() {
          if (vKind > 2.5) return hue2rgb(fract(uTime * 0.25 + (vLocal.x + vLocal.y * 0.6 + vLocal.z * 0.8) * 0.45));
          return vKind > 1.5 ? uDiamond : uGold;
        }
        // In-face coordinates (-0.5..0.5) of this fragment.
        vec2 faceUV() {
          vec3 f = step(vec3(0.497), abs(vLocal));
          return f.x > 0.5 ? vLocal.zy : f.y > 0.5 ? vLocal.xz : vLocal.xy;
        }
        // A bright diagonal band sweeping across the brick every couple of seconds.
        float shinyStreak() {
          vec3 p = vLocal * vSize;
          float s = fract(uTime * 0.4 + vPhase - (p.x + p.y * 1.4 + p.z) * 0.3);
          return smoothstep(0.07, 0.0, abs(s - 0.5));
        }
        // Diamond: a few points per face that flash in turn.
        float shinyTwinkle() {
          vec2 g = faceUV() * 5.0 + vPhase * 7.0;
          vec2 cell = floor(g);
          float h = hash2(cell);
          float spot = smoothstep(0.32, 0.0, length(fract(g) - 0.5));
          return step(0.72, h) * spot * pow(max(0.0, sin(uTime * 3.5 + h * 40.0)), 12.0);
        }`,
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        if (vStyle > 0.5) {
          // Toy block: the tint with a bevel measured in metres (so long blocks
          // keep a thin rim), and style 2 adds a red-brick pattern on its sides.
          vec3 baseCol = diffuse;
          #if defined(USE_COLOR) || defined(USE_COLOR_ALPHA)
            baseCol *= vColor.rgb;
          #endif
          vec3 p = vLocal * vSize;
          vec3 face = step(vec3(0.497), abs(vLocal));
          vec3 e = vSize * 0.5 - abs(p) + face * 10.0;
          float rim = smoothstep(0.0, 0.07, min(e.x, min(e.y, e.z)));
          float shade = 0.8 + 0.2 * rim + face.y * 0.04;
          if (vStyle > 1.5 && face.y < 0.5) {
            float rows = max(1.0, floor(vSize.y / 0.115 + 0.5));
            float v = (p.y / vSize.y + 0.5) * rows;
            float row = floor(v);
            float u = (face.x > 0.5 ? p.z : p.x) / 0.26 + row * 0.5;
            float mortar = 1.0 - (1.0 - step(fract(v), 0.12)) * (1.0 - step(fract(u), 0.07));
            shade *= mix(0.9 + 0.16 * hash2(vec2(row, floor(u))), 0.58, mortar);
          }
          diffuseColor.rgb = baseCol * shade;
        }
        if (vKind > 0.5) {
          // Polished face with a bright bevel (5 cm, measured in metres).
          vec3 pm = vLocal * vSize;
          vec3 fc = step(vec3(0.497), abs(vLocal));
          vec3 em = vSize * 0.5 - abs(pm) + fc * 10.0;
          float edge = 1.0 - smoothstep(0.0, 0.05, min(em.x, min(em.y, em.z)));
          vec3 col = shinyColor();
          if (vKind > 1.5 && vKind < 2.5) {
            // Diamond: concentric facet bands, pale at their crests.
            vec2 q = faceUV();
            float f = fract((abs(q.x) + abs(q.y)) * 3.0);
            col = mix(col * 0.75, vec3(0.88, 1.0, 1.0), smoothstep(0.5, 1.0, f) * 0.55);
          }
          diffuseColor.rgb = col * (0.9 + edge * 0.45);
        }`,
      )
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nif (vKind > 0.5) roughnessFactor = vKind < 1.5 ? 0.22 : vKind < 2.5 ? 0.08 : 0.25;')
      .replace('#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>\nif (vKind > 0.5) metalnessFactor = vKind < 1.5 ? 0.55 : vKind < 2.5 ? 0.25 : 0.15;')
      .replace(
        '#include <emissivemap_fragment>',
        `#include <emissivemap_fragment>
        if (vKind > 0.5) {
          totalEmissiveRadiance += shinyColor() * (0.34 + 0.1 * sin(uTime * 3.0 + vPhase * 6.28));
          totalEmissiveRadiance += vec3(1.0, 0.98, 0.9) * shinyStreak() * 0.9;
          if (vKind > 1.5 && vKind < 2.5) totalEmissiveRadiance += vec3(1.6) * shinyTwinkle();
        }`,
      )
  }
  shiny.customProgramCacheKey = () => 'site-shiny-brick'
  return shiny
}

// An InstancedMesh of unit boxes that can show shiny bricks (its own copy of
// the box so it can carry the per-instance kind and style). setKind(i, k)
// marks a shiny one, setStyle(i, s) picks its face look.
export function shinyBrickMesh(count) {
  const geo = UNIT_BOX.clone()
  const kinds = new InstancedBufferAttribute(new Float32Array(count), 1)
  kinds.setUsage(DynamicDrawUsage)
  geo.setAttribute('aKind', kinds)
  // Style: 0 clay face (the texture), 1 smooth toy block, 2 block with a brick pattern.
  const styles = new InstancedBufferAttribute(new Float32Array(count), 1)
  styles.setUsage(DynamicDrawUsage)
  geo.setAttribute('aStyle', styles)
  const mesh = new InstancedMesh(geo, shinyMaterial(), count)
  mesh.setStyle = (i, k) => {
    if (styles.array[i] === k) return
    styles.array[i] = k
    styles.needsUpdate = true
  }
  mesh.setKind = (i, k) => {
    if (kinds.array[i] === k) return
    kinds.array[i] = k
    kinds.needsUpdate = true
  }
  mesh.clearKinds = () => {
    kinds.array.fill(0)
    kinds.needsUpdate = true
  }
  return mesh
}

// Glowing mat on the ground that opens a window (same look as the hub's).
export function zoneMat(parent, x, z, color, r = 1.8) {
  const m = new MeshBasicMaterial({ color, transparent: true, opacity: 0.5, blending: AdditiveBlending, depthWrite: false })
  const disc = new Mesh(new CircleGeometry(r, 40), m)
  disc.rotation.x = -Math.PI / 2
  disc.position.set(x, 0.06, z)
  const ringMat = new MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.8, blending: AdditiveBlending, depthWrite: false })
  const ring = new Mesh(new RingGeometry(r * 0.92, r * 1.03, 48), ringMat)
  ring.rotation.x = -Math.PI / 2
  ring.position.set(x, 0.07, z)
  parent.add(disc, ring)
  return { x, z, r, matMat: m, ringMat, ring, active: false }
}

// Shortest signed angle from a to b.
export function angleDelta(a, b) {
  return Math.atan2(Math.sin(b - a), Math.cos(b - a))
}
export const smooth = (t) => t * t * (3 - 2 * t)
export const easeOutBack = (t) => {
  const c = 1.9
  return 1 + (c + 1) * Math.pow(t - 1, 3) + c * Math.pow(t - 1, 2)
}
