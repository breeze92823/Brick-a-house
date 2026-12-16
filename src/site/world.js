import {
  BoxGeometry,
  CanvasTexture,
  Color,
  ConeGeometry,
  CylinderGeometry,
  Group,
  InstancedMesh,
  Mesh,
  MeshBasicMaterial,
  MeshLambertMaterial,
  MeshStandardMaterial,
  Object3D,
  PlaneGeometry,
  RepeatWrapping,
  SRGBColorSpace,
} from 'three'
import { COARSE_POINTER, SITE } from '../config.js'
import { RAPIER, addFixed } from '../physics.js'
import { neon, put, solidBox, std } from '../propkit.js'
import { fbm, mulberry32, paintGrass, paintPavement, toTexture } from '../textures.js'
import { canvas, paintBricks, paintStripes, paintWoodSign } from '../hub/paint.js'
import { bake } from '../bake.js'
import { canvasBoard } from '../hub/kit.js'
import { fontReady } from '../propkit.js'

// The build site's land: grass inside a square yard of stepped stone cliffs,
// an asphalt road from the exit tunnel to a concrete work yard, a forest
// along the cliff foot and on the ledges, blocky mountains and clouds, and
// the props that make it a site (lamps, cones, pallets, a cabin, a cement
// mixer). Static props go in `statics` (baked by the site); moving bits stay live.

const Y = SITE.yard
const C = SITE.colors
const o = new Object3D()

// --- Textures ------------------------------------------------------------------------
function paintStone(size = 256) {
  const f = fbm(size, 4, 5, 313)
  const c = canvas(size, size)
  const ctx = c.getContext('2d')
  const img = ctx.createImageData(size, size)
  for (let i = 0; i < f.length; i++) {
    const v = 1 - Math.abs(f[i] * 2 - 1) // ridged: crevices
    const k = 150 + v * 105
    img.data[i * 4] = k * 0.92
    img.data[i * 4 + 1] = k * 0.96
    img.data[i * 4 + 2] = k
    img.data[i * 4 + 3] = 255
  }
  ctx.putImageData(img, 0, 0)
  const t = new CanvasTexture(c)
  t.colorSpace = SRGBColorSpace
  return t
}

function paintRoad(w = 256, h = 512) {
  const c = canvas(w, h)
  const ctx = c.getContext('2d')
  ctx.fillStyle = C.asphalt
  ctx.fillRect(0, 0, w, h)
  const rand = mulberry32(8)
  for (let i = 0; i < 2600; i++) {
    ctx.fillStyle = `rgba(${rand() < 0.5 ? '0,0,0' : '255,255,255'},${0.04 + rand() * 0.06})`
    ctx.fillRect(rand() * w, rand() * h, 2, 2)
  }
  ctx.fillStyle = '#f4f4f0'
  ctx.fillRect(w * 0.04, 0, w * 0.035, h)
  ctx.fillRect(w * 0.925, 0, w * 0.035, h)
  ctx.fillStyle = '#ffd21f'
  for (let y = 0; y < h; y += h / 4) ctx.fillRect(w * 0.48, y + h * 0.04, w * 0.04, h * 0.14)
  return c
}

// --- Sway for instanced canopies -------------------------------------------------------
const sway = { value: 0 }
function addSway(mat, amount) {
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uSway = sway
    shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nuniform float uSway;').replace(
      '#include <begin_vertex>',
      `#include <begin_vertex>
      #ifdef USE_INSTANCING
        float ph = instanceMatrix[3].x * 0.31 + instanceMatrix[3].z * 0.17;
        float k = max(transformed.y + 0.5, 0.0) * ${amount.toFixed(3)};
        transformed.x += sin(uSway * 1.3 + ph) * k;
        transformed.z += cos(uSway * 1.1 + ph * 1.3) * k * 0.6;
      #endif`,
    )
  }
}

