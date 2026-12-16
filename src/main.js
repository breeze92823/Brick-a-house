import { ACESFilmicToneMapping, Clock, Group, PCFSoftShadowMap, PerspectiveCamera, Scene, SRGBColorSpace, Vector3, WebGLRenderer } from 'three'
import { CAMERA, FRAME_CAP, graphicsPreset, MODE_SWITCHING, PHYSICS, RENDER, SITE, SPAWN, SPAWN_FACING, WORLD_MODES } from './config.js'
import * as bloxity from './bloxity.js'
import { inputState, install as installInput, onKey } from './input.js'
import { installTouch } from './touch.js'
import { createPlayerBody, interpolate as interpolatePlayer, player, resetPlayer, respawn, setSpawn } from './player.js'
import { cinematicActive, getYaw, setCameraSensitivity, skipCinematic, syncYawToPlayer, update as updateCamera } from './camera.js'
import { isFirstPerson, onModeChanged, setMode, toggleMode } from './modes.js'
import { bodyCount, collectColliders, initPhysics, setCollidersEnabled, stepPhysics } from './physics.js'
import { createLighting } from './lighting.js'
import { createHub } from './hub/index.js'
import { createHud } from './hud/hud.js'
import { createSiteHud } from './hud/site-hud.js'
import { createFx } from './hub/fx.js'
import { createSite } from './site/index.js'
import { createPlayerFx } from './playerfx.js'
import { createHands } from './viewmodel.js'
import { installUnlock, setNight, sfx } from './audio.js'
import { flush, profile, upgradeValue } from './save.js'
import { createPostFx } from './postfx.js'
import { stepTimeScale, worldScale } from './timescale.js'
import { setNeonBloom } from './propkit.js'
import { buildDefaultCharacter, loadBaseCharacter } from './avatar/character.js'
import { applyProportions, attachEquippedAccessories } from './avatar/loader.js'
import { disposeAnimator, makeAnimator } from './avatar/animator.js'
import { initNet, net, send, sendPose, setGear, setWorld } from './net.js'
import { createLobbyPanel } from './hud/lobby.js'
import { createRemotePlayers } from './remotePlayers.js'
import { createIntegrations } from './integrations.js'
import { setSyncToast } from './sync.js'
import { createCuller } from './cull.js'
import { createGovernor } from './governor.js'
import { createPerfHud } from './perfhud.js'

// Boot order: Bloxity SDK -> renderer -> Rapier (async wasm) -> ground + sky + lighting,
// player body -> avatar (async, swaps in when ready) -> loop. The SDK is optional at every step.
let lighting = null
let renderer = null
let postfx = null
let governor = null

// Settings come from the portal's settings menu (or their defaults offline).
function applySetting(key, value) {
  if (key === 'camera_sensitivity') setCameraSensitivity(value)
  else if (key === 'fullscreen') bloxity.requestFullscreen(value)
  else if (key === 'graphics_quality' && renderer) {
    const next = graphicsPreset(value)
    renderer.shadowMap.enabled = next.shadows
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, next.dpr))
    lighting?.setShadows(next)
    postfx?.configure(next)
    setNeonBloom(next.bloom)
    postfx?.setSize(window.innerWidth, window.innerHeight)
    governor?.reset(next)
  }
}
bloxity.onSetting(applySetting)
bloxity.init()

// --- Renderer ---------------------------------------------------------------
const preset = graphicsPreset(bloxity.settings.graphics_quality)
renderer = new WebGLRenderer({ antialias: preset.antialias, powerPreference: 'high-performance' })
renderer.outputColorSpace = SRGBColorSpace
renderer.toneMapping = ACESFilmicToneMapping
renderer.toneMappingExposure = RENDER.exposure
renderer.shadowMap.enabled = preset.shadows
renderer.shadowMap.type = PCFSoftShadowMap
renderer.setPixelRatio(Math.min(window.devicePixelRatio, preset.dpr))
document.body.appendChild(renderer.domElement)
installInput(() => bloxity.showMenu(), renderer.domElement) // Esc opens the portal menu

