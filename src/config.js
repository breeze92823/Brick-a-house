// Every tunable constant lives here; the rest of src/ holds no theme values.

// --- Identity -------------------------------------------------------------
export const GAME_SLUG = 'brick-a-house' // slug registered on bloxity.io
export const GAME_TITLE = 'Brick a House'

// Forces the Bloxity SDK and avatar CDN to be treated as unavailable (see .env.example).
export const DEV_MODE = import.meta.env.VITE_DEV_MODE === 'true'

// --- Game server (net.js, ../Brick-a-house-backend) ---------------------------
// One URL per Bloxity Legion channel (see .env.example). Empty = the Bloxity SDK resolves the
// endpoint at runtime; `npm run dev` defaults to the local backend.
const SERVER_URL_DEV = import.meta.env.VITE_SERVER_URL_DEV || (import.meta.env.DEV ? 'ws://localhost:2567' : '')
const SERVER_URL_MAIN = import.meta.env.VITE_SERVER_URL_MAIN || ''
export const SERVER_URL = import.meta.env.MODE === 'production' ? SERVER_URL_MAIN : SERVER_URL_DEV
export const NET = {
  retry: 10, // s between connection attempts while the server is unreachable
  poseEvery: 0.1, // s between `pose` messages while moving
  // Remote players (remotePlayers.js).
  follow: 12, // 1/s: how fast a remote eases toward its last pose
  snap: 25, // m: a jump further than this (respawn, teleport, world switch) is not eased
  airborneVy: 1.6, // m/s of eased vertical speed above which a remote plays the airborne pose
  maxDrawn: coarseEarly() ? 10 : 24, // nearest remotes drawn; the rest stay hidden
  maxPets: coarseEarly() ? 6 : 12, // of those, the nearest whose pet is drawn too (a pet is ~15 meshes)
  animFar: 30, // m: remotes further than this animate every `animFarEvery` frames (with the summed dt)
  animFarEvery: 3,
  labelY: 2.45, // m over the feet
  labelH: 0.5, // m tall name tag
  labelColor: '#ffffff',
  labelFar: 70, // m: past this a name tag is a few pixels tall and is not drawn
}
function coarseEarly() {
  return typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches
}

// --- World (metres: +X east, +Z south, +Y up) -------------------------------
export const GROUND_Y = 0
// The ground (world.js): one convex slab of land in a sea. The shoreline sweeps from
// the front edge (-Z) back toward +Z on both wings.
export const BEACH = {
  front: -46, // z of the shoreline at the front edge
  back: 90, // z of the back edge
  halfWidth: 75, // x extent of the wings
  wingZ: 24, // z of the shoreline at the far left/right ends
  gateEdge: 21.5, // half-width of the straight shoreline at the front edge
  depth: 4, // slab thickness above the sea floor
  tile: 18, // m per sand texture tile
  fenceHeight: 3, // invisible wall around the sand so nobody walks into the sea
}
export const WATER = { level: -0.6, size: 1400, color: '#12a9e6', shallow: '#7ff0ff' }
export const SPAWN = { x: 0, y: 0.1, z: 2 } // the middle of the hub plaza
export const SPAWN_FACING = Math.PI // yaw the character faces on spawn (PI = toward -Z)

// --- Player modes (modes.js) -------------------------------------------------
// 'character' = third-person chase cam with the avatar on screen.
// 'player' = first-person, the camera is the player's eyes and the avatar is hidden.
// Each world has a fixed view: the hub is third person (chase cam, avatar on
// screen) and the build site is first person (gloved hands, viewmodel.js);
// main.js switches on travel. Set MODE_SWITCHING to let players swap freely
// (V / CAM / wheel past the inner end).
export const MODES = ['character', 'player']
export const WORLD_MODES = { hub: 'character', site: 'player' }
export const START_MODE = WORLD_MODES.hub
export const MODE_SWITCHING = false

// --- Physics (physics.js, player.js) ------------------------------------------
export const PHYSICS = {
  gravity: -22, // m/s^2 for dynamic bodies and the player
  fixedStep: 1 / 60, // s per physics tick; rendering interpolates between ticks
  // A long frame never runs more ticks than this. Phones keep it low: on a slow
  // phone, extra catch-up ticks make the next frame slower still (a spiral).
  maxSubSteps: coarseEarly() ? 3 : 5,
  walkSpeed: 8, // m/s
  sprintSpeed: 14, // m/s with Shift held
  accel: 70, // m/s^2 toward the target velocity on the ground
  airAccel: 22, // m/s^2 steering while airborne
  decel: 60, // m/s^2 when no key is held
  turnSpeed: 12, // rad/s the body turns toward its heading
  jumpSpeed: 8.5, // m/s
  coyoteTime: 0.1, // s after leaving a ledge a jump still counts
  jumpBuffer: 0.12, // s a jump pressed before landing is remembered
  stepHeight: 0.45, // m autostep
  maxSlope: 50, // degrees the player can walk up
  snapToGround: 0.4, // m the controller stays glued to downward steps and slopes
  pushMass: 80, // kg the character weighs when shoving crates
  killY: -6, // sank this far: respawn
}
export const PLAYER_DIMS = { radius: 0.75, height: 1.8 } // capsule the character controller moves

// --- Look ------------------------------------------------------------------
export const RENDER = { exposure: 1.0 }
// Phones fade the horizon in a little sooner (the island is ~150 m across, so the
// play area looks the same); nothing past the fog is drawn (CAMERA.far).
export const FOG = coarseEarly() ? { near: 140, far: 480 } : { near: 170, far: 650 }
// The two lighting moods lighting.js blends between (key N toggles).
export const TIME_OF_DAY = {
  transition: 2.5, // s to blend day <-> night
  day: {
    zenith: '#1576f0',
    horizon: '#a9e2ff',
    sunColor: '#fff4de',
    // Sun + hemi + env together keep the pale sand (#eed39c) near its own tan;
    // much more and ACES washes it (and the props) out to grey-white.
    sunIntensity: 2.4,
    sunElevation: 55, // degrees above the horizon
    sunAzimuth: 35, // degrees, 0 = from +Z
    hemiSky: '#e4f2ff',
    hemiGround: '#d8c39a',
    hemiIntensity: 0.8,
    envIntensity: 0.45,
    lampIntensity: 0,
    stars: 0,
    exposure: 0.95,
  },
  night: {
    zenith: '#050b22',
    horizon: '#24345e',
    sunColor: '#9fb4ff', // the moon
    sunIntensity: 0.55,
    sunElevation: 38,
    sunAzimuth: -60,
    hemiSky: '#3a4c80',
    hemiGround: '#1a1a22',
    hemiIntensity: 0.35,
    envIntensity: 0.25,
    lampIntensity: 30,
    stars: 1,
    exposure: 1.15,
  },
}
export const LIGHT = {
  // Half-width of the sun's shadow box around the player. Phones use a smaller
  // shadow map (MOBILE_GRAPHICS_CAP), so their box shrinks to match: shadows near
  // the player stay as sharp as on desktop.
  shadowRange: coarseEarly() ? 24 : 40,
  sunDistance: 90, // m from the player to the sun's shadow camera
  lampColor: '#ffb35c',
  lampDistance: 22,
}