// --- Ground -----------------------------------------------------------------------------
function buildGround(root) {
  const size = 420
  const grass = paintGrass(512)
  const grassMat = new MeshStandardMaterial({
    map: toTexture(grass.color, { repeat: size / 14, srgb: true }),
    bumpMap: toTexture(grass.height, { repeat: size / 14 }),
    bumpScale: 0.6,
    roughness: 1,
  })
  const ground = new Mesh(new PlaneGeometry(size, size), grassMat)
  ground.rotation.x = -Math.PI / 2
  ground.position.y = -0.02
  ground.receiveShadow = true
  root.add(ground)

  // Concrete: the work yard (pile + crane side), the path to the shop, the
  // tunnel apron and a walkway along the house plot, which itself is grass.
  const pave = paintPavement({ base: '#d2cfc8', alt: '#bfbbb3', joint: '#99958d' }, 512, 4, 77)
  const paveTex = (w, h) => {
    const t = toTexture(pave.color, { srgb: true })
    t.repeat.set(w / 12, h / 12)
    return t
  }
  const slab = (x0, x1, z0, z1, y = 0.012) => {
    const w = x1 - x0
    const h = z1 - z0
    const m = new Mesh(new PlaneGeometry(w, h), new MeshStandardMaterial({ map: paveTex(w, h), roughness: 0.95 }))
    m.rotation.x = -Math.PI / 2
    m.position.set((x0 + x1) / 2, y, (z0 + z1) / 2)
    m.receiveShadow = true
    root.add(m)
  }
  slab(-26, 4.5, -20, 13)
  slab(4.5, 24, 5.5, 9.5)
  slab(-10, -2, -27, -20)
  slab(-11, 11, 37, 50)

  // The road from the tunnel to the yard.
  const roadTex = new CanvasTexture(paintRoad())
  roadTex.colorSpace = SRGBColorSpace
  roadTex.wrapS = roadTex.wrapT = RepeatWrapping
  roadTex.repeat.set(1, 26 / 12)
  const road = new Mesh(new PlaneGeometry(9, 26), new MeshStandardMaterial({ map: roadTex, roughness: 0.9 }))
  road.rotation.x = -Math.PI / 2
  road.position.set(0, 0.02, 25)
  road.receiveShadow = true
  root.add(road)

  // Hazard edging round the work yard.
  const stripes = toTexture(paintStripes('#ffd21f', '#1d2230', 128, 32, 8), { srgb: true })
  const edge = (x, z, len, rotY) => {
    const t = stripes.clone()
    t.repeat.set(len / 2, 1)
    t.needsUpdate = true
    const m = new Mesh(new PlaneGeometry(len, 0.45), new MeshStandardMaterial({ map: t, roughness: 0.8 }))
    m.rotation.set(-Math.PI / 2, 0, rotY)
    m.position.set(x, 0.025, z)
    m.receiveShadow = true
    root.add(m)
  }
  edge(-10.75, -20, 30.5, 0)
  edge(-15.5, 13, 21, 0)
  edge(-26, -3.5, 33, Math.PI / 2)
  edge(4.5, -7.25, 25.5, Math.PI / 2)

  addFixed(RAPIER.ColliderDesc.cuboid(size / 2, 1, size / 2), { x: 0, y: -1, z: 0 }, null, { friction: 0.9 })
}

