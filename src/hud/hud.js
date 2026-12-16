import './hud.css'
import { ADS, BOOSTS, CLASSES, CODES, DAILY, DAILY_REWARDS, EGGS, MACHINES, NEWS, OFFER, OFFLINE, PETS, PLAYTIME_GIFTS, RARITY_COLORS, REBIRTH, TOOL_SHOP, TOOLS, TROWELS, UNLOCKS, UPGRADES, WHEEL } from '../config.js'
import {
  addBoost,
  addPet,
  boostActive,
  cashHourActive,
  changed,
  claimQuest,
  coinMultiplier,
  offlineHours,
  offlinePerHour,
  offlineReward,
  questList,
  rebirth,
  rebirthBonus,
  rebirthNeed,
  earnCoins,
  equipPet,
  giveCoins,
  giveWins,
  profile,
  spendCoins,
  subscribe,
  upgradeLevel,
  upgradePrice,
} from '../save.js'
import { claimDailyReward, claimFreeSpin, onWelcome } from '../sync.js'
import { duck, isReady, setMusic, setSfx, sfx } from '../audio.js'
import * as bloxity from '../bloxity.js'
import { canShowAds, onVideoState, videoItems, watchAd, watchVideo } from '../rewards.js'
import { ICON } from './icons.js'
import { TOOL_ICON } from './site-hud.js'

// The hub HUD: currencies, the right-hand menu buttons, the limited crate,
// the rewards gift, PLAY, toasts, floating numbers, coins that fly into the
// counter, and every window (shop, pets, stats, news, rewards, upgrades,
// machines, classes, wheel) plus the egg hatch and reward popups.
// `game` = { play(), spinWheel(i, done), wheelBusy(), project(x, y, z), travelDone() }

const fmt = (n) => Math.round(n).toLocaleString('en-US')
const mmss = (ms) => {
  const s = Math.max(0, Math.ceil(ms / 1000))
  const h = Math.floor(s / 3600)
  const m = Math.floor((s % 3600) / 60)
  const ss = String(s % 60).padStart(2, '0')
  return h ? `${h}:${String(m).padStart(2, '0')}:${ss}` : `${m}:${ss}`
}
const coin = `<span class="mini">${ICON.coin}</span>`
const trophy = `<span class="mini">${ICON.trophy}</span>`

function el(tag, cls, html = '') {
  const e = document.createElement(tag)
  if (cls) e.className = cls
  e.innerHTML = html
  return e
}

// A little face for each pet (DOM icon).
export function petIcon(id) {
  const d = PETS[id] ?? PETS.puppy
  const O = 'stroke="#10203a" stroke-width="4" stroke-linejoin="round"'
  let ears = ''
  if (d.shape === 'cat' || d.shape === 'fox') ears = `<path d="M14 26L18 6l12 14zM50 26L46 6 34 20z" fill="${d.body}" ${O}/>`
  else if (d.shape === 'bunny') ears = `<rect x="18" y="0" width="9" height="26" rx="4" fill="${d.body}" ${O}/><rect x="37" y="0" width="9" height="26" rx="4" fill="${d.body}" ${O}/>`
  else if (d.shape === 'bear') ears = `<circle cx="15" cy="18" r="7" fill="${d.accent}" ${O}/><circle cx="49" cy="18" r="7" fill="${d.accent}" ${O}/>`
  else if (d.shape === 'robot') ears = `<path d="M32 4v12" ${O}/><circle cx="32" cy="5" r="4" fill="${d.accent}" ${O}/>`
  else ears = `<rect x="6" y="20" width="10" height="20" rx="4" fill="${d.accent}" ${O}/><rect x="48" y="20" width="10" height="20" rx="4" fill="${d.accent}" ${O}/>`
  const eye = d.shape === 'robot' ? d.accent : '#10203a'
  const patches = d.shape === 'bear' ? `<ellipse cx="24" cy="35" rx="6" ry="7" fill="${d.accent}"/><ellipse cx="40" cy="35" rx="6" ry="7" fill="${d.accent}"/>` : ''
  return `<svg viewBox="0 0 64 64">${ears}<rect x="12" y="16" width="40" height="40" rx="12" fill="${d.body}" ${O}/>${patches}<rect x="21" y="31" width="6" height="8" rx="2" fill="${eye}"/><rect x="37" y="31" width="6" height="8" rx="2" fill="${eye}"/><path d="M28 45h8l-4 4z" fill="#10203a"/></svg>`
}

function pickWeighted(entries) {
  const total = entries.reduce((s, [, w]) => s + w, 0)
  let r = Math.random() * total
  for (const [k, w] of entries) {
    r -= w
    if (r <= 0) return k
  }
  return entries[entries.length - 1][0]
}