const scene = new Scene()
const camera = new PerspectiveCamera(CAMERA.fov, 1, CAMERA.near, CAMERA.far)
scene.add(camera) // first person: the carried bricks ride on the camera
postfx = createPostFx(renderer, scene, camera)
postfx.configure(preset)

function resize() {
  renderer.setSize(window.innerWidth, window.innerHeight)
  postfx.setSize(window.innerWidth, window.innerHeight)
  camera.aspect = window.innerWidth / window.innerHeight
  camera.updateProjectionMatrix()
}
window.addEventListener('resize', resize)
resize()

for (const key of Object.keys(bloxity.settings)) applySetting(key, bloxity.settings[key])

// --- Physics + ground + sky --------------------------------------------------
bloxity.loadingStep('Starting physics')
await initPhysics()

lighting = createLighting(scene, renderer, preset)
governor = createGovernor({ renderer, sun: lighting.sun, onResize: () => postfx.setSize(window.innerWidth, window.innerHeight) })
governor.reset(graphicsPreset(bloxity.settings.graphics_quality))
createPlayerBody()
syncYawToPlayer()
installUnlock() // audio starts on the first tap / key

// --- Hub + build site + HUD ------------------------------------------------------
// The HUD is made first (the hub reports pickups to it); its callbacks reach the hub lazily.
// Two worlds share the origin: the hub and the build site. Each has its own root
// (hidden while you are in the other) and its own fixed colliders (switched off).
const BASE = { walk: PHYSICS.walkSpeed, sprint: PHYSICS.sprintSpeed, jump: PHYSICS.jumpSpeed }
const projected = new Vector3()
let hub = null
let site = null
let hubColliders = []
const fx = createFx(scene, preset) // particle pools + ambient life, shared by both worlds
const playerFx = createPlayerFx(fx)
const hands = createHands(camera) // first-person gloves

function teleport(x, y, z, facing = player.facing) {
  resetPlayer({ x, y, z }, facing)
  syncYawToPlayer()
}

const ui = createHud({
  // PLAY: whoosh onto the first build pad you may join.
  play() {
    const pad = hub?.pads.firstOpen()
    if (!pad) return
    const p = player.renderPosition
    hub.fx.burst('sparkle', p.x, 1.2, p.z, { count: 24, color: '#7fd8ff' })
    teleport(pad.x, 0.4, pad.z + 1.5, Math.PI)
    hub.fx.burst('rise', pad.x, 0.3, pad.z + 1.5, { count: 30, power: 1.2, color: '#7fd8ff' })
    sfx.whoosh()
  },
  spinWheel: (i, done) => hub.wheel.spinTo(i, done),
  wheelBusy: () => !!hub?.wheel.spinning,
  project,
  celebrate(big = false) {
    const p = player.renderPosition
    hub?.fx.burst('confetti', p.x, 2.2, p.z, { count: big ? 80 : 45 })
    hub?.fx.burst('sparkle', p.x, 1.4, p.z, { count: 20 })
    sfx.pop()
  },
  // Upgrades change the player's movement; wins can unlock build pads.
  profileChanged(what) {
    const speed = upgradeValue('speed')
    PHYSICS.walkSpeed = BASE.walk + speed
    PHYSICS.sprintSpeed = BASE.sprint + speed * 1.4
    PHYSICS.jumpSpeed = BASE.jump + upgradeValue('jump')
    if (!what || what.type === 'wins' || what.type === 'load') hub?.pads.refreshLocks()
    if (!what || what.type === 'tool' || what.type === 'load') site?.refresh()
  },
})

// World point -> screen pixels (null when behind the camera, unless `full`, which
// always answers with { x, y, inFront }).
const projOut = { x: 0, y: 0, inFront: true }
function project(x, y, z, full = false) {
  projected.set(x, y, z).applyMatrix4(camera.matrixWorldInverse)
  const inFront = projected.z < 0
  projected.applyMatrix4(camera.projectionMatrix)
  if (!inFront && !full) return null
  const sx = (projected.x * 0.5 + 0.5) * window.innerWidth
  const sy = (-projected.y * 0.5 + 0.5) * window.innerHeight
  if (!full) return { x: sx, y: sy }
  projOut.x = sx
  projOut.y = sy
  projOut.inFront = inFront
  return projOut
}

