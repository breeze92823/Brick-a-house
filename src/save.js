import { CLASSES, ECONOMY, MACHINES, PETS, TOOLS, UPGRADES } from './config.js'

// The local player's profile. It is held in memory only: the game server's copy is the one save
// (sync.js loads it and sends changes back), so nothing is kept in the browser. A guest's, or an
// offline session's, progress lasts until the page closes. Everything that changes it goes through
// the helpers here so the HUD (subscribe) always hears about it.

const fresh = () => ({
  coins: ECONOMY.startCoins,
  wins: 0,
  coinsEarned: 0,
  playtime: 0, // s, all sessions
  bestBuild: 0, // s, 0 = none yet
  spins: 0,
  freeSpins: 0, // spins banked from codes
  nextFreeSpin: 0, // epoch ms
  lastDaily: 0, // epoch ms of the last claim
  dailyStreak: 0, // days claimed in a row (0..7)
  cashUntil: 0, // epoch ms the x2 boost runs to
  pets: [], // [{ uid, id }]
  equippedPet: null, // uid
  trowels: [],
  trowel: null,
  upgrades: {}, // id -> level
  machines: ['wheelbarrow'],
  machine: 'wheelbarrow',
  classes: ['bricklayer'],
  className: 'bricklayer',
  codes: [],
  tools: ['hand'], // build-site tools owned (TOOLS)
  tool: 'hand',
  holdPlace: false, // build site: hold the click to keep placing (bought with Coins)
  toss: false, // build site: Toss Mode, throw bricks into the slot from afar (bought with Coins)
  housesBuilt: 0,
  bricksLaid: 0,
  offerCycle: -1, // the OFFER cycle the crate was bought in
  hatched: 0,
  videoOwned: [], // permanent video items already granted in this save
  music: true,
  sfx: true,
  savedAt: 0, // stamp of the last save sent that the server confirmed (sync.js)
})

export const profile = fresh()

// Replace the whole profile (the server's copy, or a clean one for another account).
export function replaceProfile(data = {}) {
  const next = fresh()
  for (const key of Object.keys(next)) profile[key] = data[key] === undefined ? next[key] : data[key]
  changed({ type: 'load' })
}
const listeners = new Set()
let saveTimer = 0

export function subscribe(fn) {
  listeners.add(fn)
  fn(profile, null)
  return () => listeners.delete(fn)
}

// Something changed: tell the HUD now, write to disk soon (batched).
export function changed(what = null) {
  for (const fn of listeners) fn(profile, what)
  clearTimeout(saveTimer)
  saveTimer = setTimeout(flush, 400)
}
let saver = null
export const onFlush = (fn) => (saver = fn)
export function flush() {
  saver?.()
}

// --- Multipliers -------------------------------------------------------------
export function cashHourActive(now = new Date()) {
  return now.getMinutes() < ECONOMY.cashHour.minutes
}
export const boostActive = () => profile.cashUntil > Date.now()
export function petBonus() {
  const pet = profile.pets.find((p) => p.uid === profile.equippedPet)
  return pet ? PETS[pet.id]?.bonus ?? 0 : 0
}
// Bloxity game events (integrations.js): the server's live multipliers.
export const eventMult = { coins: 1, wins: 1 }
export function coinMultiplier() {
  let m = 1 + petBonus() + upgradeValue('luck')
  m *= eventMult.coins
  if (boostActive()) m *= 2
  if (cashHourActive()) m *= ECONOMY.cashHour.multiplier
  return m
}

// Earned coins (rewards, pickups): multipliers apply. Returns the amount given.
export function earnCoins(base, what = 'earn') {
  const amount = Math.round(base * coinMultiplier())
  profile.coins += amount
  profile.coinsEarned += amount
  changed({ type: 'coins', amount, what })
  return amount
}
// Exact coins (codes, refunds): no multipliers.
export function giveCoins(amount, what = 'give') {
  profile.coins += amount
  profile.coinsEarned += amount
  changed({ type: 'coins', amount, what })
  return amount
}
export function spendCoins(price) {
  if (profile.coins < price) return false
  profile.coins -= price
  changed({ type: 'coins', amount: -price, what: 'spend' })
  return true
}
export function giveWins(n) {
  profile.wins += n
  changed({ type: 'wins', amount: n })
}
export function addBoost(minutes) {
  profile.cashUntil = Math.max(profile.cashUntil, Date.now()) + minutes * 60000
  changed({ type: 'boost' })
}

// --- Upgrades ------------------------------------------------------------------
export const upgradeLevel = (id) => profile.upgrades[id] ?? 0
export function upgradeValue(id) {
  const u = UPGRADES.find((x) => x.id === id)
  return u ? upgradeLevel(id) * u.step : 0
}
export function upgradePrice(u) {
  return Math.round((u.base * Math.pow(u.growth, upgradeLevel(u.id))) / 50) * 50
}

// --- Pets ------------------------------------------------------------------------
export function addPet(id) {
  const uid = `${id}-${Date.now().toString(36)}-${Math.floor(Math.random() * 1e4)}`
  profile.pets.push({ uid, id })
  profile.hatched++
  if (!profile.equippedPet) profile.equippedPet = uid
  changed({ type: 'pet', id, uid })
  return uid
}
export function equipPet(uid) {
  profile.equippedPet = profile.equippedPet === uid ? null : uid
  changed({ type: 'equip' })
}

export const machineInfo = () => MACHINES.find((m) => m.id === profile.machine) ?? MACHINES[0]
export const classInfo = () => CLASSES.find((c) => c.id === profile.className) ?? CLASSES[0]
export const toolInfo = (id = profile.tool) => TOOLS.find((t) => t.id === id) ?? TOOLS[0]
