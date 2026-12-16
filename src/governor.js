import { GOVERNOR } from './config.js'

// Performance governor: a safety net, not a quality setting. The chosen graphics
// preset is what renders while the device keeps up; only while frames stay slow
// does it step down one rung at a time, and it climbs back once they recover:
//   rung 0   the preset as is
//   rung 1   the sun's shadow map is redrawn every other frame (it barely moves)
//   rung 2+  the pixel ratio drops by GOVERNOR.dprStep a rung, never under minDpr
// A step back down soon after a step up doubles the wait before the next step up,
// so a device on the edge settles instead of flipping back and forth.
export function createGovernor({ renderer, sun, onResize }) {
  let preset = null
  let rung = 0
  let ema = GOVERNOR.fastMs
  let slowT = 0
  let fastT = 0
  let needFast = GOVERNOR.fastFor
  let sinceUp = Infinity // s since the last step up
  let frame = 0

  const capDpr = () => Math.min(window.devicePixelRatio || 1, preset?.dpr ?? 1)
  const dprRungs = () => Math.max(0, Math.floor((capDpr() - GOVERNOR.minDpr) / GOVERNOR.dprStep + 1e-6))
  const maxRung = () => (preset?.shadows ? 1 : 0) + dprRungs()
  const shadowRung = () => (preset?.shadows ? 1 : 0) // rungs above this lower the pixel ratio

  function apply() {
    const dprDown = Math.max(0, rung - shadowRung())
    const dpr = Math.max(GOVERNOR.minDpr, capDpr() - dprDown * GOVERNOR.dprStep)
    if (Math.abs(renderer.getPixelRatio() - dpr) > 1e-3) {
      renderer.setPixelRatio(dpr)
      onResize()
    }
    renderer.shadowMap.autoUpdate = !(preset?.shadows && rung >= 1)
  }

  return {
    get rung() {
      return rung
    },
    get frameMs() {
      return ema
    },
    // A new preset (settings): back to full quality, the wait reset.
    reset(next) {
      preset = next
      rung = 0
      slowT = fastT = 0
      needFast = GOVERNOR.fastFor
      ema = GOVERNOR.fastMs
      apply()
    },
    // Every drawn frame, before rendering. dt in s; `measure` = false while loading,
    // travelling or paused, when frame times say nothing about the scene.
    update(dt, measure) {
      frame++
      // Rung 1+: redraw shadows on even frames, and whenever the map is gone (resized).
      if (!renderer.shadowMap.autoUpdate) renderer.shadowMap.needsUpdate = (frame & 1) === 0 || !sun.shadow.map
      sinceUp += dt
      if (!measure || dt >= 0.1) return // hitches (tab switch, a big load) are not the scene's pace
      ema += (dt * 1000 - ema) * 0.1
      if (ema > GOVERNOR.slowMs) {
        fastT = 0
        slowT += dt
        if (slowT >= GOVERNOR.slowFor && rung < maxRung()) {
          if (sinceUp < needFast + 10) needFast = Math.min(needFast * 2, 64) // it bounced
          rung++
          slowT = 0
          ema = GOVERNOR.fastMs // judge the new rung on its own frames
          apply()
        }
      } else if (ema < GOVERNOR.fastMs) {
        slowT = 0
        fastT += dt
        if (fastT >= needFast && rung > 0) {
          rung--
          fastT = 0
          sinceUp = 0
          apply()
        }
      } else {
        slowT = 0
      }
    },
  }
}
