// Colyseus link to ../Brick-a-house-backend (room "world"): this transport carries the player's
// presence (pose, world, Bloxity look; net.players is what remotePlayers.js draws), the pad lobbies
// and team build sites, and the progress messages sync.js handles.
//
// Never throws and never blocks play: with no server (or an unreachable one) the game runs solo
// and keeps retrying in the background.
import { Client } from '@colyseus/sdk'
import { DEV_MODE, NET, SERVER_URL } from './config.js'
import * as bloxity from './bloxity.js'

export const net = {
  room: null,
  connected: false,
  replaced: false, // the account was taken over by another tab or device (see waitToTakeBack)
  get sessionId() {
    return this.room?.sessionId ?? null
  },
  // MapSchema sessionId -> PlayerState, or null while offline.
  get players() {
    return this.room?.state?.players ?? null
  },
  userId: '', // the id this session last identified as
  // MapSchema teamId -> SiteState (backend site.ts), or null while offline.
  get sites() {
    return this.room?.state?.sites ?? null
  },
  // MapSchema pad id -> LobbyState (backend lobby.ts), or null while offline.
  get lobbies() {
    return this.room?.state?.lobbies ?? null
  },
}

// The server's clock (ms), for lobby countdowns: the offset is taken from its `clock` message on
// join (latency ignored: a few tens of ms on a countdown in seconds).
let clockOffset = 0
export const serverNow = () => Date.now() + clockOffset

const listeners = {} // type -> Set(fn); 'connection' (true / false) and server message types
function emit(type, msg) {
  for (const fn of listeners[type] ?? []) {
    try {
      fn(msg)
    } catch (err) {
      console.warn('[net] listener threw', type, err)
    }
  }
}
// fn(msg) for a server message type or 'connection'. Returns an unsubscribe.
export function onNet(type, fn) {
  ;(listeners[type] ??= new Set()).add(fn)
  return () => listeners[type].delete(fn)
}

export function send(type, payload) {
  if (!net.connected) return
  try {
    net.room?.send(type, payload)
  } catch (err) {
    console.warn('[net] send failed', type, err)
  }
}

// --- Identity ----------------------------------------------------------------
// Signed-in players use their Bloxity id. Everyone else gets a per-browser guest id (the server
// never saves guests). Dev mode (no SDK) gives each tab its own guest id and name, so two tabs
// show up as two players.
function storedId(storage, key, make) {
  try {
    let id = storage.getItem(key)
    if (!id) storage.setItem(key, (id = make()))
    return id
  } catch {
    return make()
  }
}
const rand = () => Math.random().toString(36).slice(2, 8)
const GUEST = storedId(globalThis.localStorage, 'bah-guest', () => `guest-${rand()}`)
const DEV = DEV_MODE ? storedId(globalThis.sessionStorage, 'bah-dev', () => `guest-dev-${rand()}`) : ''

function identity() {
  if (DEV) return { userId: DEV, username: `Dev ${DEV.slice(-4)}` }
  const u = bloxity.authState.user
  const id = u && (u._id || u.id || u.userId || u.uid)
  if (!id) return { userId: GUEST, username: bloxity.displayName() }
  // The server asks Bloxity who holds the token; the id alone is not believed.
  return { userId: String(id), username: bloxity.displayName(), token: bloxity.getToken() }
}

// --- Presence ----------------------------------------------------------------
// The world this player is in (backend roster `world`): '' = the hub, 'site-<id>' = a build site.
// Others only draw players in their own world.
let world = ''
export function setWorld(next) {
  if (next === world) return
  world = next
  lastPose = '' // the next pose goes out at once, so others snap to the new place
  send('loadout', { world })
}
export const currentWorld = () => world

// What the others draw with this player: the equipped pet id and the carried bricks (site/carry.js
// `code`), '' = none. Changes go out at most every NET.poseEvery s (with sendPose).
let gear = { pet: '', carry: '' }
let gearDirty = false
let gearAt = 0
export function setGear(pet, carry) {
  if (pet === gear.pet && carry === gear.carry) return
  gear = { pet, carry }
  gearDirty = true
}

// Where this player is, at most every NET.poseEvery s and nothing while standing still.
// { x, y, z } = feet, yaw = facing (rad), speed = horizontal m/s.
let poseAt = 0
let lastPose = ''
let pose = { x: 0, y: 0, z: 0, yaw: 0, speed: 0 }
const cm = (n) => Math.round(n * 100) / 100

export function sendPose(x, y, z, yaw, speed) {
  pose = { x: cm(x), y: cm(y), z: cm(z), yaw: cm(yaw), speed: cm(speed) }
  if (!net.connected) return
  const now = performance.now()
  if (gearDirty && now - gearAt >= NET.poseEvery * 1000) {
    gearDirty = false
    gearAt = now
    send('loadout', gear)
  }
  if (now - poseAt < NET.poseEvery * 1000) return
  const key = `${pose.x},${pose.y},${pose.z},${pose.yaw},${pose.speed}`
  if (key === lastPose) return
  poseAt = now
  lastPose = key
  send('pose', pose)
}

