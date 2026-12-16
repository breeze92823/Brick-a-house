// Debug readout: FPS, frame time, draw calls, triangles, GPU memory counts, the
// governor's rung and pixel ratio, culled props. Off unless the page is opened
// with ?debug, or toggled with F3. Its text is rewritten twice a second, never
// every frame.
export function createPerfHud({ renderer, governor, culler }) {
  const el = document.createElement('pre')
  Object.assign(el.style, {
    position: 'fixed',
    left: 'calc(env(safe-area-inset-left, 0px) + 8px)',
    bottom: 'calc(env(safe-area-inset-bottom, 0px) + 8px)',
    zIndex: 99,
    margin: 0,
    padding: '6px 8px',
    font: '11px/1.35 ui-monospace, Consolas, monospace',
    color: '#d8ffe0',
    background: 'rgba(0, 10, 20, 0.72)',
    borderRadius: '6px',
    pointerEvents: 'none',
    whiteSpace: 'pre',
    display: 'none',
  })
  document.body.appendChild(el)
  // Count the whole frame (scene + bloom passes), not just the last pass: reset once a frame.
  renderer.info.autoReset = false
  let on = new URLSearchParams(location.search).has('debug')
  let frames = 0
  let t = 0
  el.style.display = on ? 'block' : 'none'

  return {
    toggle() {
      on = !on
      el.style.display = on ? 'block' : 'none'
    },
    // Every drawn frame, after rendering (renderer.info then holds this frame's counts).
    update(dt) {
      const i = renderer.info
      if (!on) return i.reset()
      frames++
      t += dt
      if (t < 0.5) return i.reset()
      el.textContent = [
        `${Math.round(frames / t)} fps  ${governor.frameMs.toFixed(1)} ms`,
        `calls ${i.render.calls}  tris ${(i.render.triangles / 1000).toFixed(1)}k`,
        `geo ${i.memory.geometries}  tex ${i.memory.textures}  progs ${i.programs?.length ?? 0}`,
        `dpr ${renderer.getPixelRatio().toFixed(2)}  rung ${governor.rung}`,
        `culled ${culler.hidden}/${culler.count}`,
      ].join('\n')
      frames = 0
      t = 0
      i.reset()
    },
  }
}