// Default (fallback) character look, used only when player.glb cannot load.
export const CHARACTER_COLORS = { skin: '#f2c79a', suit: '#2f6fd0', hair: '#4a2f1c' }

export const MATERIAL_PBR = {
  PLAYER: { roughness: 0.7, metalness: 0 },
  GROUND: { roughness: 0.95, metalness: 0 },
}

// --- Graphics presets, picked by the Bloxity graphics_quality setting ----------
export const GRAPHICS_PRESETS = {
  Low: { shadows: false, shadowMap: 512, antialias: false, dpr: 1, bloom: false, particles: 0.35 },
  Medium: { shadows: true, shadowMap: 1024, antialias: false, dpr: 1.25, bloom: false, particles: 0.6 },
  High: { shadows: true, shadowMap: 2048, antialias: true, dpr: 2, bloom: true, particles: 1 },
  Ultra: { shadows: true, shadowMap: 4096, antialias: true, dpr: 2, bloom: true, particles: 1 },
}

// Bloom (postfx.js): only HDR-bright pixels (above threshold, linear, before
// tone mapping) glow: neon rails, waterfall, VIP gate, particles. Sunlit sand
// stays under the threshold.
export const BLOOM = { strength: 0.6, radius: 0.35, threshold: 2.0 }
// Neon materials (propkit.js): k = HDR colour multiplier with bloom on; with
// bloom off they are capped at plainMax so they stay coloured, not white.
export const NEON = { k: 3.5, plainMax: 1.2 }

// Phones and tablets default to a lighter preset when the portal sends no value,
// and any preset is capped there (a phone at DPR 3 renders 9x the pixels; bloom
// is a full-screen multi-pass blur, so it stays off on phones).
export const COARSE_POINTER = typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches
export const DEFAULT_GRAPHICS = COARSE_POINTER ? 'Medium' : 'High'
// Performance governor (main.js): only while frames stay slow does it step down,
// one rung at a time, and it climbs back once they recover. Rung 1 redraws the
// sun's shadow map every other frame; each later rung lowers the pixel ratio by
// `dprStep`, never under `minDpr` (CSS pixels). The preset itself never changes.
export const GOVERNOR = {
  slowMs: 21, // eased frame time above this counts as slow (under ~48 fps)
  fastMs: 18, // ... and under this as fine again
  slowFor: 1.5, // s of slow frames before stepping down
  fastFor: 8, // s of fine frames before stepping back up (doubles after each bounce, max 64 s)
  dprStep: 0.25,
  minDpr: 1,
}
// Screen-size culling of small props (cull.js): hidden once smaller than this on screen.
export const CULL = {
  every: 0.2, // s between checks
  spritePx: 6, // px tall: a sign or name tag this small cannot be read
  meshPx: 3, // px across for small meshes
  maxRadius: 2.5, // m: only props smaller than this are ever culled (big ones always draw)
  layer: 31, // the camera never draws this layer
}
// Texture anisotropy for the procedural textures (textures.js); phones sample
// fewer taps for the same look at this game's viewing angles.
export const ANISOTROPY = coarseEarly() ? 4 : 8
// Phones render at most this many frames per second (0 = no cap). 90/120 Hz phones
// otherwise heat up and throttle within minutes, and the game then stutters.
export const FRAME_CAP = COARSE_POINTER ? 60 : 0
export const MOBILE_GRAPHICS_CAP = { dpr: 1.5, shadowMap: 1024, particles: 0.6 }

// The preset to render with on this device.
export function graphicsPreset(name) {
  const p = GRAPHICS_PRESETS[name] ?? GRAPHICS_PRESETS[DEFAULT_GRAPHICS]
  if (!COARSE_POINTER) return p
  const cap = MOBILE_GRAPHICS_CAP
  return { ...p, dpr: Math.min(p.dpr, cap.dpr), shadowMap: Math.min(p.shadowMap, cap.shadowMap), bloom: false, particles: Math.min(p.particles, cap.particles) }
}

// --- Touch controls (touch.js) --------------------------------------------------
export const TOUCH = {
  deadZone: 0.12, // fraction of the joystick radius that does nothing
  lookScale: 1.5, // touch drag pixels -> look, relative to a mouse pixel
  pinchPixelsPerNotch: 30, // finger spread change that equals one wheel notch
}

// --- Camera (camera.js) -------------------------------------------------------
export const CAMERA = {
  fov: 70,
  near: 0.1,
  // Just past full fog (FOG.far) and the sky dome (radius 500 m around the player,
  // lighting.js): anything further is invisible anyway. A tighter far plane also
  // gives the depth buffer more precision up close.
  far: coarseEarly() ? 560 : 720,
  startPitch: 0.14, // radians above the horizon (low chase cam)
  minPitch: -0.35,
  maxPitch: 1.25,
  firstPersonPitch: 1.45, // |pitch| limit looking up/down in player mode
  eyeHeight: 0.92, // eye height as a fraction of player height (player mode)
  distance: 12.4, // resting boom length, m
  minDistance: 2.5, // wheel in past this enters player mode
  maxDistance: 26,
  followLerp: 14, // 1/s: the one smoothing stage, on the point the camera follows
  targetHeight: 1.2, // look-at point as a fraction of player height
  lookSensitivity: 0.0026, // rad per pixel of mouse movement
  zoomStep: 0.9, // m per wheel notch
  zoomEase: 12, // 1/s the zoom glides to its target
  speedFov: 6, // degrees the FOV widens at sprint speed
  speedEase: 3, // 1/s the speed framing eases in and out
  clearEase: 6, // 1/s the boom eases back out once a wall stops blocking it
  // Impact feel (camera.kick): a short shake + FOV punch, off under prefers-reduced-motion.
  shake: 1, // overall strength (0 = off)
  shakeAngle: 0.012, // radians of wobble at full trauma
  shakeDecay: 4, // trauma lost per second
  fovKickEase: 10, // 1/s the FOV punch springs back
}

