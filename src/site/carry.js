import { Color, DynamicDrawUsage, Group, Object3D, Quaternion, Vector3 } from 'three'
import { SITE } from '../config.js'
import { shinyBrickMesh, SPECIALS } from './kit.js'

// The bricks you are carrying: a hod stack on your back (third person, so the
// chase camera sees it grow) or held low in view (first person). One instanced mesh; up to 8 per column,
// columns side by side. The newest brick lands with a squash, the stack sways
// as you move. Each slot remembers its colour and shine (0 plain, 1 gold, 2 diamond, 3 rainbow).

const MAX = 72
const PER_COL = 8
const FP_SHOWN = 24 // first person: at most 4 layers of 6 in your hands, so the view stays clear
const SIZE = new Vector3(0.5, 0.21, 0.27)
const o = new Object3D()
// A stack as a short string for the roster (net.setGear): a letter = plain brick in that clay shade,
// 1..3 = shiny kind.
const CLAY = SITE.colors.pile.map((c) => new Color(c))
const SHADE_0 = 97 // 'a'
function shade(color) {
  let best = 0
  let dist = Infinity
  CLAY.forEach((c, i) => {
    const d = (c.r - color.r) ** 2 + (c.g - color.g) ** 2 + (c.b - color.b) ** 2
    if (d < dist) {
      dist = d
      best = i
    }
  })
  return String.fromCharCode(SHADE_0 + best)
}
// Spring sway: the stack's top lags your acceleration and turns, then springs
// back with a damped wobble; higher layers move more, a taller stack more still.
const SPRING_K = 70 // stiffness (1/s^2)
const SPRING_D = 7 // damping (1/s)
const SPRING_PUSH = 0.012 // offset per m/s^2 of acceleration
const SPRING_MAX = 0.35 // clamp (in stack units at the top)

