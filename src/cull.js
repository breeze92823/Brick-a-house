import { Vector3 } from 'three'
import { CULL } from './config.js'

// Screen-size culling: small, separate props (signs, name tags, coins on stalls,
// little decorations) are skipped once they would cover only a few pixels on
// screen, so far-off clutter costs no draw calls. The test is in on-screen pixels,
// not metres, so nothing visible ever pops: big landmarks and baked scenery are
// never registered, and a sign is only dropped once it is too small to read.
//
// Hiding moves the object to a layer the camera does not draw (CULL.layer) rather
// than touching `.visible`, which the game itself switches on and off.
const pos = new Vector3()
const camPos = new Vector3()

export function createCuller(camera, renderer) {
  const items = [] // { o, base (bounding radius at scale 1), minPx, hidden }
  let timer = 0

  function sphereRadius(o) {
    const g = o.geometry
    if (!g) return 0
    if (!g.boundingSphere) g.computeBoundingSphere()
    return g.boundingSphere?.radius ?? 0
  }

  return {
    // Collects the small props under `root` (call once it is built).
    register(root) {
      root.updateMatrixWorld(true)
      root.traverse((o) => {
        if (o.isSprite) {
          items.push({ o, base: 0.5, minPx: CULL.spritePx, hidden: false }) // a sprite is a 1 x 1 quad
        } else if (o.isMesh && !o.isInstancedMesh && !o.isSkinnedMesh && o.frustumCulled) {
          const base = sphereRadius(o)
          if (base > 0 && base * o.matrixWorld.getMaxScaleOnAxis() < CULL.maxRadius) items.push({ o, base, minPx: CULL.meshPx, hidden: false })
        }
      })
    },
    get count() {
      return items.length
    },
    get hidden() {
      return items.reduce((n, it) => n + (it.hidden ? 1 : 0), 0)
    },
    update(dt) {
      timer -= dt
      if (timer > 0) return
      timer = CULL.every
      camera.getWorldPosition(camPos)
      // Pixels per metre at 1 m away, for the drawing buffer's height.
      const k = renderer.getContext().drawingBufferHeight / (2 * Math.tan((camera.fov * Math.PI) / 360))
      for (const it of items) {
        const e = it.o.matrixWorld.elements
        pos.set(e[12], e[13], e[14])
        const d = Math.max(pos.distanceTo(camPos), 0.001)
        const px = (2 * it.base * it.o.matrixWorld.getMaxScaleOnAxis() * k) / d
        const hide = px < it.minPx
        if (hide === it.hidden) continue
        it.hidden = hide
        if (hide) it.o.layers.set(CULL.layer)
        else it.o.layers.set(0)
      }
    },
  }
}
