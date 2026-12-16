import { Group } from 'three'
import { COARSE_POINTER } from '../config.js'
import { bake } from '../bake.js'
import { buildGround } from './ground.js'
import { buildPlaza } from './plaza.js'
import { buildPads } from './pads.js'
import { buildStalls } from './stalls.js'
import { buildLandmarks } from './landmarks.js'
import { buildCoins } from './coins.js'
import { createCompanions } from './pet.js'

// The hub world: builds every piece, bakes the static ones into a handful of
// draw calls, and runs the per-frame life (zones, pads, coins).
// `scene` is the hub's own root (hidden while you are at a build site);
// `worldScene` holds what follows you between worlds (your pet). The particle
// pools (`fx`) and footsteps are shared and updated by main.js.

export function createHub({ scene, worldScene, fx, lighting, playerName, ui }) {
  const ground = buildGround(scene)
  // Phones skip the plaza's point lights (each one costs every lit pixel).
  const plaza = buildPlaza(scene, COARSE_POINTER ? { addLamp: () => {} } : lighting)

  const statics = new Group()
  const pads = buildPads(scene, statics, fx)
  const stalls = buildStalls(scene, statics)
  const landmarks = buildLandmarks(scene, statics, fx, playerName)
  const baked = bake(statics, true)
  baked.traverse((o) => {
    if (o.isMesh) o.receiveShadow = true
  })
  baked.matrixAutoUpdate = false
  scene.add(baked)

  const coins = buildCoins(scene, fx, ui)
  const companions = createCompanions(worldScene, fx, playerName)
  const zones = [...stalls.zones, ...landmarks.zones]

  return {
    fx,
    pads,
    wheel: landmarks.wheel,
    companions,
    update(dt, elapsed, player) {
      const pos = player.renderPosition
      ground.update(dt, elapsed)
      plaza.update(dt, elapsed)
      stalls.update(dt, elapsed)
      landmarks.update(dt, elapsed, pos)
      pads.update(dt, elapsed, pos, ui)
      coins.update(dt, elapsed, pos)
      companions.update(dt, elapsed, player)

      const t = (elapsed * 0.8) % 1
      for (const z of zones) {
        // Mats breathe and a ring ripples outward from each.
        z.ring.scale.set(1 + t * 0.25, 1 + t * 0.25, 1)
        z.ringMat.opacity = 0.8 * (1 - t)
        z.matMat.opacity = 0.35 + Math.sin(elapsed * 3) * 0.12 + (z.active ? 0.3 : 0)
        const dx = pos.x - z.x
        const dz = pos.z - z.z
        const inside = dx * dx + dz * dz < z.r * z.r && pos.y < 2
        if (inside && !z.active) {
          z.active = true
          fx.burst('ring', z.x, 0.3, z.z, { count: 18, color: '#ffe680' })
          ui.openZone(z.id)
        } else if (!inside && z.active) {
          z.active = false
          ui.closeZone(z.id)
        }
      }
    },
  }
}
