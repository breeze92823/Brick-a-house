import { AUDIO } from './config.js'

// All game audio, synthesised with the Web Audio API (no files to load):
//  - music: a looping upbeat tune (lead, offbeat chord stabs, bass, drums) from a
//    look-ahead sequencer; muffled through a low-pass at night
//  - ambience: wind, birds by day, crickets by night
//  - sfx: UI, coins, purchases, jumps, footsteps, pads, wheel, eggs, confetti...
// The context starts on the first user gesture (browsers block audio before it).

let ctx = null
let musicOut = null
let master, musicBus, musicFilter, sfxBus, ambBus, noiseBuf
let musicOn = true
let sfxOn = true
let night = 0
let volume = 1 // portal master_volume, 0..1
let musicVolume = 1 // portal music_volume, 0..1
let adBreak = false

export function isReady() {
  return !!ctx && ctx.state === 'running'
}

function init() {
  if (ctx) return
  const AC = window.AudioContext || window.webkitAudioContext
  if (!AC) return
  ctx = new AC()
  const comp = ctx.createDynamicsCompressor()
  comp.threshold.value = -14
  comp.ratio.value = 3.5
  master = ctx.createGain()
  master.gain.value = AUDIO.master * volume
  master.connect(comp).connect(ctx.destination)

  musicFilter = ctx.createBiquadFilter()
  musicFilter.type = 'lowpass'
  musicFilter.frequency.value = 14000
  musicBus = ctx.createGain()
  musicBus.gain.value = 0
  musicBus.connect(musicFilter)

  sfxBus = ctx.createGain()
  sfxBus.gain.value = sfxOn ? AUDIO.sfx : 0
  sfxBus.connect(master)
  const musicLevel = ctx.createGain() // portal music_volume, after the on/off + duck bus
  musicLevel.gain.value = musicVolume
  musicOut = musicLevel
  ambBus = ctx.createGain()
  ambBus.gain.value = AUDIO.ambience
  ambBus.connect(master)

  musicFilter.connect(musicOut).connect(master)

  noiseBuf = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate)
  const d = noiseBuf.getChannelData(0)
  for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1

  startAmbience()
  startMusic()
}

// The first tap / key / click anywhere unlocks audio.
export function installUnlock() {
  const unlock = () => {
    init()
    if (ctx?.state === 'suspended' && !adBreak) ctx.resume()
    if (ctx?.state === 'running') {
      window.removeEventListener('pointerdown', unlock, true)
      window.removeEventListener('keydown', unlock, true)
    }
  }
  window.addEventListener('pointerdown', unlock, true)
  window.addEventListener('keydown', unlock, true)
  document.addEventListener('visibilitychange', () => {
    if (!ctx) return
    if (document.hidden || adBreak) ctx.suspend()
    else ctx.resume()
  })
}

export function setMusic(on) {
  musicOn = on
  if (ctx) musicBus.gain.setTargetAtTime(on ? AUDIO.music : 0, ctx.currentTime, 0.4)
}
export function setSfx(on) {
  sfxOn = on
  if (ctx) {
    sfxBus.gain.setTargetAtTime(on ? AUDIO.sfx : 0, ctx.currentTime, 0.05)
    ambBus.gain.setTargetAtTime(on ? AUDIO.ambience : 0, ctx.currentTime, 0.3)
  }
}
// Portal volume sliders, each 0..100.
export function setVolumes(master_, music_) {
  volume = master_ / 100
  musicVolume = music_ / 100
  if (!ctx) return
  master.gain.setTargetAtTime(AUDIO.master * volume, ctx.currentTime, 0.05)
  musicOut.gain.setTargetAtTime(musicVolume, ctx.currentTime, 0.05)
}
// Silence for the length of an ad break.
export function setAdMute(on) {
  adBreak = on
  if (on) ctx?.suspend()
  else if (ctx && !document.hidden) ctx.resume()
}
// 0 = day, 1 = night: muffles the music and swaps birds for crickets.
export function setNight(t) {
  night = t
  if (ctx) musicFilter.frequency.setTargetAtTime(14000 - t * 11500, ctx.currentTime, 0.6)
}
// Briefly lowers the music under a big moment (fanfare, hatch).
export function duck(seconds = 1.2) {
  if (!ctx || !musicOn) return
  const g = musicBus.gain
  const t = ctx.currentTime
  g.cancelScheduledValues(t)
  g.setValueAtTime(g.value, t)
  g.linearRampToValueAtTime(AUDIO.music * 0.35, t + 0.08)
  g.setTargetAtTime(AUDIO.music, t + seconds, 0.4)
}

// --- Primitives ------------------------------------------------------------------
const mtof = (m) => 440 * Math.pow(2, (m - 69) / 12)
const jitter = (k = 0.03) => 1 + (Math.random() * 2 - 1) * k

function env(g, t, vol, attack, dur) {
  g.gain.setValueAtTime(0.0001, t)
  g.gain.exponentialRampToValueAtTime(Math.max(vol, 0.0002), t + attack)
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur)
}

