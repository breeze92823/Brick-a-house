import {
  AdditiveBlending,
  BoxGeometry,
  CircleGeometry,
  ConeGeometry,
  CylinderGeometry,
  DoubleSide,
  Group,
  InstancedMesh,
  Mesh,
  Object3D,
  MeshBasicMaterial,
  MeshStandardMaterial,
  PlaneGeometry,
  RingGeometry,
  SphereGeometry,
} from 'three'
import { HUB, LANDMARKS, NEWS, WHEEL } from '../config.js'
import * as bloxity from '../bloxity.js'
import { put, solidBox, std } from '../propkit.js'
import { paintPlanks, toTexture } from '../textures.js'
import { cashHourActive, profile } from '../save.js'
import { falloff, sfx } from '../audio.js'
import { canvas, paintBanner, paintBoard, paintBricks, paintNews, paintWheel, paintWoodSign } from './paint.js'
import { bakeGroup, canvasBoard, canvasSprite, srgbTexture, yawToCenter } from './kit.js'

// The big set pieces: the prize wheel, the machines garage (dump truck on a
// turntable), the leaderboards, the title sign with a brick wall that builds
// itself, a tower crane swinging a pallet, the news board and the Cash Hour
// board. Static parts go in `statics` (baked into few draw calls by the hub);
// moving parts stay live.

const at = (x, z, yaw, lx, lz) => [x + lx * Math.cos(yaw) + lz * Math.sin(yaw), z - lx * Math.sin(yaw) + lz * Math.cos(yaw)]

function mat(color, extra) {
  return std(color, extra)
}

// Glowing mat on the ground that opens a window.
function zoneMat(parent, x, z, color, r = 1.8) {
  const m = new MeshBasicMaterial({ color, transparent: true, opacity: 0.5, blending: AdditiveBlending, depthWrite: false })
  const disc = new Mesh(new CircleGeometry(r, 40), m)
  disc.rotation.x = -Math.PI / 2
  disc.position.set(x, 0.045, z)
  const ringMat = new MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.8, blending: AdditiveBlending, depthWrite: false })
  const ring = new Mesh(new RingGeometry(r * 0.92, r * 1.03, 48), ringMat)
  ring.rotation.x = -Math.PI / 2
  ring.position.set(x, 0.055, z)
  parent.add(disc, ring)
  return { x, z, r, matMat: m, ringMat, ring }
}

