import {
  BoxGeometry,
  ConeGeometry,
  CylinderGeometry,
  DoubleSide,
  Group,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  SphereGeometry,
  Vector3,
} from 'three'
import { SITE } from '../config.js'
import { put, solidBox, std } from '../propkit.js'
import { toTexture } from '../textures.js'
import { canvas, paintBricks } from '../hub/paint.js'
import { bakeGroup, srgbTexture } from '../hub/kit.js'
import { createHum, falloff, sfx } from '../audio.js'
import { angleDelta, smooth } from './kit.js'
import { kick } from '../camera.js'

// The tower crane that keeps the pile stocked. While the pile is low it runs a
// cycle: lift the loaded container off the staging pallets, swing it over the
// pile, lower, tip it (bricks pour out and settle into the pile), right it,
// swing back and set it down to be reloaded. A motor hum follows the moves.

function latticeTexture() {
  const c = canvas(64, 64)
  const ctx = c.getContext('2d')
  ctx.strokeStyle = '#ffffff'
  ctx.lineWidth = 7
  ctx.strokeRect(3, 3, 58, 58)
  ctx.lineWidth = 5
  ctx.beginPath()
  ctx.moveTo(3, 3)
  ctx.lineTo(61, 61)
  ctx.stroke()
  const t = srgbTexture(c)
  t.wrapS = t.wrapT = 1000
  return t
}

// Ribbed shipping-container steel.
function paintRibs() {
  const c = canvas(128, 64)
  const ctx = c.getContext('2d')
  ctx.fillStyle = '#ff7a1f'
  ctx.fillRect(0, 0, 128, 64)
  for (let x = 0; x < 128; x += 16) {
    ctx.fillStyle = 'rgba(0,0,0,0.18)'
    ctx.fillRect(x, 0, 5, 64)
    ctx.fillStyle = 'rgba(255,255,255,0.18)'
    ctx.fillRect(x + 6, 0, 3, 64)
  }
  ctx.fillStyle = 'rgba(0,0,0,0.3)'
  ctx.fillRect(0, 0, 128, 4)
  ctx.fillRect(0, 60, 128, 4)
  return c
}

const PHASES = [
  ['rest', 3],
  ['lift', 2.4],
  ['swing', 5],
  ['lower', 2],
  ['tip', 0.8],
  ['pour', 1.8],
  ['untip', 0.9],
  ['raise', 1.8],
  ['back', 5],
  ['set', 2.4],
]

