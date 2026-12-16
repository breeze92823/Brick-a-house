import {
  AdditiveBlending,
  BoxGeometry,
  Color,
  EdgesGeometry,
  Group,
  LineBasicMaterial,
  LineSegments,
  Mesh,
  MeshBasicMaterial,
  Object3D,
} from 'three'
import { SITE } from '../config.js'
import { RAPIER, addFixed } from '../physics.js'
import { put, std } from '../propkit.js'
import { mulberry32 } from '../textures.js'
import { SPECIALS, rollKind, shinyBrickMesh } from './kit.js'

// The brick pile: a stepped pyramid of neatly stacked bricks on a yellow
// pallet base. Each course runs crosswise to the one below (so the faces read
// as brickwork) and steps in 0.3 m a side. Every brick is one instance of a
// single InstancedMesh; any brick can be pulled out (its instance shrinks to
// nothing), and the crane's pour puts missing bricks back (lowest holes first,
// popping in). Bricks are axis-aligned, so aiming is a cheap ray-vs-box test
// over the present bricks, not a triangle raycast. Gold, diamond and rainbow
// bricks are set into the stack at random (re-rolled each visit and whenever a
// brick is put back), drawn solid and glossy by the shared shiny material, and glint.

const L = 0.6 // brick length
const H = 0.3 // course height (and brick width)
const GAP = 0.035
const BASE = 0.28 // yellow pallet height
const o = new Object3D()
const ZERO = new Object3D()
ZERO.scale.set(0, 0, 0)
ZERO.updateMatrix()

