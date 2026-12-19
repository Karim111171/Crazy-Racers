// Plays whole online rooms (creator + friends) over a pretend network.   node tools/test_room.js
'use strict';
const CR = require('../engine.js'), Room = require('../online/room.js'), {createMirror} = require('../online/mirror.js');
require('../circuits.js');
const BOARDS = {classic: require('../board.json'), ...globalThis.CIRCUITS};
let failed = 0;
const check = (name, ok, detail) => { console.log((ok ? 'ok   ' : 'FAIL ') + name, ok || detail === undefined ? '' : detail); if (!ok) failed++; };
const sleep = ms => new Promise(r => setTimeout(r, ms));
const until = async (f, ms = 30000) => { const end = Date.now() + ms; while (!f()) { if (Date.now() > end) return false; await sleep(5); } return true; };

// a network in memory: everyone on a topic receives what the others send; "here" is who is connected
function network() {
  const topics = new Map(), heard = [];
  const tell = t => { const here = new Set([...t].map(c => c.key)); t.forEach(c => queueMicrotask(() => c.open && c.onPresence(new Set(here)))); };
  return {heard, connect(topic, o) {
    const t = topics.get(topic) || new Set(); topics.set(topic, t);
    const c = {key: o.presenceKey, open: true, ...o}; t.add(c);
    queueMicrotask(() => { if (!c.open) return; o.onStatus('online'); tell(t); });
    return {send(event, payload) { const text = JSON.stringify(payload); heard.push([event, text, c.key]); t.forEach(x => { if (x !== c) queueMicrotask(() => x.open && x.onMessage(event, JSON.parse(text))); }); },
      close() { c.open = false; t.delete(c); tell(t); }, raw: c};
  }};
}
// a screen: keeps a mirror and answers its own questions like a novice bot
function screen(label) {
  const s = {label, lobby: null, seat: -1, mirror: null, room: null, errors: [], asked: 0, others: [], ended: false, silent: false};
  const bot = CR.makeBot('none', CR.mulberry32(3));
  s.handlers = {
    onLobby(lobby, seat) { s.lobby = lobby; s.seat = seat; },
    onGame(m) { if (!s.mirror) s.mirror = createMirror({boards: BOARDS, seat: s.seat}); if (m.t === 'hand' || m.t === 'ask') s.others.push(m);
      const got = s.mirror.apply(m);
      if (got.t === 'end') s.ended = true;
      if (got.type === 'raceEnd' || got.type === 'grid') s.room.send({t: 'ready'});
      if (got.t === 'ask' && !s.silent) { s.asked++; s.room.send({t: 'answer', id: got.ask.id, value: bot[got.ask.kind](got.ask.ctx)}); } },
    onError(e) { s.errors.push(e); }, onStatus() {}, onHost(here) { s.hostHere = here; }
  };
  return s;
}
const fast = {pace: () => 0};