export function buildCrane(root, statics, fx, pile) {
  const { x: cx, z: cz, height: H, jib: J } = SITE.crane
  const stage = { x: -36.7, z: -15 }
  const aim = (x, z) => ({ yaw: Math.atan2(-(z - cz), x - cx), reach: Math.hypot(x - cx, z - cz) })
  const A = aim(stage.x, stage.z)
  const B = aim(pile.x, pile.z)

  // Mast + base (static).
  const tex = latticeTexture()
  const yellow = new MeshStandardMaterial({ color: '#ffc21f', map: tex, alphaTest: 0.5, side: DoubleSide, roughness: 0.6 })
  const mastTex = tex.clone()
  mastTex.repeat.set(1, H / 2)
  const mastMat = yellow.clone()
  mastMat.map = mastTex
  const mast = new Mesh(new BoxGeometry(2, H, 2), mastMat)
  mast.position.set(cx, H / 2, cz)
  statics.add(mast)
  put(statics, new BoxGeometry(4.4, 1, 4.4), std('#9a9ca3'), cx, 0.5, cz)
  for (const [dx, dz] of [[-1.9, -1.9], [1.9, -1.9], [-1.9, 1.9], [1.9, 1.9]]) put(statics, new BoxGeometry(0.7, 1.4, 0.7), std('#ffd21f'), cx + dx, 0.7, cz + dz)
  solidBox(2.2, 0.5, 2.2, cx, 0.5, cz)
  solidBox(1.1, H / 2, 1.1, cx, H / 2, cz)

  // Slewing top: jib, counter-jib, counterweight, cab, peak (baked, it turns as one).
  const top = new Group()
  top.position.set(cx, H, cz)
  root.add(top)
  const parts = new Group()
  const jibTex = tex.clone()
  jibTex.repeat.set(J / 1.5, 1)
  const jibMat = yellow.clone()
  jibMat.map = jibTex
  const jib = new Mesh(new BoxGeometry(J, 1.5, 1.5), jibMat)
  jib.position.set(J / 2 - 1, 0.75, 0)
  parts.add(jib)
  const counter = new Mesh(new BoxGeometry(8, 1.2, 1.5), jibMat)
  counter.position.set(-5, 0.6, 0)
  parts.add(counter)
  put(parts, new BoxGeometry(2.4, 2, 2), std('#8d8f96'), -7.6, -0.4, 0)
  put(parts, new BoxGeometry(1.8, 1.8, 1.8), std('#ffc21f'), 0.2, -0.8, 1.6)
  put(parts, new BoxGeometry(1.5, 1, 0.05), new MeshStandardMaterial({ color: '#1d3557', roughness: 0.1, metalness: 0.6 }), 0.2, -0.6, 2.52)
  const peak = new Mesh(new ConeGeometry(1.1, 4, 4), mastMat)
  peak.position.set(0, 3, 0)
  parts.add(peak)
  // Tie bars from the peak to both jib ends.
  for (const ex of [J - 2, -8]) {
    const bar = new Mesh(new CylinderGeometry(0.06, 0.06, 1, 4), std('#333333'))
    const dx = ex
    const dy = 1.5 - 5
    bar.scale.y = Math.hypot(dx, dy)
    bar.position.set(dx / 2, 5 + dy / 2, 0)
    bar.rotation.z = Math.atan2(-dx, dy) + Math.PI
    parts.add(bar)
  }
  top.add(bakeGroup(parts))
  const beacon = new MeshBasicMaterial({ color: '#ff2020' })
  put(top, new SphereGeometry(0.28, 8, 6), beacon, 0, 5.15, 0, false)

  // Trolley, cable, hook, container.
  const trolley = new Group()
  top.add(trolley)
  put(trolley, new BoxGeometry(1.4, 0.5, 1.8), std('#2c3346'), 0, -0.1, 0)
  const cable = new Mesh(new CylinderGeometry(0.05, 0.05, 1, 4), std('#222222'))
  trolley.add(cable)
  const hook = new Group()
  trolley.add(hook)
  const hookParts = new Group()
  put(hookParts, new BoxGeometry(0.6, 0.5, 0.6), std('#ffc21f'), 0, 0.1, 0)
  for (const [sx, sz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
    const s = new Mesh(new CylinderGeometry(0.025, 0.025, 1.3, 3), std('#222222'))
    s.position.set(sx * 0.55, -0.5, sz * 0.28)
    s.rotation.set(sz * 0.4, 0, -sx * 0.75)
    hookParts.add(s)
  }
  hook.add(bakeGroup(hookParts, false))
  // The container body: an open-topped box of ribbed panels, long side along the jib.
  const body = new Group()
  body.position.y = -1.6
  hook.add(body)
  const ribs = toTexture(paintRibs(), { srgb: true })
  const steel = new MeshStandardMaterial({ map: ribs, roughness: 0.55, metalness: 0.15 })
  const dark = std('#3a2a1a')
  const boxParts = new Group()
  const L = 3.4
  const W = 1.7
  const D = 1.5
  put(boxParts, new BoxGeometry(L - 0.04, 0.12, W - 0.04), dark, 0, -D / 2, 0) // inside the walls, no shared faces
  put(boxParts, new BoxGeometry(L, D, 0.1), steel, 0, 0, W / 2)
  put(boxParts, new BoxGeometry(L, D, 0.1), steel, 0, 0, -W / 2)
  put(boxParts, new BoxGeometry(0.1, D, W), steel, L / 2, 0, 0)
  put(boxParts, new BoxGeometry(0.1, D, W), steel, -L / 2, 0, 0)
  // Rims overhang the end walls (whose outer faces are at L/2 + 0.05) so their ends never share a plane.
  put(boxParts, new BoxGeometry(L + 0.14, 0.14, 0.18), std('#c95210'), 0, D / 2, W / 2)
  put(boxParts, new BoxGeometry(L + 0.14, 0.14, 0.18), std('#c95210'), 0, D / 2, -W / 2)
  body.add(bakeGroup(boxParts))
  const loadMat = new MeshStandardMaterial({ map: toTexture(paintBricks('#c9553b', '#9a3e2a', 128, 4, 61), { repeat: 1, srgb: true }), roughness: 0.9 })
  const load = new Mesh(new BoxGeometry(L - 0.2, 0.9, W - 0.2), loadMat)
  load.position.y = 0.15
  body.add(load)

  const hum = createHum()
  const mouth = new Vector3()
  const colors = SITE.colors.pile
  const restHook = 2.52
  const highHook = 15
  const dumpHook = 8

  let phase = 0
  let t = 0
  let yaw = A.yaw
  let reach = A.reach
  let hookY = restHook
  let tip = 0
  let pourTimer = 0
  let hit = false // this pour's load has hit the heap
  let motion = 0
  let swayV = 0
  let swayA = 0
  let lastYaw = yaw
  let lastReach = reach

  function place(elapsed) {
    top.rotation.y = yaw
    trolley.position.set(reach, -0.1, 0)
    const drop = H - 0.1 - hookY
    hook.position.y = -drop
    cable.scale.y = drop
    cable.position.y = -drop / 2
    body.rotation.x = tip
    // The load swings a little after the crane moves.
    hook.rotation.z = swayA
    hook.rotation.x = Math.sin(elapsed * 1.3) * 0.015
    beacon.color.set(Math.floor(elapsed * 1.5) % 2 ? '#ff2020' : '#400808')
  }

  return {
    reset() {
      phase = 0
      t = 0
      yaw = A.yaw
      reach = A.reach
      hookY = restHook
      tip = 0
      load.visible = true
    },
    update(dt, elapsed, listener) {
      const [name, dur] = PHASES[phase]
      const first = t === 0
      t += dt
      const k = smooth(Math.min(1, t / dur))
      switch (name) {
        case 'rest':
          hookY = restHook
          // Wait while the pile is well stocked.
          if (t >= dur && pile.max - pile.stock < SITE.crane.minLoad) t = dur * 0.5
          break
        case 'lift':
          hookY = restHook + (highHook - restHook) * k
          break
        case 'swing':
          yaw = A.yaw + angleDelta(A.yaw, B.yaw) * k
          reach = A.reach + (B.reach - A.reach) * k
          break
        case 'lower':
          hookY = highHook + (dumpHook - highHook) * k
          break
        case 'tip':
          tip = 1.95 * k
          break
        case 'pour':
          if (first) {
            pile.refill(Math.min(SITE.crane.load, pile.max - pile.stock))
            const d = Math.hypot(listener.x - pile.x, listener.z - pile.z)
            sfx.dump(falloff(d))
            load.visible = false
            hit = false
          }
          // The first of the load hits the heap: a thud, a dust ring, the
          // ground shakes (if you are near) and a few bricks tumble off.
          if (!hit && t > 0.3) {
            hit = true
            const d = Math.hypot(listener.x - pile.x, listener.z - pile.z)
            sfx.thud(falloff(d * 0.8))
            const R = SITE.crane.kickRange
            if (d < R) kick(0.7 * (1 - d / R), 1.5 * (1 - d / R))
            const half = SITE.pile.side / 2
            fx.burst('ring', pile.x, 0.4, pile.z, { count: 36, color: '#d9b48c', power: 1.3 })
            for (let k = 0; k < 10; k++) {
              const a = (k / 10) * Math.PI * 2
              fx.burst('dust', pile.x + Math.cos(a) * half, 0.3, pile.z + Math.sin(a) * half, { count: 2, color: '#c9a07c', power: 2 })
            }
            for (let k = 0; k < SITE.crane.tumble; k++) {
              const a = Math.random() * Math.PI * 2
              fx.burst('tumble', pile.x + Math.cos(a) * half * 0.6, pile.topY * 0.7, pile.z + Math.sin(a) * half * 0.6, { count: 1, color: colors[Math.floor(Math.random() * colors.length)], power: 1 })
            }
          }
          pourTimer -= dt
          if (pourTimer <= 0) {
            pourTimer = 0.035
            mouth.set(0, D * 0.55, 0)
            body.localToWorld(mouth)
            fx.burst('pour', mouth.x, mouth.y, mouth.z, { count: 2, color: colors[Math.floor(Math.random() * colors.length)] })
            if (Math.random() < 0.3) fx.burst('dust', pile.x + (Math.random() - 0.5) * 3, 2.2, pile.z + (Math.random() - 0.5) * 3, { count: 2, color: '#c9a07c', power: 1.5 })
          }
          break
        case 'untip':
          tip = 1.95 * (1 - k)
          break
        case 'raise':
          hookY = dumpHook + (highHook - dumpHook) * k
          break
        case 'back':
          yaw = B.yaw + angleDelta(B.yaw, A.yaw) * k
          reach = B.reach + (A.reach - B.reach) * k
          break
        case 'set':
          hookY = highHook + (restHook - highHook) * k
          if (t >= dur) {
            load.visible = true // reloaded off the pallets
            fx.burst('dust', stage.x, 0.3, stage.z, { count: 8, power: 1.4 })
            sfx.thud(falloff(Math.hypot(listener.x - stage.x, listener.z - stage.z)) * 0.5)
          }
          break
      }
      if (t >= dur) {
        phase = (phase + 1) % PHASES.length
        t = 0
      }

      // Pendulum sway from the slewing speed; motor hum while anything moves.
      const turn = angleDelta(lastYaw, yaw) / Math.max(dt, 1e-3)
      const run = (reach - lastReach) / Math.max(dt, 1e-3)
      lastYaw = yaw
      lastReach = reach
      swayV += (-turn * 0.25 - swayA * 9) * dt
      swayV *= Math.exp(-1.6 * dt)
      swayA += swayV * dt
      const moving = name === 'rest' ? 0 : name === 'pour' ? 0.2 : 1
      motion += (moving - motion) * Math.min(1, dt * 3)
      const d = Math.hypot(listener.x - cx, listener.z - cz)
      hum.set(motion * falloff(d * 0.7), 0.9 + Math.abs(turn) * 2 + Math.abs(run) * 0.05)
      place(elapsed)
    },
    silence() {
      hum.set(0)
    },
  }
}