// --- Cliffs ----------------------------------------------------------------------------
// Four walls of stepped stone blocks. Each block is an instance (one draw call
// for the stone, one for the grass caps). Returns spots on the ledges for trees.
function buildCliffs(root, ledges) {
  const rand = mulberry32(SITE.cliff.seed)
  const stoneMat = new MeshLambertMaterial({ map: paintStone() })
  const capMat = new MeshLambertMaterial({ color: '#ffffff' })
  const blocks = []
  const caps = []
  const stones = C.stone.map((c) => new Color(c))
  const greens = C.cap.map((c) => new Color(c))
  // side: dir = outward axis; along = axis the wall runs on.
  const sides = [
    { ax: 'z', sign: -1 },
    { ax: 'z', sign: 1 },
    { ax: 'x', sign: -1 },
    { ax: 'x', sign: 1 },
  ]
  for (const s of sides) {
    let tierTop = []
    for (let t = 0; t < SITE.cliff.tiers; t++) {
      let u = -Y - 24
      let k = 0
      while (u < Y + 24) {
        const w = 7 + rand() * 7
        const c = u + w / 2
        const depth = 9 + rand() * 3
        const out = Y + t * 7.5 + depth / 2 - 0.2 + (t === 0 ? rand() * 1.0 : rand() * 3)
        const prev = t === 0 ? 0 : tierTop[Math.min(k, tierTop.length - 1)] ?? 10
        const h = (t === 0 ? SITE.cliff.height[0] : prev) + (t === 0 ? rand() * (SITE.cliff.height[1] - SITE.cliff.height[0]) : 5 + rand() * 7)
        const isSouth = s.ax === 'z' && s.sign === 1
        const stone = stones[Math.floor(rand() * stones.length)]
        const addBlock = (u0, u1, base) => {
          const len = u1 - u0
          if (len < 0.2) return
          const cu = (u0 + u1) / 2
          const x = s.ax === 'z' ? cu : s.sign * out
          const z = s.ax === 'z' ? s.sign * out : cu
          const sx = s.ax === 'z' ? len + 0.4 : depth
          const sz = s.ax === 'z' ? depth : len + 0.4
          blocks.push({ x, y: (base + h) / 2, z, sx, sy: h - base, sz, c: stone })
        }
        const u0 = c - w / 2
        const u1 = c + w / 2
        // The exit tunnel cuts the south wall's first tier: rock above it, solid either side.
        if (t === 0 && isSouth && u1 > -6 && u0 < 6) {
          addBlock(u0, -6, 0)
          addBlock(6, u1, 0)
          addBlock(Math.max(u0, -6), Math.min(u1, 6), 7.6)
        } else addBlock(u0, u1, 0)
        {
          const x = s.ax === 'z' ? c : s.sign * out
          const z = s.ax === 'z' ? s.sign * out : c
          const sx = s.ax === 'z' ? w + 0.4 : depth
          const sz = s.ax === 'z' ? depth : w + 0.4
          // Neighbouring caps overlap: a small per-cap height step keeps their tops apart (no Z-fighting).
          caps.push({ x, y: h + 0.3 + (k % 3) * 0.02, z, sx: sx + 0.5, sy: 0.6, sz: sz + 0.5, c: greens[Math.floor(rand() * greens.length)] })
          if (rand() < 0.75) ledges.push({ x: x + (rand() - 0.5) * sx * 0.5, y: h + 0.6, z: z + (rand() - 0.5) * sz * 0.5 })
        }
        tierTop[k] = h
        u += w
        k++
      }
      tierTop = tierTop.slice()
    }
  }
  const make = (list, mat) => {
    const m = new InstancedMesh(new BoxGeometry(1, 1, 1), mat, list.length)
    list.forEach((b, i) => {
      o.position.set(b.x, b.y, b.z)
      o.rotation.set(0, 0, 0)
      o.scale.set(b.sx, b.sy, b.sz)
      o.updateMatrix()
      m.setMatrixAt(i, o.matrix)
      m.setColorAt(i, b.c)
    })
    m.receiveShadow = true
    m.castShadow = !COARSE_POINTER
    root.add(m)
    return m
  }
  make(blocks, stoneMat)
  make(caps, capMat)

  // Colliders: the inner faces, the south wall split round the tunnel.
  const H = 30
  addFixed(RAPIER.ColliderDesc.cuboid(Y + 30, H, 1), { x: 0, y: H, z: -Y - 1 })
  addFixed(RAPIER.ColliderDesc.cuboid(1, H, Y + 30), { x: -Y - 1, y: H, z: 0 })
  addFixed(RAPIER.ColliderDesc.cuboid(1, H, Y + 30), { x: Y + 1, y: H, z: 0 })
  addFixed(RAPIER.ColliderDesc.cuboid((Y + 30 - 5) / 2, H, 1), { x: -(5 + (Y + 30 - 5) / 2), y: H, z: Y + 1 })
  addFixed(RAPIER.ColliderDesc.cuboid((Y + 30 - 5) / 2, H, 1), { x: 5 + (Y + 30 - 5) / 2, y: H, z: Y + 1 })
  addFixed(RAPIER.ColliderDesc.cuboid(6, H, 1), { x: 0, y: H + 7.6, z: Y + 1 })
}