// --- Prize wheel ----------------------------------------------------------------------
function buildWheel(root, statics, zones) {
  const { x, z } = LANDMARKS.wheel
  const yaw = yawToCenter(x, z)
  const g = new Group()
  g.position.set(x, 0, z)
  g.rotation.y = yaw
  statics.add(g)
  const live = new Group()
  live.position.copy(g.position)
  live.rotation.y = yaw
  root.add(live)

  const wood = mat(HUB.colors.wood, { roughness: 0.8 })
  const dark = mat(HUB.colors.woodDark)
  put(g, new BoxGeometry(0.6, 9, 0.6), wood, -4.2, 4.5, -0.6)
  put(g, new BoxGeometry(0.6, 9, 0.6), wood, 4.2, 4.5, -0.6)
  put(g, new BoxGeometry(9.4, 0.6, 0.7), dark, 0, 9, -0.6)
  put(g, new BoxGeometry(1.4, 0.4, 1.4), dark, -4.2, 0.2, -0.6)
  put(g, new BoxGeometry(1.4, 0.4, 1.4), dark, 4.2, 0.2, -0.6)
  put(g, new CylinderGeometry(0.25, 0.25, 1.2, 10).rotateX(Math.PI / 2), mat('#9aa3b5', { metalness: 0.6 }), 0, 4.8, -0.6)
  const sign = paintWoodSign('SPIN THE WHEEL!', '', { w: 1024, h: 200, title: '#ffe14d' })
  const signBoard = canvasBoard(sign.canvas, 7.6, 1.5, { lit: true, emissive: 0.4 })
  signBoard.position.set(0, 10, -0.2) // 5 cm proud of the crossbar's face (-0.25)
  g.add(signBoard)
  document.fonts?.load('700 96px Fredoka').then(() => {
    sign.draw()
    signBoard.refresh()
  })
  for (const [lx, lz] of [[-4.2, -0.6], [4.2, -0.6]]) {
    const [wx, wz] = at(x, z, yaw, lx, lz)
    solidBox(0.4, 4.5, 0.4, wx, 4.5, wz, yaw)
  }

  // The wheel itself (live).
  const R = 3.4
  const face = new Mesh(new CircleGeometry(R, 64), new MeshStandardMaterial({ map: srgbTexture(paintWheel(WHEEL.prizes)), roughness: 0.5, emissive: '#ffffff', emissiveIntensity: 0.15 }))
  face.material.emissiveMap = face.material.map
  const disc = new Group()
  disc.position.set(0, 4.8, 0.05)
  disc.add(face)
  const back = new Mesh(new CylinderGeometry(R + 0.05, R + 0.05, 0.3, 48).rotateX(Math.PI / 2), mat('#e8a400', { metalness: 0.3, roughness: 0.4 }))
  back.position.z = -0.17
  disc.add(back)
  live.add(disc)
  // Pointer at the top.
  const pointer = new Mesh(new ConeGeometry(0.45, 1.1, 3), mat('#ff2d4a', { roughness: 0.4 }))
  pointer.rotation.z = Math.PI
  pointer.position.set(0, 4.8 + R + 0.35, 0.4)
  live.add(pointer)
  // Glow behind (brighter while spinning).
  const haloMat = new MeshBasicMaterial({ color: '#ff7ad9', transparent: true, opacity: 0.25, blending: AdditiveBlending, depthWrite: false })
  const halo = new Mesh(new CircleGeometry(R + 1.1, 48), haloMat)
  halo.position.set(0, 4.8, -0.4)
  live.add(halo)

  const [zx, zz] = at(x, z, yaw, 0, 3.4)
  const zone = zoneMat(root, zx, zz, '#ff5fd0')
  zones.push({ id: 'wheel', ...zone })

  const step = (Math.PI * 2) / WHEEL.prizes.length
  let angle = 0
  let spin = null // { from, to, t, done }
  let lastSlice = 0
  let pointerKick = 0

  return {
    // Spins to prize index i; onDone runs when it stops.
    spinTo(i, onDone) {
      const offset = (Math.random() - 0.5) * step * 0.6
      const base = angle - (angle % (Math.PI * 2))
      const to = base + Math.PI * 2 * 6 + i * step + offset
      spin = { from: angle, to, t: 0, onDone }
    },
    get spinning() {
      return !!spin
    },
    update(dt, elapsed, listener) {
      if (spin) {
        spin.t = Math.min(1, spin.t + dt / WHEEL.spinSeconds)
        const e = 1 - Math.pow(1 - spin.t, 4) // ease out
        angle = spin.from + (spin.to - spin.from) * e
        if (spin.t >= 1) {
          const done = spin.onDone
          spin = null
          done?.()
        }
      } else {
        angle += dt * 0.12 // idle drift
      }
      disc.rotation.z = angle
      // A tick each time a slice edge passes the pointer, and the pointer flicks.
      const slice = Math.floor((angle + step / 2) / step)
      if (slice !== lastSlice) {
        lastSlice = slice
        if (spin) {
          const d = Math.hypot(listener.x - x, listener.z - z)
          sfx.wheelTick(Math.max(0.25, falloff(d)))
          pointerKick = 0.35
        }
      }
      pointerKick = Math.max(0, pointerKick - dt * 3)
      pointer.rotation.z = Math.PI + pointerKick
      haloMat.opacity = spin ? 0.45 + Math.sin(elapsed * 20) * 0.2 : 0.22 + Math.sin(elapsed * 2) * 0.06
    },
  }
}

