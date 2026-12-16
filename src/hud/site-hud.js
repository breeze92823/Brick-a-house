import './site-hud.css'
import { sfx } from '../audio.js'
import * as bloxity from '../bloxity.js'
import { ICON } from './icons.js'

// The build-site HUD, layered under the hub HUD (whose currencies, menus,
// toasts and popups stay on top). Top-right panel: the NEXT goal (the next
// thing to buy with Coins and a have / price bar; click it to buy or open the
// shop), the HOUSE BUILT bar with milestone markers and the objective line.
// Build timer bottom-right, bricks carried bottom-left (HUB button above it),
// the tool hotbar (1-6), hold-to-grab button (touch) / prompt (desktop), an
// edge pointer toward the current goal, the "leaving" countdown and the
// end-of-build panel.

const O = 'stroke="#10203a" stroke-width="4" stroke-linejoin="round" stroke-linecap="round"'
const svg = (b) => `<svg viewBox="0 0 64 64" aria-hidden="true">${b}</svg>`
export const TOOL_ICON = {
  hand: svg(`<path d="M20 34V14a4 4 0 0 1 8 0v16V10a4 4 0 0 1 8 0v20V12a4 4 0 0 1 8 0v20-12a4 4 0 0 1 8 0v22c0 12-8 20-18 20-8 0-12-4-16-10l-8-12a4 4 0 0 1 6-5z" fill="#ffd23a" ${O}/>`),
  bucket: svg(`<path d="M12 20h40l-5 34H17z" fill="#2f9bff" ${O}/><path d="M10 20h44" ${O}/><path d="M16 20c0-14 32-14 32 0" fill="none" ${O}/><rect x="20" y="13" width="12" height="7" fill="#d9603f" ${O}/><rect x="32" y="13" width="12" height="7" fill="#c9553b" ${O}/>`),
  trowel: svg(`<path d="M8 40l22-22 14 14-22 22z" fill="#dfe6f0" ${O}/><path d="M37 25l8-8" ${O}/><rect x="42" y="6" width="9" height="20" rx="4" transform="rotate(45 46 16)" fill="#b8763f" ${O}/>`),
  drill: svg(`<rect x="8" y="16" width="34" height="16" rx="4" fill="#38e06a" ${O}/><path d="M42 21h8v6h-8z" fill="#2a2f3a" ${O}/><path d="M50 24h8" ${O}/><path d="M16 32h12l-2 20H16z" fill="#2a2f3a" ${O}/>`),
  golden: svg(`<path d="M30 22h6v36h-6z" fill="#ffc21f" ${O}/><path d="M12 10h40v14H12z" fill="#ffd23a" ${O}/><path d="M52 12l8 5-8 5z" fill="#ffd23a" ${O}/><circle cx="33" cy="17" r="3" fill="#fff6c0"/>`),
  tongs: svg(`<path d="M24 6l8 30M40 6l-8 30" fill="none" stroke="#ff8a1f" stroke-width="7" stroke-linecap="round"/><path d="M24 6l8 30M40 6l-8 30" fill="none" ${O}/><rect x="14" y="38" width="36" height="16" rx="3" fill="#d9603f" ${O}/><circle cx="32" cy="22" r="4" fill="#2a2f3a" ${O}/>`),
  backpack: svg(`<rect x="14" y="18" width="36" height="40" rx="8" fill="#e2513b" ${O}/><rect x="20" y="38" width="24" height="12" rx="3" fill="#b83a28" ${O}/><rect x="16" y="6" width="32" height="12" rx="3" fill="#d9603f" ${O}/>`),
  mortargun: svg(`<rect x="8" y="20" width="34" height="16" rx="4" fill="#b45cff" ${O}/><path d="M42 23h14v10H42z" fill="#dfe6f0" ${O}/><rect x="14" y="8" width="14" height="12" rx="3" fill="#c9c6bf" ${O}/><path d="M14 36h10l-2 20h-8z" fill="#2a2f3a" ${O}/>`),
  laser: svg(`<rect x="6" y="26" width="38" height="12" rx="3" fill="#ffd23a" ${O}/><rect x="20" y="20" width="10" height="6" fill="#38e06a" ${O}/><path d="M44 32h16" stroke="#ff3b6b" stroke-width="5" stroke-linecap="round"/>`),
  robot: svg(`<rect x="20" y="10" width="24" height="22" rx="5" fill="#4fd8ff" ${O}/><path d="M26 20h12" stroke="#7fffd0" stroke-width="5" stroke-linecap="round"/><path d="M20 28L8 44M44 28l12 16" fill="none" stroke="#c9d3e0" stroke-width="7" stroke-linecap="round"/><path d="M20 28L8 44M44 28l12 16" fill="none" ${O}/><rect x="22" y="34" width="20" height="20" rx="4" fill="#4fd8ff" ${O}/>`),
}
const PILE_ICON = svg(`<rect x="6" y="22" width="52" height="22" rx="3" fill="#e2603b" ${O}/><path d="M6 33h52M24 22v11M42 33v11" stroke="#10203a" stroke-width="3"/><path d="M14 27h6M32 38h6" stroke="#ffb08a" stroke-width="3" stroke-linecap="round"/>`)

