import { BoxGeometry, Color, DynamicDrawUsage, Group, Matrix4, Quaternion, Vector3 } from 'three'
import { SITE } from '../config.js'
import { put, std } from '../propkit.js'
import { canvas, paintBanner } from '../hub/paint.js'
import { bakeGroup, canvasSprite } from '../hub/kit.js'
import { sfx } from '../audio.js'
import { easeOutBack, shinyBrickMesh, zoneMat } from './kit.js'

// The Team Stack: a pallet in front of the house where anyone can DROP their plain bricks and
// anyone can grab them again, much closer to the wall than the pile (SITE.stack). This module
// only draws it: the pallet, up to `shown` bricks stacked in crossed courses (one instanced
// mesh), bricks flying onto it from your hands with a springy landing and a stacked-clay thunk,
// and a floating "TEAM STACK n" counter. The count itself is the site's (local when solo, the
// server's in a team).

const POOL = 24
const BRICK = new Vector3(0.56, 0.24, 0.27) // the pile's brick size
const PER_LAYER = 8 // 2 x 4 per course, crossed course to course
const m4 = new Matrix4()
const q = new Quaternion()
const v = new Vector3()
const sc = new Vector3()
const UP = new Vector3(0, 1, 0)
const CLAY = SITE.colors.pile.map((c) => new Color(c))