export function createHud(game) {
  const root = el('div', 'hud')
  document.body.appendChild(root)

  // --- Right column ---
  const right = el('div', 'hud-right')
  const sideButtons = {}
  // At a build site the column is SHOP / UPGRADES / PETS (site-only / hub-only).
  const sides = [
    ['shop', 'SHOP', ICON.shop, 'B'],
    ['upgrades', 'UPGRADES', ICON.bolt, 'TAB', 'site-only'],
    ['pets', 'PETS', ICON.paw, 'J'],
    ['quests', 'QUESTS', ICON.star, 'K'],
    ['stats', 'STATS', ICON.stats, 'TAB', 'hub-only'],
    ['news', 'NEWS', ICON.news, 'F', 'hub-only'],
  ]
  for (const [id, label, icon, key, only = ''] of sides) {
    const b = el('button', `side-btn ${only}`, `<span class="badge">!</span><span class="ico">${icon}</span><span class="lbl outline">${label}</span><span class="key-chip">${key}</span>`)
    b.type = 'button'
    b.addEventListener('click', () => toggle(id))
    b.addEventListener('pointerenter', (e) => e.pointerType === 'mouse' && sfx.hover())
    right.append(b)
    sideButtons[id] = b
  }

  // --- Left column ---
  const left = el('div', 'hud-left')
  const offer = el('button', 'offer', `<span class="rays"></span><span class="ico">${ICON.crate}</span><span class="ends outline">ENDS 0:00</span><span class="price outline">${coin}${fmt(OFFER.price)}</span>`)
  offer.type = 'button'
  for (let i = 0; i < 4; i++) {
    const s = el('span', 'sparkle')
    s.style.left = `${10 + Math.random() * 75}%`
    s.style.top = `${15 + Math.random() * 70}%`
    s.style.animationDelay = `${-Math.random() * 1.6}s`
    offer.append(s)
  }
  offer.addEventListener('click', () => open('shop', { tab: 'crate' }))
  const gift = el('button', 'gift-btn', `<span class="badge">!</span><span class="ico">${ICON.gift}</span><span class="lbl outline">REWARDS</span>`)
  gift.type = 'button'
  gift.addEventListener('click', () => toggle('rewards'))
  const currency = el('div', 'hud-currency', `
    <div class="cur coins"><span class="ico">${ICON.coin}</span><span class="num outline">0</span></div>
    <div class="cur wins"><span class="ico">${ICON.trophy}</span><span class="num outline">0</span></div>
    <div class="boosts"></div>`)
  left.append(offer, gift, currency)
  const coinsEl = currency.querySelector('.coins')
  const coinsNum = coinsEl.querySelector('.num')
  const winsEl = currency.querySelector('.wins')
  const winsNum = winsEl.querySelector('.num')
  const boostsEl = currency.querySelector('.boosts')

  // --- PLAY, sound toggles, cash chip, layers ---
  const play = el('button', 'hud-play outline', 'PLAY')
  play.type = 'button'
  play.addEventListener('click', () => {
    sfx.click()
    game.play()
  })
  const sound = el('div', 'hud-sound')
  const musicBtn = el('button', 'round-btn', ICON.music)
  const sfxBtn = el('button', 'round-btn', ICON.sound)
  musicBtn.title = 'Music'
  sfxBtn.title = 'Sound effects'
  sound.append(musicBtn, sfxBtn)
  const cashChip = el('div', 'cash-chip outline', 'x2 CASH HOUR!')
  const toasts = el('div', 'toasts')
  const floats = el('div', 'float-layer')
  const modal = el('div', 'modal')
  const fade = el('div', 'fade', '')
  root.append(right, left, play, sound, cashChip, toasts, floats, modal, fade)

  // Keep the left column under Boxity's toolbar and chat.
  bloxity.onReservedAreas((areas) => {
    let bottom = 0
    for (const a of areas) if (a.left < 240) bottom = Math.max(bottom, a.top + a.height)
    root.style.setProperty('--res-bottom', `${Math.round(bottom)}px`)
  })

  // --- Sound toggles ---
  const applySound = () => {
    setMusic(profile.music)
    setSfx(profile.sfx)
    musicBtn.classList.toggle('off', !profile.music)
    sfxBtn.classList.toggle('off', !profile.sfx)
  }
  const toggleMusic = () => {
    profile.music = !profile.music
    changed()
    applySound()
    sfx.click()
  }
  const toggleSfx = () => {
    profile.sfx = !profile.sfx
    changed()
    applySound()
    sfx.click()
  }
  musicBtn.addEventListener('click', toggleMusic)
  sfxBtn.addEventListener('click', toggleSfx)
  applySound()

  // --- Toasts and floating feedback ---
  function toast(text, kind = '') {
    const t = el('div', `toast ${kind}`, text)
    toasts.append(t)
    while (toasts.children.length > 3) toasts.firstChild.remove()
    setTimeout(() => t.remove(), 2900)
  }
  function floatText(text, x, y, z, color = '#ffffff') {
    const p = game.project(x, y, z)
    if (!p) return
    const f = el('div', 'float-text outline', text)
    f.style.left = `${p.x}px`
    f.style.top = `${p.y}px`
    f.style.color = color
    floats.append(f)
    setTimeout(() => f.remove(), 1150)
  }
  // Coins fly from a world point (or screen point) into the coin counter on a curve.
  const flying = []
  function flyCoins(x, y, z, n = 4, screen = null) {
    const from = screen ?? game.project(x, y, z)
    if (!from) return
    const to = coinsEl.querySelector('.ico').getBoundingClientRect()
    for (let i = 0; i < n; i++) {
      const c = el('div', 'fly-coin', ICON.coin)
      floats.append(c)
      flying.push({
        c,
        t: -i * 0.06,
        sx: from.x + (Math.random() - 0.5) * 40,
        sy: from.y + (Math.random() - 0.5) * 40,
        mx: from.x + (Math.random() - 0.5) * 220,
        my: from.y - 80 - Math.random() * 120,
        ex: to.left + to.width / 2,
        ey: to.top + to.height / 2,
      })
    }
  }

  function bump(e) {
    e.classList.remove('bump')
    void e.offsetWidth
    e.classList.add('bump')
  }

  // DOM confetti for popups.
  function confetti(parent, n = 40) {
    const colors = ['#ff4d5e', '#ffd23a', '#38e06a', '#2fc6ff', '#b45cff', '#ff8a1f']
    for (let i = 0; i < n; i++) {
      const c = el('div', 'confetti-dom')
      const a = Math.random() * Math.PI * 2
      const d = 120 + Math.random() * 320
      c.style.background = colors[i % colors.length]
      c.style.setProperty('--x', `${Math.cos(a) * d}px`)
      c.style.setProperty('--y', `${Math.sin(a) * d * 0.7 + 200}px`)
      c.style.setProperty('--r', `${Math.random() * 900 - 450}deg`)
      c.style.setProperty('--d', `${1.2 + Math.random() * 1}s`)
      parent.append(c)
      setTimeout(() => c.remove(), 2400)
    }
  }

  // Big centred reward popup.
  function reward({ art = ICON.star, title = 'AWESOME!', text = '', ray = 'rgba(255, 230, 120, 0.35)', sound = 'fanfare', after = null, extra = null }) {
    const o = el('div', 'overlay', `<div class="rays" style="--ray:${ray}"></div>
      <div class="reward-card"><div class="art">${art}</div><h2 class="outline">${title}</h2><p class="outline">${text}</p>
      <button class="btn gold" type="button">COLLECT!</button></div>`)
    root.append(o)
    confetti(o, 50)
    sfx[sound]?.()
    const btn = o.querySelector('.btn')
    // Optional rewarded-ad bonus: { placement, label, run } (hidden where ads are not available).
    if (extra && canShowAds()) {
      const ad = el('button', 'btn blue ad-btn', extra.label)
      ad.type = 'button'
      ad.addEventListener('click', async () => {
        ad.disabled = true
        if (adOk(await watchAd(extra.placement))) {
          extra.run()
          ad.remove()
        } else ad.disabled = false
      })
      btn.parentElement.append(ad)
    }
    const done = () => {
      if (!o.isConnected) return
      sfx.click()
      const r = btn.getBoundingClientRect()
      o.remove()
      after?.({ x: r.left + r.width / 2, y: r.top })
    }
    btn.addEventListener('click', done)
    tapAnywhere(o, done)
  }

  // On the 'results' ad screen the platform draws banners over the game (the bottom one can
  // cover a popup's button), so a tap anywhere on the overlay that is not another button also
  // closes it. Short delay so the tap that opened it (or a mashed click) does not skip it.
  function tapAnywhere(o, done, delay = 700) {
    const opened = performance.now()
    o.append(el('div', 'tap-hint outline', 'Tap anywhere to continue'))
    o.addEventListener('pointerup', (e) => {
      if (performance.now() - opened < delay) return
      if (e.target instanceof Element && e.target.closest('button')) return
      done()
    })
  }

  // True only when the ad was watched and the server confirmed it (rewards.js).
  function adOk(result) {
    if (result === 'ok') return true
    if (result === 'cooldown') toast('Come back a little later', 'bad')
    else if (result !== 'skipped') toast('No ad reward right now', 'bad')
    return false
  }
  const videoCards = () => {
    const items = videoItems()
    if (!items.length) return ''
    const cards = items.map((i) => `<div class="card ${i.owned ? 'owned' : ''}"><div class="art" style="width:52px;height:52px">${ICON.gift}</div><h3>${i.name}</h3><p>${i.description}</p>
      <div class="bar"><i style="width:${((i.owned ? i.videos : i.watched) / i.videos) * 100}%"></i></div>
      ${i.owned ? '<button class="btn grey" type="button">OWNED</button>' : `<button class="btn blue" type="button" data-act="video" data-arg="${i.id}">WATCH ${i.watched}/${i.videos}</button>`}</div>`)
    return `<div class="section-title">Video rewards</div><div class="grid">${cards.join('')}</div>`
  }
  const adBtn = (arg, label) => (canShowAds() ? `<button class="btn blue" type="button" data-act="ad" data-arg="${arg}">${label}</button>` : '')

  onVideoState(() => current?.id === 'rewards' && render())

  // --- Windows ---
  const WIN = {
    shop: { title: 'SHOP', icon: ICON.shop, head: '#ff3b4e' },
    pets: { title: 'PETS', icon: ICON.paw, head: '#ff8a4a' },
    stats: { title: 'STATS', icon: ICON.stats, head: '#2f9bff' },
    news: { title: 'NEWS', icon: ICON.news, head: '#e2513b' },
    rewards: { title: 'REWARDS', icon: ICON.gift, head: '#ff4d7a' },
    upgrades: { title: 'UPGRADES', icon: ICON.bolt, head: '#2f7fff' },
    machines: { title: 'MACHINES', icon: ICON.truck, head: '#e8a400' },
    classes: { title: 'CLASSES', icon: ICON.hat, head: '#9b3fe2' },
    wheel: { title: 'SPIN THE WHEEL', icon: ICON.wheel, head: '#ff5fc0' },
    tools: { title: 'TOOL SHOP', icon: TOOL_ICON.trowel, head: '#e2803b' },
    quests: { title: 'QUESTS', icon: ICON.star, head: '#2fb84a' },
  }
  let current = null // { id, win, body, zone, tab }
  const sessionStart = performance.now()
  const claimedGifts = new Set()

  function open(id, { zone = false, tab = null } = {}) {
    if (current?.id === id) {
      if (tab && current.tab !== tab) {
        current.tab = tab
        render()
      }
      return
    }
    close(true)
    if (document.pointerLockElement) document.exitPointerLock?.()
    const def = WIN[id]
    const win = el('div', 'win', `<div class="win-head"><span class="ico">${def.icon}</span><h2 class="outline">${def.title}</h2><button class="win-close" type="button" aria-label="Close">${ICON.close}</button></div><div class="win-body"></div>`)
    win.style.setProperty('--head', def.head)
    modal.append(win)
    current = { id, win, body: win.querySelector('.win-body'), zone, tab }
    win.querySelector('.win-close').addEventListener('click', () => close())
    win.addEventListener('click', onAction)
    sfx.open()
    render()
  }
  function close(silent = false) {
    if (!current) return
    const w = current.win
    current = null
    w.classList.add('closing')
    w.style.pointerEvents = 'none'
    setTimeout(() => w.remove(), 180)
    if (!silent) sfx.close()
  }
  function toggle(id) {
    if (current?.id === id) close()
    else open(id)
  }

  // Re-render the open window (after any change).
  function render() {
    if (!current) return
    const scroll = current.body.scrollTop
    current.body.innerHTML = RENDER[current.id]()
    current.body.scrollTop = scroll
  }

  const tabs = (list, on) => `<div class="tabs">${list.map(([id, label]) => `<button class="tab ${on === id ? 'on' : ''}" type="button" data-act="tab" data-arg="${id}">${label}</button>`).join('')}</div>`
  const priceBtn = (act, arg, price, { cls = '', label = '' } = {}) => `<button class="btn ${cls} ${profile.coins < price ? 'grey' : ''}" type="button" data-act="${act}" data-arg="${arg}">${label}${coin}${fmt(price)}</button>`
  const offerCycle = () => Math.floor(Date.now() / (OFFER.cycleMinutes * 60000))
  const offerLeft = () => (offerCycle() + 1) * OFFER.cycleMinutes * 60000 - Date.now()

  const RENDER = {
    shop() {
      const tab = current.tab ?? 'crate'
      let html = tabs([['crate', 'Crate'], ['trowels', 'Trowels'], ['boosts', 'Boosts']], tab)
      if (tab === 'crate') {
        const bought = profile.offerCycle === offerCycle()
        html += `<div class="grid"><div class="card"><div class="art big">${ICON.crate}</div><h3>${OFFER.name}</h3>
          <p>${fmt(OFFER.coins)} coins + a ${EGGS[OFFER.egg].name} + x2 Cash for ${OFFER.boostMinutes} min</p>
          <p><b>Ends in <span data-live="offer">${mmss(offerLeft())}</span></b></p>
          ${bought ? '<button class="btn grey" type="button">BOUGHT!</button>' : priceBtn('buyOffer', '', OFFER.price)}</div></div>`
      } else if (tab === 'trowels') {
        html += '<div class="grid">'
        for (const t of TROWELS) {
          const owned = profile.trowels.includes(t.id)
          const on = profile.trowel === t.id
          html += `<div class="card ${on ? 'equipped' : owned ? 'owned' : ''}"><div class="art">${ICON.star}</div><h3 style="color:${t.color};-webkit-text-stroke:0.14em #3a1f0c;paint-order:stroke fill">${t.name}</h3><p>A title over your head</p>
            ${on ? '<button class="btn blue" type="button" data-act="trowel" data-arg="">EQUIPPED</button>' : owned ? `<button class="btn blue" type="button" data-act="trowel" data-arg="${t.id}">EQUIP</button>` : priceBtn('buyTrowel', t.id, t.price)}</div>`
        }
        html += '</div>'
      } else {
        html += '<div class="grid">'
        for (const b of BOOSTS) html += `<div class="card"><div class="art">${ICON.bolt}</div><h3>${b.name}</h3><p>${b.desc}</p>${priceBtn('buyBoost', b.id, b.price)}</div>`
        html += `</div><p class="note">Coin multiplier now: x${coinMultiplier().toFixed(2)}</p>`
      }
      return html
    },
    pets() {
      const tab = current.tab ?? 'eggs'
      let html = tabs([['eggs', 'Eggs'], ['mine', `My Pets (${profile.pets.length})`]], tab)
      if (tab === 'eggs') {
        html += '<div class="grid">'
        for (const [id, e] of Object.entries(EGGS)) {
          const total = Object.values(e.odds).reduce((a, b) => a + b, 0)
          const odds = Object.entries(e.odds)
            .map(([p, w]) => `<span style="display:inline-flex;align-items:center;gap:2px;margin:2px 4px"><span class="mini">${petIcon(p)}</span><b style="color:${RARITY_COLORS[PETS[p].rarity]};-webkit-text-stroke:3px #10203a;paint-order:stroke fill">${Math.round((w / total) * 100)}%</b></span>`)
            .join('')
          html += `<div class="card"><div class="egg" style="--egg:${e.color};--spots:${e.spots};width:70px"></div><h3>${e.name}</h3><p>${odds}</p>${priceBtn('hatch', id, e.price, { label: 'HATCH ' })}</div>`
        }
        html += '</div><p class="note">Pets follow you and boost every coin you earn.</p>'
      } else {
        if (!profile.pets.length) return `${html}<p class="note">No pets yet - hatch an egg!</p>`
        html += '<div class="grid">'
        const sorted = [...profile.pets].sort((a, b) => PETS[b.id].bonus - PETS[a.id].bonus)
        for (const p of sorted) {
          const d = PETS[p.id]
          const on = profile.equippedPet === p.uid
          html += `<div class="card ${on ? 'equipped' : ''}"><div class="art">${petIcon(p.id)}</div><h3>${d.name}</h3>
            <span class="rarity" style="background:${RARITY_COLORS[d.rarity]};font-size:14px;padding:2px 10px">${d.rarity}</span><p>+${Math.round(d.bonus * 100)}% coins</p>
            <button class="btn ${on ? 'grey' : 'blue'}" type="button" data-act="equipPet" data-arg="${p.uid}">${on ? 'UNEQUIP' : 'EQUIP'}</button></div>`
        }
        html += '</div>'
      }
      return html
    },
    stats() {
      const t = profile.playtime
      const stat = (v, l) => `<div class="stat"><b>${v}</b><span>${l}</span></div>`
      return `<div class="stat-grid">
        ${stat(`${Math.floor(t / 3600)}h ${Math.floor((t % 3600) / 60)}m`, 'Playtime')}
        ${stat(fmt(profile.coinsEarned), 'Coins earned')}
        ${stat(profile.wins, 'Wins')}
        ${stat(profile.bestBuild ? mmss(profile.bestBuild * 1000) : '--', 'Fastest build')}
        ${stat(profile.pets.length, 'Pets')}
        ${stat(profile.spins, 'Wheel spins')}
        ${stat(`x${coinMultiplier().toFixed(2)}`, 'Coin multiplier')}
        ${stat(CLASSES.find((c) => c.id === profile.className)?.name ?? '-', 'Class')}
      </div>
      <div class="toggle-row">
        <button class="btn ${profile.music ? 'blue' : 'grey'}" type="button" data-act="music"><span class="mini">${ICON.music}</span> Music ${profile.music ? 'ON' : 'OFF'}</button>
        <button class="btn ${profile.sfx ? 'blue' : 'grey'}" type="button" data-act="sfx"><span class="mini">${ICON.sound}</span> Sounds ${profile.sfx ? 'ON' : 'OFF'}</button>
      </div>`
    },
    news() {
      return `<div class="section-title">${NEWS.title}</div><ul class="news-list">${NEWS.lines.map((l) => `<li>${l}</li>`).join('')}</ul>
        <div class="section-title">Codes</div><div class="code-row"><input type="text" maxlength="20" placeholder="Enter code" autocomplete="off" autocapitalize="characters" spellcheck="false" /><button class="btn" type="button" data-act="redeem">REDEEM</button></div>`
    },
    rewards() {
      const now = Date.now()
      const ready = now - profile.lastDaily >= DAILY.cooldownHours * 3600e3
      const streak = now - profile.lastDaily > DAILY.streakResetHours * 3600e3 ? 0 : profile.dailyStreak
      const today = streak % 7
      let html = '<div class="section-title">Daily rewards</div><div class="days">'
      DAILY_REWARDS.forEach((c, i) => {
        const cls = i < today ? 'done' : i === today && ready ? 'today' : ''
        html += `<div class="day ${cls}">Day ${i + 1}<br><span class="mini">${i === 6 ? ICON.egg : ICON.coin}</span><br>${fmt(c)}</div>`
      })
      html += '</div><div class="row" style="margin-top:10px">'
      html += ready ? '<button class="btn gold" type="button" data-act="daily">CLAIM DAY ' + (today + 1) + '!</button>' : `<button class="btn grey" type="button">Next in <span data-live="daily">${mmss(profile.lastDaily + DAILY.cooldownHours * 3600e3 - now)}</span></button>`
      html += adBtn('double-coins', `WATCH AD: x2 COINS ${ADS.boostMinutes} MIN`)
      html += '</div><div class="section-title">Playtime gifts</div><div class="grid">'
      const played = (performance.now() - sessionStart) / 1000
      PLAYTIME_GIFTS.forEach((g, i) => {
        const done = claimedGifts.has(i)
        const pct = Math.min(1, played / (g.minutes * 60))
        html += `<div class="card ${done ? 'owned' : ''}"><div class="art" style="width:52px;height:52px">${ICON.gift}</div><h3>${coin}${fmt(g.coins)}</h3>
          <div class="bar"><i data-live="gift${i}" style="width:${pct * 100}%"></i></div>
          ${done ? '<button class="btn grey" type="button">CLAIMED</button>' : pct >= 1 ? `<button class="btn gold" type="button" data-act="gift" data-arg="${i}">CLAIM!</button>` : `<button class="btn grey" type="button">${g.minutes} min</button>`}</div>`
      })
      return html + '</div>' + videoCards()
    },
    upgrades() {
      let html = '<div class="grid">'
      for (const u of UPGRADES) {
        const lvl = upgradeLevel(u.id)
        const max = lvl >= u.max
        // Easy at first: some upgrades wait until you have built a house or two.
        if ((u.unlock ?? 0) > (profile.housesBuilt ?? 0)) {
          html += `<div class="card locked"><div class="art">${ICON.lock}</div><h3>???</h3><p>Build ${u.unlock} house${u.unlock === 1 ? '' : 's'} to unlock</p><button class="btn grey" type="button">LOCKED</button></div>`
          continue
        }
        const pips = Array.from({ length: u.max }, (_, i) => `<span class="pip ${i < lvl ? 'on' : ''}"></span>`).join('')
        html += `<div class="card"><div class="art">${ICON[u.icon] ?? ICON.bolt}</div><h3>${u.name}</h3><div class="pips">${pips}</div><p>${u.desc}</p>
          ${max ? '<button class="btn grey" type="button">MAXED!</button>' : priceBtn('upgrade', u.id, upgradePrice(u))}</div>`
      }
      const away = (profile.housesBuilt ?? 0) >= 1 ? `<p class="note">Away earnings: ${coin}${fmt(offlinePerHour() * (1 + rebirthBonus()))} an hour, up to ${offlineHours()} hours.</p>` : ''
      return html + '</div>' + away
    },
    machines() {
      let html = '<div class="grid">'
      for (const m of MACHINES) {
        const owned = profile.machines.includes(m.id)
        const on = profile.machine === m.id
        html += `<div class="card ${on ? 'equipped' : owned ? 'owned' : ''}"><div class="art" style="filter:hue-rotate(0)">${ICON.truck.replace('#ffd21f', m.color).replace('#ffd21f', m.color)}</div><h3>${m.name}</h3><p>x${m.speed} build speed</p>
          ${on ? '<button class="btn grey" type="button">EQUIPPED</button>' : owned ? `<button class="btn blue" type="button" data-act="machine" data-arg="${m.id}">EQUIP</button>` : priceBtn('buyMachine', m.id, m.price)}</div>`
      }
      return html + '</div><p class="note">Machines speed up brick laying at every build site.</p>'
    },
    classes() {
      let html = '<div class="grid">'
      for (const c of CLASSES) {
        const owned = profile.classes.includes(c.id)
        const on = profile.className === c.id
        const can = profile.wins >= c.wins
        html += `<div class="card ${on ? 'equipped' : owned ? 'owned' : can ? '' : 'locked'}"><div class="art">${ICON.hat.replace(/#ffd21f/g, c.color)}</div><h3>${c.name}</h3><p>${c.perk}</p>
          ${on ? '<button class="btn grey" type="button">SELECTED</button>' : owned || can ? `<button class="btn blue" type="button" data-act="class" data-arg="${c.id}">${owned ? 'SELECT' : 'UNLOCK'}</button>` : `<button class="btn grey" type="button">${trophy} ${c.wins} Wins</button>`}</div>`
      }
      return html + '</div><p class="note">Win builds to unlock new classes.</p>'
    },
    tools() {
      let html = '<div class="grid">'
      // Only what you own plus the next TOOL_SHOP.ahead; the rest wait behind padlocks.
      let ahead = 0
      let locked = 0
      for (const t of TOOLS) {
        const owned = profile.tools.includes(t.id)
        const on = profile.tool === t.id
        if (!owned && ahead >= TOOL_SHOP.ahead) {
          if (locked++ < 2) html += `<div class="card locked"><div class="art">${ICON.lock}</div><h3>???</h3><p>Buy the tools before it to see it</p><button class="btn grey" type="button">LOCKED</button></div>`
          continue
        }
        if (!owned) ahead++
        const stats = [t.carry ? `+${t.carry} carry` : null, t.grab > 1 ? `grab ${t.grab}` : null, t.lay > 1 ? `x${t.lay} laying` : null, t.reach ? `+${t.reach} m reach` : null, t.twin ? `${Math.round(t.twin * 100)}% double lay` : null].filter(Boolean).join(' &middot; ') || 'The basics'
        html += `<div class="card ${on ? 'equipped' : owned ? 'owned' : ''}"><div class="art">${TOOL_ICON[t.id] ?? TOOL_ICON.hand}</div><h3>${t.name}</h3><p>${t.desc}</p><p><b>${stats}</b></p>
          ${on ? '<button class="btn grey" type="button">EQUIPPED</button>' : owned ? `<button class="btn blue" type="button" data-act="equipTool" data-arg="${t.id}">EQUIP</button>` : priceBtn('buyTool', t.id, t.price)}</div>`
      }
      const hidden = TOOLS.filter((t) => !profile.tools.includes(t.id)).length - TOOL_SHOP.ahead
      return html + `</div><p class="note">Tools work at every build site. Press 1-6 to switch.${hidden > 0 ? ` ${hidden} more tool${hidden === 1 ? '' : 's'} to discover!` : ''}</p>`
    },
    wheel() {
      const now = Date.now()
      const freeReady = now >= profile.nextFreeSpin
      const legend = WHEEL.prizes.map((p) => `<span style="display:inline-block;margin:3px;padding:3px 10px;border-radius:999px;border:3px solid #10203a;background:${p.color};color:#fff;font-weight:700;-webkit-text-stroke:3px #10203a;paint-order:stroke fill">${p.label}</span>`).join('')
      let html = `<p style="text-align:center;margin:0 0 10px">${legend}</p><div class="row">`
      if (profile.freeSpins > 0) html += `<button class="btn gold" type="button" data-act="spin" data-arg="bank">SPIN! (${profile.freeSpins} left)</button>`
      html += freeReady ? '<button class="btn gold" type="button" data-act="spin" data-arg="free">FREE SPIN!</button>' : `<button class="btn grey" type="button">Free in <span data-live="spin">${mmss(profile.nextFreeSpin - now)}</span></button>`
      html += priceBtn('spin', 'buy', WHEEL.spinPrice, { label: 'SPIN ' })
      if (!freeReady) html += adBtn('free-spin', 'WATCH AD: SPIN')
      return html + '</div><p class="note">One free spin every 15 minutes.</p>'
    },
    quests() {
      let html = '<div class="section-title">Quests</div><div class="grid">'
      for (const q of questList()) {
        html += `<div class="card ${q.done ? 'quest-done' : ''}"><div class="art" style="width:52px;height:52px">${q.done ? ICON.trophy : ICON.star}</div><h3>${q.text}</h3>
          <div class="bar"><i style="width:${(q.progress / q.n) * 100}%"></i></div><p><b>${fmt(q.progress)} / ${fmt(q.n)}</b></p>
          ${q.done ? `<button class="btn gold pulse" type="button" data-act="quest" data-arg="${q.slot}">CLAIM ${coin}${fmt(q.coins)}</button>` : `<button class="btn grey" type="button">${coin}${fmt(q.coins)}</button>`}</div>`
      }
      html += '</div>'
      // Rebirth: a fresh start for a permanent coin bonus.
      const need = rebirthNeed()
      const can = profile.wins >= need
      if ((profile.housesBuilt ?? 0) >= UNLOCKS.rebirthHint || profile.rebirths > 0 || can) {
        const pct = Math.min(1, profile.wins / need)
        html += `<div class="section-title">Rebirth${profile.rebirths ? ` (x${profile.rebirths})` : ''}</div>
          <div class="card rebirth-card"><div class="art big">${ICON.star}</div>
          <p>Start fresh with ${coin}${fmt(REBIRTH.startCoins)} and a <b>permanent +${Math.round(REBIRTH.bonus * 100)}% coins</b> for good. Tools, upgrades and machines reset; Wins, pets, classes and houses stay.</p>
          <div class="bar"><i style="width:${pct * 100}%"></i></div><p><b>${trophy} ${fmt(profile.wins)} / ${fmt(need)} Wins</b></p>
          ${can ? `<button class="btn red" type="button" data-act="rebirth">${rebirthArmed ? 'SURE? TAP AGAIN!' : 'REBIRTH!'}</button>` : '<button class="btn grey" type="button">NOT YET</button>'}</div>`
        if (profile.rebirths) html += `<p class="note">Rebirth bonus now: +${Math.round(rebirthBonus() * 100)}% coins</p>`
      }
      return html
    },
  }
  let rebirthArmed = false

  // --- Actions (event delegation on the open window) ---
  function fail(btn, msg) {
    sfx.error()
    if (btn) {
      btn.classList.remove('shake')
      void btn.offsetWidth
      btn.classList.add('shake')
    }
    toast(msg, 'bad')
  }
  function purchased(btn, text) {
    sfx.cash()
    toast(text, 'good')
    if (btn) {
      const r = btn.getBoundingClientRect()
      for (let i = 0; i < 6; i++) sparkAt(r.left + r.width / 2, r.top + r.height / 2)
    }
  }
  function sparkAt(x, y) {
    const f = el('div', 'float-text outline', '✦')
    f.style.left = `${x + (Math.random() - 0.5) * 80}px`
    f.style.top = `${y + (Math.random() - 0.5) * 30}px`
    f.style.color = ['#ffe066', '#7fffb0', '#7fd8ff'][Math.floor(Math.random() * 3)]
    floats.append(f)
    setTimeout(() => f.remove(), 1100)
  }

  function onAction(e) {
    const btn = e.target.closest('[data-act]')
    if (!btn) return
    const act = btn.dataset.act
    const arg = btn.dataset.arg
    if (act !== 'tab') sfx.click()
    switch (act) {
      case 'tab':
        sfx.click()
        current.tab = arg
        render()
        return
      case 'buyOffer':
        if (profile.offerCycle === offerCycle()) return
        if (!spendCoins(OFFER.price)) return fail(btn, 'Not enough coins!')
        profile.offerCycle = offerCycle()
        giveCoins(OFFER.coins)
        addBoost(OFFER.boostMinutes)
        purchased(btn, 'Builder Crate opened!')
        close(true)
        hatch(OFFER.egg, true)
        return
      case 'buyTrowel': {
        const t = TROWELS.find((x) => x.id === arg)
        if (!spendCoins(t.price)) return fail(btn, 'Not enough coins!')
        profile.trowels.push(t.id)
        profile.trowel = t.id
        changed({ type: 'trowel' })
        purchased(btn, `${t.name} equipped!`)
        game.celebrate()
        break
      }
      case 'trowel':
        profile.trowel = arg || null
        changed({ type: 'trowel' })
        break
      case 'buyBoost': {
        const b = BOOSTS.find((x) => x.id === arg)
        if (!spendCoins(b.price)) return fail(btn, 'Not enough coins!')
        addBoost(b.minutes)
        purchased(btn, `${b.name} active for ${b.minutes} min!`)
        break
      }
      case 'hatch': {
        const egg = EGGS[arg]
        if (!spendCoins(egg.price)) return fail(btn, 'Not enough coins!')
        close(true)
        hatch(arg)
        return
      }
      case 'equipPet':
        equipPet(arg)
        break
      case 'music':
        toggleMusic()
        break
      case 'sfx':
        toggleSfx()
        break
      case 'redeem': {
        const input = current.body.querySelector('input')
        const code = input.value.trim().toUpperCase()
        const c = CODES[code]
        if (!c) return fail(btn, 'That code is not valid')
        if (profile.codes.includes(code)) return fail(btn, 'Code already used')
        profile.codes.push(code)
        if (c.coins) {
          giveCoins(c.coins)
          reward({ art: ICON.coin, title: 'CODE REDEEMED!', text: `+${fmt(c.coins)} coins`, sound: 'claim', after: (p) => flyCoins(0, 0, 0, 10, p) })
        }
        if (c.spins) {
          profile.freeSpins += c.spins
          changed()
          reward({ art: ICON.wheel, title: 'CODE REDEEMED!', text: `+${c.spins} free wheel spin`, sound: 'claim' })
        }
        if (c.egg) {
          changed()
          close(true)
          hatch(c.egg, true)
          return
        }
        input.value = ''
        break
      }
      case 'daily':
        claimDaily()
        return
      case 'gift': {
        const i = Number(arg)
        if (claimedGifts.has(i)) return
        claimedGifts.add(i)
        const got = giveCoins(PLAYTIME_GIFTS[i].coins)
        const r = btn.getBoundingClientRect()
        sfx.claim()
        flyCoins(0, 0, 0, 10, { x: r.left + r.width / 2, y: r.top })
        toast(`+${fmt(got)} coins!`, 'gold')
        break
      }
      case 'upgrade': {
        const u = UPGRADES.find((x) => x.id === arg)
        if (upgradeLevel(u.id) >= u.max) return
        if (!spendCoins(upgradePrice(u))) return fail(btn, 'Not enough coins!')
        profile.upgrades[u.id] = upgradeLevel(u.id) + 1
        changed({ type: 'upgrade' })
        sfx.levelUp()
        toast(`${u.name} is now level ${profile.upgrades[u.id]}!`, 'good')
        game.celebrate()
        break
      }
      case 'buyMachine': {
        const m = MACHINES.find((x) => x.id === arg)
        if (!spendCoins(m.price)) return fail(btn, 'Not enough coins!')
        profile.machines.push(m.id)
        profile.machine = m.id
        changed({ type: 'machine' })
        purchased(btn, `${m.name} unlocked!`)
        game.celebrate()
        break
      }
      case 'machine':
        profile.machine = arg
        changed({ type: 'machine' })
        break
      case 'class': {
        const c = CLASSES.find((x) => x.id === arg)
        if (profile.wins < c.wins && !profile.classes.includes(c.id)) return fail(btn, `Needs ${c.wins} Wins`)
        if (!profile.classes.includes(c.id)) {
          profile.classes.push(c.id)
          sfx.levelUp()
          game.celebrate()
        }
        profile.className = c.id
        changed({ type: 'class' })
        toast(`You are now a ${c.name}!`, 'good')
        break
      }
      case 'buyTool': {
        const t = TOOLS.find((x) => x.id === arg)
        if (!t || profile.tools.includes(t.id)) return
        if (!spendCoins(t.price)) return fail(btn, 'Not enough coins!')
        profile.tools.push(t.id)
        profile.tool = t.id
        changed({ type: 'tool' })
        purchased(btn, `${t.name} equipped!`)
        game.celebrate()
        break
      }
      case 'equipTool':
        profile.tool = arg
        changed({ type: 'tool' })
        sfx.equip()
        break
      case 'quest': {
        const got = claimQuest(Number(arg))
        if (!got) return
        sfx.claim()
        const r = btn.getBoundingClientRect()
        flyCoins(0, 0, 0, 10, { x: r.left + r.width / 2, y: r.top })
        for (let i = 0; i < 8; i++) sparkAt(r.left + r.width / 2, r.top + r.height / 2)
        toast(`Quest complete! +${fmt(got)} coins`, 'gold')
        break
      }
      case 'rebirth':
        if (!rebirthArmed) {
          rebirthArmed = true
          setTimeout(() => {
            rebirthArmed = false
            if (current?.id === 'quests') render()
          }, 3500)
          break
        }
        rebirthArmed = false
        if (!rebirth()) return fail(btn, `Needs ${rebirthNeed()} Wins`)
        close(true)
        sfx.rebirth()
        game.celebrate?.()
        setTimeout(
          () =>
            reward({
              art: ICON.star,
              title: `REBIRTH ${profile.rebirths}!`,
              text: `Coins now pay <b>+${Math.round(rebirthBonus() * 100)}%</b> forever.<br>Fresh start: ${fmt(profile.coins)} coins. Go build!`,
              ray: 'rgba(255, 120, 220, 0.4)',
              sound: 'claim',
            }),
          1300,
        )
        return
      case 'spin':
        spin(arg, btn)
        return
      case 'video':
        btn.disabled = true
        watchVideo(arg).then((result) => {
          btn.disabled = false
          if (adOk(result)) toast('Video counted!', 'good')
        })
        return
      case 'ad':
        btn.disabled = true
        watchAd(arg).then((result) => {
          btn.disabled = false
          if (!adOk(result)) return
          if (arg === 'free-spin') {
            profile.freeSpins++
            changed({ type: 'spin' })
          } else addBoost(ADS.boostMinutes)
          toast(arg === 'free-spin' ? 'Free spin added!' : 'Double coins!', 'good')
          render()
        })
        return
    }
    render()
  }

  // --- Daily reward ---
  async function claimDaily() {
    const day = await claimDailyReward()
    if (day < 0) return render()
    const coins = DAILY_REWARDS[day]
    giveCoins(coins)
    close(true)
    reward({
      art: ICON.gift,
      title: `DAY ${day + 1}!`,
      text: `+${fmt(coins)} coins${day === 6 ? ' + Golden Egg' : ''}`,
      sound: 'fanfare',
      after: (p) => {
        flyCoins(0, 0, 0, 12, p)
        if (day === 6) hatch('golden', true)
      },
    })
  }

  // --- Wheel ---
  let claimingSpin = false
  async function spin(kind, btn) {
    if (game.wheelBusy() || claimingSpin) return
    if (kind === 'free') {
      claimingSpin = true
      const ok = await claimFreeSpin()
      claimingSpin = false
      if (!ok || game.wheelBusy()) return render()
    } else if (kind === 'bank') {
      if (profile.freeSpins <= 0) return
      profile.freeSpins--
    } else if (!spendCoins(WHEEL.spinPrice)) return fail(btn, 'Not enough coins!')
    profile.spins++
    changed({ type: 'spin' })
    const i = Number(pickWeighted(WHEEL.prizes.map((p, k) => [k, p.weight])))
    close(true)
    toast('Spinning...', 'gold')
    game.spinWheel(i, () => grantPrize(WHEEL.prizes[i]))
  }
  function grantPrize(p) {
    if (p.kind === 'coins') {
      const got = earnCoins(p.amount, 'wheel')
      reward({ art: ICON.coin, title: p.amount >= 1000 ? 'JACKPOT!' : 'YOU WON!', text: `+${fmt(got)} coins`, after: (pt) => flyCoins(0, 0, 0, Math.min(16, 4 + p.amount / 200), pt) })
    } else if (p.kind === 'wins') {
      giveWins(p.amount)
      reward({ art: ICON.trophy, title: 'YOU WON!', text: `+${p.amount} Win` })
    } else if (p.kind === 'boost') {
      addBoost(p.minutes)
      reward({ art: ICON.bolt, title: 'x2 CASH!', text: `Double coins for ${p.minutes} min` })
    } else if (p.kind === 'egg') {
      reward({ art: ICON.egg, title: 'FREE EGG!', text: EGGS[p.egg].name, after: () => hatch(p.egg, true) })
    }
  }

  // --- Egg hatching ---
  function hatch(eggId, free = false) {
    void free
    const egg = EGGS[eggId]
    const petId = pickWeighted(Object.entries(egg.odds))
    const def = PETS[petId]
    const o = el('div', 'overlay', `<div class="rays" style="--ray:rgba(255,255,255,0.18)"></div><div class="egg" style="--egg:${egg.color};--spots:${egg.spots}"></div>`)
    root.append(o)
    duck(4)
    const eggEl = o.querySelector('.egg')
    const wobble = (k) => {
      eggEl.classList.remove('wobble')
      void eggEl.offsetWidth
      eggEl.classList.add('wobble')
      eggEl.style.scale = String(1 + k * 0.06)
      sfx.knock()
    }
    setTimeout(() => wobble(1), 300)
    setTimeout(() => wobble(2), 950)
    setTimeout(() => {
      wobble(3)
      eggEl.classList.add('crack')
      sfx.crack()
    }, 1600)
    setTimeout(() => {
      eggEl.classList.add('burst')
      o.append(el('div', 'flash'))
      const level = ['Common', 'Uncommon', 'Rare', 'Epic', 'Legendary'].indexOf(def.rarity) + 1
      sfx.reveal(level)
      // Equip it straight away if it beats the current pet.
      const before = profile.pets.find((p) => p.uid === profile.equippedPet)
      const uid = addPet(petId)
      if (before && PETS[before.id].bonus < def.bonus) equipPet(uid)
      const color = RARITY_COLORS[def.rarity]
      o.querySelector('.rays').style.setProperty('--ray', `${color}66`)
      const card = el('div', 'reward-card', `<div class="art">${petIcon(petId)}</div><h2 class="outline">${def.name}!</h2>
        <span class="rarity" style="background:${color}">${def.rarity.toUpperCase()}</span><p class="outline">+${Math.round(def.bonus * 100)}% coins</p>
        <button class="btn gold" type="button">AWESOME!</button>`)
      o.append(card)
      confetti(o, level >= 3 ? 90 : 50)
      game.celebrate(level >= 3)
      const done = () => {
        if (!o.isConnected) return
        sfx.click()
        o.remove()
      }
      card.querySelector('.btn').addEventListener('click', done)
      tapAnywhere(o, done)
    }, 2250)
  }

  // --- Keys ---
  const KEYS = { KeyB: 'shop', KeyJ: 'pets', Tab: 'stats', KeyF: 'news', KeyG: 'rewards', KeyK: 'quests' }
  window.addEventListener(
    'keydown',
    (e) => {
      if (e.target instanceof HTMLInputElement) {
        if (e.code === 'Enter') current?.body.querySelector('[data-act="redeem"]')?.click()
        if (e.code === 'Escape') e.target.blur()
        return
      }
      if (e.code === 'Escape' || ((e.code === 'Enter' || e.code === 'Space') && !e.repeat && root.querySelector('.overlay .btn'))) {
        const ov = root.querySelector('.overlay .btn')
        if (ov) {
          e.preventDefault()
          ov.click()
          e.stopPropagation()
          return
        }
        if (current) {
          close()
          e.stopPropagation()
        }
        return
      }
      if (e.repeat) return
      let id = KEYS[e.code]
      if (root.classList.contains('at-site')) {
        if (id === 'stats') id = 'upgrades' // Tab: the site's menu has UPGRADES in STATS' place
        else if (id === 'news') id = null
      }
      if (id) {
        e.preventDefault()
        const b = sideButtons[id] ?? (id === 'rewards' ? gift : null)
        if (b) {
          b.classList.add('pressed')
          setTimeout(() => b.classList.remove('pressed'), 120)
        }
        toggle(id)
      }
    },
    true,
  )

  // --- Profile changes ---
  let shownCoins = profile.coins
  let shownWins = profile.wins
  coinsNum.textContent = fmt(shownCoins)
  winsNum.textContent = fmt(shownWins)
  let countTick = 0
  subscribe((p, what) => {
    if (what?.type === 'coins' && what.amount < 0) {
      shownCoins = p.coins // spending snaps down
      coinsNum.textContent = fmt(shownCoins)
      bump(coinsEl)
    }
    if (what?.type === 'load') applySound() // the save's own music / sound settings
    if (what?.type === 'wins') bump(winsEl)
    // Re-render the open window (not News: that would wipe a half-typed code).
    if (current && what && current.id !== 'news') render()
    game.profileChanged?.(what)
  })

  // --- Welcome back (OFFLINE): coins for the time away, x2 with an ad, a comeback gift ---
  function welcomeBack(seconds) {
    const r = offlineReward(seconds)
    if (!r || r.coins <= 0) return
    const h = Math.floor(r.seconds / 3600)
    const m = Math.floor((r.seconds % 3600) / 60)
    const away = h >= 48 ? `${Math.floor(h / 24)} days` : h ? `${h}h ${m}m` : `${m} min`
    giveCoins(r.coins, 'offline')
    const show = () =>
      reward({
        art: ICON.clock,
        title: 'WELCOME BACK!',
        text: `You were away ${away}.<br>Your houses paid rent${upgradeLevel('workers') ? ' and your builders kept working' : ''}:<br><b>+${fmt(r.coins)} coins</b>${r.capped ? `<br><small>(${offlineHours()} h max: get the Offline Vault upgrade for more)</small>` : ''}${r.comeback ? `<br>Comeback gift: a Golden Egg + x2 Cash for ${OFFLINE.comebackBoost} min!` : ''}`,
        ray: 'rgba(120, 220, 255, 0.4)',
        sound: 'welcome',
        extra: { placement: 'double-coins', label: 'WATCH AD: x2 COINS', run: () => giveCoins(r.coins, 'ad') },
        after: (pt) => {
          flyCoins(0, 0, 0, 14, pt)
          if (r.comeback) {
            addBoost(OFFLINE.comebackBoost)
            setTimeout(() => hatch('golden', true), 700)
          }
        },
      })
    // Wait for the loading screen / a world fade to clear.
    setTimeout(show, 1200)
  }
  onWelcome(welcomeBack)

  // --- Per frame ---
  let secondTimer = 0
  let unlockSeen = false // the first check only sets the buttons up (no NEW! toasts on load)
  let questsReady = 0
  let questsSeen = false
  let freeSpinWasReady = null
  let giftWasReady = false
  const tmp = { x: 0, y: 0 }

  function everySecond() {
    // Offer timer + state.
    offer.querySelector('.ends').textContent = `ENDS ${mmss(offerLeft())}`
    offer.classList.toggle('bought', profile.offerCycle === offerCycle())
    // Boost chips.
    const chips = []
    if (boostActive()) chips.push(`<span class="boost-chip outline">x2 CASH ${mmss(profile.cashUntil - Date.now())}</span>`)
    const mult = coinMultiplier()
    if (mult > 1.001) chips.push(`<span class="boost-chip gold outline">x${mult.toFixed(2)}</span>`)
    const chipHtml = chips.join('')
    if (boostsEl.innerHTML !== chipHtml) boostsEl.innerHTML = chipHtml
    const cash = cashHourActive()
    cashChip.classList.toggle('on', cash)
    if (cash) cashChip.textContent = `x2 CASH HOUR! ${14 - new Date().getMinutes()}:${String(59 - new Date().getSeconds()).padStart(2, '0')}`
    // Badges.
    const now = Date.now()
    const dailyReady = now - profile.lastDaily >= DAILY.cooldownHours * 3600e3
    const played = (performance.now() - sessionStart) / 1000
    const giftReady = PLAYTIME_GIFTS.some((g, i) => !claimedGifts.has(i) && played >= g.minutes * 60)
    gift.classList.toggle('has-badge', dailyReady || giftReady)
    if (giftReady && !giftWasReady) {
      sfx.notify()
      toast('A playtime gift is ready!', 'gold')
    }
    giftWasReady = giftReady
    sideButtons.shop.classList.toggle('has-badge', profile.offerCycle !== offerCycle() && profile.coins >= OFFER.price)
    sideButtons.pets.classList.toggle('has-badge', profile.pets.length === 0 && profile.coins >= EGGS.brick.price)
    // Easy at first: PETS and the crate appear as you build; a NEW! toast the moment they do.
    const built = profile.housesBuilt ?? 0
    for (const [key, node, label] of [['pets', sideButtons.pets, 'PETS'], ['crate', offer, 'The BUILDER CRATE']]) {
      const open = built >= UNLOCKS[key]
      if (node.classList.contains('locked-hide') === open) {
        node.classList.toggle('locked-hide', !open)
        if (open && unlockSeen) {
          sfx.levelUp()
          toast(`NEW! ${label} unlocked!`, 'gold')
          node.classList.add('just-unlocked')
          setTimeout(() => node.classList.remove('just-unlocked'), 2600)
        }
      }
    }
    unlockSeen = true
    const ready = questList().filter((q) => q.done).length
    sideButtons.quests.classList.toggle('has-badge', ready > 0)
    if (ready > questsReady && questsSeen) {
      sfx.questDone()
      toast('Quest complete! Claim it in QUESTS (K)', 'gold')
    }
    questsReady = ready
    questsSeen = true
    const freeReady = now >= profile.nextFreeSpin
    if (freeReady && freeSpinWasReady === false) {
      sfx.notify()
      toast('Your free wheel spin is ready!', 'gold')
    }
    freeSpinWasReady = freeReady
    // Live numbers inside the open window.
    if (current) {
      for (const live of current.body.querySelectorAll('[data-live]')) {
        const k = live.dataset.live
        if (k === 'offer') live.textContent = mmss(offerLeft())
        else if (k === 'daily') live.textContent = mmss(profile.lastDaily + DAILY.cooldownHours * 3600e3 - now)
        else if (k === 'spin') live.textContent = mmss(profile.nextFreeSpin - now)
        else if (k.startsWith('gift')) {
          const g = PLAYTIME_GIFTS[Number(k.slice(4))]
          const pct = Math.min(1, played / (g.minutes * 60))
          live.style.width = `${pct * 100}%`
          if (pct >= 1 && live.dataset.full !== '1') {
            live.dataset.full = '1'
            render()
            return
          }
        }
        if ((k === 'daily' || k === 'spin') && live.textContent === '0:00') {
          render()
          return
        }
      }
    }
  }

  return {
    toast,
    floatText,
    flyCoins,
    reward,
    windowOpen: () => !!current,
    open,
    close,
    openZone(id) {
      if (!WIN[id]) return
      open(id, { zone: true })
    },
    closeZone(id) {
      if (current?.id === id && current.zone) close()
    },
    setPlayVisible(on) {
      play.classList.toggle('hidden', !on)
    },
    hatch: (eggId, free = true) => hatch(eggId, free),
    welcomeBack, // (dev) welcomeBack(seconds away)
    // Site HUD on: hides the hub-only buttons (PLAY, crate, gift, STATS, NEWS),
    // shows UPGRADES and moves the currencies / sound toggles out of the site panel's way.
    setSiteMode(on) {
      root.classList.toggle('at-site', on)
    },
    // Fade to a card, run mid() while the screen is covered, fade back, then done().
    transition({ title, sub = '', mid, done, hold = 900 }) {
      close(true)
      fade.innerHTML = `<div class="outline">${title}</div>${sub ? `<div class="outline" style="font-size:0.55em;color:#9fd8ff">${sub}</div>` : ''}<div class="loader bar"><i style="width:0%"></i></div>`
      fade.classList.add('on')
      const bar = fade.querySelector('.bar > i')
      requestAnimationFrame(() => {
        bar.style.transition = `width ${(480 + hold) / 1000}s ease-in-out`
        bar.style.width = '100%'
      })
      setTimeout(() => {
        mid?.()
        setTimeout(() => {
          fade.classList.remove('on')
          done?.()
        }, hold)
      }, 480)
    },
    update(dt) {
      // Coins count up toward the real value, ticking as they go.
      if (shownCoins !== profile.coins) {
        const diff = profile.coins - shownCoins
        const step = Math.sign(diff) * Math.max(1, Math.abs(diff) * Math.min(1, dt * 6))
        shownCoins = Math.abs(step) >= Math.abs(diff) ? profile.coins : shownCoins + step
        coinsNum.textContent = fmt(shownCoins)
        countTick -= dt
        if (countTick <= 0 && diff > 0) {
          countTick = 0.05
          sfx.count()
          bump(coinsEl)
        }
      }
      if (shownWins !== profile.wins) {
        shownWins = profile.wins
        winsNum.textContent = fmt(shownWins)
      }
      // Flying coins: a quadratic curve into the counter.
      for (let i = flying.length - 1; i >= 0; i--) {
        const f = flying[i]
        f.t += dt * 1.6
        const t = Math.max(0, Math.min(1, f.t))
        const a = (1 - t) * (1 - t)
        const b = 2 * (1 - t) * t
        const c = t * t
        tmp.x = a * f.sx + b * f.mx + c * f.ex
        tmp.y = a * f.sy + b * f.my + c * f.ey
        const s = 1 + Math.sin(t * Math.PI) * 0.5
        f.c.style.transform = `translate(${tmp.x}px, ${tmp.y}px) scale(${f.t < 0 ? 0 : s}) rotate(${t * 540}deg)`
        if (f.t >= 1) {
          f.c.remove()
          flying.splice(i, 1)
          bump(coinsEl)
          sfx.count()
        }
      }
      secondTimer -= dt
      if (secondTimer <= 0) {
        secondTimer = 0.5
        everySecond()
      }
    },
    audioReady: isReady,
  }
}
