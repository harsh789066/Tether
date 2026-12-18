# TETHER - one-tap orbit game

Orbit an anchor, tap to release, catch the next anchor, outrun the rising void.
Modes: Daily Run (same seed for everyone), Endless, Live 1v1 matchmaking, Friend challenge (room code).

## Run locally
    npm install
    npm start          # http://localhost:3000
    npm test           # bot plays, server re-verifies, leaderboard + WebSocket tests

## How it works
- `public/sim.js` is a deterministic fixed-step simulation used by BOTH browser and server.
- A run is sent as (seed, list of release ticks). The server replays it and computes the score itself,
  so fake scores are rejected. Endless seeds are server-issued and single-use; the daily seed is fixed per UTC day.
- Accounts: scrypt-hashed passwords, random session tokens. Progress (best, games, skin, achievements) syncs after login.
- Offline: scores are queued on the device and submitted when the connection returns.
- Multiplayer: WebSocket server pairs players, shares a seed, relays live scores, verifies both replays, sends the result.
  A disconnect counts as a loss for the player who left.

## Deploy
Any Node 18+ host with WebSocket support and a persistent disk works (Render, Railway, Fly.io, a VPS).
1. Push this folder to GitHub. Create a Web Service: build `npm install`, start `npm start`.
2. Set `DB_FILE` to a path on the persistent disk (e.g. `/data/tether.json`). The platform sets `PORT`.
3. Serve over HTTPS (the client automatically uses `wss://`). Put Cloudflare in front for caching and DDoS protection.

## Before real scale (honest limits)
- `data.json` storage is fine for a launch/prototype. Move users and boards to PostgreSQL (or SQLite/Redis) before heavy traffic.
- Sessions are in memory (users must log in again after a restart); store them in the DB/Redis.
- Matchmaking is a single FIFO queue, one server process. For many servers add Redis pub/sub and skill-based matching (Elo).
- No email, password reset, moderation or profanity filter for names yet.
- Basic per-IP rate limiting only. Add a proper limiter and bot protection.
- Music/sound are synthesized; add real art/audio and run privacy/age-rating checks before a public launch.

## Fair monetisation plan (not implemented)
Cosmetic trail/anchor skins and themes, an optional supporter subscription (badge + extra cosmetics),
and non-intrusive rewarded ads only between runs. No purchase ever changes physics, difficulty or scoring.