export function createStack(root, fx) {
  const S = SITE.stack
  const group = new Group()
  root.add(group)

  // Pallet + a little post with a sign, baked into one mesh per material.
  const pallet = new Group()
  const wood = std('#b8763f', { roughness: 0.85 })
  const dark = std('#7a4a26', { roughness: 0.9 })
  for (const z of [-0.6, 0, 0.6]) put(pallet, new BoxGeometry(1.5, 0.1, 0.2), dark, 0, 0.05, z)
  for (const x of [-0.6, -0.2, 0.2, 0.6]) put(pallet, new BoxGeometry(0.26, 0.05, 1.5), wood, x, 0.125, 0)
  put(pallet, new BoxGeometry(0.08, 1.7, 0.08), std(S.color, { roughness: 0.5 }), 0.85, 0.85, -0.85)
  const baked = bakeGroup(pallet)
  baked.traverse((o) => {
    if (o.isMesh) o.receiveShadow = true
  })
  group.add(baked)
  const zone = zoneMat(group, 0, 0, S.color, 1.35)

  // Bricks on the pallet.
  const bricks = shinyBrickMesh(S.shown)
  bricks.instanceMatrix.setUsage(DynamicDrawUsage)
  bricks.castShadow = true
  bricks.receiveShadow = true
  bricks.count = 0
  for (let i = 0; i < S.shown; i++) bricks.setColorAt(i, CLAY[(i * 7) % CLAY.length])
  group.add(bricks)
  const drop = new Float32Array(S.shown).fill(1) // per brick: 0..1 landing animation (1 = settled)

  // Bricks flying onto the pallet (world space, so they leave from your hands).
  const fly = shinyBrickMesh(POOL)
  fly.instanceMatrix.setUsage(DynamicDrawUsage)
  fly.frustumCulled = false
  fly.count = 0
  for (let i = 0; i < POOL; i++) fly.setColorAt(i, CLAY[i % CLAY.length])
  root.add(fly)
  const flights = Array.from({ length: POOL }, () => ({ on: false, t: 0, p0: new Vector3(), q0: new Quaternion(), s0: new Vector3(), spin: Math.random() * 6 }))

  const labelCanvas = canvas(1024, 128)
  const label = canvasSprite(labelCanvas, 0.42)
  label.position.set(0, 2.5, 0)
  group.add(label)

  let count = 0
  let shownCount = -1
  let landing = 0 // bricks of the last drop still to land (one thunk per drop)

  // Local position of brick i on the pallet (crossed courses).
  function slot(i, out) {
    const layer = Math.floor(i / PER_LAYER)
    const k = i % PER_LAYER
    const across = layer % 2 === 0
    const a = (k % 2) - 0.5
    const b = Math.floor(k / 2) - 1.5
    const y = 0.15 + layer * (BRICK.y + 0.01) + BRICK.y / 2
    if (across) out.set(a * (BRICK.x + 0.03), y, b * (BRICK.z + 0.04))
    else out.set(b * (BRICK.z + 0.04), y, a * (BRICK.x + 0.03))
    return across
  }
  function writeBrick(i) {
    const across = slot(i, v)
    const t = drop[i]
    const e = t >= 1 ? 1 : easeOutBack(t)
    v.y += (1 - Math.min(1, t)) * 0.9
    q.setFromAxisAngle(UP, across ? 0 : Math.PI / 2)
    const squash = t >= 1 ? 1 : 1 - Math.sin(t * Math.PI) * 0.12
    sc.set(BRICK.x * e, BRICK.y * e * squash, BRICK.z * e)
    m4.compose(v, q, sc)
    bricks.setMatrixAt(i, m4)
  }
  function paint() {
    paintBanner(labelCanvas, count ? `TEAM STACK  ${count}` : 'TEAM STACK  DROP BRICKS HERE', count >= S.capacity ? '#ff9d1f' : '#ffd23a', '#3a1f0c')
    label.refresh()
  }

  const api = {
    get x() {
      return group.position.x
    },
    get z() {
      return group.position.z
    },
    get count() {
      return count
    },
    get full() {
      return count >= S.capacity
    },
    // Puts the pallet in front of the house (right of the door), clear of the scaffolding.
    place(spec, center) {
      group.position.set(center.x + spec.w / 2 - 1.6, 0, center.z + spec.d / 2 + 3.4)
      for (const f of flights) f.on = false
      fly.count = 0
      this.setCount(0, false)
    },
    near(x, z) {
      return Math.hypot(x - group.position.x, z - group.position.z) < S.reach
    },
    // The count to show; new bricks drop in (animated), taken ones vanish from the top.
    setCount(n, animate = true) {
      const was = count
      count = Math.max(0, Math.min(S.capacity, n))
      const shown = Math.min(S.shown, count)
      const before = Math.min(S.shown, was)
      for (let i = before; i < shown; i++) drop[i] = animate ? 0 : 1
      bricks.count = shown
      for (let i = 0; i < shown; i++) writeBrick(i)
      bricks.instanceMatrix.needsUpdate = true
      if (count !== shownCount) {
        shownCount = count
        paint()
      }
    },
    // World point of the top brick (where a grabbed brick leaves from).
    topWorld(out) {
      slot(Math.max(0, Math.min(S.shown, count) - 1), out)
      return out.add(group.position)
    },
    // n bricks fly from your hands (the carried stack's top) onto the pallet; onLand(k) as each lands.
    launchFrom(n, from, fromQuat, fromScale, onLand) {
      landing = n
      for (let j = 0; j < n; j++) {
        const f = flights.find((x) => !x.on)
        if (!f) {
          onLand?.(1)
          continue
        }
        f.on = true
        f.t = -j * 0.05
        f.p0.copy(from)
        f.q0.copy(fromQuat)
        f.s0.copy(fromScale)
        f.onLand = onLand
      }
    },
    // viewer: the player's feet; the counter fades out up close (the DROP button shows it there).
    update(dt, elapsed, viewer = null) {
      if (viewer) {
        const d = Math.hypot(viewer.x - group.position.x, viewer.z - group.position.z)
        label.material.opacity = Math.max(0, Math.min(1, (d - 2.6) / 2.5))
        label.visible = label.material.opacity > 0.01
      }
      zone.matMat.opacity = 0.32 + Math.sin(elapsed * 3) * 0.1
      const t = (elapsed * 0.8) % 1
      zone.ring.scale.set(1 + t * 0.25, 1 + t * 0.25, 1)
      zone.ringMat.opacity = 0.8 * (1 - t)
      // Landing bricks settle with a squash.
      let dirty = false
      for (let i = 0; i < bricks.count; i++) {
        if (drop[i] >= 1) continue
        drop[i] = Math.min(1, drop[i] + dt / 0.3)
        writeBrick(i)
        dirty = true
      }
      if (dirty) bricks.instanceMatrix.needsUpdate = true
      // Flights from your hands, on an arc.
      let top = 0
      for (let k = 0; k < POOL; k++) {
        const f = flights[k]
        if (!f.on) continue
        f.t += dt / 0.34
        if (f.t >= 1) {
          f.on = false
          m4.makeScale(0, 0, 0)
          fly.setMatrixAt(k, m4)
          if (landing > 0) {
            landing--
            if (landing === 0) fx.burst('dust', group.position.x, 0.4 + Math.min(S.shown, count) * 0.03, group.position.z, { count: 3, color: '#d9c4a0', power: 0.6 })
          }
          f.onLand?.(1)
          continue
        }
        const tt = Math.max(0, f.t)
        const e = tt * tt * (3 - 2 * tt)
        this.topWorld(v)
        v.y += 0.3
        sc.lerpVectors(f.p0, v, e)
        sc.y += Math.sin(tt * Math.PI) * 0.8
        q.setFromAxisAngle(UP, f.spin + tt * 6).premultiply(f.q0)
        v.lerpVectors(f.s0, BRICK, e)
        m4.compose(sc, f.t < 0 ? q.identity() : q, f.t < 0 ? v.set(0, 0, 0) : v)
        fly.setMatrixAt(k, m4)
        top = k + 1
      }
      fly.count = top
      if (top) fly.instanceMatrix.needsUpdate = true
    },
    // A batch landed: one satisfying thunk for the lot.
    thunk(n) {
      sfx.stackDrop(n)
      fx.burst('sparkle', group.position.x, 0.5 + Math.min(S.shown, count) * 0.03, group.position.z, { count: 6, color: '#ffe680', power: 0.6 })
    },
  }
  paint()
  return api
}