const playerName = () => {
  const n = bloxity.displayName()
  return n === 'Offline' ? 'You' : n
}
const hubRoot = new Group()
scene.add(hubRoot)
// Plaza lamps (desktop) live in the hub root so they switch off with it.
const hubLighting = {
  ...lighting,
  addLamp(x, y, z, bulb) {
    const light = lighting.addLamp(x, y, z, bulb)
    hubRoot.add(light)
    return light
  },
}
;({ result: hub, colliders: hubColliders } = collectColliders(() => createHub({ scene: hubRoot, worldScene: scene, fx, lighting: hubLighting, playerName, ui })))

const siteHud = createSiteHud({
  onHub: () => leaveSite(),
  onAgain: () => site.again(),
  onSmash: () => site.smash(),
  onSlot: (i) => site?.selectSlot(i),
  onNext: (kind) => (kind === 'hold' ? site?.buyHold() : kind === 'toss' ? site?.buyToss() : ui.open('tools')),
  onTutorialSkip: () => site?.skipTutorial(),
})
site = createSite({ scene, camera, canvas: renderer.domElement, fx, ui, hud: siteHud, project, hands })
setCollidersEnabled(site.colliders, false)
site.onLeave(() => leaveSite())

let travelling = false
// start: the server's `startGame` { teamId, difficulty, members } for a team, null when solo offline.
function goToSite(house, start = null) {
  if (travelling) return
  travelling = true
  ui.setPlayVisible(false)
  ui.transition({
    title: `Heading to ${house.name}...`,
    sub: 'Grab bricks from the pile and build the house!',
    mid() {
      hubRoot.visible = false
      setCollidersEnabled(hubColliders, false)
      setCollidersEnabled(site.colliders, true)
      site.enter(house.id, start?.difficulty, start)
      warmShaders() // the house just built its meshes: compile them behind the fade
      // Teammates share a world, so they see each other on the site (each still builds their own
      // house until the shared site lands); solo players get one of their own.
      setWorld(start?.teamId ? `site-${start.teamId}` : `site-${net.sessionId || 'solo'}`)
      ui.setSiteMode(true)
      setSpawn(SITE.spawn, SITE.spawnFacing)
      setMode(WORLD_MODES.site)
      respawn()
      playerFx.reset(player.renderPosition)
    },
    done() {
      travelling = false
      sfx.whoosh()
      fx.burst('rise', SITE.spawn.x, 0.3, SITE.spawn.z, { count: 30, power: 1.2, color: '#ffd23a' })
    },
  })
}
function leaveSite() {
  if (travelling || !site.active) return
  travelling = true
  ui.transition({
    title: 'Back to the hub...',
    mid() {
      site.exit()
      setWorld('') // back to the hub's crowd
      hub.pads.resume()
      setCollidersEnabled(site.colliders, false)
      setCollidersEnabled(hubColliders, true)
      hubRoot.visible = true
      ui.setSiteMode(false)
      ui.setPlayVisible(true)
      setSpawn(SPAWN, SPAWN_FACING)
      setMode(WORLD_MODES.hub)
      respawn()
      playerFx.reset(player.renderPosition)
    },
    done() {
      travelling = false
      sfx.whoosh()
    },
  })
}
hub.pads.onStart((house, start) => goToSite(house, start))
hub.pads.onPush((x, z) => teleport(x, 0.3, z, Math.PI)) // off a pad you may not join, facing it
// The New Game window: shows while you are in a team on a pad; the host picks the mode in it.
hub.pads.setPanel(
  createLobbyPanel({
    onConfig: (cfg) => send('padConfig', cfg),
    onLeave: () => hub.pads.leaveTeam(),
    toast: (text, kind) => ui.toast(text, kind),
  }),
)

