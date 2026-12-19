// Plays online games with pretend players and a pretend network, and checks the rules of online play.
//   node tools/test_online.js
'use strict';
const CR = require('../engine.js'), {createTable, TURN_MS, MIN_ASK_MS} = require('../online/table.js'), {createMirror} = require('../online/mirror.js');
require('../circuits.js');
const BOARDS = {classic: require('../board.json'), ...globalThis.CIRCUITS}, KEYS = Object.keys(BOARDS), COLORS = ['orange', 'green', 'yellow', 'red', 'blue', 'purple'];
let failed = 0; const checks = {};
const check = (name, ok, detail) => { const c = checks[name] = checks[name] || {ok: 0, bad: 0}; if (ok) c.ok++; else { c.bad++; failed++; if (c.bad < 4) console.log('FAIL', name, detail === undefined ? '' : detail); } };

// a clock that jumps to the next timer instead of waiting
function fakeClock() {
  let now = 0, n = 0; const timers = new Map();
  return {now: () => now, setTimeout(f, ms) { timers.set(++n, {at: now + ms, f}); return n; }, clearTimeout(id) { timers.delete(id); },
    async run(promise) { let result, done = false; promise.then(r => { result = r; done = true; }, e => { result = e; done = true; });
      for (let quiet = 0; !done;) { await new Promise(setImmediate); if (done) break;
        const next = [...timers.entries()].sort((a, b) => a[1].at - b[1].at || a[0] - b[0])[0];
        if (next) { timers.delete(next[0]); now = Math.max(now, next[1].at); next[1].f(); quiet = 0; } else if (++quiet > 20) return {stuck: true}; }
      if (result instanceof Error) throw result; return result; }};
}

function makeSetup(seed, kinds, races = 3, laps = 3, lang = 'en') {
  return {seats: kinds.map((kind, i) => ({name: 'P' + i, color: COLORS[i], kind})), rules: {races, laps},
    boardKeys: Array.from({length: races}, (_, i) => KEYS[(seed + i) % KEYS.length]), seed, lang};
}
// the screens: each answers from its own mirror only. behaviour(seat, ask) may return 'silent'
function connect(setup, clock, extra = {}) {
  const screens = {}, sent = [];
  setup.seats.forEach((s, seat) => { if (s.kind === 'human') screens[seat] = {mirror: createMirror({boards: BOARDS, seat}), bot: CR.makeBot('none', CR.mulberry32(1)), asks: [], events: 0, refused: []}; });
  const link = {table: null, screens, sent};
  link.send = (to, msg) => {
    const text = JSON.stringify(msg); sent.push([to, text]);
    for (const [seat, screen] of Object.entries(screens)) {
      if (to !== 'all' && +seat !== to) continue;
      const got = screen.mirror.apply(JSON.parse(text));          // through text, as over a network
      if (got.t === 'event') { screen.events++; if (got.type === 'raceEnd' || got.type === 'grid') queueMicrotask(() => link.table.receive(+seat, {t: 'ready'})); }
      if (got.t === 'refused') screen.refused.push(msg);
      if (got.t === 'ask') { screen.asks.push({...got.ask, at: clock.now()}); const table = link.table;
        queueMicrotask(() => { if (extra.behaviour && extra.behaviour(+seat, got.ask, link) === 'silent') return;
          table.receive(+seat, {t: 'answer', id: got.ask.id, value: screen.bot[got.ask.kind](got.ask.ctx)}); }); }
    }
  };
  return link;
}
const outcome = G => JSON.stringify({log: G.log, players: G.players.map(p => [p.name, p.points, p.cash, p.wins, p.hired, p.pos])});
async function playOnline(setup, extra = {}) {
  const clock = extra.clock || fakeClock(), link = extra.link || connect(setup, clock, extra);
  const table = createTable({setup, boards: BOARDS, send: link.send, clock, record: extra.record, onRecord: extra.onRecord});
  link.table = table; if (extra.before) extra.before(table);
  const result = await clock.run(table.start());
  return {table, link, clock, result};
}
async function playDirect(setup) {
  const rng = CR.mulberry32(setup.seed);
  const game = CR.createGame({boards: setup.boardKeys.map(k => BOARDS[k]), rng, lang: setup.lang, rules: setup.rules,
    players: setup.seats.map(s => ({name: s.name, color: s.color, isBot: s.kind !== 'human', agent: CR.makeBot(s.kind === 'human' ? 'none' : s.kind, rng)}))});
  await game.runChampionship(); return game;
}
const LINEUPS = [['human', 'human'], ['human', 'amateur'], ['human', 'human', 'pro'], ['human', 'none', 'human', 'amateur'], ['human', 'human', 'human', 'human', 'pro'], ['human', 'human', 'human', 'human', 'human', 'human'], ['pro', 'human', 'amateur', 'human', 'none', 'human']];