// One oscillator note. freqEnd glides the pitch.
function tone({ type = 'sine', freq, freqEnd = 0, t = 0, dur = 0.2, vol = 0.3, attack = 0.005, bus = sfxBus, detune = 0 }) {
  if (!ctx) return
  const start = ctx.currentTime + t
  const o = ctx.createOscillator()
  const g = ctx.createGain()
  o.type = type
  o.frequency.setValueAtTime(freq, start)
  if (freqEnd) o.frequency.exponentialRampToValueAtTime(freqEnd, start + dur)
  o.detune.value = detune
  env(g, start, vol, attack, dur)
  o.connect(g).connect(bus)
  o.start(start)
  o.stop(start + dur + 0.05)
}

// A burst of filtered noise. freqEnd sweeps the filter.
function noise({ t = 0, dur = 0.15, vol = 0.3, type = 'bandpass', freq = 1200, freqEnd = 0, q = 1, attack = 0.003, bus = sfxBus }) {
  if (!ctx) return
  const start = ctx.currentTime + t
  const s = ctx.createBufferSource()
  s.buffer = noiseBuf
  s.playbackRate.value = jitter(0.1)
  const f = ctx.createBiquadFilter()
  f.type = type
  f.frequency.setValueAtTime(freq, start)
  if (freqEnd) f.frequency.exponentialRampToValueAtTime(freqEnd, start + dur)
  f.Q.value = q
  const g = ctx.createGain()
  env(g, start, vol, attack, dur)
  s.connect(f).connect(g).connect(bus)
  s.start(start, Math.random() * 1.5)
  s.stop(start + dur + 0.05)
}

// FM bell: bright, glassy, for rewards and sparkles.
function bell(freq, t = 0, vol = 0.2, dur = 0.9, bus = sfxBus) {
  if (!ctx) return
  const start = ctx.currentTime + t
  const car = ctx.createOscillator()
  const mod = ctx.createOscillator()
  const modGain = ctx.createGain()
  const g = ctx.createGain()
  car.frequency.value = freq
  mod.frequency.value = freq * 3.5
  modGain.gain.setValueAtTime(freq * 2.2, start)
  modGain.gain.exponentialRampToValueAtTime(1, start + dur)
  mod.connect(modGain).connect(car.frequency)
  env(g, start, vol, 0.004, dur)
  car.connect(g).connect(bus)
  car.start(start)
  mod.start(start)
  car.stop(start + dur + 0.05)
  mod.stop(start + dur + 0.05)
}

const can = () => ctx && sfxOn

