import { Color, Quaternion, Vector3 } from 'three'
import { LOBBY } from '../config.js'
import { net, onNet, send } from '../net.js'
import { SPECIALS } from './kit.js'
import './team.css'

// A team's shared build: the glue between the server's site (net.room.state.sites[teamId],
// backend site.ts) and this client's house (site/house.js). The server owns who laid which piece:
// anyone may lay any open piece of the layer (first come, first served), and the next layer opens
// only once the whole layer is down. Here:
//  - the plan's shape goes up once (`sitePlan`; its layer ends double as the gate steps),
//  - your lays go up as you make them (`sent`, optimistic); everyone else's arrive in the
//    `laid` list and fly in from where that teammate stands,
//  - each member's aim (`siteAim`, the open piece they point at or head for) is shared: teammates'
//    hologram blocks take their colour and your own guide skips them (`claimed`),
//  - a lay refused because a teammate laid the same piece first changes nothing here (that piece is
//    down either way) and just says so; any other refused lay resyncs the house; a lay the
//    server could not take because this player's connection dropped is kept and sent again once
//    `siteRejoin` gives the slot back (a new session after a lost connection),
//  - smash / rebuild / the finished house's payout come from the server for the whole team,
//  - a strip at the top shows each member's colour, name and bricks laid.
// Solo offline builds never create one of these.

