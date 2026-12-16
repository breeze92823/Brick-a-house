import {
  AdditiveBlending,
  BoxGeometry,
  CircleGeometry,
  Color,
  CylinderGeometry,
  Group,
  InstancedMesh,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  Object3D,
  PlaneGeometry,
  RingGeometry,
  SphereGeometry,
} from 'three'
import { BUILD_PADS, HUB } from '../config.js'
import { put, solidPole, std } from '../propkit.js'
import { toTexture } from '../textures.js'
import { paintBricks, paintChevronStrip, paintEmblem } from './paint.js'
import { bakeGroup, srgbTexture } from './kit.js'

// The spawn plaza: a concrete centre with a painted emblem, a hazard-stripe
// ring, a wide brick ring, a stone curb and lamp posts; stone paths lead out
// to every side, and marching green arrows point the way to the build pads.

const flat = (geo, mat, y) => {
  const m = new Mesh(geo, mat)
  m.rotation.x = -Math.PI / 2
  m.position.y = y
  m.receiveShadow = true
  return m
}

export function buildPlaza(scene, lighting) {
  const root = new Group()
  scene.add(root)
  const P = HUB.plaza
  const C = HUB.colors

  // Paths first (under the plaza): N to the pads, plus E, S, W and the diagonals.
  const pathMat = new MeshStandardMaterial({ color: '#b5a48c', roughness: 1 })
  const paths = [
    [0, -1, 8, Math.abs(BUILD_PADS.z) - 3.5 - P.curb],
    [1, 0, 6, 15],
    [-1, 0, 6, 14],
    [0, 1, 6, 18],
    [0.7071, -0.7071, 5, 13],
    [0.7071, 0.7071, 5, 12],
    [-0.7071, 0.7071, 5, 12],
    [-0.7071, -0.7071, 5, 12],
  ]
  for (const [dx, dz, w, len] of paths) {
    const mid = P.curb + len / 2 - 0.5
    const m = flat(new PlaneGeometry(w, len + 1), pathMat, 0.012)
    m.position.set(dx * mid, 0.012, dz * mid)
    m.rotation.z = Math.atan2(dx, -dz)
    root.add(m)
  }

  // Concrete centre + emblem.
  root.add(flat(new CircleGeometry(P.inner, 64), new MeshStandardMaterial({ color: C.concrete, roughness: 0.9 }), 0.03))
  const emblemMat = new MeshBasicMaterial({ map: srgbTexture(paintEmblem()), transparent: true, opacity: 0.7, depthWrite: false })
  const emblem = flat(new PlaneGeometry(P.inner * 1.7, P.inner * 1.7), emblemMat, 0.045)
  emblem.receiveShadow = false
  root.add(emblem)
  // Pulsing spawn ring.
  const pulseMat = new MeshBasicMaterial({ color: '#8fffe0', transparent: true, opacity: 0.5, blending: AdditiveBlending, depthWrite: false })
  const pulse = flat(new RingGeometry(0.9, 1.0, 64), pulseMat, 0.05)
  pulse.receiveShadow = false
  root.add(pulse)

  // Hazard ring: alternating tiles round the centre.
  const tiles = 40
  const tileMesh = new InstancedMesh(new BoxGeometry(1, 1, 1), new MeshStandardMaterial({ color: '#ffffff', roughness: 0.7 }), tiles)
  const o = new Object3D()
  const ca = new Color(C.hazardA)
  const cb = new Color(C.hazardB)
  const tileLen = ((2 * Math.PI * P.hazard) / tiles) * 0.78
  for (let i = 0; i < tiles; i++) {
    const a = (i / tiles) * Math.PI * 2
    // Neighbours overlap at their ends: every other tile stands 1 cm taller
    // so their tops never share a plane (no Z-fighting).
    const hgt = i % 2 ? 0.09 : 0.08
    o.position.set(Math.cos(a) * P.hazard, 0.02 + hgt / 2, Math.sin(a) * P.hazard)
    o.rotation.set(0, -a, 0)
    o.scale.set(0.9, hgt, tileLen)
    o.updateMatrix()
    tileMesh.setMatrixAt(i, o.matrix)
    tileMesh.setColorAt(i, i % 2 ? ca : cb)
  }
  tileMesh.receiveShadow = true
  root.add(tileMesh)

  // Brick ring (RingGeometry UVs are planar across the outer diameter).
  const bricks = toTexture(paintBricks(C.brick, C.mortar, 256, 8), { repeat: (P.brick * 2) / 3.2, srgb: true })
  root.add(flat(new RingGeometry(P.inner, P.brick, 96, 1), new MeshStandardMaterial({ map: bricks, roughness: 0.85 }), 0.025))

  // Curb: low stone blocks.
  const curbs = 56
  const curbMesh = new InstancedMesh(new BoxGeometry(1, 1, 1), std(C.curb, { roughness: 0.9 }), curbs)
  const curbLen = ((2 * Math.PI * (P.brick + 0.35)) / curbs) * 0.94
  for (let i = 0; i < curbs; i++) {
    const a = (i / curbs) * Math.PI * 2
    const rr = P.brick + 0.35
    o.position.set(Math.cos(a) * rr, 0.09, Math.sin(a) * rr)
    o.rotation.set(0, -a, 0)
    o.scale.set(0.7, 0.18, curbLen)
    o.updateMatrix()
    curbMesh.setMatrixAt(i, o.matrix)
  }
  curbMesh.castShadow = true
  curbMesh.receiveShadow = true
  root.add(curbMesh)

  // Lamp posts between the paths; every other one holds a real light at night.
  const postMat = std('#2c3346', { roughness: 0.5, metalness: 0.4 })
  const lampGroup = new Group()
  const bulbMat = new MeshStandardMaterial({ color: '#fff3c8', emissive: '#ffcf7a', emissiveIntensity: 0.3 })
  for (let i = 0; i < P.lamps; i++) {
    const a = ((i + 0.5) / P.lamps) * Math.PI * 2
    const x = Math.cos(a) * P.lampRadius
    const z = Math.sin(a) * P.lampRadius
    put(lampGroup, new CylinderGeometry(0.12, 0.18, 4.4, 8), postMat, x, 2.2, z)
    put(lampGroup, new CylinderGeometry(0.35, 0.4, 0.3, 8), postMat, x, 0.15, z)
    put(lampGroup, new CylinderGeometry(0.42, 0.2, 0.25, 8), postMat, x, 4.95, z)
    put(lampGroup, new SphereGeometry(0.34, 12, 8), bulbMat, x, 4.6, z, false)
    solidPole(0.25, 4.6, x, z)
    if (i % 2 === 0) lighting.addLamp(x, 4.4, z, bulbMat)
  }
  root.add(bakeGroup(lampGroup)) // all eight posts: two draw calls

  // Marching arrows to the pads.
  const chevTex = srgbTexture(paintChevronStrip(C.chevron))
  chevTex.wrapS = chevTex.wrapT = 1000 // RepeatWrapping
  const arrowLen = Math.abs(BUILD_PADS.z) - 4 - P.inner
  chevTex.repeat.set(1, arrowLen / 2.4)
  const chevMat = new MeshBasicMaterial({ map: chevTex, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 })
  const arrows = flat(new PlaneGeometry(2.4, arrowLen), chevMat, 0.07)
  arrows.receiveShadow = false
  arrows.position.z = -(P.inner + arrowLen / 2)
  root.add(arrows)

  return {
    update(dt, elapsed) {
      chevTex.offset.y = -elapsed * 0.9
      emblem.rotation.z = elapsed * 0.08
      emblemMat.opacity = 0.55 + Math.sin(elapsed * 2) * 0.15
      // The spawn ring expands from the centre and fades, over and over.
      const t = (elapsed * 0.5) % 1
      const s = 1 + t * (P.inner - 1)
      pulse.scale.set(s, s, 1)
      pulseMat.opacity = 0.6 * (1 - t)
    },
  }
}
