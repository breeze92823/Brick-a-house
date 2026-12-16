import { Color, DynamicDrawUsage, InstancedMesh, MeshStandardMaterial, Object3D, Quaternion, Vector3 } from 'three'
import { SITE } from '../config.js'
import { RAPIER, addFixed, removeCollider } from '../physics.js'
import { sfx } from '../audio.js'
import { kick } from '../camera.js'
import { UNIT_BOX, easeOutBack } from './kit.js'

// Scaffolding that puts itself up round the house as the walls rise (SITE.scaffold): a level is a
// walkable plank deck all round the walls with a toe board, an outer rail and a ramp up to it from
// the level below (left side for odd levels, right side for even ones, so they never stack).
// Level k's deck is at FOUND + (every * k) courses and appears once the walls are a course above
// it, so it is always one level under the course being laid. Everything is one InstancedMesh of
// the shared unit box (one draw call): poles grow up from the level below, planks drop in with a
// springy pop, staggered round the house, with a metal clank. Each level adds its colliders at
// once (decks, rails with gaps where the ramps meet them, the ramp itself). The finale takes it
// down top first; a wreck or reset clears it at once.

const MAX_LEVELS = 4
const MAX_PARTS = 900
const POP = 0.42 // s a part takes to pop in
const STAGGER = 0.9 // s for the pop to run round a whole level
const RAMP_SLOPE = Math.tan((27 * Math.PI) / 180)
const o = new Object3D()
const q = new Quaternion()
const axisX = new Vector3(1, 0, 0)
const tint = new Color()