// --- Sound effects ------------------------------------------------------------------
export const sfx = {
  hover() {
    if (!can()) return
    tone({ type: 'sine', freq: 1500 * jitter(), dur: 0.04, vol: 0.05 })
  },
  click() {
    if (!can()) return
    tone({ type: 'sine', freq: 720 * jitter(), freqEnd: 360, dur: 0.08, vol: 0.28 })
    noise({ dur: 0.03, vol: 0.12, type: 'highpass', freq: 3000 })
  },
  open() {
    if (!can()) return
    noise({ dur: 0.2, vol: 0.16, freq: 600, freqEnd: 4000, q: 2 })
    tone({ type: 'triangle', freq: 523, dur: 0.12, vol: 0.18, t: 0.05 })
    tone({ type: 'triangle', freq: 784, dur: 0.2, vol: 0.18, t: 0.1 })
  },
  close() {
    if (!can()) return
    noise({ dur: 0.16, vol: 0.12, freq: 3000, freqEnd: 500, q: 2 })
    tone({ type: 'triangle', freq: 660, freqEnd: 330, dur: 0.12, vol: 0.14 })
  },
  // combo raises the pitch so quick pickups climb a scale.
  coin(combo = 0) {
    if (!can()) return
    const k = Math.pow(2, Math.min(combo, 12) / 12)
    tone({ type: 'square', freq: 988 * k, dur: 0.07, vol: 0.09 })
    tone({ type: 'square', freq: 1319 * k, dur: 0.28, vol: 0.09, t: 0.07 })
    bell(2637 * k, 0.07, 0.05, 0.4)
  },
  coinsBig() {
    if (!can()) return
    for (let i = 0; i < 7; i++) {
      tone({ type: 'square', freq: 988 * Math.pow(2, i / 7), dur: 0.08, vol: 0.06, t: i * 0.06 })
      bell(1976 * Math.pow(2, i / 7), i * 0.06 + 0.03, 0.04, 0.35)
    }
  },
  cash() {
    if (!can()) return
    noise({ dur: 0.08, vol: 0.25, type: 'highpass', freq: 2500 })
    tone({ type: 'square', freq: 220, freqEnd: 110, dur: 0.08, vol: 0.12 })
    bell(1568, 0.08, 0.16, 1.0)
    bell(2093, 0.12, 0.12, 1.1)
    bell(2637, 0.16, 0.08, 1.2)
  },
  error() {
    if (!can()) return
    tone({ type: 'square', freq: 180, dur: 0.12, vol: 0.12 })
    tone({ type: 'square', freq: 140, dur: 0.18, vol: 0.12, t: 0.13 })
  },
  jump() {
    if (!can()) return
    tone({ type: 'triangle', freq: 280 * jitter(), freqEnd: 620, dur: 0.14, vol: 0.16 })
    noise({ dur: 0.08, vol: 0.06, freq: 900, freqEnd: 2400 })
  },
  land(strength = 1) {
    if (!can()) return
    noise({ dur: 0.12, vol: 0.2 * strength, type: 'lowpass', freq: 600 })
    tone({ type: 'sine', freq: 110, freqEnd: 50, dur: 0.12, vol: 0.25 * strength })
  },
  step(alt) {
    if (!can()) return
    noise({ dur: 0.06, vol: 0.07, type: 'bandpass', freq: (alt ? 700 : 900) * jitter(0.1), q: 1.5 })
  },
  whoosh() {
    if (!can()) return
    noise({ dur: 0.5, vol: 0.28, freq: 300, freqEnd: 3500, q: 1.2, attack: 0.08 })
    sfx.sparkle()
  },
  sparkle() {
    if (!can()) return
    for (let i = 0; i < 5; i++) bell(2000 + Math.random() * 2200, 0.05 + i * 0.05, 0.04, 0.35)
  },
  join() {
    if (!can()) return
    ;[60, 64, 67, 72].forEach((m, i) => tone({ type: 'triangle', freq: mtof(m + 12), dur: 0.18, vol: 0.18, t: i * 0.07 }))
  },
  leave() {
    if (!can()) return
    ;[72, 67, 64].forEach((m, i) => tone({ type: 'triangle', freq: mtof(m + 12), dur: 0.15, vol: 0.13, t: i * 0.06 }))
  },
  tick(high = false) {
    if (!can()) return
    tone({ type: 'square', freq: high ? 1320 : 880, dur: 0.06, vol: 0.08 })
  },
  go() {
    if (!can()) return
    ;[60, 64, 67, 72].forEach((m) => tone({ type: 'sawtooth', freq: mtof(m + 12), dur: 0.7, vol: 0.06, attack: 0.02 }))
    bell(mtof(84), 0, 0.12, 1.2)
  },
  wheelTick(vol = 1) {
    if (!can()) return
    noise({ dur: 0.025, vol: 0.18 * vol, type: 'highpass', freq: 2500 })
    tone({ type: 'sine', freq: 1800 * jitter(0.05), dur: 0.02, vol: 0.06 * vol })
  },
  fanfare() {
    if (!can()) return
    duck(1.6)
    const notes = [67, 72, 76, 79, 84]
    notes.forEach((m, i) => tone({ type: 'sawtooth', freq: mtof(m), dur: 0.16, vol: 0.07, t: i * 0.08 }))
    ;[72, 76, 79, 84].forEach((m) => tone({ type: 'square', freq: mtof(m), dur: 0.9, vol: 0.045, t: 0.42, attack: 0.02 }))
    bell(mtof(96), 0.42, 0.12, 1.4)
  },
  knock() {
    if (!can()) return
    tone({ type: 'sine', freq: 420 * jitter(0.08), freqEnd: 260, dur: 0.09, vol: 0.28 })
    noise({ dur: 0.04, vol: 0.12, freq: 1800, q: 3 })
  },
  crack() {
    if (!can()) return
    noise({ dur: 0.18, vol: 0.4, type: 'highpass', freq: 1800 })
    noise({ dur: 0.3, vol: 0.2, type: 'bandpass', freq: 600, q: 0.8, t: 0.03 })
  },
  reveal(level = 1) {
    if (!can()) return
    duck(2)
    noise({ dur: 0.7, vol: 0.12, freq: 800, freqEnd: 8000, q: 1, attack: 0.3 })
    const base = [60, 64, 67, 72, 76, 79, 84]
    base.slice(0, 3 + level).forEach((m, i) => bell(mtof(m + 12), 0.45 + i * 0.06, 0.1, 1.2))
    ;[60, 67, 72].forEach((m) => tone({ type: 'triangle', freq: mtof(m), dur: 1.6, vol: 0.1, t: 0.45, attack: 0.03 }))
  },
  pop() {
    if (!can()) return
    noise({ dur: 0.1, vol: 0.3, type: 'bandpass', freq: 1400, q: 0.7 })
    tone({ type: 'sine', freq: 500, freqEnd: 120, dur: 0.12, vol: 0.2 })
  },
  levelUp() {
    if (!can()) return
    ;[60, 64, 67, 72, 76, 79].forEach((m, i) => tone({ type: 'square', freq: mtof(m + 12), dur: 0.1, vol: 0.07, t: i * 0.05 }))
    bell(mtof(91), 0.3, 0.12, 1)
  },
  claim() {
    if (!can()) return
    ;[79, 84, 88, 91].forEach((m, i) => bell(mtof(m), i * 0.09, 0.13, 0.9))
  },
  notify() {
    if (!can()) return
    bell(1046, 0, 0.1, 0.6)
    bell(1568, 0.1, 0.08, 0.7)
  },
  count() {
    if (!can()) return
    tone({ type: 'square', freq: 1600 * jitter(0.02), dur: 0.025, vol: 0.03 })
  },
  // A brick laid on the sign's wall; quieter with distance.
  brick(vol = 1) {
    if (!can() || vol < 0.03) return
    noise({ dur: 0.05, vol: 0.22 * vol, freq: 1400 * jitter(0.1), q: 2.5 })
    tone({ type: 'sine', freq: 320 * jitter(0.1), freqEnd: 180, dur: 0.06, vol: 0.18 * vol })
  },
  crumble(vol = 1) {
    if (!can() || vol < 0.03) return
    for (let i = 0; i < 6; i++) noise({ t: i * 0.06, dur: 0.12, vol: 0.18 * vol, type: 'lowpass', freq: 500 + Math.random() * 700 })
  },

  // --- Build site -------------------------------------------------------------------
  // Picking a brick off the pile: a dull clay thock, then a clink that climbs with the stack.
  grab(n = 0, special = 0) {
    if (!can()) return
    const k = Math.pow(2, Math.min(n, 14) / 14)
    noise({ dur: 0.05, vol: 0.2, type: 'bandpass', freq: 900 * jitter(0.15), q: 2 })
    tone({ type: 'sine', freq: 190 * jitter(0.08), freqEnd: 120, dur: 0.08, vol: 0.22 })
    tone({ type: 'triangle', freq: 1046 * k, dur: 0.07, vol: 0.07, t: 0.03 })
    if (special) {
      bell(1760 * (special > 1 ? 1.5 : 1), 0.04, 0.12, 0.8)
      bell(2637 * (special > 1 ? 1.5 : 1), 0.1, 0.08, 0.9)
    }
  },
  // Hands full.
  full() {
    if (!can()) return
    tone({ type: 'square', freq: 784, dur: 0.08, vol: 0.07 })
    tone({ type: 'square', freq: 1046, dur: 0.16, vol: 0.07, t: 0.08 })
  },
  // A piece landing in the wall: a sharp clack plus a soft mortar squish; pitch walks up the house.
  lay(pitch = 0, vol = 1) {
    if (!can()) return
    const k = 1 + pitch * 0.5
    noise({ dur: 0.035, vol: 0.2 * vol, type: 'bandpass', freq: 2200 * k * jitter(0.1), q: 3 })
    tone({ type: 'sine', freq: 300 * k * jitter(0.06), freqEnd: 170 * k, dur: 0.06, vol: 0.16 * vol })
    noise({ dur: 0.09, vol: 0.06 * vol, type: 'lowpass', freq: 500, t: 0.015 })
    tone({ type: 'sine', freq: 110 * jitter(0.05), freqEnd: 48, dur: 0.11, vol: 0.2 * vol }) // the weight of the thud
  },
  // One carried brick sent off (a short airy flick).
  toss() {
    if (!can()) return
    noise({ dur: 0.12, vol: 0.07, freq: 900, freqEnd: 3200, q: 1.2, attack: 0.02 })
  },
  // The crane tips a container onto the pile.
  dump() {
    if (!can()) return
    noise({ dur: 1.4, vol: 0.18, type: 'lowpass', freq: 380, attack: 0.1 })
    for (let i = 0; i < 22; i++) noise({ t: 0.05 + Math.random() * 1.3, dur: 0.05, vol: 0.12 + Math.random() * 0.1, type: 'bandpass', freq: 900 + Math.random() * 1600, q: 3 })
  },
  // One note of a build stage's melody (C major pentatonic, so it always sits
  // on the background music). k = brick number in the stage, s = stage index:
  // the tune climbs two steps and falls one, so a stage sounds like it is going up.
  buildNote(k, s = 0, vol = 1) {
    if (!can()) return
    const PENTA = [0, 2, 4, 7, 9]
    const idx = (Math.floor(k / 3) + (k % 3) + (s % 4)) % 9
    const m = 72 + Math.floor(idx / 5) * 12 + PENTA[idx % 5]
    bell(mtof(m), 0, 0.075 * vol, 0.45)
    tone({ type: 'triangle', freq: mtof(m), dur: 0.16, vol: 0.05 * vol })
  },
  // A build stage done (a wall course, the gables, a third of the roof): the
  // melody resolves on a bright C major arpeggio with a shimmer.
  stageDone(s = 0) {
    if (!can()) return
    duck(0.9)
    const up = (s % 2) * 12
    noise({ dur: 0.5, vol: 0.06, type: 'highpass', freq: 5000, freqEnd: 9000, attack: 0.08, t: 0.08 })
    ;[60, 64, 67, 72].forEach((m, i) => tone({ type: 'square', freq: mtof(m + up), dur: 0.1, vol: 0.05, t: 0.08 + i * 0.055 }))
    ;[72, 76, 79].forEach((m) => tone({ type: 'triangle', freq: mtof(m + up), dur: 0.7, vol: 0.05, t: 0.32, attack: 0.02 }))
    bell(mtof(84 + up), 0.32, 0.1, 1.1)
  },
  // The wrecking ball smashes the house: a deep boom, a long rumble of falling
  // brick, and clatter.
  wreck() {
    if (!can()) return
    duck(2.5)
    tone({ type: 'sine', freq: 80, freqEnd: 30, dur: 0.8, vol: 0.5 })
    noise({ dur: 0.4, vol: 0.35, type: 'lowpass', freq: 900, freqEnd: 120 })
    noise({ dur: 2.2, vol: 0.16, type: 'lowpass', freq: 500, attack: 0.15, t: 0.1 })
    for (let i = 0; i < 26; i++) noise({ t: 0.05 + Math.random() * 1.9, dur: 0.05 + Math.random() * 0.05, vol: 0.06 + Math.random() * 0.1, type: 'bandpass', freq: 700 + Math.random() * 1800, q: 3 })
  },
  // A heavy load hits the ground (the crane's drop). vol by distance.
  thud(vol = 1) {
    if (!can() || vol <= 0.01) return
    tone({ type: 'sine', freq: 95, freqEnd: 38, dur: 0.45, vol: 0.4 * vol })
    noise({ dur: 0.35, vol: 0.22 * vol, type: 'lowpass', freq: 600, freqEnd: 150 })
    for (let i = 0; i < 6; i++) noise({ t: 0.06 + Math.random() * 0.35, dur: 0.05, vol: (0.06 + Math.random() * 0.06) * vol, type: 'bandpass', freq: 800 + Math.random() * 1400, q: 3 })
  },
  // A shiny brick lands (1 gold, 2 diamond, 3 rainbow).
  shinyLand(kind = 1) {
    if (!can()) return
    duck(kind === 3 ? 2 : 1.2)
    if (kind === 1) {
      // A heavy gold clang and a shower of coins.
      tone({ type: 'sine', freq: 140, freqEnd: 60, dur: 0.25, vol: 0.25 })
      bell(mtof(72), 0, 0.12, 1)
      for (let i = 0; i < 9; i++) bell(mtof(88 + (i % 4) * 2), 0.08 + i * 0.055, 0.045, 0.3)
    } else if (kind === 2) {
      // Crystal: high bells in a fast shimmering cluster.
      ;[96, 100, 103, 108, 103, 100, 108].forEach((m, i) => bell(mtof(m), i * 0.045, 0.06, 0.9))
      noise({ dur: 0.6, vol: 0.05, type: 'highpass', freq: 8000, attack: 0.02 })
    } else {
      // Rainbow: a sweep up and a fanfare chord.
      noise({ dur: 0.9, vol: 0.1, freq: 500, freqEnd: 8000, q: 0.8, attack: 0.15 })
      ;[60, 64, 67, 72, 76, 79, 84, 88].forEach((m, i) => tone({ type: 'square', freq: mtof(m), dur: 0.1, vol: 0.05, t: i * 0.05 }))
      ;[72, 76, 79, 84].forEach((m) => tone({ type: 'sawtooth', freq: mtof(m), dur: 1.2, vol: 0.04, t: 0.42, attack: 0.03 }))
      ;[96, 100, 103].forEach((m, i) => bell(mtof(m), 0.45 + i * 0.1, 0.09, 1.4))
    }
  },
  // A brick laid in the golden bonus slot.
  bonusSlot() {
    if (!can()) return
    ;[79, 84, 88, 91, 96].forEach((m, i) => bell(mtof(m), i * 0.06, 0.08, 0.6))
  },
  // Timing ring grades. perfect(combo) climbs the pentatonic with the combo.
  perfect(combo = 1) {
    if (!can()) return
    const PENTA = [0, 2, 4, 7, 9]
    const i = Math.min(combo - 1, 11)
    const m = 79 + Math.floor(i / 5) * 12 + PENTA[i % 5]
    bell(mtof(m), 0, 0.1, 0.5)
    bell(mtof(m + 12), 0.05, 0.05, 0.35)
    noise({ dur: 0.12, vol: 0.05, type: 'highpass', freq: 7000 })
  },
  good() {
    if (!can()) return
    bell(mtof(76), 0, 0.06, 0.3)
  },
  comboLost() {
    if (!can()) return
    tone({ type: 'square', freq: mtof(67), dur: 0.09, vol: 0.04 })
    tone({ type: 'square', freq: mtof(60), freqEnd: mtof(55), dur: 0.16, vol: 0.04, t: 0.09 })
  },
  // Milestone reached on the progress bar.
  milestone() {
    if (!can()) return
    duck(1.2)
    ;[72, 76, 79, 84].forEach((m, i) => tone({ type: 'square', freq: mtof(m), dur: 0.12, vol: 0.07, t: i * 0.07 }))
    ;[84, 88, 91].forEach((m, i) => bell(mtof(m), 0.3 + i * 0.07, 0.11, 1))
  },
  // House finished: a big chord swell and bells.
  complete() {
    if (!can()) return
    duck(4)
    noise({ dur: 1.2, vol: 0.14, freq: 400, freqEnd: 7000, q: 0.8, attack: 0.4 })
    const run = [60, 64, 67, 72, 76, 79, 84, 88]
    run.forEach((m, i) => tone({ type: 'square', freq: mtof(m), dur: 0.12, vol: 0.06, t: i * 0.06 }))
    ;[60, 64, 67, 72, 76].forEach((m) => tone({ type: 'sawtooth', freq: mtof(m), dur: 2.2, vol: 0.045, t: 0.55, attack: 0.04 }))
    ;[84, 88, 91, 96].forEach((m, i) => bell(mtof(m), 0.55 + i * 0.12, 0.12, 1.6))
  },
  // Firework: launch whistle, boom, crackle. vol by distance.
  firework(vol = 1) {
    if (!can() || vol < 0.05) return
    tone({ type: 'sine', freq: 600, freqEnd: 1800, dur: 0.5, vol: 0.04 * vol })
    noise({ t: 0.5, dur: 0.5, vol: 0.32 * vol, type: 'lowpass', freq: 260 })
    tone({ type: 'sine', freq: 90, freqEnd: 40, dur: 0.4, vol: 0.3 * vol, t: 0.5 })
    for (let i = 0; i < 8; i++) noise({ t: 0.75 + Math.random() * 0.6, dur: 0.03, vol: 0.1 * vol, type: 'highpass', freq: 3000 + Math.random() * 3000 })
  },
  // A tool switched in the hotbar.
  equip() {
    if (!can()) return
    noise({ dur: 0.06, vol: 0.12, type: 'highpass', freq: 3500 })
    tone({ type: 'triangle', freq: 660, dur: 0.06, vol: 0.12 })
    tone({ type: 'triangle', freq: 990, dur: 0.1, vol: 0.12, t: 0.05 })
  },
  // The house door swings open (a wooden creak + latch) / shut (a soft clunk). vol by distance.
  doorOpen(vol = 1) {
    if (!can() || vol < 0.05) return
    noise({ dur: 0.05, vol: 0.12 * vol, type: 'bandpass', freq: 2400, q: 4 })
    tone({ type: 'sawtooth', freq: 180 * jitter(0.05), freqEnd: 260, dur: 0.38, vol: 0.025 * vol, attack: 0.06, t: 0.03 })
    noise({ dur: 0.35, vol: 0.05 * vol, type: 'bandpass', freq: 900, freqEnd: 1500, q: 6, attack: 0.05, t: 0.03 })
  },
  doorClose(vol = 1) {
    if (!can() || vol < 0.05) return
    tone({ type: 'sine', freq: 150, freqEnd: 70, dur: 0.14, vol: 0.22 * vol })
    noise({ dur: 0.06, vol: 0.14 * vol, type: 'bandpass', freq: 1500, q: 3 })
  },
  // A scaffold level bolts on: metal clanks climbing with the level, then a ratchet.
  scaffoldUp(level = 1) {
    if (!can()) return
    const k = 1 + Math.min(level, 8) * 0.08
    for (let i = 0; i < 3; i++) {
      tone({ type: 'square', freq: 1250 * k * jitter(0.04), dur: 0.04, vol: 0.035, t: i * 0.09 })
      tone({ type: 'triangle', freq: 2900 * k * jitter(0.04), dur: 0.09, vol: 0.03, t: i * 0.09 })
      noise({ dur: 0.03, vol: 0.1, type: 'highpass', freq: 4000, t: i * 0.09 })
    }
    for (let i = 0; i < 6; i++) noise({ dur: 0.012, vol: 0.06, type: 'highpass', freq: 3000, t: 0.3 + i * 0.035 })
    bell(mtof(79 + Math.min(level, 6) * 2), 0.32, 0.06, 0.5)
  },
  // The scaffolding comes down after the finale: a falling clatter.
  scaffoldDown() {
    if (!can()) return
    for (let i = 0; i < 10; i++) tone({ type: 'square', freq: (1600 - i * 90) * jitter(0.05), dur: 0.03, vol: 0.03, t: i * 0.07 })
    noise({ dur: 0.6, vol: 0.06, type: 'lowpass', freq: 800, t: 0.2 })
  },
  // Bricks dropped onto the Team Stack pallet (n bricks): stacked clay thunks.
  stackDrop(n = 1) {
    if (!can()) return
    const c = Math.min(6, n)
    for (let i = 0; i < c; i++) {
      tone({ type: 'sine', freq: (170 + i * 14) * jitter(0.08), freqEnd: 95, dur: 0.08, vol: 0.18, t: i * 0.055 })
      noise({ dur: 0.04, vol: 0.12, type: 'bandpass', freq: 1000 * jitter(0.2), q: 2, t: i * 0.055 })
    }
    bell(mtof(84), c * 0.055, 0.05, 0.4)
  },
  // A teammate used bricks you dropped (helper coins).
  helped() {
    if (!can()) return
    bell(mtof(88), 0, 0.07, 0.5)
    bell(mtof(91), 0.07, 0.06, 0.6)
  },
  // Welcome back: a warm rising jingle.
  welcome() {
    if (!can()) return
    duck(2)
    ;[60, 64, 67, 72, 67, 72, 76].forEach((m, i) => tone({ type: 'triangle', freq: mtof(m), dur: 0.16, vol: 0.08, t: i * 0.09 }))
    ;[84, 88, 91, 96].forEach((m, i) => bell(mtof(m), 0.6 + i * 0.08, 0.1, 1.2))
  },
  // A quest finished.
  questDone() {
    if (!can()) return
    ;[72, 79, 84].forEach((m, i) => tone({ type: 'square', freq: mtof(m), dur: 0.09, vol: 0.06, t: i * 0.07 }))
    bell(mtof(91), 0.22, 0.1, 0.9)
  },
  // Rebirth: a long rising whoosh into a huge chord.
  rebirth() {
    if (!can()) return
    duck(4)
    noise({ dur: 1.6, vol: 0.16, freq: 200, freqEnd: 9000, q: 0.7, attack: 1.2 })
    ;[48, 55, 60, 64, 67, 72].forEach((m) => tone({ type: 'sawtooth', freq: mtof(m), dur: 2.4, vol: 0.04, t: 1.3, attack: 0.05 }))
    ;[84, 88, 91, 96, 100].forEach((m, i) => bell(mtof(m), 1.3 + i * 0.1, 0.12, 1.8))
  },
  // One star of the house rating lands (i = 0..2, higher each time).
  star(i = 0) {
    if (!can()) return
    tone({ type: 'sine', freq: 120, freqEnd: 50, dur: 0.18, vol: 0.25 })
    bell(mtof(84 + i * 4), 0, 0.12, 0.8)
    noise({ dur: 0.15, vol: 0.06, type: 'highpass', freq: 6000 })
  },
}