// --- Forest ------------------------------------------------------------------------------
function buildForest(root, ledges) {
  const rand = mulberry32(SITE.forest.seed)
  const spots = []
  // Along the cliff foot inside the yard, clear of the road, shop, cabin and crane yard.
  const blocked = (x, z) =>
    (z > Y - 12 && Math.abs(x) < 12) || // tunnel + road
    (z < -Y + 12 && x > -18 && x < 6) || // shop
    (x < -Y + 14 && z > -22 && z < 2) || // crane staging
    (x > Y - 14 && z > -30 && z < 0) // cabin
  let guard = 0
  while (spots.length < SITE.forest.count * 0.6 && guard++ < 4000) {
    const side = Math.floor(rand() * 4)
    const along = (rand() * 2 - 1) * (Y - 3)
    const inset = 2.5 + rand() * 7
    const x = side < 2 ? along : (side === 2 ? -1 : 1) * (Y - inset)
    const z = side < 2 ? (side === 0 ? -1 : 1) * (Y - inset) : along
    if (blocked(x, z)) continue
    spots.push({ x, y: 0, z, s: 0.8 + rand() * 0.6 })
  }
  for (const l of ledges) if (spots.length < SITE.forest.count) spots.push({ ...l, s: 0.7 + rand() * 0.5 })
  const n = spots.length
  const bushes = COARSE_POINTER ? 30 : 60
  const trunk = new InstancedMesh(new BoxGeometry(1, 1, 1), new MeshLambertMaterial({ color: '#7a4f2c' }), n)
  const canopyMat = new MeshLambertMaterial({ color: '#ffffff' })
  addSway(canopyMat, 0.06)
  const canopyA = new InstancedMesh(new BoxGeometry(1, 1, 1), canopyMat, n + bushes)
  const canopyB = new InstancedMesh(new BoxGeometry(1, 1, 1), canopyMat, n)
  const greens = ['#2f8f3a', '#3aa44a', '#4cb54f', '#2a7a34', '#5bc25a', '#3d9b47'].map((c) => new Color(c))
  // Crowns overlap freely; one whose flat top would land within a few mm of an
  // overlapping crown's top is raised a touch, so they never Z-fight.
  const crowns = []
  const crown = (x, z, half, y, sy) => {
    let top = y + sy / 2
    for (let t = 0; t < 6 && crowns.some((c) => Math.abs(c.top - top) < 0.006 && Math.abs(c.x - x) < c.r + half && Math.abs(c.z - z) < c.r + half); t++) top += 0.013
    crowns.push({ x, z, r: half, top })
    return top - sy / 2
  }
  spots.forEach((p, i) => {
    const s = p.s
    const h = (3 + rand() * 3) * s
    o.rotation.set(0, rand() * Math.PI, 0)
    o.position.set(p.x, p.y + h / 2, p.z)
    o.scale.set(0.8 * s, h, 0.8 * s)
    o.updateMatrix()
    trunk.setMatrixAt(i, o.matrix)
    const w = (4.2 + rand() * 2.4) * s
    o.position.set(p.x, crown(p.x, p.z, w * 0.71, p.y + h + w * 0.35, w * 0.8), p.z)
    o.scale.set(w, w * 0.8, w)
    o.updateMatrix()
    canopyA.setMatrixAt(i, o.matrix)
    const g = Math.floor(rand() * greens.length)
    canopyA.setColorAt(i, greens[g])
    const w2 = w * (0.55 + rand() * 0.15)
    const bx = p.x + (rand() - 0.5) * w * 0.2
    const bz = p.z + (rand() - 0.5) * w * 0.2
    o.position.set(bx, crown(bx, bz, w2 * 0.71, p.y + h + w * 0.8 + w2 * 0.3, w2 * 0.8), bz)
    o.rotation.y += 0.4
    o.scale.set(w2, w2 * 0.8, w2)
    o.updateMatrix()
    canopyB.setMatrixAt(i, o.matrix)
    canopyB.setColorAt(i, greens[(g + 2) % greens.length])
  })
  // Bushes hugging the cliff foot.
  for (let b = 0; b < bushes; b++) {
    const side = Math.floor(rand() * 4)
    const along = (rand() * 2 - 1) * (Y - 2)
    const inset = 0.8 + rand() * 1.2
    const x = side < 2 ? along : (side === 2 ? -1 : 1) * (Y - inset)
    const z = side < 2 ? (side === 0 ? -1 : 1) * (Y - inset) : along
    const s = 1.2 + rand() * 1.4
    o.rotation.set(0, rand() * Math.PI, 0)
    o.position.set(x, crown(x, z, s * 0.82, s * 0.35, s * 0.8), z)
    o.scale.set(s * 1.3, s * 0.8, s)
    o.updateMatrix()
    canopyA.setMatrixAt(n + b, o.matrix)
    canopyA.setColorAt(n + b, greens[Math.floor(rand() * greens.length)])
  }
  for (const m of [trunk, canopyA, canopyB]) {
    m.castShadow = true
    m.receiveShadow = true
    root.add(m)
  }
}

