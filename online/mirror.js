/* What one player's screen knows of an online game, rebuilt from the table's messages (see table.js).
   The screens only ever use this, whether the table runs on a player's device or on a server.

   const mirror = CRMirror.createMirror({boards, seat});
   mirror.apply(message) -> {t, type, data, ask}   with players put back in place of their {$p: seat}
   mirror.G              the game as this player may see it (own cards visible, others only counted)
   mirror.progress(p)    how far a car has gone, for the standings                                   */
(function (root) {
'use strict';
const CR = typeof module !== 'undefined' && module.exports ? require('../engine.js') : root.CR;

function createMirror({boards, seat}) {
  const G = {players: [], log: [], plots: [], board: null, rules: {}, race: 0, round: 0, phase: 'setup'};
  let hand = [], seq = 0;

  const unpack = v => {
    if (!v || typeof v !== 'object') return v;
    if (Array.isArray(v)) return v.map(unpack);
    if (v.$p !== undefined) return G.players[v.$p];
    const o = {}; for (const [k, x] of Object.entries(v)) o[k] = unpack(x); return o;
  };
  const showHand = () => { const me = G.players[seat]; if (me) me.hand = hand.map(c => ({...c})); };

  function take(view) {
    const {players, log, logLength, lastResult, final, boardKey, ...rest} = view;
    Object.assign(G, rest);
    G.board = boards[boardKey]; G.boardKey = boardKey;
    // the same player objects are kept and updated, so that references held by a screen stay good
    players.forEach((p, i) => { G.players[i] = Object.assign(G.players[i] || {}, p); });
    showHand();
    // only the latest lines travel: add the ones not seen yet
    const first = logLength - log.length;
    if (G.log.length < first) G.log.length = first;
    log.forEach((line, i) => { G.log[first + i] = line; });
    G.lastResult = lastResult && unpack(lastResult);
    G.final = final && final.map(i => G.players[i]);
  }

  function apply(msg) {
    if (msg.t === 'hand') { hand = msg.hand; showHand(); return {t: 'hand'}; }
    if (msg.t === 'state') { seq = msg.seq; take(msg.view); return {t: 'state'}; }
    if (msg.t === 'event' || msg.t === 'end') {
      if (msg.seq <= seq) return {t: 'old'};      // already seen (a new device took over the table)
      seq = msg.seq; take(msg.view);
      return {t: msg.t, type: msg.type, data: unpack(msg.data)};
    }
    if (msg.t === 'waiting') { if (msg.view) take(msg.view); return {t: 'waiting', seat: msg.seat, msLeft: msg.msLeft}; }
    if (msg.t === 'ask') {
      const ctx = unpack(msg.ctx); ctx.G = G;
      if (msg.kind === 'discard') ctx.hand = ctx.p.hand;
      return {t: 'ask', ask: {id: msg.id, kind: msg.kind, ctx, msLeft: msg.msLeft}};
    }
    return {t: msg.t, id: msg.id, reason: msg.reason};
  }

  return {G, seat, apply, progress: p => CR.progressOn(G.board, p)};
}

const api = {createMirror};
if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.CRMirror = api;
})(typeof window !== 'undefined' ? window : globalThis);
