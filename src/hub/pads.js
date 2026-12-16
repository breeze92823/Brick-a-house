import {
  AdditiveBlending,
  BoxGeometry,
  CylinderGeometry,
  DoubleSide,
  EdgesGeometry,
  Group,
  LineBasicMaterial,
  LineSegments,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  PlaneGeometry,
} from 'three'
import { BUILD_PADS, HUB } from '../config.js'
import { put, solidBox, std } from '../propkit.js'
import { paintFade, toTexture } from '../textures.js'
import { profile } from '../save.js'
import { sfx } from '../audio.js'
import { canvas, paintBanner, paintBricks, paintPadBoard } from './paint.js'
import { bakeGroup, canvasBoard, canvasSprite, paintBubble } from './kit.js'

// The build pads along the north edge. Each is a glowing open-fronted box in
// front of a delivery truck loaded with bricks, with a billboard of the house
// above. Standing on a pad joins it and starts a countdown; stepping off
// leaves. Locked pads (not enough Wins) glow red.

const fadeTex = toTexture(paintFade('#ffffff'), { srgb: true })
fadeTex.repeat.set(1, 1)

function buildTruck(parent, x, z, cabColor) {
  const g = new Group()
  g.position.set(x, 0, z)
  parent.add(g)
  const white = std('#f2f4f7', { roughness: 0.5 })
  const dark = std('#2a2f3a', { roughness: 0.7 })
  const L = 10
  const W = 5.4
  const H = 4.6
  // Trailer, open at the back (+Z, facing the pad).
  put(g, new BoxGeometry(W, 0.3, L), dark, 0, 1.25, -L / 2)
  put(g, new BoxGeometry(0.2, H, L), white, -W / 2, 1.4 + H / 2, -L / 2)
  put(g, new BoxGeometry(0.2, H, L), white, W / 2, 1.4 + H / 2, -L / 2)
  put(g, new BoxGeometry(W, 0.2, L), white, 0, 1.4 + H, -L / 2)
  put(g, new BoxGeometry(W, H, 0.2), white, 0, 1.4 + H / 2, -L)
  // Stripe and tail lights.
  const stripe = std(cabColor, { roughness: 0.5 })
  put(g, new BoxGeometry(0.05, 0.5, L - 0.4), stripe, -W / 2 - 0.12, 2.2, -L / 2)
  put(g, new BoxGeometry(0.05, 0.5, L - 0.4), stripe, W / 2 + 0.12, 2.2, -L / 2)
  const red = new MeshStandardMaterial({ color: '#ff2a2a', emissive: '#ff2a2a', emissiveIntensity: 1.2 })
  put(g, new BoxGeometry(0.4, 0.3, 0.1), red, -W / 2 + 0.3, 1.2, 0.05, false)
  put(g, new BoxGeometry(0.4, 0.3, 0.1), red, W / 2 - 0.3, 1.2, 0.05, false)
  // Brick pallets inside.
  const brickMat = new MeshStandardMaterial({ map: toTexture(paintBricks('#c9553b', '#e9d8c4', 128, 4, 7), { repeat: 1, srgb: true }), roughness: 0.9 })
  const pallet = std('#a8773f')
  for (let i = 0; i < 3; i++) {
    for (const sx of [-1.3, 1.3]) {
      put(g, new BoxGeometry(2, 0.2, 1.8), pallet, sx, 1.5, -1.6 - i * 2.6)
      put(g, new BoxGeometry(1.8, 1 + ((i + (sx > 0)) % 2) * 0.6, 1.6), brickMat, sx, 2.1 + ((i + (sx > 0)) % 2) * 0.3, -1.6 - i * 2.6)
    }
  }
  // Cab.
  const cab = std(cabColor, { roughness: 0.4, metalness: 0.1 })
  put(g, new BoxGeometry(W - 0.2, 3.4, 3), cab, 0, 2.6, -L - 1.7)
  const glass = new MeshStandardMaterial({ color: '#1d3557', roughness: 0.1, metalness: 0.6 })
  put(g, new BoxGeometry(W - 0.6, 1.3, 0.1), glass, 0, 3.4, -L - 3.22)
  // Wheels.
  const wheel = new CylinderGeometry(0.75, 0.75, 0.6, 14)
  wheel.rotateZ(Math.PI / 2)
  const tyre = std('#1a1c22', { roughness: 0.9 })
  for (const wz of [-1.2, -3, -L - 2]) {
    put(g, wheel, tyre, -W / 2 + 0.1, 0.75, wz)
    put(g, wheel, tyre, W / 2 - 0.1, 0.75, wz)
  }
  solidBox(W / 2, 3.2, (L + 3.4) / 2, x, 3.2, z - (L + 3.4) / 2)
  return g
}