export function createScaffold(group, fx, hx, hz) {
  const S = SITE.scaffold
  const mat = new MeshStandardMaterial({ color: '#ffffff', roughness: 0.55, metalness: 0.25 })
  const mesh = new InstancedMesh(UNIT_BOX, mat, MAX_PARTS)
  mesh.instanceMatrix.setUsage(DynamicDrawUsage)
  mesh.castShadow = true
  mesh.receiveShadow = true
  mesh.frustumCulled = false
  mesh.count = 0
  mesh.setColorAt(0, tint.set('#ffffff'))
  group.add(mesh)
  const PIPE = new Color(S.pipe)
  const PLANK = new Color(S.plank)
  const TOE = new Color(S.toe)

  // parts: { lv, x, y, z, sx, sy, sz, rx, ry, color, grow ('y' = up from its base), delay, k }
  let parts = []
  let levels = [] // per level: { start, end, t, colliders: [], shown }
  let fromRows = 0
  let heights = []
  let dims = null
  let down = -1 // s since the teardown started (-1: standing)
  let dirty = false

  function clearColliders() {
    for (const L of levels) {
      for (const c of L.colliders) removeCollider(c)
      L.colliders = []
    }
  }

  // Pre-plans every level for a house (nothing shown yet).
  function setup(spec, found, bh, rows) {
    clearColliders()
    parts = []
    levels = []
    heights = [0]
    down = -1
    mesh.count = 0
    const iw = spec.w / 2 + S.gap
    const id = spec.d / 2 + S.gap
    const ow = iw + S.deck
    const od = id + S.deck
    dims = { iw, id, ow, od }
    for (let k = 1; k <= MAX_LEVELS; k++) {
      const row = S.from + (k - 1) * S.every
      if (row + 1 > rows) break
      heights.push(found + row * bh)
    }
    fromRows = S.from
    const n = heights.length - 1
    for (let k = 1; k <= n; k++) planLevel(k, n)
    mesh.count = Math.min(MAX_PARTS, parts.length)
    for (let i = 0; i < mesh.count; i++) {
      mesh.setColorAt(i, parts[i].color)
      writePart(i, 0)
    }
    mesh.instanceColor.needsUpdate = true
    mesh.instanceMatrix.needsUpdate = true
  }

  const side = (k) => (k % 2 ? -1 : 1) // ramp side of level k
  function rampOf(k) {
    const h0 = heights[k - 1]
    const h1 = heights[k]
    const L = Math.min((h1 - h0) / RAMP_SLOPE, dims.id * 2 - 0.4)
    const x = side(k) * (dims.ow + S.ramp / 2 + 0.4) // clear of the deck above, so your head never catches its edge
    return { h0, h1, L, x, zTop: -L / 2, zBot: L / 2 }
  }

  function add(lv, x, y, z, sx, sy, sz, color, extra = {}) {
    if (parts.length >= MAX_PARTS) return
    parts.push({ lv, x, y, z, sx, sy, sz, rx: 0, ry: 0, color, grow: '', delay: 0, k: 0, ...extra })
  }

  function planLevel(k, n) {
    const L = { start: parts.length, end: 0, t: -1, colliders: [], shown: false }
    const h = heights[k]
    const base = heights[k - 1]
    const { iw, id, ow, od } = dims
    const thick = 0.1
    const y = h - thick / 2
    // Decks: three planks across each side.
    const boards = 3
    const bw = S.deck / boards
    for (let b = 0; b < boards; b++) {
      const off = b * bw + bw / 2
      add(k, 0, y, id + off, ow * 2, thick, bw - 0.05, PLANK) // front
      add(k, 0, y, -(id + off), ow * 2, thick, bw - 0.05, PLANK) // back
      add(k, -(iw + off), y - 0.012, 0, bw - 0.05, thick, id * 2 - 0.02, PLANK) // left (1 cm under the corners)
      add(k, iw + off, y - 0.012, 0, bw - 0.05, thick, id * 2 - 0.02, PLANK) // right
    }
    // Toe boards on the outer edge.
    add(k, 0, h + 0.08, od - 0.03, ow * 2, 0.16, 0.04, TOE)
    add(k, 0, h + 0.08, -(od - 0.03), ow * 2, 0.16, 0.04, TOE)
    add(k, -(ow - 0.03), h + 0.08, 0, 0.04, 0.16, od * 2 - 0.1, TOE)
    add(k, ow - 0.03, h + 0.08, 0, 0.04, 0.16, od * 2 - 0.1, TOE)
    // Poles up from the level below to the rail top, outer and inner lines.
    const top = h + S.rail
    const pole = (x, z) => add(k, x, (base + top) / 2, z, 0.08, top - base, 0.08, PIPE, { grow: 'y', base })
    const along = (a, b) => {
      const n2 = Math.max(1, Math.round((b - a) / 2.4))
      return Array.from({ length: n2 + 1 }, (_, i) => a + ((b - a) * i) / n2)
    }
    for (const x of along(-ow, ow)) {
      pole(x, od)
      pole(x, -od)
    }
    for (const z of along(-od, od).slice(1, -1)) {
      pole(-ow, z)
      pole(ow, z)
    }
    for (const x of along(-iw, iw)) {
      pole(x, id)
      pole(x, -id)
    }
    // Rails (top + middle) round the outer edge; gaps where a ramp meets this deck.
    const gaps = rampGaps(k, n)
    const railSeg = (ax, az, bx, bz, collide) => {
      const lenX = Math.abs(bx - ax)
      const lenZ = Math.abs(bz - az)
      const cx = (ax + bx) / 2
      const cz = (az + bz) / 2
      for (const ry of [S.rail, S.rail * 0.5]) add(k, cx, h + ry, cz, lenX + 0.06, 0.06, lenZ + 0.06, PIPE)
      if (collide) L.colliders.push(addFixed(RAPIER.ColliderDesc.cuboid(lenX / 2 + 0.04, S.rail / 2, lenZ / 2 + 0.04), { x: hx + cx, y: h + S.rail / 2, z: hz + cz }))
    }
    railSeg(-ow, od, ow, od, true)
    railSeg(-ow, -od, ow, -od, true)
    for (const sx of [-1, 1]) {
      const g = gaps.filter((p) => p.side === sx).sort((a, b) => a.z0 - b.z0)
      let z = -od
      for (const p of g) {
        if (p.z0 > z) railSeg(sx * ow, z, sx * ow, p.z0, true)
        z = Math.max(z, p.z1)
      }
      if (z < od) railSeg(sx * ow, z, sx * ow, od, true)
    }
    // Deck colliders (the four sides; the front/back ones cover the corners).
    const deck = (cx, cz, hx2, hz2) => L.colliders.push(addFixed(RAPIER.ColliderDesc.cuboid(hx2, thick / 2, hz2), { x: hx + cx, y, z: hz + cz }))
    deck(0, (id + od) / 2, ow, S.deck / 2)
    deck(0, -(id + od) / 2, ow, S.deck / 2)
    deck(-(iw + ow) / 2, 0, S.deck / 2, id)
    deck((iw + ow) / 2, 0, S.deck / 2, id)
    // The ramp up to this level, with cleats, an outer rail and an end stop at the top.
    const r = rampOf(k)
    const len = Math.hypot(r.L, r.h1 - r.h0)
    const a = Math.atan2(r.h1 - r.h0, r.L)
    const midY = (r.h0 + r.h1) / 2
    add(k, r.x, midY - 0.06, 0, S.ramp, 0.12, len, PLANK, { rx: a })
    const cleats = Math.floor(len / 0.55)
    for (let i = 1; i < cleats; i++) {
      const u = i / cleats
      add(k, r.x, r.h0 + (r.h1 - r.h0) * u + 0.02, r.zBot - r.L * u, S.ramp - 0.1, 0.05, 0.07, TOE, { rx: a })
    }
    const ox = r.x + side(k) * (S.ramp / 2 - 0.03)
    for (const ry of [S.rail, S.rail * 0.5]) add(k, ox, midY + ry, 0, 0.06, 0.06, len, PIPE, { rx: a })
    for (const z of [r.zBot, 0, r.zTop]) {
      const yy = r.h0 + (r.h1 - r.h0) * ((r.zBot - z) / r.L)
      add(k, ox, yy + S.rail / 2, z, 0.08, S.rail + 0.1, 0.08, PIPE, { grow: 'y', base: yy })
    }
    q.setFromAxisAngle(axisX, a)
    L.colliders.push(addFixed(RAPIER.ColliderDesc.cuboid(S.ramp / 2, 0.06, len / 2), { x: hx + r.x, y: midY - 0.06, z: hz }, q))
    L.colliders.push(addFixed(RAPIER.ColliderDesc.cuboid(0.04, S.rail / 2, len / 2), { x: hx + ox, y: midY + S.rail / 2, z: hz }, q))
    L.colliders.push(addFixed(RAPIER.ColliderDesc.cuboid(S.ramp / 2, S.rail / 2, 0.04), { x: hx + r.x, y: r.h1 + S.rail / 2, z: hz + r.zTop - 0.1 }))
    // Colliders exist only once the level is up.
    for (const c of L.colliders) c.setEnabled(false)
    L.end = parts.length
    // Stagger: the pop runs round the house from the ramp's top.
    for (let i = L.start; i < L.end; i++) {
      const p = parts[i]
      const ang = (Math.atan2(p.z, p.x * side(k)) + Math.PI) / (Math.PI * 2)
      p.delay = ang * STAGGER * 0.85 + (p.grow ? 0 : 0.12)
    }
    levels.push(L)
  }

  // Where ramps meet deck k's outer edge: ramp k's top end, ramp k+1's bottom end.
  function rampGaps(k, n) {
    const g = []
    const r = rampOf(k)
    g.push({ side: side(k), z0: r.zTop - 0.15, z1: r.zTop + 1.9 })
    if (k + 1 <= n) {
      const r2 = rampOf(k + 1)
      g.push({ side: side(k + 1), z0: r2.zBot - 1.9, z1: r2.zBot + 0.15 })
    }
    return g
  }

  // Part i at pop scale s (0 hidden .. 1 in place, overshoots).
  function writePart(i, s) {
    const p = parts[i]
    if (s <= 0.0001) {
      o.position.set(p.x, p.y, p.z)
      o.rotation.set(0, 0, 0)
      o.scale.set(0, 0, 0)
    } else if (p.grow === 'y') {
      // Grows up from its base.
      const hgt = p.sy * Math.min(1.05, s)
      o.position.set(p.x, p.base + hgt / 2, p.z)
      o.rotation.set(p.rx, 0, 0)
      o.scale.set(p.sx, hgt, p.sz)
    } else {
      o.position.set(p.x, p.y + (1 - Math.min(1, s)) * 0.7, p.z)
      o.rotation.set(p.rx, 0, 0)
      o.scale.set(p.sx * s, p.sy * s, p.sz * s)
    }
    o.updateMatrix()
    mesh.setMatrixAt(i, o.matrix)
  }

  let shownLevels = 0
  return {
    setup,
    // Walls are `rows` courses high: raise every level that is due (one at a time).
    setRows(rows, listenerDist = 0) {
      if (down >= 0) return
      for (let k = 1; k < heights.length; k++) {
        const L = levels[k - 1]
        if (L.shown || rows < fromRows + (k - 1) * S.every + 1) continue
        L.shown = true
        L.t = 0
        for (const c of L.colliders) c.setEnabled(true)
        shownLevels = Math.max(shownLevels, k)
        sfx.scaffoldUp(k)
        if (listenerDist < 30) kick(0.25, 0.6)
        const { ow, od } = dims
        for (let j = 0; j < 6; j++) fx.burst('dust', hx + (Math.random() - 0.5) * ow * 2, heights[k] + 0.2, hz + (Math.random() < 0.5 ? -od : od), { count: 2, color: '#d9c4a0', power: 0.8 })
        dirty = true
      }
    },
    get levels() {
      return shownLevels
    },
    // Highest deck height now standing (0 = none).
    get top() {
      return shownLevels ? heights[shownLevels] : 0
    },
    // The finale: the scaffolding comes down, top level first.
    teardown() {
      if (down >= 0 || !shownLevels) return
      down = 0
      sfx.scaffoldDown()
      clearColliders()
    },
    // Gone at once (reset, wreck).
    clear() {
      clearColliders()
      for (const L of levels) {
        L.shown = false
        L.t = -1
      }
      shownLevels = 0
      down = -1
      for (let i = 0; i < mesh.count; i++) writePart(i, 0)
      mesh.instanceMatrix.needsUpdate = true
      dirty = false
    },
    dispose() {
      clearColliders()
      group.remove(mesh)
      mesh.dispose()
    },
    update(dt) {
      if (down >= 0) {
        down += dt
        let busy = false
        for (let k = levels.length; k >= 1; k--) {
          const L = levels[k - 1]
          if (!L.shown) continue
          const t0 = (shownLevels - k) * 0.35
          for (let i = L.start; i < L.end; i++) {
            const u = (down - t0 - parts[i].delay * 0.4) / 0.3
            const s = u <= 0 ? 1 : Math.max(0, 1 - u)
            if (s > 0) busy = true
            writePart(i, s)
          }
          if (down - t0 > 0 && down - t0 - dt <= 0) for (let j = 0; j < 4; j++) fx.burst('dust', hx + (Math.random() - 0.5) * dims.ow * 2, heights[k], hz + (Math.random() < 0.5 ? -dims.od : dims.od), { count: 2, color: '#d9c4a0' })
        }
        mesh.instanceMatrix.needsUpdate = true
        if (!busy) {
          for (const L of levels) L.shown = false
          shownLevels = 0
          down = -1
          dirty = false
        }
        return
      }
      if (!dirty) return
      let busy = false
      for (const L of levels) {
        if (!L.shown || L.t < 0) continue
        L.t += dt
        let live = false
        for (let i = L.start; i < L.end; i++) {
          const u = (L.t - parts[i].delay) / POP
          if (u < 1) live = true
          writePart(i, u <= 0 ? 0 : u >= 1 ? 1 : easeOutBack(u))
        }
        if (!live) {
          for (let i = L.start; i < L.end; i++) writePart(i, 1)
          L.t = -1
        } else busy = true
      }
      mesh.instanceMatrix.needsUpdate = true
      dirty = busy
    },
  }
}
