import './lobby.css'
import { LOBBY, SITE_HOUSES } from '../config.js'
import { profile } from '../save.js'
import { sfx } from '../audio.js'
import * as bloxity from '../bloxity.js'
import { paintHousePicture } from '../hub/paint.js'
import { ICON } from './icons.js'

// The New Game window: opens while you are in a team on a build pad (hub/pads.js drives it from
// the server lobby). Laid out like the reference: a REWARD panel (what finishing pays at the picked
// difficulty), the NEW GAME panel (the house, Friends only, difficulty, team size, status + bar)
// and a SAVES panel (coming soon), with LEAVE under them. The host picks; picking a team size
// sends the mode (onConfig) and opens the pad for others; a difficulty or size change after that
// is sent straight away. Members see the same window read-only. Difficulty only ever costs Wins
// to unlock, never premium currency. Phones show only the NEW GAME panel.
//
// state = { house, chapter, isHost, phase, difficulty, size, max, friendsOnly,
//           members: [{ id, name, pfp, me }], startsAt, now }   (null = closed)

const esc = (t) => String(t).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`)
const fmt = (n) => Math.round(n).toLocaleString('en-US')
const coin = `<span class="mini">${ICON.coin}</span>`
const trophy = `<span class="mini">${ICON.trophy}</span>`

// A blocky default head for players without a profile picture.
const HEAD = `<svg viewBox="0 0 64 64"><rect x="10" y="12" width="44" height="44" rx="12" fill="#ffd23a" stroke="#10203a" stroke-width="4"/><rect x="10" y="10" width="44" height="14" rx="7" fill="#7a4a26" stroke="#10203a" stroke-width="4"/><rect x="21" y="31" width="6" height="8" rx="2" fill="#10203a"/><rect x="37" y="31" width="6" height="8" rx="2" fill="#10203a"/><path d="M25 45q7 6 14 0" fill="none" stroke="#10203a" stroke-width="4" stroke-linecap="round"/></svg>`

function el(tag, cls, html = '') {
  const e = document.createElement(tag)
  if (cls) e.className = cls
  e.innerHTML = html
  return e
}

export function createLobbyPanel({ onConfig, onLeave, toast = () => {} }) {
  const root = el('div', 'hud lobby-ui hidden')
  root.innerHTML = `
    <div class="lobby-row">
      <section class="lp side lp-reward"><header class="lp-head red"><h2 class="outline">REWARD</h2></header><div class="lp-body"></div></section>
      <section class="lp main"><header class="lp-head orange"><h2 class="outline">NEW GAME</h2></header>
        <div class="lp-body">
          <div class="lp-pic"><canvas width="476" height="230"></canvas><div class="lp-chapter outline"></div><div class="lp-title outline"></div></div>
          <div class="lp-controls"></div>
          <div class="lp-status outline"></div>
          <div class="lp-bar"><i></i></div>
        </div>
      </section>
      <section class="lp side lp-saves"><header class="lp-head blue"><h2 class="outline">SAVES</h2></header>
        <div class="lp-body"><div class="lp-save outline">EMPTY</div><div class="lp-save outline">EMPTY</div><p class="lp-note">Saving a half-built house is coming soon</p></div>
      </section>
    </div>
    <button class="lp-leave outline" type="button" data-act="leave">LEAVE</button>`
  document.body.appendChild(root)

  const pic = root.querySelector('.lp-pic canvas')
  const chapterEl = root.querySelector('.lp-chapter')
  const titleEl = root.querySelector('.lp-title')
  const controls = root.querySelector('.lp-controls')
  const statusEl = root.querySelector('.lp-status')
  const barEl = root.querySelector('.lp-bar > i')
  const rewardBody = root.querySelector('.lp-reward .lp-body')

  let state = null
  let key = ''
  let shownBar = ''
  let picFor = ''
  let draft = { difficulty: 'normal' } // the host's pick before the mode is sent

  const diffOf = (id) => LOBBY.difficulties.find((d) => d.id === id) ?? LOBBY.difficulties[0]
  const shownDifficulty = () => (state.isHost && state.phase === 'configuring' ? draft.difficulty : state.difficulty)
  const canEdit = () => state?.isHost

  function headHtml(m) {
    return m?.pfp ? `<span class="head"><img src="${esc(m.pfp)}" alt="" referrerpolicy="no-referrer" draggable="false"></span>` : `<span class="head">${HEAD}</span>`
  }

  function render() {
    const s = state
    const open = s.phase === 'open'
    const shown = shownDifficulty()
    const me = s.members.find((m) => m.me) ?? s.members[0]
    // Difficulty pills.
    const diffs = LOBBY.difficulties
      .map((d) => {
        const locked = profile.wins < d.needWins
        const on = d.id === shown
        const mult = d.mult === 1 ? '' : `<span>${d.mult}x${coin}</span>`
        return `<button class="lp-diff ${d.id} ${on ? 'on' : ''} ${locked ? 'locked' : ''}" type="button" data-act="diff" data-arg="${d.id}" ${canEdit() ? '' : 'disabled'}>
          <span class="outline"><span>${d.label}</span>${mult}</span>${locked ? `<small>${ICON.lock}${d.needWins} Wins</small>` : ''}</button>`
      })
      .join('')
    // Team sizes: each card shows its seats. The picked one fills with the team's heads.
    const modes = LOBBY.modes
      .map((mode) => {
        const picked = open && mode.size === s.size
        const tooBig = mode.size > s.max
        const tooSmall = open && mode.size < s.members.length
        const disabled = !canEdit() || tooBig || tooSmall
        let seats = ''
        for (let i = 0; i < mode.size; i++) {
          const m = picked ? s.members[i] : i === 0 ? me : null
          seats += m ? headHtml(m) : '<span class="head plus">+</span>'
        }
        return `<button class="lp-mode ${picked ? 'on' : ''} ${tooBig ? 'locked' : ''}" type="button" data-act="mode" data-arg="${mode.size}" ${disabled ? 'disabled' : ''}>
          <span class="seats n${mode.size}">${seats}</span><span class="outline">${mode.label}</span>${tooBig ? `<small>${ICON.lock}max ${s.max}</small>` : ''}</button>`
      })
      .join('')
    const names = open ? `<div class="lp-names">${s.members.map((m, i) => `<span class="${m.me ? 'me' : ''}">${i === 0 ? '\u{1F451} ' : ''}${esc(m.name)}</span>`).join('')}</div>` : ''
    controls.innerHTML = `
      <div class="lp-toggle"><span class="outline">Friends only</span>${bloxity.authState.user ? '' : '<span class="soon">SIGN IN</span>'}<button class="switch ${(canEdit() ? draft.friendsOnly ?? s.friendsOnly : s.friendsOnly) ? 'on' : ''}" type="button" data-act="friends" ${canEdit() && bloxity.authState.user ? '' : 'disabled'} aria-label="Friends only"><i></i></button></div>
      <div class="lp-diffs">${diffs}</div>
      <div class="lp-modes">${modes}</div>${names}`
    // Reward at the shown difficulty (site/index.js pays the same).
    const spec = SITE_HOUSES[s.house.id]
    const mult = diffOf(shown).mult
    rewardBody.innerHTML = `<div class="lp-goal outline">FINISH ${esc(s.house.name)}</div>
      <div class="lp-prize outline">${trophy}+${fmt(Math.max(1, Math.round((spec?.wins ?? 1) * mult)))} WINS</div>
      <div class="lp-prize outline">${coin}+${fmt((spec?.coins ?? 0) * mult)}</div>
      <div class="lp-prize small outline">+ A FREE BRICK EGG</div>
      <div class="lp-mult outline">${diffOf(shown).label} x${mult}</div>`
    // House picture (only when the house changes).
    if (picFor !== s.house.id) {
      picFor = s.house.id
      const ctx = pic.getContext('2d')
      ctx.clearRect(0, 0, pic.width, pic.height)
      paintHousePicture(ctx, s.house, 0, 0, pic.width, pic.height)
    }
    chapterEl.textContent = `CHAPTER ${s.chapter}`
    titleEl.textContent = s.house.name
  }

  // The countdown text and bar move every frame without re-rendering the controls.
  function tick() {
    const s = state
    const sec = Math.max(0, Math.ceil((s.startsAt - s.now) / 1000))
    let text
    let frac
    if (s.phase !== 'open') {
      text = s.isHost ? `PICK A MODE TO START (${sec})` : 'WAITING FOR THE HOST...'
      frac = sec / LOBBY.pickSeconds
    } else {
      const full = s.members.length >= s.size
      text = `${full ? 'TEAM FULL! ' : `${s.members.length}/${s.size} BUILDERS - `}STARTING IN ${sec}`
      frac = sec / LOBBY.startSeconds
    }
    if (statusEl.textContent !== text) statusEl.textContent = text
    const w = `${(Math.max(0, Math.min(1, frac)) * 100).toFixed(1)}%`
    if (w !== shownBar) barEl.style.width = shownBar = w
  }

  function send(cfg) {
    onConfig({ difficulty: shownDifficulty(), size: state.size, friendsOnly: draft.friendsOnly ?? state.friendsOnly, ...cfg })
  }

  root.addEventListener('click', (e) => {
    const b = e.target.closest('[data-act]')
    if (!b || !state || b.disabled) return
    const act = b.dataset.act
    if (act === 'leave') {
      sfx.click()
      onLeave()
      return
    }
    if (!canEdit()) return
    if (act === 'friends') {
      sfx.click()
      draft.friendsOnly = !(draft.friendsOnly ?? state.friendsOnly)
      if (state.phase !== 'configuring') send({})
      key = ''
      return
    }
    if (act === 'diff') {
      const d = diffOf(b.dataset.arg)
      if (profile.wins < d.needWins) {
        sfx.error()
        toast(`${d.label} needs ${d.needWins} Wins`, 'bad')
        return
      }
      sfx.click()
      draft.difficulty = d.id
      if (state.phase === 'open') send({ difficulty: d.id })
      else {
        key = '' // repaint with the new pick
        update(state)
      }
    } else if (act === 'mode') {
      sfx.click()
      send({ size: Number(b.dataset.arg) })
    }
  })
  for (const b of ['pointerdown', 'wheel']) root.addEventListener(b, (e) => e.stopPropagation())

  // Called every frame by pads.js with the lobby state, or null to close.
  function update(next) {
    if (!next) {
      if (state) {
        state = null
        key = ''
        root.classList.add('hidden')
        document.body.classList.remove('lobby-open')
      }
      return
    }
    if (!state) {
      root.classList.remove('hidden')
      document.body.classList.add('lobby-open') // hides the hub's PLAY button under it
      if (document.pointerLockElement) document.exitPointerLock?.()
      draft = { difficulty: 'normal' }
      sfx.open()
    }
    state = next
    const k = JSON.stringify([next.house.id, next.isHost, next.phase, next.difficulty, next.size, next.friendsOnly, next.members, draft.difficulty, draft.friendsOnly, profile.wins, bloxity.authState.user?._id])
    if (k !== key) {
      key = k
      render()
    }
    tick()
  }

  return {
    update,
    get open() {
      return !!state
    },
  }
}
