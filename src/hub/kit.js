import { CanvasTexture, DoubleSide, Mesh, MeshBasicMaterial, MeshStandardMaterial, PlaneGeometry, Sprite, SpriteMaterial, SRGBColorSpace } from 'three'
import { fontReady } from '../propkit.js'
import { bake } from '../bake.js'
import { canvas } from './paint.js'

// Small helpers shared by the hub builders.

// Yaw that turns an object at (x, z) so its local +Z looks at the plaza centre.
export const yawToCenter = (x, z) => Math.atan2(-x, -z)

export function srgbTexture(c) {
  const t = new CanvasTexture(c)
  t.colorSpace = SRGBColorSpace
  t.anisotropy = 4
  return t
}

// A sprite showing a canvas, `height` metres tall; call .refresh() after redrawing it.
export function canvasSprite(c, height, { depthTest = true } = {}) {
  const tex = srgbTexture(c)
  const s = new Sprite(new SpriteMaterial({ map: tex, transparent: true, depthWrite: false, depthTest, fog: false }))
  s.scale.set((height * c.width) / c.height, height, 1)
  s.refresh = () => {
    tex.needsUpdate = true
  }
  return s
}

// A flat board (both sides) showing a canvas, w x h metres; .refresh() after redrawing.
export function canvasBoard(c, w, h, { lit = false, emissive = 0.35 } = {}) {
  const tex = srgbTexture(c)
  const mat = lit
    ? new MeshStandardMaterial({ map: tex, emissiveMap: tex, emissive: '#ffffff', emissiveIntensity: emissive, roughness: 0.8, transparent: true })
    : new MeshBasicMaterial({ map: tex, transparent: true, side: DoubleSide })
  const m = new Mesh(new PlaneGeometry(w, h), mat)
  m.refresh = () => {
    tex.needsUpdate = true
  }
  return m
}

// "PLAY"-style speech bubble: a rounded pill with an outline and a little tail.
export function paintBubble(text, fill = '#3ddc4f', w = 360, h = 200) {
  const c = canvas(w, h)
  const draw = () => {
    const ctx = c.getContext('2d')
    ctx.clearRect(0, 0, w, h)
    const bh = h * 0.72
    const r = bh / 2
    const path = () => {
      ctx.beginPath()
      ctx.moveTo(r + 8, 8)
      ctx.lineTo(w - r - 8, 8)
      ctx.arc(w - r - 8, r + 8, r - 0, -Math.PI / 2, Math.PI / 2)
      ctx.lineTo(w / 2 + 24, bh + 8)
      ctx.lineTo(w / 2, h - 6)
      ctx.lineTo(w / 2 - 24, bh + 8)
      ctx.lineTo(r + 8, bh + 8)
      ctx.arc(r + 8, r + 8, r, Math.PI / 2, -Math.PI / 2)
      ctx.closePath()
    }
    path()
    ctx.lineWidth = 14
    ctx.strokeStyle = '#0e3b17'
    ctx.stroke()
    const g = ctx.createLinearGradient(0, 8, 0, bh)
    g.addColorStop(0, '#8dff7a')
    g.addColorStop(0.5, fill)
    g.addColorStop(1, '#1f9e33')
    ctx.fillStyle = g
    ctx.fill()
    ctx.fillStyle = 'rgba(255,255,255,0.35)'
    ctx.beginPath()
    ctx.ellipse(w / 2, bh * 0.3, w * 0.36, bh * 0.14, 0, 0, Math.PI * 2)
    ctx.fill()
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    ctx.font = `700 ${bh * 0.56}px Fredoka, "Arial Black", sans-serif`
    ctx.lineJoin = 'round'
    ctx.lineWidth = 12
    ctx.strokeStyle = '#0e3b17'
    ctx.strokeText(text, w / 2, r + 12)
    ctx.fillStyle = '#ffffff'
    ctx.fillText(text, w / 2, r + 12)
  }
  draw()
  fontReady.then(draw)
  return { canvas: c, draw }
}

// Damped spring toward 1 for pop-in scales: call with the element's state each frame.
export function springTo(state, target, dt, k = 180, damp = 14) {
  const a = (target - state.v) * k - state.vel * damp
  state.vel += a * dt
  state.v += state.vel * dt
  return state.v
}

// Merges a group's meshes into one mesh per material, keeping the group's own
// transform (for moving parts built from many boxes: one draw call each).
export function bakeGroup(group, castShadow = true) {
  const b = bake(group, castShadow)
  b.position.copy(group.position)
  b.rotation.copy(group.rotation)
  b.scale.copy(group.scale)
  return b
}
