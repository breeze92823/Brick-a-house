// The player's progress lives on the game server (backend WorldRoom.ts) and nowhere else. After
// joining, the server answers with `progress` (the stored save) or `noProgress` (new account or
// guest); from then on save.js's changes go back as `saveProgress`, which answers `saved`. Nothing
// is sent before that first answer, so a slow or failed load can never overwrite a save.
// The wheel's free spin and the daily reward run on the server's clock while connected; offline
// they run on this page's own.
import { DAILY, DAILY_REWARDS, WHEEL } from './config.js'
import { net, onNet, send, serverNow } from './net.js'
import { changed, onFlush, profile, replaceProfile } from './save.js'

let uid = '' // the signed-in account the server answered for; '' = guest
let ready = false // the server has answered for the current identity
let owner = '' // the account the in-memory profile belongs to ('' = guest progress)
let toast = () => {}
export const setSyncToast = (fn) => (toast = fn)

// Welcome back: the seconds since this account's last save, once per page (the HUD turns it into
// coins, see save.js offlineReward). Held until a listener is there.
let welcome = null
let welcomeFn = null
let welcomed = false
export function onWelcome(fn) {
  welcomeFn = fn
  if (welcome !== null) {
    fn(welcome)
    welcome = null
  }
}
function greet(seconds) {
  if (welcomed || !(seconds > 0)) return
  welcomed = true
  if (welcomeFn) welcomeFn(seconds)
  else welcome = seconds
}

// Server times are on its clock; the profile keeps them on this device's.
const local = (t) => (t > 0 ? t - (serverNow() - Date.now()) : 0)
function serverFields(m) {
  profile.nextFreeSpin = local(m.nextFreeSpin)
  profile.lastDaily = local(m.lastDaily)
  profile.dailyStreak = m.dailyStreak || 0
}

let sent = ''
function save() {
  if (!ready || !uid || !net.connected) return
  // Server-owned fields aren't part of a save (the server would drop them anyway).
  const { savedAt, nextFreeSpin, lastDaily, dailyStreak, ...data } = profile
  const json = JSON.stringify(data)
  if (json === sent) return
  sent = json
  send('saveProgress', { ...data, savedAt: Date.now() })
}
onFlush(save)

onNet('saved', (m) => {
  if (m?.savedAt) profile.savedAt = m.savedAt
})
onNet('progress', (m) => {
  uid = net.userId
  // Same account and nobody else saved since our last confirmed save (a reconnect): what is in
  // memory is at least as new, so keep it. Otherwise the server's copy is the save.
  const keep = owner === uid && profile.savedAt === m.savedAt
  owner = uid
  sent = ''
  ready = true
  if (!keep) replaceProfile(m)
  serverFields(m)
  changed({ type: 'load' })
  // savedAt is this device family's clock at the last confirmed save: the time since is time away.
  if (!keep && m.savedAt > 0) greet((Date.now() - m.savedAt) / 1000)
})
onNet('noProgress', (m) => {
  uid = m?.signedIn ? net.userId : ''
  sent = ''
  ready = true
  if (!uid) return
  // A new account keeps what was played as a guest, but never another account's progress.
  if (owner && owner !== uid) replaceProfile()
  owner = uid
  serverFields(m)
  changed({ type: 'load' })
})
onNet('serverError', () => toast("Couldn't load your save. Progress won't be saved.", 'bad'))
onNet('identity', () => {
  save() // the last changes go out under the old account
  ready = false
})
onNet('closing', save)
onNet('connection', (on) => {
  if (on) return
  ready = false
  for (const q of Object.values(waiting)) q(null)
  if (!uid) return
  if (net.replaced) toast('You are playing in another tab or device. Click or tap here to play here.', 'bad')
  else toast('Lost the server. Progress saves again once reconnected.', 'bad')
})

// --- Server-clock claims -------------------------------------------------------
const waiting = {} // answer type -> resolve
function ask(type, answer) {
  if (waiting[answer]) return Promise.resolve(null) // one at a time
  return new Promise((resolve) => {
    const timer = setTimeout(() => done(null), 6000)
    const done = (m) => {
      clearTimeout(timer)
      delete waiting[answer]
      resolve(m)
    }
    waiting[answer] = done
    send(type)
  })
}
for (const type of ['dailyResult', 'spinResult']) onNet(type, (m) => waiting[type]?.(m))

// The free wheel spin: true when it is yours to take now.
export async function claimFreeSpin() {
  if (Date.now() < profile.nextFreeSpin) return false
  if (!ready || !uid || !net.connected) {
    profile.nextFreeSpin = Date.now() + WHEEL.freeEveryMinutes * 60000
    return true
  }
  const m = await ask('claimSpin', 'spinResult')
  if (m?.nextFreeSpin !== undefined) profile.nextFreeSpin = local(m.nextFreeSpin)
  return m?.ok === true
}

// Today's daily reward: its day index (0-based), or -1 when it can't be claimed.
export async function claimDailyReward() {
  const now = Date.now()
  if (now - profile.lastDaily < DAILY.cooldownHours * 3600e3) return -1
  if (!ready || !uid || !net.connected) {
    if (now - profile.lastDaily > DAILY.streakResetHours * 3600e3) profile.dailyStreak = 0
    const day = profile.dailyStreak % DAILY_REWARDS.length
    profile.dailyStreak++
    profile.lastDaily = now
    return day
  }
  const m = await ask('claimDaily', 'dailyResult')
  if (m?.lastDaily !== undefined) {
    profile.lastDaily = local(m.lastDaily)
    profile.dailyStreak = m.dailyStreak
  }
  return m?.ok === true ? m.day : -1
}