// --- Bloxity (bloxity.js, avatar/) -------------------------------------------------
// SDK setting keys this game listens for; registering a listener makes the control
// appear in the portal's settings menu.
export const SETTINGS = {
  graphics_quality: { def: DEFAULT_GRAPHICS, type: 'enum', values: ['Low', 'Medium', 'High', 'Ultra'] },
  camera_sensitivity: { def: '1', type: 'number', min: 0.1, max: 5 },
  show_fps: { def: 'false', type: 'bool' },
  fullscreen: { def: 'false', type: 'bool' },
  master_volume: { def: '80', type: 'number', min: 0, max: 100 },
  music_volume: { def: '80', type: 'number', min: 0, max: 100 },
  background_transparency: { def: '0.9', type: 'number', min: 0.2, max: 1 },
}

// Rewarded ads (integrations.js). Placement names: lowercase letters, digits, hyphens.
export const ADS = {
  boostMinutes: 10, // x2 coins for watching the 'double-coins' ad
}
// What each video item pays. Ids, names and ad counts are the server's (backend VIDEO_ITEMS).
export const VIDEO_GRANTS = {
  'coin-crate': { coins: 2000 },
  'cash-rush': { boostMinutes: 30 },
  'panda-pal': { pet: 'panda' },
}

// Bloxity leaderboards: ids are permanent. `value` is read from the save (save.js).
export const LEADERBOARDS = [
  { id: 'wins', label: 'Most Wins', order: 'desc', mode: 'best', format: 'number', value: (p) => p.wins },
  { id: 'fastest', label: 'Fastest Build', order: 'asc', mode: 'best', format: 'time', value: (p) => p.bestBuild },
  { id: 'playtime', label: 'Most Playtime', order: 'desc', mode: 'best', format: 'time', value: (p) => p.playtime },
  { id: 'houses', label: 'Houses Built', order: 'desc', mode: 'best', format: 'number', value: (p) => p.housesBuilt },
  { id: 'bricks', label: 'Bricks Laid', order: 'desc', mode: 'best', format: 'compact', value: (p) => p.bricksLaid },
]

// The base rig, measured from player.glb: origin at the feet, 6.4 units tall at bind pose.
export const RIG_HEIGHT = 6.4
// Bind-pose values of the rig nodes the SDK proportions drive.
export const RIG = { armOffsetX: 2, legOffsetX: 0.6, neckOffsetY: 0.6 }
// getProportions() ranges, straight from the SDK spec; clamped before they reach the scene graph.
export const PROPORTIONS = {
  height: { def: 1, min: 0.5, max: 1.6 },
  shoulderWidth: { def: 1, min: 0.5, max: 1.5 },
  armLength: { def: 1, min: 0.05, max: 3 },
  legOffsetX: { def: 1, min: -0.7, max: 5 },
  torsoScaleX: { def: 1, min: 0.3, max: 2 },
  neckHeight: { def: 1, min: 0.94, max: 1.2 },
  headScale: { def: 1, min: 0.3, max: 2.6 },
}

// Procedural animation (avatar/animator.js), ported from Clean Leaves for Loot.
// Rotations are radians in CHARACTER space: +X swings a limb backward, +Y yaws, +Z rolls.
const deg = (d) => (d * Math.PI) / 180
export const ANIM = {
  airborneDelay: 0.07, // s off the ground before the air pose (ignores a step down a ledge)
  // Walk -> run is one cycle at two depths; phase advances with distance travelled.
  locomotion: {
    minFrequency: 0.7,
    maxFrequency: 3.6,
    strideDistance: 3.8, // m per cycle
    idleSpeed: 0.6,
    walkSpeed: 2.5,
    runSpeed: 8,
    sprintSpeed: 13,
    hipSwing: { walk: deg(22), run: deg(42), sprint: deg(56) },
    kneeBend: { walk: deg(30), run: deg(58), sprint: deg(72) },
    armSwing: { walk: deg(18), run: deg(36), sprint: deg(52) },
    elbowBend: { walk: deg(14), run: deg(44), sprint: deg(70) },
    torsoTwist: { walk: deg(4), run: deg(7), sprint: deg(9) },
    torsoLean: { walk: deg(3), run: deg(10), sprint: deg(18) },
    headCounterTwist: { walk: deg(2), run: deg(4), sprint: deg(5) },
    torsoRoll: { walk: deg(2), run: deg(3), sprint: deg(3) },
    bob: { walk: 0.03, run: 0.07, sprint: 0.09 }, // m, on the avatar root
    bankAngle: deg(9),
    bankRate: 8,
  },
  idle: {
    breathFrequency: 0.35,
    breathAmount: deg(1.8),
    breathBob: 0.007,
    basePose: {
      ArmL1: { x: deg(-4), z: deg(8) },
      ArmL2: { x: deg(12) },
      ArmR1: { x: deg(-4), z: deg(-8) },
      ArmR2: { x: deg(12) },
      LegL1: { x: deg(-4) },
      LegR1: { x: deg(4) },
    },
  },
  airborne: {
    rise: {
      LegL1: { x: deg(-38) }, LegR1: { x: deg(8) }, LegL2: { x: deg(62) }, LegR2: { x: deg(40) },
      ArmL1: { x: deg(-40), z: deg(34) }, ArmR1: { x: deg(-30), z: deg(-34) },
      ArmL2: { x: deg(30) }, ArmR2: { x: deg(30) }, Spine1: { x: deg(6) },
    },
    fall: {
      LegL1: { x: deg(-14) }, LegR1: { x: deg(10) }, LegL2: { x: deg(22) }, LegR2: { x: deg(18) },
      ArmL1: { x: deg(-70), z: deg(40) }, ArmR1: { x: deg(-60), z: deg(-40) },
      ArmL2: { x: deg(20) }, ArmR2: { x: deg(20) }, Spine1: { x: deg(-4) },
    },
    velocityReference: 8, // m/s vertical speed that reads as fully rising / falling
  },
  landing: {
    duration: 0.16,
    pose: {
      LegL1: { x: deg(-34) }, LegR1: { x: deg(-34) }, LegL2: { x: deg(58) }, LegR2: { x: deg(58) },
      ArmL1: { x: deg(-18), z: deg(20) }, ArmR1: { x: deg(-18), z: deg(-20) }, Spine1: { x: deg(14) },
    },
    bobY: -0.2,
  },
  transitions: { toLocomotion: 0.14, toAirborne: 0.12, toLanding: 0.06 }, // s to blend a pose change
}

export const FONT_FAMILY = 'Fredoka'

export function clamp(n, min, max) {
  return n < min ? min : n > max ? max : n
}

// Coerce one raw SDK string against its SETTINGS entry.
export function coerceSetting(key, raw) {
  const spec = SETTINGS[key]
  if (!spec) return raw
  const value = raw === '' || raw == null ? spec.def : raw
  if (spec.type === 'bool') return value === 'true' || value === true
  if (spec.type === 'enum') return spec.values.includes(value) ? value : spec.def
  const n = Number(value)
  return clamp(Number.isFinite(n) ? n : Number(spec.def), spec.min, spec.max)
}