// --- Dump truck model (garage turntable) ------------------------------------------------
function buildDumpTruck(color) {
  const g = new Group()
  const body = mat(color, { roughness: 0.4, metalness: 0.15 })
  const dark = mat('#2a2f3a')
  put(g, new BoxGeometry(2.6, 0.5, 6), dark, 0, 1, 0)
  put(g, new BoxGeometry(2.6, 1.9, 1.9), body, 0, 2.2, 2)
  put(g, new BoxGeometry(2.3, 0.8, 0.1), new MeshStandardMaterial({ color: '#1d3557', roughness: 0.1, metalness: 0.6 }), 0, 2.6, 2.96)
  put(g, new BoxGeometry(2.4, 0.3, 0.15), mat('#cfd6e0', { metalness: 0.6 }), 0, 1.5, 3.02)
  const lamp = new MeshStandardMaterial({ color: '#ffffff', emissive: '#fff2b0', emissiveIntensity: 1.2 })
  put(g, new BoxGeometry(0.4, 0.25, 0.1), lamp, -0.9, 1.9, 3.0, false)
  put(g, new BoxGeometry(0.4, 0.25, 0.1), lamp, 0.9, 1.9, 3.0, false)
  // Tipping bucket, hinged at its back edge.
  const hinge = new Group()
  hinge.position.set(0, 1.3, -2.9)
  put(hinge, new BoxGeometry(2.7, 0.2, 3.8), body, 0, 0.1, 1.9)
  put(hinge, new BoxGeometry(0.15, 1.3, 3.8), body, -1.3, 0.75, 1.9)
  put(hinge, new BoxGeometry(0.15, 1.3, 3.8), body, 1.3, 0.75, 1.9)
  put(hinge, new BoxGeometry(2.7, 1.3, 0.15), body, 0, 0.75, 3.75)
  put(hinge, new BoxGeometry(2.7, 1.1, 0.15), body, 0, 0.65, 0.05)
  const bricks = new MeshStandardMaterial({ map: toTexture(paintBricks('#c9553b', '#e9d8c4', 128, 4, 5), { srgb: true }), roughness: 0.9 })
  put(hinge, new BoxGeometry(2.4, 0.8, 3.4), bricks, 0, 0.6, 1.9)
  const wheel = new CylinderGeometry(0.7, 0.7, 0.6, 14).rotateZ(Math.PI / 2)
  const tyre = mat('#1a1c22', { roughness: 0.9 })
  for (const wz of [-2, -0.8, 2]) {
    put(g, wheel, tyre, -1.35, 0.7, wz)
    put(g, wheel, tyre, 1.35, 0.7, wz)
  }
  const chassis = bakeGroup(g)
  const bucket = bakeGroup(hinge)
  chassis.add(bucket)
  return { g: chassis, hinge: bucket }
}

function buildGarage(root, statics, zones) {
  const { x, z } = LANDMARKS.garage
  const yaw = yawToCenter(x, z)
  const g = new Group()
  g.position.set(x, 0, z)
  g.rotation.y = yaw
  statics.add(g)
  const live = new Group()
  live.position.copy(g.position)
  live.rotation.y = yaw
  root.add(live)

  const planks = new MeshStandardMaterial({ map: toTexture(paintPlanks(256, 6, 11).color, { repeat: 1, srgb: true }), color: '#e2a768', roughness: 0.85 })
  const trim = mat('#f4efe6')
  const W = 12
  const D = 10
  const H = 6
  put(g, new BoxGeometry(W, H, 0.4), planks, 0, H / 2, -D / 2)
  put(g, new BoxGeometry(0.4, H, D), planks, -W / 2, H / 2, 0)
  put(g, new BoxGeometry(0.4, H, D), planks, W / 2, H / 2, 0)
  put(g, new BoxGeometry(W - 0.02, 0.2, D - 0.02), mat('#8d8f96', { roughness: 0.95 }), 0, 0.1, 0) // 1 cm inside the walls, no shared faces
  // Front frame + gable.
  put(g, new BoxGeometry(1.6, H, 0.5), planks, -W / 2 + 0.8, H / 2, D / 2)
  put(g, new BoxGeometry(1.6, H, 0.5), planks, W / 2 - 0.8, H / 2, D / 2)
  put(g, new BoxGeometry(W, 1.2, 0.5), planks, 0, H - 0.6, D / 2)
  for (const s of [-1, 1]) {
    const roof = new Mesh(new BoxGeometry(W / 2 + 1.4, 0.35, D + 1.6), mat('#d63a2f', { roughness: 0.7 }))
    roof.position.set((s * W) / 4.4, H + 1.6, 0)
    roof.rotation.z = -s * 0.55
    roof.castShadow = true
    g.add(roof)
  }
  const tri = new Mesh(new ConeGeometry(W / 2 * 1.1, 3.4, 3, 1).rotateY(Math.PI / 6), planks)
  tri.scale.set(1, 1, 0.08)
  tri.position.set(0, H + 1.4, -D / 2)
  g.add(tri)
  put(g, new BoxGeometry(W + 0.2, 0.25, 0.56), trim, 0, H, D / 2 + 0.07) // back face 4 cm in front of the frame's (D/2 - 0.25)

  const sign = paintWoodSign('MACHINES', 'Unlock machines to build faster!', { w: 1024, h: 300, title: '#ffe14d', plank: '#3a2a6a' })
  const board = canvasBoard(sign.canvas, 7, 2.05, { lit: true, emissive: 0.5 })
  board.position.set(0, H + 1.6, D / 2 + 0.45)
  g.add(board)
  document.fonts?.load('700 96px Fredoka').then(() => {
    sign.draw()
    board.refresh()
  })

  // Turntable + truck (live).
  const table = new Mesh(new CylinderGeometry(4, 4.2, 0.3, 40), mat('#ffd21f', { roughness: 0.5, metalness: 0.2 }))
  table.position.set(0, 0.35, 0)
  table.receiveShadow = true
  live.add(table)
  const glowMat = new MeshBasicMaterial({ color: '#ffe680', transparent: true, opacity: 0.35, blending: AdditiveBlending, depthWrite: false })
  const glow = new Mesh(new RingGeometry(4.1, 4.6, 48), glowMat)
  glow.rotation.x = -Math.PI / 2
  glow.position.y = 0.21
  live.add(glow)
  const truck = buildDumpTruck('#ffd21f')
  truck.g.position.y = 0.5
  live.add(truck.g)

  for (const [lx, lz, hx, hz] of [[0, -D / 2, W / 2, 0.2], [-W / 2, 0, 0.2, D / 2], [W / 2, 0, 0.2, D / 2]]) {
    const [cx, cz] = at(x, z, yaw, lx, lz)
    solidBox(hx, H / 2, hz, cx, H / 2, cz, yaw)
  }
  const [tx, tz] = at(x, z, yaw, 0, 0)
  solidBox(3.2, 1.6, 3.2, tx, 1.6, tz, yaw)

  const [zx, zz] = at(x, z, yaw, 0, D / 2 + 3)
  zones.push({ id: 'machines', ...zoneMat(root, zx, zz, '#ffd23a') })

  return {
    update(dt, elapsed) {
      truck.g.rotation.y = elapsed * 0.35
      table.rotation.y = elapsed * 0.35
      // Bucket tips up, holds, and settles every 7 s.
      const t = (elapsed % 7) / 7
      const tip = t < 0.25 ? Math.sin((t / 0.25) * Math.PI * 0.5) : t < 0.45 ? 1 : t < 0.65 ? Math.cos(((t - 0.45) / 0.2) * Math.PI * 0.5) : 0
      truck.hinge.rotation.x = -tip * 0.75
      glowMat.opacity = 0.3 + Math.sin(elapsed * 2.5) * 0.12
    },
  }
}