(async () => {
  const net = network(), a = screen('creator'), b = screen('friend B'), c = screen('friend C');
  let saved = null;
  a.room = await Room.createRoom({connect: net.connect, boards: BOARDS, name: 'Ana', lang: 'fr', handlers: a.handlers, save: s => { saved = s && JSON.parse(JSON.stringify(s)); }, ...fast});
  a.room.setPlayers(4);
  b.room = await Room.joinRoom({connect: net.connect, code: a.room.code.toLowerCase(), name: 'Ben', handlers: b.handlers});
  check('a friend joins with the code, in any letter case', await until(() => b.seat === 1 && a.lobby.seats[1].name === 'Ben'), JSON.stringify(a.lobby && a.lobby.seats));
  c.room = await Room.joinRoom({connect: net.connect, code: a.room.code, name: 'Ben', handlers: c.handlers});
  check('a second friend takes the next place, with a distinct name', await until(() => c.seat === 2 && a.lobby.seats[2].name !== 'Ben'), a.lobby.seats.map(s => s.name).join());
  c.room.sit(3); check('a friend can change place', await until(() => c.seat === 3 && a.lobby.seats[2].kind === 'open'));
  c.room.sit(1); await sleep(50); check('a taken place cannot be stolen', c.seat === 3 && b.seat === 1);
  a.room.setSeat(2, 'pro'); a.room.setPlayers(2); check('players are never removed by lowering the number', a.lobby.seats.length === 4, a.lobby.seats.length);
  a.room.setSettings({races: 2, laps: 2, circuit: 'random'});
  const nobody = screen('lost'); await Room.joinRoom({connect: net.connect, code: 'ZZZZZ', name: 'X', handlers: nobody.handlers, patience: 300});
  check('a wrong code is reported', await until(() => nobody.errors.includes('notfound'), 3000));
  const late = screen('late'); await Room.joinRoom({connect: net.connect, code: a.room.code, name: 'Late', handlers: late.handlers});
  check('a full room is reported', await until(() => late.errors.includes('full'), 3000), late.errors);

  // someone in the room tries to answer in another player's name
  const spy = net.connect('room-' + a.room.code, {presenceKey: 'spy', onMessage() {}, onPresence() {}, onStatus() {}});
  b.silent = true;
  a.room.start();
  check('the game starts for everyone', await until(() => b.mirror && c.mirror && b.mirror.G.players.length === 4));
  check('circuits are drawn, one per race', a.lobby.boardKeys.length === 2 && a.lobby.boardKeys.every(k => BOARDS[k]));
  check('a silent friend is waited for', await until(() => a.room.table.waitingFor && a.room.table.waitingFor.seat === 1));
  const w = a.room.table.waitingFor, before = a.room.table.record.answers.length;
  spy.send('up', {from: b.room.identity.pid, box: {iv: 'AAAAAAAAAAAAAAAA', data: 'AAAAAAAAAAAAAAAAAAAAAAAAAAAA'}});
  spy.send('up', {from: b.room.identity.pid, t: 'answer', id: w.id, value: {type: 'roll'}});
  await sleep(150);
  check('nobody can answer for another player', a.room.table.record.answers.length === before && a.room.table.waitingFor.id === w.id);
  b.silent = false; b.room.hello();
  check('the friend answers and the game goes on', await until(() => a.room.table.record.answers.length > before + 12));

  // the creator's page is closed and opened again
  const kept = saved; a.room.drop(); await sleep(60);
  check('friends notice that the creator is away', b.hostHere === false, b.hostHere);
  const a2 = screen('creator again'); a2.seat = 0;
  a2.room = await Room.resumeRoom({connect: net.connect, boards: BOARDS, saved: kept, handlers: a2.handlers, ...fast});
  check('the creator resumes where the game stood', await until(() => a2.mirror && a2.mirror.G.players.length === 4 && a2.room.table.record.answers.length >= kept.record.answers.length));
  // a friend closes the page and comes back with the same identity
  await until(() => a2.room.table.record.answers.length > kept.record.answers.length + 6);
  const id = c.room.identity; c.room.drop(); await sleep(30);
  const c2 = screen('friend C again'); c2.room = await Room.joinRoom({connect: net.connect, code: a2.room.code, name: 'Ben', identity: id, handlers: c2.handlers});
  check('a friend returns to the same car', await until(() => c2.seat === 3 && c2.mirror && c2.mirror.G.players.length === 4), c2.seat + ' ' + c2.errors);
  const stranger = screen('stranger'); await Room.joinRoom({connect: net.connect, code: a2.room.code, name: 'S', handlers: stranger.handlers});
  check('a newcomer cannot enter a started game', await until(() => stranger.errors.includes('started'), 3000), stranger.errors);

  check('the championship finishes on every screen', await until(() => a2.ended && b.ended && c2.ended, 60000), [a2.ended, b.ended, c2.ended].join());
  const real = a2.room.table.game.G, scores = G => JSON.stringify(G.players.map(p => [p.name, p.points, p.cash]));
  check('every screen shows the same result', [a2, b, c2].every(s => scores(s.mirror.G) === scores(real)));
  check('each screen sees its own cards only', [[a2, 0], [b, 1], [c2, 3]].every(([s, seat]) => s.mirror.G.players.every((p, i) => i === seat ? JSON.stringify(p.hand) === JSON.stringify(real.players[i].hand) : p.hand.every(x => x === null))));
  check('private messages cannot be read on the shared channel', net.heard.filter(([e, , from]) => (e === 'to' || e === 'up') && from !== 'spy').every(([, t]) => !/"(hand|ask|answer|value|ctx|kind)"/.test(t)) && net.heard.some(([e]) => e === 'to'));
  check('shared messages carry no cards', net.heard.filter(([e]) => e === 'all').every(([, t]) => !/"hand":\[\{|Deck/.test(t)));
  check('the friends really played', b.asked > 5 && c2.asked > 5, b.asked + ' ' + c2.asked);
  a2.room.leave();
  check('closing the room tells the friends', await until(() => b.errors.includes('closed'), 3000));
  console.log(failed ? failed + ' FAILED' : 'all room checks passed'); process.exit(failed ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
