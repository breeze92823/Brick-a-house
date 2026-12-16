import { BoxGeometry, ConeGeometry, CylinderGeometry, Group, MeshStandardMaterial, TorusGeometry } from 'three'
import { SITE, TOOL_SHOP, TOOLS } from '../config.js'
import { neon, put, solidBox, std } from '../propkit.js'
import { paintPlanks, toTexture } from '../textures.js'
import { canvas, paintWoodSign } from '../hub/paint.js'
import { bakeGroup, canvasBoard, canvasSprite } from '../hub/kit.js'
import { fontReady } from '../propkit.js'
import { profile } from '../save.js'
import { zoneMat } from './kit.js'

// The Tool Shop at the north end of the site: an open wooden stall with each
// tool turning on a pedestal under a price tag. Walking onto the mat in front
// opens the TOOLS window (bought with Coins only).

// A small model per tool, built round its own origin.
export function buildToolModel(id) {
  const g = new Group()
  const wood = std('#a8773f', { roughness: 0.8 })
  if (id === 'bucket') {
    put(g, new CylinderGeometry(0.42, 0.32, 0.62, 16, 1, true), std('#2f9bff', { roughness: 0.45 }), 0, 0, 0)
    put(g, new CylinderGeometry(0.32, 0.32, 0.04, 16), std('#1e6fbf'), 0, -0.3, 0)
    put(g, new TorusGeometry(0.42, 0.04, 6, 18).rotateX(Math.PI / 2), std('#ffd21f'), 0, 0.31, 0)
    put(g, new TorusGeometry(0.36, 0.025, 4, 14, Math.PI), std('#3a4256'), 0, 0.31, 0)
    put(g, new BoxGeometry(0.4, 0.14, 0.2), std('#c9553b'), 0, 0.22, 0)
  } else if (id === 'trowel') {
    const blade = put(g, new BoxGeometry(0.5, 0.03, 0.5), std('#dfe6f0', { metalness: 0.7, roughness: 0.25 }), 0, 0, 0)
    blade.rotation.y = Math.PI / 4
    blade.scale.set(1, 1, 0.65)
    put(g, new BoxGeometry(0.05, 0.22, 0.05), std('#9aa3b2', { metalness: 0.6 }), 0, 0.12, 0)
    put(g, new CylinderGeometry(0.06, 0.07, 0.42, 8).rotateZ(Math.PI / 2), wood, 0.12, 0.24, 0)
    g.rotation.z = 0.35
  } else if (id === 'drill') {
    put(g, new BoxGeometry(0.62, 0.26, 0.22), std('#38e06a', { roughness: 0.4 }), 0, 0.12, 0)
    put(g, new BoxGeometry(0.18, 0.42, 0.18), std('#1d2230'), -0.12, -0.18, 0)
    put(g, new BoxGeometry(0.26, 0.12, 0.24), std('#1d2230'), -0.12, -0.42, 0)
    put(g, new CylinderGeometry(0.07, 0.09, 0.18, 10).rotateZ(Math.PI / 2), std('#1d2230'), 0.4, 0.12, 0)
    put(g, new CylinderGeometry(0.02, 0.02, 0.24, 6).rotateZ(Math.PI / 2), std('#c9d3e0', { metalness: 0.8 }), 0.6, 0.12, 0)
  } else if (id === 'golden') {
    const gold = std('#ffc21f', { metalness: 0.85, roughness: 0.2, emissive: '#7a4a00', emissiveIntensity: 0.4 })
    put(g, new CylinderGeometry(0.06, 0.07, 0.9, 10), gold, 0, -0.1, 0)
    put(g, new BoxGeometry(0.7, 0.2, 0.2), gold, 0, 0.38, 0)
    put(g, new ConeGeometry(0.1, 0.28, 8).rotateZ(-Math.PI / 2), gold, 0.48, 0.38, 0)
    put(g, new BoxGeometry(0.12, 0.12, 0.12), neon('#fff3a0', 2.4), 0, 0.38, 0.12, false)
  } else if (id === 'tongs') {
    const steel = std('#ff8a1f', { roughness: 0.4, metalness: 0.4 })
    for (const sg of [-1, 1]) {
      const arm = put(g, new BoxGeometry(0.07, 0.8, 0.07), steel, sg * 0.12, 0, 0)
      arm.rotation.z = sg * 0.22
      put(g, new BoxGeometry(0.18, 0.06, 0.2), std('#3a4256'), sg * 0.2, -0.38, 0)
    }
    put(g, new CylinderGeometry(0.06, 0.06, 0.12, 10).rotateX(Math.PI / 2), std('#1d2230'), 0, 0.06, 0)
    put(g, new BoxGeometry(0.4, 0.14, 0.22), std('#c9553b'), 0, -0.48, 0)
  } else if (id === 'backpack') {
    put(g, new BoxGeometry(0.55, 0.7, 0.32), std('#e2513b', { roughness: 0.7 }), 0, 0, 0)
    put(g, new BoxGeometry(0.42, 0.28, 0.1), std('#b83a28'), 0, -0.12, 0.2)
    put(g, new BoxGeometry(0.5, 0.18, 0.28), std('#c9553b'), 0, 0.44, 0)
    put(g, new BoxGeometry(0.5, 0.18, 0.28), std('#d8664a'), 0.04, 0.62, 0)
    for (const sx of [-0.18, 0.18]) put(g, new BoxGeometry(0.07, 0.6, 0.05), std('#1d2230'), sx, 0, -0.19)
  } else if (id === 'mortargun') {
    const body = std('#b45cff', { roughness: 0.35, metalness: 0.2 })
    put(g, new BoxGeometry(0.62, 0.24, 0.22), body, 0, 0.1, 0)
    put(g, new CylinderGeometry(0.1, 0.13, 0.4, 12).rotateZ(Math.PI / 2), std('#dfe6f0', { metalness: 0.7, roughness: 0.25 }), 0.48, 0.1, 0)
    put(g, new CylinderGeometry(0.16, 0.16, 0.3, 12), std('#c9c6bf'), -0.1, 0.36, 0)
    put(g, new BoxGeometry(0.16, 0.38, 0.16), std('#1d2230'), -0.16, -0.2, 0)
  } else if (id === 'laser') {
    put(g, new BoxGeometry(0.9, 0.16, 0.16), std('#ffd23a', { roughness: 0.4 }), 0, 0, 0)
    put(g, new BoxGeometry(0.2, 0.08, 0.1), std('#38e06a'), 0, 0.1, 0)
    put(g, new BoxGeometry(0.12, 0.12, 0.12), std('#1d2230'), 0.5, 0, 0)
    put(g, new BoxGeometry(0.9, 0.03, 0.03), neon('#ff3b6b', 3), 1.0, 0, 0, false)
  } else if (id === 'robot') {
    const metal = std('#4fd8ff', { metalness: 0.7, roughness: 0.25 })
    put(g, new BoxGeometry(0.34, 0.34, 0.34), metal, 0, 0.3, 0)
    put(g, new BoxGeometry(0.2, 0.06, 0.02), neon('#7fffd0', 2.4), 0, 0.33, 0.18, false)
    for (const sg of [-1, 1]) {
      const arm = put(g, new BoxGeometry(0.09, 0.6, 0.09), std('#c9d3e0', { metalness: 0.6 }), sg * 0.28, 0, 0)
      arm.rotation.z = sg * 0.35
      put(g, new BoxGeometry(0.16, 0.12, 0.16), std('#1d2230'), sg * 0.38, -0.3, 0)
    }
  } else {
    put(g, new BoxGeometry(0.3, 0.4, 0.15), std('#ffd23a'), 0, 0, 0)
  }
  return g
}

