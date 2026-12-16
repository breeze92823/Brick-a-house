// Everyone else in the room, drawn in the world: the Bloxity base rig in each player's look, with
// their name floating over them. Read straight from the room roster (net.players, backend
// PlayerState): position and heading eased toward the last `pose` (sent every NET.poseEvery s),
// `speed` driving the same procedural animator as the local avatar. Only players in this player's
// own world (roster `world`, net.setWorld) are drawn, and at most NET.maxDrawn of them (the
// nearest). Nothing here collides. Offline the set is empty.
import { Group, Vector3 } from 'three'
import { COARSE_POINTER, NET } from './config.js'
import { currentWorld, net } from './net.js'
import { buildDefaultCharacter, loadBaseCharacter } from './avatar/character.js'
import { applyProportions, attachEquippedAccessories } from './avatar/loader.js'
import { disposeAnimator, makeAnimator } from './avatar/animator.js'
import { label } from './propkit.js'

const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a))
const ease = (k, dt) => 1 - Math.exp(-k * dt)
const RANK_EVERY = 0.5 // s between re-picking the nearest NET.maxDrawn

function parseLook(json) {
  try {
    const look = json ? JSON.parse(json) : null
    return look && typeof look === 'object' && look.equipped && typeof look.equipped === 'object' ? look : null
  } catch {
    return null
  }
}

// Phones skip remote shadows (the local avatar keeps its own).
function shadows(root, on) {
  root.traverse((o) => {
    if (o.isMesh || o.isSkinnedMesh) o.castShadow = on
  })
}

export function createRemotePlayers(scene) {
  const group = new Group()
  group.name = 'remotePlayers'
  scene.add(group)
  const remotes = new Map() // sessionId -> remote
  const goal = new Vector3()
  let rankTimer = 0

  function add(id, p) {
    const root = new Group()
    const r = { id, root, avatar: null, animator: null, label: null, name: null, look: undefined, gen: 0, speed: 0, vy: 0, dist: 0, state: p }
    r.pos = new Vector3(p.x, p.y, p.z)
    r.yaw = p.yaw
    setAvatar(r, buildDefaultCharacter())
    group.add(root)
    remotes.set(id, r)
    return r
  }

  function disposeLabel(r) {
    if (!r.label) return
    r.root.remove(r.label)
    r.label.material.map.dispose()
    r.label.material.dispose()
    r.label = null
  }

  function remove(r) {
    r.gen++ // drop a look still loading
    group.remove(r.root)
    disposeAnimator(r.animator)
    disposeLabel(r)
    remotes.delete(r.id)
  }

  function setAvatar(r, avatar) {
    if (r.avatar) r.root.remove(r.avatar)
    disposeAnimator(r.animator)
    shadows(avatar, !COARSE_POINTER)
    r.avatar = avatar
    r.root.add(avatar)
    r.animator = makeAnimator(avatar)
  }

  // The player's look: the shared base rig dressed in their equipped Bloxity items ('' = default).
  async function loadLook(r, json) {
    const mine = ++r.gen
    const look = parseLook(json)
    const avatar = await loadBaseCharacter()
    if (mine !== r.gen) return
    if (look) {
      await attachEquippedAccessories(avatar, look.equipped, { skinTextureUrl: typeof look.skin === 'string' ? look.skin : null })
      if (mine !== r.gen) return
      applyProportions(avatar, look.proportions ?? null)
    }
    setAvatar(r, avatar)
  }

  function setName(r, name) {
    r.name = name
    disposeLabel(r)
    r.label = label(name, NET.labelH, { color: NET.labelColor })
    r.label.position.y = NET.labelY
    r.label.renderOrder = 2
    r.root.add(r.label)
  }

  // Roster -> remotes: add newcomers, drop leavers and anyone in another world.
  function sync() {
    const players = net.connected ? net.players : null
    const world = currentWorld()
    const here = (p, id) => id !== net.sessionId && (p.world || '') === world
    for (const r of remotes.values()) {
      const p = players?.get(r.id)
      if (!p || !here(p, r.id)) remove(r)
    }
    players?.forEach((p, id) => {
      if (!here(p, id)) return
      const r = remotes.get(id) ?? add(id, p)
      r.state = p
      const name = p.username || 'Player'
      if (name !== r.name) setName(r, name)
      if (p.avatar !== r.look) {
        r.look = p.avatar
        loadLook(r, p.avatar).catch((err) => console.warn('[remotePlayers] look failed', err))
      }
    })
  }

  // Only the nearest NET.maxDrawn are drawn and animated (phones draw fewer).
  function rank(from) {
    const list = [...remotes.values()]
    for (const r of list) r.dist = r.pos.distanceToSquared(from)
    list.sort((a, b) => a.dist - b.dist)
    list.forEach((r, i) => (r.root.visible = i < NET.maxDrawn))
  }

  // dt in s; `from` = the local player's position (picks who is drawn).
  function update(dt, from) {
    if (!(dt > 0)) return
    sync()
    rankTimer -= dt
    if (rankTimer <= 0) {
      rankTimer = RANK_EVERY
      rank(from)
    }
    const k = ease(NET.follow, dt)
    for (const r of remotes.values()) {
      const p = r.state
      goal.set(p.x, p.y, p.z)
      const y0 = r.pos.y
      if (r.pos.distanceTo(goal) > NET.snap) {
        r.pos.copy(goal)
        r.yaw = p.yaw
        r.vy = 0
      } else {
        r.pos.lerp(goal, k)
        r.yaw += wrap(p.yaw - r.yaw) * k
        r.vy += ((r.pos.y - y0) / dt - r.vy) * ease(8, dt)
      }
      r.speed += ((p.speed || 0) - r.speed) * ease(8, dt)
      if (!r.root.visible) continue
      r.root.position.copy(r.pos)
      r.root.rotation.y = r.yaw // like main.js's playerGroup (the label is a sprite, so it stays upright)
      r.animator?.update(dt, { grounded: Math.abs(r.vy) < NET.airborneVy, speed: r.speed, verticalVelocity: r.vy, turn: 0 })
    }
  }

  return {
    group,
    update,
    // Drawn remotes: { avatar, animator, speed, grounded, state (roster PlayerState), root }.
    each: (fn) => remotes.forEach((r) => r.root.visible && fn(r)),
    rootOf(uid) {
      for (const r of remotes.values()) if (r.state.uid === uid) return r.root
      return null
    },
    get count() {
      return remotes.size
    },
  }
}