export function buildPile(root, fx) {
  const { x: px, z: pz, side: S } = SITE.pile
  const rand = mulberry32(404)

  // Plan the courses.
  const bricks = [] // { x, y, z, hx, hy, hz, sx, sz, yaw }
  let layers = 0
  for (let s = S; s >= L - 1e-6; s -= L, layers++) {
    const y = BASE + layers * H + H / 2
    const alongX = layers % 2 === 0
    const nLong = Math.round(s / L)
    const nShort = Math.round(s / H)
    for (let a = 0; a < nLong; a++) {
      for (let b = 0; b < nShort; b++) {
        const u = -s / 2 + L / 2 + a * L
        const v = -s / 2 + H / 2 + b * H
        const x = px + (alongX ? u : v) + (rand() - 0.5) * 0.03
        const z = pz + (alongX ? v : u) + (rand() - 0.5) * 0.03
        const sx = alongX ? L - GAP : H - GAP
        const sz = alongX ? H - GAP : L - GAP
        bricks.push({ x, y, z, sx, sz, hx: sx / 2, hy: (H - GAP) / 2, hz: sz / 2, yaw: (rand() - 0.5) * 0.05 })
      }
    }
  }
  const N = bricks.length
  const topY = BASE + layers * H

  const mesh = shinyBrickMesh(N)
  const palette = SITE.colors.pile.map((c) => new Color(c))
  const kinds = new Uint8Array(N) // 0 plain, 1 gold, 2 diamond, 3 rainbow
  const present = new Uint8Array(N).fill(1)
  const colors = bricks.map(() => palette[Math.floor(rand() * palette.length)].clone().offsetHSL(0, 0, (rand() - 0.5) * 0.05))
  const plain = colors.map((c) => c.clone())
  const specialColors = SPECIALS.map((sp) => (sp ? new Color(sp.color) : null))
  let specials = []
  const place = (i, k = 1) => {
    const b = bricks[i]
    o.position.set(b.x, b.y + (1 - k) * 0.35, b.z)
    o.rotation.set(0, b.yaw, 0)
    o.scale.set(b.sx * k, (H - GAP) * k, b.sz * k)
    o.updateMatrix()
    mesh.setMatrixAt(i, o.matrix)
  }
  // Give brick i a fresh random kind (its colour follows: the carried stack and
  // the house use it for sparkles and laid pieces).
  const roll = (i) => {
    const k = rollKind()
    kinds[i] = k
    colors[i].copy(k ? specialColors[k] : plain[i])
    mesh.setColorAt(i, colors[i])
    mesh.setKind(i, k)
  }
  const rollAll = () => {
    for (let i = 0; i < N; i++) roll(i)
    specials = []
    for (let i = 0; i < N; i++) if (kinds[i]) specials.push(i)
    mesh.instanceColor.needsUpdate = true
  }
  bricks.forEach((b, i) => place(i))
  rollAll()
  mesh.castShadow = true
  mesh.receiveShadow = true
  mesh.computeBoundingSphere()
  root.add(mesh)

  // Yellow pallet base with a dark rim.
  const baseGroup = new Group()
  put(baseGroup, new BoxGeometry(S + 0.9, BASE, S + 0.9), std('#ffd21f', { roughness: 0.55 }), px, BASE / 2, pz)
  put(baseGroup, new BoxGeometry(S + 1.0, 0.06, S + 1.0), std('#3a3226'), px, 0.03, pz)
  root.add(baseGroup)

  // Colliders: the base and one step per course, so you can climb the pile.
  addFixed(RAPIER.ColliderDesc.cuboid((S + 0.9) / 2, BASE / 2, (S + 0.9) / 2), { x: px, y: BASE / 2, z: pz })
  for (let l = 0; l < layers; l++) {
    const s = S - l * L
    addFixed(RAPIER.ColliderDesc.cuboid(s / 2, H / 2, s / 2), { x: px, y: BASE + l * H + H / 2, z: pz })
  }

  // Aim highlight: a white outline + faint glow box round the brick you point at.
  const hl = new Group()
  const edges = new LineSegments(new EdgesGeometry(new BoxGeometry(1, 1, 1)), new LineBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.95, depthTest: false }))
  edges.renderOrder = 5
  const glowBox = new Mesh(new BoxGeometry(1, 1, 1), new MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.22, blending: AdditiveBlending, depthWrite: false }))
  hl.add(edges, glowBox)
  hl.visible = false
  root.add(hl)

  let stock = N
  let pending = 0
  let feed = 0
  let glintTimer = 0
  const popping = [] // { i, t } bricks putting themselves back
  const info = { x: 0, y: 0, z: 0, kind: 0, color: null }
  let hovered = -1

  function remove(i) {
    if (i < 0 || !present[i]) return false
    present[i] = 0
    stock--
    mesh.setMatrixAt(i, ZERO.matrix)
    mesh.instanceMatrix.needsUpdate = true
    if (hovered === i) hl.visible = false
    return true
  }

  // Ray (origin o, unit dir d) against every present brick: nearest hit within max, or -1.
  function raycast(ox, oy, oz, dx, dy, dz, max) {
    const ix = 1 / (Math.abs(dx) > 1e-9 ? dx : 1e-9)
    const iy = 1 / (Math.abs(dy) > 1e-9 ? dy : 1e-9)
    const iz = 1 / (Math.abs(dz) > 1e-9 ? dz : 1e-9)
    const hitBox = (x0, y0, z0, x1, y1, z1) => {
      let t0 = (x0 - ox) * ix
      let t1 = (x1 - ox) * ix
      let tmin = Math.min(t0, t1)
      let tmax = Math.max(t0, t1)
      t0 = (y0 - oy) * iy
      t1 = (y1 - oy) * iy
      tmin = Math.max(tmin, Math.min(t0, t1))
      tmax = Math.min(tmax, Math.max(t0, t1))
      t0 = (z0 - oz) * iz
      t1 = (z1 - oz) * iz
      tmin = Math.max(tmin, Math.min(t0, t1))
      tmax = Math.min(tmax, Math.max(t0, t1))
      if (tmax < Math.max(tmin, 0)) return -1
      return tmin >= 0 ? tmin : 0
    }
    // Quick reject against the whole pile.
    const h = S / 2 + 0.1
    const tb = hitBox(px - h, BASE - 0.05, pz - h, px + h, topY + 0.05, pz + h)
    if (tb < 0 || tb > max) return -1
    let best = -1
    let bestT = max
    for (let i = 0; i < N; i++) {
      if (!present[i]) continue
      const b = bricks[i]
      const t = hitBox(b.x - b.hx, b.y - b.hy, b.z - b.hz, b.x + b.hx, b.y + b.hy, b.z + b.hz)
      if (t >= 0 && t < bestT) {
        bestT = t
        best = i
      }
    }
    return best
  }

  return {
    x: px,
    z: pz,
    max: N,
    topY,
    get stock() {
      return stock
    },
    // Close enough to the pile to work it?
    near(x, z, extra = 0) {
      const r = S / 2 + 0.45 + SITE.pile.reach + extra
      return Math.abs(x - px) < r && Math.abs(z - pz) < r
    },
    raycast,
    // The closest brick you can see from the eye: a fan of rays across the
    // pile's face (centre first), nearest hit wins. Used when GRAB / E has
    // nothing aimed at, and for the extra bricks bigger tools grab.
    assist(ex, ey, ez) {
      let hx = px - ex
      let hz = pz - ez
      const hl = Math.hypot(hx, hz) || 1
      hx /= hl
      hz /= hl
      const base = Math.min(ey - 0.25, topY * 0.5)
      let best = -1
      let bestD = Infinity
      for (const dy of [0, -0.5, 0.5, -0.9, 1.0, 1.6]) {
        for (const side of [0, 0.7, -0.7, 1.5, -1.5, 2.4, -2.4]) {
          const tx = px - hz * side
          const tz = pz + hx * side
          const ty = Math.max(BASE + 0.1, Math.min(topY - 0.1, base + dy))
          let dx = tx - ex
          let dyy = ty - ey
          let dz = tz - ez
          const len = Math.hypot(dx, dyy, dz) || 1
          dx /= len
          dyy /= len
          dz /= len
          const i = raycast(ex, ey, ez, dx, dyy, dz, SITE.pile.reachRay + S)
          if (i < 0) continue
          const b = bricks[i]
          const d = (b.x - ex) ** 2 + (b.y - ey) ** 2 + (b.z - ez) ** 2
          if (d < bestD) {
            bestD = d
            best = i
          }
        }
        if (best >= 0 && dy === 0) break // the centre row found one: good enough
      }
      return best
    },
    brick(i) {
      const b = bricks[i]
      info.x = b.x
      info.y = b.y
      info.z = b.z
      info.kind = kinds[i]
      info.color = colors[i]
      return info
    },
    remove,
    // Outline the aimed brick (-1 hides it).
    highlight(i, elapsed = 0) {
      hovered = i
      hl.visible = i >= 0
      if (i < 0) return
      const b = bricks[i]
      const k = 1.07 + Math.sin(elapsed * 10) * 0.025
      hl.position.set(b.x, b.y, b.z)
      hl.rotation.set(0, b.yaw, 0)
      hl.scale.set(b.sx * k, (H - GAP) * k, b.sz * k)
      glowBox.material.color.set(kinds[i] ? SPECIALS[kinds[i]].text : '#ffffff')
    },
    // Put n missing bricks back over the next moments (the crane's pour).
    refill(n) {
      pending += n
    },
    reset() {
      for (let i = 0; i < N; i++) {
        present[i] = 1
        place(i)
      }
      rollAll()
      stock = N
      pending = 0
      popping.length = 0
      mesh.instanceMatrix.needsUpdate = true
      hl.visible = false
    },
    update(dt) {
      let dirty = false
      if (pending > 0) {
        feed += dt * 70 // bricks per second settling back
        let i = 0
        while (feed >= 1 && pending > 0 && stock < N) {
          while (i < N && present[i]) i++
          if (i >= N) break
          feed -= 1
          pending--
          present[i] = 1
          stock++
          roll(i)
          if (kinds[i] && !specials.includes(i)) specials.push(i)
          mesh.instanceColor.needsUpdate = true
          popping.push({ i, t: 0 })
          if (Math.random() < 0.25) fx.burst('dust', bricks[i].x, bricks[i].y, bricks[i].z, { count: 1, color: '#c98f74' })
        }
        if (stock >= N) pending = 0
      }
      for (let k = popping.length - 1; k >= 0; k--) {
        const p = popping[k]
        p.t = Math.min(1, p.t + dt / 0.25)
        if (present[p.i]) place(p.i, p.t)
        if (p.t >= 1) popping.splice(k, 1)
        dirty = true
      }
      if (dirty) mesh.instanceMatrix.needsUpdate = true

      // Shiny bricks still in the pile glint now and then.
      glintTimer -= dt
      if (glintTimer <= 0) {
        glintTimer = 0.14
        const i = specials[Math.floor(Math.random() * specials.length)]
        if (i !== undefined && present[i] && kinds[i]) {
          const b = bricks[i]
          fx.burst('glint', b.x + (Math.random() - 0.5) * b.sx, b.y + 0.16, b.z + (Math.random() - 0.5) * b.sz, { count: 1, color: SPECIALS[kinds[i]].glint, power: 0.8 + kinds[i] * 0.25 })
        }
      }
    },
  }
}