// A looping engine hum (the crane motor): set(vol, pitch) every frame; silent at vol 0.
export function createHum() {
  let osc = null
  let osc2 = null
  let gain = null
  let filter = null
  let lastVol = -1 // last targets queued (-1 = none yet)
  let lastPitch = -1
  return {
    set(vol, pitch = 1) {
      if (!ctx) return
      if (!sfxOn) {
        if (gain && lastVol !== 0) gain.gain.setTargetAtTime(0, ctx.currentTime, 0.1)
        lastVol = 0
        return
      }
      if (!osc) {
        osc = ctx.createOscillator()
        osc2 = ctx.createOscillator()
        osc.type = 'sawtooth'
        osc2.type = 'square'
        filter = ctx.createBiquadFilter()
        filter.type = 'lowpass'
        filter.frequency.value = 420
        gain = ctx.createGain()
        gain.gain.value = 0
        osc.connect(filter)
        osc2.connect(filter)
        filter.connect(gain).connect(sfxBus)
        osc.start()
        osc2.start()
      }
      // Called every frame: queue new automation only when the target moves, or the
      // AudioParam timelines grow by three events a frame for nothing.
      const v = Math.max(0, vol)
      if (Math.abs(v - lastVol) < 0.01 && Math.abs(pitch - lastPitch) < 0.01) return
      lastVol = v
      lastPitch = pitch
      const t = ctx.currentTime
      osc.frequency.setTargetAtTime(48 * pitch, t, 0.15)
      osc2.frequency.setTargetAtTime(97 * pitch, t, 0.15)
      gain.gain.setTargetAtTime(v * 0.12, t, 0.12)
    },
  }
}