// =============================================================================
// --- The hub (src/hub/, src/hud/, src/audio.js, src/save.js) ----------------
// =============================================================================
// Positions are metres from the plaza centre (+X east, -Z north = toward the
// build pads you face on spawn). Every structure turns to face the plaza.

export const HUB = {
  groundRadius: 64, // the dirt clearing
  fenceRadius: 60, // invisible wall keeping players in the clearing
  grassSize: 520, // the grass plane the forest stands on
  forest: { count: 230, inner: 66, outer: 150, seed: 31 },
  hills: { count: 26, inner: 165, outer: 230, seed: 77 },
  clouds: { count: 18, height: [70, 120], radius: [140, 320], drift: 1.6 },
  plaza: { inner: 7, hazard: 7.7, brick: 15.5, curb: 16.2, lamps: 8, lampRadius: 17.2 },
  colors: {
    dirt: '#9a7552',
    dirtDark: '#7c5b3f',
    grass: '#58b847',
    concrete: '#d9d6cf',
    curb: '#b9b6b0',
    hazardA: '#ffd21f',
    hazardB: '#1d2230',
    brick: '#c9553b',
    mortar: '#e9d8c4',
    wood: '#b8763f',
    woodDark: '#7a4a26',
    chevron: '#38e06a',
    padOpen: '#1fb8ff',
    padLocked: '#ff3048',
    padJoined: '#36f07a',
    padClaimed: '#ff3048', // another player is picking a mode on it (red, like a locked pad)
    padJoinable: '#ff9d1f', // a team is forming: step on to join
  },
}

// Build pads (north). Standing on one joins it; a full or solo pad counts down,
// then the build starts (the build mode itself is not in the game yet).
export const BUILD_PADS = {
  z: -31,
  size: 7,
  countdown: 8, // s once someone is on the pad
  list: [
    { id: 'cottage', name: 'THE COTTAGE', x: -19.5, max: 4, needWins: 0, roof: '#e2513b', wall: '#f4e3c3', sky: '#7fd0ff' },
    { id: 'bungalow', name: 'THE BUNGALOW', x: -6.5, max: 4, needWins: 0, roof: '#3b7de2', wall: '#ffffff', sky: '#9fe2ff' },
    { id: 'villa', name: 'THE VILLA', x: 6.5, max: 4, needWins: 0, roof: '#7a3be2', wall: '#ffe9c9', sky: '#ffcf8f' },
    { id: 'penthouse', name: 'THE PENTHOUSE', x: 19.5, max: 4, needWins: 0, roof: '#232a3d', wall: '#bfe6ff', sky: '#c18fff' },
    // Bigger, more complex houses: a two-floor mansion and a castle with a flat roof and
    // battlements. Every pad is open to everyone (needWins 0); a value above 0 would lock it (red).
    { id: 'mansion', name: 'THE MANSION', x: 32.5, max: 4, needWins: 0, roof: '#1f6b4a', wall: '#fff3dc', sky: '#9fffd0' },
    { id: 'castle', name: 'THE CASTLE', x: -32.5, max: 4, needWins: 0, roof: '#5a5f73', wall: '#d8d2c4', sky: '#ffb18f' },
  ],
}

// Team lobbies on the build pads (hub/pads.js, backend lobby.ts). Difficulty ids match the
// backend's LOBBY_DIFFICULTIES; `mult` scales the Coins and Wins a build pays and `needWins` gates it
// (Wins only, never premium currency).
export const LOBBY = {
  difficulties: [
    { id: 'normal', label: 'NORMAL', mult: 1, needWins: 0 },
    { id: 'medium', label: 'MEDIUM', mult: 2.25, needWins: 10 },
    { id: 'hard', label: 'HARD', mult: 4.5, needWins: 30 },
  ],
  // New Game window (hud/lobby.js): team sizes by seat count (only those up to the pad's max can
  // be picked). Timings match the backend's LOBBY_CONFIG_MS / LOBBY_START_MS (they only drive its bar).
  modes: [
    { size: 1, label: 'SOLO' },
    { size: 2, label: 'DUO' },
    { size: 3, label: 'TRIO' },
    { size: 4, label: 'SQUAD' },
  ],
  // Shared build site (site/teamBuild.js): each crew slot's colour (teammates' hologram pieces,
  // the team strip). Your own pieces stay SITE.colors.ghost.
  teamColors: ['#4fc3ff', '#ff6ad5', '#7dff5c', '#ff9d1f'],
  busyEvery: 5, // s between `siteBusy` pings while grabbing bricks (keeps the idle check off)
  pickSeconds: 45,
  startSeconds: 10,
  pushOut: 1.3, // m in front of a pad you may not join: where you are put back
  retry: 1.2, // s before a refused pad request is sent again while you still stand on it
}

// Stalls round the plaza. Walking onto the glowing mat in front opens its window.
export const STALLS = [
  { id: 'upgrades', title: 'UPGRADES', x: 31, z: -5, roof: '#2f7fff', sign: '#2f9bff', props: 'gears' },
  { id: 'rewards', title: 'REWARDS', x: -21, z: 31, roof: '#e23b3b', sign: '#ff5a3c', props: 'gifts' },
  { id: 'pets', title: 'PETS', x: -32, z: 15, roof: '#3fc24a', sign: '#5ad13c', props: 'eggs' },
  { id: 'classes', title: 'CLASSES', x: -34, z: 0, roof: '#9b3fe2', sign: '#b35cff', props: 'hats' },
]

export const LANDMARKS = {
  wheel: { x: 34, z: 10 },
  garage: { x: 29, z: 27 },
  leaderboards: { x: 44, z: -8 }, // moved east to make room for the Mansion pad
  titleSign: { x: 10, z: 39 },
  crane: { x: -2, z: 49, height: 30, jib: 24 },
  news: { x: -6, z: 37 },
  cashHour: { x: -31, z: -17 },
}

// --- Economy: everything is bought with Coins (earned) or Wins (won by building). ---
// Premium currency is never used anywhere in the game (project rule).
export const ECONOMY = {
  startCoins: 500,
  coinPickup: { count: 14, value: 15, respawn: 45, radius: [18, 54] }, // floating coins round the hub
  cashHour: { multiplier: 2, minutes: 15 }, // the first 15 minutes of every hour pay double
}

export const DAILY_REWARDS = [250, 400, 600, 800, 1000, 1500, 3000] // day 7 also gives a Golden Egg
export const DAILY = { cooldownHours: 20, streakResetHours: 48 }
export const PLAYTIME_GIFTS = [ // minutes played this session -> coins
  { minutes: 2, coins: 150 },
  { minutes: 5, coins: 300 },
  { minutes: 10, coins: 600 },
  { minutes: 20, coins: 1200 },
  { minutes: 30, coins: 2000 },
]