// --- Mountains + clouds -----------------------------------------------------------------
function buildMountains(root) {
  const rand = mulberry32(SITE.mountains.seed)
  const count = SITE.mountains.count
  const levels = 4
  const mesh = new InstancedMesh(new BoxGeometry(1, 1, 1), new MeshLambertMaterial({ color: '#ffffff' }), count * levels)
  const rock = ['#7d8db0', '#6f7fa3', '#8a99b8'].map((c) => new Color(c))
  const snow = new Color('#eef4ff')
  let k = 0
  for (let i = 0; i < count; i++) {
    const a = (i / count) * Math.PI * 2 + rand() * 0.2
    const r = 150 + rand() * 90
    let w = 60 + rand() * 40
    let y = 0
    for (let l = 0; l < levels; l++) {
      const h = 14 + rand() * 18
      o.position.set(Math.cos(a) * r + (rand() - 0.5) * 10, y + h / 2, Math.sin(a) * r + (rand() - 0.5) * 10)
      o.rotation.set(0, a + rand() * 0.5, 0)
      o.scale.set(w, h, w * 0.8)
      o.updateMatrix()
      mesh.setMatrixAt(k, o.matrix)
      mesh.setColorAt(k, l === levels - 1 && rand() < 0.7 ? snow : rock[Math.floor(rand() * rock.length)])
      k++
      y += h
      w *= 0.66
    }
  }
  root.add(mesh)
}

function buildClouds(root) {
  const rand = mulberry32(55)
  const mat = new MeshLambertMaterial({ color: '#ffffff', emissive: '#dfeaff', emissiveIntensity: 0.55, fog: false })
  const geo = new BoxGeometry(1, 1, 1)
  const group = new Group()
  for (let i = 0; i < 16; i++) {
    const cloud = new Group()
    const blocks = 4 + Math.floor(rand() * 4)
    const len = 24 + rand() * 30
    for (let b = 0; b < blocks; b++) {
      const t = b / (blocks - 1) - 0.5
      const s = (1 - Math.abs(t)) * (9 + rand() * 9)
      const m = new Mesh(geo, mat)
      m.scale.set(s * 1.3, s * 0.75, s)
      m.position.set(t * len, s * 0.3, (rand() - 0.5) * 8)
      cloud.add(m)
    }
    const a = rand() * Math.PI * 2
    const r = 70 + rand() * 220
    cloud.position.set(Math.cos(a) * r, 55 + rand() * 45, Math.sin(a) * r)
    cloud.rotation.y = -a
    group.add(cloud)
  }
  const merged = bake(group)
  root.add(merged)
  return (dt) => {
    merged.rotation.y += dt * 0.0016
  }
}