const IDENT = new Quaternion()
const BRICK = new Vector3(0.5, 0.21, 0.27)
const esc = (t) => String(t).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`)

// { house, ui, onSmash(), onRebuild() }: the site's local smash / fresh build, run when the server
// says the team's house came down / starts over.
export function createTeamBuild({ house, ui, onSmash, onRebuild }) {
  let teamId = ''
  let planSent = false
  let seen = 0 // entries of site.laid already applied here
  let rebuilds = 0
  let phase = ''
  let busyAt = 0
  let stripAt = 0
  let stripKey = ''
  let result = null // the server's `siteComplete` for this build
  const resend = [] // [{ id, kind }] lays to send again once this session is back in the team
  let resendAt = 0
  let rejoinAt = 0 // performance.now() of the last siteRejoin ask (0 = none pending)
  let lostToast = 0
  let raceToast = 0
  // Aims: the last one sent / wanted (piece ids, -1 = none), and teammates' as piece id -> colour.
  let aimSent = -1
  let aimWant = -1
  let aimAt = 0
  let claimKey = ''
  const claimed = new Set() // teammates' aimed piece ids (your guide skips these)
  const from = new Vector3()

  const strip = document.createElement('div')
  strip.className = 'team-strip hidden'
  document.body.appendChild(strip)

  const site = () => (teamId ? net.room?.state?.sites?.get(teamId) ?? null : null)
  const mySlot = (s) => (s ? s.crew.indexOf(net.sessionId) : -1)

  // Rebuilds the house from the server's list (a refused lay, or catching up). Never from nothing:
  // without this player's site (a dropped connection) the house stays as it is.
  function resync() {
    const s = site()
    if (!s || mySlot(s) < 0) return
    house.reset()
    if (s && s.laid.length) house.fastForward([...s.laid])
    seen = s ? s.laid.length : 0
  }

  // Where a teammate's brick flies in from: their hands (roster pose), else above the house.
  function handsOf(sessionId) {
    const p = net.players?.get(sessionId)
    if (p) return from.set(p.x, p.y + 1.3, p.z)
    return from.copy(house.center).setY(house.topY + 2)
  }

  // New entries in the server's laid list: teammates' bricks fly in; yours are already flying
  // (unless this client missed them: then they are put down at once).
  function applyLaid(s) {
    const me = mySlot(s)
    while (seen < s.laid.length) {
      const id = s.laid[seen]
      const by = s.laidBy[seen]
      const kind = s.kinds[seen] ?? 0
      seen++
      if (house.indexOf(id) < house.launched) continue // already laid here (your own lay)
      if (by === me) {
        house.fastForward([id])
        continue
      }
      const special = SPECIALS[kind]
      const ok = house.launchRemote(id, handsOf(s.crew[by]), IDENT, BRICK, special ? kind : 0, special ? new Color(special.color) : null)
      if (!ok) house.fastForward([id])
    }
  }

  // Teammates' aims onto the hologram (only present members, only while building).
  function paintClaims(s) {
    const me = mySlot(s)
    const aims = s.phase === 'building' && s.aims ? s.aims : []
    let key = ''
    for (let i = 0; i < aims.length; i++) if (i !== me && s.crew[i] && aims[i] >= 0) key += `${i}:${aims[i]},`
    if (key === claimKey) return
    claimKey = key
    claimed.clear()
    const colors = new Map()
    for (let i = 0; i < aims.length; i++) {
      if (i === me || !s.crew[i] || aims[i] < 0) continue
      claimed.add(aims[i])
      colors.set(aims[i], LOBBY.teamColors[i % LOBBY.teamColors.length])
    }
    house.setClaims(colors)
  }

  function paintStrip(s) {
    const me = mySlot(s)
    const key = JSON.stringify([s.names, s.crew, s.afk, s.counts, me])
    if (key === stripKey) return
    stripKey = key
    strip.innerHTML = s.names
      .map((name, i) => {
        const gone = !s.crew[i]
        const cls = `${i === me ? 'me' : ''} ${gone ? 'gone' : ''} ${s.afk[i] ? 'afk' : ''}`
        return `<span class="tm ${cls}" style="--c:${LOBBY.teamColors[i % LOBBY.teamColors.length]}"><i></i><b>${esc(name)}</b><em>${s.counts[i] ?? 0}</em>${gone ? '<small>LEFT</small>' : s.afk[i] ? '<small>AFK</small>' : ''}</span>`
      })
      .join('')
  }

  const offs = [
    onNet('layDenied', (m) => {
      if (!teamId) return
      const reason = m?.reason
      // Not (yet) in the team on this session, or too fast: keep the brick and send it again.
      if (reason === 'member' || reason === 'fast') {
        if (Number.isInteger(m?.id) && !resend.some((r) => r.id === m.id)) resend.push({ id: m.id, kind: sentKinds.get(m.id)?.kind ?? 0 })
        if (reason === 'member') rejoin()
        return
      }
      // A teammate laid the same piece first: it is down here too (yours landed there), so the
      // house already matches the server. Nothing to undo; the guide moves on to a free spot.
      if (reason === 'laid') {
        sentKinds.delete(m?.id)
        const now = performance.now()
        if (now - raceToast > 6000) {
          raceToast = now
          ui.toast('Teammate got that spot too. Plenty more glowing spots!')
        }
        return
      }
      resend.length = 0 // the server's list is the truth now
      sentKinds.clear()
      resync()
    }),
    // Back on the server on a new session (the old one was lost): take the team slot back.
    onNet('connection', (on) => {
      if (on && teamId) rejoin(true)
    }),
    onNet('siteDenied', (m) => {
      if (!teamId || m?.reason !== 'gone') return
      // Nothing to go back to: the house stays and is finished solo.
      rejoinAt = 0
      resend.length = 0
      teamId = ''
      strip.classList.add('hidden')
      ui.toast('Your team build ended while you were away. Finish the house solo!', 'bad')
    }),
    onNet('siteComplete', (m) => {
      if (teamId) result = m ?? null
    }),
    onNet('afkWarn', (m) => {
      if (teamId) ui.toast(`Still there? Grab or lay a brick in ${m?.seconds ?? 45}s or you'll show as AFK!`, 'bad')
    }),
    onNet('afkDropped', () => {
      if (teamId) ui.toast("You're AFK. Grab or lay a brick to get back to work!", 'bad')
    }),
  ]
  void offs

  // Asks the server for this player's team slot (at most every 3 s).
  // Your lays the server hasn't confirmed yet: piece id -> { kind, at (performance.now() sent) }.
  // One unconfirmed for a few seconds was lost on the way (a dropped connection) and goes again.
  const sentKinds = new Map()
  let checkAt = 0
  function rejoin(force = false) {
    const now = performance.now()
    if (!force && rejoinAt && now - rejoinAt < 3000) return
    rejoinAt = now
    send('siteRejoin', { teamId })
    if (now - lostToast > 8000) {
      lostToast = now
      ui.toast('Reconnecting to your team...', 'bad')
    }
  }

  return {
    get active() {
      return !!teamId
    },
    // The finished house's payout ({ full, share, laid, total }) once the server sent it.
    get result() {
      return result
    },
    // Bricks on the team's Team Stack pallet (the server's count).
    get stack() {
      return site()?.stack ?? 0
    },
    // Called right after house.build() for a team (start = the server's `startGame`).
    begin(start) {
      teamId = start?.teamId ?? ''
      planSent = false
      seen = 0
      stripKey = ''
      rebuilds = 0
      phase = ''
      result = null
      resend.length = 0
      sentKinds.clear()
      rejoinAt = 0
      aimSent = aimWant = -1
      claimKey = ''
      claimed.clear()
      strip.classList.toggle('hidden', !teamId)
    },
    // Leaving the site (or the build ends).
    end() {
      if (!teamId) return
      send('siteLeave', {})
      teamId = ''
      resend.length = 0
      claimed.clear()
      house.setClaims(new Map())
      strip.classList.add('hidden')
    },
    // After the site's own fresh start (house.reset): back in step with the server's list.
    restarted() {
      if (!teamId) return
      result = null
      resend.length = 0
      sentKinds.clear()
      resync()
    },
    // Your lay of piece `id` (already launched here); kind 0 plain .. 3 rainbow.
    sent(id, kind = 0) {
      if (!teamId) return
      sentKinds.set(id, { kind, at: performance.now() })
      if (resend.length || !net.connected) resend.push({ id, kind }) // keep the order: earlier ones go first
      else send('lay', { id, kind })
    },
    // You are working (grabbing bricks): keeps the idle check off.
    busy() {
      if (!teamId) return
      const now = performance.now()
      if (now - busyAt < LOBBY.busyEvery * 1000) return
      busyAt = now
      send('siteBusy', {})
    },
    // The open piece you are aiming at / heading for (plan id, -1 = none). Sent when it changes,
    // at most every 120 ms (the latest one always goes out).
    aim(id) {
      if (teamId) aimWant = id
    },
    // Teammates' aimed piece ids (Set): skip them when picking your own target.
    get claimed() {
      return claimed
    },
    smash: () => send('smash', {}),
    rebuild: () => send('rebuild', {}),
    update(dt) {
      const s = site()
      if (!teamId) return
      if (!s || mySlot(s) < 0) {
        // This session isn't in the team (a dropped connection): ask for the slot back.
        if (s || net.connected) rejoin()
        return
      }
      rejoinAt = 0
      // Lays the server missed while this player was away: one at a time (its per-member lay limit).
      if (resend.length && s.phase === 'building' && performance.now() - resendAt > 40) {
        resendAt = performance.now()
        const r = resend.shift()
        if (!s.laid.includes(r.id)) {
          send('lay', r)
          const p = sentKinds.get(r.id)
          if (p) p.at = performance.now()
        }
      }
      // Confirmed lays drop out; one still missing after 4 s goes again.
      const now = performance.now()
      if (sentKinds.size && now - checkAt > 1000) {
        checkAt = now
        for (const [id, p] of sentKinds) {
          if (s.laid.includes(id)) sentKinds.delete(id)
          else if (now - p.at > 4000 && !resend.some((r) => r.id === id)) {
            p.at = now
            resend.push({ id, kind: p.kind })
          }
        }
      }
      // The plan's shape, once (the first member's starts the build; layers are the gate steps).
      if (!planSent) {
        const shape = house.planShape()
        if (shape) {
          planSent = true
          send('sitePlan', { pieces: shape.pieces, layers: shape.layers, stages: shape.layers })
        }
      }
      if (s.phase === 'building' || s.phase === 'done') applyLaid(s)
      if (aimWant !== aimSent && net.connected && now - aimAt > 120) {
        aimAt = now
        aimSent = aimWant
        send('siteAim', { id: aimSent })
      }
      paintClaims(s)
      // The team's house came down / starts over.
      if (s.phase !== phase) {
        const was = phase
        phase = s.phase
        if (phase === 'smashed' && was) onSmash()
      }
      if (s.rebuilds !== rebuilds) {
        rebuilds = s.rebuilds
        onRebuild()
      }
      stripAt -= dt
      if (stripAt <= 0) {
        stripAt = 0.25
        paintStrip(s)
      }
    },
  }
}
