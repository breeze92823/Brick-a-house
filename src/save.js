import { CLASSES, ECONOMY, MACHINES, OFFLINE, PETS, QUESTS, REBIRTH, TOOLS, UPGRADES } from './config.js'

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
  rebirths: 0, // each a permanent +REBIRTH.bonus coin multiplier
  perfects: 0, // all-time counters the quests move
  shinies: 0,
  dropped: 0,
  stars: 0,
  tutorial: 0, // build-site tutorial steps finished (TUTORIAL.steps.length = done or skipped)
  questRound: [0, 0, 0], // per quest slot: quests claimed
  questBase: [0, 0, 0], // per quest slot: its stat when the current quest began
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
  let m = 1 + petBonus() + upgradeValue('luck') + rebirthBonus()
  m *= eventMult.coins
  if (boostActive()) m *= 2
  if (cashHourActive()) m *= ECONOMY.cashHour.multiplier
  return m
}

export const rebirthBonus = () => (profile.rebirths ?? 0) * REBIRTH.bonus

// --- Welcome back (OFFLINE) ---------------------------------------------------
// What `seconds` away paid: rent on every house built + hired builders, capped at the vault's hours.
export function offlineHours() {
  return OFFLINE.baseHours + upgradeValue('vault')
}
export function offlinePerHour() {
  return OFFLINE.perHour + Math.min(OFFLINE.rentCap, (profile.housesBuilt ?? 0) * OFFLINE.rentPerHouse) + upgradeValue('workers')
}
export function offlineReward(seconds) {
  if (!(seconds >= OFFLINE.minMinutes * 60)) return null
  const hours = Math.min(seconds / 3600, offlineHours())
  const coins = Math.round(hours * offlinePerHour() * (1 + rebirthBonus()))
  return { seconds, hours, capped: seconds / 3600 > offlineHours(), coins, comeback: seconds >= OFFLINE.comebackDays * 86400 }
}

// --- Quests (QUESTS) -------------------------------------------------------------
// Slot i shows pool[(i + 3 * round) % pool.length], its target and pay growing by QUESTS.grow each round.
export function questList() {
  return [0, 1, 2].map((slot) => {
    const round = profile.questRound?.[slot] ?? 0
    const def = QUESTS.pool[(slot + 3 * round) % QUESTS.pool.length]
    const k = Math.pow(QUESTS.grow, round)
    const n = Math.max(1, Math.round(def.n * k))
    const progress = Math.max(0, Math.min(n, (profile[def.stat] ?? 0) - (profile.questBase?.[slot] ?? 0)))
    return { slot, def, n, progress, done: progress >= n, coins: Math.round((def.coins * k) / 10) * 10, text: n === 1 && def.one ? def.one : def.text.replace('{n}', n) }
  })
}
// Pays a finished quest and deals the slot's next one (counting from now). Returns the coins, or 0.
export function claimQuest(slot) {
  const q = questList()[slot]
  if (!q?.done) return 0
  profile.questRound = [...(profile.questRound ?? [0, 0, 0])]
  profile.questBase = [...(profile.questBase ?? [0, 0, 0])]
  profile.questRound[slot]++
  const next = questList()[slot]
  profile.questBase[slot] = profile[next.def.stat] ?? 0
  return giveCoins(q.coins, 'quest')
}

// --- Rebirth (REBIRTH) -------------------------------------------------------------
export const rebirthNeed = () => REBIRTH.needWins + (profile.rebirths ?? 0) * REBIRTH.perRebirth
export function rebirth() {
  if (profile.wins < rebirthNeed()) return false
  profile.rebirths = (profile.rebirths ?? 0) + 1
  profile.coins = REBIRTH.startCoins
  profile.tools = ['hand']
  profile.tool = 'hand'
  profile.upgrades = {}
  profile.machines = ['wheelbarrow']
  profile.machine = 'wheelbarrow'
  changed({ type: 'rebirth' })
  changed({ type: 'tool' }) // the Tool Shop pedestals and hotbar start over
  return true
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