function el(tag, cls, html = '') {
  const e = document.createElement(tag)
  if (cls) e.className = cls
  e.innerHTML = html
  return e
}
const mmss = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`
const short = (n) => (n >= 1e6 ? `${+(n / 1e6).toFixed(1)}M` : n >= 1e4 ? `${+(n / 1e3).toFixed(n >= 1e5 ? 0 : 1)}K` : `${Math.floor(n)}`)

export function createSiteHud({ onHub, onAgain, onSmash, onSlot, onNext, onTutorialSkip }) {
  const root = el('div', 'hud site-hud hidden')
  document.body.appendChild(root)
  bloxity.onReservedAreas((areas) => {
    let bottom = 0
    for (const a of areas) if (a.left < 240) bottom = Math.max(bottom, a.top + a.height)
    root.style.setProperty('--res-bottom', `${Math.round(bottom)}px`)
  })

  // --- Top-right panel: NEXT goal, HOUSE BUILT bar, objective + timer ---
  const panel = el('div', 'site-panel')
  const next = el('div', 'next-goal', `<div class="next-title outline"></div>
    <button class="next-bar" type="button"><span class="cico">${ICON.coin}</span><span class="ntrack"><i class="nfill"></i><span class="ntxt outline">0 / 0</span></span><kbd class="nkey"></kbd></button>`)
  const nextTitle = next.querySelector('.next-title')
  const nextBtn = next.querySelector('.next-bar')
  const nextFill = next.querySelector('.nfill')
  const nextTxt = next.querySelector('.ntxt')
  const nextKey = next.querySelector('.nkey')
  let nextKind = null
  nextBtn.addEventListener('pointerdown', (e) => e.stopPropagation())
  nextBtn.addEventListener('click', () => {
    if (!nextKind) return
    sfx.click()
    onNext?.(nextKind)
  })
  const bar = el('div', 'build-bar', `<div class="label outline">HOUSE BUILT <b>0%</b><small class="laid"></small></div>
    <div class="track"><span class="brick">${PILE_ICON}</span><i class="fill"></i><i class="shine"></i></div>`)
  const foot = el('div', 'panel-foot')
  const objective = el('div', 'objective outline', 'GRAB A BRICK')
  const timer = el('div', 'build-timer outline', '0:00')
  foot.append(objective, timer)
  panel.append(next, bar, foot)
  const track = bar.querySelector('.track')
  const fill = bar.querySelector('.fill')
  const pctEl = bar.querySelector('b')
  const laidEl = bar.querySelector('.laid')
  const markers = []
  for (const [k, icon] of [[0.25, ICON.coin], [0.5, ICON.coin], [0.75, ICON.coin], [1, ICON.egg]]) {
    const m = el('span', 'marker', `<span class="tick"></span><span class="mico">${icon}</span>`)
    m.style.left = `${k * 100}%`
    track.append(m)
    markers.push(m)
  }
  // Other HUD layers (the hub's right menu) sit under the panel: publish its bottom edge.
  new ResizeObserver(() => {
    const r = panel.getBoundingClientRect()
    if (r.height) document.body.style.setProperty('--panel-bottom', `${Math.round(r.bottom)}px`)
  }).observe(panel)

  // --- HUB button (back to the hub), above the carry counter ---
  const hubBtn = el('button', 'hub-btn outline', 'HUB')
  hubBtn.type = 'button'
  hubBtn.title = 'Back to the hub'
  hubBtn.addEventListener('pointerdown', (e) => e.stopPropagation())
  hubBtn.addEventListener('click', () => {
    sfx.click()
    onHub()
  })

  // --- Carry counter ---
  const carry = el('div', 'carry', `<span class="ico">${PILE_ICON}</span><span class="num outline">0/5</span>`)
  const carryNum = carry.querySelector('.num')

  // --- Hotbar ---
  const hotbar = el('div', 'hotbar')
  let slotIds = ''

  // --- Grab button / prompt ---
  const grab = el('button', 'grab-btn', `<span class="gico">${TOOL_ICON.hand}</span><span class="glbl outline">GRAB</span><span class="ghint outline">Click a brick or hold <kbd>E</kbd></span>`)
  grab.type = 'button'
  let grabHeld = false
  let tapped = false // one PLACE press, read once by the site
  let tossTapped = false // one TOSS press, read once by the site
  let mode = null
  let shownButton = ''
  const release = () => {
    grabHeld = false
    grab.classList.remove('held')
  }
  grab.addEventListener('pointerdown', (e) => {
    e.preventDefault()
    e.stopPropagation()
    grabHeld = true
    if (mode === 'place') tapped = true
    if (mode === 'toss') tossTapped = true
    grab.classList.add('held')
    try {
      grab.setPointerCapture(e.pointerId)
    } catch {
      // Not capturable: the up event still releases it.
    }
  })
  grab.addEventListener('pointerup', release)
  grab.addEventListener('pointercancel', release)
  grab.addEventListener('lostpointercapture', release)

  // --- DROP (Team Stack): Q, or the touch button next to GRAB ---
  const dropBtn = el('button', 'drop-btn', `<span class="dico">${PILE_ICON}</span><span class="dlbl outline">DROP <b>0</b></span><span class="dkey outline"><kbd>Q</kbd></span>`)
  dropBtn.type = 'button'
  const dropNum = dropBtn.querySelector('b')
  let dropTapped = false
  let shownDrop = -1
  dropBtn.addEventListener('pointerdown', (e) => {
    e.preventDefault()
    e.stopPropagation()
    dropTapped = true
    dropBtn.classList.remove('press')
    void dropBtn.offsetWidth
    dropBtn.classList.add('press')
  })

  // --- Pointer, exit countdown, end panel ---
  const pointer = el('div', 'guide-pointer', '<i></i>')
  const crosshair = el('div', 'crosshair')
  const exit = el('div', 'exit-count outline')
  let shownNext = ''
  let cdSpan = null
  let shownCd = ''
  const end = el('div', 'end-panel', `<button class="btn red" type="button" data-act="smash">SMASH IT!</button><button class="btn gold" type="button" data-act="again">BUILD AGAIN</button><button class="btn blue" type="button" data-act="hub">BACK TO HUB</button>`)
  const againBtn = end.querySelector('[data-act="again"]')
  const smashBtn = end.querySelector('[data-act="smash"]')
  end.addEventListener('pointerdown', (e) => e.stopPropagation())
  end.addEventListener('click', (e) => {
    const b = e.target.closest('[data-act]')
    if (!b) return
    sfx.click()
    if (b.dataset.act === 'again') onAgain()
    else if (b.dataset.act === 'smash') onSmash?.()
    else onHub()
  })

  // Stage banner ("WALL ROW 3/6" + its bonus), popped over the view for a moment.
  const banner = el('div', 'stage-banner', `<div class="sb-title outline"></div><div class="sb-sub outline"></div>`)
  const bannerTitle = banner.querySelector('.sb-title')
  const bannerSub = banner.querySelector('.sb-sub')
  let bannerTimer = 0

  // Timing ring over the slot (moved with transforms only), the grade that pops
  // on a press, and the combo badge under the crosshair.
  const ring = el('div', 'timing-ring', '<i class="tr-target"></i><i class="tr-shrink"></i>')
  const ringShrink = ring.querySelector('.tr-shrink')
  let ringOn = false
  let ringHot = false
  let ringBonus = false
  let ringPos = ''
  let ringScale = ''
  let aimOn = null
  let pointerOn = null
  let pointerT = ''
  const gradeWrap = el('div', 'grade-pop', '<span class="gp-txt outline"></span>')
  const gradeTxt = gradeWrap.querySelector('.gp-txt')
  let gradeTimer = 0
  const combo = el('div', 'combo-badge', '<span class="cb-num outline"></span><span class="cb-lbl outline">COMBO</span><span class="cb-mult outline"></span>')
  const comboNum = combo.querySelector('.cb-num')
  const comboMult = combo.querySelector('.cb-mult')
  let shownCombo = ''
  let comboTimer = 0

  // Big reward pop over the view as each brick lands: "GOLD x5!" (shiny kind),
  // "+12" with a coin, and an "x3" tag for the other multipliers (like the reference).
  const reward = el('div', 'reward-pop', `<div class="rp-name outline"></div><div class="rp-coins outline"><span class="rp-amt"></span>${ICON.coin}</div><div class="rp-extra outline"></div><div class="rp-tag outline"></div>`)
  const rpName = reward.querySelector('.rp-name')
  const rpAmt = reward.querySelector('.rp-amt')
  const rpExtra = reward.querySelector('.rp-extra')
  const rpTag = reward.querySelector('.rp-tag')
  let rewardTimer = 0
  let rewardSum = 0 // plain bricks laid in quick succession add up in one pop

  // Tutorial card (TUTORIAL in config): step n of N, what to do, a SKIP button.
  const tut = el('div', 'tut-card', `<div class="tut-head"><span class="tut-step outline"></span><span class="tut-dots"></span><button class="tut-skip" type="button">SKIP</button></div><div class="tut-title outline"></div><div class="tut-text"></div>`)
  const tutStep = tut.querySelector('.tut-step')
  const tutDots = tut.querySelector('.tut-dots')
  const tutTitle = tut.querySelector('.tut-title')
  const tutText = tut.querySelector('.tut-text')
  let shownTut = ''
  tut.addEventListener('pointerdown', (e) => e.stopPropagation())
  tut.querySelector('.tut-skip').addEventListener('click', () => {
    sfx.click()
    onTutorialSkip?.()
  })

  // Full-screen flash for shiny landings (gold / diamond / rainbow).
  const flash = el('div', 'screen-flash')
  // Letterbox bars for the finale camera, with the skip hint in the bottom one.
  const touchSkip = matchMedia('(pointer: coarse)').matches
  const barTop = el('div', 'letterbox top')
  const barBottom = el('div', 'letterbox bottom', `<span class="skip outline">${touchSkip ? 'TAP' : 'PRESS ANY KEY'} TO SKIP</span>`)

  root.append(flash, barTop, barBottom, crosshair, panel, hubBtn, carry, hotbar, grab, dropBtn, pointer, exit, banner, ring, gradeWrap, combo, reward, end, tut)

  const bump = (e) => {
    e.classList.remove('bump')
    void e.offsetWidth
    e.classList.add('bump')
  }

  let shownPct = ''
  let shownFill = ''
  let shownLaid = ''
  let shownCarry = ''
  let shownTimer = ''
  let shownObjective = ''
  let shownExit = ''

  return {
    get grabHeld() {
      return grabHeld
    },
    show() {
      root.classList.remove('hidden')
      end.classList.remove('on')
      markers.forEach((m) => m.classList.remove('hit'))
      shownPct = ''
      shownLaid = ''
    },
    hide() {
      root.classList.add('hidden')
      release()
    },
    setObjective(text, kind = '') {
      const key = text + kind
      if (key === shownObjective) return
      shownObjective = key
      objective.textContent = text
      objective.className = `objective outline ${kind}`
    },
    // The tutorial card: null hides it, else { n (0-based), total, title, text (HTML, from config), wait }.
    // `wait` = the step can't be done yet (text says what to do first).
    tutorial(s) {
      const key = s ? `${s.n}|${s.text}|${s.wait}` : ''
      if (key === shownTut) return
      const fresh = s && (!shownTut || shownTut.split('|')[0] !== String(s.n))
      shownTut = key
      tut.classList.toggle('on', !!s)
      if (!s) return
      tutStep.textContent = `TUTORIAL ${s.n + 1}/${s.total}`
      tutDots.innerHTML = Array.from({ length: s.total }, (_, i) => `<i class="${i < s.n ? 'done' : i === s.n ? 'now' : ''}"></i>`).join('')
      tutTitle.textContent = s.title
      tutText.innerHTML = s.text
      tut.classList.toggle('wait', !!s.wait)
      if (fresh) bump(tut)
    },
    // p = 0..1; laid / total = blocks down of the whole plan (shown next to the percent, so every
    // brick visibly counts even on a big house where one brick is a fraction of a percent).
    setProgress(p, laid = -1, total = 0) {
      // Under 10% one decimal (2 of 307 = 0.6%, not 0%); never 100% before the last block.
      const pct = p <= 0 ? '0' : p >= 1 ? '100' : p < 0.1 ? Math.max(0.1, Math.floor(p * 1000) / 10).toFixed(1) : String(Math.min(99, Math.floor(p * 100)))
      const w = p > 0 ? `max(10px, ${(p * 100).toFixed(1)}%)` : '0%' // the first brick shows in the bar
      if (w !== shownFill) fill.style.width = shownFill = w
      if (pct !== shownPct) {
        shownPct = pct
        pctEl.textContent = `${pct}%`
      }
      const l = laid >= 0 && total > 0 ? `${laid}/${total}` : ''
      if (l !== shownLaid) {
        shownLaid = l
        laidEl.textContent = l
      }
    },
    // Finale camera: letterbox bars in, the rest of the HUD (both layers) out.
    cinematic(on) {
      root.classList.toggle('cine', on)
      document.body.classList.toggle('cinematic', on)
    },
    // kind: 'gold' | 'diamond' | 'rainbow'
    // { kind 0-3, name ('GOLD x5!' or null), coins, extra (other multipliers), tag }
    reward({ kind = 0, name = null, coins = 0, extra = 1, tag = null }) {
      const big = kind > 0 || extra >= 2 || !!tag
      // A plain brick right after another plain one: count up the same pop.
      rewardSum = !big && reward.classList.contains('on') && !reward.dataset.big ? rewardSum + coins : coins
      rpName.textContent = name ?? ''
      rpAmt.textContent = `+${short(rewardSum)}`
      rpExtra.textContent = extra >= 1.5 ? `x${+extra.toFixed(1)}` : ''
      rpTag.textContent = tag ?? ''
      reward.dataset.kind = String(kind)
      reward.dataset.big = big ? '1' : ''
      reward.classList.remove('on')
      void reward.offsetWidth
      reward.classList.add('on')
      clearTimeout(rewardTimer)
      rewardTimer = setTimeout(() => reward.classList.remove('on'), big ? 1500 : 900)
    },
    flash(kind) {
      flash.className = 'screen-flash'
      void flash.offsetWidth
      flash.className = `screen-flash on ${kind}`
    },
    // The timing ring at screen point (x, y): k = 0 just started .. 1 on the
    // slot; hot = inside the PERFECT window.
    ring(x, y, visible, k = 0, hot = false, bonus = false) {
      const isBonus = bonus && visible
      if (isBonus !== ringBonus) ring.classList.toggle('bonus', (ringBonus = isBonus))
      if (visible !== ringOn) {
        ringOn = visible
        ring.classList.toggle('on', visible)
      }
      if (!visible) {
        if (ringHot) {
          ringHot = false
          ring.classList.remove('hot')
        }
        return
      }
      // Only write transforms that changed (a resting ring costs no style work).
      const pos = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px)`
      if (pos !== ringPos) ring.style.transform = ringPos = pos
      const sc = `scale(${(1 + (1 - Math.min(1, k)) * 2.2).toFixed(3)})`
      if (sc !== ringScale) ringShrink.style.transform = ringScale = sc
      if (hot !== ringHot) {
        ringHot = hot
        ring.classList.toggle('hot', hot)
      }
    },
    // PERFECT! / GOOD / OK popped above screen point (x, y). kind: perfect | good | ok
    grade(text, kind, x, y) {
      const W = window.innerWidth
      gradeWrap.style.left = `${Math.round(Math.min(W * 0.75, Math.max(W * 0.25, x)))}px` // clear of the side menus
      gradeWrap.style.top = `${Math.round(y)}px`
      gradeTxt.textContent = text
      gradeWrap.className = `grade-pop ${kind}`
      void gradeWrap.offsetWidth
      gradeWrap.classList.add('on')
      clearTimeout(gradeTimer)
      gradeTimer = setTimeout(() => gradeWrap.classList.remove('on'), 700)
    },
    // Combo badge: shown from 2 up; level 0-3 colours it (matches the flight trail).
    setCombo(n, mult = 1, level = 0) {
      const key = `${n}|${mult}|${level}`
      if (key === shownCombo) return
      const grew = n > (parseInt(shownCombo, 10) || 0)
      shownCombo = key
      if (n < 2) {
        combo.classList.remove('on')
        return
      }
      clearTimeout(comboTimer)
      combo.classList.remove('lost')
      combo.classList.add('on')
      combo.dataset.level = level
      comboNum.textContent = `x${n}`
      comboMult.textContent = mult > 1 ? `COINS x${mult}` : ''
      if (grew) bump(combo)
    },
    // The combo ended (from at least 2): the badge shakes and fades out.
    comboLost() {
      if (!combo.classList.contains('on')) return
      shownCombo = '0|1|0'
      combo.classList.add('lost')
      clearTimeout(comboTimer)
      comboTimer = setTimeout(() => combo.classList.remove('on', 'lost'), 600)
    },
    // A build stage done: big title with a check, sub line (the bonus) under it.
    stage(title, sub = '') {
      bannerTitle.textContent = `${title} \u2713`
      bannerSub.textContent = sub
      banner.classList.remove('on')
      void banner.offsetWidth
      banner.classList.add('on')
      clearTimeout(bannerTimer)
      bannerTimer = setTimeout(() => banner.classList.remove('on'), 1500)
    },
    milestone(i) {
      const m = markers[i]
      if (!m) return
      m.classList.add('hit')
      bump(m)
      bump(bar)
    },
    setCarry(n, cap) {
      const t = `${n}/${cap}`
      if (t === shownCarry) return
      shownCarry = t
      carryNum.textContent = t
      carry.classList.toggle('full', n >= cap)
      bump(carry)
    },
    setTimer(s) {
      const t = mmss(s)
      if (t === shownTimer) return
      shownTimer = t
      timer.textContent = t
    },
    // slots: [{ id, label, icon, key, trial, left, owned }]
    setHotbar(slots, selected) {
      const ids = slots.map((s) => `${s.id}:${s.trial ? 1 : 0}:${s.left ?? ''}`).join('|') + `#${selected}`
      if (ids === slotIds) return
      slotIds = ids
      hotbar.innerHTML = ''
      slots.forEach((s, i) => {
        const b = el(
          'button',
          `slot ${s.id === selected ? 'on' : ''} ${s.trial ? 'trial' : ''}`,
          `<span class="key outline">${i + 1}</span><span class="sico">${TOOL_ICON[s.id] ?? TOOL_ICON.hand}</span><span class="slbl outline">${s.trial ? (s.left != null ? `${s.left}s` : 'TRY') : s.label}</span>${s.trial && s.left == null ? '<span class="try-time outline">90s</span>' : ''}`,
        )
        b.type = 'button'
        b.title = s.trial ? `Try ${s.name} free` : s.name
        b.addEventListener('pointerdown', (e) => e.stopPropagation())
        b.addEventListener('click', () => onSlot(i))
        hotbar.append(b)
        if (s.id === selected) {
          cdSpan = el('span', 'cd outline')
          b.append(cdSpan)
        }
      })
      shownCd = ''
    },
    // The action button / prompt: 'grab' (by the pile), 'full', 'place' (at the
    // house, carrying) or null. hold = Hold to Place owned.
    setButton(next, hold = false) {
      const key = `${next}:${hold}`
      if (key === shownButton) return
      shownButton = key
      mode = next
      grab.classList.toggle('on', !!next)
      grab.classList.toggle('full', next === 'full')
      grab.classList.toggle('place', next === 'place')
      grab.classList.toggle('toss', next === 'toss')
      grab.querySelector('.glbl').textContent = next === 'place' ? 'PLACE' : next === 'toss' ? 'TOSS' : next === 'full' ? 'FULL' : 'GRAB'
      grab.querySelector('.ghint').innerHTML =
        next === 'place'
          ? hold ? 'Aim at a glowing spot and hold' : 'Aim at a glowing spot: click or <kbd>E</kbd>'
          : next === 'toss' ? 'Aim at the house: <kbd>T</kbd> or right-click' : 'Click a brick or hold <kbd>E</kbd>'
      if (!next) release()
    },
    takeTap() {
      const t = tapped
      tapped = false
      return t
    },
    takeToss() {
      const t = tossTapped
      tossTapped = false
      return t
    },
    // DROP shows how many plain bricks you would unload (0 hides it).
    setDrop(n) {
      if (n === shownDrop) return
      if (n > 0 && shownDrop <= 0) {
        dropBtn.classList.remove('on')
        void dropBtn.offsetWidth
      }
      shownDrop = n
      dropBtn.classList.toggle('on', n > 0)
      if (n > 0) dropNum.textContent = n
    },
    takeDrop() {
      const t = dropTapped
      dropTapped = false
      return t
    },
    // Seconds until the next placement, shown on the selected tool slot.
    setCooldown(s) {
      if (!cdSpan) return
      const t = s > 0.005 ? s.toFixed(2) : ''
      if (t === shownCd) return
      shownCd = t
      cdSpan.textContent = t
      cdSpan.parentElement.classList.toggle('cooling', !!t)
    },
    // The NEXT goal: { kind: 'hold' | 'tool', name, rest, price, key } or null
    // (everything bought). have = Coins now. A full bar glows and is clickable.
    setNext(goal, have = 0) {
      const t = goal ? `${goal.kind}|${goal.name}|${goal.price}|${goal.key ?? ''}|${Math.min(have, goal.price)}` : ''
      if (t === shownNext) return
      shownNext = t
      nextKind = goal?.kind ?? null
      next.classList.toggle('on', !!goal)
      if (!goal) return
      const ready = have >= goal.price
      nextTitle.innerHTML = goal.rest
        ? `<span class="y">${goal.name}</span> ${goal.rest}`
        : `NEXT: <span class="y">${goal.name}</span>`
      nextFill.style.width = `${Math.min(1, have / goal.price) * 100}%`
      nextTxt.textContent = `${short(Math.min(have, goal.price))} / ${short(goal.price)}`
      nextKey.textContent = goal.key ?? ''
      nextKey.classList.toggle('on', !!goal.key)
      const wasReady = nextBtn.classList.contains('ready')
      nextBtn.classList.toggle('ready', ready)
      nextBtn.title = ready ? (goal.kind === 'hold' ? `Buy ${goal.name}` : 'Open the Tool Shop') : `${short(goal.price - have)} more coins`
      if (ready && !wasReady) bump(nextBtn)
    },
    // Crosshair lights up while it rests on a brick you can grab.
    setAim(on) {
      if (on !== aimOn) crosshair.classList.toggle('on', (aimOn = on))
    },
    pointer(x, y, visible, angle = 0) {
      if (visible !== pointerOn) pointer.classList.toggle('on', (pointerOn = visible))
      if (!visible) return
      const t = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px) rotate(${angle.toFixed(3)}rad)`
      if (t !== pointerT) pointer.style.transform = pointerT = t
    },
    exitCountdown(text) {
      const t = text ?? ''
      if (t === shownExit) return
      shownExit = t
      exit.textContent = t
      exit.classList.toggle('on', !!t)
    },
    // mode 'built': SMASH IT! / BUILD AGAIN / HUB; 'smashed': REBUILD (+bonus) / HUB.
    showEnd(on, mode = 'built', bonusPct = 0) {
      end.classList.toggle('on', on)
      if (!on) return
      smashBtn.style.display = mode === 'built' ? '' : 'none'
      againBtn.textContent = mode === 'smashed' ? `REBUILD +${bonusPct}%` : 'BUILD AGAIN'
    },
  }
}
