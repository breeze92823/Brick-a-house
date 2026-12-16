import {
  AdditiveBlending,
  BoxGeometry,
  CircleGeometry,
  ConeGeometry,
  CylinderGeometry,
  Group,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  RingGeometry,
  SphereGeometry,
  TorusGeometry,
} from 'three'
import { EGGS, HUB, STALLS } from '../config.js'
import { put, solidBox, std } from '../propkit.js'
import { paintPlanks, toTexture } from '../textures.js'
import { canvas, paintStripes } from './paint.js'
import { bakeGroup, canvasBoard, yawToCenter } from './kit.js'

// Market stalls round the plaza: a wooden booth with a striped awning, a lit
// sign ringed with chasing bulbs, wares bobbing on the counter and a glowing
// mat in front. Each returns a zone; walking onto the mat opens its window.

function paintStallSign(title, color) {
  const c = canvas(640, 180)
  const draw = () => {
    const ctx = c.getContext('2d')
    ctx.clearRect(0, 0, c.width, c.height)
    const g = ctx.createLinearGradient(0, 0, 0, c.height)
    g.addColorStop(0, color)
    g.addColorStop(1, '#1a2340')
    ctx.fillStyle = g
    ctx.beginPath()
    ctx.roundRect(6, 6, c.width - 12, c.height - 12, 40)
    ctx.fill()
    ctx.lineWidth = 10
    ctx.strokeStyle = '#ffffff'
    ctx.stroke()
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    ctx.font = '700 104px Fredoka, "Arial Black", sans-serif'
    ctx.lineJoin = 'round'
    ctx.lineWidth = 18
    ctx.strokeStyle = '#10203a'
    ctx.strokeText(title, c.width / 2, c.height / 2 + 6)
    ctx.fillStyle = '#ffffff'
    ctx.fillText(title, c.width / 2, c.height / 2 + 6)
  }
  draw()
  document.fonts?.load('700 96px Fredoka').then(draw).catch(() => {})
  return c
}

function addWares(group, kind, bobbers) {
  const spots = [-2, -0.7, 0.7, 2]
  spots.forEach((sx, i) => {
    let m
    if (kind === 'eggs') {
      const egg = i % 2 ? EGGS.golden : EGGS.brick
      m = new Mesh(new SphereGeometry(0.32, 16, 12), std(egg.color, { roughness: 0.35, metalness: i % 2 ? 0.4 : 0 }))
      m.scale.y = 1.3
    } else if (kind === 'gifts') {
      m = new Group()
      const col = ['#ff4d5e', '#2fc6ff', '#ffd23a', '#38e06a'][i]
      put(m, new BoxGeometry(0.55, 0.5, 0.55), std(col), 0, 0, 0)
      put(m, new BoxGeometry(0.58, 0.52, 0.12), std('#ffffff'), 0, 0, 0)
      put(m, new BoxGeometry(0.12, 0.52, 0.58), std('#ffffff'), 0, 0, 0)
      put(m, new TorusGeometry(0.12, 0.04, 6, 12), std('#ffffff'), 0, 0.3, 0)
    } else if (kind === 'gears') {
      m = new Mesh(new TorusGeometry(0.28, 0.1, 6, 8), std(['#2fc6ff', '#ffd23a', '#38e06a', '#ff8a1f'][i], { metalness: 0.5, roughness: 0.3 }))
    } else {
      // Hard hats.
      m = new Group()
      const col = ['#ffd21f', '#ff8a1f', '#ffffff', '#2f7fff'][i]
      const dome = new Mesh(new SphereGeometry(0.3, 14, 8, 0, Math.PI * 2, 0, Math.PI / 2), std(col, { roughness: 0.4 }))
      m.add(dome)
      put(m, new CylinderGeometry(0.42, 0.42, 0.05, 16), std(col, { roughness: 0.4 }), 0, 0, 0)
    }
    if (m.isGroup) m = bakeGroup(m)
    m.position.set(sx, 1.55, 1.25)
    m.castShadow = true
    group.add(m)
    bobbers.push({ m, base: 1.55, ph: i * 1.3 })
  })
}

