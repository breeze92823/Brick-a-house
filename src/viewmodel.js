import { BoxGeometry, Group, MeshStandardMaterial } from 'three'
import { put } from './propkit.js'
import { bakeGroup } from './hub/kit.js'

// First-person hands: two chunky gloves on dark sleeves riding on the camera.
// They sway with turning, bob with walking, cup together under the brick stack
// while you carry, snap forward on a grab and flick out when a brick is laid.

const GLOVE = '#fff06a'
const SLEEVE = '#16181e'

function buildHand(side) {
  const g = new Group()
  const glove = new MeshStandardMaterial({ color: GLOVE, roughness: 0.8, emissive: '#4a4210', emissiveIntensity: 0.6 })
  const sleeve = new MeshStandardMaterial({ color: SLEEVE, roughness: 0.6 })
  // Palm at the origin, fingers toward -Z, the forearm back toward +Z.
  put(g, new BoxGeometry(0.17, 0.06, 0.17), glove, 0, 0, 0, false)
  for (let i = 0; i < 4; i++) {
    const f = put(g, new BoxGeometry(0.036, 0.04, 0.11), glove, (i - 1.5) * 0.042, 0.012, -0.13, false)
    f.rotation.x = 0.35 + i * 0.04
  }
  const thumb = put(g, new BoxGeometry(0.04, 0.04, 0.1), glove, side * -0.1, 0.01, -0.02, false)
  thumb.rotation.y = side * 0.7
  put(g, new BoxGeometry(0.15, 0.1, 0.07), glove, 0, 0, 0.11, false)
  put(g, new BoxGeometry(0.13, 0.12, 0.5), sleeve, 0, -0.01, 0.38, false)
  const baked = bakeGroup(g, false)
  baked.traverse((o) => {
    if (o.isMesh) o.renderOrder = 10
  })
  return baked
}

// Rest / carry poses in camera space: [x, y, z, rotX, rotY, rotZ] for the right hand
// (the left one is mirrored). Rest: fingers up, palms toward you, turned a little
// inward. Carry: palms rolled in under the sides of the stack.
const REST = [0.2, -0.25, -0.5, 1.2, 0.25, 0.3]
const CARRY = [0.16, -0.34, -0.56, 0.35, 0.15, 1.2]
const pose = [0, 0, 0, 0, 0, 0] // REST..CARRY blend, filled in place each frame

export function createHands(camera) {
  const root = new Group()
  camera.add(root)
  const hands = [-1, 1].map((side) => {
    const pivot = new Group()
    pivot.scale.setScalar(0.5)
    pivot.add(buildHand(side))
    root.add(pivot)
    return { side, pivot, reach: 0 }
  })
  let carry = 0
  let bob = 0
  let lastYaw = 0
  let sway = 0
  let toss = 0
  let alt = 0

  return {
    root,
    // A brick grabbed: the hands take turns snapping forward.
    grab() {
      alt = 1 - alt
      hands[alt].reach = 1
    },
    // A brick sent flying: both hands flick out.
    toss() {
      toss = 1
    },
    update(dt, player, yaw, carrying, visible = true) {
      root.visible = visible
      if (!visible) return
      const speed = Math.hypot(player.velocity.x, player.velocity.z)
      const moving = player.grounded ? Math.min(1, speed / 8) : 0
      bob += dt * (5 + speed * 0.9)
      const turn = Math.atan2(Math.sin(yaw - lastYaw), Math.cos(yaw - lastYaw))
      lastYaw = yaw
      sway += (Math.max(-0.08, Math.min(0.08, turn * 1.5)) - sway) * Math.min(1, dt * 10)
      carry += ((carrying ? 1 : 0) - carry) * Math.min(1, dt * 8)
      // Narrow (portrait) screens see less sideways: draw the hands in closer.
      const wide = Math.max(0.55, Math.min(1.5, camera.aspect / 0.82))
      toss = Math.max(0, toss - dt * 6)
      const air = player.grounded ? 0 : Math.max(-0.06, Math.min(0.06, -player.velocity.y * 0.006))
      for (let i = 0; i < 6; i++) pose[i] = REST[i] + (CARRY[i] - REST[i]) * carry // same for both hands
      const p = pose
      for (const h of hands) {
        h.reach = Math.max(0, h.reach - dt * 7)
        const r = Math.sin(h.reach * Math.PI) // out and back
        const s = h.side
        const bx = Math.sin(bob + (s > 0 ? 0 : Math.PI)) * 0.018 * moving
        const by = Math.abs(Math.cos(bob)) * 0.022 * moving + Math.sin(bob * 0.35) * 0.006
        h.pivot.position.set(s * p[0] * wide + bx + sway * 0.6, p[1] + by + air + r * 0.08 + toss * 0.05, p[2] - r * 0.22 - toss * 0.1)
        h.pivot.scale.setScalar(0.5 * Math.min(1, 0.35 + wide * 0.65))
        h.pivot.rotation.set(p[3] - r * 0.6 - toss * 0.4, s * p[4] + sway, s * p[5] - s * toss * 0.25, 'YXZ')
      }
    },
  }
}
