/* The "table": runs ONE online game and talks to the players' screens through messages only.
   It has no screen and no network code of its own, so the same file works:
     - in the browser of the player who created the room (stage A, messages carried by Supabase),
     - on a game server (stage C), with nothing here to change.

   const table = CRTable.createTable({setup, boards, send, onRecord, record, clock, pace});
     setup     {seats:[{name, color, kind:'human'|'none'|'amateur'|'pro'}], rules:{races, laps},
                boardKeys:[one per race], seed, lang:'en'|'fr', turnMs}
     boards    {key: board}  the circuits
     send      (to, message)  to = 'all' (everyone sees it) or a seat number (that player only)
     onRecord  (answer)       called for every decision of a human seat; seed + decisions = the saved game
     record    {setup, answers}  resume a saved game: it is replayed instantly, then goes on
   table.start()                      runs the championship; the returned promise ends with it
   table.receive(seat, message)       {t:'answer', id, value}  {t:'ready'}  {t:'hello'}
   table.setConnected(seat, bool)     a bot plays for a seat that is away
   table.stop()                       freezes the game (another device or server takes over from the record)

   Messages to 'all':  state, event, waiting, end.   Messages to one seat: hand, ask, closed, refused, and state on 'hello'.
   Nothing sent to 'all' contains anybody's cards or the order of the decks. */