export function buildStalls(scene, statics) {
  const root = new Group()
  scene.add(root)
  const planks = toTexture(paintPlanks(256, 6, 4).color, { repeat: 1, srgb: true })
  const wood = new MeshStandardMaterial({ map: planks, color: '#e0b080', roughness: 0.85 })
  const woodDark = std(HUB.colors.woodDark, { roughness: 0.85 })
  const zones = []
  const bobbers = []
  const bulbSets = []
  const mats = []

  for (const s of STALLS) {
    const g = new Group()
    g.position.set(s.x, 0, s.z)
    const yaw = yawToCenter(s.x, s.z)
    g.rotation.y = yaw
    root.add(g)
    const gs = new Group() // static parts, baked by the hub
    gs.position.copy(g.position)
    gs.rotation.y = yaw
    statics.add(gs)

    put(gs, new BoxGeometry(7.4, 0.25, 4.2), woodDark, 0, 0.125, 0)
    put(gs, new BoxGeometry(7.2, 3.6, 0.3), wood, 0, 2, -1.9)
    put(gs, new BoxGeometry(0.3, 3.6, 3.8), wood, -3.45, 2, 0)
    put(gs, new BoxGeometry(0.3, 3.6, 3.8), wood, 3.45, 2, 0)
    for (const px of [-3.45, 3.45]) put(gs, new BoxGeometry(0.35, 4.2, 0.35), woodDark, px, 2.1, 1.9)

    // Warm glow inside the booth.
    const glowMat = new MeshBasicMaterial({ color: '#ffb84a', transparent: true, opacity: 0.35, blending: AdditiveBlending, depthWrite: false })
    const glowPanel = new Mesh(new BoxGeometry(6.6, 2.6, 0.05), glowMat)
    glowPanel.position.set(0, 2.2, -1.7)
    g.add(glowPanel)
    mats.push(glowMat)

    // Counter with a striped front.
    const stripe = toTexture(paintStripes(s.sign, '#ffffff'), { repeat: 1, srgb: true })
    stripe.repeat.set(3, 1)
    put(gs, new BoxGeometry(6.6, 1.2, 0.9), wood, 0, 0.85, 1.25)
    put(gs, new BoxGeometry(6.7, 0.12, 1.1), woodDark, 0, 1.5, 1.25)
    const front = new Mesh(new BoxGeometry(6.62, 0.9, 0.02), new MeshStandardMaterial({ map: stripe, roughness: 0.8 }))
    front.position.set(0, 0.8, 1.71)
    gs.add(front)

    // Awning: a slanted striped roof with a scalloped fringe.
    const awningTex = toTexture(paintStripes(s.roof, '#ffffff', 128, 32, 10), { repeat: 1, srgb: true })
    const awningMat = new MeshStandardMaterial({ map: awningTex, roughness: 0.8 })
    const awning = new Mesh(new BoxGeometry(7.8, 0.15, 4.8), awningMat)
    awning.position.set(0, 4.35, 0.6)
    awning.rotation.x = 0.28
    awning.castShadow = true
    gs.add(awning)
    const fringeMat = std(s.roof, { roughness: 0.8 })
    for (let i = 0; i < 10; i++) {
      const cone = new Mesh(new ConeGeometry(0.39, 0.45, 3), i % 2 ? std('#ffffff') : fringeMat)
      cone.rotation.x = Math.PI
      cone.position.set(-3.5 + i * 0.78, 3.47, 2.95)
      gs.add(cone)
    }

    // Sign with chasing bulbs.
    const sign = canvasBoard(paintStallSign(s.title, s.sign), 5.4, 1.52, { lit: true, emissive: 0.7 })
    sign.position.set(0, 5.75, 1.6)
    sign.rotation.x = -0.12
    gs.add(sign)
    const bulbA = new MeshStandardMaterial({ color: '#fff7d0', emissive: '#ffd36a', emissiveIntensity: 1 })
    const bulbB = new MeshStandardMaterial({ color: '#fff7d1', emissive: '#ffd36b', emissiveIntensity: 0.1 }) // differs from A so baking keeps them apart
    const bulb = new SphereGeometry(0.09, 8, 6)
    let k = 0
    for (let i = 0; i <= 12; i++) {
      for (const [y, z] of [[6.55, 1.5], [4.95, 1.7]]) {
        const m = new Mesh(bulb, k++ % 2 ? bulbA : bulbB)
        m.position.set(-2.75 + (i * 5.5) / 12, y, z)
        gs.add(m)
      }
    }
    bulbSets.push([bulbA, bulbB])

    addWares(g, s.props, bobbers)

    // Glowing mat in front: the trigger.
    const matMat = new MeshBasicMaterial({ color: '#ffd23a', transparent: true, opacity: 0.5, blending: AdditiveBlending, depthWrite: false })
    const mat = new Mesh(new CircleGeometry(1.9, 40), matMat)
    mat.rotation.x = -Math.PI / 2
    mat.position.set(0, 0.04, 4.3)
    g.add(mat)
    const ringMat = new MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.8, blending: AdditiveBlending, depthWrite: false })
    const ring = new Mesh(new RingGeometry(1.75, 1.95, 48), ringMat)
    ring.rotation.x = -Math.PI / 2
    ring.position.set(0, 0.05, 4.3)
    g.add(ring)

    // Colliders (back wall, sides, counter) turned with the stall.
    const c = Math.cos(yaw)
    const sn = Math.sin(yaw)
    const at = (lx, lz) => [s.x + lx * c + lz * sn, s.z - lx * sn + lz * c]
    const [bx, bz] = at(0, -1.9)
    solidBox(3.6, 2, 0.2, bx, 2, bz, yaw)
    const [lx, lz] = at(-3.45, 0)
    solidBox(0.2, 2, 1.95, lx, 2, lz, yaw)
    const [rx, rz] = at(3.45, 0)
    solidBox(0.2, 2, 1.95, rx, 2, rz, yaw)
    const [cx, cz] = at(0, 1.25)
    solidBox(3.3, 0.75, 0.45, cx, 0.75, cz, yaw)

    const [zx, zz] = at(0, 4.3)
    zones.push({ id: s.id, x: zx, z: zz, r: 1.9, matMat, ringMat, ring })
  }

  return {
    zones,
    update(dt, elapsed) {
      for (const b of bobbers) {
        b.m.position.y = b.base + Math.abs(Math.sin(elapsed * 2 + b.ph)) * 0.25
        b.m.rotation.y = elapsed * 1.2 + b.ph
      }
      // Chasing bulbs: the two sets swap every 0.35 s.
      const on = Math.floor(elapsed / 0.35) % 2
      for (const [a, b] of bulbSets) {
        a.emissiveIntensity = on ? 1.4 : 0.15
        b.emissiveIntensity = on ? 0.15 : 1.4
      }
      for (const m of mats) m.opacity = 0.3 + Math.sin(elapsed * 1.5) * 0.06
    },
  }
}