// Spin the wheel: one free spin per cooldown, more for Coins. `weight` = odds.
export const WHEEL = {
  freeEveryMinutes: 15,
  spinPrice: 400,
  spinSeconds: 4.6,
  prizes: [
    { label: '100', kind: 'coins', amount: 100, color: '#ff4d5e', weight: 22 },
    { label: '+1 WIN', kind: 'wins', amount: 1, color: '#ffb020', weight: 8 },
    { label: '250', kind: 'coins', amount: 250, color: '#ffe23d', weight: 20 },
    { label: 'x2 CASH', kind: 'boost', minutes: 5, color: '#4cd964', weight: 12 },
    { label: '500', kind: 'coins', amount: 500, color: '#2fc6ff', weight: 16 },
    { label: 'EGG', kind: 'egg', egg: 'brick', color: '#5b7cff', weight: 10 },
    { label: '1000', kind: 'coins', amount: 1000, color: '#b45cff', weight: 9 },
    { label: '5000', kind: 'coins', amount: 5000, color: '#ff5fc0', weight: 3 },
  ],
}

// Pets: hatched from eggs at the Pets stall, follow you and add to every coin reward.
export const PETS = {
  puppy: { name: 'Puppy', rarity: 'Common', bonus: 0.05, body: '#b5774a', accent: '#7a4a2a', shape: 'dog' },
  kitty: { name: 'Kitty', rarity: 'Common', bonus: 0.05, body: '#a9b0bc', accent: '#ffffff', shape: 'cat' },
  fox: { name: 'Fox', rarity: 'Uncommon', bonus: 0.1, body: '#f07a2a', accent: '#ffffff', shape: 'fox' },
  bunny: { name: 'Bunny', rarity: 'Uncommon', bonus: 0.1, body: '#f4f1ec', accent: '#ffb3c6', shape: 'bunny' },
  panda: { name: 'Panda', rarity: 'Rare', bonus: 0.2, body: '#f7f7f7', accent: '#1c1c22', shape: 'bear' },
  robopup: { name: 'Robo Pup', rarity: 'Epic', bonus: 0.35, body: '#6f86a8', accent: '#3cf0ff', shape: 'robot' },
  goldpup: { name: 'Golden Pup', rarity: 'Legendary', bonus: 0.6, body: '#ffc93c', accent: '#fff3b0', shape: 'dog' },
}
export const RARITY_COLORS = { Common: '#c9d3e0', Uncommon: '#5ee07a', Rare: '#3fb2ff', Epic: '#c45cff', Legendary: '#ffc21f' }
export const EGGS = {
  brick: { name: 'Brick Egg', price: 750, color: '#d9603f', spots: '#ffd9b0', odds: { puppy: 40, kitty: 35, fox: 15, bunny: 10 } },
  golden: { name: 'Golden Egg', price: 4000, color: '#ffc93c', spots: '#fff7d6', odds: { fox: 30, bunny: 28, panda: 26, robopup: 13, goldpup: 3 } },
}

// Trowels: titles shown over your head (Coins only).
export const TROWELS = [
  { id: 'bronze', name: 'BRONZE TROWEL', price: 1500, color: '#e08a4a' },
  { id: 'silver', name: 'SILVER TROWEL', price: 6000, color: '#dfe6f0' },
  { id: 'gold', name: 'GOLD TROWEL', price: 25000, color: '#ffd23a' },
  { id: 'diamond', name: 'DIAMOND TROWEL', price: 90000, color: '#6fe8ff' },
]

// Boosts sold in the shop (Coins).
export const BOOSTS = [
  { id: 'cash2', name: 'x2 Cash', minutes: 10, price: 1800, desc: 'Double coins for 10 minutes' },
  { id: 'cash2long', name: 'x2 Cash (long)', minutes: 30, price: 4800, desc: 'Double coins for 30 minutes' },
]

// The limited-time crate on the left of the HUD (Coins; it refreshes every `cycleMinutes`).
export const OFFER = { name: 'Builder Crate', price: 3500, cycleMinutes: 20, coins: 1500, egg: 'golden', boostMinutes: 10 }

// Permanent upgrades (Coins). Each level costs base * growth^level.
export const UPGRADES = [
  { id: 'speed', name: 'Walk Speed', icon: 'boot', max: 5, base: 600, growth: 1.9, step: 0.7, desc: '+0.7 m/s walk and run speed' },
  { id: 'jump', name: 'Jump Power', icon: 'spring', max: 5, base: 500, growth: 1.9, step: 0.6, desc: '+0.6 m/s jump' },
  { id: 'luck', name: 'Coin Bonus', icon: 'coin', max: 5, base: 900, growth: 2.0, step: 0.1, desc: '+10% coins from everything' },
  { id: 'bricks', name: 'Brick Carry', icon: 'brick', max: 5, base: 800, growth: 2.0, step: 2, desc: '+2 bricks carried per trip' },
  { id: 'workers', name: 'Hire Builders', icon: 'hat', max: 8, base: 1500, growth: 1.8, step: 60, desc: '+60 coins an hour while you are away', unlock: 1 },
  { id: 'vault', name: 'Offline Vault', icon: 'clock', max: 4, base: 2500, growth: 2.2, step: 4, desc: '+4 hours of away earnings (up to 24 h)', unlock: 2 },
]
// Welcome back (sync.js / hud.js): coins for the time away, from rent on every house you have
// built plus hired builders (UPGRADES workers), capped at baseHours + the Offline Vault. Coming
// back after comebackDays or more also gives a Golden Egg and a x2 Cash boost. Coins only.
export const OFFLINE = { minMinutes: 10, baseHours: 8, perHour: 40, rentPerHouse: 12, rentCap: 600, comebackDays: 3, comebackBoost: 30 }

// Quests board (hud QUESTS window): three at a time from the pool, each paying Coins; a claimed
// quest is replaced by the next one of the same slot, scaled up by `grow` each round.
// stat = the profile counter that moves it (questStats in save.js).
export const QUESTS = {
  grow: 1.6,
  pool: [
    { id: 'lay', text: 'Lay {n} bricks', stat: 'bricksLaid', n: 60, coins: 400 },
    { id: 'build', text: 'Finish {n} houses', one: 'Finish a house', stat: 'housesBuilt', n: 1, coins: 600 },
    { id: 'perfect', text: 'Hit {n} PERFECT lays', stat: 'perfects', n: 15, coins: 500 },
    { id: 'shiny', text: 'Lay {n} shiny bricks', stat: 'shinies', n: 3, coins: 700 },
    { id: 'drop', text: 'Drop {n} bricks on the Team Stack', stat: 'dropped', n: 20, coins: 450 },
    { id: 'stars', text: 'Earn {n} house stars', stat: 'stars', n: 3, coins: 800 },
  ],
}