(function (root) {
'use strict';
const CR = typeof module !== 'undefined' && module.exports ? require('../engine.js') : root.CR;

const TURN_MS = 30000;   // thinking time of one turn
const MIN_ASK_MS = 7000; // a question met after the roll (pit lane, Chance, sponsor, discard) gets at least this long
// time left between two events so that every screen can show them (milliseconds)
const PACE = {raceStart:1500, drawStart:800, turnStart:300, roll:900, move:240, event:1900, card:1200, hire:900,
  draw:300, sponsorBuy:300, bankrupt:1500, finish:1400, grid:2200, sponsorsPlaced:300, raceGo:900, gridRoll:3200};

const KINDS = ['cardPhase', 'pitEntry', 'useChance', 'buySponsor', 'placeSponsors', 'discard'];
const yesNo = v => typeof v === 'boolean' ? v : undefined;
const whole = v => Number.isInteger(v) && v >= 0;
// what a screen may answer; undefined means "not an answer". The game rules themselves check the rest.
const VALID = {
  cardPhase(v) {
    if (!v || typeof v !== 'object') return undefined;
    if (v.type === 'roll' || v.type === 'hire') return {type: v.type};
    if (v.type !== 'play' || !whole(v.card) || !(v.target == null || whole(v.target)) || !(v.fix == null || typeof v.fix === 'string')) return undefined;
    const a = {type: 'play', card: v.card}; if (v.target != null) a.target = v.target; if (v.fix != null) a.fix = v.fix; return a;
  },
  pitEntry: yesNo, useChance: yesNo, buySponsor: yesNo,
  placeSponsors: v => Array.isArray(v) && v.length <= 12 && v.every(whole) ? v.slice() : undefined,
  discard: (v, ctx) => whole(v) && v < ctx.hand.length ? v : undefined
};

const realClock = {now: () => Date.now(), setTimeout: (f, ms) => setTimeout(f, ms), clearTimeout: t => clearTimeout(t)};
const never = () => new Promise(() => {});

function createTable(opts) {
  const record = opts.record || null;
  const setup = JSON.parse(JSON.stringify(record ? record.setup : opts.setup));
  const clock = opts.clock || realClock, turnMs = setup.turnMs || TURN_MS;
  const pace = opts.pace || (type => PACE[type] || 0);
  const rng = CR.mulberry32(setup.seed);
  const boards = setup.boardKeys.map(k => { if (!opts.boards[k]) throw new Error('Unknown circuit: ' + k); return opts.boards[k]; });
  const humans = setup.seats.map((s, i) => s.kind === 'human' ? i : -1).filter(i => i >= 0);
  const answers = [], replay = record ? record.answers.slice() : [];
  const away = new Set(), budget = {}, lastHand = {};
  let replaying = replay.length > 0, stopped = false, seq = 0, asks = 0, pending = null, waitingReady = null, game = null, over = null;

  // ---------- what the screens are told ----------
  // players become {$p: seat} inside messages; agents and functions are never sent
  function pack(v) {
    if (!v || typeof v !== 'object') return v;
    if (game && game.G.players.includes(v)) return {$p: v.id};
    if (Array.isArray(v)) return v.map(pack);
    const o = {};
    for (const [k, x] of Object.entries(v)) if (typeof x !== 'function' && k !== 'agent' && k !== 'G') o[k] = pack(x);
    return o;
  }
  function view() {
    const G = game.G;
    return {
      race: G.race, round: G.round, phase: G.phase, need: G.need, elim: G.elim, rules: G.rules,
      boardKey: setup.boardKeys[Math.max(0, G.race - 1) % setup.boardKeys.length],
      plots: G.plots.map(x => ({...x})), log: G.log.slice(-40), logLength: G.log.length,
      players: G.players.map(p => { const o = {}; for (const [k, x] of Object.entries(p)) if (k !== 'agent') o[k] = JSON.parse(JSON.stringify(x === undefined ? null : x));
        o.hand = p.hand.map(() => null); return o; }),   // how many cards, never which
      lastResult: G.lastResult ? pack(G.lastResult) : null, final: G.final ? G.final.map(p => p.id) : null
    };
  }
  function syncHands(force) {
    for (const seat of humans) {
      const hand = game.G.players[seat].hand, text = JSON.stringify(hand);
      if (force === seat || lastHand[seat] !== text) { lastHand[seat] = text; opts.send(seat, {t: 'hand', seq, hand: JSON.parse(text)}); }
    }
  }
  const snapshot = () => ({t: 'state', seq, view: view()});

  async function emit(type, data) {
    if (stopped) return never();
    if (type === 'turnStart') budget[data.p.id] = turnMs;
    seq++;
    if (replaying) return;
    syncHands();
    const shown = {...data};
    if (type === 'draw') delete shown.card;               // which card was drawn is the player's secret
    opts.send('all', {t: 'event', seq, type, data: pack(shown), view: view()});
    // after a race, everyone reads the results before the next one starts; the same after the draw of the first grid
    if (type === 'raceEnd' || (type === 'grid' && game.G.race === 1)) await resultsRead();
    else { const ms = pace(type); if (ms > 0) await new Promise(done => clock.setTimeout(done, ms)); }
    if (stopped) return never();
  }
  function resultsRead() {
    const need = new Set(humans.filter(s => !away.has(s)));
    if (!need.size) return Promise.resolve();
    return new Promise(done => {
      const finish = () => { clock.clearTimeout(timer); waitingReady = null; done(); };
      const timer = clock.setTimeout(finish, turnMs);
      waitingReady = seat => { need.delete(seat); if (!need.size) finish(); };
      opts.send('all', {t: 'waiting', seat: null, msLeft: turnMs});
    });
  }

  // ---------- decisions ----------
  // played for a seat that is away: it uses its cards but never hires
  const standIn = CR.makeBot('none', CR.mulberry32(setup.seed ^ 0x5a5a5a));
  const onTimeOut = {
    cardPhase: () => ({type: 'roll'}),
    pitEntry: c => c.pts >= c.pitCost,   // repairing costs nothing: go in when the points allow it
    useChance: () => false, buySponsor: () => false, placeSponsors: () => [],   // never spends a card or money
    discard: c => standIn.discard(c)
  };
  function keep(seat, kind, value, how) {
    const entry = {seat, kind, value, how};
    answers.push(entry); if (opts.onRecord) opts.onRecord(entry, answers.length - 1);
    return value;
  }
  function decide(seat, kind, ctx) {
    if (stopped) return never();
    if (replay.length) {
      const old = replay.shift();
      if (old.seat !== seat || old.kind !== kind) throw new Error('The saved game does not match: decision ' + answers.length);
      answers.push(old);
      if (!replay.length) { replaying = false; Promise.resolve().then(() => { if (!stopped) { opts.send('all', snapshot()); syncHands(); } }); }
      return Promise.resolve(old.value);
    }
    // placing sponsors happens between turns and has its own time
    if (kind === 'placeSponsors' || budget[seat] === undefined) budget[seat] = turnMs;
    if (away.has(seat)) return Promise.resolve(keep(seat, kind, standIn[kind](ctx), 'away'));
    const ms = kind === 'cardPhase' ? budget[seat] : Math.max(budget[seat], MIN_ASK_MS);
    if (ms <= 0) return Promise.resolve(keep(seat, kind, onTimeOut[kind](ctx), 'time'));
    return new Promise(resolve => {
      const id = ++asks, started = clock.now();
      const finish = (value, how) => {
        if (!pending || pending.id !== id) return;
        clock.clearTimeout(timer); pending = null;
        budget[seat] = Math.max(0, budget[seat] - (clock.now() - started));
        if (how !== 'player') opts.send(seat, {t: 'closed', id, reason: how});   // takes the question off the screen
        resolve(keep(seat, kind, value, how));
      };
      const timer = clock.setTimeout(() => finish(onTimeOut[kind](ctx), 'time'), ms);
      pending = {id, seat, kind, ctx, finish, deadline: started + ms};
      syncHands();
      opts.send('all', {t: 'waiting', seat, msLeft: ms, view: view()});
      sendAsk();
    });
  }
  function sendAsk() {
    const {id, seat, kind, ctx, deadline} = pending;
    opts.send(seat, {t: 'ask', id, kind, ctx: pack(ctx), msLeft: Math.max(0, deadline - clock.now())});
  }
  const seatAgent = seat => Object.fromEntries(KINDS.map(kind => [kind, ctx => decide(seat, kind, ctx)]));

  // ---------- the outside world ----------
  function receive(seat, msg) {
    if (stopped || !game || !humans.includes(seat) || !msg) return;
    if (msg.t === 'hello') {          // a screen (re)joins: everything it may know, and its question if one is waiting
      away.delete(seat);
      if (replaying) return;
      opts.send(seat, snapshot()); syncHands(seat);
      if (over) opts.send(seat, over); else if (pending && pending.seat === seat) sendAsk();
    } else if (msg.t === 'ready') {
      if (waitingReady) waitingReady(seat);
    } else if (msg.t === 'answer') {
      if (!pending || pending.seat !== seat || pending.id !== msg.id) return opts.send(seat, {t: 'refused', id: msg.id, reason: 'late'});
      const value = VALID[pending.kind](msg.value, pending.ctx);
      if (value === undefined) return opts.send(seat, {t: 'refused', id: msg.id, reason: 'invalid'});
      pending.finish(value, 'player');
    }
  }
  function setConnected(seat, connected) {
    if (connected) away.delete(seat);
    else { away.add(seat); if (waitingReady) waitingReady(seat); }
  }

  const players = setup.seats.map((s, i) => ({name: s.name, color: s.color, isBot: s.kind !== 'human',
    agent: s.kind === 'human' ? seatAgent(i) : CR.makeBot(s.kind, rng)}));
  game = CR.createGame({boards, rng, lang: setup.lang, rules: setup.rules, players, hooks: {emit}});

  return {
    start() {
      if (!replaying) { opts.send('all', snapshot()); syncHands(); }
      return game.runChampionship().then(final => {
        if (stopped) return never();
        over = {t: 'end', seq: ++seq, view: view()}; opts.send('all', over); return final;
      });
    },
    receive, setConnected,
    stop() { stopped = true; if (pending) pending = null; },
    get record() { return {setup: JSON.parse(JSON.stringify(setup)), answers: answers.slice()}; },
    get waitingFor() { return pending && {seat: pending.seat, kind: pending.kind, id: pending.id}; },
    game
  };
}

const api = {createTable, TURN_MS, MIN_ASK_MS, PACE};
if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.CRTable = api;
})(typeof window !== 'undefined' ? window : globalThis);
