import {
  AdditiveBlending,
  BoxGeometry,
  BufferAttribute,
  BufferGeometry,
  CanvasTexture,
  Color,
  DoubleSide,
  DynamicDrawUsage,
  Group,
  InstancedMesh,
  MeshBasicMaterial,
  MeshLambertMaterial,
  NormalBlending,
  Object3D,
  PlaneGeometry,
  Points,
  ShaderMaterial,
} from 'three'
import { mulberry32, paintSoftDot } from '../textures.js'

// Particles and ambient life:
//  - burst(kind, x, y, z): confetti and brick debris (lit boxes), sparkles and
//    dust (soft additive / alpha points)
//  - butterflies over the plaza, birds circling high up, fireflies at night
// Fixed-size pools, no per-frame allocation; scaled by the preset's `particles`.

const tmpColor = new Color()
const o = new Object3D()

// --- Box particles (confetti, debris) ------------------------------------------------
function boxPool(scene, max) {
  const mesh = new InstancedMesh(new BoxGeometry(1, 1, 1), new MeshLambertMaterial({ color: '#ffffff' }), max)
  mesh.instanceMatrix.setUsage(DynamicDrawUsage)
  mesh.frustumCulled = false
  mesh.count = 0
  scene.add(mesh)
  const parts = Array.from({ length: max }, () => ({ life: 0, max: 1, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, rx: 0, ry: 0, spin: 0, sz: 1, sx: 1, sy: 1, drag: 0, flutter: 0, floor: 0.05, floorFn: null }))
  // A dead slot holds a zero-scale matrix, written once when it dies (never per frame).
  o.scale.set(0, 0, 0)
  o.updateMatrix()
  for (let i = 0; i < max; i++) mesh.setMatrixAt(i, o.matrix)
  let cursor = 0
  let shown = 0 // mesh.count last frame
  return {
    spawn(p) {
      const i = cursor
      const q = parts[i]
      cursor = (cursor + 1) % max
      Object.assign(q, p)
      q.max = p.life
      q.floor = p.floor ?? 0.05
      q.floorFn = p.floorFn ?? null
      mesh.setColorAt(i, tmpColor.set(p.color))
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true
    },
    update(dt) {
      let n = 0
      for (let i = 0; i < max; i++) {
        const q = parts[i]
        if (q.life <= 0) continue
        {
          q.life -= dt
          q.vy -= 14 * dt * (q.flutter ? 0.25 : 1)
          const drag = Math.exp(-q.drag * dt)
          q.vx *= drag
          q.vz *= drag
          if (q.flutter) q.vy = Math.max(q.vy, -2.2)
          q.x += q.vx * dt + (q.flutter ? Math.sin(q.life * 9 + i) * dt * 1.2 : 0)
          q.y += q.vy * dt
          q.z += q.vz * dt
          const fl = q.floorFn ? q.floorFn(q.x, q.z) : q.floor
          if (q.y < fl && q.vy < 0) {
            q.y = fl
            q.vy *= -0.3
            q.vx *= 0.6
            q.vz *= 0.6
          }
          q.rx += q.spin * dt
          q.ry += q.spin * 0.7 * dt
          const fade = Math.min(1, q.life / 0.4)
          o.position.set(q.x, q.y, q.z)
          o.rotation.set(q.rx, q.ry, 0)
          if (q.life <= 0) o.scale.set(0, 0, 0) // died this frame: park it
          else {
            o.scale.set(q.sx * fade, q.sy * fade, q.sz * fade)
            n = i + 1
          }
        }
        o.updateMatrix()
        mesh.setMatrixAt(i, o.matrix)
      }
      mesh.count = n
      // Upload only the slots drawn, and nothing at all once the pool has gone quiet.
      if (n > 0 || shown > 0) {
        mesh.instanceMatrix.clearUpdateRanges()
        mesh.instanceMatrix.addUpdateRange(0, Math.max(n, shown) * 16)
        mesh.instanceMatrix.needsUpdate = true
      }
      shown = n
    },
  }
}

// --- Point particles (sparkles, dust, fireflies) ---------------------------------------
const pointVert = /* glsl */ `
  attribute float size;
  attribute float alpha;
  attribute vec3 tint;
  varying float vAlpha;
  varying vec3 vTint;
  void main() {
    vAlpha = alpha;
    vTint = tint;
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    gl_PointSize = size * (300.0 / -mv.z);
    gl_Position = projectionMatrix * mv;
  }`
