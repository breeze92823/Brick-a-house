import {
  AdditiveBlending,
  BoxGeometry,
  IcosahedronGeometry,
  MeshLambertMaterial,
  Color,
  DoubleSide,
  DynamicDrawUsage,
  Group,
  InstancedMesh,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  Object3D,
  PlaneGeometry,
  Quaternion,
  Vector3,
} from 'three'
import { SITE } from '../config.js'
import { RAPIER, addFixed, removeCollider, world } from '../physics.js'
import { mulberry32, paintFade, paintPavement, toTexture } from '../textures.js'
import { canvas, paintBanner } from '../hub/paint.js'
import { canvasSprite } from '../hub/kit.js'
import { sfx } from '../audio.js'
import { kick } from '../camera.js'
import { SPECIALS, UNIT_BOX, easeOutBack, shinyBrickMesh } from './kit.js'
import { createScaffold } from './scaffold.js'

// The house you build. A plan is generated brick by brick from the house spec
// (running-bond walls with a door and window openings, gable ends, a tiled
// roof, a chimney); every piece is an instance of one unit box. Built pieces
// are one instanced mesh whose `count` is the number landed; a hologram of the
// whole plan (same matrices) hides each piece as it lands and glows brightest
// where the next pieces go. Pieces fly from your stack on an arc and snap in.
// Door and window frames pop in once the course above them is done, and the
// walls get colliders that rise with the finished courses.

const BH = 0.5 // course height
const T = 0.5 // wall thickness
const GAP = 0.04 // the thin dark joint between blocks
const FOUND = 0.4 // slab height (under PHYSICS.stepHeight, so you walk onto it)
const LIP = 0.35 // slab beyond the walls
const LENS = [1, 1.5, 1.5, 2, 2, 2.5, 3] // block lengths (m), picked at random
const FLIGHT_POOL = 128
// Landing feel: a laid piece squashes and springs back; laid pieces nearby bob
// in a ripple that travels out from it (CPU, only the few animating instances).
const SQUASH_DUR = 0.36 // s
const RIPPLE_DUR = 0.24 // s each neighbour's bob lasts
const RIPPLE_R = 1.6 // m (gap between blocks) the ripple reaches
const RIPPLE_AMP = 0.07 // m bob height next to the new piece
const RIPPLE_SPEED = 14 // m/s the ripple travels
// Stage done (a wall course, the gables, a third of the roof): a warm light
// sweeps along it in laying order while its pieces bob in a travelling wave.
const SWEEP_DUR = 0.85 // s for the light to run the whole stage
const SWEEP_W = 0.18 // width of the bright band (fraction of the stage)
const STAGE_BOB = 0.12 // m
const GLOW = new Color('#ffe9a0')
const SLOT_COLOR = new Color(SITE.colors.slot)
const BONUS_COLOR = new Color(SITE.bonusSlot.color)
const BONUS_HOVER = new Color(SITE.bonusSlot.hover)
const RAINBOW_SWEEP = 1.5 // s for the rainbow glint to run the whole house
const RAINBOW_RINGS = ['#ff4d5e', '#ff8a1f', '#ffd23a', '#38e06a', '#2fc6ff', '#b45cff']
// Finale: windows glow warm, the chimney smokes, flowers pop up round the slab.
const WINDOW_DAY = new Color('#1d4a7a')
const WINDOW_LIT = new Color('#ffc864')
const FLOWER_COLORS = ['#ff5d8f', '#ffd23a', '#ffffff', '#b45cff', '#ff8a1f', '#5cc8ff']
const FLOWER_STEP = 0.55 // m between flowers
const FLOWER_GROW = 1.4 // s for the wave of flowers to go round
const SLOT_HOVER = new Color(SITE.colors.slotHover)

const o = new Object3D()
const v = new Vector3()
const qa = new Quaternion()
const qb = new Quaternion()
const qs = new Quaternion()
const m4 = new Matrix4()
const axis = new Vector3()
const scaleV = new Vector3()
const tint = new Color()

