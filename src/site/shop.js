import { BoxGeometry, ConeGeometry, CylinderGeometry, Group, MeshStandardMaterial, TorusGeometry } from 'three'
import { SITE, TOOLS } from '../config.js'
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
  } else {
    put(g, new BoxGeometry(0.3, 0.4, 0.15), std('#ffd23a'), 0, 0, 0)
  }
  return g
}

function paintTag(c, tool, owned) {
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

  // Pedestals with spinning tools and price tags.
  const shown = TOOLS.filter((t) => t.id !== 'hand')
  const spinners = []
  const tags = []
  shown.forEach((tool, i) => {
    const px = x + (i - (shown.length - 1) / 2) * 3.2
    const pz = z - 0.6
    const vip = tool.id === 'golden'
    put(statics, new BoxGeometry(1.3, 1.1, 1.3), std(vip ? '#7a3be2' : '#3a4256', { roughness: 0.5 }), px, 0.85, pz)
    put(statics, new BoxGeometry(1.45, 0.12, 1.45), std(vip ? '#ffd23a' : '#ffffff', { roughness: 0.5 }), px, 1.46, pz)
    if (vip) put(statics, new BoxGeometry(1.5, 3.2, 0.12), neon('#b45cff', 1.8), px, 2.1, z - D / 2 + 0.25, false)
    solidBox(0.65, 0.7, 0.65, px, 0.7, pz)
    const model = bakeGroup(buildToolModel(tool.id))
    const holder = new Group()
    holder.position.set(px, 2.15, pz)
    holder.scale.setScalar(1.5)
    holder.add(model)
    root.add(holder)
    spinners.push({ holder, ph: i * 1.3 })
    const c = canvas(512, 150)
    const tag = canvasSprite(c, 0.75)
    tag.position.set(px, 3.25, pz)
    root.add(tag)
    tags.push({ tool, c, tag })
  })

  const refreshTags = () => {
    for (const t of tags) {
      paintTag(t.c, t.tool, profile.tools.includes(t.tool.id))
      t.tag.refresh()
    }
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
      }
    },
  }
}