// --- Leaderboards ------------------------------------------------------------------------
function fmtTime(s) {
  const h = Math.floor(s / 3600)
  const m = Math.floor((s % 3600) / 60)
  return h ? `${h}h ${m}m` : `${m}m ${Math.floor(s % 60)}s`
}

function buildLeaderboards(root, statics, zones, playerName) {
  const { x, z } = LANDMARKS.leaderboards
  const yaw = yawToCenter(x, z)
  const boards = [
    { id: 'playtime', title: 'MOST PLAYTIME', color: '#ff8a1f', value: () => fmtTime(profile.playtime), format: fmtTime },
    { id: 'fastest', title: 'FASTEST BUILD', color: '#2f9bff', value: () => (profile.bestBuild ? fmtTime(profile.bestBuild) : '--'), format: fmtTime },
    { id: 'wins', title: 'MOST WINS', color: '#38c75a', value: () => String(profile.wins), format: String },
  ]
  const frame = mat('#2c3346', { metalness: 0.4, roughness: 0.5 })
  const list = []
  boards.forEach((b, i) => {
    const lx = (i - 1) * 7.4
    const g = new Group()
    const [bx, bz] = at(x, z, yaw, lx, Math.abs(i - 1) * 1.6)
    g.position.set(bx, 0, bz)
    g.rotation.y = yaw - (i - 1) * 0.28
    statics.add(g)
    put(g, new BoxGeometry(0.35, 3, 0.35), frame, -2.6, 1.5, -0.2)
    put(g, new BoxGeometry(0.35, 3, 0.35), frame, 2.6, 1.5, -0.2)
    put(g, new BoxGeometry(6.6, 8.8, 0.3), frame, 0, 6.9, -0.25)
    const c = canvas(512, 680)
    const board = canvasBoard(c, 6.2, 8.24, { lit: true, emissive: 0.6 })
    board.position.set(0, 6.9, -0.08)
    const live = new Group()
    live.position.copy(g.position)
    live.rotation.copy(g.rotation)
    live.add(board)
    root.add(live)
    solidBox(3.3, 5.5, 0.3, bx, 5.5, bz, g.rotation.y)
    list.push({ ...b, c, board, last: '' })
  })
  // Bloxity's global top ten; just your own row without the SDK or before anyone has a score.
  const rowsOf = (b) => {
    const me = bloxity.authState.user?._id
    if (b.top?.length) return b.top.map((r) => ({ name: r.displayName || r.username || 'Player', value: b.format(r.score), me: !!me && r.userId === me }))
    return [{ name: playerName(), value: b.value(), me: true }]
  }
  const draw = () => {
    for (const b of list) {
      const rows = rowsOf(b)
      const key = JSON.stringify(rows)
      if (key === b.last) continue
      b.last = key
      paintBoard(b.c, b.title, b.color, rows)
      b.board.refresh()
    }
  }
  const fetchTop = () => {
    for (const b of list) bloxity.topScores(b.id).then((rows) => (b.top = rows))
  }
  let fetchIn = 5
  draw()
  document.fonts?.load('700 96px Fredoka').then(() => {
    for (const b of list) b.last = ''
    draw()
  })
  let timer = 0
  return {
    update(dt) {
      fetchIn -= dt
      if (fetchIn <= 0) {
        fetchIn = 60
        fetchTop()
      }
      timer -= dt
      if (timer <= 0) {
        timer = 1
        draw()
      }
    },
  }
}

