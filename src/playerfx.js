import { sfx } from './audio.js'

// Footsteps, jump and landing feedback for the local player, in any world.
export function createPlayerFx(fx) {
  let wasGrounded = true
  let stepDist = 0
  let stepAlt = false
  let fallSpeed = 0
  const last = { x: 0, z: 0 }

  return {
    // After a teleport, so the jump is not read as one long stride.
    reset(p) {
      last.x = p.x
      last.z = p.z
      stepDist = 0
      fallSpeed = 0
    },
    update(dt, player) {
      const p = player.renderPosition
      const moved = Math.hypot(p.x - last.x, p.z - last.z)
      last.x = p.x
      last.z = p.z
      if (!player.grounded) fallSpeed = Math.min(fallSpeed, player.velocity.y)
      if (player.grounded && !wasGrounded) {
        const k = Math.min(1, Math.abs(fallSpeed) / 14)
        if (k > 0.25) {
          sfx.land(0.4 + k * 0.6)
          fx.burst('dust', p.x, p.y, p.z, { count: 6 + Math.round(k * 8), power: 1 + k })
        }
        fallSpeed = 0
      }
      if (!player.grounded && wasGrounded && player.velocity.y > 3) sfx.jump()
      wasGrounded = player.grounded
      if (player.grounded && moved < 2) {
        stepDist += moved
        const speed = Math.hypot(player.velocity.x, player.velocity.z)
        const stride = speed > 11 ? 2.1 : 1.6
        if (stepDist > stride && speed > 1) {
          stepDist = 0
          stepAlt = !stepAlt
          sfx.step(stepAlt)
          if (speed > 11) fx.burst('dust', p.x, p.y, p.z, { count: 2, power: 0.5 })
        }
      }
    },
  }
}