// --- Props (static, baked) ---------------------------------------------------------------
function lampPost(statics, x, z, yaw, headMat) {
  const pole = std('#3a4256', { metalness: 0.4, roughness: 0.5 })
  put(statics, new BoxGeometry(0.28, 6, 0.28), pole, x, 3, z)
  const ax = Math.sin(yaw)
  const az = Math.cos(yaw)
  const arm = put(statics, new BoxGeometry(0.16, 0.16, 1.6), pole, x + ax * 0.7, 5.9, z + az * 0.7)
  arm.rotation.y = yaw
  const head = put(statics, new BoxGeometry(0.7, 0.3, 0.9), pole, x + ax * 1.4, 5.75, z + az * 1.4)
  head.rotation.y = yaw
  const bulb = put(statics, new BoxGeometry(0.55, 0.08, 0.75), headMat, x + ax * 1.4, 5.58, z + az * 1.4, false)
  bulb.rotation.y = yaw
  solidBox(0.2, 3, 0.2, x, 3, z)
}

function cone(statics, x, z) {
  const orange = std('#ff6a1f', { roughness: 0.5 })
  put(statics, new BoxGeometry(0.7, 0.08, 0.7), std('#1d2230'), x, 0.04, z)
  put(statics, new ConeGeometry(0.26, 0.8, 10), orange, x, 0.48, z)
  put(statics, new CylinderGeometry(0.16, 0.19, 0.12, 10), std('#ffffff'), x, 0.5, z)
}

function pallet(statics, x, z, brickMat, h = 1) {
  put(statics, new BoxGeometry(1.8, 0.18, 1.4), std('#a8773f', { roughness: 0.9 }), x, 0.09, z)
  put(statics, new BoxGeometry(1.6, h, 1.2), brickMat, x, 0.18 + h / 2, z)
}