// Volume for a world sound at distance d (m) from the listener.
export function falloff(d) {
  return d <= AUDIO.hearing ? 1 : Math.max(0, 1 - (d - AUDIO.hearing) / (AUDIO.hearing * 3))
}

// --- Music ----------------------------------------------------------------------------
// 8-bar loop I-V-vi-IV-I-V-IV-V in C, played as intro -> A -> A -> B -> B, then from A.
// Melodies are eighth notes (MIDI, -1 = rest).
const CHORDS = [
  [48, 60, 64, 67],
  [43, 59, 62, 67],
  [45, 60, 64, 69],
  [41, 60, 65, 69],
  [48, 60, 64, 67],
  [43, 59, 62, 67],
  [41, 60, 65, 69],
  [43, 59, 62, 67],
]
const _ = -1
const MELODY_A = [
  [72, _, 76, 79, _, 76, 74, 72],
  [74, _, 71, 67, _, 71, 74, _],
  [72, _, 69, 72, 76, _, 74, 72],
  [69, 72, _, 77, 76, _, 74, _],
  [72, _, 76, 79, _, 84, 81, 79],
  [79, _, 74, 71, _, 74, 79, _],
  [77, 76, 74, 72, _, 74, 76, 77],
  [79, _, _, 74, _, 71, 74, _],
]
const MELODY_B = [
  [84, _, _, 79, _, _, 76, _],
  [83, _, _, 79, _, _, 74, _],
  [81, _, _, 76, _, _, 72, _],
  [81, _, 79, _, 77, _, 76, _],
  [76, 79, 84, _, 83, _, 79, _],
  [74, 79, 83, _, 81, _, 79, _],
  [77, 81, 84, _, 81, 79, 77, _],
  [79, _, 83, _, 86, _, _, _],
]
const SECTIONS = ['intro', 'A', 'A', 'B', 'B']

