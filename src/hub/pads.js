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
import { BUILD_PADS, HUB, LOBBY } from '../config.js'
import { net, onNet, send, serverNow } from '../net.js'
import { put, solidBox, std } from '../propkit.js'
import { paintFade, toTexture } from '../textures.js'
import { profile } from '../save.js'
import { sfx } from '../audio.js'
import * as bloxity from '../bloxity.js'
import { canvas, paintBanner, paintBricks, paintPadBoard } from './paint.js'
import { bakeGroup, canvasBoard, canvasSprite, paintBubble } from './kit.js'

// The build pads along the north edge. Each is a glowing open-fronted box in
// front of a delivery truck loaded with bricks, with a billboard of the house
// above. Standing on a pad claims it (you host its team) or joins the team
// forming on it; stepping off leaves (see State below). Locked pads (not enough
// Wins) glow red.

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

  // --- State ----------------------------------------------------------------------
  // Online the server owns each pad's team lobby (net.lobbies, backend lobby.ts): the first player
  // on a free pad becomes its host, others join once the host has picked a mode, and the server
  // starts the whole team (`startGame`). Offline a pad runs a local solo countdown. Either way a
  // pad shows one of: open (blue), locked (red: not enough Wins), claimed (red: someone is
  // picking a mode), joinable (orange: a team is counting down), joined (green: you are in it).
  let joined = null // offline: the pad you stand on
  let onStart = () => {}
  let onPush = () => {}
  let ui = null
  let wasOnline = false
  // Set once a game starts: the player still stands on the (now free) pad during the fade out, and
  // must not claim it again. resume() clears it back in the hub.
  let suspended = false
  let panel = null // the New Game window (hud/lobby.js), open while you are in a team

  const locked = (p) => profile.wins < p.house.needWins
  const COLORS = { open: 'padOpen', locked: 'padLocked', claimed: 'padClaimed', joinable: 'padJoinable', joined: 'padJoined' }
  const shortName = (n) => (n || 'PLAYER').toUpperCase().slice(0, 12)
  const lobbyOf = (p) => net.lobbies?.get(p.house.id) ?? null
  const builders = (n, size) => `${n}/${size} builders`

  // view = { state, status, players, label, labelColor }: repaints the board and the floating
  // label only when something on them changed.
  function show(p, view) {
    const key = `${view.state}|${view.status}|${view.players}|${view.label}|${view.slots ? view.slots.names.join(',') + '/' + view.slots.size : ''}`
    if (p.key === key) return
    const prev = p.state
    p.key = key
    p.state = view.state
    const color = HUB.colors[COLORS[view.state]]
    p.floorMat.color.set(color)
    p.wallMat.color.set(color)
    p.edgeMat.color.set(color)
    paintPadBoard(p.boardCanvas, p.house, { status: view.status, color, players: view.players, slots: view.slots })
    p.board.refresh()
    paintBanner(p.textCanvas, view.label, view.labelColor, '#10203a')
    p.text.refresh()
    if (prev && prev !== view.state && view.state === 'open') fx.burst('rise', p.x, 0.3, p.z, { count: 16, power: 3, color: '#7fd8ff' })
  }

  const lockedView = (p) => ({ state: 'locked', status: `NEED ${p.house.needWins} WINS`, players: builders(0, p.house.max), label: `\u{1F512} ${p.house.needWins} Wins`, labelColor: '#ff8a8a' })
  const openView = (p) => ({ state: 'open', status: 'OPEN', players: builders(0, p.house.max), label: 'Touch to join!', labelColor: '#ffffff' })
  const idleView = (p) => (locked(p) ? lockedView(p) : openView(p))

  const nameOf = (id) => net.players?.get(id)?.username || 'Player'
  // Which pad view this player sees for a server lobby (null = none on the pad). A team's board
  // shows its seats: the host's initial first, then the members', "+" for free seats.
  function lobbyView(p, l, sec) {
    const v = lobbyViewText(p, l, sec)
    if (l && v.state !== 'locked') v.slots = { size: l.size, names: l.members.map(nameOf) }
    return v
  }
  function lobbyViewText(p, l, sec) {
    const me = net.sessionId
    if (!l) return idleView(p)
    const n = l.members.length
    if (l.members.includes(me)) {
      if (l.phase === 'configuring') return { state: 'joined', status: l.host === me ? 'PICK A MODE' : 'WAITING...', players: builders(n, l.size), label: 'Picking a mode...', labelColor: '#8dff9a' }
      return { state: 'joined', status: `STARTING IN ${sec}`, players: builders(n, l.size), label: `Starting in ${sec}...`, labelColor: '#8dff9a' }
    }
    if (locked(p)) return lockedView(p)
    const host = shortName(l.hostName)
    if (l.phase === 'configuring') return { state: 'claimed', status: `${host} IS PICKING`, players: builders(n, l.size), label: `${host} is picking a mode...`, labelColor: '#ff8a8a' }
    const diff = LOBBY.difficulties.find((d) => d.id === l.difficulty)?.label ?? 'NORMAL'
    if (n >= l.size) return { state: 'claimed', status: `FULL - ${sec}s`, players: `${builders(n, l.size)} - ${diff}`, label: 'Team full', labelColor: '#ff8a8a' }
    return { state: 'joinable', status: `JOIN ${host}! ${sec}s`, players: `${builders(n, l.size)} - ${diff}`, label: l.friendsOnly ? 'Friends only' : 'Touch to join!', labelColor: '#ffd08a' }
  }

  for (const p of pads) show(p, idleView(p))

  const inside = (p, pos) => Math.abs(pos.x - p.x) < S / 2 && Math.abs(pos.z - p.z) < S / 2 && pos.y < 2.5
  // Off the pad for leaving: the footprint plus a margin, any height (a jump doesn't leave).
  const offPad = (p, pos) => Math.abs(pos.x - p.x) > S / 2 + 0.4 || Math.abs(pos.z - p.z) > S / 2 + 0.4

  function warn(p, text) {
    if (p.warned) return
    p.warned = true
    sfx.error()
    ui?.toast(text, 'bad')
  }
  // Puts the player back in front of a pad they may not stand on.
  function pushOff(p, pos) {
    onPush(pos.x, p.z + S / 2 + LOBBY.pushOut)
  }
  // One pad request in flight at a time; a refused one may be retried after LOBBY.retry s.
  function request(p, type, msg) {
    const now = performance.now()
    if (p.pendingAt && now - p.pendingAt < LOBBY.retry * 1000) return
    p.pendingAt = now
    send(type, msg)
  }

  function joinedFx(p, pos) {
    sfx.join()
    fx.burst('ring', p.x, 0.4, p.z, { count: 24, color: '#7fffb0' })
    fx.burst('sparkle', pos.x, 1.2, pos.z, { count: 14 })
  }
  function tick(p, sec) {
    if (sec === p.lastTick || sec <= 0) return
    p.lastTick = sec
    sfx.tick(sec <= 3)
    if (sec <= 3) fx.burst('rise', p.x, 0.3, p.z, { count: 10, power: 2.5, color: '#8dff9a' })
  }

  // --- Server messages ---
  const DENIED = {
    full: 'That team is full',
    friends: 'That team is Friends only',
    configuring: 'The host is still picking a mode',
    busy: 'You are already in a team',
  }
  onNet('padDenied', ({ pad, reason } = {}) => {
    const p = pads.find((q) => q.house.id === pad)
    if (!p || reason === 'taken') return // lost a claim race: the pad now shows its host
    if (DENIED[reason]) warn(p, DENIED[reason])
    if (lastPos && inside(p, lastPos)) pushOff(p, lastPos)
  })
  onNet('lobbyEnded', ({ pad, reason } = {}) => {
    const p = pads.find((q) => q.house.id === pad)
    sfx.leave()
    ui?.toast(reason === 'timeout' ? 'The host took too long to pick a mode' : 'The host left the team', 'bad')
    if (p && lastPos && inside(p, lastPos)) pushOff(p, lastPos)
  })
  onNet('startGame', (msg) => {
    const p = pads.find((q) => q.house.id === msg?.pad)
    if (!p) return
    sfx.go()
    fx.burst('confetti', p.x, 2, p.z, { count: 60 })
    p.key = '' // repaint as free
    suspended = true
    onStart(p.house, msg)
  })

  // --- Per frame ---
  let lastPos = null

  function updateOnline(pos) {
    const me = net.sessionId
    const now = serverNow()
    let mine = null
    for (const p of pads) {
      const l = lobbyOf(p)
      const member = !!l && l.members.includes(me)
      const sec = l ? Math.max(0, Math.ceil((l.startsAt - now) / 1000)) : 0
      show(p, lobbyView(p, l, sec))
      if (member !== !!p.member) {
        p.member = member
        p.pendingAt = 0
        if (member) joinedFx(p, pos)
      }
      if (member && l.phase === 'open') tick(p, sec)
      else p.lastTick = 0

      if (member) mine = { p, l }

      if (inside(p, pos)) {
        if (member) continue
        if (locked(p)) {
          warn(p, `${p.house.name} needs ${p.house.needWins} Wins`)
          if (l) pushOff(p, pos)
        } else if (!l) request(p, 'padClaim', { pad: p.house.id })
        else if (l.phase === 'configuring') {
          warn(p, `${l.hostName || 'The host'} is picking a mode`)
          pushOff(p, pos)
        } else if (l.members.length >= l.size) {
          warn(p, 'That team is full')
          pushOff(p, pos)
        } else request(p, 'padJoin', { pad: p.house.id, friends: bloxity.friendIds() })
      } else if (offPad(p, pos)) {
        p.warned = false
        if (member) request(p, 'padLeave', {})
      }
    }
    panel?.update(mine ? panelState(mine.p, mine.l, now) : null)
  }

  // What the New Game window shows for the team you are in.
  function panelState(p, l, now) {
    const me = net.sessionId
    return {
      house: p.house,
      chapter: pads.indexOf(p) + 1,
      isHost: l.host === me,
      phase: l.phase,
      difficulty: l.difficulty,
      size: l.size,
      max: p.house.max,
      friendsOnly: l.friendsOnly,
      members: l.members.map((id) => ({ id, name: nameOf(id), pfp: net.players?.get(id)?.pfp || '', me: id === me })),
      startsAt: l.startsAt,
      now,
    }
  }

  function updateOffline(dt, pos) {
    for (const p of pads) {
      const isIn = inside(p, pos)
      if (isIn && joined !== p) {
        if (locked(p)) warn(p, `${p.house.name} needs ${p.house.needWins} Wins`)
        else {
          joined = p
          p.countdown = BUILD_PADS.countdown
          p.lastTick = Math.ceil(p.countdown)
          joinedFx(p, pos)
        }
      } else if (!isIn) {
        p.warned = false
        if (joined === p) {
          joined = null
          sfx.leave()
        }
      }
      if (joined === p) {
        p.countdown -= dt
        const sec = Math.ceil(p.countdown)
        tick(p, sec)
        show(p, { state: 'joined', status: `STARTING IN ${Math.max(1, sec)}`, players: builders(1, p.house.max), label: `Starting in ${Math.max(1, sec)}...`, labelColor: '#8dff9a' })
        if (p.countdown <= 0) {
          joined = null
          sfx.go()
          fx.burst('confetti', p.x, 2, p.z, { count: 60 })
          show(p, idleView(p))
          suspended = true
          onStart(p.house, null)
        }
      } else show(p, idleView(p))
    }
  }

  return {
    pads,
    // fn(house, start): start = the server's `startGame` { pad, teamId, difficulty, members } or null offline.
    onStart(fn) {
      onStart = fn
    },
    // fn(x, z): put the player there (stepped onto a pad they may not join).
    onPush(fn) {
      onPush = fn
    },
    // Centre of the first pad the player may join (the HUD PLAY button goes here).
    firstOpen: () =>
      pads.find((p) => {
        if (locked(p)) return false
        const l = lobbyOf(p)
        return !l || (l.phase === 'open' && l.members.length < l.size)
      }),
    // The New Game window (hud/lobby.js createLobbyPanel).
    setPanel(next) {
      panel = next
    },
    // Its LEAVE button: out of the team and off the pad (standing on it would claim / join again).
    leaveTeam() {
      const p = pads.find((q) => q.member)
      if (!p) return
      send('padLeave', {})
      p.pendingAt = performance.now()
      if (lastPos) pushOff(p, lastPos)
    },
    // Back in the hub after a build: pads take requests again.
    resume() {
      suspended = false
      for (const p of pads) Object.assign(p, { key: '', member: false, pendingAt: 0, lastTick: 0, warned: false })
    },
    refreshLocks() {
      for (const p of pads) p.key = '' // repainted next frame
    },
    update(dt, elapsed, pos, hud) {
      ui = hud
      lastPos = pos
      const online = net.connected
      if (online !== wasOnline) {
        wasOnline = online
        joined = null
        for (const p of pads) Object.assign(p, { key: '', member: false, pendingAt: 0, lastTick: 0 })
      }
      if (suspended || !online) panel?.update(null)
      if (suspended) {
        for (const p of pads) show(p, online ? lobbyView(p, lobbyOf(p), 0) : idleView(p))
      } else if (online) updateOnline(pos)
      else updateOffline(dt, pos)

      for (const p of pads) {
        // Animation: the bubble bobs and breathes, the floor pulses (faster while counting down).
        const t = elapsed + p.phase
        const showBubble = p.state === 'open' || p.state === 'joinable'
        p.bubble.visible = showBubble
        if (showBubble) {
          p.bubble.position.y = 5.2 + Math.sin(t * 2.4) * 0.25
          const s = 1 + Math.sin(t * 4.8) * 0.04
          p.bubble.scale.set(1.9 * (360 / 200) * s, 1.9 * s, 1)
        }
        p.text.position.y = 3.6 + Math.sin(t * 1.7) * 0.08
        const rate = p.state === 'joined' || p.state === 'joinable' ? 9 : 2.2
        p.floorMat.opacity = 0.42 + Math.sin(t * rate) * 0.18
        p.wallMat.opacity = 0.55 + Math.sin(t * rate + 1) * 0.15
      }
    },
  }
}
