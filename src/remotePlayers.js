// Everyone else in the room, drawn in the world: the Bloxity base rig in each player's look, with
// their name floating over them. Read straight from the room roster (net.players, backend
// PlayerState): position and heading eased toward the last `pose` (sent every NET.poseEvery s),
// `speed` driving the same procedural animator as the local avatar. Only players in this player's
// own world (roster `world`, net.setWorld) are drawn, and at most NET.maxDrawn of them (the
// nearest). Each one's carried bricks (roster `carry`) ride on their back, and the nearest
// NET.maxPets have their pet (`pet`) hopping after them. Nothing here collides. Offline the set is empty.
import { Group, Vector3 } from 'three'
import { COARSE_POINTER, CULL, NET, PETS } from './config.js'
import { currentWorld, net } from './net.js'
import { buildDefaultCharacter, loadBaseCharacter } from './avatar/character.js'
import { applyProportions, attachEquippedAccessories } from './avatar/loader.js'
import { disposeAnimator, makeAnimator } from './avatar/animator.js'
import { label } from './propkit.js'
import { buildPetModel, followPet } from './hub/pet.js'
import { createCarry } from './site/carry.js'

const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a))
const ease = (k, dt) => 1 - Math.exp(-k * dt)
const RANK_EVERY = 0.5 // s between re-picking the nearest NET.maxDrawn
const ANIM_FAR2 = NET.animFar * NET.animFar // r.dist is squared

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

  function removePet(r) {
    if (!r.pet) return
    group.remove(r.pet)
    r.pet.traverse((o) => {
      o.geometry?.dispose()
      o.material?.dispose()
    })
    r.pet = null
  }

  function updatePet(r, dt, elapsed) {
    const id = r.root.visible && r.near < NET.maxPets ? r.state.pet : ''
    if (!PETS[id]) return removePet(r)
    if (r.petId !== id || !r.pet) {
      removePet(r)
      r.petId = id
      r.pet = buildPetModel(id)
      shadows(r.pet, !COARSE_POINTER)
      group.add(r.pet)
      r.petPos = { x: r.pos.x + 1.2, y: r.pos.y, z: r.pos.z + 1.2, facing: r.yaw, hop: 0, pop: 0 }
    }
    followPet(r.pet, r.petPos, dt, elapsed, r.pos, r.yaw)
  }

  // Their stack, made on the first brick (only build sites have any).
  function updateCarry(r, dt) {
    const code = r.state.carry || ''
    if (!r.carry) {
      if (!code || !r.root.visible) return
      r.carry = createCarry(group, null)
      if (COARSE_POINTER) shadows(r.carry.root, false)
    }
    if (!r.root.visible) return void (r.carry.root.visible = false)
    r.carry.show(code)
    r.carry.update(dt, r.body, false)
  }

  function add(id, p) {
    const root = new Group()
    const r = { id, root, avatar: null, animator: null, label: null, name: null, look: undefined, gen: 0, speed: 0, vy: 0, dist: 0, near: 0, state: p, pet: null, petId: '', petPos: null, carry: null }
    r.pos = new Vector3(p.x, p.y, p.z)
    r.yaw = p.yaw
    r.body = { renderPosition: r.pos, velocity: new Vector3(), facing: r.yaw } // what carry.js reads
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
    removePet(r)
    r.carry?.dispose()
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
    list.forEach((r, i) => {
      r.near = i
      r.root.visible = i < NET.maxDrawn
      // Too far to read: the name tag skips drawing (a layer the camera ignores, not .visible).
      r.label?.layers.set(r.dist > NET.labelFar * NET.labelFar ? CULL.layer : 0)
    })
  }

  // dt in s; `from` = the local player's position (picks who is drawn).
  function update(dt, from, elapsed) {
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
      const x0 = r.pos.x
      const y0 = r.pos.y
      const z0 = r.pos.z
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
      r.body.velocity.set((r.pos.x - x0) / dt, 0, (r.pos.z - z0) / dt)
      r.body.facing = r.yaw
      updateCarry(r, dt)
      updatePet(r, dt, elapsed)
      if (!r.root.visible) continue
      r.root.position.copy(r.pos)
      r.root.rotation.y = r.yaw // like main.js's playerGroup (the label is a sprite, so it stays upright)
      // Far remotes (a few pixels tall) pose every NET.animFarEvery frames with the summed
      // dt, so their motion keeps its speed; bones are the costly part of a remote.
      r.animDt = (r.animDt ?? 0) + dt
      r.animTick = (r.animTick ?? 0) + 1
      if (r.dist > ANIM_FAR2 && r.animTick < NET.animFarEvery) continue
      r.animTick = 0
      r.animator?.update(r.animDt, { grounded: Math.abs(r.vy) < NET.airborneVy, speed: r.speed, verticalVelocity: r.vy, turn: 0 })
      r.animDt = 0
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