// --- Player avatar ----------------------------------------------------------
// The Bloxity base rig (player.glb; procedural fallback if it fails), dressed
// with the signed-in player's equipped cosmetics and body proportions. It
// rebuilds on customizer edits and sign-in/out.
const playerGroup = new Group()
scene.add(playerGroup)
let avatar = null
let animator = null
let generation = 0
let avatarReady = false

function setAvatar(next) {
  if (avatar) playerGroup.remove(avatar)
  disposeAnimator(animator)
  avatar = next
  playerGroup.add(avatar)
  animator = makeAnimator(avatar)
}

setAvatar(buildDefaultCharacter()) // visible immediately; replaced once the rig loads

async function loadAvatar() {
  // The SDK fires twice per change (optimistic + confirmed); only the newest load may land.
  const mine = ++generation
  try {
    const group = await loadBaseCharacter()
    if (mine !== generation) return
    const equipped = bloxity.authState.user ? bloxity.getEquippedAvatar() : null
    await attachEquippedAccessories(group, equipped, { skinTextureUrl: bloxity.getSkinTextureUrl() })
    if (mine !== generation) return
    applyProportions(group, bloxity.authState.user ? bloxity.getProportions() : null)
    setAvatar(group)
  } finally {
    if (mine === generation) avatarReady = true
  }
}

let signedIn = null
bloxity.subscribeAuth((s) => {
  const now = !!s.user
  if (now !== signedIn) {
    signedIn = now
    loadAvatar() // also runs once at start to swap in the real rig
  }
})
bloxity.onAvatarChanged(loadAvatar)
bloxity.onProportionsChanged(() => applyProportions(avatar, bloxity.getProportions()))
bloxity.onRespawnRequest(respawn)

// --- Multiplayer presence -------------------------------------------------------
// Everyone else in the room (remotePlayers.js), fed by net.js; offline it draws nobody.
const remotes = createRemotePlayers(scene)
const integrations = createIntegrations({
  ui,
  playerGroup,
  remotes,
  getAnimator: () => animator,
  onPause() {
    document.exitPointerLock?.()
    inputState.move.x = inputState.move.z = 0
    inputState.jump = false
  },
})
setSyncToast((text, kind) => ui.toast(text, kind))
initNet()

// --- Modes + keys --------------------------------------------------------------
onModeChanged((mode) => {
  playerGroup.visible = mode !== 'player' // first person: you are the camera
})
if (MODE_SWITCHING) onKey('KeyV', toggleMode)
onKey('KeyN', () => lighting.toggleDayNight())
onKey('KeyR', respawn)
installTouch({ mode: MODE_SWITCHING ? toggleMode : null, day: () => lighting.toggleDayNight(), respawn })

// Any key, click or tap skips a cinematic (to its blend back).
for (const type of ['keydown', 'pointerdown']) {
  window.addEventListener(type, () => {
    if (cinematicActive()) skipCinematic()
  })
}

// --- Small-prop culling + debug readout ----------------------------------------------
// Both worlds are built: register their small props (cull.js). F3 / ?debug shows the readout.
const culler = createCuller(camera, renderer)
culler.register(scene)
const perfHud = createPerfHud({ renderer, governor, culler })
onKey('F3', () => perfHud.toggle())

// --- Shader warm-up -------------------------------------------------------------
// A material's shader compiles the first time it is drawn, which freezes the game
// for a moment (entering the site, the first firework...). Compiling every material
// in the scene up front (hidden worlds included) moves that wait behind the loading
// screen and the travel fade. Synchronous on purpose: compileAsync rejects nothing and
// stalls for good when a material is swapped out before its shader is ready.
let shadersWarm = false
function warmShaders() {
  try {
    renderer.compile(scene, camera)
  } catch (err) {
    console.warn('[main] shader warm-up failed', err)
  }
  shadersWarm = true
}
warmShaders()

// --- Loop -------------------------------------------------------------------
const perf = { physics: 0 } // eased ms per frame spent stepping physics (dev readout)
const clock = new Clock()
let shownLoading = true
let readySince = 0
let lastNight = 0
let saveTimer = 0