export function createCarry(scene, camera) {
  const root = new Group()
  const mesh = shinyBrickMesh(MAX)
  mesh.instanceMatrix.setUsage(DynamicDrawUsage)
  mesh.frustumCulled = false
  mesh.castShadow = true
  mesh.count = 0
  root.add(mesh)
  scene.add(root)

  const slots = Array.from({ length: MAX }, () => ({ color: new Color(), kind: 0, pop: 1, yaw: (Math.random() - 0.5) * 0.18 }))
  let n = 0
  let code = '' // encode of slots 0..n-1
  let firstPerson = null
  let swayX = 0
  let swayZ = 0
  let lastFacing = 0
  let bob = 0
  // Spring state (fwd = along facing, side = to the right) and last local velocity.
  const spring = { f: 0, s: 0, vf: 0, vs: 0, lf: 0, ls: 0 }

  function attach(fp) {
    if (fp === firstPerson) return
    firstPerson = fp
    if (fp) {
      camera.add(root)
      root.position.set(0, -0.32, -0.6)
      root.rotation.set(0.35, 0, 0)
      root.scale.setScalar(0.18)
    } else {
      scene.add(root)
      root.scale.setScalar(1)
    }
  }

  // Slot i's resting place, written into one reused object (runs per brick per frame).
  const lay = { x: 0, y: 0, z: 0 }
  function layout(i) {
    if (firstPerson) {
      // 3 across x 2 deep per layer, laid like a hod load.
      const j = Math.min(i, FP_SHOWN - 1)
      const layer = Math.floor(j / 6)
      const k = j % 6
      lay.x = ((k % 3) - 1) * (SIZE.x + 0.03)
      lay.y = layer * (SIZE.y + 0.01) + SIZE.y / 2
      lay.z = (Math.floor(k / 3) - 0.5) * -(SIZE.z + 0.04)
      return lay
    }
    const col = Math.floor(i / PER_COL)
    const row = i % PER_COL
    const cols = Math.max(1, Math.ceil(n / PER_COL))
    const x = (col - (cols - 1) / 2) * (SIZE.x + 0.04)
    lay.x = x
    lay.y = row * (SIZE.y + 0.01) + SIZE.y / 2
    lay.z = 0
    return lay
  }

  const out = { pos: new Vector3(), quat: new Quaternion(), scale: new Vector3() }

  return {
    get count() {
      return n
    },
    root,
    push(color, kind = 0) {
      if (n >= MAX) return false
      const s = slots[n]
      s.color.copy(color)
      s.kind = kind
      s.pop = 0
      mesh.setColorAt(n, s.color)
      mesh.setKind(n, kind)
      mesh.instanceColor.needsUpdate = true
      n++
      mesh.count = n
      code += kind ? String(kind) : shade(color)
      return true
    },
    // World transform of the top brick (where a laid brick leaves from).
    top() {
      const i = Math.max(0, n - 1)
      const l = layout(i)
      root.updateMatrixWorld(true)
      out.pos.set(l.x, l.y, l.z).applyMatrix4(root.matrixWorld)
      root.getWorldQuaternion(out.quat)
      root.getWorldScale(out.scale).multiply(SIZE)
      return out
    },
    // World size of one held brick (a flying brick shrinks to this as it arrives).
    heldSize(target) {
      root.updateMatrixWorld(true)
      return root.getWorldScale(target).multiply(SIZE)
    },
    // World point where the next grabbed brick should arrive.
    slotWorld(target) {
      const l = layout(n)
      root.updateMatrixWorld(true)
      return target.set(l.x, l.y, l.z).applyMatrix4(root.matrixWorld)
    },
    pop() {
      if (n <= 0) return null
      n--
      mesh.count = n
      code = code.slice(0, n)
      return slots[n]
    },
    clear() {
      n = 0
      code = ''
      mesh.count = 0
    },
    // Plain (not shiny) bricks carried: the ones a DROP onto the Team Stack takes.
    get plain() {
      let c = 0
      for (let i = 0; i < n; i++) if (!slots[i].kind) c++
      return c
    },
    // Takes up to k plain bricks off the stack, from the top down; shiny ones stay put (no pop-in
    // for the bricks that stay). Returns how many were taken.
    removePlain(k) {
      const keep = []
      let removed = 0
      for (let i = n - 1; i >= 0; i--) {
        const s = slots[i]
        if (!s.kind && removed < k) removed++
        else keep.push([s.color.clone(), s.kind])
      }
      if (!removed) return 0
      this.clear()
      for (let i = keep.length - 1; i >= 0; i--) {
        this.push(keep[i][0], keep[i][1])
        slots[n - 1].pop = 1
      }
      return removed
    },
    get code() {
      return code
    },
    // Makes this stack match another player's `code`; only the bricks that differ are replaced.
    show(next) {
      if (next === code) return
      let same = 0
      while (same < n && same < next.length && code[same] === next[same]) same++
      while (n > same) this.pop()
      for (const ch of next.slice(same)) {
        const kind = SPECIALS[ch] ? Number(ch) : 0
        this.push(kind ? new Color(SPECIALS[kind].color) : CLAY[ch.charCodeAt(0) - SHADE_0] ?? CLAY[0], kind)
      }
      code = next
    },
    dispose() {
      root.removeFromParent()
      mesh.geometry.dispose() // its own copy; the material is shared
      mesh.dispose()
    },
    update(dt, player, fp) {
      attach(fp)
      const p = player.renderPosition
      const speed = Math.hypot(player.velocity.x, player.velocity.z)
      bob += dt * (4 + speed * 0.9)
      // Lag the stack behind turns and acceleration.
      const turn = Math.atan2(Math.sin(player.facing - lastFacing), Math.cos(player.facing - lastFacing))
      lastFacing = player.facing
      swayZ += (-turn * 2.2 - swayZ) * Math.min(1, dt * 8)
      swayX += (Math.min(1, speed / 12) * 0.12 - swayX) * Math.min(1, dt * 5)
      // Spring: driven by acceleration in your own frame (+ the turn swinging it out).
      if (dt > 0) {
        const f = player.facing
        const lf = player.velocity.x * Math.sin(f) + player.velocity.z * Math.cos(f)
        const ls = player.velocity.x * Math.cos(f) - player.velocity.z * Math.sin(f)
        const af = Math.max(-60, Math.min(60, (lf - spring.lf) / dt))
        const as = Math.max(-60, Math.min(60, (ls - spring.ls) / dt + (turn / dt) * speed * 0.5))
        spring.lf = lf
        spring.ls = ls
        const steps = Math.ceil(dt / (1 / 120))
        const h = dt / steps
        for (let k = 0; k < steps; k++) {
          spring.vf += (-SPRING_K * spring.f - SPRING_D * spring.vf - af * SPRING_PUSH * SPRING_K) * h
          spring.vs += (-SPRING_K * spring.s - SPRING_D * spring.vs - as * SPRING_PUSH * SPRING_K) * h
          spring.f = Math.max(-SPRING_MAX, Math.min(SPRING_MAX, spring.f + spring.vf * h))
          spring.s = Math.max(-SPRING_MAX, Math.min(SPRING_MAX, spring.s + spring.vs * h))
        }
      }
      if (!fp) {
        const f = player.facing
        root.position.set(p.x - Math.sin(f) * 0.5, p.y + 1.05 + Math.abs(Math.sin(bob)) * 0.05 * Math.min(1, speed / 4), p.z - Math.cos(f) * 0.5)
        root.rotation.set(swayX, f, swayZ * 0.6, 'YXZ')
      } else {
        root.position.y = -0.32 + Math.sin(bob * 2) * 0.01 * Math.min(1, speed / 4)
        root.scale.setScalar(0.18 * Math.max(0.6, Math.min(1, camera.aspect / 0.82)))
        root.rotation.z = swayZ * 0.3
      }
      root.visible = n > 0
      if (!n) return
      const shown = fp ? Math.min(n, FP_SHOWN) : n
      mesh.count = shown
      // A taller stack wobbles more: full sway from a full column (or 4 layers in hand).
      const tall = Math.min(1.8, 0.6 + (fp ? Math.ceil(shown / 6) / 4 : Math.min(n, PER_COL) / PER_COL))
      for (let i = 0; i < shown; i++) {
        const s = slots[i]
        if (s.pop < 1) s.pop = Math.min(1, s.pop + dt / 0.22)
        const l = layout(i)
        const k = s.pop
        // Squash and stretch on arrival.
        const sq = 1 + Math.sin(k * Math.PI) * 0.35
        // Height in the stack 0..1, curved so the top swings most.
        const hgt = fp ? Math.floor(Math.min(i, FP_SHOWN - 1) / 6) / 3 : (i % PER_COL) / (PER_COL - 1)
        const w = (0.55 + Math.pow(hgt, 1.5)) * tall // the bottom layer gives a little too (a one-layer load still wobbles)
        // Speeding up leaves the top behind: toward the camera in first person
        // (local +z), backward on your back (local -z, the root faces forward).
        const dxs = spring.s * w
        const dzs = (fp ? -spring.f : spring.f) * w
        o.position.set(l.x + dxs, l.y + (1 - k) * 0.25 - (dxs * dxs + dzs * dzs) * 0.4, l.z + dzs)
        o.rotation.set(dzs * 0.9, s.yaw, -dxs * 0.9)
        o.scale.set(SIZE.x * sq, (SIZE.y / sq) * (0.4 + k * 0.6), SIZE.z * sq)
        o.updateMatrix()
        mesh.setMatrixAt(i, o.matrix)
      }
      mesh.instanceMatrix.needsUpdate = true
    },
  }
}