// --- Title sign + self-building brick wall ----------------------------------------------
function buildTitle(root, statics, fx) {
  const { x, z } = LANDMARKS.titleSign
  const yaw = yawToCenter(x, z)
  const g = new Group()
  g.position.set(x, 0, z)
  g.rotation.y = yaw
  statics.add(g)
  const live = new Group()
  live.position.copy(g.position)
  live.rotation.y = yaw
  root.add(live)

  const post = mat(HUB.colors.woodDark)
  put(g, new BoxGeometry(0.5, 8, 0.5), post, -5.6, 4, -2)
  put(g, new BoxGeometry(0.5, 8, 0.5), post, 5.6, 4, -2)
  const sign = paintWoodSign('BRICK A HOUSE', 'Build dream houses, brick by brick!', { w: 1024, h: 300, title: '#ffd66b' })
  const board = canvasBoard(sign.canvas, 12, 3.5, { lit: true, emissive: 0.35 })
  board.position.set(0, 7.2, -1.7)
  g.add(board)
  document.fonts?.load('700 96px Fredoka').then(() => {
    sign.draw()
    board.refresh()
  })
  for (const lx of [-5.6, 5.6]) {
    const [px, pz] = at(x, z, yaw, lx, -2)
    solidBox(0.3, 4, 0.3, px, 4, pz, yaw)
  }

  // A low foundation and the wall that builds itself on it.
  put(g, new BoxGeometry(9.2, 0.3, 1.4), mat('#9a9ca3', { roughness: 0.95 }), 0, 0.15, 0)
  const [fx0, fz0] = at(x, z, yaw, 0, 0)
  solidBox(4.6, 0.6, 0.7, fx0, 0.6, fz0, yaw)
  const brickMat = new MeshStandardMaterial({ map: toTexture(paintBricks('#c9553b', '#c9553b', 64, 1, 9), { srgb: true }), roughness: 0.85 })
  const cols = 8
  const rows = 6
  // One instanced mesh for the whole wall; each brick is a plain record.
  const bricks = []
  for (let r = 0; r < rows; r++) {
    const off = r % 2 ? 0.58 : 0
    for (let c = 0; c < cols - (r % 2); c++) {
      bricks.push({ home: { x: -4.05 + c * 1.16 + off, y: 0.3 + 0.25 + r * 0.5 }, t: 0, visible: false, position: { x: 0, y: 0, z: 0 }, rot: 0, scale: 1 })
    }
  }
  const wall = new InstancedMesh(new BoxGeometry(1.1, 0.48, 0.9), brickMat, bricks.length)
  wall.castShadow = true
  wall.receiveShadow = true
  wall.frustumCulled = false
  live.add(wall)
  const dummy = new Object3D()
  const writeWall = () => {
    bricks.forEach((b, k) => {
      dummy.position.set(b.position.x, b.position.y, b.position.z)
      dummy.rotation.set(b.rot, 0, 0)
      dummy.scale.setScalar(b.visible ? b.scale : 0)
      dummy.updateMatrix()
      wall.setMatrixAt(k, dummy.matrix)
    })
    wall.instanceMatrix.needsUpdate = true
  }
  // Mortar trowel floating above the wall, "placing" each brick.
  const trowel = new Group()
  put(trowel, new BoxGeometry(0.7, 0.05, 0.45), mat('#cfd6e0', { metalness: 0.7, roughness: 0.3 }), 0, 0, 0)
  put(trowel, new CylinderGeometry(0.06, 0.06, 0.5, 8), mat('#b8763f'), 0, 0.28, -0.1)
  live.add(trowel)

  let i = 0
  let timer = 1
  let phase = 'build' // build -> hold -> fall
  const falling = []
  const [wx, wz] = [x, z]
  return {
    update(dt, elapsed, listener) {
      timer -= dt
      const d = Math.hypot(listener.x - wx, listener.z - wz)
      const vol = falloff(d)
      if (phase === 'build' && timer <= 0) {
        if (i < bricks.length) {
          const b = bricks[i++]
          b.visible = true
          b.t = 0
          b.position.x = b.home.x
          b.position.y = b.home.y + 2.2
          b.position.z = 0.4
          timer = 0.32
        } else {
          phase = 'hold'
          timer = 2.6
          if (vol > 0.05) fx.burst('sparkle', x, 3.2, z, { count: 18 })
        }
      } else if (phase === 'hold' && timer <= 0) {
        phase = 'fall'
        timer = 1.6
        sfx.crumble(vol)
        for (const b of bricks) {
          b.t = 1
          falling.push({ b, vx: (Math.random() - 0.5) * 3, vy: 2 + Math.random() * 3, vz: 1 + Math.random() * 2.5, spin: (Math.random() - 0.5) * 8 })
        }
        fx.burst('dust', x, 0.6, z, { count: 14, power: 2.5 })
      } else if (phase === 'fall') {
        for (const f of falling) {
          f.vy -= 18 * dt
          f.b.position.x += f.vx * dt
          f.b.position.y = Math.max(0.25, f.b.position.y + f.vy * dt)
          f.b.position.z += f.vz * dt
          f.b.rot += f.spin * dt
          f.b.scale = Math.max(0.001, timer / 1.6)
        }
        if (timer <= 0) {
          for (const f of falling) {
            f.b.visible = false
            f.b.rot = 0
            f.b.scale = 1
          }
          falling.length = 0
          phase = 'build'
          i = 0
          timer = 0.8
        }
      }
      // Bricks drop into place with a little bounce and a clack.
      for (let k = Math.max(0, i - 3); k < i && phase === 'build'; k++) {
        const b = bricks[k]
        if (b.t >= 1) continue
        b.t = Math.min(1, b.t + dt / 0.28)
        const t = b.t
        const h = b.home
        const fall = 1 - t * t
        b.position.x = h.x
        b.position.y = h.y + fall * 2.2 + (t > 0.85 ? Math.sin(((t - 0.85) / 0.15) * Math.PI) * 0.06 : 0)
        b.position.z = 0.4 * fall
        if (t >= 1) {
          b.position.y = h.y
          b.position.z = 0
          sfx.brick(vol)
          if (vol > 0.1) fx.burst('dust', ...at(x, z, yaw, h.x, 0.5).flatMap((v, j) => (j === 0 ? [v, h.y - 0.2] : [v])), { count: 3, power: 0.6 })
        }
      }
      writeWall()
      const target = bricks[Math.min(i, bricks.length - 1)]?.home
      if (target) {
        trowel.position.x += (target.x - trowel.position.x) * Math.min(1, dt * 8)
        trowel.position.y = target.y + 1.3 + Math.sin(elapsed * 6) * 0.12
        trowel.position.z = 0.4
        trowel.rotation.z = Math.sin(elapsed * 9) * 0.25
      }
      trowel.visible = phase !== 'fall'
    },
  }
}