// A locked pedestal's prize: a mystery crate with a glowing "?".
function buildMystery() {
  const g = new Group()
  put(g, new BoxGeometry(0.62, 0.62, 0.62), std('#3a4256', { roughness: 0.6 }), 0, 0, 0)
  const q = neon('#ffd23a', 2.2)
  for (const sz of [-1, 1]) {
    put(g, new BoxGeometry(0.26, 0.08, 0.02), q, 0, 0.14, sz * 0.32, false)
    put(g, new BoxGeometry(0.08, 0.14, 0.02), q, 0.09, 0.06, sz * 0.32, false)
    put(g, new BoxGeometry(0.08, 0.08, 0.02), q, 0, -0.04, sz * 0.32, false)
    put(g, new BoxGeometry(0.08, 0.08, 0.02), q, 0, -0.18, sz * 0.32, false)
  }
  return g
}

function paintTag(c, tool, owned, locked = false) {
  const ctx = c.getContext('2d')
  const w = c.width
  const h = c.height
  ctx.clearRect(0, 0, w, h)
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.lineJoin = 'round'
  const line = (text, y, px, fill) => {
    ctx.font = `700 ${px}px Fredoka, "Arial Black", sans-serif`
    ctx.lineWidth = px * 0.2
    ctx.strokeStyle = '#10203a'
    ctx.strokeText(text, w / 2, y)
    ctx.fillStyle = fill
    ctx.fillText(text, w / 2, y)
  }
  if (locked) {
    line('???', h * 0.3, 52, '#ffd23a')
    line('LOCKED', h * 0.72, 40, '#c9d3e0')
    return
  }
  line(tool.name.toUpperCase(), h * 0.3, 46, tool.id === 'golden' ? '#ffd23a' : '#ffffff')
  line(owned ? 'OWNED' : `${tool.price.toLocaleString('en-US')} COINS`, h * 0.72, 40, owned ? '#8dff9a' : '#ffe066')
}

