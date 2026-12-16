import { CylinderGeometry, Group, Mesh, MeshStandardMaterial, SphereGeometry, TorusGeometry, Vector3 } from 'three'
import { SITE } from '../config.js'
import { RAPIER, world } from '../physics.js'

// The wrecking ball: drops in on its chain from the sky beside the finished
// house, swings in as a pendulum (theta'' = -g/L sin theta) and smashes through
// it. It is a kinematic Rapier ball, so the loose bricks it meets after the
// blow really get shoved. onImpact(at, dir) fires once, as it reaches the wall.

const pos = new Vector3()
const top = new Vector3()

export function createWreckingBall(root) {
  const B = SITE.wreck.ball
  const group = new Group()
  group.visible = false
  root.add(group)
  const steel = new MeshStandardMaterial({ color: '#3a3f48', metalness: 0.85, roughness: 0.35 })
  const ball = new Mesh(new SphereGeometry(B.radius, 24, 16), steel)
  ball.castShadow = true
  const shackle = new Mesh(new TorusGeometry(0.32, 0.09, 8, 16), steel)
  const chain = new Mesh(new CylinderGeometry(0.07, 0.07, 1, 6), new MeshStandardMaterial({ color: '#5a5f66', metalness: 0.7, roughness: 0.5 }))
  chain.castShadow = true
  group.add(ball, shackle, chain)

  let run = null
  let body = null

  function stop() {
    if (body) world.removeRigidBody(body)
    body = null
    run = null
    group.visible = false
  }

  return {
    get active() {
      return !!run
    },
    // center: house centre (ground); side: unit vector from the house to where
    // the ball starts; half: the house's half-extent along `side`.
    start({ center, side, half, topY, onImpact }) {
      stop()
      const pivot = center.clone().setY(topY + B.pivotAbove)
      const L = pivot.y - topY * 0.45
      run = { pivot, L, side: side.clone(), half, theta: B.startAngle, omega: 0, t: 0, phase: 'drop', hit: false, onImpact, center: center.clone() }
      body = world.createRigidBody(RAPIER.RigidBodyDesc.kinematicPositionBased().setTranslation(pivot.x, pivot.y + 30, pivot.z))
      world.createCollider(RAPIER.ColliderDesc.ball(B.radius).setFriction(0.4), body)
      group.visible = true
    },
    stop,
    update(dt) {
      if (!run) return
      run.t += dt
      let lift = 0
      if (run.phase === 'drop') {
        // Lowered in on the chain, already pulled back.
        const k = Math.min(1, run.t / B.drop)
        lift = (1 - k * (2 - k)) * 30
        if (k >= 1) {
          run.phase = 'swing'
          run.t = 0
        }
      } else if (run.phase === 'swing') {
        const g = B.gravity
        const steps = Math.ceil(dt / (1 / 120))
        const h = dt / steps
        for (let s = 0; s < steps; s++) {
          run.omega += (-g / run.L) * Math.sin(run.theta) * h
          run.theta += run.omega * h
        }
        if (run.t > B.swingTime) {
          run.phase = 'leave'
          run.t = 0
        }
      } else {
        // Hauled back up into the sky.
        const k = Math.min(1, run.t / 1.2)
        lift = k * k * 35
        if (k >= 1) return stop()
      }
      const { pivot, L, side } = run
      pos.set(pivot.x + side.x * Math.sin(run.theta) * L, pivot.y - Math.cos(run.theta) * L + lift, pivot.z + side.z * Math.sin(run.theta) * L)
      // The blow: the ball reaches the wall.
      if (run.phase === 'swing' && !run.hit) {
        const along = (pos.x - run.center.x) * side.x + (pos.z - run.center.z) * side.z
        if (along <= run.half + B.radius * 0.5) {
          run.hit = true
          run.omega *= B.keep // it loses most of its speed in the wall
          run.onImpact?.(pos.clone(), side.clone().negate())
        }
      }
      ball.position.copy(pos)
      ball.rotation.set(0, 0, -run.theta)
      top.set(pivot.x, pivot.y + lift, pivot.z)
      // Chain from the shackle to the pivot; the shackle sits on the ball.
      const sx = pos.x
      const sy = pos.y + B.radius + 0.25
      const sz = pos.z
      shackle.position.set(sx, sy, sz)
      shackle.lookAt(top)
      const len = Math.hypot(top.x - sx, top.y - sy, top.z - sz)
      chain.position.set((top.x + sx) / 2, (top.y + sy) / 2, (top.z + sz) / 2)
      chain.scale.set(1, len, 1)
      chain.lookAt(top)
      chain.rotateX(Math.PI / 2)
      body?.setNextKinematicTranslation({ x: pos.x, y: pos.y, z: pos.z })
    },
  }
}