// Rebirth (QUESTS window): once you have `needWins` Wins (rising by `perRebirth` each time) you
// may reset Coins, tools, upgrades and machines for a permanent +`bonus` coin multiplier each
// time, plus a starter purse. Wins, pets, classes and houses built are kept.
export const REBIRTH = { needWins: 40, perRebirth: 40, bonus: 0.25, startCoins: 2000 }

// Easy at first: hub buttons and offers appear as you build (houses built).
export const UNLOCKS = { pets: 1, crate: 2, rebirthHint: 10 } // houses built before PETS / the crate show, and before the Rebirth panel is shown early

// Build-site tutorial: a card that walks a new player through the loop, one step at a time
// (profile.tutorial = steps finished). Players who have built a house before start at `veteranFrom`
// (they know grab + lay: only the Team Stack is new). `grab` = bricks in hand to pass step 1;
// `reward` = Coins for finishing it (never premium currency). Text per input: desktop / touch.
export const TUTORIAL = {
  grab: 3,
  reward: 150,
  veteranFrom: 2,
  steps: [
    { id: 'grab', title: 'GRAB BRICKS', desk: 'Walk to the brick pile. Click a brick, or hold <kbd>E</kbd>', touch: 'Walk to the brick pile. Tap a brick, or hold GRAB' },
    { id: 'lay', title: 'LAY A BRICK', desk: 'Aim at a glowing spot on the house and click', touch: 'Aim at a glowing spot on the house and tap PLACE' },
    { id: 'drop', title: 'DROP BRICKS', desk: 'At the yellow TEAM STACK pallet, press <kbd>Q</kbd> to drop your bricks', touch: 'At the yellow TEAM STACK pallet, tap DROP to drop your bricks', need: 'Grab some plain bricks first, then bring them to the TEAM STACK' },
    { id: 'take', title: 'PICK THEM BACK UP', desk: 'At the TEAM STACK, click or hold <kbd>E</kbd> to grab bricks', touch: 'At the TEAM STACK, tap GRAB to grab bricks', need: 'Make room in your hands first: lay a brick on the house' },
  ],
}

// Machines (garage): build faster once build mode lands. Coins only.
export const MACHINES = [
  { id: 'wheelbarrow', name: 'Wheelbarrow', price: 0, speed: 1, color: '#2f7fff' },
  { id: 'buggy', name: 'Brick Buggy', price: 2500, speed: 1.3, color: '#4cd964' },
  { id: 'loader', name: 'Mini Loader', price: 9000, speed: 1.7, color: '#ff8a1f' },
  { id: 'dumptruck', name: 'Dump Truck', price: 24000, speed: 2.4, color: '#ffd21f' },
]

// Classes (Wins only): perks for build mode.
export const CLASSES = [
  // build = laying speed multiplier at a build site, coins = multiplier on build coins.
  { id: 'bricklayer', name: 'Bricklayer', wins: 0, perk: 'The classic. Steady hands, no frills.', color: '#e2513b', build: 1, coins: 1 },
  { id: 'architect', name: 'Architect', wins: 8, perk: '+15% build speed on walls.', color: '#3b7de2', build: 1.15, coins: 1 },
  { id: 'foreman', name: 'Foreman', wins: 20, perk: '+25% coins from every build.', color: '#ffb020', build: 1, coins: 1.25 },
  { id: 'master', name: 'Master Builder', wins: 50, perk: '+40% build speed and +25% coins.', color: '#b45cff', build: 1.4, coins: 1.25 },
]

// Codes typed in the News window.
export const CODES = {
  WELCOME: { coins: 500 },
  BRICKS: { spins: 1 },
  EGG: { egg: 'brick' },
}

export const NEWS = {
  title: 'UPDATE 1.0',
  lines: [
    'The Hub is open! Explore, spin the wheel and hatch pets.',
    'BUILD SITES ARE OPEN! Step on a pad, haul bricks, raise a house.',
    'New: the Tool Shop at every build site (coins only).',
    'Cash Hour: the first 15 minutes of every hour pay x2 coins.',
    'Codes: WELCOME, BRICKS, EGG',
  ],
}

// Audio (audio.js): everything is synthesised, no files.
export const AUDIO = {
  master: 0.8,
  music: 0.34,
  sfx: 0.75,
  ambience: 0.35,
  bpm: 108,
  hearing: 14, // m: world sounds are full volume inside this, then fade
}

