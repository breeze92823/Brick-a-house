import { mulberry32 } from '../textures.js'

// Canvas painters for the hub: bricks, dirt, path arrows, awnings, the build
// pad billboards, leaderboards, the wheel face and wooden signs.
const FONT = 'Fredoka, "Arial Black", sans-serif'

export function canvas(w, h = w) {
  const c = document.createElement('canvas')
  c.width = w
  c.height = h
  return c
}

// Running-bond bricks with mortar; `rows` courses per tile (tiles seamlessly).
export function paintBricks(base = '#c9553b', mortar = '#e9d8c4', size = 256, rows = 8, seed = 3) {
  const rand = mulberry32(seed)
  const c = canvas(size)
  const ctx = c.getContext('2d')
  ctx.fillStyle = mortar
  ctx.fillRect(0, 0, size, size)
  const h = size / rows
  const w = h * 2
  const gap = Math.max(2, size / 96)
  const col = parseInt(base.slice(1), 16)
  for (let r = 0; r < rows; r++) {
    const off = r % 2 ? w / 2 : 0
    for (let x = -w; x < size + w; x += w) {
      const k = 0.82 + rand() * 0.3
      const cr = Math.min(255, ((col >> 16) & 255) * k) | 0
      const cg = Math.min(255, ((col >> 8) & 255) * k) | 0
      const cb = Math.min(255, (col & 255) * k) | 0
      ctx.fillStyle = `rgb(${cr},${cg},${cb})`
      ctx.fillRect(x + off + gap / 2, r * h + gap / 2, w - gap, h - gap)
      ctx.fillStyle = 'rgba(255,255,255,0.12)'
      ctx.fillRect(x + off + gap / 2, r * h + gap / 2, w - gap, (h - gap) * 0.22)
    }
  }
  return c
}

// Packed dirt: mottled brown with pebbles and darker blotches (tiles seamlessly).
export function paintDirt(base = '#9a7552', dark = '#7c5b3f', size = 512) {
  const rand = mulberry32(88)
  const c = canvas(size)
  const ctx = c.getContext('2d')
  ctx.fillStyle = base
  ctx.fillRect(0, 0, size, size)
  const wrap = (x, y, r, fn) => {
    for (const ox of [-size, 0, size]) for (const oy of [-size, 0, size]) if (x + ox > -r && x + ox < size + r && y + oy > -r && y + oy < size + r) fn(x + ox, y + oy)
  }
  for (let i = 0; i < 60; i++) {
    const x = rand() * size
    const y = rand() * size
    const r = 30 + rand() * 80
    const light = rand() < 0.45
    wrap(x, y, r, (px, py) => {
      const g = ctx.createRadialGradient(px, py, 0, px, py, r)
      g.addColorStop(0, light ? 'rgba(200,160,110,0.22)' : 'rgba(80,55,35,0.22)')
      g.addColorStop(1, 'rgba(0,0,0,0)')
      ctx.fillStyle = g
      ctx.fillRect(px - r, py - r, r * 2, r * 2)
    })
  }
  for (let i = 0; i < 2600; i++) {
    const x = rand() * size
    const y = rand() * size
    const r = 0.6 + rand() * 2.2
    ctx.fillStyle = rand() < 0.5 ? dark : `rgba(235,210,170,${0.4 + rand() * 0.4})`
    ctx.beginPath()
    ctx.arc(x, y, r, 0, Math.PI * 2)
    ctx.fill()
  }
  return c
}

// Arrow strip for the guide paths: chevrons pointing up the texture (+v),
// transparent between them. Scroll offset.y to make them march.
export function paintChevronStrip(color = '#38e06a', w = 128, h = 128) {
  const c = canvas(w, h)
  const ctx = c.getContext('2d')
  ctx.lineCap = 'round'
  ctx.lineJoin = 'round'
  const draw = (stroke, lw) => {
    ctx.strokeStyle = stroke
    ctx.lineWidth = lw
    ctx.beginPath()
    ctx.moveTo(w * 0.18, h * 0.72)
    ctx.lineTo(w * 0.5, h * 0.36)
    ctx.lineTo(w * 0.82, h * 0.72)
    ctx.stroke()
  }
  draw('rgba(10,60,20,0.55)', 26)
  draw(color, 16)
  return c
}