export function buildPads(scene, statics, fx) {
  const root = new Group()
  scene.add(root)
  const S = BUILD_PADS.size
  const z = BUILD_PADS.z
  const pads = []

  for (const house of BUILD_PADS.list) {
    const x = house.x
    // Base: a low dark slab with a glowing top.
    put(statics, new BoxGeometry(S + 0.6, 0.22, S + 0.6), std('#283044', { roughness: 0.6 }), x, 0.11, z)
    solidBox((S + 0.6) / 2, 0.11, (S + 0.6) / 2, x, 0.11, z)
    const floorMat = new MeshBasicMaterial({ color: HUB.colors.padOpen, transparent: true, opacity: 0.55, blending: AdditiveBlending, depthWrite: false })
    const floor = new Mesh(new PlaneGeometry(S, S), floorMat)
    floor.rotation.x = -Math.PI / 2
    floor.position.set(x, 0.24, z)
    root.add(floor)
    // Glow walls (left, right, back) fading upward.
    const wallMat = new MeshBasicMaterial({ color: HUB.colors.padOpen, map: fadeTex, transparent: true, opacity: 0.7, blending: AdditiveBlending, depthWrite: false, side: DoubleSide })
    const wallGeo = new PlaneGeometry(S, 3.2)
    const walls = new Group()
    for (const [wx, wz, ry] of [[-S / 2, 0, Math.PI / 2], [S / 2, 0, Math.PI / 2], [0, -S / 2, 0]]) {
      const w = new Mesh(wallGeo, wallMat)
      w.position.set(x + wx, 1.84, z + wz)
      w.rotation.y = ry
      walls.add(w)
    }
    root.add(bakeGroup(walls, false))
    // Neon outline.
    const edgeMat = new LineBasicMaterial({ color: HUB.colors.padOpen })
    const edges = new LineSegments(new EdgesGeometry(new BoxGeometry(S, 0.02, S)), edgeMat)
    edges.position.set(x, 0.26, z)
    root.add(edges)

    buildTruck(statics, x, z - S / 2 - 1.2, house.roof)

    // Billboard over the truck, on two posts.
    const boardCanvas = canvas(512, 470)
    const board = canvasBoard(boardCanvas, 6.4, 5.88, { lit: true, emissive: 0.55 })
    board.position.set(x, 10.2, z - S / 2 - 1.0)
    root.add(board)
    const post = std('#3a4256', { metalness: 0.4, roughness: 0.5 })
    // Posts stand on the trailer roof (5.9-6.1 m), their feet inside it, not flush with its underside.
    put(statics, new BoxGeometry(0.25, 1.9, 0.25), post, x - 2.4, 6.95, z - S / 2 - 1.3)
    put(statics, new BoxGeometry(0.25, 1.9, 0.25), post, x + 2.4, 6.95, z - S / 2 - 1.3)
    put(statics, new BoxGeometry(6.8, 6.2, 0.2), post, x, 10.2, z - S / 2 - 1.15)

    // PLAY bubble + status text above the pad.
    const bubble = canvasSprite(paintBubble('PLAY').canvas, 1.9)
    bubble.position.set(x, 5.2, z)
    root.add(bubble)
    const textCanvas = canvas(512, 96)
    const text = canvasSprite(textCanvas, 0.85)
    text.position.set(x, 3.6, z)
    root.add(text)

    pads.push({ house, x, z, floorMat, wallMat, edgeMat, board, boardCanvas, bubble, text, textCanvas, state: '', countdown: 0, lastTick: 0, phase: Math.random() * 6 })
  }

  let joined = null
  let onStart = () => {}

  function locked(p) {
    return profile.wins < p.house.needWins
  }

  function setState(p, state) {
    if (p.state === state && state !== 'joined') return
    const prev = p.state
    p.state = state
    const color = state === 'locked' ? HUB.colors.padLocked : state === 'joined' ? HUB.colors.padJoined : HUB.colors.padOpen
    p.floorMat.color.set(color)
    p.wallMat.color.set(color)
    p.edgeMat.color.set(color)
    const n = state === 'joined' ? 1 : 0
    const status = state === 'locked' ? `NEED ${p.house.needWins} WINS` : state === 'joined' ? `STARTING IN ${Math.ceil(p.countdown)}` : 'OPEN'
    paintPadBoard(p.boardCanvas, p.house, { status, color, players: `${n}/${p.house.max} builders` })
    p.board.refresh()
    const label = state === 'locked' ? `\u{1F512} ${p.house.needWins} Wins` : state === 'joined' ? `Starting in ${Math.ceil(p.countdown)}...` : 'Touch to join!'
    paintBanner(p.textCanvas, label, state === 'locked' ? '#ff8a8a' : state === 'joined' ? '#8dff9a' : '#ffffff', '#10203a')
    p.text.refresh()
    if (prev && prev !== state && state === 'open') fx.burst('rise', p.x, 0.3, p.z, { count: 16, power: 3, color: '#7fd8ff' })
  }

  for (const p of pads) setState(p, locked(p) ? 'locked' : 'open')

  const inside = (p, pos) => Math.abs(pos.x - p.x) < S / 2 && Math.abs(pos.z - p.z) < S / 2 && pos.y < 2.5

  return {
    pads,
    onStart(fn) {
      onStart = fn
    },
    // Centre of the first pad the player may join (the HUD PLAY button goes here).
    firstOpen: () => pads.find((p) => !locked(p)),
    refreshLocks() {
      for (const p of pads) if (p !== joined) setState(p, locked(p) ? 'locked' : 'open')
    },
    update(dt, elapsed, pos, ui) {
      for (const p of pads) {
        const isIn = inside(p, pos)
        if (isIn && joined !== p) {
          if (locked(p)) {
            if (!p.warned) {
              p.warned = true
              sfx.error()
              ui.toast(`${p.house.name} needs ${p.house.needWins} Wins`, 'bad')
            }
          } else {
            joined = p
            p.countdown = BUILD_PADS.countdown
            p.lastTick = Math.ceil(p.countdown)
            setState(p, 'joined')
            sfx.join()
            fx.burst('ring', p.x, 0.4, p.z, { count: 24, color: '#7fffb0' })
            fx.burst('sparkle', pos.x, 1.2, pos.z, { count: 14 })
          }
        } else if (!isIn) {
          p.warned = false
          if (joined === p) {
            joined = null
            setState(p, locked(p) ? 'locked' : 'open')
            sfx.leave()
          }
        }

        if (joined === p) {
          p.countdown -= dt
          const sec = Math.ceil(p.countdown)
          if (sec !== p.lastTick && sec > 0) {
            p.lastTick = sec
            sfx.tick(sec <= 3)
            setState(p, 'joined')
            if (sec <= 3) fx.burst('rise', p.x, 0.3, p.z, { count: 10, power: 2.5, color: '#8dff9a' })
          }
          if (p.countdown <= 0) {
            joined = null
            sfx.go()
            fx.burst('confetti', p.x, 2, p.z, { count: 60 })
            setState(p, locked(p) ? 'locked' : 'open')
            onStart(p.house)
          }
        }

        // Animation: the bubble bobs and breathes, the floor pulses (faster while counting down).
        const t = elapsed + p.phase
        const showBubble = p.state === 'open'
        p.bubble.visible = showBubble
        if (showBubble) {
          p.bubble.position.y = 5.2 + Math.sin(t * 2.4) * 0.25
          const s = 1 + Math.sin(t * 4.8) * 0.04
          p.bubble.scale.set(1.9 * (360 / 200) * s, 1.9 * s, 1)
        }
        p.text.position.y = 3.6 + Math.sin(t * 1.7) * 0.08
        const rate = p.state === 'joined' ? 9 : 2.2
        p.floorMat.opacity = 0.42 + Math.sin(t * rate) * 0.18
        p.wallMat.opacity = 0.55 + Math.sin(t * rate + 1) * 0.15
      }
    },
  }
}
