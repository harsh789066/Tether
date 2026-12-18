// End-to-end test: bot plays the shared sim, server re-verifies, leaderboard + WebSocket match.
const { spawn } = require('child_process'), WebSocket = require('ws'), Sim = require('./public/sim.js'), assert = require('assert');
const PORT = 3111, B = 'http://localhost:' + PORT;
function bot(seed) { // clones state each tick and taps if a release leads to a new capture
  const s = Sim.create(seed), rel = [];
  while (!s.dead) { let tap = false;
    if (s.mode === 'orbit') { Sim.anchor(s, s.cur + 8); const c = Object.assign({}, s); Sim.step(c, true);
      const before = s.best; for (let i = 0; i < 120 && !c.dead && c.mode === 'fly'; i++) Sim.step(c, false);
      tap = !c.dead && c.best > before && c.cur === s.cur + 1; }
    Sim.step(s, tap); if (tap) rel.push(s.tick); }
  return { s, rel };
}
const post = (p, b) => fetch(B + p, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(b) }).then(async r => [r.status, await r.json()]);
(async () => {
  const srv = spawn('node', ['server.js'], { env: { ...process.env, PORT, DB_FILE: '/tmp/tether-test.json' }, stdio: 'inherit' });
  await new Promise(r => setTimeout(r, 800));
  try {
    const user = 'bot' + Date.now() % 1e5;
    let [c, a] = await post('/api/auth', { name: user, pass: 'secret1', create: true }); assert.equal(c, 200);
    [c] = await post('/api/auth', { name: user, pass: 'wrongpw', create: false }); assert.equal(c, 401);
    const { seed } = await (await fetch(B + '/api/start?mode=endless')).json();
    const { s, rel } = bot(seed); console.log('bot score', s.score, 'ticks', s.tick, 'releases', rel.length); assert(s.score > 0);
    let r; [c, r] = await post('/api/score', { token: a.token, mode: 'endless', seed, releases: rel }); assert.equal(c, 200);
    assert.equal(r.score, s.score, 'server score must equal client sim'); console.log('verified score', r.score, 'rank', r.rank);
    [c] = await post('/api/score', { token: a.token, mode: 'endless', seed, releases: rel }); assert.equal(c, 400); // seed is single-use
    [c] = await post('/api/score', { token: a.token, mode: 'endless', seed: 12345, releases: rel }); assert.equal(c, 400); // unissued seed
    const top = (await (await fetch(B + '/api/board?mode=endless')).json()).top; assert(top.find(e => e.name === user)); console.log('leaderboard ok');
    // multiplayer: two sockets, quick match
    const mk = () => new Promise(res => { const w = new WebSocket('ws://localhost:' + PORT); w.msgs = []; w.on('message', m => w.msgs.push(JSON.parse(m))); w.on('open', () => res(w)); });
    const [w1, w2] = await Promise.all([mk(), mk()]); w1.send(JSON.stringify({ t: 'quick' })); await new Promise(r => setTimeout(r, 100)); w2.send(JSON.stringify({ t: 'quick' }));
    await new Promise(r => setTimeout(r, 300)); const m1 = w1.msgs.find(m => m.t === 'match'); assert(m1, 'match found');
    const good = bot(m1.seed); w1.send(JSON.stringify({ t: 'done', releases: good.rel })); w2.send(JSON.stringify({ t: 'done', releases: [] }));
    await new Promise(r => setTimeout(r, 400)); const res1 = w1.msgs.find(m => m.t === 'result'); assert(res1 && res1.win, 'player 1 wins'); console.log('multiplayer ok', res1);
    // friend room
    const f1 = await mk(); f1.send(JSON.stringify({ t: 'create' })); await new Promise(r => setTimeout(r, 150)); const code = f1.msgs.find(m => m.t === 'code').code;
    const f2 = await mk(); f2.send(JSON.stringify({ t: 'join', code })); await new Promise(r => setTimeout(r, 200)); assert(f2.msgs.find(m => m.t === 'match')); console.log('friend room ok');
    console.log('ALL TESTS PASSED'); [w1, w2, f1, f2].forEach(w => w.close());
  } catch (e) { console.error('FAIL', e); process.exitCode = 1; } finally { srv.kill(); }
})();