// Vertical awning stripes.
export function paintStripes(a, b, w = 128, h = 32, n = 8) {
  const c = canvas(w, h)
  const ctx = c.getContext('2d')
  for (let i = 0; i < n; i++) {
    ctx.fillStyle = i % 2 ? b : a
    ctx.fillRect((i * w) / n, 0, w / n + 1, h)
  }
  ctx.fillStyle = 'rgba(0,0,0,0.12)'
  ctx.fillRect(0, h * 0.8, w, h * 0.2)
  return c
}

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath()
  ctx.moveTo(x + r, y)
  ctx.arcTo(x + w, y, x + w, y + h, r)
  ctx.arcTo(x + w, y + h, x, y + h, r)
  ctx.arcTo(x, y + h, x, y, r)
  ctx.arcTo(x, y, x + w, y, r)
  ctx.closePath()
}

function outlined(ctx, text, x, y, px, fill, stroke = '#10203a', lw = px * 0.16, weight = 700) {
  ctx.font = `${weight} ${px}px ${FONT}`
  ctx.lineJoin = 'round'
  ctx.lineWidth = lw
  ctx.strokeStyle = stroke
  ctx.strokeText(text, x, y)
  ctx.fillStyle = fill
  ctx.fillText(text, x, y)
}

// A little picture of a pad's house (sky, lawn, walls, roof, windows) in the rect x, y, w, h.
// The pad billboards and the New Game window (hud/lobby.js) both draw it.
export function paintHousePicture(ctx, house, px, py, pw, ph) {
  const sky = ctx.createLinearGradient(0, py, 0, py + ph)
  sky.addColorStop(0, house.sky)
  sky.addColorStop(1, '#ffffff')
  ctx.fillStyle = sky
  roundRect(ctx, px, py, pw, ph, 16)
  ctx.fill()
  ctx.save()
  roundRect(ctx, px, py, pw, ph, 16)
  ctx.clip()
  ctx.fillStyle = '#62c255'
  ctx.fillRect(px, py + ph * 0.78, pw, ph * 0.3)
  const tall = house.id === 'penthouse'
  const wide = house.id === 'villa' ? 0.62 : house.id === 'bungalow' ? 0.56 : 0.42
  const hw = pw * wide
  const hx = px + (pw - hw) / 2
  const hh = tall ? ph * 0.62 : ph * 0.36
  const hy = py + ph * 0.8 - hh
  ctx.fillStyle = house.wall
  ctx.fillRect(hx, hy, hw, hh)
  ctx.fillStyle = house.roof
  if (tall) {
    ctx.fillRect(hx - 8, hy - 10, hw + 16, 14)
  } else {
    ctx.beginPath()
    ctx.moveTo(hx - 14, hy + 4)
    ctx.lineTo(hx + hw / 2, hy - ph * 0.22)
    ctx.lineTo(hx + hw + 14, hy + 4)
    ctx.closePath()
    ctx.fill()
  }
  ctx.fillStyle = '#5bc8ff'
  const rows = tall ? 4 : 1
  const cols = Math.round(hw / 46)
  for (let r = 0; r < rows; r++) {
    for (let i = 0; i < cols; i++) {
      const wx = hx + 14 + i * ((hw - 28) / cols)
      const wy = hy + 12 + r * (hh / rows)
      ctx.fillRect(wx, wy, (hw - 28) / cols - 12, Math.min(26, hh / rows - 18))
    }
  }
  ctx.fillStyle = '#7a4a26'
  if (!tall) ctx.fillRect(hx + hw / 2 - 14, hy + hh - 40, 28, 40)
  ctx.restore()
}

