import {
  BoxGeometry,
  CircleGeometry,
  Color,
  Group,
  InstancedMesh,
  Mesh,
  MeshLambertMaterial,
  MeshStandardMaterial,
  Object3D,
  PlaneGeometry,
  RingGeometry,
} from 'three'
import { HUB } from '../config.js'
import { RAPIER, addFixed } from '../physics.js'
import { mulberry32, paintGrass, toTexture } from '../textures.js'
import { paintDirt } from './paint.js'
import { bake } from '../bake.js'

// The hub's land: a dirt clearing on a grass plane, ringed by a blocky forest
// with stepped hills behind it and chunky clouds drifting overhead. Physically
// one flat slab plus an invisible ring fence at HUB.fenceRadius.

const swayUniform = { value: 0 }

// Canopies lean in the wind: a vertex offset that grows with height, phase-shifted per tree.
function addSway(mat, amount) {
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uSway = swayUniform
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nuniform float uSway;')
      .replace(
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

function buildForest(root) {
  const { count, inner, outer, seed } = HUB.forest
  const rand = mulberry32(seed)
  const trunk = new InstancedMesh(new BoxGeometry(1, 1, 1), new MeshLambertMaterial({ color: '#7a4f2c' }), count)
  const canopyMat = new MeshLambertMaterial({ color: '#ffffff' })
  addSway(canopyMat, 0.07)
  const canopyA = new InstancedMesh(new BoxGeometry(1, 1, 1), canopyMat, count)
  const canopyB = new InstancedMesh(new BoxGeometry(1, 1, 1), canopyMat, count)
  const greens = ['#2f8f3a', '#3aa44a', '#4cb54f', '#2a7a34', '#5bc25a', '#3d9b47'].map((c) => new Color(c))
  const o = new Object3D()
  for (let i = 0; i < count; i++) {
    const a = rand() * Math.PI * 2
    const r = inner + Math.pow(rand(), 0.8) * (outer - inner)
    const x = Math.cos(a) * r
    const z = Math.sin(a) * r
    const s = 0.8 + rand() * 1.3
    const h = (3 + rand() * 3) * s
    o.position.set(x, h / 2, z)
    o.rotation.set(0, rand() * Math.PI, 0)
    o.scale.set(0.9 * s, h, 0.9 * s)
    o.updateMatrix()
    trunk.setMatrixAt(i, o.matrix)
    const w = (4.5 + rand() * 2.5) * s
    o.position.set(x, h + w * 0.35, z)
    o.scale.set(w, w * 0.8, w)
    o.updateMatrix()
    canopyA.setMatrixAt(i, o.matrix)
    const g = greens[Math.floor(rand() * greens.length)]
    canopyA.setColorAt(i, g)
    const w2 = w * (0.55 + rand() * 0.15)
    o.position.set(x + (rand() - 0.5) * w * 0.2, h + w * 0.8 + w2 * 0.3, z + (rand() - 0.5) * w * 0.2)
    o.rotation.y += 0.4
    o.scale.set(w2, w2 * 0.8, w2)
    o.updateMatrix()
    canopyB.setMatrixAt(i, o.matrix)
    canopyB.setColorAt(i, greens[(greens.indexOf(g) + 2) % greens.length])
  }
  for (const m of [trunk, canopyA, canopyB]) {
    m.castShadow = true
    m.receiveShadow = true
    root.add(m)
  }
}

function buildHills(root) {
  const { count, inner, outer, seed } = HUB.hills
  const rand = mulberry32(seed)
  const levels = 4
  const n = count * levels
  const mesh = new InstancedMesh(new BoxGeometry(1, 1, 1), new MeshLambertMaterial({ color: '#ffffff' }), n)
  const o = new Object3D()
  const tones = ['#4a9d4a', '#3f8c45', '#5aa853', '#6b8f5a'].map((c) => new Color(c))
  const rock = new Color('#8b8f97')
  let k = 0
  for (let i = 0; i < count; i++) {
    const a = (i / count) * Math.PI * 2 + rand() * 0.2
    const r = inner + rand() * (outer - inner)
    let w = 50 + rand() * 40
    let y = 0
    for (let l = 0; l < levels; l++) {
      const h = 10 + rand() * 14
      o.position.set(Math.cos(a) * r + (rand() - 0.5) * 8, y + h / 2, Math.sin(a) * r + (rand() - 0.5) * 8)
      o.rotation.set(0, a + rand() * 0.5, 0)
      o.scale.set(w, h, w * 0.8)
      o.updateMatrix()
      mesh.setMatrixAt(k, o.matrix)
      mesh.setColorAt(k, l === levels - 1 || rand() < 0.7 ? tones[Math.floor(rand() * tones.length)] : rock)
      k++
      y += h
      w *= 0.68
    }
  }
  mesh.count = k
  root.add(mesh)
}

function buildClouds(root) {
  const { count, height, radius, drift } = HUB.clouds
  const rand = mulberry32(5)
  const mat = new MeshLambertMaterial({ color: '#ffffff', emissive: '#dfeaff', emissiveIntensity: 0.55, fog: false })
  const geo = new BoxGeometry(1, 1, 1)
  const group = new Group()
  for (let i = 0; i < count; i++) {
    const cloud = new Group()
    const blocks = 4 + Math.floor(rand() * 4)
    const len = 26 + rand() * 30
    for (let b = 0; b < blocks; b++) {
      const t = b / (blocks - 1) - 0.5
      const s = (1 - Math.abs(t)) * (10 + rand() * 9)
      const m = new Mesh(geo, mat)
      m.scale.set(s * 1.3, s * 0.75, s)
      m.position.set(t * len, s * 0.3, (rand() - 0.5) * 8)
      cloud.add(m)
    }
    const a = rand() * Math.PI * 2
    const r = radius[0] + rand() * (radius[1] - radius[0])
    cloud.position.set(Math.cos(a) * r, height[0] + rand() * (height[1] - height[0]), Math.sin(a) * r)
    cloud.rotation.y = -a
    group.add(cloud)
  }
  const merged = bake(group) // every cloud in one draw call
  root.add(merged)
  return (dt) => {
    merged.rotation.y += (dt * drift) / 1000
  }
}

export function buildGround(scene) {
  const root = new Group()
  scene.add(root)

  const grass = paintGrass(512)
  const grassMat = new MeshStandardMaterial({
    map: toTexture(grass.color, { repeat: HUB.grassSize / 16, srgb: true }),
    bumpMap: toTexture(grass.height, { repeat: HUB.grassSize / 16 }),
    bumpScale: 0.6,
    roughness: 1,
  })
  const grassPlane = new Mesh(new PlaneGeometry(HUB.grassSize, HUB.grassSize), grassMat)
  grassPlane.rotation.x = -Math.PI / 2
  grassPlane.position.y = -0.02
  grassPlane.receiveShadow = true

  // Dirt clearing: CircleGeometry UVs span the disc once; repeat for ~12 m tiles.
  const R = HUB.groundRadius
  const dirtTex = toTexture(paintDirt(HUB.colors.dirt, HUB.colors.dirtDark), { repeat: (R * 2) / 12, srgb: true })
  const dirt = new Mesh(new CircleGeometry(R, 72), new MeshStandardMaterial({ map: dirtTex, roughness: 1 }))
  dirt.rotation.x = -Math.PI / 2
  dirt.position.y = 0.0
  dirt.receiveShadow = true
  // Soft grassy edge where the dirt meets the lawn.
  const edge = new Mesh(new RingGeometry(R - 1.5, R + 3, 72, 1), new MeshStandardMaterial({ color: '#6f8a3f', roughness: 1, transparent: true, opacity: 0.5, depthWrite: false }))
  edge.rotation.x = -Math.PI / 2
  edge.position.y = 0.005
  root.add(grassPlane, dirt, edge)

  buildForest(root)
  buildHills(root)
  const updateClouds = buildClouds(root)

  // Colliders: a slab under everything, and the fence ring.
  addFixed(RAPIER.ColliderDesc.cuboid(HUB.grassSize / 2, 1, HUB.grassSize / 2), { x: 0, y: -1, z: 0 }, null, { friction: 0.9 })
  const segs = 40
  const Rf = HUB.fenceRadius
  const len = ((2 * Math.PI * Rf) / segs) * 1.05
  for (let i = 0; i < segs; i++) {
    const a = (i / segs) * Math.PI * 2
    const yaw = -a + Math.PI / 2
    addFixed(
      RAPIER.ColliderDesc.cuboid(len / 2, 4, 0.5),
      { x: Math.cos(a) * Rf, y: 4, z: Math.sin(a) * Rf },
      { x: 0, y: Math.sin(yaw / 2), z: 0, w: Math.cos(yaw / 2) },
    )
  }

  return {
    update(dt, elapsed) {
      swayUniform.value = elapsed
      updateClouds(dt)
    },
  }
}