export function buildShop(root, statics) {
  const { x, z } = SITE.shop
  const W = 15
  const D = 6
  const planks = toTexture(paintPlanks(256, 6, 41).color, { repeat: 3, srgb: true })
  const wood = new MeshStandardMaterial({ map: planks, color: '#e2a768', roughness: 0.85 })
  const dark = std('#7a4a26', { roughness: 0.85 })
  const roof = std('#d9362b', { roughness: 0.6 })
  // Floor, back + side walls, posts, slanted roof, counter.
  put(statics, new BoxGeometry(W - 0.02, 0.3, D - 0.02), dark, x, 0.15, z) // 1 cm inside the wall ends, no shared faces
  put(statics, new BoxGeometry(W, 4.2, 0.3), wood, x, 2.25, z - D / 2)
  put(statics, new BoxGeometry(0.3, 4.2, D), wood, x - W / 2, 2.25, z)
  put(statics, new BoxGeometry(0.3, 4.2, D), wood, x + W / 2, 2.25, z)
  for (const dx of [-W / 2 + 0.2, -W / 6, W / 6, W / 2 - 0.2]) put(statics, new BoxGeometry(0.35, 4.4, 0.35), dark, x + dx, 2.2, z + D / 2 - 0.2)
  const r = put(statics, new BoxGeometry(W + 1.2, 0.3, D + 1.6), roof, x, 4.7, z + 0.3)
  r.rotation.x = -0.16
  put(statics, new BoxGeometry(W + 1.3, 0.4, 0.4), std('#a82a20'), x, 4.35, z + D / 2 + 1.05)
  solidBox(W / 2, 0.15, D / 2, x, 0.15, z)
  solidBox(W / 2, 2.2, 0.2, x, 2.2, z - D / 2)
  solidBox(0.2, 2.2, D / 2, x - W / 2, 2.2, z)
  solidBox(0.2, 2.2, D / 2, x + W / 2, 2.2, z)
  // Hanging lights.
  const bulb = neon('#fff2b0', 2.6)
  for (const dx of [-5, -1.7, 1.7, 5]) {
    put(statics, new BoxGeometry(0.04, 0.6, 0.04), std('#1d2230'), x + dx, 3.95, z + 0.5)
    put(statics, new BoxGeometry(0.4, 0.2, 0.4), std('#1d2230'), x + dx, 3.6, z + 0.5)
    put(statics, new BoxGeometry(0.3, 0.06, 0.3), bulb, x + dx, 3.48, z + 0.5, false)
  }

  // Sign on the roof edge.
  const sign = paintWoodSign('TOOL SHOP', '', { w: 1024, h: 220 })
  const board = canvasBoard(sign.canvas, 7.5, 1.6, { lit: true, emissive: 0.4 })
  board.position.set(x, 5.6, z + D / 2 + 1.2)
  root.add(board)
  put(statics, new BoxGeometry(7.8, 1.8, 0.15), dark, x, 5.6, z + D / 2 + 1.1)
  fontReady.then(() => {
    sign.draw()
    board.refresh()
  })

  // Pedestals with spinning tools and price tags. They always show your NEXT tools (price order):
  // the first TOOL_SHOP.ahead unowned ones can be bought, the rest spin as "???" mystery crates
  // (easy at first: a new player sees one or two choices). Every model is built once per pedestal
  // and only the one on show is visible.
  const shopTools = TOOLS.filter((t) => t.id !== 'hand')
  const spinners = []
  const tags = []
  for (let i = 0; i < TOOL_SHOP.pedestals; i++) {
    const px = x + (i - (TOOL_SHOP.pedestals - 1) / 2) * 3.2
    const pz = z - 0.6
    const vip = i === TOOL_SHOP.pedestals - 1
    put(statics, new BoxGeometry(1.3, 1.1, 1.3), std(vip ? '#7a3be2' : '#3a4256', { roughness: 0.5 }), px, 0.85, pz)
    put(statics, new BoxGeometry(1.45, 0.12, 1.45), std(vip ? '#ffd23a' : '#ffffff', { roughness: 0.5 }), px, 1.46, pz)
    if (vip) put(statics, new BoxGeometry(1.5, 3.2, 0.12), neon('#b45cff', 1.8), px, 2.1, z - D / 2 + 0.25, false)
    solidBox(0.65, 0.7, 0.65, px, 0.7, pz)
    const holder = new Group()
    holder.position.set(px, 2.15, pz)
    holder.scale.setScalar(1.5)
    const models = {}
    for (const t of shopTools) {
      const m = bakeGroup(buildToolModel(t.id))
      m.visible = false
      holder.add(m)
      models[t.id] = m
    }
    const mystery = bakeGroup(buildMystery())
    mystery.visible = false
    holder.add(mystery)
    root.add(holder)
    spinners.push({ holder, ph: i * 1.3, pop: 1 })
    const c = canvas(512, 150)
    const tag = canvasSprite(c, 0.75)
    tag.position.set(px, 3.25, pz)
    root.add(tag)
    tags.push({ c, tag, models, mystery, shown: '', spinner: spinners[i] })
  }

  const refreshTags = () => {
    // The next tools you don't own (or, once you own everything, the best four).
    const next = shopTools.filter((t) => !profile.tools.includes(t.id))
    const owned = shopTools.filter((t) => profile.tools.includes(t.id))
    const list = next.length >= TOOL_SHOP.pedestals ? next.slice(0, TOOL_SHOP.pedestals) : [...owned.slice(-(TOOL_SHOP.pedestals - next.length)), ...next]
    tags.forEach((t, i) => {
      const tool = list[i]
      const owned = !!tool && profile.tools.includes(tool.id)
      const locked = !!tool && !owned && next.indexOf(tool) >= TOOL_SHOP.ahead
      const key = tool ? `${tool.id}:${owned}:${locked}` : ''
      for (const m of Object.values(t.models)) m.visible = false
      t.mystery.visible = !!tool && locked
      if (tool && !locked) t.models[tool.id].visible = true
      t.tag.visible = !!tool
      if (tool) paintTag(t.c, tool, owned, locked)
      t.tag.refresh()
      if (t.shown && key !== t.shown) t.spinner.pop = 0 // a new prize pops onto the pedestal
      t.shown = key
    })
  }
  refreshTags()
  fontReady.then(refreshTags)

  const zone = zoneMat(root, x, z + D / 2 + 2.6, '#ffd23a', 2)
  zone.id = 'tools'

  return {
    zones: [zone],
    refreshTags,
    update(dt, elapsed) {
      for (const s of spinners) {
        s.holder.rotation.y = elapsed * 1.2 + s.ph
        s.holder.position.y = 2.15 + Math.sin(elapsed * 2 + s.ph) * 0.08
        if (s.pop < 1) {
          s.pop = Math.min(1, s.pop + dt / 0.5)
          const k = s.pop < 1 ? 1 + Math.sin(s.pop * Math.PI) * 0.45 - (1 - s.pop) * 0.6 : 1
          s.holder.scale.setScalar(1.5 * Math.max(0.05, k))
        }
      }
    },
  }
}