// =============================================================================
// --- The build site (src/site/, src/hud/site-hud.js) -------------------------
// =============================================================================
// Where a build pad sends you. It shares the scene origin with the hub: switching
// worlds hides one root and disables its colliders. Positions are metres from the
// yard centre; the exit tunnel is south (+Z), you arrive facing north (-Z).
export const SITE = {
  spawn: { x: 0, y: 0.1, z: 31 },
  spawnFacing: Math.PI,
  yard: 46, // half-size of the walled yard (inner cliff face)
  cliff: { tiers: 3, height: [7, 11], seed: 21 },
  forest: { count: 150, seed: 44 },
  mountains: { count: 22, seed: 9 },
  // A stepped pyramid of stacked bricks on a yellow pallet base. `side` = bottom
  // course width (a multiple of 0.6), each course steps in 0.3 m a side. You aim
  // at a brick (within `reachRay` m of your eyes) and click/tap to pull it out.
  pile: { x: -12, z: 2, side: 6.6, reach: 3.4, reachRay: 7.5 },
  crane: { x: -23, z: -9, height: 24, jib: 24, load: 120, minLoad: 25, tumble: 7, kickRange: 30 }, // a delivery runs once minLoad bricks are missing; tumble = bricks knocked off the heap by a drop; the camera kicks within kickRange m
  house: { x: 13, z: -5, margin: 3.2 }, // plot centre; you lay bricks anywhere within margin of the slab
  shop: { x: -6, z: -31 },
  mixer: { x: 26, z: 18 },
  exit: { x: 0, z: 43.5, r: 2.6, hold: 1.4 }, // stand in the tunnel mouth this long to leave
  baseCarry: 5,
  grabInterval: 0.22, // s between grabs while holding GRAB (Hand)
  layInterval: 0.34, // s per carried brick laid (Hand, before speed multipliers)
  // Laying: click / tap the glowing yellow slot on the house to place the brick
  // you carry there (within `reach` m of your eyes; standing in the zone, E or the
  // PLACE button also fill it). Holding to keep placing is a one-off unlock
  // bought with Coins (never premium currency).
  place: { reach: 12, holdPrice: 10 }, // cooldown between placements = layInterval / lay speed
  flight: 0.42, // s a piece takes from your stack to the wall
  trialSeconds: 90,
  milestones: [0.25, 0.5, 0.75],
  stageBonus: 2, // Coins for each finished build stage (wall course, gables, roof third) = this x coinsPerBrick
  // Toss Mode (a one-off unlock, Coins only): T / right-click / the TOSS button
  // throws your top brick. Aimed within `assist` rad of the slot (and `range`
  // m) it lobs onto it (flight time = time.base + time.perM x distance);
  // otherwise it flies straight out. Within `magnet` m of the slot it snaps in
  // and is laid; a miss bounces, then pops back into your stack. Throws from
  // `shots[i][0]` m or more pay x`shots[i][1]` Coins.
  toss: {
    price: 250,
    interval: 0.3,
    speed: 16,
    gravity: 16,
    assist: 0.26,
    range: 30,
    magnet: 2.2,
    time: { base: 0.45, perM: 0.045 },
    shots: [[9, 1.5, 'LONG SHOT!'], [16, 2, 'MEGA SHOT!']],
  },
  // Golden bonus slot: in `chance` of the build stages one brick's slot glows
  // orange-gold; laying a brick there pays x`mult` Coins (stacks with shiny
  // bricks and the combo).
  bonusSlot: { chance: 0.6, mult: 3, color: '#ff9d1f', hover: '#ffc56b' },
  // A shiny brick landing: world slow motion [seconds, time scale] per kind (gold, diamond, rainbow).
  shinySlowmo: [null, [0.5, 0.3], [0.55, 0.25], [0.9, 0.18]],
  // House complete: slow motion on the last brick, then the camera circles the
  // house (letterboxed, any key / tap skips) while the windows light up, flowers
  // grow round the slab and the fireworks go off; the reward pops after it.
  // Wrecking ball (SMASH IT! on the end panel): the ball drops in beside the
  // finished house and swings through it; every piece becomes a loose brick
  // (Rapier bodies for the nearest maxBodies, a cheap fall for the rest).
  // Pieces within blast.radius m fly along the swing; the rest crumble in a
  // wave (crumble.delay + perM x distance). REBUILD then pays rebuildBonus x
  // Coins on every brick of that build (Coins only).
  wreck: {
    maxBodies: { desktop: 160, touch: 70 },
    rest: 0.35, // s a brick must lie still before it turns into a fixed body (still holds others up, costs ~nothing)
    settle: 3.5, // s after the blow: every body is removed and the bricks stay where they lie (bounds the physics cost)
    ball: { radius: 1.15, pivotAbove: 9, startAngle: 1.2, gravity: 15, drop: 0.9, swingTime: 4.2, keep: 0.45 },
    blast: { radius: 3.8, speed: 13, lift: 4 },
    crumble: { delay: 0.3, perM: 0.06, speed: 2.4, out: 4.5 }, // out: m/s outward from the middle, scaled by height (walls topple outward)
    orbit: { duration: 5.5, spin: 0.55 },
    rebuildBonus: 1.25,
  },
  finale: { slowmo: [1, 0.2], orbit: { duration: 5.5, spin: 1.35 * Math.PI }, fireworks: 7 },
  // Timing ring: while you can lay, a ring shrinks onto the slot and restarts
  // after every placement. Press as it meets the slot: |phase - 1| <= perfect
  // = PERFECT (combo +1, x perfectMult Coins), <= good = GOOD (combo kept),
  // else OK (the brick is still laid at the base price; the combo resets).
  // Hold-to-Place repeats are not graded and quietly end the combo.
  // period (s) = cooldown x perCooldown, clamped to [min, max].
  timing: {
    period: { min: 0.5, max: 0.85, perCooldown: 1.8 },
    perfect: 0.09,
    good: 0.22,
    perfectMult: 1.25,
    // [combo, Coins multiplier, flight trail: 1 sparkle, 2 fire, 3 blue-hot]
    combo: [[3, 1.25, 1], [6, 1.5, 2], [10, 2, 3]],
  },
  // Shiny bricks, set at random into the pile (re-rolled every visit and when the
  // crane puts a brick back). Each pays `mult` x the house's coinsPerBrick when
  // laid, and keeps its look in your hands and in the wall. Rarer = richer; the
  // average brick pays about x1.7 (0.915 + 0.06*5 + 0.02*15 + 0.005*40).
  special: {
    gold: { name: 'GOLD', chance: 0.06, mult: 5, color: '#f2bc00', text: '#ffe066', glint: '#fff1a0' },
    diamond: { name: 'DIAMOND', chance: 0.02, mult: 15, color: '#1ec8f0', text: '#7ff6ff', glint: '#b8fbff' },
    rainbow: { name: 'RAINBOW', chance: 0.005, mult: 40, color: '#c04dff', text: '#ff8cff', glint: '#ffd6ff' }, // colour = its sparkles; the brick itself cycles the hues
  },
  // The house door: wide enough for the player (capsule 1.5 m) and it swings open on its own
  // when you come near (`open` m from the doorway), shut when you walk off.
  door: { width: 2.1, open: 3.4, angle: 1.85, speed: 5 },
  // Scaffolding goes up by itself as the walls rise: a level (walkable deck with a rail and a
  // ramp up to it) every `every` courses, once the walls are `from` courses high, always one
  // level under the course being laid. It comes down in the finale.
  scaffold: { from: 4, every: 4, gap: 0.2, deck: 1.5, rail: 1.05, ramp: 1.6, pipe: '#c9ced8', plank: '#c98a4a', toe: '#ffd21f' },
  // Team Stack: a pallet by the house. DROP (Q / the touch DROP button) unloads your plain bricks
  // onto it; anyone can grab from it (much closer to the wall than the pile). In a team the count
  // is the server's, and a teammate who uses your bricks pays you `helperShare` of their Coins.
  stack: { side: -1, out: 3.2, capacity: 80, shown: 48, reach: 3, helperShare: 0.3, color: '#ffd21f' },
  // House rating after a build (1-3 stars): par seconds per brick needed, and the PERFECT share.
  stars: { parPerBrick: 1.6, perfectShare: 0.35, coins: [0, 0.15, 0.35] }, // coins = bonus share of the house reward
  colors: {
    pile: ['#c9553b', '#b84a33', '#d8664a', '#a94430', '#c05a3c'],
    stone: ['#6f7f9e', '#64738f', '#7a89a6', '#5d6a85', '#8594ad'],
    cap: ['#4fae48', '#5cbc52', '#46a142'],
    asphalt: '#4a4d55',
    concrete: '#c9c6bf',
    slab: ['#d2d2d0', '#c6c6c3', '#b4b4b0'], // house foundation: base, mottle, edge line
    ghost: '#ffe45c', // the course still to lay (aim at any of it)
    slot: '#ffd21f', // the block under your crosshair (your next brick fills it)
    slotHover: '#fff07a',
    guide: '#ffd21f',
    zone: '#b6ff3a',
  },
}

