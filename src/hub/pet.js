import { BoxGeometry, ConeGeometry, Group, Mesh, MeshBasicMaterial, MeshStandardMaterial, SphereGeometry } from 'three'
import { PETS, RARITY_COLORS, TROWELS } from '../config.js'
import { put } from '../propkit.js'
import { profile, subscribe } from '../save.js'
import { canvas } from './paint.js'
import { canvasSprite } from './kit.js'
import { isFirstPerson } from '../modes.js'

// The equipped pet (a little blocky animal that hops after you) and the title
// plate over your head ("* GOLD TROWEL *" + your name).

const box = (w, h, d) => new BoxGeometry(w, h, d)

export function buildPetModel(id) {
  const def = PETS[id] ?? PETS.puppy
  const g = new Group()
  const body = new MeshStandardMaterial({ color: def.body, roughness: 0.6, metalness: def.shape === 'robot' || id === 'goldpup' ? 0.5 : 0 })
  const accent = def.shape === 'robot' ? new MeshBasicMaterial({ color: def.accent }) : new MeshStandardMaterial({ color: def.accent, roughness: 0.6 })
  const black = new MeshStandardMaterial({ color: '#16181d', roughness: 0.4 })
  const parts = { legs: [], tail: null, head: null }
  put(g, box(0.5, 0.42, 0.72), body, 0, 0.42, 0)
  const head = new Group()
  head.position.set(0, 0.78, 0.36)
  g.add(head)
  parts.head = head
  put(head, box(0.5, 0.44, 0.44), body, 0, 0, 0)
  // Eyes + nose.
  for (const s of [-1, 1]) put(head, box(0.08, 0.1, 0.02), def.shape === 'robot' ? accent : black, s * 0.12, 0.05, 0.225, false)
  put(head, box(0.1, 0.07, 0.04), black, 0, -0.07, 0.235, false)
  if (def.shape === 'bear') {
    for (const s of [-1, 1]) put(head, box(0.16, 0.14, 0.02), accent, s * 0.12, 0.05, 0.221, false) // panda eye patches
    for (const s of [-1, 1]) put(head, box(0.14, 0.14, 0.1), accent, s * 0.2, 0.26, 0)
  } else if (def.shape === 'cat' || def.shape === 'fox') {
    for (const s of [-1, 1]) {
      const ear = new Mesh(new ConeGeometry(0.1, 0.22, 4), def.shape === 'fox' ? body : body)
      ear.position.set(s * 0.16, 0.3, 0)
      ear.rotation.y = Math.PI / 4
      head.add(ear)
    }
    if (def.shape === 'fox') put(head, box(0.3, 0.12, 0.08), accent, 0, -0.12, 0.2, false)
  } else if (def.shape === 'bunny') {
    for (const s of [-1, 1]) put(head, box(0.1, 0.42, 0.06), body, s * 0.12, 0.4, 0)
    for (const s of [-1, 1]) put(head, box(0.05, 0.3, 0.02), accent, s * 0.12, 0.42, 0.035, false)
  } else if (def.shape === 'robot') {
    put(head, box(0.04, 0.25, 0.04), body, 0, 0.34, 0)
    put(head, new SphereGeometry(0.06, 8, 6), accent, 0, 0.48, 0, false)
  } else {
    // Dog: floppy ears.
    for (const s of [-1, 1]) put(head, box(0.1, 0.24, 0.16), def.accent ? new MeshStandardMaterial({ color: def.accent }) : body, s * 0.28, -0.02, 0)
  }
  // Legs.
  for (const [lx, lz] of [[-0.16, 0.24], [0.16, 0.24], [-0.16, -0.24], [0.16, -0.24]]) {
    const leg = new Group()
    leg.position.set(lx, 0.26, lz)
    put(leg, box(0.14, 0.26, 0.14), body, 0, -0.13, 0)
    g.add(leg)
    parts.legs.push(leg)
  }
  // Tail.
  const tail = new Group()
  tail.position.set(0, 0.55, -0.36)
  g.add(tail)
  const tailLen = def.shape === 'fox' ? 0.42 : def.shape === 'bunny' || def.shape === 'bear' ? 0.12 : 0.3
  put(tail, box(0.12, 0.12, tailLen), def.shape === 'fox' ? body : body, 0, 0.05, -tailLen / 2)
  if (def.shape === 'fox') put(tail, box(0.13, 0.13, 0.12), accent, 0, 0.05, -tailLen)
  parts.tail = tail
  g.userData.parts = parts
  return g
}

