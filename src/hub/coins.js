import { CylinderGeometry, DynamicDrawUsage, InstancedMesh, MeshStandardMaterial, Object3D } from 'three'
import { ECONOMY, LANDMARKS, STALLS, BUILD_PADS } from '../config.js'
import { mulberry32 } from '../textures.js'
import { earnCoins } from '../save.js'
import { sfx } from '../audio.js'

// Gold coins floating round the hub: spinning, bobbing, one draw call for all.
// Touching one pays out (with every multiplier), chimes a little higher for
// quick combos, sparkles, and respawns later with a pop.

export function buildCoins(scene, fx, ui) {
  const { count, value, respawn, radius } = ECONOMY.coinPickup
  const rand = mulberry32(4242)
  // Keep coins off structures.
  const blockers = [
    ...STALLS.map((s) => [s.x, s.z, 7]),
    ...Object.values(LANDMARKS).map((l) => [l.x, l.z, 9]),
    ...BUILD_PADS.list.map((p) => [p.x, BUILD_PADS.z - 4, 9]),
  ]
  const spots = []
  let guard = 0
  while (spots.length < count && guard++ < 2000) {
    const a = rand() * Math.PI * 2
    const r = radius[0] + rand() * (radius[1] - radius[0])
    const x = Math.cos(a) * r
    const z = Math.sin(a) * r
    if (blockers.some(([bx, bz, br]) => Math.hypot(x - bx, z - bz) < br)) continue
    if (spots.some((s) => Math.hypot(x - s.x, z - s.z) < 6)) continue
    spots.push({ x, z, ph: rand() * 6, alive: true, timer: 0, pop: 1 })
  }

  const geo = new CylinderGeometry(0.55, 0.55, 0.14, 20).rotateX(Math.PI / 2)
  const mat = new MeshStandardMaterial({ color: '#ffcc33', emissive: '#ffae00', emissiveIntensity: 0.45, metalness: 0.75, roughness: 0.25 })
  const mesh = new InstancedMesh(geo, mat, spots.length)
  mesh.instanceMatrix.setUsage(DynamicDrawUsage)
  mesh.castShadow = true
  mesh.frustumCulled = false
  scene.add(mesh)
  const o = new Object3D()
  let combo = 0
  let comboTimer = 0

  return {
    update(dt, elapsed, pos) {
      comboTimer -= dt
      if (comboTimer <= 0) combo = 0
      spots.forEach((s, i) => {
        if (!s.alive) {
          s.timer -= dt
          if (s.timer <= 0) {
            s.alive = true
            s.pop = 0
            fx.burst('sparkle', s.x, 1.4, s.z, { count: 6 })
          }
          o.scale.setScalar(0)
        } else {
          s.pop = Math.min(1, s.pop + dt * 2.5)
          const k = s.pop < 1 ? Math.sin(s.pop * Math.PI * 0.5) * (1 + Math.sin(s.pop * Math.PI) * 0.4) : 1
          o.scale.setScalar(k)
          const y = 1.3 + Math.sin(elapsed * 2.2 + s.ph) * 0.22
          o.position.set(s.x, y, s.z)
          o.rotation.set(0, elapsed * 2.6 + s.ph, 0)
          const dx = pos.x - s.x
          const dz = pos.z - s.z
          if (dx * dx + dz * dz < 2.4 && pos.y < y + 1 && s.pop > 0.5) {
            s.alive = false
            s.timer = respawn
            sfx.coin(combo)
            combo++
            comboTimer = 2.5
            const got = earnCoins(value, 'pickup')
            fx.burst('sparkle', s.x, y, s.z, { count: 12, color: '#ffe066', power: 1.2 })
            ui.floatText(`+${got}`, s.x, y + 0.6, s.z, '#ffe066')
            ui.flyCoins(s.x, y, s.z, Math.min(6, 2 + combo))
          }
        }
        o.updateMatrix()
        mesh.setMatrixAt(i, o.matrix)
      })
      mesh.instanceMatrix.needsUpdate = true
    },
  }
}
