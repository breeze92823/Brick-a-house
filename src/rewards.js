// Rewarded ads and video items. An ad only pays once the game server has checked its token with
// Bloxity (backend ads.ts), so both are offered only while connected. Video item progress is the
// server's (`videoState`); this collects what it says is finished.
import * as bloxity from './bloxity.js'
import { VIDEO_GRANTS } from './config.js'
import { net, onNet, send } from './net.js'
import { addBoost, addPet, changed, giveCoins, profile } from './save.js'

export const canShowAds = () => net.connected && bloxity.canShowAds()

let video = null // { items, progress, pending, owned } from the server
const listeners = new Set()
export function onVideoState(fn) {
  listeners.add(fn)
  return () => listeners.delete(fn)
}
// The items on offer with their progress; [] when ads can't be shown.
export function videoItems() {
  if (!video || !canShowAds()) return []
  return video.items.map((i) => ({ ...i, watched: video.progress[i.id] ?? 0, owned: video.owned.includes(i.id) }))
}

// Server answers to adReward / videoReward, by request id.
const waiting = new Map()
let nextRid = 1
function ask(type, msg) {
  const rid = nextRid++
  return new Promise((resolve) => {
    const timer = setTimeout(() => done(false), 12000)
    const done = (ok) => {
      clearTimeout(timer)
      waiting.delete(rid)
      resolve(ok)
    }
    waiting.set(rid, done)
    send(type, { rid, ...msg })
  })
}
onNet('adResult', (m) => waiting.get(m?.rid)?.(m.ok === true))

// 'ok' (grant it), 'skipped', 'cooldown' or 'none'. Never rejects.
async function outcome(result, check) {
  if (result.status === 'skipped') return 'skipped'
  if (result.status === 'denied' && result.reason === 'cooldown') return 'cooldown'
  if (result.status !== 'completed' || !result.rewardToken) return 'none'
  return (await check(result.rewardToken)) ? 'ok' : 'none'
}
export const watchAd = async (placement) => outcome(await bloxity.showRewarded(placement), (token) => ask('adReward', { token, placement }))
export const watchVideo = async (id) => outcome(await bloxity.watchItem(id), (token) => ask('videoReward', { id, token }))

// --- Collecting finished items ----------------------------------------------
let claiming = {} // id -> grants collected whose claim the server has not answered yet
function collect() {
  for (const [id, grant] of Object.entries(VIDEO_GRANTS)) {
    const pending = video.pending[id] ?? 0
    for (let n = claiming[id] ?? 0; n < pending; n++) {
      if (grant.coins) giveCoins(grant.coins, 'video')
      if (grant.boostMinutes) addBoost(grant.boostMinutes)
      send('videoClaim', { id })
    }
    claiming[id] = pending
    // Permanent items are restored whenever this browser's save lacks them.
    if (grant.pet && video.owned.includes(id) && !profile.videoOwned.includes(id)) {
      profile.videoOwned.push(id)
      addPet(grant.pet)
      changed({ type: 'video' })
    }
  }
}
onNet('videoState', (m) => {
  if (!Array.isArray(m?.items)) return
  video = m
  collect()
  for (const fn of listeners) fn()
})
onNet('connection', (on) => {
  if (on) return
  video = null
  claiming = {}
  for (const done of waiting.values()) done(false)
})