function buildProps(root, statics) {
  const brickMat = new MeshStandardMaterial({ map: toTexture(paintBricks('#c9553b', '#e9d8c4', 128, 4, 31), { srgb: true }), roughness: 0.9 })
  const headMat = neon('#fff2b0', 2.6)

  // Lamps along the road and round the yard.
  for (const z of [36, 26, 16]) {
    lampPost(statics, -6.2, z, Math.PI / 2, headMat)
    lampPost(statics, 6.2, z, -Math.PI / 2, headMat)
  }
  lampPost(statics, -27.5, -21, Math.PI * 0.75, headMat)
  lampPost(statics, 29.5, -21, -Math.PI * 0.75, headMat)

  // Cones along the road edge and at the tunnel.
  for (const [x, z] of [[-5.2, 42], [5.2, 42], [-5.2, 30], [5.2, 30], [-5.2, 20], [5.2, 20], [8, 12], [-8, 12]]) cone(statics, x, z)

  // Crane staging: pallets of bricks where the container is loaded.
  const st = { x: -37, z: -15 }
  for (const [dx, dz, h] of [[-3, -3, 1.2], [-3, 0, 0.8], [-3, 3, 1.4], [3.5, -3.5, 1], [3.5, 3.5, 1.3]]) {
    pallet(statics, st.x + dx, st.z + dz, brickMat, h)
    solidBox(0.9, 0.8, 0.7, st.x + dx, 0.8, st.z + dz)
  }
  // Loading pad with hazard border under the container's rest spot.
  put(statics, new BoxGeometry(4.4, 0.1, 3), std('#ffd21f', { roughness: 0.6 }), st.x + 0.3, 0.05, st.z)
  put(statics, new BoxGeometry(4, 0.12, 2.6), std('#3a4256', { roughness: 0.8 }), st.x + 0.3, 0.06, st.z)

  // Pallets scattered round the work yard.
  for (const [x, z, h] of [[-21, -16, 1], [-18.5, -16, 0.7], [22, 9, 1.2], [24, 9, 0.9], [-22, 9, 1]]) {
    pallet(statics, x, z, brickMat, h)
    solidBox(0.9, 0.7, 0.7, x, 0.7, z)
  }

  // Site cabin (east).
  const cab = { x: Y - 9, z: -16 }
  const white = std('#f2f4f7', { roughness: 0.55 })
  const blue = std('#2f6fd0', { roughness: 0.5 })
  put(statics, new BoxGeometry(4, 3, 8), white, cab.x, 1.7, cab.z)
  put(statics, new BoxGeometry(4.3, 0.3, 8.3), blue, cab.x, 3.35, cab.z)
  put(statics, new BoxGeometry(4.3, 0.3, 8.3), blue, cab.x, 0.25, cab.z)
  const glass = new MeshStandardMaterial({ color: '#1d3557', roughness: 0.1, metalness: 0.6 })
  for (const dz of [-2.4, 2.4]) put(statics, new BoxGeometry(0.06, 1, 1.6), glass, cab.x - 2.02, 2, cab.z + dz)
  put(statics, new BoxGeometry(0.06, 2, 1), std('#e2513b'), cab.x - 2.02, 1.4, cab.z)
  put(statics, new BoxGeometry(1.2, 0.34, 1.6), std('#9a9ca3'), cab.x - 2.6, 0.17, cab.z) // a step below the base (top 0.4)
  solidBox(2.1, 1.7, 4.1, cab.x, 1.7, cab.z)
  // Portable toilet beside it.
  put(statics, new BoxGeometry(1.4, 2.4, 1.4), std('#2fb4ff', { roughness: 0.5 }), cab.x - 0.5, 1.2, cab.z + 6.5)
  put(statics, new BoxGeometry(1.6, 0.2, 1.6), std('#ffffff'), cab.x - 0.5, 2.5, cab.z + 6.5)
  put(statics, new BoxGeometry(0.06, 1.8, 0.9), std('#1d8fd6'), cab.x - 1.22, 1.1, cab.z + 6.5)
  solidBox(0.7, 1.2, 0.7, cab.x - 0.5, 1.2, cab.z + 6.5)

  // Sand pile with a shovel.
  const sand = { x: -30, z: 20 }
  put(statics, new ConeGeometry(3.2, 1.9, 9), std('#e8c47a', { roughness: 1 }), sand.x, 0.95, sand.z)
  const handle = put(statics, new CylinderGeometry(0.05, 0.05, 1.6, 6), std('#a8773f'), sand.x + 0.6, 1.8, sand.z + 0.4)
  handle.rotation.z = 0.35
  solidBox(2, 0.6, 2, sand.x, 0.6, sand.z)

  // Wheelbarrow by the pile.
  const wb = { x: -4.5, z: 8.5 }
  put(statics, new BoxGeometry(1.1, 0.45, 0.8), std('#2f7fff', { roughness: 0.45, metalness: 0.2 }), wb.x, 0.75, wb.z)
  put(statics, new BoxGeometry(0.9, 0.12, 0.6), brickMat, wb.x, 0.98, wb.z)
  const wheel = put(statics, new CylinderGeometry(0.3, 0.3, 0.14, 12), std('#1a1c22'), wb.x + 0.65, 0.3, wb.z)
  wheel.rotation.x = Math.PI / 2
  for (const dz of [-0.3, 0.3]) put(statics, new BoxGeometry(1.4, 0.06, 0.06), std('#3a4256'), wb.x - 0.5, 0.75, wb.z + dz)

  // Welcome sign by the road (faces you as you arrive).
  const sign = paintWoodSign('BUILD SITE', 'Grab bricks - build the house!', { w: 1024, h: 300 })
  const board = canvasBoard(sign.canvas, 6.4, 1.9, { lit: true, emissive: 0.35 })
  const sx = 12.5
  const sz = 19.5
  const sy = -0.35
  board.position.set(sx, 3.1, sz)
  board.rotation.y = sy
  root.add(board)
  fontReady.then(() => {
    sign.draw()
    board.refresh()
  })
  for (const dx of [-2.4, 2.4]) put(statics, new BoxGeometry(0.25, 2.4, 0.25), std('#7a4a26'), sx + dx * Math.cos(sy), 1.2, sz - dx * Math.sin(sy) - 0.12)

  // Exit tunnel in the south wall.
  const concrete = std('#b9b6b0', { roughness: 0.85 })
  const dark = new MeshBasicMaterial({ color: '#07090f' })
  const tz = Y
  put(statics, new BoxGeometry(1.6, 7.6, 3), concrete, -5.2, 3.8, tz + 1)
  put(statics, new BoxGeometry(1.6, 7.6, 3), concrete, 5.2, 3.8, tz + 1)
  put(statics, new BoxGeometry(12, 1.6, 3), concrete, 0, 7.4, tz + 1)
  const hz = toTexture(paintStripes('#ffd21f', '#1d2230', 256, 32, 16), { srgb: true })
  hz.repeat.set(3, 1)
  put(statics, new BoxGeometry(12.1, 0.7, 0.1), new MeshStandardMaterial({ map: hz, roughness: 0.7 }), 0, 6.9, tz - 0.52, false)
  put(statics, new BoxGeometry(0.4, 6.6, 9), std('#5a606c'), -4.2, 3.3, tz + 4.5)
  put(statics, new BoxGeometry(0.4, 6.6, 9), std('#5a606c'), 4.2, 3.3, tz + 4.5)
  put(statics, new BoxGeometry(9, 0.4, 9.1), std('#3a3f4a'), 0, 6.6, tz + 4.5) // overhangs the walls (outer faces at x = 4.4)
  put(statics, new PlaneGeometry(8.4, 6.6), dark, 0, 3.3, tz + 8.9, false)
  const tubeLight = neon('#ffe9a8', 2.4)
  for (let i = 0; i < 4; i++) put(statics, new BoxGeometry(1.4, 0.08, 0.3), tubeLight, 0, 6.35, tz + 1.5 + i * 2, false)
  solidBox(0.8, 3.8, 1.5, -5.2, 3.8, tz + 1)
  solidBox(0.8, 3.8, 1.5, 5.2, 3.8, tz + 1)
  solidBox(0.25, 3.3, 4.5, -4.2, 3.3, tz + 4.5)
  solidBox(0.25, 3.3, 4.5, 4.2, 3.3, tz + 4.5)
  solidBox(4.4, 3.3, 0.3, 0, 3.3, tz + 8.8)
  // Sign over the tunnel.
  const hubSign = paintWoodSign('BACK TO HUB', 'Walk in to leave', { w: 1024, h: 300, title: '#7fe0ff', plank: '#22406e' })
  const hubBoard = canvasBoard(hubSign.canvas, 7, 2.05, { lit: true, emissive: 0.45 })
  hubBoard.position.set(0, 9.4, tz - 0.6)
  hubBoard.rotation.y = Math.PI
  root.add(hubBoard)
  fontReady.then(() => {
    hubSign.draw()
    hubBoard.refresh()
  })
}