const pointFrag = /* glsl */ `
  uniform sampler2D map;
  varying float vAlpha;
  varying vec3 vTint;
  void main() {
    vec4 t = texture2D(map, gl_PointCoord);
    gl_FragColor = vec4(vTint * t.rgb, t.a * vAlpha);
  }`

function pointPool(scene, max, additive) {
  const geo = new BufferGeometry()
  const pos = new Float32Array(max * 3)
  const size = new Float32Array(max)
  const alpha = new Float32Array(max)
  const tint = new Float32Array(max * 3)
  geo.setAttribute('position', new BufferAttribute(pos, 3).setUsage(DynamicDrawUsage))
  geo.setAttribute('size', new BufferAttribute(size, 1).setUsage(DynamicDrawUsage))
  geo.setAttribute('alpha', new BufferAttribute(alpha, 1).setUsage(DynamicDrawUsage))
  geo.setAttribute('tint', new BufferAttribute(tint, 3).setUsage(DynamicDrawUsage))
  const tex = new CanvasTexture(paintSoftDot(64))
  const mat = new ShaderMaterial({
    uniforms: { map: { value: tex } },
    vertexShader: pointVert,
    fragmentShader: pointFrag,
    transparent: true,
    depthWrite: false,
    blending: additive ? AdditiveBlending : NormalBlending,
  })
  const points = new Points(geo, mat)
  points.frustumCulled = false
  scene.add(points)
  const parts = Array.from({ length: max }, () => ({ life: 0, max: 1, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, s: 1, g: 0, grow: 0, a: 1 }))
  let cursor = 0
  let shown = 0 // draw range last frame
  return {
    spawn(p) {
      const i = cursor
      cursor = (cursor + 1) % max
      Object.assign(parts[i], p)
      parts[i].max = p.life
      tmpColor.set(p.color)
      tint[i * 3] = tmpColor.r
      tint[i * 3 + 1] = tmpColor.g
      tint[i * 3 + 2] = tmpColor.b
      geo.attributes.tint.needsUpdate = true // tints change only here
    },
    update(dt) {
      let n = 0
      for (let i = 0; i < max; i++) {
        const q = parts[i]
        if (q.life <= 0) continue
        q.life -= dt
        if (q.life <= 0) {
          alpha[i] = 0 // died this frame
          continue
        }
        n = i + 1
        q.vy += q.g * dt
        q.vx *= 1 - 2 * dt
        q.vz *= 1 - 2 * dt
        q.x += q.vx * dt
        q.y += q.vy * dt
        q.z += q.vz * dt
        const t = 1 - q.life / q.max
        pos[i * 3] = q.x
        pos[i * 3 + 1] = q.y
        pos[i * 3 + 2] = q.z
        size[i] = q.s * (1 + q.grow * t)
        alpha[i] = q.a * Math.min(1, q.life / (q.max * 0.5)) * Math.min(1, t * 8 + 0.2)
      }
      // Draw only up to the last live point; upload nothing once the pool has gone quiet.
      geo.setDrawRange(0, n)
      if (n > 0 || shown > 0) {
        geo.attributes.position.needsUpdate = true
        geo.attributes.size.needsUpdate = true
        geo.attributes.alpha.needsUpdate = true
      }
      shown = n
    },
  }
}

const CONFETTI = ['#ff4d5e', '#ffd23a', '#38e06a', '#2fc6ff', '#b45cff', '#ff8a1f', '#ffffff']