let step = 0 // sixteenth notes since the start
let nextTime = 0

function kick(t) {
  const o = ctx.createOscillator()
  const g = ctx.createGain()
  o.frequency.setValueAtTime(150, t)
  o.frequency.exponentialRampToValueAtTime(45, t + 0.12)
  g.gain.setValueAtTime(0.55, t)
  g.gain.exponentialRampToValueAtTime(0.001, t + 0.22)
  o.connect(g).connect(musicBus)
  o.start(t)
  o.stop(t + 0.25)
}
function hit(t, { dur, vol, type, freq, q = 1 }) {
  const s = ctx.createBufferSource()
  s.buffer = noiseBuf
  const f = ctx.createBiquadFilter()
  f.type = type
  f.frequency.value = freq
  f.Q.value = q
  const g = ctx.createGain()
  g.gain.setValueAtTime(vol, t)
  g.gain.exponentialRampToValueAtTime(0.001, t + dur)
  s.connect(f).connect(g).connect(musicBus)
  s.start(t, Math.random())
  s.stop(t + dur + 0.02)
}
function note(t, m, { type = 'triangle', dur = 0.25, vol = 0.1, attack = 0.005, octaveVol = 0 }) {
  const o = ctx.createOscillator()
  const g = ctx.createGain()
  o.type = type
  o.frequency.value = mtof(m)
  g.gain.setValueAtTime(0.0001, t)
  g.gain.exponentialRampToValueAtTime(vol, t + attack)
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur)
  o.connect(g).connect(musicBus)
  o.start(t)
  o.stop(t + dur + 0.05)
  if (octaveVol) {
    const o2 = ctx.createOscillator()
    const g2 = ctx.createGain()
    o2.frequency.value = mtof(m + 12)
    g2.gain.setValueAtTime(0.0001, t)
    g2.gain.exponentialRampToValueAtTime(octaveVol, t + attack)
    g2.gain.exponentialRampToValueAtTime(0.0001, t + dur * 0.5)
    o2.connect(g2).connect(musicBus)
    o2.start(t)
    o2.stop(t + dur)
  }
}