// --- Cement mixer (drum turns) ----------------------------------------------------------
function buildMixer(root, statics) {
  const { x, z } = SITE.mixer
  const frame = std('#3a4256', { metalness: 0.3, roughness: 0.6 })
  put(statics, new BoxGeometry(2.2, 0.3, 1.2), frame, x, 0.6, z)
  for (const dx of [-0.8, 0.8]) {
    const w = put(statics, new CylinderGeometry(0.35, 0.35, 0.2, 12), std('#1a1c22'), x + dx, 0.35, z + 0.7)
    w.rotation.x = Math.PI / 2
  }
  put(statics, new BoxGeometry(0.2, 1.6, 0.2), frame, x - 0.9, 1.4, z)
  solidBox(1.2, 1, 0.8, x, 1, z)
  const drum = new Group()
  drum.position.set(x + 0.1, 1.7, z)
  drum.rotation.z = -0.55
  const body = new Mesh(new CylinderGeometry(0.55, 0.85, 1.4, 14, 1, true), std('#ff8a1f', { roughness: 0.45, metalness: 0.2 }))
  body.castShadow = true
  const cap = new Mesh(new CylinderGeometry(0.85, 0.85, 0.12, 14), std('#e06a10'))
  cap.position.y = -0.7
  const fins = new Mesh(new BoxGeometry(0.08, 1.2, 1.5), std('#ffd21f'))
  drum.add(body, cap, fins)
  root.add(drum)
  return drum
}

export function buildSiteWorld(root, statics) {
  buildGround(root)
  const ledges = []
  buildCliffs(root, ledges)
  buildForest(root, ledges)
  buildMountains(root)
  const updateClouds = buildClouds(root)
  buildProps(root, statics)
  const drum = buildMixer(root, statics)
  return {
    update(dt, elapsed) {
      sway.value = elapsed
      updateClouds(dt)
      drum.rotateY(dt * 2.2)
    },
  }
}