export function createFx(scene, preset) {
  const k = preset.particles ?? 1
  const boxes = boxPool(scene, Math.round(260 * k) + 40)
  const glows = pointPool(scene, Math.round(360 * k) + 40, true)
  const soft = pointPool(scene, Math.round(160 * k) + 20, false)
  const r = Math.random

  // dx/dz: a push direction for 'puff' (mortar squeezed out of a joint); floor /
  // floorFn(x, z): the height 'chip' bounces at (e.g. the house slab).
  function burst(kind, x, y, z, { count = 1, color = null, power = 1, dx = 0, dz = 0, floor = 0.05, floorFn = null } = {}) {
    const n = Math.max(1, Math.round(count * k))
    for (let i = 0; i < n; i++) {
      const a = r() * Math.PI * 2
      if (kind === 'confetti') {
        const sp = (3 + r() * 5) * power
        boxes.spawn({ x, y, z, vx: Math.cos(a) * sp * 0.6, vy: (6 + r() * 6) * power, vz: Math.sin(a) * sp * 0.6, life: 2.2 + r() * 1.4, color: CONFETTI[i % CONFETTI.length], sx: 0.26, sy: 0.03, sz: 0.16, spin: 6 + r() * 10, rx: r() * 6, ry: r() * 6, drag: 1.6, flutter: 1 })
      } else if (kind === 'debris') {
        const sp = 2 + r() * 3
        boxes.spawn({ x, y, z, vx: Math.cos(a) * sp, vy: 3 + r() * 4, vz: Math.sin(a) * sp, life: 1.2 + r() * 0.6, color: color ?? '#c9553b', sx: 0.34, sy: 0.17, sz: 0.2, spin: 8, rx: 0, ry: 0, drag: 0.4, flutter: 0 })
      } else if (kind === 'sparkle') {
        const sp = (1.5 + r() * 3) * power
        glows.spawn({ x, y, z, vx: Math.cos(a) * sp, vy: (r() * 3 + 1) * power, vz: Math.sin(a) * sp, life: 0.5 + r() * 0.6, color: color ?? '#ffe27a', s: 0.5 + r() * 0.6, g: -2, grow: -0.6, a: 1 })
      } else if (kind === 'ring') {
        const sp = 6 * power
        glows.spawn({ x, y, z, vx: Math.cos((i / n) * Math.PI * 2) * sp, vy: 0.5, vz: Math.sin((i / n) * Math.PI * 2) * sp, life: 0.55, color: color ?? '#7fffb0', s: 0.7, g: 0, grow: -0.5, a: 1 })
      } else if (kind === 'dust') {
        const sp = 0.6 + r() * 1.4
        soft.spawn({ x: x + Math.cos(a) * 0.3, y: y + 0.1, z: z + Math.sin(a) * 0.3, vx: Math.cos(a) * sp * power, vy: 0.4 + r() * 0.6, vz: Math.sin(a) * sp * power, life: 0.6 + r() * 0.5, color: color ?? '#c9a982', s: 0.9 + r() * 0.6, g: -0.3, grow: 1.5, a: 0.55 })
      } else if (kind === 'firework') {
        // A spherical shell: even directions, slight gravity, long sparkly life.
        const u = r() * 2 - 1
        const sp = (7 + r() * 2) * power
        const s = Math.sqrt(1 - u * u)
        glows.spawn({ x, y, z, vx: Math.cos(a) * s * sp, vy: u * sp, vz: Math.sin(a) * s * sp, life: 1.1 + r() * 0.7, color: color ?? CONFETTI[i % 6], s: 0.8 + r() * 0.5, g: -3.2, grow: -0.5, a: 1 })
      } else if (kind === 'mortar') {
        const sp = 0.5 + r() * 1.2
        soft.spawn({ x, y, z, vx: Math.cos(a) * sp * power, vy: 0.3 + r() * 0.7, vz: Math.sin(a) * sp * power, life: 0.45 + r() * 0.3, color: color ?? '#efe6d6', s: 0.5 + r() * 0.4, g: -0.5, grow: 1.4, a: 0.7 })
      } else if (kind === 'puff') {
        // Mortar squeezed out under a brick as it lands: low, fast, spreads and fades.
        const sp = (1.2 + r() * 1.4) * power
        soft.spawn({ x, y, z, vx: dx * sp + Math.cos(a) * 0.5, vy: 0.15 + r() * 0.35, vz: dz * sp + Math.sin(a) * 0.5, life: 0.35 + r() * 0.25, color: color ?? '#e9dfcc', s: 0.45 + r() * 0.35, g: -0.4, grow: 2.2, a: 0.75 })
      } else if (kind === 'chip') {
        // Small brick chips knocked off on impact: hop, spin, bounce on `floor`.
        const sp = (0.7 + r() * 1.3) * power
        const c = 0.05 + r() * 0.06
        boxes.spawn({ x, y, z, vx: Math.cos(a) * sp, vy: 2 + r() * 2.2, vz: Math.sin(a) * sp, life: 0.55 + r() * 0.35, color: color ?? '#c9553b', sx: c * 1.4, sy: c, sz: c, spin: 10 + r() * 12, rx: r() * 6, ry: r() * 6, drag: 0.6, flutter: 0, floor, floorFn })
      } else if (kind === 'tumble') {
        // A whole brick knocked off a heap: rolls out, bounces, lies a moment, fades.
        const sp = (1.6 + r() * 2.2) * power
        boxes.spawn({ x: x + Math.cos(a) * 0.4, y, z: z + Math.sin(a) * 0.4, vx: Math.cos(a) * sp, vy: 2 + r() * 2.5, vz: Math.sin(a) * sp, life: 2.4 + r() * 0.8, color: color ?? '#c9553b', sx: 0.5, sy: 0.21, sz: 0.27, spin: 7 + r() * 6, rx: r() * 6, ry: r() * 6, drag: 1.2, flutter: 0, floor, floorFn })
      } else if (kind === 'smoke') {
        // Chimney smoke: a soft puff that rises, drifts downwind and swells.
        soft.spawn({ x: x + (r() - 0.5) * 0.3, y, z: z + (r() - 0.5) * 0.3, vx: 0.3 + (r() - 0.5) * 0.2, vy: 0.7 + r() * 0.4, vz: (r() - 0.5) * 0.2, life: 2.2 + r() * 0.8, color: color ?? '#ececf0', s: 0.8 + r() * 0.4, g: 0.05, grow: 3, a: 0.45 })
      } else if (kind === 'coin') {
        // A gold coin thrown up in a fountain: flat, spinning, bounces on `floor`.
        const sp = (1 + r() * 2.2) * power
        boxes.spawn({ x, y, z, vx: Math.cos(a) * sp, vy: 5 + r() * 3.5, vz: Math.sin(a) * sp, life: 1.3 + r() * 0.5, color: color ?? (i % 3 ? '#ffc21f' : '#ffe066'), sx: 0.3, sy: 0.05, sz: 0.3, spin: 9 + r() * 8, rx: r() * 6, ry: r() * 6, drag: 0.5, flutter: 0, floor, floorFn })
      } else if (kind === 'shard') {
        // A streak of light shooting out (diamond landing).
        const u = r() * 1.6 - 0.3
        const sp = (7 + r() * 5) * power
        const c = Math.sqrt(Math.max(0, 1 - u * u))
        glows.spawn({ x, y, z, vx: Math.cos(a) * c * sp, vy: u * sp, vz: Math.sin(a) * c * sp, life: 0.3 + r() * 0.25, color: color ?? (i % 2 ? '#7ff6ff' : '#ffffff'), s: 0.55 + r() * 0.35, g: -3, grow: -0.8, a: 1 })
      } else if (kind === 'ember') {
        // A flight-trail spark: drifts up and shrinks fast.
        glows.spawn({ x: x + (r() - 0.5) * 0.15, y, z: z + (r() - 0.5) * 0.15, vx: (r() - 0.5) * 0.8, vy: 0.4 + r() * 0.8, vz: (r() - 0.5) * 0.8, life: 0.28 + r() * 0.22, color: color ?? '#ff8a1f', s: (0.6 + r() * 0.5) * power, g: 1.2, grow: -0.7, a: 1 })
      } else if (kind === 'glint') {
        glows.spawn({ x, y, z, vx: 0, vy: 0.3, vz: 0, life: 0.55, color: color ?? '#fff3a0', s: 1.3 * power, g: 0, grow: -0.9, a: 1 })
      } else if (kind === 'pour') {
        // Bricks tumbling out of a tipped container.
        const sp = 0.6 + r() * 1.6
        boxes.spawn({ x: x + (r() - 0.5) * 1.6, y, z: z + (r() - 0.5) * 0.8, vx: Math.cos(a) * sp, vy: -1 - r() * 2, vz: Math.sin(a) * sp, life: 0.9 + r() * 0.4, color: color ?? '#c9553b', sx: 0.5, sy: 0.22, sz: 0.25, spin: 5 + r() * 6, rx: r() * 6, ry: r() * 6, drag: 0.2, flutter: 0 })
      } else if (kind === 'rise') {
        glows.spawn({ x: x + Math.cos(a) * power, y, z: z + Math.sin(a) * power, vx: 0, vy: 2 + r() * 3, vz: 0, life: 0.8 + r() * 0.6, color: color ?? '#7fd8ff', s: 0.4 + r() * 0.4, g: 0, grow: -0.4, a: 0.9 })
      }
    }
  }

  // --- Ambient life ---
  const ambient = new Group()
  scene.add(ambient)
  const rand = mulberry32(99)

  // Butterflies and birds: wing quads in two instanced meshes (two draw calls).
  // Each creature is an unrendered Object3D rig; its wings' world matrices are
  // copied into the instance buffers every frame.
  const rigRoot = new Group()
  const wingGeo = new PlaneGeometry(0.42, 0.32)
  wingGeo.translate(0.21, 0, 0)
  const bfColors = ['#ffd23a', '#ff7fbf', '#7fd8ff', '#ffffff', '#ff9a3c', '#b98cff']
  const bfCount = Math.round(10 * Math.max(k, 0.5))
  const bfWings = new InstancedMesh(wingGeo, new MeshBasicMaterial({ color: '#ffffff', side: DoubleSide }), bfCount * 2)
  bfWings.instanceMatrix.setUsage(DynamicDrawUsage)
  bfWings.frustumCulled = false
  const butterflies = []
  for (let i = 0; i < bfCount; i++) {
    const g = new Group()
    const l = new Object3D()
    const rr = new Object3D()
    rr.scale.x = -1
    g.add(l, rr)
    rigRoot.add(g)
    bfWings.setColorAt(i * 2, tmpColor.set(bfColors[i % bfColors.length]))
    bfWings.setColorAt(i * 2 + 1, tmpColor)
    butterflies.push({ g, l, r: rr, cx: (rand() - 0.5) * 70, cz: (rand() - 0.5) * 70, rad: 3 + rand() * 6, sp: 0.3 + rand() * 0.4, ph: rand() * 10, h: 1.2 + rand() * 2 })
  }
  ambient.add(bfWings)

  const birdGeo = new PlaneGeometry(1.2, 0.35)
  birdGeo.translate(0.6, 0, 0)
  const birdWings = new InstancedMesh(birdGeo, new MeshBasicMaterial({ color: '#2a2f3a', side: DoubleSide, fog: false }), 14)
  birdWings.instanceMatrix.setUsage(DynamicDrawUsage)
  birdWings.frustumCulled = false
  const birds = []
  for (let i = 0; i < 7; i++) {
    const g = new Group()
    const l = new Object3D()
    const rr = new Object3D()
    rr.scale.x = -1
    g.add(l, rr)
    rigRoot.add(g)
    birds.push({ g, l, r: rr, rad: 40 + rand() * 40, h: 38 + rand() * 20, sp: 0.08 + rand() * 0.06, ph: rand() * 6.28, flap: 5 + rand() * 3 })
  }
  ambient.add(birdWings)

  // Fireflies: steady glow points, only at night.
  const flyCount = Math.round(70 * Math.max(k, 0.4))
  const flies = Array.from({ length: flyCount }, () => ({ x: (rand() - 0.5) * 110, z: (rand() - 0.5) * 110, h: 0.6 + rand() * 3, ph: rand() * 10 }))
  let flyTimer = 0

  return {
    burst,
    update(dt, elapsed, night) {
      boxes.update(dt)
      glows.update(dt)
      soft.update(dt)

      for (const b of butterflies) {
        const t = elapsed * b.sp + b.ph
        const x = b.cx + Math.cos(t) * b.rad + Math.sin(t * 2.3) * 1.5
        const z = b.cz + Math.sin(t * 1.3) * b.rad
        const y = b.h + Math.sin(t * 3.1) * 0.6
        b.g.position.set(x, y, z)
        b.g.rotation.y = -t + Math.PI / 2
        const flap = Math.sin(elapsed * 18 + b.ph) * 1.1
        b.l.rotation.y = flap
        b.r.rotation.y = -flap
      }
      bfWings.visible = night < 0.6
      for (const b of birds) {
        const t = elapsed * b.sp + b.ph
        b.g.position.set(Math.cos(t) * b.rad, b.h + Math.sin(t * 2) * 3, Math.sin(t) * b.rad)
        b.g.rotation.y = -t
        const flap = Math.sin(elapsed * b.flap + b.ph) * 0.6
        b.l.rotation.z = flap
        b.r.rotation.z = -flap
      }
      rigRoot.updateMatrixWorld(true)
      butterflies.forEach((b, i) => {
        bfWings.setMatrixAt(i * 2, b.l.matrixWorld)
        bfWings.setMatrixAt(i * 2 + 1, b.r.matrixWorld)
      })
      bfWings.instanceMatrix.needsUpdate = true
      birds.forEach((b, i) => {
        birdWings.setMatrixAt(i * 2, b.l.matrixWorld)
        birdWings.setMatrixAt(i * 2 + 1, b.r.matrixWorld)
      })
      birdWings.instanceMatrix.needsUpdate = true
      if (night > 0.3) {
        flyTimer -= dt
        if (flyTimer <= 0) {
          flyTimer = 0.05
          const f = flies[Math.floor(Math.random() * flies.length)]
          glows.spawn({ x: f.x + Math.sin(elapsed + f.ph) * 2, y: f.h, z: f.z + Math.cos(elapsed * 0.7 + f.ph) * 2, vx: (Math.random() - 0.5) * 0.6, vy: 0.2, vz: (Math.random() - 0.5) * 0.6, life: 2.5, color: '#d8ff6a', s: 0.35, g: 0, grow: 0, a: night })
        }
      }
    },
  }
}