// --- Tower crane ---------------------------------------------------------------------------
function latticeTexture() {
  const c = canvas(64, 64)
  const ctx = c.getContext('2d')
  ctx.strokeStyle = '#ffffff'
  ctx.lineWidth = 7
  ctx.strokeRect(3, 3, 58, 58)
  ctx.lineWidth = 5
  ctx.beginPath()
  ctx.moveTo(3, 3)
  ctx.lineTo(61, 61)
  ctx.stroke()
  const t = srgbTexture(c)
  t.wrapS = t.wrapT = 1000
  return t
}

function buildCrane(root, statics) {
  const { x, z, height: H, jib: J } = LANDMARKS.crane
  const tex = latticeTexture()
  const yellow = new MeshStandardMaterial({ color: '#ffc21f', map: tex, alphaTest: 0.5, side: DoubleSide, roughness: 0.6 })
  const mastTex = tex.clone()
  mastTex.repeat.set(1, H / 2)
  const mastMat = yellow.clone()
  mastMat.map = mastTex
  const mast = new Mesh(new BoxGeometry(2, H, 2), mastMat)
  mast.position.set(x, H / 2, z)
  statics.add(mast)
  put(statics, new BoxGeometry(4, 1, 4), mat('#9a9ca3'), x, 0.5, z)
  solidBox(1.2, H / 2, 1.2, x, H / 2, z)

  const top = new Group()
  top.position.set(x, H, z)
  root.add(top)
  const topParts = new Group()
  const jibTex = tex.clone()
  jibTex.repeat.set(J / 1.5, 1)
  const jibMat = yellow.clone()
  jibMat.map = jibTex
  const jib = new Mesh(new BoxGeometry(J, 1.5, 1.5), jibMat)
  jib.position.set(J / 2 - 1, 0.75, 0)
  topParts.add(jib)
  const counter = new Mesh(new BoxGeometry(8, 1.2, 1.5), jibMat)
  counter.position.set(-5, 0.6, 0)
  topParts.add(counter)
  put(topParts, new BoxGeometry(2.4, 2, 2), mat('#8d8f96'), -7.6, -0.4, 0)
  put(topParts, new BoxGeometry(1.8, 1.8, 1.8), mat('#ffc21f'), 0.2, -0.8, 1.6)
  put(topParts, new BoxGeometry(1.5, 1, 0.05), new MeshStandardMaterial({ color: '#1d3557', roughness: 0.1, metalness: 0.6 }), 0.2, -0.6, 2.52)
  const peak = new Mesh(new ConeGeometry(1.1, 4, 4), mastMat)
  peak.position.set(0, 3, 0)
  topParts.add(peak)
  const beacon = new MeshBasicMaterial({ color: '#ff2020' })
  put(topParts, new SphereGeometry(0.25, 8, 6), beacon, 0, 5.1, 0, false)
  top.add(bakeGroup(topParts))
  // Trolley, cable and hook with a pallet of bricks.
  const trolley = new Group()
  top.add(trolley)
  put(trolley, new BoxGeometry(1.4, 0.5, 1.8), mat('#2c3346'), 0, -0.1, 0)
  const cable = new Mesh(new CylinderGeometry(0.04, 0.04, 1, 4), mat('#222222'))
  trolley.add(cable)
  let hook = new Group()
  put(hook, new BoxGeometry(0.6, 0.5, 0.6), mat('#ffc21f'), 0, 0.25, 0)
  put(hook, new BoxGeometry(2.2, 0.2, 2.2), mat('#a8773f'), 0, -1.2, 0)
  put(hook, new BoxGeometry(2, 1.2, 2), new MeshStandardMaterial({ map: toTexture(paintBricks('#c9553b', '#e9d8c4', 128, 4, 13), { srgb: true }), roughness: 0.9 }), 0, -0.5, 0)
  for (const [cx, cz] of [[-0.9, -0.9], [0.9, -0.9], [-0.9, 0.9], [0.9, 0.9]]) {
    const s = new Mesh(new CylinderGeometry(0.02, 0.02, 1.4, 3), mat('#222222'))
    s.position.set(cx * 0.4, 0.3 - 0.5, cz * 0.4)
    s.rotation.set(cz * 0.35, 0, -cx * 0.35)
    hook.add(s)
  }
  hook = bakeGroup(hook)
  trolley.add(hook)

  return {
    update(dt, elapsed) {
      top.rotation.y = Math.sin(elapsed * 0.09) * 1.3 + 0.6
      const reach = 6 + (Math.sin(elapsed * 0.23) * 0.5 + 0.5) * (J - 9)
      trolley.position.set(reach, -0.1, 0)
      const drop = 8 + (Math.sin(elapsed * 0.31) * 0.5 + 0.5) * (H - 16)
      hook.position.y = -drop
      hook.rotation.y = Math.sin(elapsed * 0.4) * 0.3
      hook.rotation.z = Math.sin(elapsed * 1.1) * 0.03
      cable.scale.y = drop
      cable.position.y = -drop / 2
      beacon.color.set(Math.floor(elapsed * 1.5) % 2 ? '#ff2020' : '#400808')
    },
  }
}