// One plan per build pad (ids match BUILD_PADS). The house goes up on a raised
// concrete slab in chunky toy blocks (0.5 m courses, 0.5 m thick walls, random
// 1-3 m lengths). w x d = outer wall footprint (m), rows = wall courses,
// needed = bricks you must carry to finish. blocks = [colour, weight, style]
// (style 'brick' paints a red-brick pattern on the block). seed fixes the layout.
// Coins are "earned" (multipliers apply), Wins are given on completion.
export const SITE_HOUSES = {
  cottage: {
    w: 10, d: 8.5, rows: 6, needed: 50, seed: 11,
    blocks: [['#f7c51e', 4], ['#3ccfe8', 3], ['#b9432e', 3, 'brick'], ['#c41fd3', 1], ['#e4e4e0', 1], ['#f2902a', 1]],
    roof: '#e2513b', trim: '#ffffff', door: '#3b7de2', coinsPerBrick: 8, milestoneCoins: 120, coins: 500, wins: 1,
  },
  bungalow: {
    w: 12, d: 9.5, rows: 6, needed: 75, seed: 23,
    blocks: [['#3ccfe8', 3], ['#2f86e8', 2], ['#f1f1ec', 2], ['#f7c51e', 2], ['#d39a5c', 2, 'brick'], ['#2fd6b8', 1]],
    roof: '#2f6fe0', trim: '#ffffff', door: '#e2513b', coinsPerBrick: 10, milestoneCoins: 220, coins: 900, wins: 2,
  },
  villa: {
    w: 13, d: 10.5, rows: 8, needed: 110, seed: 37,
    blocks: [['#f1efe9', 4], ['#f7c51e', 2], ['#ff7ab8', 2], ['#c41fd3', 1], ['#d8c8ae', 2, 'brick'], ['#3ccfe8', 1]],
    roof: '#7a3be2', trim: '#ffd23a', door: '#7a3be2', coinsPerBrick: 13, milestoneCoins: 400, coins: 1600, wins: 3,
  },
  penthouse: {
    w: 14, d: 11.5, rows: 10, needed: 160, seed: 53,
    blocks: [['#3a4256', 3, 'brick'], ['#2fd6c6', 2], ['#5ff0ff', 1], ['#c41fd3', 2], ['#f7c51e', 1], ['#e8432e', 1]],
    roof: '#232a3d', trim: '#5ff0ff', door: '#ffd23a', coinsPerBrick: 17, milestoneCoins: 700, coins: 2800, wins: 5,
    floors: [5], // a second storey: a floor of tiles laid after wall course 5
  },
  // Two storeys, wide, a big gable roof.
  mansion: {
    w: 18, d: 13, rows: 12, needed: 260, seed: 71, floors: [6],
    blocks: [['#fff3dc', 4], ['#f1d9b5', 3], ['#2fd6b8', 1], ['#b9432e', 2, 'brick'], ['#ffd23a', 1], ['#7fd0ff', 1]],
    roof: '#1f6b4a', trim: '#ffffff', door: '#1f6b4a', coinsPerBrick: 22, milestoneCoins: 1100, coins: 4500, wins: 8,
  },
  // A stone keep: three storeys, a flat roof ringed with battlements instead of gables.
  castle: {
    w: 16, d: 16, rows: 14, needed: 380, seed: 89, floors: [5, 10], roofStyle: 'flat',
    blocks: [['#a9a396', 4], ['#8f8a80', 3], ['#c2bcae', 2], ['#6f6a62', 1, 'brick'], ['#d8d2c4', 2]],
    roof: '#5a5f73', trim: '#3a2f25', door: '#7a4a26', coinsPerBrick: 28, milestoneCoins: 1600, coins: 7000, wins: 12,
  },
}

// Tools (Tool Shop at the site, Coins only). carry = extra bricks per trip,
// grab = bricks per grab, lay = laying speed multiplier. Extras: reach = m added to how far you
// can grab from the pile, magnet = Toss Mode snap radius multiplier, twin = chance a placement
// lays a second block of the same course for free. Listed in price order: the shop shows only
// what you own plus the next TOOL_SHOP.ahead (the rest are "???" padlocks), so a new player
// sees one or two choices, not ten.
export const TOOLS = [
  { id: 'hand', name: 'Hand', price: 0, carry: 0, grab: 1, lay: 1, color: '#ffd23a', desc: 'Your trusty hands.' },
  { id: 'bucket', name: 'Mason Bucket', price: 1200, carry: 10, grab: 1, lay: 1.2, color: '#2f9bff', desc: '+10 carry, a bit faster laying' },
  { id: 'tongs', name: 'Brick Tongs', price: 2200, carry: 6, grab: 2, lay: 1.3, reach: 3, color: '#ff8a1f', desc: 'Grab 2 at once from 3 m further away' },
  { id: 'trowel', name: 'Steel Trowel', price: 3500, carry: 6, grab: 2, lay: 2, color: '#c9d3e0', desc: 'Grab 2 at once, x2 laying' },
  { id: 'backpack', name: 'Brick Backpack', price: 6000, carry: 25, grab: 2, lay: 2.2, color: '#e2513b', desc: '+25 carry: fewer trips to the pile' },
  { id: 'drill', name: 'Power Drill', price: 9000, carry: 15, grab: 3, lay: 2.6, color: '#38e06a', desc: '+15 carry, grab 3, x2.6 laying' },
  { id: 'mortargun', name: 'Mortar Gun', price: 15000, carry: 18, grab: 3, lay: 3, magnet: 2, color: '#b45cff', desc: 'x3 laying, tossed bricks snap in from 2x as far' },
  { id: 'laser', name: 'Laser Level', price: 22000, carry: 22, grab: 4, lay: 3.4, twin: 0.35, color: '#ff3b6b', desc: 'Grab 4, x3.4 laying, 35% chance to lay 2 blocks' },
  { id: 'golden', name: 'Golden Multi-Tool', price: 32000, carry: 30, grab: 5, lay: 4, twin: 0.2, color: '#ffc21f', desc: '+30 carry, grab 5, x4 laying' },
  { id: 'robot', name: 'Robo Arms', price: 75000, carry: 45, grab: 6, lay: 5, twin: 0.5, reach: 2, magnet: 1.5, color: '#4fd8ff', desc: 'Grab 6, x5 laying, lays 2 blocks half the time' },
]
export const TOOL_SHOP = { ahead: 2, pedestals: 4 } // unowned tools you can see / buy; pedestals at the stall