// Build pad billboard: the house picture, its name, a status band and either a builders line or,
// for a team forming on the pad, its slots (`slots` = { size, names }: an initial per member,
// "+" for each free seat). Redrawn when the pad's view changes.
export function paintPadBoard(c, house, { status, color, players, slots = null }) {
  const W = c.width
  const H = c.height
  const ctx = c.getContext('2d')
  ctx.clearRect(0, 0, W, H)
  // frame
  ctx.fillStyle = '#2a3348'
  roundRect(ctx, 0, 0, W, H, 26)
  ctx.fill()
  const py = 18
  const ph = H * 0.56
  paintHousePicture(ctx, house, 18, py, W - 36, ph)
  // name + status
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  outlined(ctx, house.name, W / 2, py + ph + 44, 46, '#ffffff')
  ctx.fillStyle = color
  roundRect(ctx, W * 0.12, py + ph + 80, W * 0.76, 50, 25)
  ctx.fill()
  outlined(ctx, status, W / 2, py + ph + 106, 32, '#ffffff', 'rgba(0,0,0,0.45)', 6)
  if (!slots) {
    outlined(ctx, players, W / 2, H - 26, 30, '#cfe0ff', '#10203a', 5, 600)
    return
  }
  const r = 17
  const gap = 10
  const n = slots.size
  let x = W / 2 - ((n - 1) * (r * 2 + gap)) / 2
  const y = H - 28
  for (let i = 0; i < n; i++, x += r * 2 + gap) {
    const name = slots.names[i]
    ctx.beginPath()
    ctx.arc(x, y, r, 0, Math.PI * 2)
    ctx.fillStyle = name ? (i === 0 ? '#ffd23a' : '#36f07a') : '#3a4560'
    ctx.fill()
    ctx.lineWidth = 4
    ctx.strokeStyle = '#10203a'
    ctx.stroke()
    outlined(ctx, name ? name.trim().charAt(0).toUpperCase() || '?' : '+', x, y + 1, 22, '#ffffff', '#10203a', 4)
  }
}

// Leaderboard: header band and ten rows; `rows` = [{ name, value, me }].
export function paintBoard(c, title, color, rows) {
  const W = c.width
  const H = c.height
  const ctx = c.getContext('2d')
  ctx.clearRect(0, 0, W, H)
  const bg = ctx.createLinearGradient(0, 0, 0, H)
  bg.addColorStop(0, '#22304f')
  bg.addColorStop(1, '#131b30')
  ctx.fillStyle = bg
  roundRect(ctx, 0, 0, W, H, 24)
  ctx.fill()
  ctx.fillStyle = color
  roundRect(ctx, 14, 14, W - 28, 70, 18)
  ctx.fill()
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  outlined(ctx, title, W / 2, 50, 40, '#ffffff')
  const top = 100
  const rh = (H - top - 18) / 10
  const medals = ['#ffd23a', '#dfe6f0', '#e08a4a']
  for (let i = 0; i < 10; i++) {
    const y = top + i * rh
    const r = rows[i]
    ctx.fillStyle = r?.me ? 'rgba(80,220,110,0.35)' : i % 2 ? 'rgba(255,255,255,0.05)' : 'rgba(255,255,255,0.1)'
    roundRect(ctx, 14, y + 3, W - 28, rh - 6, 12)
    ctx.fill()
    ctx.textAlign = 'left'
    ctx.fillStyle = medals[i] ?? '#9fb0d0'
    ctx.beginPath()
    ctx.arc(46, y + rh / 2, rh * 0.32, 0, Math.PI * 2)
    ctx.fill()
    ctx.textAlign = 'center'
    outlined(ctx, String(i + 1), 46, y + rh / 2 + 1, rh * 0.38, '#ffffff', '#10203a', 4)
    ctx.textAlign = 'left'
    outlined(ctx, r ? r.name : '- - -', 80, y + rh / 2 + 1, rh * 0.42, r ? '#ffffff' : '#5d6b8a', '#10203a', 4, 600)
    ctx.textAlign = 'right'
    if (r) outlined(ctx, r.value, W - 30, y + rh / 2 + 1, rh * 0.42, '#ffe680', '#10203a', 4, 600)
  }
}