// --- News + Cash Hour boards -----------------------------------------------------------------
function buildNews(root, statics, zones) {
  const { x, z } = LANDMARKS.news
  const yaw = yawToCenter(x, z)
  const g = new Group()
  g.position.set(x, 0, z)
  g.rotation.y = yaw
  statics.add(g)
  const post = mat(HUB.colors.woodDark)
  put(g, new BoxGeometry(0.4, 3, 0.4), post, -3.4, 1.5, -0.2)
  put(g, new BoxGeometry(0.4, 3, 0.4), post, 3.4, 1.5, -0.2)
  put(g, new BoxGeometry(7.6, 5.4, 0.3), post, 0, 5.4, -0.25)
  const news = paintNews(NEWS)
  const board = canvasBoard(news.canvas, 7.2, 4.8, { lit: true, emissive: 0.3 })
  board.position.set(0, 5.4, -0.08)
  g.add(board)
  const head = paintWoodSign('NEWS', '', { w: 512, h: 160, title: '#ffe14d' })
  const headBoard = canvasBoard(head.canvas, 3.2, 1, { lit: true, emissive: 0.4 })
  headBoard.position.set(0, 8.6, -0.1)
  g.add(headBoard)
  document.fonts?.load('700 96px Fredoka').then(() => {
    news.draw()
    board.refresh()
    head.draw()
    headBoard.refresh()
  })
  const [cx, cz] = at(x, z, yaw, 0, -0.25)
  solidBox(3.8, 4, 0.3, cx, 4, cz, yaw)
  const [zx, zz] = at(x, z, yaw, 0, 3)
  zones.push({ id: 'news', ...zoneMat(root, zx, zz, '#7fd8ff', 1.6) })
}

