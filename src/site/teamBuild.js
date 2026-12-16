import { Color, Quaternion, Vector3 } from 'three'
import { LOBBY } from '../config.js'
import { net, onNet, send } from '../net.js'
import { SPECIALS } from './kit.js'
import './team.css'

// A team's shared build: the glue between the server's site (net.room.state.sites[teamId],
// backend site.ts) and this client's house (site/house.js). The server owns who laid which piece
// and who may lay which: each open layer is split into one run per member and the next layer
// opens only once the whole team is done with this one. Here:
//  - the plan's shape goes up once (`sitePlan`; its layer ends double as the gate steps),
//  - the open layer's ownership drives the house (your pieces aimable and yellow, teammates' in
//    their colour), and `waiting` says whose pieces hold the layer up,
//  - your lays go up as you make them (`sent`, optimistic); everyone else's arrive in the
//    `laid` list and fly in from where that teammate stands,
//  - a refused lay (a race for the same piece) resyncs the house from the server's list; a lay the
//    server could not take because this player's connection dropped is kept and sent again once
//    `siteRejoin` gives the slot back (a new session after a lost connection),
//  - smash / rebuild / the finished house's payout come from the server for the whole team,
//  - a strip at the top shows each member's colour, name and bricks laid.
// Solo offline builds never create one of these.

const SHARED = 255 // backend SITE_SHARED
const NOBODY = 254 // backend SITE_NOBODY
const IDENT = new Quaternion()
const BRICK = new Vector3(0.5, 0.21, 0.27)
const colors = LOBBY.teamColors.map((c) => new Color(c))
const nobody = new Color('#8a93a8')
const esc = (t) => String(t).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`)

// { house, ui, onSmash(), onRebuild() }: the site's local smash / fresh build, run when the server
// says the team's house came down / starts over.
export function createTeamBuild({ house, ui, onSmash, onRebuild }) {
  let teamId = ''
  let planSent = false
  let seen = 0 // entries of site.laid already applied here
  let ownersKey = ''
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
  const from = new Vector3()

  const strip = document.createElement('div')
  strip.className = 'team-strip hidden'
  document.body.appendChild(strip)

  const site = () => (teamId ? net.room?.state?.sites?.get(teamId) ?? null : null)
  const mySlot = (s) => (s ? s.crew.indexOf(net.sessionId) : -1)
  const layerStart = (s) => (s.stage === 0 ? 0 : s.stageEnds[s.stage - 1])

  // Who owns piece `id` (crew slot, SHARED, NOBODY), or -1 outside the open layer.
  function ownerOf(s, id) {
    if (!s || s.phase !== 'building' || s.stage >= s.stageEnds.length) return -1
    const start = layerStart(s)
    return id >= start && id < s.stageEnds[s.stage] ? s.owners[id - start] ?? -1 : -1
  }
  const team = {
    // Outside the open layer nothing is gated here (the house only opens one layer anyway).
    mine(id) {
      const s = site()
      const o = ownerOf(s, id)
      return o === -1 || o === SHARED || o === mySlot(s)
    },
    tint(id) {
      const o = ownerOf(site(), id)
      return o === NOBODY ? nobody : o >= 0 && o < colors.length ? colors[o] : null
    },
  }

  // Rebuilds the house from the server's list (a refused lay, or catching up). Never from nothing:
  // without this player's site (a dropped connection) the house stays as it is.
  function resync() {
    const s = site()
    if (!s || mySlot(s) < 0) return
    house.reset()
    if (s && s.laid.length) house.fastForward([...s.laid])
    seen = s ? s.laid.length : 0
    ownersKey = ''
    house.refreshTeam()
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
      resend.length = 0 // the server's list is the truth now
      sentKinds.clear()
      resync()
      if (reason === 'owner' || reason === 'laid') ui.toast('A teammate took that spot!', 'bad')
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
      house.setTeam(null)
      strip.classList.add('hidden')
      ui.toast('Your team build ended while you were away. Finish the house solo!', 'bad')
    }),
    onNet('siteComplete', (m) => {
      if (teamId) result = m ?? null
    }),
    onNet('afkWarn', (m) => {
      if (teamId) ui.toast(`Still there? Grab or lay a brick in ${m?.seconds ?? 45}s or your bricks go to your team!`, 'bad')
    }),
    onNet('afkDropped', () => {
      if (teamId) ui.toast('Your bricks went to your team. Keep building to join the next row!', 'bad')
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
      ownersKey = ''
      stripKey = ''
      rebuilds = 0
      phase = ''
      result = null
      resend.length = 0
      sentKinds.clear()
      rejoinAt = 0
      house.setTeam(teamId ? team : null)
      strip.classList.toggle('hidden', !teamId)
    },
    // Leaving the site (or the build ends): the server hands your open pieces to the others.
    end() {
      if (!teamId) return
      send('siteLeave', {})
      teamId = ''
      resend.length = 0
      house.setTeam(null)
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
    smash: () => send('smash', {}),
    rebuild: () => send('rebuild', {}),
    // Names of the teammates whose open pieces hold the layer up ([] = none, or not a team).
    waiting() {
      const s = site()
      if (!s || s.phase !== 'building') return []
      const me = mySlot(s)
      const slots = new Set()
      for (let i = house.launched; i < house.layerOpenEnd; i++) {
        const o = ownerOf(s, house.idAt(i))
        if (o >= 0 && o !== me && o !== SHARED && o !== NOBODY) slots.add(o)
      }
      return [...slots].map((o) => s.names[o] || 'a teammate')
    },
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
      // Ownership changed (a new layer, a teammate left or idled): repaint the hologram.
      const key = `${s.stage}|${s.owners.join(',')}`
      if (key !== ownersKey) {
        ownersKey = key
        house.refreshTeam()
      }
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