// Frame cap (FRAME_CAP, phones): frames are drawn on a fixed 60 Hz schedule, so a
// 90/120 Hz screen draws every 2nd of 3 or every other refresh. The slack absorbs
// refresh-timing jitter so a plain 60 Hz screen never drops a frame.
const frameInterval = FRAME_CAP ? 1000 / FRAME_CAP : 0
let nextFrameAt = 0

renderer.setAnimationLoop((now) => {
  if (frameInterval) {
    if (now < nextFrameAt - frameInterval * 0.25) return
    nextFrameAt = now > nextFrameAt + frameInterval ? now + frameInterval : nextFrameAt + frameInterval
  }
  const dt = Math.min(clock.getDelta(), 0.1) // clamp huge frames (tab switch, breakpoint)
  const elapsed = clock.elapsedTime
  // An ad break holds the whole game still (integrations.js).
  if (integrations.paused) return
  integrations.update(dt, inputState.move.x !== 0 || inputState.move.z !== 0 || inputState.jump)
  stepTimeScale(dt)
  const wdt = dt * worldScale() // world time: slowed for big moments (timescale.js)

  // A cinematic (the house finale) owns the view: the player stands still.
  const cine = cinematicActive()
  if (cine) {
    inputState.move.x = inputState.move.z = 0
    inputState.look.dx = inputState.look.dy = 0
    inputState.jump = false
  }
  const physT0 = performance.now()
  stepPhysics(dt) // runs the player controller + world at the fixed rate, interpolates bodies
  perf.physics = perf.physics * 0.9 + (performance.now() - physT0) * 0.1 // dev readout (__game.perf)
  interpolatePlayer()

  const p = player.renderPosition
  playerGroup.position.set(p.x, p.y, p.z)
  playerGroup.rotation.y = player.facing
  animator?.update(dt, {
    grounded: player.grounded,
    speed: Math.hypot(player.velocity.x, player.velocity.z),
    verticalVelocity: player.velocity.y,
    turn: 0,
  })
  sendPose(p.x, p.y, p.z, player.facing, Math.hypot(player.velocity.x, player.velocity.z))
  setGear(profile.pets.find((e) => e.uid === profile.equippedPet)?.id ?? '', site.carryCode)
  remotes.update(dt, p, elapsed)

  updateCamera(camera, dt)
  hands.update(dt, player, getYaw(), site.carrying, isFirstPerson() && !cine)
  const night = lighting.nightLevel()
  if (Math.abs(night - lastNight) > 0.02 || (night !== lastNight && (night === 0 || night === 1))) {
    lastNight = night
    setNight(night)
  }
  if (site.active) {
    site.update(wdt, elapsed, player, isFirstPerson())
    hub.companions.update(dt, elapsed, player)
  } else hub.update(dt, elapsed, player)
  fx.update(wdt, elapsed, night)
  playerFx.update(dt, player)
  ui.update(dt)
  lighting.update(dt, playerGroup.position)
  culler.update(dt)
  governor.update(dt, !shownLoading && !travelling)
  postfx.render()
  perfHud.update(dt)

  // Playtime counts while the tab is visible; saved every 15 s.
  profile.playtime += dt
  saveTimer += dt
  if (saveTimer > 15) {
    saveTimer = 0
    flush()
  }

  // Loading ends once the scene has drawn, shaders are compiled and the avatar has had
  // its chance (max ~5 s, ~8 s for slow shader compiles).
  if (shownLoading) {
    readySince += dt
    if ((avatarReady || readySince > 5) && (shadersWarm || readySince > 8)) {
      shownLoading = false
      bloxity.notifyFirstFrame()
    }
  }
})

window.addEventListener('beforeunload', bloxity.teardown)

// Dev-only console hook, e.g. __game.teleport(-24, 0, 6, Math.PI / 2)
if (import.meta.env.DEV) {
  window.__game = { governor, culler, net, remotes, player, scene, renderer, camera, postfx, perf, bodies: bodyCount, toggleMode, teleport, profile, ui, hub, site, goToSite: (id = 'cottage') => goToSite(hub.pads.pads.find((p) => p.house.id === id)?.house ?? hub.pads.pads[0].house), leaveSite }
}
