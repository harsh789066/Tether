// Deterministic game simulation. Shared by browser and Node so the server can re-verify any run.
(function (g) {
  const DT = 1 / 60, CAP = 60, OMEGA = 2.8, SPEED = 270, MAXTICKS = 60 * 900;
  function rng(a) { return () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
  function create(seed) {
    return { seed, r: rng(seed), A: [{ x: 200, y: 0 }], tick: 0, cur: 0, best: 0, mode: 'orbit', ang: 0, dir: 1, rad: 50,
      x: 250, y: 0, vx: 0, vy: 0, from: 0, ft: 0, dead: false, score: 0, perf: 0, streak: 0, maxStreak: 0, event: null };
  }
  function anchor(s, i) {
    while (s.A.length <= i) { const k = s.A.length, p = s.A[k - 1];
      s.A.push({ x: Math.min(340, Math.max(60, p.x + (s.r() * 2 - 1) * 150)), y: p.y - (110 + Math.min(60, k * 1.5)) }); }
    return s.A[i];
  }
  const voidY = t => 320 - (22 * t * DT + 0.35 * (t * DT) * (t * DT));
  function step(s, tap) {
    if (s.dead) return; s.tick++; s.event = null;
    if (s.mode === 'orbit') {
      const a = anchor(s, s.cur); s.ang += s.dir * OMEGA * DT;
      s.x = a.x + Math.cos(s.ang) * s.rad; s.y = a.y + Math.sin(s.ang) * s.rad;
      if (tap) { s.mode = 'fly'; s.from = s.cur; s.ft = 0; s.vx = -Math.sin(s.ang) * s.dir * SPEED; s.vy = Math.cos(s.ang) * s.dir * SPEED; s.event = 'release'; }
    } else {
      s.x += s.vx * DT; s.y += s.vy * DT; s.ft++;
      for (let j = Math.max(0, s.cur - 1); j <= s.cur + 3; j++) {
        if (j === s.from) continue; const a = anchor(s, j), dx = s.x - a.x, dy = s.y - a.y, d = Math.hypot(dx, dy);
        if (d < CAP) {
          s.cur = j; s.mode = 'orbit'; s.rad = Math.max(38, d); s.ang = Math.atan2(dy, dx); s.dir = (dx * s.vy - dy * s.vx) >= 0 ? 1 : -1;
          if (j > s.best) { s.best = j; const p = d < 44; s.score += 10 + (p ? 5 : 0);
            if (p) { s.perf++; s.streak++; s.maxStreak = Math.max(s.maxStreak, s.streak); s.event = 'perfect'; } else { s.streak = 0; s.event = 'catch'; } }
          break;
        }
      }
    }
    if (s.y > voidY(s.tick) || s.x < -60 || s.x > 460 || s.ft > 150 || s.tick >= MAXTICKS) { s.dead = true; s.event = 'dead'; }
  }
  function run(seed, releases) {
    const s = create(seed), set = new Set(releases);
    while (!s.dead) step(s, set.has(s.tick + 1));
    return s;
  }
  g.create = create; g.step = step; g.run = run; g.anchor = anchor; g.voidY = voidY; g.DT = DT; g.CAP = CAP; g.MAXTICKS = MAXTICKS;
})(typeof module !== 'undefined' ? module.exports : (window.Sim = {}));