(async () => {
  for (let g = 0; g < 56; g++) {
    const setup = makeSetup(100 + g, LINEUPS[g % LINEUPS.length], 3, 3, g % 2 ? 'fr' : 'en');
    // 1. the same seed and the same decisions give exactly the same game as playing on one device
    const direct = await playDirect(setup), {table, link} = await playOnline(setup);
    check('online game ends', table.game.G.phase === 'done', g);
    check('online plays by the same rules as one device', outcome(table.game.G) === outcome(direct.G), g);
    // 2. every screen ends up knowing the right things
    for (const [seat, s] of Object.entries(link.screens)) {
      const G = table.game.G, M = s.mirror.G;
      check('screens show the real standings', JSON.stringify(M.players.map(p => [p.points, p.cash, p.pos, p.hand.length, p.problems])) === JSON.stringify(G.players.map(p => [p.points, p.cash, p.pos, p.hand.length, p.problems])), g);
      check('own cards are exact', JSON.stringify(M.players[seat].hand) === JSON.stringify(G.players[seat].hand), g);
      check('others’ cards are hidden', M.players.every(p => p.id === +seat || p.hand.every(c => c === null)));
      check('race log arrives complete', JSON.stringify(M.log) === JSON.stringify(G.log), g);
    }
    // 3. nothing broadcast to everyone gives away cards or deck order
    for (const [to, text] of link.sent) if (to === 'all') {
      const msg = JSON.parse(text);
      check('broadcasts carry no cards', !/Deck|Discard"/.test(text) && (!msg.view || msg.view.players.every(p => p.hand.every(c => c === null))) && !(msg.type === 'draw' && msg.data.card), text.slice(0, 200));
    }
    // 4. the table can be moved to another device or a server half way, from the saved decisions
    const full = table.record; if (full.answers.length > 6) {
      const cut = Math.floor(full.answers.length * (0.2 + (g % 5) * 0.15)), clock = fakeClock(), link2 = connect(setup, clock);
      let first, saved = [];
      first = createTable({setup, boards: BOARDS, clock, send: link2.send, onRecord: e => { saved.push(e); if (saved.length === cut) first.stop(); }});
      link2.table = first; await clock.run(first.start());
      const kept = JSON.parse(JSON.stringify({setup, answers: saved.slice(0, cut)}));
      const second = createTable({record: kept, boards: BOARDS, clock, send: link2.send}); link2.table = second;
      await clock.run(second.start());
      check('another device can take the table over', outcome(second.game.G) === outcome(table.game.G), `${g} after ${cut} of ${full.answers.length}`);
      for (const s of Object.values(link2.screens)) check('screens follow after a take-over', JSON.stringify(s.mirror.G.log) === JSON.stringify(second.game.G.log) && s.mirror.G.phase === 'done', g);
    }
  }

  // 5. thirty seconds: a player who never answers still lets the game finish, and nothing is spent for them
  {
    const setup = makeSetup(7, ['human', 'amateur', 'human'], 2, 2);
    const waits = []; let turnStart = 0;
    const {table, link, clock} = await playOnline(setup, {behaviour: seat => seat === 0 ? 'silent' : null});
    const mine = table.record.answers.filter(a => a.seat === 0);
    check('silent player: game still ends', table.game.G.phase === 'done');
    check('silent player: decided by the clock', mine.length > 0 && mine.every(a => a.how === 'time'), mine.slice(0, 3));
    check('silent player: never hires, buys or uses Chance', mine.every(a => a.kind !== 'cardPhase' || a.value.type === 'roll') && table.game.G.players[0].hired === 0 && mine.filter(a => a.kind === 'buySponsor' || a.kind === 'useChance').every(a => a.value === false));
    check('first question waits the full turn time', link.screens[0].asks[0].msLeft === TURN_MS, link.screens[0].asks[0].msLeft);
    check('no question longer than a turn', link.screens[0].asks.every(a => a.msLeft <= TURN_MS && (a.kind === 'cardPhase' || a.msLeft >= MIN_ASK_MS)));
    check('others answered in their own time', table.record.answers.filter(a => a.seat === 2).every(a => a.how === 'player'));
  }
  // 6. the turn's 30 seconds are shared: 20 s on the cards leaves 10 s for the question that follows
  {
    const setup = makeSetup(11, ['human', 'human'], 2, 2), clock = fakeClock();
    const seen = [];
    await playOnline(setup, {clock, behaviour: (seat, ask, link) => {
      if (seat !== 0) return null;
      if (ask.kind === 'cardPhase') { const t = link.table; clock.setTimeout(() => t.receive(0, {t: 'answer', id: ask.id, value: {type: 'roll'}}), 20000); seen.push('cards'); return 'silent'; }
      if (seen[seen.length - 1] === 'cards' && (ask.kind === 'pitEntry' || ask.kind === 'useChance' || ask.kind === 'buySponsor')) check('time is shared inside a turn', ask.msLeft === TURN_MS - 20000, ask.kind + ' ' + ask.msLeft);
      seen.push(ask.kind); return null; }});
  }
  // 7. a player who leaves is replaced by a bot at once, and gets the game back on return
  {
    const setup = makeSetup(23, ['human', 'human', 'pro'], 3, 3); let asked = 0, back = null, running;
    const {table, link} = await playOnline(setup, {behaviour: (seat, ask, l) => {
      if (seat !== 1) return null; asked++;
      if (asked === 4) { l.table.setConnected(1, false); return 'silent'; }                // leaves in the middle of a question
      return null; }, onRecord: e => { if (back === null && e.how === 'away') back = 0; if (back !== null && ++back === 25) queueMicrotask(() => { running.setConnected(1, true); running.receive(1, {t: 'hello'}); }); },
      before: t => { running = t; }});
    const how = table.record.answers.filter(a => a.seat === 1).map(a => a.how);
    check('away player: bot answers', how.includes('away'), how.slice(0, 10).join());
    check('returning player plays again', how.lastIndexOf('player') > how.indexOf('away'), how.join().slice(0, 300));
    check('returning player sees the right game', link.screens[1].mirror.G.phase === 'done' && JSON.stringify(link.screens[1].mirror.G.players[1].hand) === JSON.stringify(table.game.G.players[1].hand));
  }
  // 8. wrong, late or someone else's answers are refused and change nothing
  {
    const setup = makeSetup(31, ['human', 'human'], 1, 2); let tried = false;
    const direct = await playDirect(setup);
    const {table, link} = await playOnline(setup, {behaviour: (seat, ask, l) => {
      if (tried || ask.kind !== 'cardPhase') return null; tried = true; const t = l.table, other = 1 - seat;
      t.receive(other, {t: 'answer', id: ask.id, value: {type: 'roll'}});
      t.receive(seat, {t: 'answer', id: ask.id + 999, value: {type: 'roll'}});
      t.receive(seat, {t: 'answer', id: ask.id, value: {type: 'win'}});
      t.receive(seat, {t: 'answer', id: ask.id, value: {type: 'play', card: -1}});
      t.receive(seat, {t: 'answer', id: ask.id, value: 'roll'});
      t.receive(7, {t: 'answer', id: ask.id, value: {type: 'roll'}});
      check('still waiting after bad answers', t.waitingFor && t.waitingFor.id === ask.id);
      return null; }});
    check('bad answers are refused', Object.values(link.screens).reduce((n, s) => n + s.refused.length, 0) === 5);
    check('bad answers change nothing', outcome(table.game.G) === outcome(direct.G));
  }
  for (const [name, c] of Object.entries(checks)) console.log((c.bad ? 'FAIL ' : 'ok   ') + name.padEnd(48), c.ok + c.bad, 'checks');
  console.log(failed ? failed + ' FAILED' : 'all online checks passed'); process.exit(failed ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