function scheduleStep(s, t) {
  const sixteenth = 60 / AUDIO.bpm / 4
  const bar = Math.floor(s / 16)
  const inBar = s % 16
  const section = SECTIONS[bar < 4 ? 0 : 1 + (Math.floor((bar - 4) / 8) % 4)]
  const loopBar = bar < 4 ? bar : (bar - 4) % 8
  const chord = CHORDS[loopBar]
  const beat = inBar % 4 === 0

  // Drums
  if (section !== 'intro') {
    if (inBar === 0 || inBar === 8 || (section === 'B' && inBar === 10)) kick(t)
    if (inBar === 4 || inBar === 12) hit(t, { dur: 0.16, vol: 0.22, type: 'bandpass', freq: 1800, q: 0.8 })
    if (inBar % 4 === 2) hit(t, { dur: 0.05, vol: 0.1, type: 'highpass', freq: 7000 })
    if (section === 'B' && inBar % 2 === 1) hit(t, { dur: 0.03, vol: 0.04, type: 'highpass', freq: 9000 })
  } else if (inBar === 0) {
    kick(t)
  }

  // Bass: root on the beat, octave bounce between.
  const root = chord[0]
  if (beat) note(t, root, { type: 'triangle', dur: sixteenth * 3, vol: 0.24 })
  else if (inBar % 4 === 2 && section !== 'intro') note(t, root + 12, { type: 'triangle', dur: sixteenth * 1.5, vol: 0.12 })

  // Offbeat chord stabs (pad swell in the intro).
  if (section === 'intro') {
    if (inBar === 0) for (const m of chord.slice(1)) note(t, m, { type: 'sine', dur: sixteenth * 15, vol: 0.05, attack: 0.4 })
  } else if (inBar % 4 === 2) {
    for (const m of chord.slice(1)) note(t, m, { type: 'square', dur: 0.09, vol: 0.022 })
  }

  // Lead on eighth notes: a marimba-like pluck (A) or a brighter bell (B).
  if (section !== 'intro' && inBar % 2 === 0) {
    const mel = section === 'A' ? MELODY_A : MELODY_B
    const m = mel[loopBar][inBar / 2]
    if (m > 0) {
      if (section === 'A') note(t, m, { type: 'sine', dur: 0.32, vol: 0.16, octaveVol: 0.05 })
      else note(t, m, { type: 'triangle', dur: 0.4, vol: 0.12, octaveVol: 0.07 })
    }
  }
}

