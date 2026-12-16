---
canDie: false
videoItems: true
hasScore: true
clientDir: .
buildCommand: npm run build
distDir: dist
notApplicable:
  - "Death screen and revive ads: the player cannot die (falling off the map just respawns)."
  - "Gems, game store: nothing in this game is sold for Gems (project rule)."
---
# Bloxity integration notes

SDK calls live in `src/bloxity.js`; the game wiring is `src/integrations.js`. Server-side identity,
badges, player stats, game events, ad-token checks, score limits, leaderboard reports, video items and
the Open Rooms reporter are in the backend.