// --- Plan --------------------------------------------------------------------------------
// Pieces are in laying order and grouped into layers (one wall course all the
// way round, one gable row, one roof row, ...): the hologram shows the layer
// you are on, like a chalk line of the course still to lay.
function makePlan(spec) {
  const { w, d, rows } = spec
  const rand = mulberry32(spec.seed ?? 7)
  const pieces = []
  const layers = []
  const endLayer = () => {
    if (pieces.length > (layers[layers.length - 1] ?? 0)) layers.push(pieces.length)
  }

  // Block palette (weighted); never the same colour twice in a row.
  const pal = spec.blocks.map(([c, wgt = 1, style]) => ({ color: new Color(c), wgt, style: style === 'brick' ? 2 : 1 }))
  const sumW = pal.reduce((a, b) => a + b.wgt, 0)
  let prev = null
  const pick = () => {
    let r = rand() * sumW
    let b = pal[pal.length - 1]
    for (const q of pal) if ((r -= q.wgt) <= 0) {
      b = q
      break
    }
    return b
  }
  const block = () => {
    let b = pick()
    if (b === prev && pal.length > 1) b = pick()
    prev = b
    return { color: b.color.clone().offsetHSL(0, 0, (rand() - 0.5) * 0.05), style: b.style }
  }

  // Openings: a door in the front, window bands every 4 courses.
  const openings = []
  const doorTop = Math.min(4, rows - 2)
  openings.push({ wall: 'front', u: 0, width: SITE.door.width, r0: 0, r1: doorTop, kind: 'door' })
  for (let b = 2; b + 1 <= rows - 2; b += 4) {
    const win = (wall, u) => openings.push({ wall, u, width: 1.5, r0: b, r1: b + 1, kind: 'window' })
    const fx = Math.max(2.6, w * 0.3)
    win('front', -fx)
    win('front', fx)
    if (b > doorTop) win('front', 0)
    for (const u of w >= 11 ? [-w * 0.3, 0, w * 0.3] : [-w * 0.25, w * 0.25]) win('back', u)
    for (const u of d >= 10 ? [-d * 0.22, d * 0.22] : [0]) {
      win('right', u)
      win('left', u)
    }
  }

  // Walls: axis 'x' walls run along x at a fixed z, 'z' walls between them. The
  // corners interlock: even courses the x walls run the full width, odd ones the z walls.
  const zi = d / 2 - T / 2
  const xi = w / 2 - T / 2
  const walls = [
    { id: 'front', axis: 'x', at: zi, dir: 1, normal: [0, 0, 1] },
    { id: 'right', axis: 'z', at: xi, dir: -1, normal: [1, 0, 0] },
    { id: 'back', axis: 'x', at: -zi, dir: -1, normal: [0, 0, -1] },
    { id: 'left', axis: 'z', at: -xi, dir: 1, normal: [-1, 0, 0] },
  ]

  const addBlock = (wall, u, len, y) => {
    const x = wall.axis === 'x' ? u : wall.at
    const z = wall.axis === 'x' ? wall.at : u
    const b = block()
    pieces.push({ x, y, z, sx: wall.axis === 'x' ? len : T - GAP, sy: BH - GAP, sz: wall.axis === 'x' ? T - GAP : len, rz: 0, color: b.color, style: b.style })
  }
  // Blocks of one course over [a, b] minus the given holes, in walking order.
  const course = (wall, a, b, holes, y) => {
    const solid = []
    let s = a
    for (const [h0, h1] of holes.sort((p, q) => p[0] - q[0])) {
      if (h0 > s) solid.push([s, Math.min(h0, b)])
      s = Math.max(s, h1)
    }
    if (s < b) solid.push([s, b])
    const out = []
    for (const [s0, s1] of solid) {
      if (s1 - s0 < 0.2) continue
      let c = s0
      while (c < s1 - 1e-6) {
        let len = LENS[Math.floor(rand() * LENS.length)]
        if (s1 - (c + len) < 0.7) len = s1 - c // no slivers at the end
        if (len > 3.4) len = (s1 - c) / 2
        out.push([c + len / 2, len - GAP])
        c += len
      }
    }
    if (wall.dir < 0) out.reverse()
    for (const [u, len] of out) addBlock(wall, u, len, y)
  }

  const rowEnd = []
  const floors = [] // { row, start, end, y }: upper floors laid as tiles after their wall course
  const marks = [] // [end, label]: the build stages in laying order
  for (let r = 0; r < rows; r++) {
    const y = FOUND + r * BH + BH / 2
    const xFull = r % 2 === 0
    for (const wall of walls) {
      const half = wall.axis === 'x' ? (xFull ? w / 2 : w / 2 - T) : xFull ? d / 2 - T : d / 2
      const holes = openings.filter((op) => op.wall === wall.id && r >= op.r0 && r <= op.r1).map((op) => [op.u - op.width / 2, op.u + op.width / 2])
      course(wall, -half, half, holes, y)
    }
    rowEnd.push(pieces.length)
    endLayer()
    marks.push([pieces.length, `WALL ROW ${r + 1}/${rows}`])
    // An upper floor: tiles inside the walls, 1 cm clear of their inner faces.
    if (spec.floors?.includes(r + 1) && r + 1 < rows) {
      const start = pieces.length
      const iw = w - T * 2 - 0.02
      const idp = d - T * 2 - 0.02
      const nx = Math.max(2, Math.round(iw / 2.2))
      const nz = Math.max(2, Math.round(idp / 2.2))
      const fy = FOUND + (r + 1) * BH + 0.07
      const floorColor = new Color(spec.floor ?? '#c9a77c')
      for (let a2 = 0; a2 < nz; a2++) {
        for (let b2 = 0; b2 < nx; b2++) {
          const tx = -iw / 2 + (iw / nx) * (b2 + 0.5)
          const tz = -idp / 2 + (idp / nz) * (a2 + 0.5)
          pieces.push({ x: tx, y: fy, z: tz, sx: iw / nx - GAP, sy: 0.14, sz: idp / nz - GAP, rz: 0, color: floorColor.clone().offsetHSL(0, 0, (rand() - 0.5) * 0.06 + ((a2 + b2) % 2) * 0.03), style: 1 })
        }
      }
      floors.push({ row: r, start, end: pieces.length, y: fy, w: iw, d: idp })
      endLayer()
      marks.push([pieces.length, `FLOOR ${floors.length + 1} DONE!`])
    }
  }
  const wallsEnd = pieces.length
  const flat = spec.roofStyle === 'flat'

  // Gable ends (front and back), stepping in under the roof line.
  const wallTop = FOUND + rows * BH
  const half = w / 2
  const rise = flat ? 1.25 : half * 0.62
  const gRows = flat ? 0 : Math.floor(rise / BH)
  for (let j = 0; j < gRows; j++) {
    const hw = half * (1 - ((j + 1) * BH) / rise) + 0.1
    if (hw < 0.4) break
    const y = wallTop + j * BH + BH / 2
    course(walls[0], -hw, hw, [], y)
    course(walls[2], -hw, hw, [], y)
    endLayer()
  }
  const gableEnd = pieces.length

  const roofBase = new Color(spec.roof)
  if (flat) {
    // Flat roof: big tiles over the whole top (1 cm above the walls), then battlements round the edge.
    const nx = Math.max(2, Math.round(w / 2.4))
    const nz = Math.max(2, Math.round(d / 2.4))
    for (let a2 = 0; a2 < nz; a2++) {
      for (let b2 = 0; b2 < nx; b2++) {
        pieces.push({ x: -w / 2 + (w / nx) * (b2 + 0.5), y: wallTop + 0.08, z: -d / 2 + (d / nz) * (a2 + 0.5), sx: w / nx - GAP, sy: 0.14, sz: d / nz - GAP, rz: 0, color: roofBase.clone().offsetHSL(0, 0, (rand() - 0.5) * 0.08), style: 1 })
      }
      if (a2 === Math.floor(nz / 2) - 1) endLayer()
    }
    endLayer()
    const roofEnd = pieces.length
    const my = wallTop + 0.16 + 0.31
    const merlon = (x, z, sx, sz) => {
      const b = block()
      pieces.push({ x, y: my, z, sx, sy: 0.6, sz, rz: 0, color: b.color, style: b.style })
    }
    const step = 1.6
    for (const sg of [1, -1]) {
      const n = Math.floor((w - 0.8) / step)
      for (let i = 0; i <= n; i++) merlon(-w / 2 + 0.4 + (i * (w - 0.8)) / n, sg * (d / 2 - T / 2), 0.8, T - GAP)
    }
    endLayer()
    for (const sg of [1, -1]) {
      const n = Math.floor((d - 0.8 - T * 2) / step)
      for (let i = 0; i <= n; i++) merlon(sg * (w / 2 - T / 2), -d / 2 + T + 0.4 + (i * (d - 0.8 - T * 2)) / Math.max(1, n), T - GAP, 0.8)
    }
    endLayer()
    pieces.forEach((p, i) => (p.id = i))
    return finishPlan({ pieces, layers, openings, walls, rowEnd, wallsEnd, gableEnd: wallsEnd, wallTop, rise, rows, floors, flat, marks: [...marks, [roofEnd, 'ROOF DONE!']] })
  }

  // Roof: tile rows from the eaves up (both sides make one layer); then the ridge.
  const ov = 0.5
  const alpha = Math.atan(rise / half)
  const ca = Math.cos(alpha)
  const sa = Math.sin(alpha)
  const lift = 0.2
  const eaveY = wallTop - ov * Math.tan(alpha)
  const slope = (half + ov) / ca
  const pitch = 0.62
  const nr = Math.ceil((slope - 0.1) / pitch)
  const span = d + ov * 2
  const nz = Math.max(2, Math.round(span / 1.3))
  const step = span / nz
  // Rows overlap like shingles: odd rows sit a little proud and a little
  // shorter, so no two tiles ever share a face (no Z-fighting).
  const roofRowEnd = []
  for (let i = 0; i < nr; i++) {
    const s = Math.min(0.35 + i * pitch, slope - 0.35)
    const up = lift + (i % 2) * 0.035
    const sz = step - 0.04 - (i % 2) * 0.02
    for (const sg of [-1, 1]) {
      for (let k = 0; k < nz; k++) {
        const z = -span / 2 + step * (k + 0.5)
        const tint = roofBase.clone().offsetHSL(0, 0, (rand() - 0.5) * 0.08 - (i % 2) * 0.035)
        pieces.push({ x: sg * (half + ov - s * ca + sa * up), y: eaveY + s * sa + ca * up, z, sx: 0.72, sy: 0.14, sz, rz: -sg * alpha, color: tint, style: 1 })
      }
    }
    endLayer()
    roofRowEnd.push(pieces.length)
  }
  const ridgeColor = roofBase.clone().offsetHSL(0, 0, -0.12)
  for (let k = 0; k < nz; k++) {
    const z = -span / 2 + step * (k + 0.5)
    pieces.push({ x: 0, y: wallTop + rise + lift / ca + 0.06, z, sx: 0.7, sy: 0.22, sz: step - 0.03, rz: 0, color: ridgeColor, style: 1 })
  }
  endLayer()
  // Chimney on the right slope, in red-brick blocks.
  const chx = half * 0.42
  const chz = -d * 0.2
  const roofY = wallTop + rise - chx * Math.tan(alpha) + lift / ca
  const chColor = new Color('#b9432e')
  const ch = (x, z, sx, sz, y) => pieces.push({ x, y, z, sx, sy: BH - GAP, sz, rz: 0, color: chColor.clone().offsetHSL(0, 0, (rand() - 0.5) * 0.06), style: 2 })
  for (let r = 0; r < 4; r++) {
    const y = roofY - 0.5 + r * BH + BH / 2
    if (r % 2) {
      ch(chx - 0.27, chz, 0.5, 1.06, y)
      ch(chx + 0.27, chz, 0.5, 1.06, y)
    } else {
      ch(chx, chz - 0.27, 1.06, 0.5, y)
      ch(chx, chz + 0.27, 1.06, 0.5, y)
    }
    endLayer()
  }
  pieces.push({ x: chx, y: roofY - 0.5 + 4 * BH + 0.08, z: chz, sx: 1.3, sy: 0.16, sz: 1.3, rz: 0, color: new Color('#5a606c'), style: 1 })
  endLayer()

  // Stable ids: a piece keeps its plan index as `id` even after pickSlot swaps it (team builds
  // and the server name pieces by it).
  pieces.forEach((p, i) => (p.id = i))
  marks.push([gableEnd, 'GABLES DONE'])
  for (let k = 1; k <= 3; k++) marks.push([roofRowEnd[Math.max(0, Math.ceil((nr * k) / 3) - 1)] ?? gableEnd, `ROOF ${k}/3`])
  return finishPlan({ pieces, layers, openings, walls, rowEnd, wallsEnd, gableEnd, wallTop, rise, rows, floors, flat, marks })
}

// Layer ends per piece and the build stages, each celebrated when its last piece lands: every
// wall course, each upper floor, the gables, then the roof (the ridge + chimney, or a castle's
// battlements, finish the house in the finale).
function finishPlan(plan) {
  const { pieces, layers, marks } = plan
  // Per piece: the end of its layer (the hologram shows up to there).
  const layerEnd = new Int32Array(pieces.length)
  let a = 0
  for (const e of layers) {
    layerEnd.fill(e, a, e)
    a = e
  }

  // Build stages, each celebrated when its last piece lands: every wall course,
  // the gables, then the roof in thirds (the ridge + chimney finish the house).
  const stages = []
  let from = 0
  for (const [end, label] of marks) {
    if (end > from) stages.push({ start: from, end, label })
    from = Math.max(from, end)
  }
  delete plan.marks
  return { ...plan, layerEnd, stages }
}

// Frame parts for one opening, in its own space: [du, dv, dn, su, sv, sn, kind]
// (kind: 0 trim, 1 glass, 2 door leaf, 3 knob).
function openingParts(op) {
  const W = op.width - GAP
  const H = (op.r1 - op.r0 + 1) * BH
  const t = 0.12
  const deep = T + 0.08
  const parts = [
    [-W / 2 + t / 2, 0, 0, t, H, deep, 0],
    [W / 2 - t / 2, 0, 0, t, H, deep, 0],
    [0, H / 2 - t / 2, 0, W, t, deep, 0],
  ]
  if (op.kind === 'door') {
    parts.push([0, -t / 2, 0.04, W - t * 2, H - t, 0.12, 2])
    parts.push([W * 0.28, -0.05, 0.14, 0.11, 0.11, 0.14, 3])
  } else {
    parts.push([0, -H / 2 + 0.06, 0.1, W + 0.3, 0.12, T + 0.3, 0])
    parts.push([0, 0, 0, 0.07, H - t, 0.12, 0])
    parts.push([0, 0.05, 0, W - t * 2, 0.07, 0.12, 0])
    parts.push([0, 0, 0, W - t * 2 - 0.02, H - t * 2 - 0.02, 0.06, 1]) // glass 1 cm inside the trim
  }
  return { parts, W, H }
}

// --- Ghost (hologram) material --------------------------------------------------------------
// Only the layer you are on shows: pieces before uSlot1 (laid, in flight, or in
// the current slot, which has its own yellow mesh) and from uGhostEnd on are
// hidden. Pale, see-through yellow; overlapping faces read brighter at the ends.
function ghostMaterial(uniforms) {
  // White: each instance's colour (ghost.setColorAt) is the hologram colour, SITE.colors.ghost.
  const m = new MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.5, depthWrite: false, side: DoubleSide })
  m.onBeforeCompile = (shader) => {
    shader.uniforms.uSlot1 = uniforms.uSlot1
    shader.uniforms.uGhostEnd = uniforms.uGhostEnd
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nuniform float uSlot1;\nuniform float uGhostEnd;')
      .replace(
        '#include <project_vertex>',
        `#include <project_vertex>
        float gid = float(gl_InstanceID);
        if (gid < uSlot1 || gid >= uGhostEnd) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);`,
      )
  }
  m.customProgramCacheKey = () => 'site-ghost-layer'
  return m
}