function startMusic() {
  musicBus.gain.setTargetAtTime(musicOn ? AUDIO.music : 0, ctx.currentTime, 1.5)
  nextTime = ctx.currentTime + 0.1
  setInterval(() => {
    if (!ctx || ctx.state !== 'running') return
    const sixteenth = 60 / AUDIO.bpm / 4
    // A long stall (background tab) would schedule a burst; skip ahead instead.
    if (nextTime < ctx.currentTime - 0.2) nextTime = ctx.currentTime + 0.05
    while (nextTime < ctx.currentTime + 0.15) {
      scheduleStep(step, nextTime)
      step++
      nextTime += sixteenth
    }
  }, 30)
}

// --- Ambience ------------------------------------------------------------------------
function startAmbience() {
  // Wind: looped noise through a slowly wandering low-pass.
  const s = ctx.createBufferSource()
  s.buffer = noiseBuf
  s.loop = true
  const f = ctx.createBiquadFilter()
  f.type = 'lowpass'
  f.frequency.value = 420
  const g = ctx.createGain()
  g.gain.value = 0.07
  const lfo = ctx.createOscillator()
  const lfoGain = ctx.createGain()
  lfo.frequency.value = 0.07
  lfoGain.gain.value = 180
  lfo.connect(lfoGain).connect(f.frequency)
  s.connect(f).connect(g).connect(ambBus)
  s.start()
  lfo.start()

  const critter = () => {
    if (ctx.state === 'running' && sfxOn) {
      if (night < 0.5) chirp()
      else crickets()
    }
    setTimeout(critter, 1800 + Math.random() * 4200)
  }
  setTimeout(critter, 2500)
}

function chirp() {
  const base = 2400 + Math.random() * 1600
  const n = 2 + Math.floor(Math.random() * 4)
  for (let i = 0; i < n; i++) {
    tone({ type: 'sine', freq: base * jitter(0.08), freqEnd: base * 1.35, t: i * 0.11, dur: 0.07, vol: 0.05, bus: ambBus })
  }
}
function crickets() {
  const f = 4200 + Math.random() * 600
  for (let i = 0; i < 6; i++) tone({ type: 'sine', freq: f, t: i * 0.045, dur: 0.03, vol: 0.025, bus: ambBus })
}
