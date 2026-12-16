import {
  Color,
  ConeGeometry,
  DynamicDrawUsage,
  Group,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  Quaternion,
  Vector3,
  BackSide,
  Raycaster,
  Vector2,
} from 'three'
import { BUILD_PADS, COARSE_POINTER, LOBBY, MACHINES, SITE, SITE_HOUSES, TOOLS, TUTORIAL } from '../config.js'
import { bake } from '../bake.js'
import { collectColliders } from '../physics.js'
import { onKey, isHeld, isLocked } from '../input.js'
import { falloff, sfx } from '../audio.js'
import { onNet, send } from '../net.js'
import { changed, classInfo, earnCoins, eventMult, giveCoins, giveWins, profile, spendCoins, toolInfo, upgradeValue } from '../save.js'
import { buildSiteWorld } from './world.js'
import { buildPile } from './pile.js'
import { buildCrane } from './crane.js'
import { buildShop } from './shop.js'
import { createHouse } from './house.js'
import { createCarry } from './carry.js'
import { slowmo } from '../timescale.js'
import { kick, startCinematic, stopCinematic } from '../camera.js'
import { createWreckingBall } from './wreck.js'
import { createTeamBuild } from './teamBuild.js'
import { createStack } from './stack.js'
import { SPECIALS, brickUniforms, shinyBrickMesh, specialMult, zoneMat } from './kit.js'

// The build site: grab bricks from the pile, carry them to the plot, and lay
// each one by clicking / tapping the glowing slot on the house (hold to keep
// placing once Hold to Place is bought). Owns the site world (hidden + colliders off
// while you are in the hub), the grab/lay loop, milestones and the finale.
// `ui` is the hub HUD (coins, toasts, popups, the TOOLS window); `hud` is the
// site HUD.

const GRAB_POOL = 32
const v = new Vector3()
const w = new Vector3()
const m4 = new Matrix4()
const q = new Quaternion()
const sc = new Vector3()
const held = new Vector3()
const FIREWORK_COLORS = ['#ff4d5e', '#ffd23a', '#38e06a', '#2fc6ff', '#b45cff', '#ff8a1f', '#ffffff']

