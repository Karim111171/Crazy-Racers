/* An online room: who sits where, and the messages between the creator's device (which runs the table, see
   table.js) and the other players. No screen code here.

   Private messages (cards, questions, answers) are encrypted between the creator's device and ONE player
   (ECDH keys + AES-GCM, built into browsers), so the other players of the room cannot read or forge them.

   const host  = await CRRoom.createRoom({connect, boards, name, lang, handlers, save});
   const again = await CRRoom.resumeRoom({connect, boards, saved, handlers, save});     // after a reload
   const guest = await CRRoom.joinRoom({connect, code, name, identity, handlers});

   handlers: onLobby(lobby, mySeat)  onGame(tableMessage)  onStatus('online'|'offline')  onHost(present)
             onError('notfound'|'full'|'started'|'closed')                                                    */
(function (root) {
'use strict';
const node = typeof module !== 'undefined' && module.exports;
const CR = node ? require('../engine.js') : root.CR, CRTable = node ? require('./table.js') : root.CRTable;

const COLORS = ['orange', 'green', 'yellow', 'red', 'blue', 'purple'];
const BOT_LEVELS = ['none', 'amateur', 'pro'];
const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';   // no letters or figures that look alike
const GRACE_MS = 5000;                                 // a short drop in signal does not hand the car to a bot

// ---------- keys and private messages ----------
const subtle = () => root.crypto.subtle;
const random = n => root.crypto.getRandomValues(new Uint8Array(n));
const b64 = bytes => { let s = ''; for (let i = 0; i < bytes.length; i += 8192) s += String.fromCharCode(...bytes.subarray(i, i + 8192)); return root.btoa(s); };
const unb64 = text => Uint8Array.from(root.atob(text), c => c.charCodeAt(0));
const makeCode = () => Array.from(random(5), v => ALPHABET[v % ALPHABET.length]).join('');
const cleanCode = text => String(text || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 5);
const cleanName = text => String(text || '').replace(/\s+/g, ' ').trim().slice(0, 14);
async function newIdentity() {
  const pair = await subtle().generateKey({name: 'ECDH', namedCurve: 'P-256'}, true, ['deriveKey']);
  return {pid: b64(random(9)).replace(/[+/=]/g, 'x'), pub: await subtle().exportKey('jwk', pair.publicKey), priv: await subtle().exportKey('jwk', pair.privateKey)};
}
async function sharedKey(identity, otherPub) {
  const curve = {name: 'ECDH', namedCurve: 'P-256'};
  const priv = await subtle().importKey('jwk', identity.priv, curve, false, ['deriveKey']);
  const pub = await subtle().importKey('jwk', otherPub, curve, false, []);
  return subtle().deriveKey({name: 'ECDH', public: pub}, priv, {name: 'AES-GCM', length: 256}, false, ['encrypt', 'decrypt']);
}
async function seal(key, value) {
  const iv = random(12), data = await subtle().encrypt({name: 'AES-GCM', iv}, key, new TextEncoder().encode(JSON.stringify(value)));
  return {iv: b64(iv), data: b64(new Uint8Array(data))};
}
async function unseal(key, box) {
  try { return JSON.parse(new TextDecoder().decode(await subtle().decrypt({name: 'AES-GCM', iv: unb64(box.iv)}, key, unb64(box.data)))); }
  catch { return null; }   // not for us, or forged
}
const samePub = (a, b) => !!a && !!b && a.x === b.x && a.y === b.y;
const chain = () => { let last = Promise.resolve(); return task => { last = last.then(task).catch(err => console.error(err)); return last; }; };

// ---------- the creator's side ----------
function hostRoom({connect, boards, identity, lobby, record, handlers, save, clock, pace}) {
  let channel = null, table = null, present = new Set(), closed = false;
  const keys = new Map(), outgoing = chain(), incoming = chain(), leaving = new Map();
  const seatOf = pid => lobby.seats.findIndex(s => s.kind === 'human' && s.pid === pid);
  const keyFor = async pid => { if (!keys.has(pid)) keys.set(pid, await sharedKey(identity, lobby.seats[seatOf(pid)].pub)); return keys.get(pid); };
  const keep = () => { if (save) save(closed ? null : {identity, lobby, record: table ? table.record : null}); };
  const shown = () => ({...lobby, seats: lobby.seats.map((s, i) => ({kind: s.kind, name: s.name || '', pid: s.pid || null, here: i === 0 || (s.pid ? present.has(s.pid) : false)}))});
  function announce() {
    if (closed) return;
    channel.send('lobby', shown()); handlers.onLobby(shown(), 0); keep();
  }
  // table -> screens, in order
  function deliver(to, message) {
    const text = JSON.stringify(message);
    outgoing(async () => {
      if (closed) return;
      if (to === 'all') { handlers.onGame(JSON.parse(text)); channel.send('all', {m: JSON.parse(text)}); }
      else if (to === 0) handlers.onGame(JSON.parse(text));
      else { const pid = lobby.seats[to].pid; channel.send('to', {pid, box: await seal(await keyFor(pid), JSON.parse(text))}); }
    });
  }
  function onMessage(event, payload) {
    incoming(async () => {
      if (closed || !payload) return;
      if (event === 'join') {
        const {pid, pub} = payload; if (typeof pid !== 'string' || !pub || pid === identity.pid) return;
        const seat = seatOf(pid);
        if (seat < 0 && !lobby.started) {
          const free = lobby.seats.findIndex(s => s.kind === 'open');
          if (free >= 0) { let name = cleanName(payload.name) || 'Player ' + (free + 1); while (lobby.seats.some(s => s.name === name)) name = name.slice(0, 12) + ' ' + (free + 1);
            lobby.seats[free] = {kind: 'human', pid, pub: {kty: pub.kty, crv: pub.crv, x: pub.x, y: pub.y}, name}; }
        }
        announce();
      } else if (event === 'up') {
        const seat = seatOf(payload.from); if (seat < 0) return;
        const msg = await unseal(await keyFor(payload.from), payload.box || {}); if (!msg) return;   // only that player can write it
        if (msg.t === 'leave') {
          if (!lobby.started) { lobby.seats[seat] = {kind: 'open'}; keys.delete(payload.from); announce(); } else if (table) table.setConnected(seat, false);
        } else if (msg.t === 'sit') {
          if (!lobby.started && lobby.seats[msg.seat] && lobby.seats[msg.seat].kind === 'open') { lobby.seats[msg.seat] = lobby.seats[seat]; lobby.seats[seat] = {kind: 'open'}; announce(); }
        } else if (table) { if (msg.t === 'hello') table.setConnected(seat, true); table.receive(seat, msg); }
      }
    });
  }
  function onPresence(here) {
    const before = present; present = here;
    lobby.seats.forEach((s, seat) => {
      if (s.kind !== 'human' || seat === 0) return;
      if (here.has(s.pid)) { clearTimeout(leaving.get(s.pid)); leaving.delete(s.pid); if (table) table.setConnected(seat, true); }
      else if (!leaving.has(s.pid)) leaving.set(s.pid, setTimeout(() => { leaving.delete(s.pid); if (table && !present.has(s.pid)) table.setConnected(seat, false); }, GRACE_MS));
    });
    if ([...here].some(k => !before.has(k)) || [...before].some(k => !here.has(k))) announce();
  }
  function run() {
    table = CRTable.createTable({setup: record ? undefined : lobby.setup, record, boards, send: deliver, clock, pace, onRecord: () => keep()});
    table.start();
  }
  channel = connect('room-' + lobby.code, {presenceKey: identity.pid, onMessage, onPresence,
    onStatus: s => { handlers.onStatus && handlers.onStatus(s); if (s === 'online') announce(); }});
  const api = {
    host: true, code: lobby.code, seat: 0,
    get lobby() { return shown(); },
    setPlayers(n) { if (lobby.started) return; n = Math.max(2, Math.min(6, n | 0));
      const taken = lobby.seats.reduce((last, s, i) => s.kind === 'human' ? i : last, 0);   // never removes a player
      n = Math.max(n, taken + 1);
      while (lobby.seats.length < n) lobby.seats.push({kind: 'open'}); lobby.seats.length = n; announce(); },
    setSeat(i, kind) { const s = lobby.seats[i]; if (lobby.started || i === 0 || !s || !['open', 'random', ...BOT_LEVELS].includes(kind)) return;
      if (s.pid) keys.delete(s.pid); lobby.seats[i] = {kind}; announce(); },
    setSettings(change) { if (!lobby.started) { Object.assign(lobby.settings, change); announce(); } },
    start() {
      if (lobby.started) return;
      const seed = new Uint32Array(random(4).buffer)[0] % 2147483647, rng = CR.mulberry32(seed ^ 0x1234abc), {races, laps, circuit} = lobby.settings;
      // empty places become novice bots; "random" is drawn now
      lobby.seats = lobby.seats.map(s => s.kind === 'open' ? {kind: 'none'} : s.kind === 'random' ? {kind: BOT_LEVELS[Math.floor(rng() * 3)]} : s);
      let bots = 0;
      lobby.seats.forEach(s => { if (s.kind !== 'human') s.name = 'Bot ' + 'ABCDE'[bots++]; });
      const all = Object.keys(boards); let bag = [];
      lobby.boardKeys = Array.from({length: races}, () => { if (circuit !== 'random' && boards[circuit]) return circuit;
        if (!bag.length) bag = all.map(k => [rng(), k]).sort((a, b) => a[0] - b[0]).map(x => x[1]); return bag.pop(); });
      lobby.setup = {seats: lobby.seats.map((s, i) => ({name: s.name, color: COLORS[i], kind: s.kind})), rules: {races, laps}, boardKeys: lobby.boardKeys, seed, lang: lobby.lang, turnMs: CRTable.TURN_MS};
      lobby.started = true; announce(); run();
      lobby.seats.forEach((s, i) => { if (s.kind === 'human' && i && !present.has(s.pid)) table.setConnected(i, false); });
    },
    send(message) { if (table) incoming(async () => table.receive(0, message)); },   // the creator's own answers
    leave() { closed = true; if (table) table.stop(); channel.send('lobby', {...shown(), closed: true}); if (save) save(null); leaving.forEach(clearTimeout); const c = channel; setTimeout(() => c.close(), 300); },
    // freezes the room without closing it (the page is going away); resumeRoom brings it back
    drop() { closed = true; if (table) table.stop(); leaving.forEach(clearTimeout); channel.close(); },
    get table() { return table; }
  };
  if (lobby.started) run();   // coming back to a game in progress
  return api;
}
async function createRoom({connect, boards, name, lang, handlers, save, clock, pace, code}) {
  const identity = await newIdentity();
  const lobby = {code: code || makeCode(), hostPid: identity.pid, hostPub: identity.pub, lang: lang === 'fr' ? 'fr' : 'en', started: false, boardKeys: null, setup: null,
    settings: {races: 1, laps: 3, circuit: 'random'}, seats: [{kind: 'human', pid: identity.pid, name: cleanName(name) || 'Player 1'}, {kind: 'open'}]};
  return hostRoom({connect, boards, identity, lobby, handlers, save, clock, pace});
}
async function resumeRoom({connect, boards, saved, handlers, save, clock, pace}) {
  return hostRoom({connect, boards, identity: saved.identity, lobby: saved.lobby, record: saved.record, handlers, save, clock, pace});
}

// ---------- a player who joins ----------
async function joinRoom({connect, code, name, identity, handlers, patience = 9000}) {
  const me = identity || await newIdentity();
  let channel = null, lobby = null, key = null, seat = -1, closed = false, hostHere = false, greeted = false;
  const incoming = chain(), outgoing = chain();
  const knock = () => channel.send('join', {pid: me.pid, pub: me.pub, name: cleanName(name)});
  const send = message => outgoing(async () => { if (key && !closed) channel.send('up', {from: me.pid, box: await seal(key, message)}); });
  const fail = reason => { if (closed) return; closed = true; clearInterval(again); clearTimeout(give); channel.close(); handlers.onError(reason); };
  // knocks until the creator answers; gives up if nobody does
  const again = setInterval(() => { if (!lobby) knock(); }, 1500);
  const give = setTimeout(() => { if (!lobby) fail('notfound'); }, patience);
  function onMessage(event, payload) {
    incoming(async () => {
      if (closed || !payload) return;
      if (event === 'lobby') {
        if (lobby && payload.hostPid !== lobby.hostPid) return;          // only the creator met first is believed
        if (!key) key = await sharedKey(me, payload.hostPub);
        lobby = payload; seat = lobby.seats.findIndex(s => s.pid === me.pid);
        if (lobby.closed) return fail('closed');
        if (seat < 0) { if (lobby.started) return fail('started'); if (!lobby.seats.some(s => s.kind === 'open')) return fail('full'); return; }
        handlers.onLobby(lobby, seat);
        if (lobby.started && !greeted) { greeted = true; send({t: 'hello'}); }
      } else if (seat < 0 || !lobby || !lobby.started) return;
      else if (event === 'all') handlers.onGame(payload.m);
      else if (event === 'to' && payload.pid === me.pid) { const m = await unseal(key, payload.box || {}); if (m) handlers.onGame(m); }
    });
  }
  channel = connect('room-' + cleanCode(code), {presenceKey: me.pid, onMessage,
    onPresence: here => { if (!lobby) return; const now = here.has(lobby.hostPid); if (now !== hostHere) { hostHere = now; handlers.onHost && handlers.onHost(now); if (now) greeted = false, knock(); } },
    onStatus: s => { handlers.onStatus && handlers.onStatus(s); if (s === 'online') { greeted = false; knock(); } }});
  knock();
  return {
    host: false, code: cleanCode(code), identity: me,
    get seat() { return seat; }, get lobby() { return lobby; },
    send,
    sit(i) { send({t: 'sit', seat: i}); },
    hello() { send({t: 'hello'}); },
    leave() { send({t: 'leave'}).then(() => setTimeout(() => { closed = true; channel.close(); }, 200)); clearInterval(again); clearTimeout(give); },
    drop() { closed = true; clearInterval(again); clearTimeout(give); channel.close(); }
  };
}

const api = {createRoom, resumeRoom, joinRoom, cleanCode, cleanName, makeCode, newIdentity, COLORS};
if (node) module.exports = api; else root.CRRoom = api;
})(typeof window !== 'undefined' ? window : globalThis);
