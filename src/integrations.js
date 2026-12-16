// Ties the game to the Bloxity features in bloxity.js: ad breaks and ad screens, leaderboards,
// stats, game events, badges, chat bubbles, emotes, walks and who is in the room. Everything here
// does nothing without the SDK.
import * as THREE from 'three'
import { setAdMute, setVolumes, sfx } from './audio.js'
import * as bloxity from './bloxity.js'
import { net, onNet, send } from './net.js'
import { eventMult, profile, subscribe } from './save.js'

const SYNC_EVERY = 20 // s between stats uploads
const SLOW_EVERY = 0.5 // s between roster / screen checks

export function createIntegrations({ ui, playerGroup, remotes, getAnimator, onPause }) {
  // --- Ad breaks: freeze and mute ----------------------------------------------
  let paused = false
  bloxity.onAdBreak((on) => {
    paused = on
    setAdMute(on)
    bloxity.gameplay(!on)
    if (on) onPause()
  })

  // --- Settings ---------------------------------------------------------------
  const fps = document.createElement('div')
  fps.style.cssText = 'position:fixed;right:max(8px,env(safe-area-inset-right));bottom:max(2px,env(safe-area-inset-bottom));font:600 12px Fredoka,sans-serif;color:#fff;text-shadow:0 1px 2px #000;pointer-events:none;z-index:40'
  document.body.append(fps)
  const applySettings = () => {
    const s = bloxity.settings
    setVolumes(s.master_volume, s.music_volume)
    fps.hidden = !s.show_fps
    document.documentElement.style.setProperty('--ui-alpha', s.background_transparency)
  }
  bloxity.onSetting(applySettings)
  applySettings()

  // --- Stats + leaderboards -----------------------------------------------------
  // The server checks these against its own clock and reports them to Bloxity (backend referee.ts).
  function upload() {
    if (!bloxity.authState.user) return
    send('stats', { bricks_laid: profile.bricksLaid, wins: profile.wins, pets_hatched: profile.hatched })
  }
  // A finished house (Wins) or a hatch goes up at once; the rest on the timer.
  let soon = 0
  subscribe((_, what) => {
    if (what?.type === 'wins' || what?.type === 'pet') soon = 1
  })

  // --- Game events + badges ---------------------------------------------------
  onNet('events', (m) => {
    eventMult.coins = Number(m?.knobs?.coins_mult) || 1
    eventMult.wins = Number(m?.knobs?.wins_mult) || 1
  })
  let announced = ''
  bloxity.onEvents((events) => {
    const names = events.map((e) => `${e.emoji ?? ''} ${e.name}`).join(', ')
    if (names && names !== announced) ui.toast(`EVENT LIVE: ${names}`, 'gold')
    announced = names
  })
  bloxity.onBadge(() => sfx.pop())

  // --- Chat, emotes, walks ----------------------------------------------------
  bloxity.onChat((m) => {
    const target = m?.isLocalPlayer ? playerGroup : remotes.rootOf(m?.userId)
    if (target) bloxity.chatBubble(THREE, target, m)
  })

  let emoteId = ''
  let emote = null
  async function playEmote(id) {
    emoteId = id
    emote = null
    send('emote', { id })
    const clip = id ? await bloxity.emoteClip(id) : null
    if (emoteId === id) emote = clip
  }
  bloxity.onEmote(playEmote)

  // The local walk is re-read when the outfit changes.
  let walkKey = null
  let walk = null
  async function refreshWalk() {
    const id = bloxity.authState.user ? bloxity.getEquippedAvatar()?.walkId : null
    if (id === walkKey) return
    walkKey = id
    walk = null
    const clip = await bloxity.walkClip(id)
    if (walkKey === id) walk = clip
  }

  // Remote players' clips, resolved once per id.
  const clips = new Map()
  const emoteClips = new Map()
  const walkClips = new Map()
  function clip(kind, id) {
    if (!id) return null
    const cache = kind === 'emote' ? emoteClips : walkClips // no key string built per frame
    if (cache.has(id)) return cache.get(id)
    const key = `${kind}:${id}`
    if (!clips.has(key)) {
      clips.set(key, null)
      ;(kind === 'emote' ? bloxity.emoteClip(id) : bloxity.walkClip(id)).then((c) => {
        clips.set(key, c)
        cache.set(id, c)
      })
    }
    return clips.get(key)
  }
  // The walk id inside a remote's look JSON, parsed once per JSON string (looks rarely change).
  let lastJson = null
  let lastWalkId = null
  function walkIdOf(json) {
    if (json === lastJson) return lastWalkId
    lastJson = json
    try {
      lastWalkId = JSON.parse(json).equipped.walkId
    } catch {
      lastWalkId = null
    }
    return lastWalkId
  }
  // Per remote: re-parse its look only when the JSON string changes.
  function remoteWalkId(r) {
    if (r.walkJson !== r.state.avatar) {
      r.walkJson = r.state.avatar
      r.walkId = walkIdOf(r.walkJson)
    }
    return r.walkId
  }
  function applyRemoteClips(r) {
    if (!r.animator) return
    r.animator.emote = clip('emote', r.state.emote)
    r.animator.walk = clip('walk', remoteWalkId(r))
  }

  // --- Room roster + ad screens -------------------------------------------------
  let room = null
  const known = new Set()
  function announce() {
    const players = net.connected ? net.players : null
    if (!players) return
    const first = room !== net.room
    if (first) {
      room = net.room
      known.clear()
    }
    players.forEach((p, id) => {
      if (id === net.sessionId || known.has(id) || !p.username) return
      known.add(id)
      bloxity.announcePlayer(p.username, !first)
    })
  }
  let screen = ''
  function trackScreen() {
    const next = document.querySelector('.reward-card') ? 'results' : document.body.classList.contains('lobby-open') ? 'lobby' : ui.windowOpen() ? 'panel' : 'gameplay'
    if (next !== screen) bloxity.adScreen((screen = next))
  }

  let slow = 0
  let sync = 5
  let frames = 0
  let fpsTime = 0
  return {
    get paused() {
      return paused
    },
    // Every frame, before the animators run.
    update(dt, moving) {
      if (emoteId && moving) playEmote('')
      const animator = getAnimator()
      if (animator) {
        animator.emote = emote
        animator.walk = walk
      }
      remotes.each(applyRemoteClips)
      slow -= dt
      if (slow <= 0) {
        slow = SLOW_EVERY
        announce()
        trackScreen()
        refreshWalk()
      }
      sync -= dt
      const due = soon > 0 && (soon -= dt) <= 0
      if (sync <= 0 || due) {
        sync = SYNC_EVERY
        soon = 0
        upload()
      }
      frames++
      fpsTime += dt
      if (fpsTime >= 0.5) {
        if (!fps.hidden) fps.textContent = `${Math.round(frames / fpsTime)} FPS`
        frames = fpsTime = 0
      }
    },
  }
}