function buildCashHour(root, statics, fx) {
  const { x, z } = LANDMARKS.cashHour
  const yaw = yawToCenter(x, z)
  const g = new Group()
  g.position.set(x, 0, z)
  g.rotation.y = yaw
  statics.add(g)
  const post = mat(HUB.colors.woodDark)
  put(g, new BoxGeometry(0.5, 5, 0.5), post, -4.2, 2.5, -0.3)
  put(g, new BoxGeometry(0.5, 5, 0.5), post, 4.2, 2.5, -0.3)
  const sign = paintWoodSign('x2 CASH HOUR', 'First 15 minutes of every hour', { w: 1024, h: 340, title: '#5bff6a', plank: '#5a3418' })
  const board = canvasBoard(sign.canvas, 9.4, 3.1, { lit: true, emissive: 0.45 })
  board.position.set(0, 5.6, -0.1)
  g.add(board)
  put(g, new BoxGeometry(9.8, 3.4, 0.25), post, 0, 5.6, -0.3)
  document.fonts?.load('700 96px Fredoka').then(() => {
    sign.draw()
    board.refresh()
  })
  const [cx, cz] = at(x, z, yaw, 0, -0.3)
  solidBox(4.6, 3.6, 0.3, cx, 3.6, cz, yaw)

  const timerCanvas = canvas(512, 96)
  const timer = canvasSprite(timerCanvas, 1.4)
  const [tx, tz] = at(x, z, yaw, 0, 0.3)
  timer.position.set(tx, 8.3, tz)
  root.add(timer)
  // Coin-coloured light sweeping the board while active.
  let last = ''
  let sparkle = 0
  return {
    update(dt, elapsed) {
      const now = new Date()
      const active = cashHourActive(now)
      const mins = active ? 14 - now.getMinutes() : 59 - now.getMinutes()
      const secs = 59 - now.getSeconds()
      const text = active ? `ACTIVE! ${mins}:${String(secs).padStart(2, '0')} LEFT` : `STARTS IN ${mins}:${String(secs).padStart(2, '0')}`
      if (text !== last) {
        last = text
        paintBanner(timerCanvas, text, active ? '#7dff8a' : '#ffd23a', '#10203a')
        timer.refresh()
      }
      timer.position.y = 8.3 + Math.sin(elapsed * 2) * 0.12
      if (active) {
        sparkle -= dt
        if (sparkle <= 0) {
          sparkle = 0.25
          const [sx, sz] = at(x, z, yaw, (Math.random() - 0.5) * 9, 0.4)
          fx.burst('sparkle', sx, 7.2, sz, { count: 2, color: '#ffe066' })
        }
      }
    },
  }
}

export function buildLandmarks(scene, statics, fx, playerName) {
  const root = new Group()
  scene.add(root)
  const zones = []
  const wheel = buildWheel(root, statics, zones)
  const garage = buildGarage(root, statics, zones)
  const boards = buildLeaderboards(root, statics, zones, playerName)
  const title = buildTitle(root, statics, fx)
  const crane = buildCrane(root, statics)
  buildNews(root, statics, zones)
  const cash = buildCashHour(root, statics, fx)
  return {
    zones,
    wheel,
    garage,
    update(dt, elapsed, listener) {
      wheel.update(dt, elapsed, listener)
      garage.update(dt, elapsed)
      boards.update(dt)
      title.update(dt, elapsed, listener)
      crane.update(dt, elapsed)
      cash.update(dt, elapsed)
    },
  }
}