// The prize wheel face: coloured slices with outlined labels, a rim of bulbs.
export function paintWheel(prizes, size = 512) {
  const c = canvas(size)
  const ctx = c.getContext('2d')
  const m = size / 2
  const n = prizes.length
  const r = m - 10
  for (let i = 0; i < n; i++) {
    // Slice i is centred on angle -90deg + i*step (canvas angles, clockwise).
    const a0 = -Math.PI / 2 + ((i - 0.5) * Math.PI * 2) / n
    const a1 = a0 + (Math.PI * 2) / n
    ctx.fillStyle = prizes[i].color
    ctx.beginPath()
    ctx.moveTo(m, m)
    ctx.arc(m, m, r, a0, a1)
    ctx.closePath()
    ctx.fill()
    ctx.strokeStyle = '#ffffff'
    ctx.lineWidth = 6
    ctx.stroke()
    ctx.save()
    ctx.translate(m, m)
    ctx.rotate(-Math.PI / 2 + (i * Math.PI * 2) / n + Math.PI / 2)
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    outlined(ctx, prizes[i].label, 0, -r * 0.66, prizes[i].label.length > 4 ? 34 : 44, '#ffffff', '#10203a', 8)
    ctx.restore()
  }
  ctx.lineWidth = 16
  ctx.strokeStyle = '#ffd23a'
  ctx.beginPath()
  ctx.arc(m, m, r, 0, Math.PI * 2)
  ctx.stroke()
  for (let i = 0; i < 24; i++) {
    const a = (i / 24) * Math.PI * 2
    ctx.fillStyle = i % 2 ? '#ffffff' : '#fff2a8'
    ctx.beginPath()
    ctx.arc(m + Math.cos(a) * r, m + Math.sin(a) * r, 7, 0, Math.PI * 2)
    ctx.fill()
  }
  const hub = ctx.createRadialGradient(m - 10, m - 10, 4, m, m, 52)
  hub.addColorStop(0, '#fff6b0')
  hub.addColorStop(1, '#e8a400')
  ctx.fillStyle = hub
  ctx.beginPath()
  ctx.arc(m, m, 46, 0, Math.PI * 2)
  ctx.fill()
  ctx.lineWidth = 6
  ctx.strokeStyle = '#ffffff'
  ctx.stroke()
  return c
}

// A wooden plank sign with a big outlined title and an optional sub-line.
export function paintWoodSign(title, sub = '', { w = 1024, h = 256, title: tc = '#ffd66b', plank = '#7a4a26' } = {}) {
  const c = canvas(w, h)
  const draw = () => {
    const ctx = c.getContext('2d')
    ctx.clearRect(0, 0, w, h)
    ctx.fillStyle = plank
    roundRect(ctx, 0, 0, w, h, 22)
    ctx.fill()
    const rand = mulberry32(12)
    for (let i = 0; i < 5; i++) {
      ctx.fillStyle = `rgba(0,0,0,${0.08 + rand() * 0.08})`
      ctx.fillRect(10, (i * h) / 5 + 2, w - 20, 3)
    }
    ctx.strokeStyle = 'rgba(0,0,0,0.35)'
    ctx.lineWidth = 10
    roundRect(ctx, 6, 6, w - 12, h - 12, 18)
    ctx.stroke()
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    outlined(ctx, title, w / 2, sub ? h * 0.4 : h / 2, Math.min(h * 0.42, (w * 1.4) / Math.max(title.length, 1)), tc, '#3a1f0c', h * 0.06)
    if (sub) {
      ctx.fillStyle = '#2a170a'
      roundRect(ctx, w * 0.12, h * 0.66, w * 0.76, h * 0.22, h * 0.06)
      ctx.fill()
      outlined(ctx, sub, w / 2, h * 0.77, h * 0.13, '#ffffff', '#2a170a', 4, 600)
    }
  }
  draw()
  return { canvas: c, draw }
}

