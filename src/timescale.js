// World slow motion for big moments (a shiny brick landing). slowmo(seconds,
// scale) dips the world's time scale to `scale`, holds it for the first part,
// then eases back to 1. main.js scales only the world's dt (site, particles):
// the player, camera and physics stay real-time, so controls never feel laggy.

let left = 0
let dur = 0
let low = 1

export function slowmo(seconds, scale) {
  // A deeper or longer dip wins over one already running.
  if (left > 0 && worldScale() <= scale) return
  left = dur = seconds
  low = scale
}

export function stepTimeScale(dt) {
  if (left > 0) left = Math.max(0, left - dt)
}

export function worldScale() {
  if (left <= 0) return 1
  const k = Math.min(1, (left / dur) * 1.6) // 1 for the first ~40%, then down to 0
  const e = k * k * (3 - 2 * k)
  return 1 - (1 - low) * e
}