// One frame of a pet following its owner (feet `pos`, heading `facing`): a spot behind and beside
// them, hopping while moving. `petPos` = { x, y, z, facing, hop, pop } is the pet's own state.
export function followPet(pet, petPos, dt, elapsed, pos, facing) {
  // Follow a spot behind and beside the player; hop while moving.
  const side = facing + Math.PI * 0.75
  const tx = pos.x + Math.sin(side) * 1.9
  const tz = pos.z + Math.cos(side) * 1.9
  const dx = tx - petPos.x
  const dz = tz - petPos.z
  const dist = Math.hypot(dx, dz)
  if (dist > 25) {
    petPos.x = tx
    petPos.z = tz
  }
  const speed = Math.min(dist * 4, 16)
  const moving = dist > 0.25
  if (moving) {
    petPos.x += (dx / dist) * speed * dt
    petPos.z += (dz / dist) * speed * dt
    const want = Math.atan2(dx, dz)
    const diff = Math.atan2(Math.sin(want - petPos.facing), Math.cos(want - petPos.facing))
    petPos.facing += diff * Math.min(1, dt * 10)
    petPos.hop += dt * (8 + speed)
  } else {
    const diff = Math.atan2(Math.sin(facing - petPos.facing), Math.cos(facing - petPos.facing))
    petPos.facing += diff * Math.min(1, dt * 3)
    petPos.hop = 0
  }
  petPos.y += (pos.y - petPos.y) * Math.min(1, dt * 8)
  petPos.pop = Math.min(1, petPos.pop + dt * 3)
  const popScale = petPos.pop < 1 ? 1 + Math.sin(petPos.pop * Math.PI) * 0.5 : 1
  pet.scale.setScalar(popScale * Math.min(1, petPos.pop * 3))
  const hopY = moving ? Math.abs(Math.sin(petPos.hop)) * 0.35 : Math.abs(Math.sin(elapsed * 3)) * 0.04
  pet.position.set(petPos.x, petPos.y + hopY, petPos.z)
  pet.rotation.y = petPos.facing
  const parts = pet.userData.parts
  const swing = moving ? Math.sin(petPos.hop * 2) * 0.7 : 0
  parts.legs.forEach((l, i) => (l.rotation.x = i % 3 === 0 ? swing : -swing))
  parts.tail.rotation.y = Math.sin(elapsed * (moving ? 18 : 8)) * 0.6
  parts.head.rotation.x = moving ? 0.1 : Math.sin(elapsed * 1.5) * 0.08
  parts.head.rotation.z = moving ? 0 : Math.sin(elapsed * 0.9) * 0.12
}

function paintPlate(c, title, color, name) {
  const ctx = c.getContext('2d')
  ctx.clearRect(0, 0, c.width, c.height)
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.lineJoin = 'round'
  if (title) {
    ctx.font = '700 58px Fredoka, "Arial Black", sans-serif'
    ctx.lineWidth = 12
    ctx.strokeStyle = '#3a1f0c'
    const t = `★ ${title} ★`
    ctx.strokeText(t, c.width / 2, 48)
    ctx.fillStyle = color
    ctx.fillText(t, c.width / 2, 48)
  }
  ctx.font = '600 48px Fredoka, "Arial Black", sans-serif'
  ctx.lineWidth = 10
  ctx.strokeStyle = '#10203a'
  ctx.strokeText(name, c.width / 2, title ? 112 : 100)
  ctx.fillStyle = '#ffffff'
  ctx.fillText(name, c.width / 2, title ? 112 : 100)
}

export function createCompanions(scene, fx, playerName) {
  // --- Title plate ---
  const plateCanvas = canvas(640, 144)
  const plate = canvasSprite(plateCanvas, 0.95)
  scene.add(plate)
  let plateKey = ''
  const refreshPlate = () => {
    const t = TROWELS.find((x) => x.id === profile.trowel)
    const key = `${t?.id}|${playerName()}`
    if (key === plateKey) return
    plateKey = key
    paintPlate(plateCanvas, t?.name, t?.color, playerName())
    plate.refresh()
  }
  document.fonts?.load('700 58px Fredoka').then(() => {
    plateKey = ''
    refreshPlate()
  })

  // --- Pet ---
  let pet = null
  let petUid = null
  const petPos = { x: 0, y: 0, z: 0, facing: 0, hop: 0, pop: 0 }
  let spawnAt = null

  function setPet(uid, near) {
    if (pet) scene.remove(pet)
    pet = null
    petUid = uid
    const entry = profile.pets.find((p) => p.uid === uid)
    if (!entry) return
    pet = buildPetModel(entry.id)
    pet.traverse((o) => {
      if (o.isMesh) o.castShadow = true
    })
    scene.add(pet)
    if (near) {
      petPos.x = near.x + 1.2
      petPos.z = near.z + 1.2
      petPos.y = near.y
      petPos.pop = 0
      fx.burst('sparkle', petPos.x, 0.8, petPos.z, { count: 20, color: RARITY_COLORS[PETS[entry.id].rarity] })
      fx.burst('confetti', petPos.x, 1, petPos.z, { count: 30, power: 0.7 })
    }
  }

  subscribe((p) => {
    refreshPlate()
    if (p.equippedPet !== petUid) spawnAt = true
  })

  return {
    update(dt, elapsed, player) {
      const pos = player.renderPosition
      refreshPlate()
      plate.position.set(pos.x, pos.y + 2.75 + Math.sin(elapsed * 2) * 0.03, pos.z)
      plate.visible = !isFirstPerson() // your own title would hang in front of your eyes

      if (spawnAt) {
        spawnAt = null
        setPet(profile.equippedPet, pos)
      }
      if (!pet) return
      followPet(pet, petPos, dt, elapsed, pos, player.facing)
    },
  }
}