export function createSite({ scene, camera, canvas, fx, ui, hud, project, hands = null }) {
  const root = new Group()
  root.visible = false
  scene.add(root)
  const statics = new Group()

  const { result: parts, colliders } = collectColliders(() => {
    const world = buildSiteWorld(root, statics)
    const pile = buildPile(root, fx)
    const crane = buildCrane(root, statics, fx, pile)
    const shop = buildShop(root, statics)
    return { world, pile, crane, shop }
  })
  const { world, pile, crane, shop } = parts
  // Phones: the small baked props skip the shadow pass (the house, pile, crane top and trees still cast).
  const baked = bake(statics, !COARSE_POINTER)
  baked.traverse((o) => {
    if (o.isMesh) o.receiveShadow = true
  })
  baked.matrixAutoUpdate = false
  root.add(baked)

  const house = createHouse(root, fx)
  const wreck = createWreckingBall(root)
  // A team's shared build (null-safe: solo builds just never begin one). The server's smash /
  // fresh start reach every member through it.
  const team = createTeamBuild({
    house,
    ui,
    onSmash: () => smashLocal(),
    onRebuild: () => (smashed ? rebuildLocal() : againLocal()),
  })
  let smashed = false // the finished house has been knocked down
  let rebuildBonus = 1 // Coins multiplier on every brick of a rebuild after a smash
  const carry = createCarry(scene, camera)
  carry.root.visible = false
  // Team Stack (SITE.stack): solo its count is this client's; in a team it is the server's.
  const stack = createStack(root, fx)
  const STACK = SITE.stack
  const CLAY = SITE.colors.pile.map((c) => new Color(c))
  let localStack = 0
  let takePending = false
  let dropQueued = false
  const stackCount = () => (team.active ? team.stack : localStack)

  // Exit mat in the tunnel mouth.
  const exitZone = zoneMat(root, SITE.exit.x, SITE.exit.z, '#4fd8ff', SITE.exit.r)
  const zones = [...shop.zones, exitZone]

  // The 3D guide arrow (points down at the goal).
  const arrow = new Group()
  const arrowGeo = new ConeGeometry(0.75, 1.5, 3)
  arrowGeo.rotateX(Math.PI)
  const arrowFill = new Mesh(arrowGeo, new MeshBasicMaterial({ color: SITE.colors.guide, fog: false }))
  const arrowEdge = new Mesh(arrowGeo, new MeshBasicMaterial({ color: '#10203a', side: BackSide, fog: false }))
  arrowEdge.scale.setScalar(1.14)
  arrow.add(arrowFill, arrowEdge)
  arrow.renderOrder = 3
  root.add(arrow)

  // Bricks flying from the pile into your hands.
  const grabMesh = shinyBrickMesh(GRAB_POOL)
  grabMesh.instanceMatrix.setUsage(DynamicDrawUsage)
  grabMesh.frustumCulled = false
  grabMesh.count = 0
  grabMesh.setColorAt(0, new Color())
  root.add(grabMesh)
  const grabs = Array.from({ length: GRAB_POOL }, () => ({ on: false, t: 0, p0: new Vector3(), color: new Color(), kind: 0, spin: Math.random() * 6 }))

  // Toss Mode: thrown bricks in flight (world space).
  const TOSS = SITE.toss
  const TOSS_POOL = 8
  const BRICK_SIZE = new Vector3(0.5, 0.21, 0.27)
  const tossMesh = shinyBrickMesh(TOSS_POOL)
  tossMesh.instanceMatrix.setUsage(DynamicDrawUsage)
  tossMesh.frustumCulled = false
  tossMesh.castShadow = true
  tossMesh.count = 0
  tossMesh.setColorAt(0, new Color())
  root.add(tossMesh)
  const tosses = Array.from({ length: TOSS_POOL }, () => ({ on: false, t: 0, p: new Vector3(), v: new Vector3(), q: new Quaternion(), s0: new Vector3(), spin: new Vector3(), color: new Color(), kind: 0, dist: 0, bounces: 0, missed: false }))
  let tossQueued = false
  let tossTimer = 0
  const qq = new Quaternion()
  const fwd = new Vector3()

  // --- State ---
  let active = false
  let houseId = 'cottage'
  let spec = SITE_HOUSES.cottage
  let houseName = ''
  let buildTime = 0
  let done = false
  let finale = 0 // s left of fireworks
  let fireworkTimer = 0
  let hits = []
  let incoming = 0
  let grabTimer = 0
  let bricksLaid = 0
  let buildPerfects = 0 // PERFECT presses this build (the star rating)
  let noteStage = -1 // the build stage the melody is in
  let noteIndex = 0 // bricks laid so far in that stage
  let bonusStage = -1 // the stage the bonus slot was rolled for
  let bonusAt = -1 // which brick of that stage is the bonus slot (-1: none)
  let exitTime = 0
  let leaving = false
  let mouseHeld = false
  let fullWarned = false
  let emptyWarned = 0
  let trial = null // { id, until }
  let trialUsed = false
  let onLeave = () => {}
  let lastHotbarTick = -1
  let placeCooldown = 0 // s until the next brick can be placed
  let placeQueued = false // a click landed during the cooldown: place when ready
  // Timing ring + combo (SITE.timing).
  let ringT = 0 // 0 = just restarted .. 1 = on the slot (the PERFECT point)
  let ringLive = false // the ring runs while you can lay here
  let combo = 0 // PERFECT presses in a row (GOOD keeps it, OK / Hold ends it)
  let queuedGrade = null // the grade of the queued press, or 'hold'
  const ringScreen = { x: 0, y: 0, on: false }
  let ePressed = false

  // Picking: click a brick (the crosshair while the cursor is locked, else under
  // the mouse), or tap one on touch. Holding the button keeps grabbing whatever
  // you aim at. A tap = a short touch that barely moved, on the world (not a button).
  const mouse = { x: 0, y: 0, on: false }
  let pick = null // { x, y } screen point, or { center: true }
  const taps = new Map()
  const onWorld = (t) => t === canvas || !!t?.closest?.('.touch-zone')
  window.addEventListener('pointermove', (e) => {
    if (e.pointerType !== 'mouse') return
    mouse.x = e.clientX
    mouse.y = e.clientY
    mouse.on = true
  })
  window.addEventListener(
    'pointerdown',
    (e) => {
      if (active && e.button === 2 && onWorld(e.target) && profile.toss) tossQueued = true // right-click tosses
      if (!active || e.button !== 0 || !onWorld(e.target)) return
      if (e.pointerType === 'mouse') {
        mouseHeld = true
        pick = isLocked() ? { center: true } : { x: e.clientX, y: e.clientY }
      } else taps.set(e.pointerId, { x: e.clientX, y: e.clientY, t: performance.now() })
    },
    true,
  )
  window.addEventListener(
    'pointerup',
    (e) => {
      if (e.pointerType === 'mouse' && e.button === 0) mouseHeld = false
      const t = taps.get(e.pointerId)
      taps.delete(e.pointerId)
      if (t && active && performance.now() - t.t < 350 && Math.hypot(e.clientX - t.x, e.clientY - t.y) < 14) pick = { x: e.clientX, y: e.clientY }
    },
    true,
  )
  window.addEventListener('blur', () => {
    mouseHeld = false
  })
  const ray = new Raycaster()
  const ndc = new Vector2()
  function rayAt(sx, sy) {
    ndc.set((sx / window.innerWidth) * 2 - 1, -(sy / window.innerHeight) * 2 + 1)
    ray.setFromCamera(ndc, camera)
    return ray.ray
  }
  function aimAt(sx, sy) {
    const { origin: a, direction: d } = rayAt(sx, sy)
    return pile.raycast(a.x, a.y, a.z, d.x, d.y, d.z, SITE.pile.reachRay + (currentTool().reach ?? 0))
  }
  // The open block of the house's current layer under this screen point (in reach), or -1.
  function aimPiece(sx, sy) {
    const { origin: a, direction: d } = rayAt(sx, sy)
    return house.aimLayer(a.x, a.y, a.z, d.x, d.y, d.z, SITE.place.reach)
  }
  onKey('KeyE', () => {
    if (active) ePressed = true
  })
  onKey('KeyT', () => {
    if (!active) return
    if (!profile.toss) buyToss()
    else tossQueued = true
  })
  onKey('KeyQ', () => {
    if (active) dropQueued = true
  })
  onKey('KeyH', () => {
    if (active && !profile.holdPlace) buyHold()
  })

  // Hold to Place: a one-off unlock, bought with Coins.
  function buyHold() {
    if (profile.holdPlace) return
    const price = SITE.place.holdPrice
    if (!spendCoins(price)) {
      sfx.error()
      ui.toast(`You need ${price} coins for Hold to Place. Lay more bricks!`, 'bad')
      return
    }
    profile.holdPlace = true
    changed({ type: 'unlock', id: 'holdPlace' })
    sfx.levelUp()
    ui.toast('Hold to Place unlocked! Hold to keep laying bricks.', 'gold')
    fx.burst('sparkle', carry.root.position.x, 1.6, carry.root.position.z, { count: 16 })
  }

  // Toss Mode: a one-off unlock, bought with Coins.
  function buyToss() {
    if (profile.toss) return
    const price = TOSS.price
    if (!spendCoins(price)) {
      sfx.error()
      ui.toast(`You need ${price} coins for Toss Mode. Lay more bricks!`, 'bad')
      return
    }
    profile.toss = true
    changed({ type: 'unlock', id: 'toss' })
    sfx.levelUp()
    ui.toast(COARSE_POINTER ? 'Toss Mode unlocked! Aim at the house and tap TOSS.' : 'Toss Mode unlocked! Aim at the house and press T or right-click.', 'gold')
    fx.burst('sparkle', carry.root.position.x, 1.6, carry.root.position.z, { count: 16 })
  }

  // Throw the top brick: a lob onto the slot when you aim near it, else straight out.
  function throwBrick() {
    const b = tosses.find((t) => !t.on)
    if (!b || carry.count <= 0) return
    const top = carry.top()
    b.p.copy(top.pos)
    b.q.copy(top.quat)
    b.s0.copy(top.scale)
    const brick = carry.pop()
    b.color.copy(brick.color)
    b.kind = brick.kind
    b.on = true
    b.t = 0
    b.bounces = 0
    b.missed = false
    b.spin.set(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).normalize()
    const cam = camera.position
    fwd.set(0, 0, -1).applyQuaternion(camera.quaternion)
    house.slotCenter(w)
    b.dist = Math.hypot(w.x - cam.x, w.z - cam.z)
    v.copy(w).sub(cam)
    const aimed = house.remaining > 0 && b.dist < TOSS.range && fwd.angleTo(v) < TOSS.assist
    if (aimed) {
      const T = TOSS.time.base + TOSS.time.perM * b.dist
      b.v.set((w.x - b.p.x) / T, (w.y - b.p.y + 0.5 * TOSS.gravity * T * T) / T, (w.z - b.p.z) / T)
    } else b.v.copy(fwd).multiplyScalar(TOSS.speed).add(v.set(0, 3, 0))
    const i = tosses.indexOf(b)
    tossMesh.setColorAt(i, b.color)
    tossMesh.setKind(i, b.kind)
    tossMesh.instanceColor.needsUpdate = true
    sfx.toss()
    hands?.toss()
  }

  function updateTosses(dt) {
    let top = 0
    for (let k = 0; k < TOSS_POOL; k++) {
      const b = tosses[k]
      if (!b.on) continue
      b.t += dt
      b.v.y -= TOSS.gravity * dt
      b.p.addScaledVector(b.v, dt)
      b.q.multiply(qq.setFromAxisAngle(b.spin, 9 * dt))
      // Snaps into the slot once close enough: laid from here (a short hop in).
      if (!b.missed && !done && house.remaining > 0) {
        house.slotCenter(w)
        if (b.p.distanceTo(w) < TOSS.magnet * (currentTool().magnet ?? 1)) {
          b.on = false
          let shot = null
          for (const s of TOSS.shots) if (b.dist >= s[0]) shot = s
          sc.lerpVectors(b.s0, BRICK_SIZE, Math.min(1, b.t / 0.15))
          layOne('toss', { pos: b.p.clone(), quat: b.q.clone(), scale: sc.clone(), brick: { color: b.color.clone(), kind: b.kind }, mult: shot ? shot[1] : 1, label: shot ? shot[2] : null })
          if (shot) fx.burst('sparkle', b.p.x, b.p.y, b.p.z, { count: 14, color: '#7fe8ff', power: 1.2 })
          continue
        }
      }
      // Bounces on the ground (a miss), then pops back into your stack.
      const gy = house.groundAt(b.p.x, b.p.z) + 0.11
      if (b.p.y < gy && b.v.y < 0) {
        b.p.y = gy
        b.v.y *= -0.35
        b.v.x *= 0.6
        b.v.z *= 0.6
        if (!b.bounces) {
          fx.burst('dust', b.p.x, gy, b.p.z, { count: 3, color: '#c9a07c' })
          sfx.brick(0.7)
        }
        b.bounces++
        b.missed = true
      }
      if (b.bounces >= 3 || b.t > 3.5) {
        b.on = false
        fx.burst('sparkle', b.p.x, b.p.y + 0.2, b.p.z, { count: 8, color: '#ffffff' })
        ui.floatText('MISSED! BACK TO YOU', b.p.x, b.p.y + 0.6, b.p.z, '#ffffff')
        sfx.pop()
        carry.push(b.color, b.kind)
        continue
      }
      if (b.kind || b.dist >= TOSS.shots[0][0]) fx.burst('glint', b.p.x, b.p.y, b.p.z, { count: 1, color: '#bff6ff', power: 0.5 })
      sc.lerpVectors(b.s0, BRICK_SIZE, Math.min(1, b.t / 0.15))
      m4.compose(b.p, b.q, sc)
      tossMesh.setMatrixAt(k, m4)
      top = k + 1
    }
    // Hide finished slots below the top live one.
    for (let k = 0; k < top; k++) if (!tosses[k].on) tossMesh.setMatrixAt(k, m4.makeScale(0, 0, 0))
    tossMesh.count = top
    if (top) tossMesh.instanceMatrix.needsUpdate = true
  }

  // The HUD's NEXT goal: Hold to Place, then the cheapest tool you don't own
  // (Coins only), then nothing.
  function nextGoal(touch) {
    if (!profile.holdPlace) return { kind: 'hold', name: 'HOLD TO PLACE', price: SITE.place.holdPrice, key: touch ? '' : 'H' }
    if (!profile.toss) return { kind: 'toss', name: 'TOSS MODE', price: TOSS.price, key: touch ? '' : 'T' }
    let tool = null
    for (const t of TOOLS) if (!profile.tools.includes(t.id) && (!tool || t.price < tool.price)) tool = t
    return tool ? { kind: 'tool', name: tool.name.toUpperCase(), rest: 'AT THE TOOL SHOP!', price: tool.price } : null
  }

  // --- Tutorial (TUTORIAL in config): profile.tutorial = steps finished ---
  const TUT = TUTORIAL.steps
  const tutStep = () => ((profile.tutorial ?? 0) < TUT.length ? TUT[profile.tutorial ?? 0].id : null)
  // The step `id` is done: on to the next one (the last pays TUTORIAL.reward Coins).
  function tutPass(id) {
    if (tutStep() !== id) return
    profile.tutorial = (profile.tutorial ?? 0) + 1
    if (profile.tutorial >= TUT.length) {
      const got = giveCoins(TUTORIAL.reward, 'tutorial')
      sfx.levelUp()
      ui.toast(`TUTORIAL COMPLETE! +${got} coins`, 'gold')
      ui.flyCoins(carry.root.position.x, 1.6, carry.root.position.z, 6)
    } else sfx.join()
    changed({ type: 'tutorial', step: profile.tutorial })
  }
  function skipTutorial() {
    if (tutStep() === null) return
    profile.tutorial = TUT.length
    changed({ type: 'tutorial', step: profile.tutorial })
    hud.tutorial(null)
  }

  // --- Team Stack ---
  // DROP: your plain bricks fly onto the pallet (shiny ones stay in your hands: they pay more laid).
  function dropToStack() {
    if (!active || done) return
    const room = STACK.capacity - stackCount()
    const n = Math.min(carry.plain, room, 60)
    if (n <= 0) {
      sfx.error()
      ui.toast(room <= 0 ? 'The Team Stack is full! Lay some bricks first.' : 'Only plain bricks go on the stack: lay your shiny ones!', 'bad')
      return
    }
    const top = carry.top()
    const from = top.pos.clone()
    const quat = top.quat.clone()
    const scale = top.scale.clone()
    carry.removePlain(n)
    hands?.toss()
    sfx.toss()
    team.busy()
    if (team.active) send('stackDrop', { n })
    else localStack += n
    let landedN = 0
    stack.launchFrom(n, from, quat, scale, () => {
      landedN++
      if (!team.active) stack.setCount(Math.min(localStack, stack.count + 1))
      if (landedN === 1) stack.thunk(n)
    })
    profile.dropped = (profile.dropped ?? 0) + n
    changed({ type: 'stack', amount: n })
    tutPass('drop')
    ui.floatText(`+${n} ON THE STACK`, stack.x, 1.6, stack.z, '#ffe066')
  }
  // GRAB at the stack: as many as your tool grabs, flying from the pallet into your hands.
  function takeFromStack(cap) {
    const want = Math.min(currentTool().grab, cap - (carry.count + incoming))
    if (want <= 0 || stackCount() <= 0) return
    team.busy()
    if (team.active) {
      if (takePending) return
      takePending = true
      send('stackTake', { n: want })
      return
    }
    const n = Math.min(want, localStack)
    flyFromStack(n)
    localStack -= n
    stack.setCount(localStack)
  }
  function flyFromStack(n) {
    for (let k = 0; k < n; k++) {
      stack.topWorld(v)
      v.y -= k * 0.25
      const slot = grabs.find((g) => !g.on)
      incoming++
      if (!slot) {
        incoming--
        carry.push(CLAY[(Math.random() * CLAY.length) | 0], 0)
        continue
      }
      slot.on = true
      slot.t = -k * 0.06
      slot.p0.copy(v)
      slot.color.copy(CLAY[(Math.random() * CLAY.length) | 0])
      slot.kind = 0
      grabMesh.setColorAt(grabs.indexOf(slot), slot.color)
      grabMesh.setKind(grabs.indexOf(slot), 0)
      grabMesh.instanceColor.needsUpdate = true
    }
    if (n > 0) {
      tutPass('take')
      hands?.grab()
      sfx.grab(carry.count + incoming, 0)
      fx.burst('dust', stack.x, 0.6, stack.z, { count: 2, color: '#d9c4a0', power: 0.5 })
    }
  }
  onNet('stackGot', (m) => {
    takePending = false
    if (active && team.active && m?.n > 0) flyFromStack(m.n)
  })
  onNet('stackDropped', (m) => {
    if (!active || !team.active) return
    const back = Math.max(0, (m?.asked ?? 0) - (m?.n ?? 0))
    for (let i = 0; i < back; i++) carry.push(CLAY[i % CLAY.length], 0)
    if (back) ui.toast('The Team Stack is full! Some bricks came back to you.', 'bad')
  })
  // A teammate used bricks you dropped: you get a share of what they earn with them.
  onNet('stackHelped', (m) => {
    if (!active || !team.active || !(m?.n > 0)) return
    const got = earnCoins(pieceCoins() * m.n * STACK.helperShare * classInfo().coins, 'helper')
    sfx.helped()
    ui.toast(`TEAM PLAYER! Your team used ${m.n} of your bricks: +${got} coins`, 'gold')
    ui.flyCoins(stack.x, 1.2, stack.z, Math.min(8, 2 + m.n))
  })

  // --- Tools + stats ---
  const currentTool = () => toolInfo(trial ? trial.id : profile.tool)
  const machine = () => MACHINES.find((m) => m.id === profile.machine) ?? MACHINES[0]
  const capacity = () => SITE.baseCarry + Math.round(upgradeValue('bricks')) + currentTool().carry
  const laySpeed = () => currentTool().lay * classInfo().build * machine().speed

  function hotbarSlots() {
    // The five best tools you own (the list is in price order), plus a free trial of the next one.
    const owned = TOOLS.filter((t) => profile.tools.includes(t.id)).slice(-5)
    const slots = owned.map((t) => ({ id: t.id, name: t.name, label: t.name.split(' ').pop().toUpperCase() }))
    const next = TOOLS.find((t) => !profile.tools.includes(t.id))
    if (next && (!trialUsed || trial)) {
      const left = trial ? Math.max(0, Math.ceil(trial.until - buildTime)) : null
      slots.push({ id: next.id, name: next.name, label: 'TRY', trial: true, left: trial && trial.id === next.id ? left : null })
    }
    return slots.slice(0, 6)
  }
  function selectSlot(i) {
    if (!active) return
    const slots = hotbarSlots()
    const s = slots[i]
    if (!s) return
    if (s.trial) {
      if (trial) return
      trial = { id: s.id, until: buildTime + SITE.trialSeconds }
      trialUsed = true
      sfx.levelUp()
      ui.toast(`Trying the ${s.name} for ${SITE.trialSeconds}s!`, 'gold')
      fx.burst('sparkle', carry.root.position.x, 1.6, carry.root.position.z, { count: 16 })
    } else {
      if (trial) trial = null
      profile.tool = s.id
      changed({ type: 'tool' })
      sfx.equip()
    }
    hud.setHotbar(hotbarSlots(), currentTool().id)
  }
  for (let i = 0; i < 6; i++) onKey(`Digit${i + 1}`, () => selectSlot(i))

  // --- Grab ---
  function emptyWarning() {
    if (buildTime - emptyWarned > 4) {
      emptyWarned = buildTime
      sfx.error()
      ui.toast('The pile is empty - the crane is on its way!', 'bad')
    }
  }
  // Pull brick i out of the pile and send it flying into your hands.
  function grabOne(i) {
    if (i < 0 || !pile.remove(i)) return false
    const top = pile.brick(i)
    const slot = grabs.find((g) => !g.on)
    incoming++
    hands?.grab()
    const n = carry.count + incoming
    sfx.grab(n, top.kind)
    fx.burst('dust', top.x, top.y, top.z, { count: 3, color: '#c98f74', power: 0.7 })
    fx.burst('debris', top.x, top.y, top.z, { count: 2, color: '#b8573c' })
    if (top.kind) {
      const sp = SPECIALS[top.kind]
      fx.burst('sparkle', top.x, top.y + 0.2, top.z, { count: 10 + top.kind * 6, color: sp.glint })
      if (top.kind === 3) fx.burst('confetti', top.x, top.y + 0.4, top.z, { count: 24, power: 0.7 })
      ui.floatText(`${sp.name} BRICK! x${sp.mult}`, top.x, top.y + 1, top.z, sp.text)
    }
    if (!slot) {
      incoming--
      carry.push(top.color, top.kind)
      return true
    }
    slot.on = true
    slot.t = 0
    slot.p0.set(top.x, top.y, top.z)
    slot.color.copy(top.color)
    slot.kind = top.kind
    grabMesh.setColorAt(grabs.indexOf(slot), slot.color)
    grabMesh.setKind(grabs.indexOf(slot), slot.kind)
    grabMesh.instanceColor.needsUpdate = true
    return true
  }
  // One grab action: the brick you picked, plus extra ones (bigger tools grab
  // several) taken from the face of the pile in front of you.
  function grabAction(first, cap) {
    team.busy() // a team build: grabbing counts as working (no idle hand-off)
    if (pile.stock <= 0) return emptyWarning()
    let got = grabOne(first) ? 1 : 0
    const k = currentTool().grab
    const e = camera.position
    for (let j = got; j < k && carry.count + incoming < cap; j++) if (grabOne(pile.assist(e.x, e.y, e.z))) got++
    if (carry.count + incoming >= cap && !fullWarned) {
      fullWarned = true
      sfx.full()
    }
    return got
  }

  function updateGrabs(dt) {
    let topIdx = 0
    for (let i = 0; i < GRAB_POOL; i++) {
      const g = grabs[i]
      if (!g.on) continue
      g.t += dt / 0.26
      if (g.t >= 1) {
        g.on = false
        incoming--
        carry.push(g.color, g.kind)
        m4.makeScale(0, 0, 0)
        grabMesh.setMatrixAt(i, m4)
        continue
      }
      carry.slotWorld(w)
      const t = g.t
      const e = t * t * (3 - 2 * t)
      v.lerpVectors(g.p0, w, e)
      v.y += Math.sin(t * Math.PI) * 0.9
      q.setFromAxisAngle(sc.set(0.3, 1, 0.2).normalize(), g.spin + t * 9)
      // From pile size to held size, with a little pop on the way.
      carry.heldSize(held)
      const pop = 1 + Math.sin(t * Math.PI) * 0.15
      sc.set((0.57 + (held.x - 0.57) * e) * pop, (0.26 + (held.y - 0.26) * e) * pop, (0.27 + (held.z - 0.27) * e) * pop)
      m4.compose(v, q, sc)
      grabMesh.setMatrixAt(i, m4)
      topIdx = i + 1
    }
    grabMesh.count = topIdx
    if (topIdx) grabMesh.instanceMatrix.needsUpdate = true
  }

  // --- Lay ---
  // One carried brick = one block of the house: the one under your crosshair.
  // Coins per block are scaled so a whole house still pays coinsPerBrick x needed.
  // The team's difficulty (LOBBY.difficulties mult) scales every Coins and Wins payout of the build.
  let rewardMult = 1
  let teamDifficulty = 'normal'
  const winsFor = () => Math.max(1, Math.round(spec.wins * rewardMult * eventMult.wins))
  const pieceCoins = () => (spec.coinsPerBrick * spec.needed * rewardMult) / Math.max(1, house.total)
  let aimedPiece = -1 // the open block of the current layer under the crosshair (-1: none)
  let aimHintAt = -10
  let focusTimer = 0 // s until your nearest free block is picked again
  let focusLaunched = -1 // house.launched at that pick (a lay by anyone re-picks at once)
  // --- Timing ring + combo ---
  const TIMING = SITE.timing
  const ringPeriod = () => Math.min(TIMING.period.max, Math.max(TIMING.period.min, (SITE.layInterval / laySpeed()) * TIMING.period.perCooldown))
  function comboTier(n) {
    let t = null
    for (const c of TIMING.combo) if (n >= c[0]) t = c
    return t // [from, Coins multiplier, trail level] or null
  }
  function showCombo() {
    const t = comboTier(combo)
    hud.setCombo(combo, t ? t[1] : 1, t ? t[2] : 0)
  }
  function endCombo(loud) {
    if (combo >= 2) {
      hud.comboLost()
      if (loud) sfx.comboLost()
    }
    combo = 0
    showCombo()
  }
  // A press to lay: graded by where the ring is right now (even if the brick
  // waits for the cooldown), feedback at once. With the slot off screen you
  // cannot see the ring: the press is not graded and the combo just waits.
  function pressPlace() {
    if (placeQueued) return
    placeQueued = true
    if (!ringScreen.on) {
      queuedGrade = 'blind'
      return
    }
    const d = Math.abs(ringT - 1)
    const grade = d <= TIMING.perfect ? 'perfect' : d <= TIMING.good ? 'good' : 'ok'
    queuedGrade = grade
    const gx = ringScreen.on ? ringScreen.x : window.innerWidth / 2
    const gy = ringScreen.on ? ringScreen.y : window.innerHeight / 2
    if (grade === 'perfect') {
      combo++
      buildPerfects++
      profile.perfects = (profile.perfects ?? 0) + 1
      sfx.perfect(combo)
      hud.grade('PERFECT!', 'perfect', gx, gy)
      showCombo()
    } else if (grade === 'good') {
      sfx.good()
      hud.grade('GOOD', 'good', gx, gy)
    } else {
      hud.grade('OK', 'ok', gx, gy)
      endCombo(true)
    }
  }
  // Hold to Place repeats: not graded; they end a combo quietly.
  function holdPlace() {
    if (placeQueued) return
    placeQueued = true
    queuedGrade = 'hold'
    endCombo(false)
  }

  // The golden bonus slot: rolled once per build stage (SITE.bonusSlot.chance),
  // at a random brick of it. Is the slot the next brick fills the bonus one?
  function slotIsBonus() {
    if (!spec || house.remaining <= 0) return false
    const s = house.stageOf(house.launched)
    if (s >= house.stages.length) return false
    if (s !== bonusStage) {
      bonusStage = s
      const st = house.stages[s]
      const bricks = Math.max(1, st.end - Math.max(st.start, house.launched))
      bonusAt = Math.random() < SITE.bonusSlot.chance ? Math.floor(Math.random() * bricks) : -1
    }
    return (s === noteStage ? noteIndex : 0) === bonusAt
  }

  // Lay one brick: the top of your stack, or `thrown` (a tossed brick that
  // snapped into the slot: { pos, quat, scale, brick, mult, label }).
  function layOne(grade = 'ok', thrown = null) {
    const isBonus = slotIsBonus()
    let pos, quat, scale, brick
    if (thrown) ({ pos, quat, scale, brick } = thrown)
    else {
      const from = carry.top()
      pos = from.pos.clone()
      quat = from.quat.clone()
      scale = from.scale.clone()
      brick = carry.pop()
    }
    if (!brick) return
    bricksLaid++
    tutPass('lay')
    const n = 1
    const specialColor = brick.kind ? brick.color : null
    // This brick's melody note belongs to the stage its first piece is in.
    const stageNow = house.stageOf(house.launched)
    if (stageNow !== noteStage) {
      noteStage = stageNow
      noteIndex = 0
    }
    const note = noteIndex++
    // Timing payout: PERFECT x perfectMult, and the combo tier's multiplier
    // (+ its flight trail) on PERFECT / GOOD presses.
    const tier = grade === 'perfect' || grade === 'good' ? comboTier(combo) : null
    const bonus = (grade === 'perfect' ? TIMING.perfectMult : 1) * (tier ? tier[1] : 1) * (isBonus ? SITE.bonusSlot.mult : 1) * (thrown?.mult ?? 1) * rebuildBonus
    const pieceId = house.idAt(house.launched)
    house.launch(n, pos, quat, scale, brick.kind, brick.color, tier ? tier[2] : 0) // lands looking like the brick you carried
    team.sent(pieceId, brick.kind) // a team build: the server takes it (first come) and tells the others
    if (!thrown) {
      sfx.toss()
      hands?.toss()
    }
    const mult = specialMult(brick.kind)
    if (brick.kind) profile.shinies = (profile.shinies ?? 0) + 1
    let got = earnCoins(pieceCoins() * mult * bonus * classInfo().coins, 'build')
    // Laser Level / Robo Arms: sometimes a second block of the same course goes down for free.
    const twin = currentTool().twin ?? 0
    if (twin && !team.active && house.launched < house.layerOpenEnd && Math.random() < twin) {
      house.launch(1, pos, quat, scale, 0, null, 0)
      got += earnCoins(pieceCoins() * bonus * classInfo().coins, 'build')
      const tw = house.nextTarget(new Vector3())
      setTimeout(() => active && ui.floatText('x2 BLOCKS!', tw.x, tw.y + 0.8, tw.z, '#7fe8ff'), SITE.flight * 1000)
    }
    house.nextTarget(v)
    const sp = SPECIALS[brick.kind]
    const { x, y, z } = v
    const kind = brick.kind
    const coinBurst = mult > 1 || bricksLaid % 2 === 0
    // The reward pops when the brick lands (with its thud), not when it leaves your hands.
    setTimeout(() => {
      if (!active) return
      sfx.buildNote(note, stageNow)
      // Big reward pop in the middle of the view: the shiny kind + its multiplier,
      // the Coins, and the other multipliers (perfect, combo, bonus slot, toss shot) as one xN tag.
      const tag = thrown?.label ?? (isBonus ? `BONUS x${SITE.bonusSlot.mult}!` : null)
      hud.reward({ kind, name: sp ? `${sp.name} x${mult}!` : null, coins: got, extra: Math.round(bonus * 10) / 10, tag })
      if (isBonus) {
        sfx.bonusSlot()
        fx.burst('sparkle', x, y + 0.3, z, { count: 20, color: '#ffb347', power: 1.3 })
        fx.burst('ring', x, y, z, { count: 20, color: '#ff9d1f', power: 0.8 })
      }
      if (sp) {
        fx.burst('sparkle', x, y + 0.3, z, { count: 12 + kind * 8, color: sp.glint, power: 1.2 })
        if (kind >= 2) sfx.milestone()
      }
      if (coinBurst || isBonus) ui.flyCoins(x, y, z, mult > 1 ? Math.min(12, 3 + kind * 3) : isBonus ? 5 : 1)
    }, SITE.flight * 1000)
    profile.bricksLaid = (profile.bricksLaid ?? 0) + 1
  }

  // A build stage done (house.js runs the sweep + wave): banner, chord, bonus.
  house.onStage = (i, st) => {
    if (!active || done || house.done || house.remaining <= 0) return // the last brick gets the finale instead
    sfx.stageDone(i)
    const got = earnCoins(spec.coinsPerBrick * SITE.stageBonus * rewardMult * classInfo().coins, 'stage')
    hud.stage(st.label, `+${got} coins`)
    const c = house.center
    ui.flyCoins(c.x, house.topY * house.progress + 1, c.z, 3)
  }

  // A shiny brick landed (house.js runs the burst): slow motion, flash, sound.
  house.onShiny = (kind) => {
    if (!active) return
    const sm = SITE.shinySlowmo[kind]
    if (sm) slowmo(sm[0], sm[1])
    hud.flash(['', 'gold', 'diamond', 'rainbow'][kind])
    sfx.shinyLand(kind)
  }

  // --- Wrecking ball ---
  // SMASH IT!: the ball swings in from the side you are not looking from, the
  // camera frames it, the house becomes loose bricks you can kick around.
  // SMASH IT! on the end panel: a team asks the server, and every member swings when it agrees.
  function smash() {
    if (!active || !done || smashed || wreck.active) return
    if (team.active) return team.smash()
    smashLocal()
  }
  function smashLocal() {
    if (!active || !done || smashed || wreck.active) return
    smashed = true
    hud.showEnd(false)
    const c = house.center.clone().setY(0)
    // Swing across your view: the ball starts 90 degrees round from you.
    let dx = camera.position.x - c.x
    let dz = camera.position.z - c.z
    const len = Math.hypot(dx, dz) || 1
    dx /= len
    dz /= len
    const side = new Vector3(dz, 0, -dx)
    const half = Math.abs(side.x) * (spec.w / 2 + 0.4) + Math.abs(side.z) * (spec.d / 2 + 0.4)
    sfx.whoosh()
    wreck.start({
      center: c,
      side,
      half,
      topY: house.topY,
      onImpact: (at, dir) => {
        if (!active) return
        const W = SITE.wreck
        house.shatter(at, dir, COARSE_POINTER ? W.maxBodies.touch : W.maxBodies.desktop)
        sfx.wreck()
        kick(1, 3.5)
        fx.burst('ring', at.x, 0.5, at.z, { count: 48, color: '#d9b48c', power: 1.8 })
        for (let k = 0; k < 14; k++) fx.burst('dust', at.x + (Math.random() - 0.5) * 5, at.y * Math.random(), at.z + (Math.random() - 0.5) * 5, { count: 2, color: '#c9a07c', power: 2.2 })
        fx.burst('debris', at.x, at.y, at.z, { count: 16, color: '#b9432e' })
        setTimeout(() => {
          if (!active || !smashed) return
          const pct = Math.round((W.rebuildBonus - 1) * 100)
          hud.showEnd(true, 'smashed', pct)
        }, 2600)
      },
    })
    // Frame it from where you stand, drifting a little round.
    const narrow = Math.min(1.7, Math.max(1, 1 / Math.sqrt(window.innerWidth / window.innerHeight)))
    hud.cinematic(true)
    startCinematic({
      center: c.clone().setY(house.topY * 0.4),
      radius: (Math.max(spec.w, spec.d) * 1.2 + 10) * narrow,
      height: (house.topY * 0.45 + 4) * narrow,
      duration: SITE.wreck.orbit.duration,
      spin: SITE.wreck.orbit.spin,
      onEnd: () => hud.cinematic(false),
    })
  }
  // After a smash: the bricks shrink away, then a fresh build with the bonus.
  function rebuildLocal() {
    hud.showEnd(false)
    wreck.stop()
    house.fadeDebris(0.6)
    sfx.whoosh()
    setTimeout(() => {
      if (!active) return
      start()
      rebuildBonus = SITE.wreck.rebuildBonus
      hud.setObjective('GRAB A BRICK', 'go')
      ui.toast(`REBUILD BONUS: +${Math.round((rebuildBonus - 1) * 100)}% coins on every brick!`, 'gold')
    }, 650)
  }

  // --- Finale ---
  function complete() {
    done = true
    finale = SITE.finale.fireworks
    fireworkTimer = 0.9 // the first rocket once the camera has pulled back
    house.showAllFrames()
    slowmo(...SITE.finale.slowmo)
    setTimeout(() => active && house.startFinale(), 450)
    sfx.complete()
    const c = house.center
    fx.burst('confetti', c.x, house.topY + 2, c.z, { count: 120, power: 1.4 })
    fx.burst('ring', c.x, 0.5, c.z, { count: 48, color: '#b6ff3a', power: 1.6 })
    fx.burst('sparkle', c.x, house.topY, c.z, { count: 40, power: 1.6 })
    hud.setObjective('HOUSE COMPLETE!', 'done')
    const time = buildTime
    const firstBest = !profile.bestBuild || time < profile.bestBuild
    if (firstBest) profile.bestBuild = time
    profile.housesBuilt = (profile.housesBuilt ?? 0) + 1
    // House rating: one star for finishing, one for beating par time, one for timing (PERFECT share).
    const ST = SITE.stars
    const par = spec.needed * ST.parPerBrick
    const stars = 1 + (time <= par ? 1 : 0) + (bricksLaid > 0 && buildPerfects / bricksLaid >= ST.perfectShare ? 1 : 0)
    profile.stars = (profile.stars ?? 0) + stars
    send('buildDone') // the server timed it (leaderboards, stats, badges)
    // The camera circles the house; the reward pops as it hands back.
    hud.cinematic(true)
    const narrow = Math.min(1.7, Math.max(1, 1 / Math.sqrt(window.innerWidth / window.innerHeight)))
    const c2 = house.center.clone()
    c2.y = house.topY * 0.45
    startCinematic({
      center: c2,
      // Narrow (portrait) screens see less sideways: back off so the whole house fits.
      radius: (Math.max(spec.w, spec.d) * 1.15 + 8) * narrow,
      height: (house.topY * 0.5 + 3) * narrow,
      duration: SITE.finale.orbit.duration,
      spin: SITE.finale.orbit.spin,
      onEnd: () => {
        hud.cinematic(false)
        reward()
      },
    })
    const reward = () => {
      if (!active) return
      // A team build pays by contribution (the server's siteComplete): full, or your share of it.
      const r = team.active ? team.result : null
      const share = r && !r.full ? Math.max(0, Math.min(1, r.share)) : 1
      const wins = share < 1 ? Math.round(winsFor() * share) : winsFor()
      if (wins > 0) giveWins(wins)
      const got = earnCoins(spec.coins * rewardMult * share * (1 + ST.coins[stars - 1]), 'house')
      const m = Math.floor(time / 60)
      const s = String(Math.floor(time % 60)).padStart(2, '0')
      ui.reward({
        title: 'HOUSE BUILT!',
        text: `<span class="stars">${[0, 1, 2].map((i) => `<i class="${i < stars ? 'on' : ''}" style="--i:${i}">\u2605</i>`).join('')}</span><br>${stars < 3 ? `<small>${time > par ? `Beat ${Math.floor(par / 60)}:${String(Math.floor(par % 60)).padStart(2, '0')} for a star` : ''}${time > par && !(buildPerfects / Math.max(1, bricksLaid) >= ST.perfectShare) ? ' &middot; ' : ''}${!(buildPerfects / Math.max(1, bricksLaid) >= ST.perfectShare) ? `Hit PERFECT on ${Math.round(ST.perfectShare * 100)}% of bricks for a star` : ''}</small><br>` : ''}${houseName} in ${m}:${s}${firstBest ? ' (best!)' : ''}${share < 1 ? `<br>You laid ${r.laid} of ${r.total} bricks: ${Math.round(share * 100)}% of the reward` : ''}<br>+${wins} Win${wins === 1 ? '' : 's'} &nbsp; +${got.toLocaleString('en-US')} coins &nbsp; + a free egg!`,
        extra: {
          placement: 'double-house',
          label: 'WATCH AD: x2 COINS',
          run: () => giveCoins(got, 'ad'),
        },
        after: (pt) => {
          ui.flyCoins(0, 0, 0, 14, pt)
          ui.hatch?.('brick', true)
          hud.showEnd(true)
        },
      })
      for (let i = 0; i < stars; i++) setTimeout(() => sfx.star(i), 450 + i * 320)
    }
  }

  function updateFinale(dt, listener) {
    if (finale <= 0) return
    finale -= dt
    fireworkTimer -= dt
    if (fireworkTimer <= 0) {
      fireworkTimer = 0.28 + Math.random() * 0.3
      const c = house.center
      const x = c.x + (Math.random() - 0.5) * 14
      const z = c.z + (Math.random() - 0.5) * 10
      const y = house.topY + 3.5 + Math.random() * 5
      const color = FIREWORK_COLORS[Math.floor(Math.random() * FIREWORK_COLORS.length)]
      // Launch trail now, burst a beat later.
      fx.burst('rise', x, 1, z, { count: 6, power: 0.2, color: '#fff3c0' })
      setTimeout(() => {
        if (!active) return
        fx.burst('firework', x, y, z, { count: 70, color })
        fx.burst('glint', x, y, z, { count: 1, color: '#ffffff', power: 3 })
      }, 420)
      sfx.firework(falloff(Math.hypot(listener.x - x, listener.z - z) * 0.6))
    }
  }

  // --- Guide (3D arrow + edge pointer) ---
  function updateGuide(elapsed, target) {
    // At the house the glowing slot itself is the marker: no 3D arrow in your face.
    arrow.visible = !!target && target !== slotTarget
    if (!target) {
      hud.pointer(0, 0, false)
      return
    }
    arrow.position.set(target.x, target.y + Math.abs(Math.sin(elapsed * 3)) * 0.6, target.z)
    arrow.rotation.y = elapsed * 2
    // Off-screen: an arrow at the screen edge pointing the way.
    const p = project(target.x, target.y, target.z, true)
    const W = window.innerWidth
    const H = window.innerHeight
    const m = 70
    if (p.inFront && p.x > m && p.x < W - m && p.y > m && p.y < H - m) {
      hud.pointer(0, 0, false)
      return
    }
    let dx = p.x - W / 2
    let dy = p.y - H / 2
    if (!p.inFront) {
      dx = -dx
      dy = -dy
    }
    const k = Math.min((W / 2 - m) / Math.max(1e-3, Math.abs(dx)), (H / 2 - m) / Math.max(1e-3, Math.abs(dy)))
    hud.pointer(W / 2 + dx * k, H / 2 + dy * k, true, Math.atan2(dy, dx))
  }

  const pileTarget = { x: pile.x, y: 4.6, z: pile.z }
  const houseTarget = { x: house.center.x, y: 0, z: 0 }
  const slotTarget = new Vector3()
  const stackTarget = { x: 0, y: 2.6, z: 0 }

  function start() {
    send('buildStart', { house: houseId, difficulty: teamDifficulty })
    house.reset()
    wreck.stop()
    smashed = false
    rebuildBonus = 1
    pile.reset()
    crane.reset()
    carry.clear()
    for (const g of grabs) g.on = false
    for (const t of tosses) t.on = false
    tossMesh.count = 0
    tossQueued = false
    grabMesh.count = 0
    incoming = 0
    aimedPiece = -1
    bricksLaid = 0
    buildPerfects = 0
    noteStage = -1
    noteIndex = 0
    bonusStage = -1
    bonusAt = -1
    combo = 0
    ringT = 0
    queuedGrade = null
    showCombo()
    buildTime = 0
    done = false
    finale = 0
    hits = SITE.milestones.map(() => false)
    trial = null
    trialUsed = false
    fullWarned = false
    placeCooldown = 0
    placeQueued = false
    ePressed = false
    exitTime = 0
    leaving = false
    hud.show()
    hud.showEnd(false)
    hud.setProgress(0)
    localStack = 0
    if (!team.active) stack.setCount(0, false)
    team.restarted() // a team build: back in step with the server's (fresh) list
  }
  // BUILD AGAIN (no smash): a fresh build of the same house.
  function againLocal() {
    sfx.whoosh()
    start()
    hud.setObjective('GRAB A BRICK', 'go')
  }

  return {
    root,
    colliders,
    pile, // (dev console)
    house, // (dev console)
    get active() {
      return active
    },
    get carrying() {
      return active && carry.count + incoming > 0
    },
    get carryCode() {
      return active ? carry.code : ''
    },
    onLeave(fn) {
      onLeave = fn
    },
    selectSlot,
    buyHold: () => active && buyHold(),
    buyToss: () => active && buyToss(),
    skipTutorial,
    // Called while the screen is faded out.
    // difficulty: a LOBBY.difficulties id (the team's pick), 'normal' when solo offline.
    // teamStart: the server's `startGame` for a team (shared build), null for a solo offline build.
    enter(id, difficulty = 'normal', teamStart = null) {
      rewardMult = LOBBY.difficulties.find((d) => d.id === difficulty)?.mult ?? 1
      teamDifficulty = difficulty
      houseId = SITE_HOUSES[id] ? id : 'cottage'
      spec = SITE_HOUSES[houseId]
      houseName = BUILD_PADS.list.find((p) => p.id === houseId)?.name ?? 'THE HOUSE'
      active = true
      root.visible = true
      house.build(spec, houseName)
      stack.place(spec, house.center)
      takePending = false
      houseTarget.x = house.center.x
      houseTarget.z = house.center.z + spec.d / 2 + 0.3 + SITE.house.margin * 0.55
      houseTarget.y = 2.6
      // Built a house before: grab + lay are known, the tutorial starts at the Team Stack.
      if ((profile.tutorial ?? 0) < TUTORIAL.veteranFrom && profile.housesBuilt > 0) {
        profile.tutorial = TUTORIAL.veteranFrom
        changed({ type: 'tutorial', step: profile.tutorial })
      }
      start()
      team.begin(teamStart)
      hud.setHotbar(hotbarSlots(), currentTool().id)
    },
    exit() {
      team.end()
      active = false
      wreck.stop()
      stopCinematic()
      hud.cinematic(false)
      root.visible = false
      carry.root.visible = false
      carry.clear()
      house.clear()
      crane.silence()
      hud.hide()
      for (const z of zones) {
        if (z.active && z.id) ui.closeZone(z.id)
        z.active = false
      }
    },
    again() {
      if (team.active) return team.rebuild() // every member starts over when the server agrees
      if (smashed) return rebuildLocal()
      againLocal()
    },
    smash,
    refresh() {
      shop.refreshTags()
      if (active) hud.setHotbar(hotbarSlots(), currentTool().id)
    },
    update(dt, elapsed, player, firstPerson) {
      if (!active) return
      const p = player.renderPosition
      brickUniforms.uTime.value = elapsed
      if (!done) buildTime += dt
      if (trial && buildTime >= trial.until) {
        ui.toast(`Trial over! Get the ${toolInfo(trial.id).name} at the Tool Shop.`, 'gold')
        trial = null
        sfx.leave()
      }

      world.update(dt, elapsed)
      pile.update(dt)
      crane.update(dt, elapsed, p)
      shop.update(dt, elapsed)
      carry.update(dt, player, firstPerson)
      updateGrabs(dt)
      updateTosses(dt)
      wreck.update(dt)
      const dHouse = Math.hypot(p.x - house.center.x, p.z - house.center.z)
      house.update(dt, elapsed, dHouse, p)
      team.update(dt)
      stack.update(dt, elapsed, p)
      if (team.active && team.stack !== stack.count) stack.setCount(team.stack)
      updateFinale(dt, p)

      // Aim at the pile: the brick under the crosshair (or the mouse) lights up.
      const cap = capacity()
      const have = carry.count + incoming
      const near = pile.near(p.x, p.z, currentTool().reach ?? 0) && !done
      const room = have < cap
      const touchUi = document.body.classList.contains('touch-ui')
      const centerAim = isLocked() || touchUi || !mouse.on
      const ax = centerAim ? window.innerWidth / 2 : mouse.x
      const ay = centerAim ? window.innerHeight / 2 : mouse.y
      let aimed = -1
      if (near) aimed = aimAt(ax, ay)
      pile.highlight(room ? aimed : -1, elapsed)

      // The house: the next brick's slot glows; aim at it to place.
      const inZone = house.inZone(p.x, p.z) && p.y < 3 + house.scaffoldTop // up on the scaffolding counts too
      // Any open piece of the layer is yours to lay (in a team build too: first come, first served).
      const canPlace = !done && carry.count > 0 && house.remaining > 0
      // The block under the crosshair (or mouse) becomes the slot; nothing aimed = no slot.
      aimedPiece = canPlace && !near ? aimPiece(ax, ay) : -1
      if (aimedPiece >= 0) house.pickSlot(aimedPiece)
      else if (!placeQueued) {
        // Nothing aimed: your next block (the guide, the timing ring, a toss) is the open one
        // nearest to you, skipping the ones teammates are aiming at, so two players are never
        // sent to the same spot. Re-picked a few times a second (it sticks unless one is clearly nearer).
        focusTimer -= dt
        if (canPlace && (focusTimer <= 0 || focusLaunched !== house.launched)) {
          focusLaunched = house.launched
          focusTimer = 0.25
          house.focus(house.nearestOpen(p.x, p.y + 1.2, p.z, team.active ? team.claimed : null))
        }
        house.setSlot(0)
      }
      const slotAimed = aimedPiece >= 0
      // Teammates see the block you aim at (or, in the zone, the one you are lined up for) in your colour.
      team.aim(canPlace && (slotAimed || inZone) ? house.idAt(house.launched) : -1)
      house.setHover(slotAimed)
      hud.setAim((near && aimed >= 0 && room) || slotAimed)
      const holdOwned = !!profile.holdPlace
      // At the Team Stack: GRAB takes from it (unless you aim at a slot), DROP unloads your plain bricks.
      const nearStack = !near && !done && p.y < 2 && stack.near(p.x, p.z)
      const stackTake = nearStack && room && stackCount() > 0 && !slotAimed
      hud.setDrop(nearStack && carry.plain > 0 ? carry.plain : 0)
      if (hud.takeDrop()) dropQueued = true
      if (dropQueued) {
        dropQueued = false
        if (nearStack) dropToStack()
        else if (carry.plain > 0) ui.toast('Walk to the TEAM STACK pallet in front of the house to drop bricks', 'bad')
      }
      if (near) hud.setButton(room ? 'grab' : 'full')
      else if (canPlace && slotAimed && inZone) hud.setButton('place', holdOwned)
      else if (stackTake) hud.setButton('grab')
      else if (canPlace && inZone) hud.setButton('place', holdOwned)
      else if (canPlace && profile.toss) hud.setButton('toss')
      else hud.setButton(null)

      grabTimer -= dt
      placeCooldown = Math.max(0, placeCooldown - dt)
      if (pick) {
        // A click / tap picks exactly the brick (or slot) under it.
        const q = pick
        pick = null
        if (near && room) {
          const i = q.center ? aimed : aimAt(q.x, q.y)
          if (i >= 0) {
            grabAction(i, cap)
            grabTimer = SITE.grabInterval
          } else if (pile.stock <= 0) emptyWarning()
        } else if (near && !room) sfx.full()
        else if (canPlace && !near && (q.center ? aimedPiece : aimPiece(q.x, q.y)) >= 0) {
          house.pickSlot(q.center ? aimedPiece : aimPiece(q.x, q.y))
          pressPlace()
        } else if (stackTake) {
          takeFromStack(cap)
          grabTimer = SITE.grabInterval
        }
      }
      // Held: the mouse keeps taking what it aims at; E / GRAB also pull the nearest visible brick.
      const keyHold = isHeld('KeyE') || hud.grabHeld
      if (near && room && grabTimer <= 0 && (mouseHeld || keyHold)) {
        const e = camera.position
        const i = aimed >= 0 ? aimed : keyHold ? pile.assist(e.x, e.y, e.z) : -1
        if (i >= 0 || keyHold) grabAction(i, cap)
        grabTimer = SITE.grabInterval
      } else if (stackTake && grabTimer <= 0 && (mouseHeld || keyHold)) {
        takeFromStack(cap)
        grabTimer = SITE.grabInterval
      }
      if (have < cap) fullWarned = false

      // Place: a click / tap on the slot, E or the PLACE button (in the zone)
      // lays one brick; with Hold to Place, holding keeps laying.
      const tapped = hud.takeTap()
      // Toss: T, right-click or the TOSS button (anywhere but at the pile).
      if (hud.takeToss()) tossQueued = true
      tossTimer = Math.max(0, tossTimer - dt)
      if (tossQueued) {
        tossQueued = false
        if (profile.toss && canPlace && !near && tossTimer <= 0) {
          throwBrick()
          tossTimer = TOSS.interval
        }
      }
      // E / PLACE lay the block under the crosshair only.
      if (canPlace && inZone && (ePressed || tapped)) {
        if (slotAimed) pressPlace()
        else if (!nearStack && buildTime - aimHintAt > 2.5) {
          aimHintAt = buildTime
          sfx.error()
          ui.toast('Aim the crosshair at a glowing spot on the house!', 'bad')
        }
      }
      if (canPlace && holdOwned && placeCooldown <= 0 && slotAimed && (mouseHeld || (inZone && keyHold))) holdPlace()
      ePressed = false
      if (!canPlace) placeQueued = false
      if (placeQueued && placeCooldown <= 0) {
        placeQueued = false
        layOne(queuedGrade ?? 'ok')
        queuedGrade = null
        placeCooldown = SITE.layInterval / laySpeed()
        house.setSlot(0) // the next aimed block becomes the slot next frame
        ringT = 0
      }

      // Timing ring: runs while you can lay here, drawn over the slot. When the
      // slot is off screen (narrow phone views) it waits at the screen edge
      // towards the slot, so the timing is always visible.
      const live = canPlace && (inZone || slotAimed)
      if (live && !ringLive) ringT = 0
      ringLive = live
      ringScreen.on = live
      if (live) {
        ringT += dt / ringPeriod()
        if (ringT > 1 + TIMING.good) ringT -= 1 + TIMING.good
        house.slotCenter(w)
        const sp = project(w.x, w.y, w.z, true)
        const W = window.innerWidth
        const H = window.innerHeight
        let dx = sp.x - W / 2
        let dy = sp.y - H / 2
        if (!sp.inFront) {
          dx = -dx * 1e3
          dy = -dy * 1e3
        }
        const hx = Math.min(W * 0.36, W / 2 - 95) // clear of the side menus on narrow phones
        const top = H * 0.2
        const bottom = H * 0.2
        const k = Math.min(1, hx / Math.max(1e-3, Math.abs(dx)), (dy < 0 ? top : bottom) / Math.max(1e-3, Math.abs(dy)))
        ringScreen.x = W / 2 + dx * k
        ringScreen.y = H / 2 + dy * k
      }
      const bonusNow = !done && slotIsBonus() // shown even with empty hands: worth a trip
      house.setBonus(bonusNow)
      hud.ring(ringScreen.x, ringScreen.y, ringScreen.on, ringT, Math.abs(ringT - 1) <= TIMING.perfect, bonusNow)
      hud.setCooldown(placeCooldown)
      hud.setNext(nextGoal(touchUi), profile.coins)

      // Milestones + completion.
      const prog = house.progress
      hud.setProgress(prog, house.landed, house.launched + house.remaining)
      SITE.milestones.forEach((mk, i) => {
        if (!hits[i] && prog >= mk) {
          hits[i] = true
          hud.milestone(i)
          sfx.milestone()
          const got = earnCoins(spec.milestoneCoins * rewardMult, 'milestone')
          ui.toast(`${Math.round(mk * 100)}% built! +${got} coins`, 'gold')
          const c = house.center
          fx.burst('confetti', c.x, house.topY * prog + 2, c.z, { count: 50 })
          ui.flyCoins(c.x, 3, c.z, 6)
        }
      })
      if (!done && house.done) {
        hud.milestone(3)
        complete()
      }

      // HUD numbers + objective.
      hud.setCarry(carry.count + incoming, cap)
      hud.setTimer(buildTime)
      const tick = Math.floor(buildTime)
      if (tick !== lastHotbarTick) {
        lastHotbarTick = tick
        hud.setHotbar(hotbarSlots(), currentTool().id)
      }
      let target = null
      // Tutorial card; on the Team Stack steps it also takes over the objective + guide arrow.
      let tutObj = null
      let tutTarget = null
      const tid = done ? null : tutStep()
      if (tid === 'grab' && have >= Math.min(TUTORIAL.grab, cap)) tutPass('grab')
      else if (tid === 'drop' && stackCount() >= STACK.capacity) tutPass('drop') // full: nothing to drop on
      else if (tid === 'take' && stackCount() <= 0) tutPass('take') // emptied by teammates
      const tNow = done ? null : tutStep()
      if (tNow) {
        const s = TUT[profile.tutorial]
        const wait = (tNow === 'drop' && carry.plain <= 0) || (tNow === 'take' && !room)
        hud.tutorial({ n: profile.tutorial, total: TUT.length, title: s.title, text: wait ? s.need : touchUi ? s.touch : s.desk, wait })
        if (tNow === 'drop' && !wait) {
          tutObj = nearStack ? [touchUi ? 'TAP DROP TO UNLOAD YOUR BRICKS' : 'PRESS Q TO DROP YOUR BRICKS', 'go'] : ['TAKE YOUR BRICKS TO THE TEAM STACK', 'go']
          tutTarget = nearStack ? null : stackTarget
        } else if (tNow === 'take' && !wait) {
          tutObj = [nearStack ? (touchUi ? 'TAP GRAB FOR TEAM STACK BRICKS' : 'HOLD E OR CLICK: GRAB FROM THE TEAM STACK') : 'GRAB BRICKS FROM THE TEAM STACK', 'go']
          tutTarget = nearStack ? null : stackTarget
        }
      } else hud.tutorial(null)
      if (tutObj) {
        hud.setObjective(...tutObj)
        target = tutTarget
      } else if (done) hud.setObjective(...(!smashed ? ['HOUSE COMPLETE!', 'done'] : house.debrisGone ? ['SMASH!', 'full'] : ['SMASHED! KICK THE BRICKS AROUND', 'done']))
      else if (have === 0 && stackCount() > 0 && !near) {
        hud.setObjective(nearStack ? (touchUi ? 'TAP GRAB FOR TEAM STACK BRICKS' : 'HOLD E OR CLICK: GRAB FROM THE TEAM STACK') : 'GRAB BRICKS FROM THE TEAM STACK', 'go')
        target = nearStack ? null : stackTarget
      } else if (have === 0 && pile.stock === 0) {
        hud.setObjective('WAIT FOR THE CRANE', 'wait')
        target = pileTarget
      } else if (have === 0) {
        hud.setObjective(near ? (touchUi ? 'TAP A BRICK TO GRAB IT' : 'CLICK A BRICK TO GRAB IT') : 'GRAB A BRICK', 'go')
        target = pileTarget
      } else if (canPlace && inZone && !slotAimed) {
        hud.setObjective('AIM AT A GLOWING SPOT', 'go')
        // Your nearest free spot: the edge pointer shows the way when it is off screen (no 3D arrow).
        target = slotTarget
        house.slotCenter(slotTarget)
      } else if (canPlace && (inZone || slotAimed)) {
        hud.setObjective(touchUi ? 'TAP PLACE TO LAY THE BRICK' : 'CLICK TO LAY THE BRICK', 'go')
        target = slotTarget
        house.slotCenter(slotTarget)
      } else if (!room) {
        hud.setObjective('HANDS FULL! BUILD THE HOUSE', 'full')
        target = houseTarget
      } else if (near) {
        hud.setObjective('GRAB MORE BRICKS', 'go')
        target = pileTarget
      } else {
        hud.setObjective('LAY THE BRICKS AT THE HOUSE', 'go')
        target = houseTarget
      }
      pileTarget.y = pile.topY + 1.4
      stackTarget.x = stack.x
      stackTarget.z = stack.z
      updateGuide(elapsed, target)

      // Zones: the shop mat opens the TOOLS window; the tunnel mat sends you home.
      const t = (elapsed * 0.8) % 1
      for (const z of zones) {
        z.ring.scale.set(1 + t * 0.25, 1 + t * 0.25, 1)
        z.ringMat.opacity = 0.8 * (1 - t)
        z.matMat.opacity = 0.35 + Math.sin(elapsed * 3) * 0.12 + (z.active ? 0.3 : 0)
        const dx = p.x - z.x
        const dz = p.z - z.z
        const inside = dx * dx + dz * dz < z.r * z.r && p.y < 2
        if (inside && !z.active) {
          z.active = true
          fx.burst('ring', z.x, 0.3, z.z, { count: 18, color: z === exitZone ? '#7fe0ff' : '#ffe680' })
          if (z.id) ui.openZone(z.id)
          else sfx.join()
        } else if (!inside && z.active) {
          z.active = false
          if (z.id) ui.closeZone(z.id)
        }
      }
      if (exitZone.active && !leaving) {
        exitTime += dt
        const left = Math.ceil(SITE.exit.hold - exitTime)
        hud.exitCountdown(`Back to the hub in ${Math.max(1, left)}...`)
        if (Math.random() < 0.3) fx.burst('rise', exitZone.x, 0.2, exitZone.z, { count: 1, power: SITE.exit.r * 0.8, color: '#7fe0ff' })
        if (exitTime >= SITE.exit.hold) {
          leaving = true
          hud.exitCountdown(null)
          onLeave()
        }
      } else {
        exitTime = 0
        hud.exitCountdown(null)
      }
    },
  }
}