const TURN_AFTER = 5 // s a laid shiny brick (gold / diamond / rainbow) shines before it becomes a normal brick
const PLAIN = SITE.colors.pile // a normal brick's clay colours

export function createHouse(root, fx) {
  const hx = SITE.house.x
  const hz = SITE.house.z
  const group = new Group()
  group.position.set(hx, 0, hz)
  root.add(group)

  const uniforms = { uSlot1: { value: 0 }, uGhostEnd: { value: 0 } }
  // The slot the next brick fills: translucent yellow copies of its pieces.
  const slotMat = new MeshBasicMaterial({ color: SITE.colors.slot, transparent: true, opacity: 0.5, depthWrite: false })
  let slotMesh = null
  let slotStart = -1
  let hover = false
  let boxes = null // per piece world AABB: minX, minY, minZ, maxX, maxY, maxZ
  let posOf = null // piece id -> its current index in plan.pieces (pickSlot swaps pieces)
  const ghostColor = new Color(SITE.colors.ghost)
  // Teammates' aims (team builds): piece id -> their team colour, painted on that hologram block.
  let claims = new Map()
  let slotEnd = 0
  const ghostMat = ghostMaterial(uniforms)
  const trimMat = new MeshStandardMaterial({ color: '#ffffff', roughness: 0.6 })
  const glassMat = new MeshStandardMaterial({ color: '#a9e4ff', roughness: 0.08, metalness: 0.4, emissive: '#1d4a7a', emissiveIntensity: 0.5, transparent: true, opacity: 0.82 })
  // Poured concrete: one smooth slab per texture (its only joint is the rim).
  const [slabBase, slabAlt, slabEdge] = SITE.colors.slab
  const pave = paintPavement({ base: slabBase, alt: slabAlt, joint: slabEdge }, 512, 1, 99)
  const slabMat = new MeshStandardMaterial({ map: toTexture(pave.color, { srgb: true }), roughness: 0.9 })
  // The zone edge: a lime glow that fades upward off the ground.
  const fade = toTexture(paintFade('#ffffff'), { srgb: true })
  const zoneMat = new MeshBasicMaterial({ color: SITE.colors.zone, map: fade, transparent: true, opacity: 0.6, blending: AdditiveBlending, depthWrite: false, side: DoubleSide })
  const zoneFill = new MeshBasicMaterial({ color: SITE.colors.zone, transparent: true, opacity: 0.08, blending: AdditiveBlending, depthWrite: false })
  const zoneStrip = new MeshBasicMaterial({ color: SITE.colors.zone, transparent: true, opacity: 0.4, blending: AdditiveBlending, depthWrite: false })

  // Stage sweep: additive copies of the finished stage's pieces, lit in turn.
  const glowMat = new MeshBasicMaterial({ color: '#ffffff', transparent: true, blending: AdditiveBlending, depthWrite: false })
  let glowMesh = null
  let sweep = null // { start, n, t, dur, rainbow }
  let bonus = false // the slot is the golden bonus slot
  let stems = null
  let heads = null
  let flowerT = -1 // s since the finale started (-1: not yet)
  let lit = 0 // 0..1 window glow
  let smokeTimer = 0
  // Wreck: every laid piece as a loose brick (Rapier body, or a cheap fall past
  // the body cap). The built mesh itself draws them.
  let debris = null // { items, t, fade }
  let wrecked = false
  let bonusSpark = 0
  let stageIdx = 0 // the next stage to finish
  let lastListener = 0
  const turning = [] // { i, t }: laid pieces still showing the carried brick, s until they turn

  // Flying pieces (world space).
  const fly = shinyBrickMesh(FLIGHT_POOL)
  fly.instanceMatrix.setUsage(DynamicDrawUsage)
  fly.frustumCulled = false
  fly.castShadow = true
  fly.count = 0
  fly.setColorAt(0, new Color())
  root.add(fly)
  const flights = Array.from({ length: FLIGHT_POOL }, () => ({ on: false, i: 0, t: 0, dur: 0, p0: new Vector3(), p1: new Vector3(), mid: new Vector3(), q0: new Quaternion(), q1: new Quaternion(), s0: new Vector3(), s1: new Vector3(), spin: new Vector3(), special: 0, trail: 0, lead: false }))
  // Combo flight trails (level 1-3): gold sparkles, fire, blue-hot.
  const TRAILS = [null, ['#ffe27a', '#fff3a0'], ['#ff8a1f', '#ffd23a', '#ff4d2e'], ['#7fe8ff', '#ffffff', '#4fb8ff']]

  // House name + percent above the plot.
  const labelCanvas = canvas(1024, 128)
  const label = canvasSprite(labelCanvas, 1.3)

  let plan = null
  let spec = null
  let real = null
  let ghost = null
  let frames = null
  let glass = null
  let base = null
  let openings = [] // { op, parts, shown, t, start, count, glassStart, glassCount, center: Vector3, normal }
  let colliders = []
  let fixedColliders = []
  let floorColliders = []
  let floorsBuilt = 0
  // The front door swings open on its own when you come near (SITE.door): a spring on its angle.
  let doorAngle = 0
  let doorVel = 0
  let doorOpen = false
  const scaffold = createScaffold(group, fx, hx, hz)
  // Per piece landing animation: time since start (< 0 = waiting) and ripple
  // amplitude (0 = the landing squash). `anim` lists the animating pieces.
  let animT = null
  let animAmp = null
  let animOn = null
  const anim = []
  let lastKick = 0
  let builtRows = -1
  let landed = 0
  let launched = 0
  let lastSound = 0
  let lastPct = -1
  let name = ''
  const centerWorld = new Vector3(hx, 0, hz)
  let halfW = 0
  let halfD = 0

  function disposeMeshes() {
    for (const m of [real, ghost, frames, glass, base, slotMesh, glowMesh, stems, heads]) {
      if (!m) continue
      group.remove(m)
      if (m.isInstancedMesh) {
        m.dispose()
        if (m.geometry !== UNIT_BOX) m.geometry.dispose() // shiny meshes own a copy of the box
      }
      else m.traverse((c) => c.geometry?.dispose())
    }
    real = ghost = frames = glass = base = slotMesh = glowMesh = stems = heads = null
  }

  function setWallColliders(rows) {
    for (const c of colliders) removeCollider(c)
    colliders = []
    if (rows <= 0 || !plan) return
    const h = Math.min(rows, plan.rows) * BH
    const y = FOUND + h / 2
    const { w, d } = spec
    const add = (hx2, hz2, cx, cz) => colliders.push(addFixed(RAPIER.ColliderDesc.cuboid(hx2, h / 2, hz2), { x: hx + cx, y, z: hz + cz }))
    const door = plan.openings[0]
    const dl = door.u - door.width / 2
    const dr = door.u + door.width / 2
    const zi = d / 2 - T / 2
    add((dl + w / 2) / 2, T / 2, (-w / 2 + dl) / 2, zi)
    add((w / 2 - dr) / 2, T / 2, (dr + w / 2) / 2, zi)
    add(w / 2, T / 2, 0, -zi)
    add(T / 2, d / 2, w / 2 - T / 2, 0)
    add(T / 2, d / 2, -(w / 2 - T / 2), 0)
  }

  // Upper floors become walkable once their last tile is down.
  function syncFloors() {
    const n = plan && !debris ? plan.floors.filter((f) => f.end <= landed).length : 0
    if (n === floorsBuilt) return
    floorsBuilt = n
    for (const c of floorColliders) removeCollider(c)
    floorColliders = []
    for (let i = 0; i < n; i++) {
      const f = plan.floors[i]
      floorColliders.push(addFixed(RAPIER.ColliderDesc.cuboid(f.w / 2, 0.07, f.d / 2), { x: hx, y: f.y, z: hz }))
    }
  }

  function placeOpening(e, k) {
    // k = pop scale 0..1+ (overshoots)
    const s = Math.max(0.0001, k)
    for (let j = 0; j < e.parts.length; j++) {
      const [du0, dv, dn0, su, sv, sn, kind] = e.parts[j]
      let du = du0
      let dn = dn0
      let ry = 0
      // The door leaf + knob swing inward about the hinge on the left jamb.
      if (e.op.kind === 'door' && (kind === 2 || kind === 3) && doorAngle > 0.001) {
        const ru = du0 - e.hingeU
        const rn = dn0 - e.hingeN
        const c = Math.cos(doorAngle)
        const sa = Math.sin(doorAngle)
        du = e.hingeU + ru * c + rn * sa
        dn = e.hingeN - ru * sa + rn * c
        ry = doorAngle
      }
      const along = e.op.wall === 'front' || e.op.wall === 'back'
      const nx = e.normal[0]
      const nz = e.normal[2]
      const x = e.center.x + (along ? du : 0) * s + nx * dn * s
      const z = e.center.z + (along ? 0 : du) * s + nz * dn * s
      const y = e.center.y + dv * s
      o.position.set(x, y, z)
      o.rotation.set(0, ry, 0)
      o.scale.set((along ? su : sn) * s, sv * s, (along ? sn : su) * s)
      o.updateMatrix()
      if (kind === 1) glass.setMatrixAt(e.glassIndex, o.matrix)
      else frames.setMatrixAt(e.frameIndex + e.frameOrder[j], o.matrix)
    }
    frames.instanceMatrix.needsUpdate = true
    glass.instanceMatrix.needsUpdate = true
  }

  function paintLabel(pct) {
    paintBanner(labelCanvas, `${name}  ${pct}%`, pct >= 100 ? '#8dff9a' : '#ffffff', '#10203a')
    label.refresh()
  }

  const api = {
    group,
    get total() {
      return plan ? plan.pieces.length : 0
    },
    get landed() {
      return landed
    },
    get launched() {
      return launched
    },
    get progress() {
      return plan ? landed / plan.pieces.length : 0
    },
    get done() {
      return !!plan && landed >= plan.pieces.length
    },
    get remaining() {
      return plan ? plan.pieces.length - launched : 0
    },
    center: centerWorld,
    // Is (x, z) inside the build zone round the slab?
    inZone(x, z) {
      const m = SITE.house.margin
      return Math.abs(x - hx) < halfW + m && Math.abs(z - hz) < halfD + m
    },
    get topY() {
      return plan ? plan.wallTop + plan.rise : 4
    },

    build(houseSpec, houseName) {
      this.clear()
      disposeMeshes()
      spec = houseSpec
      name = houseName
      plan = makePlan(spec)
      halfW = spec.w / 2 + LIP
      halfD = spec.d / 2 + LIP
      const N = plan.pieces.length
      real = shinyBrickMesh(N)
      ghost = new InstancedMesh(UNIT_BOX, ghostMat, N)
      boxes = new Float32Array(N * 6)
      posOf = new Int32Array(N)
      claims = new Map()
      animT = new Float32Array(N)
      animAmp = new Float32Array(N)
      animOn = new Uint8Array(N)
      anim.length = 0
      plan.pieces.forEach((p, i) => {
        o.position.set(p.x, p.y, p.z)
        o.rotation.set(0, 0, p.rz)
        o.scale.set(p.sx, p.sy, p.sz)
        o.updateMatrix()
        real.setMatrixAt(i, o.matrix)
        ghost.setMatrixAt(i, o.matrix)
        ghost.setColorAt(i, ghostColor)
        posOf[p.id] = i
        real.setColorAt(i, p.color)
        real.setStyle(i, p.style)
        // Rotated (roof) pieces: the box round the rotated extent.
        const c = Math.abs(Math.cos(p.rz))
        const sn = Math.abs(Math.sin(p.rz))
        const ex = (c * p.sx + sn * p.sy) / 2
        const ey = (sn * p.sx + c * p.sy) / 2
        const ez = p.sz / 2
        boxes.set([hx + p.x - ex, p.y - ey, hz + p.z - ez, hx + p.x + ex, p.y + ey, hz + p.z + ez], i * 6)
      })
      real.castShadow = true
      real.receiveShadow = true
      // Bounds from the whole plan: they are computed once, and count starts at 0.
      real.computeBoundingSphere()
      ghost.computeBoundingSphere()
      real.count = 0
      ghost.renderOrder = 2
      // Big enough for one brick's worth of pieces (+ the last brick's leftovers).
      slotMesh = new InstancedMesh(UNIT_BOX, slotMat, Math.ceil(N / spec.needed) * 2 + 8)
      slotMesh.instanceMatrix.setUsage(DynamicDrawUsage)
      slotMesh.frustumCulled = false
      slotMesh.count = 0
      slotMesh.renderOrder = 3
      group.add(real, ghost, slotMesh)
      // Big enough for the whole house (the rainbow glint runs over every laid piece).
      glowMesh = new InstancedMesh(UNIT_BOX, glowMat, N)
      glowMesh.instanceMatrix.setUsage(DynamicDrawUsage)
      glowMesh.setColorAt(0, tint.setRGB(0, 0, 0))
      glowMesh.frustumCulled = false
      glowMesh.count = 0
      glowMesh.renderOrder = 4
      group.add(glowMesh)

      // Frames + glass, hidden until their course is done.
      openings = []
      let nFrames = 0
      let nGlass = 0
      const defs = plan.openings.map((op) => {
        const p = openingParts(op)
        for (const part of p.parts) part[6] === 1 ? nGlass++ : nFrames++
        return { op, ...p }
      })
      frames = new InstancedMesh(UNIT_BOX, trimMat, Math.max(1, nFrames))
      glass = new InstancedMesh(UNIT_BOX, glassMat, Math.max(1, nGlass))
      frames.castShadow = true
      let fi = 0
      let gi = 0
      const trim = new Color(spec.trim)
      const doorColor = new Color(spec.door)
      const knob = new Color('#ffd23a')
      for (const def of defs) {
        const wall = plan.walls.find((wl) => wl.id === def.op.wall)
        const y = FOUND + def.op.r0 * BH + def.H / 2
        const center = wall.axis === 'x' ? new Vector3(def.op.u, y, wall.at) : new Vector3(wall.at, y, def.op.u)
        const e = { op: def.op, parts: def.parts, center, normal: wall.normal, shown: false, t: 0, frameIndex: fi, frameOrder: [], glassIndex: gi, threshold: plan.rowEnd[Math.min(def.op.r1, plan.rows - 1)], hingeU: -def.W / 2 + 0.12, hingeN: 0.04 }
        let local = 0
        for (const part of def.parts) {
          if (part[6] === 1) {
            e.frameOrder.push(-1)
            gi++
          } else {
            e.frameOrder.push(local)
            frames.setColorAt(fi + local, part[6] === 2 ? doorColor : part[6] === 3 ? knob : trim)
            local++
          }
        }
        fi += local
        openings.push(e)
        placeOpening(e, 0)
      }
      group.add(frames, glass)

      // Slab + glowing build-zone outline.
      base = new Group()
      const sw = spec.w + LIP * 2
      const sd = spec.d + LIP * 2
      const slab = new Mesh(new BoxGeometry(sw, FOUND, sd), slabMat)
      slab.position.y = FOUND / 2
      slab.receiveShadow = true
      slab.castShadow = true
      base.add(slab)
      const m = SITE.house.margin
      const zw = sw + m * 2
      const zd = sd + m * 2
      const fill = new Mesh(new PlaneGeometry(zw, zd), zoneFill)
      fill.rotation.x = -Math.PI / 2
      fill.position.y = 0.03
      base.add(fill)
      const bar = (x, z, len, ry) => {
        const b = new Mesh(new PlaneGeometry(len, 0.9), zoneMat)
        b.position.set(x, 0.45, z)
        b.rotation.y = ry
        base.add(b)
        const g = new Mesh(new PlaneGeometry(len, 0.35), zoneStrip)
        g.rotation.set(-Math.PI / 2, 0, ry)
        g.position.set(x, 0.035, z)
        base.add(g)
      }
      bar(0, zd / 2, zw, 0)
      bar(0, -zd / 2, zw, 0)
      bar(zw / 2, 0, zd, Math.PI / 2)
      bar(-zw / 2, 0, zd, Math.PI / 2)
      group.add(base)
      fixedColliders.push(addFixed(RAPIER.ColliderDesc.cuboid(sw / 2, FOUND / 2, sd / 2), { x: hx, y: FOUND / 2, z: hz }))

      // Flowers round the slab (grown in the finale), with a gap for the front path.
      const spots = []
      const fx0 = sw / 2 + 0.45
      const fz0 = sd / 2 + 0.45
      const edge = (ax, az, bx, bz) => {
        const len = Math.hypot(bx - ax, bz - az)
        const n = Math.floor(len / FLOWER_STEP)
        for (let k = 0; k < n; k++) {
          const u = (k + 0.5) / n
          const x = ax + (bx - ax) * u
          const z = az + (bz - az) * u
          if (z > fz0 - 0.1 && Math.abs(x) < 1.4) continue // the front walkway
          spots.push([x + (Math.random() - 0.5) * 0.15, z + (Math.random() - 0.5) * 0.15])
        }
      }
      edge(-fx0, fz0, fx0, fz0)
      edge(fx0, fz0, fx0, -fz0)
      edge(fx0, -fz0, -fx0, -fz0)
      edge(-fx0, -fz0, -fx0, fz0)
      const stemGeo = new BoxGeometry(0.05, 0.32, 0.05).translate(0, 0.16, 0)
      const headGeo = new IcosahedronGeometry(0.12, 0).translate(0, 0.36, 0)
      stems = new InstancedMesh(stemGeo, new MeshLambertMaterial({ color: '#3f9a3a' }), spots.length)
      heads = new InstancedMesh(headGeo, new MeshLambertMaterial({ color: '#ffffff' }), spots.length)
      stems.userData.spots = spots
      spots.forEach((_, k) => heads.setColorAt(k, tint.set(FLOWER_COLORS[k % FLOWER_COLORS.length])))
      for (const m of [stems, heads]) {
        m.instanceMatrix.setUsage(DynamicDrawUsage)
        m.frustumCulled = false
        m.count = 0
      }
      group.add(stems, heads)

      label.position.set(0, plan.wallTop + plan.rise + 2.4, 0)
      group.add(label)
      this.reset()
    },

    reset() {
      turning.length = 0
      landed = 0
      launched = 0
      builtRows = -1
      lastPct = -1
      for (const f of flights) f.on = false
      fly.count = 0
      clearDebris()
      stageIdx = 0
      sweep = null
      flowerT = -1
      lit = 0
      glassMat.emissive.copy(WINDOW_DAY)
      glassMat.emissiveIntensity = 0.5
      if (!plan) return
      glowMesh.count = 0
      stems.count = heads.count = 0
      for (const i of anim) {
        animOn[i] = 0
        pieceMatrix(i, 0, 1, 1)
      }
      anim.length = 0
      real.count = 0
      uniforms.uSlot1.value = 0
      uniforms.uGhostEnd.value = plan.layerEnd[0] ?? 0
      slotEnd = 0
      slotStart = -1
      slotMesh.count = 0
      // Restore the plan look (laid bricks start out as the carried brick).
      plan.pieces.forEach((p, i) => {
        real.setColorAt(i, p.color)
        real.setStyle(i, p.style)
      })
      real.instanceColor.needsUpdate = true
      real.clearKinds()
      for (const e of openings) {
        e.shown = false
        e.t = 0
        placeOpening(e, 0)
      }
      setWallColliders(0)
      floorsBuilt = -1
      syncFloors()
      doorAngle = doorVel = 0
      doorOpen = false
      scaffold.setup(spec, FOUND, BH, plan.rows)
      paintLabel(0)
    },

    clear() {
      clearDebris()
      setWallColliders(0)
      for (const c of floorColliders) removeCollider(c)
      floorColliders = []
      floorsBuilt = 0
      scaffold.clear()
      for (const c of fixedColliders) removeCollider(c)
      fixedColliders = []
    },

    // Send n pieces from a world point (your stack). special: 0/1/2 recolours them;
    // trail 1-3 streaks the first piece (the combo level).
    launch(n, from, fromQuat, fromScale, special = 0, specialColor = null, trail = 0) {
      if (!plan) return 0
      const N = plan.pieces.length
      let sent = 0
      for (let j = 0; j < n && launched < N; j++) {
        const slot = flights.find((f) => !f.on)
        const i = launched++
        const p = plan.pieces[i]
        // The block is laid looking like the brick you carried: a normal brick stays
        // a normal brick; gold / diamond / rainbow shine for TURN_AFTER s after they
        // land, then become normal bricks too (see update())
        if (specialColor) {
          real.setColorAt(i, specialColor)
          real.instanceColor.needsUpdate = true
          real.setKind(i, special)
          real.setStyle(i, 0)
          if (special) turning.push({ i, t: TURN_AFTER + SITE.flight }) // a normal brick is already the final look
        }
        if (!slot) {
          land(i) // pool full: snap straight in
          continue
        }
        slot.on = true
        slot.i = i
        slot.t = -j * 0.028
        slot.dur = SITE.flight
        slot.special = special
        slot.trail = j === 0 ? trail : 0
        slot.lead = j === 0 // the brick's first piece carries its landing moment
        slot.p0.copy(from)
        slot.p1.set(hx + p.x, p.y, hz + p.z)
        const dist = slot.p0.distanceTo(slot.p1)
        slot.mid.lerpVectors(slot.p0, slot.p1, 0.5)
        slot.mid.y = Math.max(slot.p0.y, slot.p1.y) + 1.2 + dist * 0.18
        slot.q0.copy(fromQuat)
        slot.q1.setFromAxisAngle(axis.set(0, 0, 1), p.rz)
        slot.s0.copy(fromScale)
        slot.s1.set(p.sx, p.sy, p.sz)
        slot.spin.set(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).normalize()
        fly.setColorAt(flights.indexOf(slot), specialColor ?? p.color)
        fly.setKind(flights.indexOf(slot), special)
        fly.setStyle(flights.indexOf(slot), specialColor ? 0 : p.style)
        fly.instanceColor.needsUpdate = true
        sent++
      }
      return sent
    },

    // The slot the next carried brick fills = the next n plan pieces.
    setSlot(n) {
      if (!plan) return
      const end = Math.min(plan.pieces.length, launched + Math.max(0, n), launched + slotMesh.instanceMatrix.count)
      if (end === slotEnd && launched === slotStart) return
      slotEnd = end
      slotStart = launched
      uniforms.uSlot1.value = slotEnd
      uniforms.uGhostEnd.value = slotEnd < plan.pieces.length ? plan.layerEnd[slotEnd] : slotEnd
      for (let i = launched; i < slotEnd; i++) {
        const p = plan.pieces[i]
        o.position.set(p.x, p.y, p.z)
        o.rotation.set(0, 0, p.rz)
        o.scale.set(p.sx + 0.03, p.sy + 0.03, p.sz + 0.03)
        o.updateMatrix()
        slotMesh.setMatrixAt(i - launched, o.matrix)
      }
      slotMesh.count = slotEnd - launched
      slotMesh.instanceMatrix.needsUpdate = true
    },
    setHover(on) {
      hover = on
    },
    // Crosshair aim over the current layer's open pieces (not yet launched):
    // the nearest one the ray hits, or -1. Lets you lay exactly the block you aim at.
    aimLayer(ox, oy, oz, dx, dy, dz, maxDist) {
      if (!plan || launched >= plan.pieces.length) return -1
      const end = plan.layerEnd[launched]
      const pad = 0.06
      const ix = 1 / (dx || 1e-9)
      const iy = 1 / (dy || 1e-9)
      const iz = 1 / (dz || 1e-9)
      let best = -1
      let bestT = Infinity
      for (let i = launched; i < end; i++) {
        const b = i * 6
        let t1 = (boxes[b] - pad - ox) * ix
        let t2 = (boxes[b + 3] + pad - ox) * ix
        let tmin = Math.min(t1, t2)
        let tmax = Math.max(t1, t2)
        t1 = (boxes[b + 1] - pad - oy) * iy
        t2 = (boxes[b + 4] + pad - oy) * iy
        tmin = Math.max(tmin, Math.min(t1, t2))
        tmax = Math.min(tmax, Math.max(t1, t2))
        t1 = (boxes[b + 2] - pad - oz) * iz
        t2 = (boxes[b + 5] + pad - oz) * iz
        tmin = Math.max(tmin, Math.min(t1, t2))
        tmax = Math.min(tmax, Math.max(t1, t2))
        if (tmax >= Math.max(0, tmin) && tmin < maxDist && tmin < bestT) {
          bestT = tmin
          best = i
        }
      }
      return best
    },
    // Make piece j (an open piece of the current layer) the next one laid: it
    // swaps places in the plan with the piece at `launched` (same layer, so
    // courses, stages and the hologram range are unchanged), then becomes the slot.
    pickSlot(j) {
      if (!plan || j < launched || j >= plan.pieces.length) return
      if (j !== launched) {
        swapPieces(launched, j)
        slotEnd = -1 // force the slot to redraw
      }
      this.setSlot(1)
    },
    // The open piece of the current layer nearest to world point (x, y, z), skipping piece ids in
    // `skip` (teammates' aims) unless every open piece is in it. The current next piece (index
    // `launched`) wins ties within `stick` m, so the target doesn't flicker as you walk. -1 = none.
    nearestOpen(x, y, z, skip = null, stick = 0.75) {
      if (!plan || launched >= plan.pieces.length) return -1
      const end = plan.layerEnd[launched]
      let best = -1
      let bestD = Infinity
      let any = -1
      let anyD = Infinity
      for (let i = launched; i < end; i++) {
        const b = i * 6
        const dx = (boxes[b] + boxes[b + 3]) / 2 - x
        const dy = (boxes[b + 1] + boxes[b + 4]) / 2 - y
        const dz = (boxes[b + 2] + boxes[b + 5]) / 2 - z
        let d = Math.sqrt(dx * dx + dy * dy * 0.5 + dz * dz) // height counts a little less: walls are reached from below
        if (i === launched) d -= stick
        if (d < anyD) {
          anyD = d
          any = i
        }
        if (skip && skip.has(plan.pieces[i].id)) continue
        if (d < bestD) {
          bestD = d
          best = i
        }
      }
      return best >= 0 ? best : any
    },
    // Make open piece j the next one laid without showing it as the slot (it stays a hologram
    // block): the guide, the timing ring and a toss then head for it. See pickSlot.
    focus(j) {
      if (!plan || j <= launched || j >= this.layerOpenEnd) return
      swapPieces(launched, j)
      slotEnd = -1 // the slot range redraws on the next setSlot
    },
    // Teammates' aims: Map piece id -> team colour (CSS string). Those hologram blocks take the
    // colour, so you see which spots are being filled (never a lock: anyone may still lay them).
    setClaims(next) {
      if (!plan) return
      const old = claims
      claims = new Map()
      for (const [id, c] of next) claims.set(id, new Color(c))
      let dirty = false
      for (const id of new Set([...old.keys(), ...claims.keys()])) {
        const i = this.indexOf(id)
        if (i < 0) continue
        ghost.setColorAt(i, claims.get(id) ?? ghostColor)
        dirty = true
      }
      if (dirty) ghost.instanceColor.needsUpdate = true
    },
    // --- Team builds (site/teamBuild.js) -----------------------------------------------------
    // The plan's shape for the server's `sitePlan`: piece count and layer ends (original ids).
    planShape() {
      return plan ? { pieces: plan.pieces.length, layers: [...plan.layers] } : null
    },
    idAt: (i) => plan?.pieces[i]?.id ?? -1,
    indexOf: (id) => (posOf && id >= 0 && id < posOf.length ? posOf[id] : -1),
    // The open pieces of the current layer (indices launched..layer end).
    get layerOpenEnd() {
      return plan && launched < plan.pieces.length ? plan.layerEnd[launched] : launched
    },
    // A teammate laid piece `id`: it flies in from `from` (their hands). False when it isn't an
    // open piece of the current layer (already laid, or this client is behind: catch up first).
    launchRemote(id, from, fromQuat, fromScale, special = 0, specialColor = null) {
      const j = this.indexOf(id)
      if (j < launched || j >= this.layerOpenEnd) return false
      swapPieces(launched, j)
      slotEnd = -1
      this.launch(1, from, fromQuat, fromScale, special, specialColor, 0)
      return true
    },
    // Lays pieces at once, with no flights, sounds or celebrations (joining a build in progress,
    // or a rebuild resync). `ids` in laying order.
    fastForward(ids) {
      if (!plan) return
      for (const id of ids) {
        const j = this.indexOf(id)
        if (j < launched) continue // already down
        swapPieces(launched, j)
        launched++
      }
      landed = Math.max(landed, launched)
      real.count = landed
      while (stageIdx < plan.stages.length && landed >= plan.stages[stageIdx].end) stageIdx++
      let rows = 0
      while (rows < plan.rows && plan.rowEnd[rows] <= landed) rows++
      builtRows = rows
      setWallColliders(rows)
      syncFloors()
      scaffold.setRows(rows, 99)
      lastPct = Math.floor((landed / plan.pieces.length) * 100)
      paintLabel(lastPct)
      uniforms.uSlot1.value = launched
      uniforms.uGhostEnd.value = launched < plan.pieces.length ? plan.layerEnd[launched] : launched
      slotEnd = -1
    },

    // The current slot is the golden bonus slot (orange-gold, sparkling).
    setBonus(on) {
      bonus = on
    },
    // Centre of the current slot (world).
    slotCenter(out) {
      if (!plan || slotEnd <= launched) return this.nextTarget(out)
      out.set(0, 0, 0)
      for (let i = launched; i < slotEnd; i++) {
        const b = i * 6
        out.x += boxes[b] + boxes[b + 3]
        out.y += boxes[b + 1] + boxes[b + 4]
        out.z += boxes[b + 2] + boxes[b + 5]
      }
      return out.multiplyScalar(0.5 / (slotEnd - launched))
    },

    // The build stage piece i belongs to (stages.length = after the last stage:
    // the ridge and chimney), and the stage list ({ start, end, label }).
    stageOf(i) {
      if (!plan) return 0
      const st = plan.stages
      for (let k = 0; k < st.length; k++) if (i < st[k].end) return k
      return st.length
    },
    get stages() {
      return plan ? plan.stages : []
    },
    // Called as each stage's last piece lands: (index, { start, end, label }).
    onStage: null,
    // Called as a shiny brick lands: (kind 1-3, x, y, z).
    onShiny: null,

    // World position of the next piece to be laid (or the house centre).
    nextTarget(out) {
      if (!plan || launched >= plan.pieces.length) return out.set(hx, 2, hz)
      const p = plan.pieces[launched]
      return out.set(hx + p.x, p.y, hz + p.z)
    },

    // The finale: windows light up, flowers grow round the slab, the chimney smokes.
    startFinale() {
      if (!plan || flowerT >= 0) return
      flowerT = 0
      scaffold.teardown()
      stems.count = heads.count = stems.userData.spots.length
    },
    // Smash the finished house at world point `at`, pushed along unit `dir`:
    // every piece turns into a loose brick. maxBodies caps the Rapier bodies
    // (the nearest pieces get them); the rest fall without colliding.
    shatter(at, dir, maxBodies) {
      if (!plan || debris) return
      turnAll()
      setWallColliders(0)
      scaffold.clear()
      for (const c of floorColliders) removeCollider(c)
      floorColliders = []
      floorsBuilt = 0
      for (const e of openings) placeOpening(e, 0) // frames + glass pop out
      for (const i of anim) animOn[i] = 0
      anim.length = 0
      sweep = null
      glowMesh.count = 0
      const W = SITE.wreck
      const items = []
      for (let i = 0; i < landed; i++) {
        const p = plan.pieces[i]
        const x = hx + p.x
        const z = hz + p.z
        const d = Math.hypot(x - at.x, p.y - at.y, z - at.z)
        items.push({ i, d, body: null, wantBody: false, p: new Vector3(x, p.y, z), v: new Vector3(), q: new Quaternion().setFromAxisAngle(axis.set(0, 0, 1), p.rz), w: new Vector3(), crumble: W.crumble.delay + d * W.crumble.perM, kicked: false })
      }
      // The nearest pieces get real bodies, made as the blow / the crumble
      // wave reaches them (until then they stand still), so there is no spike.
      const byDist = items.slice().sort((a, b) => a.d - b.d)
      for (let k = 0; k < Math.min(maxBodies, byDist.length); k++) byDist[k].wantBody = true
      // The blow: pieces near the ball fly along its swing (and up).
      for (const it of items) {
        if (it.d > W.blast.radius) continue
        if (it.wantBody) makeBody(it)
        const k = 1 - it.d / W.blast.radius
        v.copy(dir).multiplyScalar(W.blast.speed * k).add(axis.set((Math.random() - 0.5) * 3, W.blast.lift * k + Math.random() * 2, (Math.random() - 0.5) * 3))
        kickItem(it, v, 6 * k)
        it.kicked = true
      }
      debris = { items, t: 0, fade: null }
      flowerT = Math.max(flowerT, FLOWER_GROW + 1) // flowers stay as they are; no more smoke
      wrecked = true
    },
    // Shrink the loose bricks away (before a rebuild).
    fadeDebris(seconds = 0.6) {
      if (debris && debris.fade === null) debris.fade = debris.fadeDur = seconds
    },
    get debrisGone() {
      return !debris
    },

    // Ground height at world (x, z): the slab top over the slab, else the grass.
    groundAt(x, z) {
      return slabFloor(x, z)
    },
    // Chimney top (world), for the smoke and the finale camera.
    chimneyTop(out) {
      const p = plan.pieces[plan.pieces.length - 1]
      return out.set(hx + p.x, p.y + 0.2, hz + p.z)
    },

    // Pop every frame in (the finale) in case some were skipped.
    showAllFrames() {
      for (const e of openings) if (!e.shown) e.shown = true
    },

    // Scaffolding levels standing now, and the top deck height (0 = none).
    get scaffoldTop() {
      return scaffold.top
    },
    update(dt, elapsed, listenerDist, viewer = null) {
      lastListener = listenerDist
      scaffold.update(dt)
      updateDoor(dt, viewer)
      const pulse = 0.5 + 0.5 * Math.sin(elapsed * 6)
      slotMat.opacity = hover ? 0.8 : bonus ? 0.6 + pulse * 0.3 : 0.5 + pulse * 0.2
      slotMat.color.copy(bonus ? (hover ? BONUS_HOVER : BONUS_COLOR) : hover ? SLOT_HOVER : SLOT_COLOR)
      // Bonus slot: glints all over it.
      if (bonus && slotEnd > launched && (bonusSpark -= dt) <= 0) {
        bonusSpark = 0.09
        const i = launched + Math.floor(Math.random() * (slotEnd - launched))
        const b = i * 6
        fx.burst('glint', boxes[b] + Math.random() * (boxes[b + 3] - boxes[b]), boxes[b + 4] + 0.05, boxes[b + 2] + Math.random() * (boxes[b + 5] - boxes[b + 2]), { count: 1, color: '#fff1a0', power: 0.8 })
      }
      zoneMat.opacity = 0.42 + Math.sin(elapsed * 4) * 0.18
      // Laid bricks turn into the house's own blocks after TURN_AFTER s.
      for (let k = turning.length - 1; k >= 0; k--) {
        const tr = turning[k]
        if ((tr.t -= dt) > 0) continue
        turning.splice(k, 1)
        turnPiece(tr.i, true)
      }
      // Flights.
      let top = 0
      for (let k = 0; k < FLIGHT_POOL; k++) {
        const f = flights[k]
        if (!f.on) continue
        f.t += dt
        if (f.t < 0) {
          o.position.copy(f.p0)
          o.scale.set(0, 0, 0)
          o.quaternion.identity()
        } else {
          const t = Math.min(1, f.t / f.dur)
          if (t >= 1) {
            f.on = false
            land(f.i, f.special, listenerDist, f.lead)
            o.scale.set(0, 0, 0)
          } else {
            const a = (1 - t) * (1 - t)
            const b = 2 * (1 - t) * t
            const c = t * t
            v.set(0, 0, 0).addScaledVector(f.p0, a).addScaledVector(f.mid, b).addScaledVector(f.p1, c)
            const e = t * t * (3 - 2 * t)
            qa.slerpQuaternions(f.q0, f.q1, e)
            qs.setFromAxisAngle(f.spin, (1 - e) * Math.PI * 2)
            qb.multiplyQuaternions(qa, qs)
            scaleV.lerpVectors(f.s0, f.s1, e)
            m4.compose(v, qb, scaleV)
            fly.setMatrixAt(k, m4)
            if (f.trail) {
              const pal = TRAILS[f.trail]
              const c = pal[Math.floor(Math.random() * pal.length)]
              if (f.trail === 1) fx.burst('glint', v.x, v.y, v.z, { count: 1, color: c, power: 0.55 })
              else fx.burst('ember', v.x, v.y, v.z, { count: f.trail - 1, color: c, power: f.trail === 3 ? 1.2 : 1 })
            }
            top = k + 1
            continue
          }
        }
        o.updateMatrix()
        fly.setMatrixAt(k, o.matrix)
        top = Math.max(top, k + 1)
      }
      fly.count = top
      if (top) fly.instanceMatrix.needsUpdate = true

      // Landing squash + ripple.
      if (anim.length) {
        for (let k = anim.length - 1; k >= 0; k--) {
          const i = anim[k]
          const t = (animT[i] += dt)
          let end = false
          if (animAmp[i] === 0) {
            if (t >= SQUASH_DUR) end = true
            else {
              // Squashed flat on impact, then a damped wobble back to size.
              const w = Math.exp(-t * 11) * Math.cos(t * 32)
              const sy = 1 - 0.24 * w
              pieceMatrix(i, plan.pieces[i].rz ? 0 : (-plan.pieces[i].sy * (1 - sy)) / 2, 1 + 0.12 * w, sy)
            }
          } else if (t >= RIPPLE_DUR) end = true
          else if (t > 0) pieceMatrix(i, animAmp[i] * Math.sin((Math.PI * t) / RIPPLE_DUR), 1, 1)
          if (end) {
            pieceMatrix(i, 0, 1, 1)
            animOn[i] = 0
            anim[k] = anim[anim.length - 1]
            anim.pop()
          }
        }
        real.instanceMatrix.needsUpdate = true
      }

      // Stage sweep: the overlay follows each piece (bob included), a bright band
      // runs along the stage and leaves a fading afterglow behind it.
      if (sweep) {
        sweep.t += dt
        const head = (sweep.t / sweep.dur) * (1 + SWEEP_W * 2) - SWEEP_W
        const after = Math.max(0, 1 - sweep.t / (sweep.dur + 0.25))
        for (let k = 0; k < sweep.n; k++) {
          const i = sweep.start + k
          const p = plan.pieces[i]
          const u = sweep.n > 1 ? k / (sweep.n - 1) : 0
          const band = Math.max(0, 1 - Math.abs(head - u) / SWEEP_W)
          const b = band * 0.9 + (head > u ? 0.3 * after : 0)
          if (sweep.rainbow) tint.setHSL((u * 2 + sweep.t * 0.8) % 1, 1, 0.55).multiplyScalar(b * 1.3)
          else tint.copy(GLOW).multiplyScalar(b)
          glowMesh.setColorAt(k, tint)
          real.getMatrixAt(i, m4)
          m4.scale(scaleV.set(1 + 0.06 / p.sx, 1 + 0.06 / p.sy, 1 + 0.06 / p.sz))
          glowMesh.setMatrixAt(k, m4)
        }
        glowMesh.instanceColor.needsUpdate = true
        glowMesh.instanceMatrix.needsUpdate = true
        if (sweep.t > sweep.dur + 0.25) {
          sweep = null
          glowMesh.count = 0
        }
      }

      // Finale: warm windows, flowers growing in a wave round the slab, smoke.
      if (flowerT >= 0) {
        if (lit < 1) {
          lit = Math.min(1, lit + dt / 1.5)
          glassMat.emissive.copy(WINDOW_DAY).lerp(WINDOW_LIT, lit)
          glassMat.emissiveIntensity = 0.5 + lit * 1.4
        }
        if (flowerT < FLOWER_GROW + 0.6) {
          flowerT += dt
          const spots = stems.userData.spots
          for (let k = 0; k < spots.length; k++) {
            const t = (flowerT - (k / spots.length) * FLOWER_GROW) / 0.45
            const s = t <= 0 ? 0.0001 : t >= 1 ? 1 : Math.max(0.0001, easeOutBack(t))
            o.position.set(spots[k][0], 0, spots[k][1])
            o.rotation.set(0, k * 2.4, 0)
            o.scale.set(s, s, s)
            o.updateMatrix()
            stems.setMatrixAt(k, o.matrix)
            heads.setMatrixAt(k, o.matrix)
            if (t > 0 && t - dt / 0.45 <= 0 && listenerDist < 40 && k % 3 === 0) fx.burst('sparkle', hx + spots[k][0], 0.4, hz + spots[k][1], { count: 1, color: '#fff3a0', power: 0.4 })
          }
          stems.instanceMatrix.needsUpdate = true
          heads.instanceMatrix.needsUpdate = true
          if (heads.instanceColor) heads.instanceColor.needsUpdate = true
        }
        if (!wrecked && !plan.flat && listenerDist < 70 && (smokeTimer -= dt) <= 0) {
          smokeTimer = 0.16
          const p = plan.pieces[plan.pieces.length - 1]
          fx.burst('smoke', hx + p.x, p.y + 0.15, hz + p.z, { count: 1 })
        }
      }

      if (debris) updateDebris(dt)

      // Frames pop in once their course is complete.
      for (const e of openings) {
        if (!e.shown && landed >= e.threshold) {
          e.shown = true
          sfx.pop()
          fx.burst('sparkle', hx + e.center.x, e.center.y, hz + e.center.z, { count: 10, color: '#ffffff' })
        }
        if (e.shown && e.t < 1) {
          e.t = Math.min(1, e.t + dt / 0.45)
          placeOpening(e, easeOutBack(e.t))
        }
      }
    },
  }

  // The door opens as you come near and shuts behind you: a springy swing with a creak and a clunk.
  function updateDoor(dt, viewer) {
    const e = openings[0]
    if (!plan || !e || e.op.kind !== 'door' || debris || wrecked) return
    const D = SITE.door
    let near = false
    let dist = 99
    if (viewer && e.shown && !debris) {
      dist = Math.hypot(viewer.x - (hx + e.center.x), viewer.z - (hz + e.center.z))
      near = dist < D.open && viewer.y < e.center.y + 3
    }
    if (near !== doorOpen) {
      doorOpen = near
      if (near) sfx.doorOpen(Math.max(0, 1 - dist / 30))
    }
    const target = near ? D.angle : 0
    const prev = doorAngle
    doorVel += (target - doorAngle) * D.speed * D.speed * dt
    doorVel *= Math.exp(-dt * D.speed * 1.3)
    doorAngle = Math.max(0, Math.min(D.angle * 1.08, doorAngle + doorVel * dt))
    if (doorAngle === 0 && prev > 0.04 && !near) {
      sfx.doorClose(Math.max(0, 1 - dist / 30))
      doorVel = 0
      if (dist < 20) fx.burst('dust', hx + e.center.x, FOUND + 0.1, hz + e.center.z + 0.3, { count: 2, color: '#d9c4a0', power: 0.5 })
    }
    if (Math.abs(doorAngle - prev) > 1e-5 && e.shown && e.t >= 1) placeOpening(e, 1)
  }

  // A laid shiny piece becomes a normal brick (clay colour + texture, like the
  // pile's plain bricks, no shine), with a puff.
  function turnPiece(i, puff) {
    const p = plan.pieces[i]
    real.setColorAt(i, tint.set(PLAIN[(i * 7) % PLAIN.length]))
    real.setStyle(i, 0)
    real.setKind(i, 0)
    real.instanceColor.needsUpdate = true
    if (puff && i < landed) {
      fx.burst('sparkle', hx + p.x, p.y + p.sy / 2, hz + p.z, { count: 5, color: '#ffffff', power: 0.6 })
      startAnim(i, 0, 0) // a little squash as it changes
    }
  }
  function turnAll() {
    for (const tr of turning) turnPiece(tr.i, false)
    turning.length = 0
  }
  // Rewrite an unlaid piece's built + hologram instance from the plan (after pickSlot swaps it).
  function writePiece(i) {
    const p = plan.pieces[i]
    o.position.set(p.x, p.y, p.z)
    o.rotation.set(0, 0, p.rz)
    o.scale.set(p.sx, p.sy, p.sz)
    o.updateMatrix()
    real.setMatrixAt(i, o.matrix)
    ghost.setMatrixAt(i, o.matrix)
    real.setColorAt(i, p.color)
    real.setStyle(i, p.style)
    real.setKind(i, 0)
    ghost.setColorAt(i, claims.get(p.id) ?? ghostColor)
    posOf[p.id] = i
    real.instanceMatrix.needsUpdate = true
    real.instanceColor.needsUpdate = true
    ghost.instanceMatrix.needsUpdate = true
    ghost.instanceColor.needsUpdate = true
  }
  // Swaps piece j into index a (both open, same layer): the pickSlot move.
  function swapPieces(a, j) {
    if (a === j) return
    const P = plan.pieces
    const t = P[a]
    P[a] = P[j]
    P[j] = t
    for (let k = 0; k < 6; k++) {
      const x = boxes[a * 6 + k]
      boxes[a * 6 + k] = boxes[j * 6 + k]
      boxes[j * 6 + k] = x
    }
    writePiece(a)
    writePiece(j)
  }
  // A laid piece's matrix, lifted by dy and scaled (sxz across, sy up) about its plan pose.
  function pieceMatrix(i, dy, sxz, sy) {
    const p = plan.pieces[i]
    o.position.set(p.x, p.y + dy, p.z)
    o.rotation.set(0, 0, p.rz)
    o.scale.set(p.sx * sxz, p.sy * sy, p.sz * sxz)
    o.updateMatrix()
    real.setMatrixAt(i, o.matrix)
  }
  // --- Wreck ---
  function makeBody(it) {
    const p = plan.pieces[it.i]
    const roof = p.rz !== 0
    // Roof tiles overlap like shingles: slimmer colliders so they never start interpenetrating.
    const hxs = (p.sx / 2) * (roof ? 0.8 : 1) - 0.005
    const hys = p.sy / 2 - 0.005
    const hzs = (p.sz / 2) * (roof ? 0.9 : 1) - 0.005
    const desc = RAPIER.RigidBodyDesc.dynamic()
      .setTranslation(it.p.x, it.p.y, it.p.z)
      .setRotation({ x: it.q.x, y: it.q.y, z: it.q.z, w: it.q.w })
      .setLinearDamping(0.2)
      .setAngularDamping(0.5)
    it.body = world.createRigidBody(desc)
    world.createCollider(RAPIER.ColliderDesc.cuboid(hxs, hys, hzs).setDensity(1).setFriction(0.8).setRestitution(0.12), it.body)
  }
  function kickItem(it, dv, spin) {
    if (it.body) {
      it.body.setLinvel({ x: it.body.linvel().x + dv.x, y: it.body.linvel().y + dv.y, z: it.body.linvel().z + dv.z }, true)
      it.body.setAngvel({ x: (Math.random() - 0.5) * spin, y: (Math.random() - 0.5) * spin, z: (Math.random() - 0.5) * spin }, true)
    } else {
      it.v.add(dv)
      it.w.set(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).multiplyScalar(spin)
    }
  }
  const dq = new Quaternion()
  function updateDebris(dt) {
    const W = SITE.wreck
    debris.t += dt
    let fadeK = 1
    if (debris.fade !== null) {
      debris.fade -= dt
      fadeK = Math.max(0, debris.fade / debris.fadeDur)
    }
    // Frozen and not fading: nothing moves, nothing to write.
    if (debris.frozen && debris.fade === null) return
    let made = 0
    for (const it of debris.items) {
      const p = plan.pieces[it.i]
      // The rest of the house crumbles in a wave out from the blow, toppling
      // outward from the middle (bodies made here, a few dozen a frame at most).
      if (!it.kicked && debris.t >= it.crumble && (!it.wantBody || made < 60)) {
        it.kicked = true
        if (it.wantBody) {
          makeBody(it)
          made++
        }
        const ox = it.p.x - hx
        const oz = it.p.z - hz
        const ol = Math.hypot(ox, oz) || 1
        const up = it.p.y / Math.max(1, houseTop())
        v.set((ox / ol) * W.crumble.out * up + (Math.random() - 0.5) * W.crumble.speed, Math.random() * W.crumble.speed * 0.5, (oz / ol) * W.crumble.out * up + (Math.random() - 0.5) * W.crumble.speed)
        kickItem(it, v, 3)
      }
      if (it.body && !it.fixed) {
        const t = it.body.translation()
        const r = it.body.rotation()
        it.p.set(t.x, t.y, t.z)
        it.q.set(r.x, r.y, r.z, r.w)
        // Lying still: becomes a fixed body (keeps holding others up, no solver cost).
        if (it.kicked) {
          const lv = it.body.linvel()
          const av = it.body.angvel()
          if (lv.x * lv.x + lv.y * lv.y + lv.z * lv.z < 0.09 && av.x * av.x + av.y * av.y + av.z * av.z < 0.2) it.still = (it.still ?? 0) + dt
          else it.still = 0
          if (it.still > W.rest) {
            it.body.setBodyType(RAPIER.RigidBodyType.Fixed, false)
            it.fixed = true
          }
        }
      } else if (it.kicked && !debris.frozen) {
        // No body: fall, spin, bounce on the ground (no brick-on-brick contact).
        it.v.y -= 16 * dt
        it.p.addScaledVector(it.v, dt)
        const gy = slabFloor(it.p.x, it.p.z) + p.sy / 2
        if (it.p.y < gy) {
          it.p.y = gy
          it.v.y = Math.abs(it.v.y) > 1 ? -it.v.y * 0.3 : 0
          it.v.x *= 0.7
          it.v.z *= 0.7
          it.w.multiplyScalar(0.6)
        }
        const wl = it.w.length()
        if (wl > 0.01) it.q.premultiply(dq.setFromAxisAngle(axis.copy(it.w).divideScalar(wl), wl * dt))
      }
      v.set(it.p.x - hx, it.p.y, it.p.z - hz)
      scaleV.set(p.sx * fadeK, p.sy * fadeK, p.sz * fadeK)
      m4.compose(v, it.q, scaleV)
      real.setMatrixAt(it.i, m4)
    }
    real.instanceMatrix.needsUpdate = true
    // Settled: drop the bodies, the bricks stay where they lie (no more physics cost).
    if (!debris.frozen && debris.t > W.settle) {
      debris.frozen = true
      for (const it of debris.items) {
        if (it.body) world.removeRigidBody(it.body)
        it.body = null
        it.kicked = true
        it.v.set(0, 0, 0)
        it.w.set(0, 0, 0)
      }
    }
    if (debris.fade !== null && debris.fade <= 0) clearDebris()
  }
  const houseTop = () => (plan ? plan.wallTop + plan.rise : 4)
  function clearDebris() {
    if (!debris) {
      wrecked = false
      return
    }
    for (const it of debris.items) if (it.body) world.removeRigidBody(it.body)
    for (const it of debris.items) pieceMatrix(it.i, 0, 1, 1)
    real.instanceMatrix.needsUpdate = true
    debris = null
    wrecked = false
  }

  // Chips bounce on the slab top, or on the grass past its edge.
  const slabFloor = (x, z) => (Math.abs(x - hx) < halfW && Math.abs(z - hz) < halfD ? FOUND + 0.02 : 0.05)
  function startAnim(i, delay, amp) {
    // A ripple never cuts a landing squash short.
    if (animOn[i] && animAmp[i] === 0 && amp > 0) return
    if (animOn[i] && amp > 0 && animAmp[i] > amp && animT[i] < RIPPLE_DUR * 0.5) return
    animT[i] = -delay
    animAmp[i] = amp
    if (!animOn[i]) {
      animOn[i] = 1
      anim.push(i)
    }
  }

  // Impact: squash the piece, ripple the laid pieces round it, puff mortar out of
  // its bed joint, knock a few chips off, and (once per brick) kick the camera.
  function impact(i, special, listenerDist) {
    const p = plan.pieces[i]
    startAnim(i, 0, 0)
    // Distance = the gap between the two pieces' boxes (blocks run up to 3 m long).
    const R2 = RIPPLE_R * RIPPLE_R
    const b = i * 6
    for (let j = 0; j < landed; j++) {
      if (j === i) continue
      const c = j * 6
      const dx = Math.max(0, boxes[c] - boxes[b + 3], boxes[b] - boxes[c + 3])
      const dy = Math.max(0, boxes[c + 1] - boxes[b + 4], boxes[b + 1] - boxes[c + 4])
      const dz = Math.max(0, boxes[c + 2] - boxes[b + 5], boxes[b + 2] - boxes[c + 5])
      const d2 = dx * dx + dy * dy + dz * dz
      if (d2 > R2) continue
      const d = Math.sqrt(d2)
      startAnim(j, d / RIPPLE_SPEED, RIPPLE_AMP * (1 - d / RIPPLE_R) * (special ? 1.8 : 1))
    }
    const x = hx + p.x
    const z = hz + p.z
    const by = p.y - (p.rz ? 0 : p.sy / 2)
    const near = listenerDist < 30
    if (near) {
      // Puffs along both long faces, pushed outward.
      const alongX = p.sx >= p.sz
      const half = (alongX ? p.sx : p.sz) / 2
      const side = (alongX ? p.sz : p.sx) / 2 + 0.05
      const n = p.rz ? 1 : 2
      for (let k = 0; k < n; k++) {
        const u = (Math.random() * 2 - 1) * half * 0.8
        for (const sg of [-1, 1]) {
          const px = alongX ? x + u : x + sg * side
          const pz = alongX ? z + sg * side : z + u
          fx.burst('puff', px, by + 0.04, pz, { count: 1, dx: alongX ? 0 : sg, dz: alongX ? sg : 0, color: special ? SPECIALS[special].glint : null })
        }
      }
      fx.burst('chip', x, p.y + p.sy / 2, z, { count: special ? 4 : 2, color: p.color, floorFn: slabFloor })
    }
    const now = performance.now()
    if (near && now - lastKick > 90) {
      lastKick = now
      const f = 1 - listenerDist / 30
      if (special) kick(0.9 * f, 2.6 * f)
      else kick(0.35 * f, 0.7 * f)
    }
  }

  // A stage is finished: start its sweep + wave, sparkle along it, tell the site.
  function celebrate(si) {
    const st = plan.stages[si]
    const n = st.end - st.start
    if (sweep?.rainbow) return api.onStage?.(si, st) // a rainbow glint is running: let it finish
    sweep = { start: st.start, n, t: 0, dur: SWEEP_DUR, rainbow: false }
    glowMesh.count = n
    const roof = plan.pieces[st.start].rz !== 0
    for (let k = 0; k < n; k++) {
      glowMesh.setColorAt(k, tint.setRGB(0, 0, 0))
      startAnim(st.start + k, (k / Math.max(1, n - 1)) * SWEEP_DUR * 0.9, STAGE_BOB * (roof ? 0.5 : 1))
    }
    const near = lastListener < 40
    if (near) {
      const sparks = Math.min(10, n)
      for (let k = 0; k < sparks; k++) {
        const p = plan.pieces[st.start + Math.floor(((k + 0.5) / sparks) * n)]
        fx.burst('sparkle', hx + p.x, p.y + p.sy / 2 + 0.2, hz + p.z, { count: 2, color: '#fff3a0', power: 0.8 })
      }
      kick(0.3, 1.4)
    }
    api.onStage?.(si, st)
  }

  // A shiny brick's first piece lands: its own big moment (the site adds the
  // slow motion, screen flash and sound through onShiny).
  function shinyLand(i, kind) {
    const p = plan.pieces[i]
    const x = hx + p.x
    const y = p.y
    const z = hz + p.z
    const by = p.y - (p.rz ? 0 : p.sy / 2)
    if (kind === 1) {
      fx.burst('ring', x, by + 0.1, z, { count: 32, color: '#ffd23a', power: 1.1 })
      fx.burst('coin', x, y + 0.3, z, { count: 16, floorFn: slabFloor })
      fx.burst('sparkle', x, y + 0.2, z, { count: 16, color: '#fff1a0', power: 1.4 })
    } else if (kind === 2) {
      fx.burst('shard', x, y, z, { count: 30 })
      fx.burst('ring', x, by + 0.1, z, { count: 28, color: '#7ff6ff', power: 1.2 })
      fx.burst('glint', x, y, z, { count: 1, color: '#ffffff', power: 4 })
    } else {
      RAINBOW_RINGS.forEach((c, k) => fx.burst('ring', x, by + 0.1 + k * 0.12, z, { count: 12, color: c, power: 0.8 + k * 0.15 }))
      fx.burst('confetti', x, y + 0.5, z, { count: 40, power: 0.9 })
      fx.burst('glint', x, y, z, { count: 1, color: '#ffd6ff', power: 4 })
      // Every laid piece glints in turn, in rainbow colours.
      sweep = { start: 0, n: landed, t: 0, dur: RAINBOW_SWEEP, rainbow: true }
      glowMesh.count = landed
      for (let k = 0; k < landed; k++) glowMesh.setColorAt(k, tint.setRGB(0, 0, 0))
    }
    api.onShiny?.(kind, x, y, z)
  }

  function land(i, special = 0, listenerDist = 0, lead = false) {
    landed = Math.max(landed, i + 1)
    real.count = landed
    while (stageIdx < plan.stages.length && landed >= plan.stages[stageIdx].end) celebrate(stageIdx++)
    const p = plan.pieces[i]
    const x = hx + p.x
    const z = hz + p.z
    impact(i, special, listenerDist)
    if (lead && special) shinyLand(i, special)
    if (i % 2 === 0) fx.burst('mortar', x, p.y, z, { count: 1 })
    if (special) fx.burst('sparkle', x, p.y, z, { count: 3, color: SPECIALS[special].glint })
    const now = performance.now()
    if (now - lastSound > 38) {
      lastSound = now
      const vol = listenerDist > 30 ? 0.4 : 1
      sfx.lay(landed / plan.pieces.length, vol)
    }
    // Courses finished -> taller wall colliders.
    let rows = 0
    while (rows < plan.rows && plan.rowEnd[rows] <= landed) rows++
    if (rows !== builtRows) {
      builtRows = rows
      setWallColliders(rows)
      scaffold.setRows(rows, listenerDist)
    }
    syncFloors()
    const pct = Math.floor((landed / plan.pieces.length) * 100)
    if (pct !== lastPct) {
      lastPct = pct
      paintLabel(pct)
    }
  }

  return api
}