// The signed-in look for the others' copy of this player: { equipped, proportions, skin } as JSON
// ('' = guest / signed out: the default character). The skin URL is dropped if it would push the
// payload past the server's cap (backend AVATAR_MAX_LEN).
const AVATAR_MAX = 3000
function avatarJson() {
  const equipped = bloxity.authState.user ? bloxity.getEquippedAvatar() : null
  if (!equipped) return ''
  const look = { equipped, proportions: bloxity.getProportions() ?? null, skin: bloxity.getSkinTextureUrl() }
  let json = JSON.stringify(look)
  if (json.length > AVATAR_MAX) json = JSON.stringify({ ...look, skin: null })
  return json.length > AVATAR_MAX ? '' : json
}
let sentAvatar = ''
function syncAvatar() {
  if (!net.connected || avatarJson() === sentAvatar) return
  send('setAvatar', { avatar: (sentAvatar = avatarJson()) })
}

// --- Connection --------------------------------------------------------------
let sentId = ''

function attach(room, relayRoomId) {
  net.room = room
  net.connected = true
  lastPose = ''
  send('loadout', { world, ...gear }) // anything that changed while joining
  room.onMessage('clock', (m) => {
    if (Number.isFinite(m?.serverTime)) clockOffset = m.serverTime - Date.now()
  })
  // Handed to whoever listens (onNet): sync.js, hub/pads.js, site/teamBuild.js, rewards.js.
  const types = ['progress', 'noProgress', 'saved', 'serverError', 'dailyResult', 'spinResult', 'padDenied', 'lobbyEnded', 'startGame', 'events', 'adResult', 'videoState', 'layDenied', 'siteDenied', 'siteComplete', 'afkWarn', 'afkDropped']
  for (const type of types) room.onMessage(type, (m) => emit(type, m))
  let replaced = false
  room.onMessage('replaced', () => (replaced = true))
  room.onLeave((code, reason) => {
    if (net.room !== room) return
    net.room = null
    net.connected = false
    bloxity.updateRoom('')
    // The same account joined from another tab or device. Reconnecting now would evict that one,
    // which would then evict this one, back and forth: wait until the player plays here again.
    net.replaced = replaced || reason === 'replaced'
    emit('connection', false)
    if (net.replaced) waitToTakeBack()
    else setTimeout(connect, 3000) // keep trying; solo play is unaffected meanwhile
  })
  // Friend invites from the portal land in this room.
  bloxity.updateRoom(relayRoomId ? `${relayRoomId}~${room.roomId}` : room.roomId)
  emit('connection', true)
}

// After `replaced`: the first click, tap or key press in this tab takes the account back.
const TAKE_BACK = ['pointerdown', 'keydown']
function waitToTakeBack() {
  for (const type of TAKE_BACK) window.addEventListener(type, takeBack, true)
}
function takeBack() {
  for (const type of TAKE_BACK) window.removeEventListener(type, takeBack, true)
  net.replaced = false
  connect()
}

const canResolve = () => bloxity.canResolveServer()
export const hasServer = () => !!(SERVER_URL || canResolve())

let connecting = false
async function connect() {
  if (!hasServer() || connecting || net.connected) return
  connecting = true
  try {
    const id = identity()
    net.userId = sentId = id.userId
    sentAvatar = avatarJson()
    const options = { ...id, pfp: bloxity.getPfp(), pose, loadout: { world, ...gear }, avatar: sentAvatar }
    // A ?roomId= launch (Open Rooms Join, friend invite) joins that room when it still has space.
    const launch = !SERVER_URL && bloxity.launchRoomId()
    const target = launch ? await bloxity.locateRoom(launch).catch(() => null) : null
    let room
    let relay = ''
    if (target) {
      room = await new Client(target.endpoint).joinById(target.roomId, options)
      relay = target.relayRoomId
    } else if (SERVER_URL) {
      room = await new Client(SERVER_URL).joinOrCreate('world', options)
    } else {
      const { endpoint, relayRoomId } = await bloxity.resolveServerEndpoint(id.userId.startsWith('guest-') ? '' : id.userId)
      const client = new Client(endpoint)
      // "Play with friends" (?instantMultiplayer=true): a private room, reached by invite link.
      room = bloxity.wantsPrivateRoom() ? await client.create('world', { ...options, private: true }) : await client.joinOrCreate('world', options)
      relay = relayRoomId
    }
    attach(room, relay)
  } catch (err) {
    console.info('[net] could not reach the server; playing solo', err?.message ?? err)
    setTimeout(connect, NET.retry * 1000)
  } finally {
    connecting = false
  }
}

// Connects once auth has settled; later auth changes re-state identity and look.
export function initNet() {
  if (!hasServer()) return console.info('[net] no server configured; playing solo')
  bloxity.subscribeAuth((s) => {
    if (!s.ready) return
    if (!net.connected) return void (net.replaced || connect()) // replaced: waits for takeBack
    syncAvatar()
    const id = identity()
    if (id.userId === sentId) return send('identify', { username: id.username, pfp: bloxity.getPfp() })
    emit('identity')
    net.userId = sentId = id.userId
    send('identify', { ...id, pfp: bloxity.getPfp() })
  })
  bloxity.onAvatarChanged(syncAvatar)
  bloxity.onProportionsChanged(syncAvatar)
  // A deliberate leave drops this player from everyone's view at once (otherwise the server
  // holds the seat for its reconnect window). pagehide fires on tab close more reliably than
  // beforeunload, notably on mobile.
  window.addEventListener('pagehide', (e) => {
    if (e.persisted) return // kept in the back/forward cache: the reconnect window covers it
    emit('closing')
    try {
      net.room?.leave(true)
    } catch {
      // Closing anyway.
    }
  })
}