// Chalk-style news board.
export function paintNews(news, w = 768, h = 512) {
  const c = canvas(w, h)
  const draw = () => {
    const ctx = c.getContext('2d')
    ctx.fillStyle = '#1f2d24'
    ctx.fillRect(0, 0, w, h)
    ctx.strokeStyle = '#7a4a26'
    ctx.lineWidth = 22
    ctx.strokeRect(11, 11, w - 22, h - 22)
    ctx.textAlign = 'left'
    ctx.textBaseline = 'middle'
    outlined(ctx, news.title, 44, 76, 60, '#ffd23a', '#000000', 4)
    news.lines.forEach((line, i) => {
      ctx.font = `600 30px ${FONT}`
      ctx.fillStyle = i === news.lines.length - 1 ? '#7fffb0' : '#f4f4f4'
      wrapText(ctx, line, 44, 150 + i * 86, w - 88, 34)
    })
  }
  draw()
  return { canvas: c, draw }
}

function wrapText(ctx, text, x, y, maxW, lh) {
  const words = text.split(' ')
  let line = ''
  let yy = y
  for (const word of words) {
    const test = line ? `${line} ${word}` : word
    if (ctx.measureText(test).width > maxW && line) {
      ctx.fillText(line, x, yy)
      line = word
      yy += lh
    } else line = test
  }
  ctx.fillText(line, x, yy)
}

// A big outlined line of text on a transparent canvas (countdowns etc.), redrawn in place.
export function paintBanner(c, text, fill = '#ffd23a', stroke = '#3a1f0c') {
  const ctx = c.getContext('2d')
  ctx.clearRect(0, 0, c.width, c.height)
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  outlined(ctx, text, c.width / 2, c.height / 2, c.height * 0.62, fill, stroke, c.height * 0.12)
}

// Emblem painted in the middle of the plaza: a brick house in a ring.
export function paintEmblem(size = 512) {
  const c = canvas(size)
  const ctx = c.getContext('2d')
  const m = size / 2
  ctx.strokeStyle = 'rgba(255,255,255,0.9)'
  ctx.lineWidth = 14
  ctx.beginPath()
  ctx.arc(m, m, m - 20, 0, Math.PI * 2)
  ctx.stroke()
  ctx.setLineDash([22, 18])
  ctx.lineWidth = 8
  ctx.beginPath()
  ctx.arc(m, m, m - 52, 0, Math.PI * 2)
  ctx.stroke()
  ctx.setLineDash([])
  ctx.fillStyle = 'rgba(255,255,255,0.92)'
  ctx.beginPath()
  ctx.moveTo(m - 120, m - 6)
  ctx.lineTo(m, m - 118)
  ctx.lineTo(m + 120, m - 6)
  ctx.closePath()
  ctx.fill()
  ctx.fillRect(m - 92, m - 10, 184, 120)
  ctx.fillStyle = 'rgba(0,0,0,0)'
  ctx.globalCompositeOperation = 'destination-out'
  for (let r = 0; r < 4; r++) {
    for (let i = -1; i < 4; i++) {
      const off = r % 2 ? 23 : 0
      ctx.fillRect(m - 92 + i * 46 + off, m + r * 30 - 10, 4, 30)
    }
    ctx.fillRect(m - 92, m + r * 30 + 18, 184, 4)
  }
  ctx.globalCompositeOperation = 'source-over'
  return c
}
