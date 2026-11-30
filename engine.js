/* Crazy Racers rules engine. Pure game logic, no DOM.
   Decisions come from "agents" (humans in the UI, bots in tests and the balance lab).
   All tunable numbers live in DEFAULT_RULES so the designer can change them without touching the code. */
(function (root) {
'use strict';

const DEFAULT_RULES = {
  laps: 3, races: 5, startCash: 10000, startCards: 3, maxHand: 5,
  sponsorCost: 1500,
  sponsorMaxPerCar: 2, sponsorMaxPlaced: 4, chanceFixCost: 2000,
  points:     [10, 8, 6, 5, 4, 3, 2, 1],
  prizes:     [10000, 8000, 6000, 5000, 4000, 3000, 2000, 1000],
  sponsorPay: [4000, 3500, 3000, 2500, 2000, 1500, 1000, 500],
  meccanos: [{hire: 2000, salary: 1000}, {hire: 3000, salary: 1500}, {hire: 4000, salary: 2000},
             {hire: 5000, salary: 2500}, {hire: 6000, salary: 3000}],
  extraCrossings: 1,            // cars start behind the line: finishing = laps + 1 crossings
  bonusSteps: 3, malusSteps: 3, maxRounds: 400,
  deck: { prob: {tire: 4, engine: 4, gear: 4}, fix: {tire: 3, engine: 3, gear: 3}, turbo: 5, chance: 8,
          drive: [[2, 2], [3, 3], [4, 1], [-2, 3], [-3, 3], [-4, 2]] }   // 48 cards, placeholder counts
};

const PIT_ENTRY_IDX = 37;       // main-track index of the cell where the pit lane branches off
const MAIN_LEN = 43, PIT_LEN = 7;

// ---- placeholder event cards (the 16 real ones are still to be designed) ----
const EVENTS = [
  {id: 'e1', fr: "Prime du stand : vous recevez 1 000 $.", text: 'Pit-wall bonus: you receive 1000.', cash: 1000},
  {id: 'e2', fr: "Excès de vitesse dans la voie des stands : payez 1 000 $.", text: 'Speeding in the pit lane: pay 1000.', cash: -1000},
  {id: 'e3', fr: "Surtaxe sur le carburant : payez 500 $.", text: 'Fuel surcharge: pay 500.', cash: -500},
  {id: 'e4', fr: "Droits télé : vous recevez 1 500 $.", text: 'TV rights: you receive 1500.', cash: 1500},
  {id: 'e5', fr: "Aspiration parfaite : avancez de 2 cases.", text: 'Perfect slipstream: move forward 2 squares.', move: 2},
  {id: 'e6', fr: "Huile sur la piste : reculez de 2 cases.", text: 'Oil on the track: move back 2 squares.', move: -2},
  {id: 'e7', fr: "Vent arrière : +3 points de déplacement à votre prochain tour.", text: 'Tailwind: +3 movement points on your next turn.', mod: 3},
  {id: 'e8', fr: "Vent de face : −2 points de déplacement à votre prochain tour.", text: 'Headwind: -2 movement points on your next turn.', mod: -2},
  {id: 'e9', fr: "Données des essais : piochez une carte Course.", text: 'Practice data: draw a Race card.', draw: 1},
  {id: 'e10', fr: "Matériel volé : défaussez une carte Course au hasard.", text: 'Equipment stolen: discard a random Race card.', lose: 1},
  {id: 'e11', fr: "Soirée des sponsors : vous recevez 2 000 $.", text: 'Sponsor party: you receive 2000.', cash: 2000},
  {id: 'e12', fr: "Contrôle fiscal : payez 1 500 $.", text: 'Tax audit: pay 1500.', cash: -1500},
  {id: 'e13', fr: "Heures supplémentaires : payez 500 $ par Mécano employé.", text: 'Overtime: pay 500 per mechanic you employ.', perMech: -500},
  {id: 'e14', fr: "Les fans vous acclament : +2 points de déplacement à votre prochain tour.", text: 'Fans cheer: +2 movement points on your next turn.', mod: 2},
  {id: 'e15', fr: "Subvention de recherche : vous recevez 1 000 $.", text: 'Research grant: you receive 1000.', cash: 1000},
  {id: 'e16', fr: "Averse : −3 points de déplacement à votre prochain tour.", text: 'Rain shower: -3 movement points on your next turn.', mod: -3}
];

const PROB_NAME = {tire: 'Worn tyre', engine: 'Engine problem', gear: 'Gearbox problem'};
const FIX_NAME = {tire: 'Tyre repaired', engine: 'Engine repaired', gear: 'Gearbox repaired'};
const PROB_FR = {tire: 'Pneu usé', engine: 'Problème moteur', gear: 'Problème boîte de vitesse'};
const FIX_FR = {tire: 'Pneu réparé', engine: 'Moteur réparé', gear: 'Boîte de vitesse réparée'};
const PART_FR = {tire: 'votre pneu', engine: 'votre moteur', gear: 'votre boîte de vitesse'};
function cardInfo(c, lang) {
  const fr = lang === 'fr', say = (en, french) => fr ? french : en;
  switch (c.t) {
    case 'prob': return {title: say(PROB_NAME, PROB_FR)[c.k], desc: say('Play on an opponent: they lose the white die until repaired.', 'À jouer contre un adversaire : plus de dé Blanc jusqu’à la réparation.'), kind: 'attack'};
    case 'fix': return {title: say(FIX_NAME, FIX_FR)[c.k], desc: say('Repairs your ' + c.k + ' problem.', 'Répare ' + PART_FR[c.k] + '.'), kind: 'fix'};
    case 'turbo': return {title: 'Turbo', desc: say('+5 movement points this turn.', '+5 points de déplacement pour ce tour.'), kind: 'boost'};
    case 'drive': return {title: say(c.n > 0 ? 'Good line +' + c.n : 'Bad line ' + c.n, c.n > 0 ? 'Conduite +' + c.n : 'Conduite −' + -c.n),
      desc: say((c.n > 0 ? 'Gives ' : 'Takes ') + Math.abs(c.n) + ' movement points to any driver on their next roll.',
        (c.n > 0 ? 'Ajoute ' : 'Retire ') + Math.abs(c.n) + ' points de déplacement au prochain lancer d’un pilote.'), kind: c.n > 0 ? 'boost' : 'attack'};
    case 'chance': return {title: 'Chance', desc: say('Step onto the next square when short of points, or clear a problem for 2000.', 'Avancer d’une case quand il manque des points, ou réparer un problème pour 2 000 $.'), kind: 'chance'};
  }
  return {title: '?', desc: '', kind: ''};
}

// ---- what the race log says, in each language ----
const dollars = n => String(n).replace(/\B(?=(\d{3})+(?!\d))/g, '\u00a0') + '\u00a0$';
const PROBLEM_WORD = {tire: 'pneu usé', engine: 'moteur', gear: 'boîte de vitesse'};
const LOG = {
  en: {
    tooMany: (n, card) => n + ' holds too many cards and discards ' + card + '.',
    dismiss: (n, v) => n + ' dismisses a mechanic (severance ' + v + ').',
    bankrupt: (n, why) => n + ' is bankrupt and out of the race (' + why + ').',
    salaries: (n, v) => n + ' pays salaries: ' + v + '.',
    dismissForPay: (n, v) => n + ' dismisses a mechanic to cover salaries (severance ' + v + ').',
    jump: (n, bonus, num, steps) => n + (bonus ? ' hits bonus ' + num + ' and advances ' : ' hits malus ' + num + ' and drops back ') + steps + ' squares.',
    sponsor: n => n + ' buys a Sponsor card.',
    draws: n => n + ' draws a Race card.',
    event: (n, ev) => n + ' draws an Event card: ' + ev.text,
    plays: (n, card, target) => n + ' plays ' + card + ' on ' + target + '.',
    repairs: (n, card) => n + ' repairs: ' + card + '.',
    turbo: n => n + ' plays Turbo (+5).',
    chanceFix: (n, v, k) => n + ' uses Chance and pays ' + v + ' to clear the ' + k + ' problem.',
    hires: (n, num, v) => n + ' hires mechanic #' + num + ' (' + v + ').',
    rolls: (n, dice, sum, bonus, capital) => n + ' rolls ' + dice + ' = ' + sum + (bonus ? (bonus > 0 ? ' +' : ' ') + bonus + ' (cards/events)' : '') + ' -> ' + capital + ' movement points.',
    chanceMove: n => n + ' uses Chance to step onto the next square.',
    pits: n => n + ' enters the pit lane: all problems fixed.',
    tie: (place, rolls) => 'Tie for place ' + place + ', dice roll: ' + rolls + '.',
    qualifying: () => '--- Qualifying lap ---',
    qualRoll: (n, dice, sum) => n + ' rolls ' + dice + ' = ' + sum + ' (qualifying lap, costs ignored).',
    race: (r, of) => '=== Race ' + r + ' of ' + of + ' ===',
    grid: (prev, list) => 'Grid' + (prev ? ' (result of race ' + prev + ')' : '') + ': ' + list,
    plots: (n, k) => n + ' places ' + k + ' sponsor plot(s).',
    flag: n => n + ' takes the chequered flag!',
    result: (r, list) => 'Race ' + r + ' result: ' + list,
    champion: n => 'Champion: ' + n
  },
  // written as "Name : …" so that any driver name reads correctly
  fr: {
    tooMany: (n, card) => n + ' : trop de cartes, « ' + card + ' » est défaussée.',
    dismiss: (n, v) => n + ' : un Mécano licencié (prime ' + dollars(v) + ').',
    bankrupt: (n, why) => n + ' : faillite, hors de la course.',
    salaries: (n, v) => n + ' : salaires payés, ' + dollars(v) + '.',
    dismissForPay: (n, v) => n + ' : un Mécano licencié pour payer les salaires (prime ' + dollars(v) + ').',
    jump: (n, bonus, num, steps) => n + ' : ' + (bonus ? 'bonus ' + num + ', avance de ' : 'malus ' + num + ', recule de ') + steps + ' cases.',
    sponsor: n => n + ' : achat d’une carte Sponsor.',
    draws: n => n + ' : pioche une carte Course.',
    event: (n, ev) => n + ' : carte Événement. ' + ev.fr,
    plays: (n, card, target) => n + ' : « ' + card + ' » sur ' + target + '.',
    repairs: (n, card) => n + ' : ' + card.toLowerCase() + '.',
    turbo: n => n + ' : Turbo (+5).',
    chanceFix: (n, v, k) => n + ' : carte Chance et ' + dollars(v) + ' pour réparer (' + PROBLEM_WORD[k] + ').',
    hires: (n, num, v) => n + ' : recrute le Mécano ' + num + ' (' + dollars(v) + ').',
    rolls: (n, dice, sum, bonus, capital) => n + ' : dés ' + dice + ' = ' + sum + (bonus ? (bonus > 0 ? ' +' : ' ') + bonus + ' (cartes/événements)' : '') + ' → ' + capital + ' points.',
    chanceMove: n => n + ' : carte Chance pour passer sur la case suivante.',
    pits: n => n + ' : entrée aux stands, tout est réparé.',
    tie: (place, rolls) => 'Égalité pour la place ' + place + ', lancer de dés : ' + rolls + '.',
    qualifying: () => '--- Tour de qualification ---',
    qualRoll: (n, dice, sum) => n + ' : dés ' + dice + ' = ' + sum + ' (qualification, sans les coûts).',
    race: (r, of) => '=== Course ' + r + ' sur ' + of + ' ===',
    grid: (prev, list) => 'Grille' + (prev ? ' (résultat de la course ' + prev + ')' : '') + ' : ' + list,
    plots: (n, k) => n + ' : ' + k + ' sponsor(s) placé(s).',
    flag: n => n + ' : drapeau à damier !',
    result: (r, list) => 'Résultat de la course ' + r + ' : ' + list,
    champion: n => 'Champion : ' + n
  }
};

function mulberry32(a) {
  return function () { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a);
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
}

// the shape of a circuit: number of squares, and where the pit lane leaves and rejoins the track
const layout = board => ({n: board.main.length, pits: board.pit.length,
  entry: board.pitEntry != null ? board.pitEntry : PIT_ENTRY_IDX, exit: board.pitExit != null ? board.pitExit : 1});

function fwd(T, pos, pit) {
  if (pos.path === 'main') {
    if (pos.idx === T.entry && pit) return {pos: {path: 'pit', idx: 0}, cross: 0};
    if (pos.idx === T.n - 1) return {pos: {path: 'main', idx: 0}, cross: 1};
    return {pos: {path: 'main', idx: pos.idx + 1}, cross: 0};
  }
  // the last pit square lies beyond the start line, so reaching it counts as crossing the line
  if (pos.idx < T.pits - 1) return {pos: {path: 'pit', idx: pos.idx + 1}, cross: pos.idx + 1 === T.pits - 1 ? 1 : 0};
  return {pos: {path: 'main', idx: T.exit}, cross: 0};
}
function back(T, pos) {
  if (pos.path === 'main') {
    if (pos.idx === 0) return {pos: {path: 'main', idx: T.n - 1}, cross: -1};
    return {pos: {path: 'main', idx: pos.idx - 1}, cross: 0};
  }
  if (pos.idx === 0) return {pos: {path: 'main', idx: T.entry}, cross: 0};
  return {pos: {path: 'pit', idx: pos.idx - 1}, cross: pos.idx === T.pits - 1 ? -1 : 0};
}
// a pit square expressed as the track square level with it, to compare positions
const idxEq = (T, pos) => pos.path === 'main' ? pos.idx : (pos.idx < T.pits - 1 ? Math.min(T.entry + pos.idx, T.n - 1) : 0);

function createGame(opts) {
  const rules = Object.assign({}, DEFAULT_RULES, opts.rules || {});
  // one circuit per race: opts.boards lists them in order (opts.board alone uses the same one every time)
  const boards = opts.boards && opts.boards.length ? opts.boards : [opts.board];
  let board = boards[0], T = layout(board);
  const rng = opts.rng || Math.random;
  const lang = opts.lang === 'fr' ? 'fr' : 'en', say = LOG[lang];
  const hooks = opts.hooks || {};
  const E = async (t, d) => { if (hooks.emit) await hooks.emit(t, d, G); };
  const shuffle = a => { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
  const cellAt = (pos) => (pos.path === 'main' ? board.main : board.pit)[pos.idx];

  const G = {
    rules, board, race: 0, round: 0, phase: 'setup', log: [], plots: [], elim: 0,
    players: opts.players.map((p, i) => ({
      id: i, name: p.name, color: p.color, agent: p.agent, isBot: !!p.isBot,
      cash: rules.startCash, points: 0, wins: 0, hand: [], sponsorCards: 0, hired: 0,
      problems: [], mods: [], bankrupt: false, elimOrder: 0, pos: {path: 'main', idx: T.n - 1},
      crossings: 0, finished: false, finishRound: 0, beyond: 0, grid: i, raceRank: 0, lastSum: 0
    })),
    courseDeck: [], courseDiscard: [], eventDeck: [], need: 0, trial: false
  };
  const P = G.players;
  const log = async msg => { if (!opts.noLog) G.log.push(msg); if (hooks.log) hooks.log(msg); };
  const agentOf = p => p.agent;

  function buildCourseDeck() {
    const d = [], k = rules.deck;
    for (const [kk, n] of Object.entries(k.prob)) for (let i = 0; i < n; i++) d.push({t: 'prob', k: kk});
    for (const [kk, n] of Object.entries(k.fix)) for (let i = 0; i < n; i++) d.push({t: 'fix', k: kk});
    for (let i = 0; i < k.turbo; i++) d.push({t: 'turbo'});
    for (let i = 0; i < k.chance; i++) d.push({t: 'chance'});
    for (const [n, c] of k.drive) for (let i = 0; i < c; i++) d.push({t: 'drive', n});
    return shuffle(d);
  }
  G.courseDeck = buildCourseDeck();
  G.eventDeck = shuffle(EVENTS.slice());

  function drawCourse() {
    if (!G.courseDeck.length) { G.courseDeck = shuffle(G.courseDiscard); G.courseDiscard = []; }
    return G.courseDeck.pop();
  }
  async function giveCourse(p, why) {
    const c = drawCourse(); if (!c) return;
    p.hand.push(c);
    if (p.hand.length > rules.maxHand) {
      const i = await agentOf(p).discard({G, p, hand: p.hand});
      const [x] = p.hand.splice(Math.max(0, Math.min(p.hand.length - 1, i | 0)), 1);
      G.courseDiscard.push(x);
      await log(say.tooMany(p.name, cardInfo(x, lang).title));
    }
    await E('draw', {p, card: c, why});
  }

  const secondDie = p => p.hired >= 5 ? 'green' : p.hired >= 3 ? 'orange' : 'red';
  const dieRoll = k => k === 'orange' ? 3 + Math.floor(rng() * 6) : k === 'green' ? 5 + Math.floor(rng() * 6) : 1 + Math.floor(rng() * 6);
  const salaryDue = p => { let s = 0; for (let i = 0; i < p.hired; i++) s += rules.meccanos[i].salary; return s; };

  // forced payment: fire mechanics for their severance if short, bankrupt if still short
  async function pay(p, amount, why, inRace) {
    if (amount <= 0) return true;
    while (p.cash < amount && p.hired > 0) {
      const prime = rules.meccanos[p.hired - 1].hire / 2; p.hired--; p.cash += prime;
      await log(say.dismiss(p.name, prime));
    }
    if (p.cash >= amount) { p.cash -= amount; return true; }
    p.cash = 0; p.hired = 0;
    if (inRace) { p.bankrupt = true; p.elimOrder = ++G.elim; await log(say.bankrupt(p.name, why)); await E('bankrupt', {p}); }
    return false;
  }
  // returns what was paid, and what came back from mechanics dismissed to afford it
  async function paySalaries(p) {
    let severance = 0, dismissed = 0;
    while (true) {
      const due = salaryDue(p);
      if (due === 0) return {salary: 0, severance, dismissed};
      if (p.cash >= due) { p.cash -= due; await log(say.salaries(p.name, due)); return {salary: due, severance, dismissed}; }
      const prime = rules.meccanos[p.hired - 1].hire / 2; p.hired--; p.cash += prime; severance += prime; dismissed++;
      await log(say.dismissForPay(p.name, prime));
    }
  }

  const activeCars = () => P.filter(p => !p.bankrupt);
  const progress = p => p.crossings * T.n + idxEq(T, p.pos);

  // ---------- movement helpers ----------
  function registerCross(p, cross) {
    p.crossings = Math.max(0, p.crossings + cross);
    if (!p.finished && p.crossings >= G.need) { p.finished = true; p.finishRound = G.round; p.beyond = 0; }
  }
  async function shift(p, n, why) {         // free movement (bonus, malus, events, trial dice)
    const dir = n >= 0 ? 1 : -1;
    for (let i = 0; i < Math.abs(n); i++) {
      const wasFinished = p.finished;
      const r = dir > 0 ? fwd(T, p.pos, false) : back(T, p.pos);
      p.pos = r.pos; registerCross(p, r.cross);
      if (wasFinished && dir > 0) p.beyond++;
      await E('move', {p, why});   // one square at a time, so the car can be drawn following the track
    }
  }

  // a Sponsor card is offered to a car that has just landed on a sponsor square; none are sold during the last race
  // (the qualifying lap still sells them, because they can be placed on that race)
  async function offerSponsor(p, isTrial) {
    if (p.finished || p.bankrupt || !cellAt(p.pos).sym.some(s => s.t === 'sponsor')) return;
    const onSale = isTrial || G.race < rules.races;
    if (onSale && p.cash >= rules.sponsorCost && await agentOf(p).buySponsor({G, p})) {
      p.cash -= rules.sponsorCost; p.sponsorCards++; await log(say.sponsor(p.name)); await E('sponsorBuy', {p});
    }
  }

  // what happens where a car stops. Nothing applies to a car that did not move.
  async function landing(p, sum, isTrial, moved) {
    if (p.finished || p.bankrupt || !moved) return;
    // bonus and malus squares count in the race only, not in the qualifying lap. A car moved by one draws nothing
    // on that square, then applies the square where it arrives (but never a second bonus or malus)
    const jump = isTrial ? null : cellAt(p.pos).sym.find(s => (s.t === 'bonus' || s.t === 'malus') && sum === s.n);
    if (jump) {
      const bonus = jump.t === 'bonus';
      await log(say.jump(p.name, bonus, jump.n, bonus ? rules.bonusSteps : rules.malusSteps));
      await shift(p, bonus ? rules.bonusSteps : -rules.malusSteps, jump.t);
      if (p.finished || p.bankrupt) return;
    }
    await applySquare(p, isTrial, 0);
  }

  // the cards of the square where a car stands. A car moved by an Event card applies the square where it arrives
  // (the count of such moves is only a safety stop: Event cards move two squares and are drawn in turn)
  async function applySquare(p, isTrial, moves) {
    for (const s of cellAt(p.pos).sym) {
      if (p.finished || p.bankrupt) return;
      // no card is drawn in the qualifying lap
      if (s.t === 'course' && !isTrial) { await giveCourse(p, 'square'); await log(say.draws(p.name)); }
      else if (s.t === 'event' && !isTrial) {
        if (await drawEvent(p)) return moves < 3 ? applySquare(p, isTrial, moves + 1) : offerSponsor(p, isTrial);
      } else if (s.t === 'sponsor') await offerSponsor(p, isTrial);
    }
  }

  async function drawEvent(p) {
    const ev = G.eventDeck.shift(); G.eventDeck.push(ev);
    await log(say.event(p.name, ev));
    await E('event', {p, ev});
    if (ev.cash) { if (ev.cash > 0) p.cash += ev.cash; else await pay(p, -ev.cash, 'event', !G.trial); }
    if (p.bankrupt) return;
    if (ev.perMech) await pay(p, -ev.perMech * p.hired, 'overtime', !G.trial);
    if (p.bankrupt) return;
    if (ev.mod) p.mods.push({n: ev.mod, src: 'event'});
    if (ev.move) await shift(p, ev.move, 'event');
    if (ev.draw && !G.trial) await giveCourse(p, 'event');
    if (ev.lose && p.hand.length) { const i = Math.floor(rng() * p.hand.length); G.courseDiscard.push(p.hand.splice(i, 1)[0]); }
    return !!ev.move;
  }

  // ---------- one turn ----------
  async function playCard(p, act) {
    const c = p.hand[act.card]; if (!c) return false;
    const tgt = act.target != null ? P[act.target] : null;
    if (c.t === 'prob') {
      // a car in the pit lane is in the mechanics' hands: no problem can be given to it, so it always leaves repaired
      if (!tgt || tgt === p || tgt.bankrupt || tgt.finished || tgt.pos.path === 'pit' || tgt.problems.includes(c.k)) return false;
      tgt.problems.push(c.k); await log(say.plays(p.name, cardInfo(c, lang).title, tgt.name));
    } else if (c.t === 'fix') {
      if (!p.problems.includes(c.k)) return false;
      p.problems.splice(p.problems.indexOf(c.k), 1); await log(say.repairs(p.name, cardInfo(c, lang).title));
    } else if (c.t === 'turbo') {
      p.mods.push({n: 5, src: 'turbo'}); await log(say.turbo(p.name));
    } else if (c.t === 'drive') {
      if (!tgt || tgt.bankrupt || tgt.finished) return false;
      tgt.mods.push({n: c.n, src: 'drive'}); await log(say.plays(p.name, cardInfo(c, lang).title, tgt.name));
    } else if (c.t === 'chance') {
      if (!p.problems.length || p.cash < rules.chanceFixCost) return false;
      const k = act.fix && p.problems.includes(act.fix) ? act.fix : p.problems[0];
      p.cash -= rules.chanceFixCost; p.problems.splice(p.problems.indexOf(k), 1);
      await log(say.chanceFix(p.name, rules.chanceFixCost, k));
    } else return false;
    G.courseDiscard.push(p.hand.splice(act.card, 1)[0]);
    await E('card', {p, card: c, target: tgt});
    return true;
  }

  async function hire(p) {
    if (p.hired >= rules.meccanos.length) return false;
    const m = rules.meccanos[p.hired];
    if (p.cash < m.hire) return false;
    p.cash -= m.hire; p.hired++;
    await log(say.hires(p.name, p.hired, m.hire));
    await E('hire', {p}); return true;
  }

  async function turn(p) {
    await E('turnStart', {p});
    let played = false, guard = 0;
    while (guard++ < 30) {
      const a = await agentOf(p).cardPhase({G, p, canPlay: !played});
      if (!a || a.type === 'roll') break;
      if (a.type === 'hire') { await hire(p); continue; }
      if (a.type === 'play' && !played) { if (await playCard(p, a)) played = true; }
    }
    // roll
    const second = secondDie(p), dice = [];
    if (!p.problems.length) dice.push({k: 'white', v: dieRoll('white')});
    dice.push({k: second, v: dieRoll(second)});
    const sum = dice.reduce((s, d) => s + d.v, 0);
    p.lastSum = sum;
    const bonus = p.mods.reduce((s, m) => s + m.n, 0);
    p.mods = [];
    const capital = Math.max(0, sum + bonus);
    await log(say.rolls(p.name, dice.map(d => d.v).join(' + '), sum, bonus, capital));
    await E('roll', {p, dice, sum, bonus, capital});
    const from = p.pos;
    await move(p, capital);
    if (!p.finished && !p.bankrupt) await landing(p, sum, false, p.pos !== from);
    if (p.finished) { await log(say.flag(p.name)); await E('finish', {p}); }
    await E('turnEnd', {p});
  }

  async function move(p, points) {
    let pts = points;
    while (!p.bankrupt) {
      let pit = false;
      // the fork: a car with a technical problem chooses between the pit lane and the track whenever it can move on from here
      if (p.pos.path === 'main' && p.pos.idx === T.entry && p.problems.length && !p.finished) {
        const pitCost = board.pit[0].cost, trackCost = board.main[T.entry + 1].cost;
        const canChance = pts > 0 && p.hand.some(c => c.t === 'chance');
        // choosing the pit lane without enough points (and no Chance card) means waiting at the fork
        if (pts >= Math.min(pitCost, trackCost) || canChance) {
          pit = !!(await agentOf(p).pitEntry({G, p, pts, pitCost, trackCost, canChance}));
        }
      }
      const nx = fwd(T, p.pos, pit), cell = cellAt(nx.pos);
      if (cell.cost > pts) {
        // Chance tops up a shortfall: it needs at least 1 point left
        if (!p.finished && pts > 0 && p.hand.some(c => c.t === 'chance') && await agentOf(p).useChance({G, p, pts, cost: cell.cost})) {
          const i = p.hand.findIndex(c => c.t === 'chance');
          G.courseDiscard.push(p.hand.splice(i, 1)[0]);
          await log(say.chanceMove(p.name));
          const was = p.finished; p.pos = nx.pos; registerCross(p, nx.cross); if (was) p.beyond++;
          if (nx.pos.path === 'pit' && nx.pos.idx === 0) p.problems = [];
          await E('move', {p, why: 'chance'}); pts = 0;
        }
        break;
      }
      pts -= cell.cost;
      const was = p.finished; p.pos = nx.pos; registerCross(p, nx.cross); if (was) p.beyond++;
      if (nx.pos.path === 'pit' && nx.pos.idx === 0 && p.problems.length) { p.problems = []; await log(say.pits(p.name)); }
      await E('move', {p, why: 'step'});
    }
  }

  // ---------- qualifying lap ----------
  // Players still level roll the two dice: the highest total goes in front, and those who tie again roll again.
  async function rollOff(tied, place, depth = 0) {
    const rolls = tied.map(p => { const dice = [{k: 'white', v: dieRoll('white')}, {k: 'red', v: dieRoll('red')}]; return {p, dice, sum: dice[0].v + dice[1].v}; });
    await log(say.tie(place + 1, rolls.map(r => r.p.name + ' ' + r.sum).join(', ')));
    await E('tieRoll', {rolls, place});
    const order = [];
    for (const total of [...new Set(rolls.map(r => r.sum))].sort((a, b) => b - a)) {
      const level = rolls.filter(r => r.sum === total).map(r => r.p);
      order.push(...(level.length > 1 && depth < 100 ? await rollOff(level, place + order.length, depth + 1) : level));
    }
    return order;
  }
  async function trial() {
    G.phase = 'trial'; G.trial = true; G.need = 2;
    const cars = activeCars();
    cars.forEach(p => { p.pos = {path: 'main', idx: T.n - 1}; p.crossings = 0; p.finished = false; p.beyond = 0; p.finishRound = 0; p.mods = []; });
    await log(say.qualifying()); await E('trialStart', {});
    let round = 0;
    while (cars.some(p => !p.finished) && round < 200) {
      round++; G.round = round;
      for (const p of cars) {
        if (p.finished) continue;
        await E('turnStart', {p});
        const dice = [{k: 'white', v: dieRoll('white')}, {k: 'red', v: dieRoll('red')}];
        const sum = dice[0].v + dice[1].v; p.lastSum = sum;
        const bonus = p.mods.reduce((s, m) => s + m.n, 0); p.mods = [];
        await log(say.qualRoll(p.name, dice.map(d => d.v).join(' + '), sum));
        await E('roll', {p, dice, sum, bonus: 0, capital: sum});
        await shift(p, sum, 'trial');
        if (!p.finished) await landing(p, sum, true, true);
        await E('turnEnd', {p});
      }
    }
    const level = (a, b) => a.finishRound - b.finishRound || b.beyond - a.beyond;
    const sorted = cars.slice().sort(level), order = [];
    for (let i = 0; i < sorted.length;) {
      let j = i + 1; while (j < sorted.length && level(sorted[i], sorted[j]) === 0) j++;
      order.push(...(j - i > 1 ? await rollOff(sorted.slice(i, j), i) : [sorted[i]]));
      i = j;
    }
    G.trial = false;
    return order;
  }

  // ---------- one race ----------
  async function runRace() {
    G.race++; G.round = 0; G.plots = []; G.elim = 0;
    board = boards[(G.race - 1) % boards.length]; T = layout(board); G.board = board;
    for (const p of P) {
      G.courseDiscard.push(...p.hand); p.hand = [];
      p.problems = []; p.mods = []; p.bankrupt = false; p.elimOrder = 0; p.finished = false; p.crossings = 0; p.beyond = 0;
      p.pos = {path: 'main', idx: T.n - 1};   // the new circuit may have fewer squares than the last one
    }
    for (const p of P) for (let i = 0; i < rules.startCards; i++) { const c = drawCourse(); if (c) p.hand.push(c); }
    await log(say.race(G.race, rules.races)); await E('raceStart', {});

    // The qualifying lap sets the grid for the first race only. After that, cars start in the order they finished the previous race.
    const grid = G.race === 1 ? await trial() : G.lastResult.map(r => r.p);
    grid.forEach((p, i) => { p.grid = i; });
    await log(say.grid(G.race > 1 ? G.race - 1 : 0, grid.map((p, i) => (i + 1) + '. ' + p.name).join('  ')));
    grid.forEach((p, i) => { p.pos = {path: 'main', idx: T.n - 1 - Math.floor(i / 2)}; p.crossings = 0; p.finished = false; p.beyond = 0; });
    G.phase = 'grid'; await E('grid', {grid});

    // sponsor placement, in grid order
    G.phase = 'sponsors';
    for (const p of grid) {
      if (p.sponsorCards <= 0) continue;
      const wants = (await agentOf(p).placeSponsors({G, p})) || [];
      let placed = 0;
      for (const t of wants) {
        if (p.sponsorCards <= 0 || placed >= rules.sponsorMaxPlaced) break;
        const target = P[t]; if (!target || target.bankrupt) continue;
        if (G.plots.filter(x => x.target === t).length >= rules.sponsorMaxPerCar) continue;
        G.plots.push({sponsor: p.id, target: t}); p.sponsorCards--; placed++;
      }
      if (placed) await log(say.plots(p.name, placed));
    }
    await E('sponsorsPlaced', {});

    // the race
    G.phase = 'race'; G.need = rules.laps + rules.extraCrossings;
    await E('raceGo', {});
    let done = false;
    // The race stops as soon as one car is left and its place is decided. It still gets its turn if it has not
    // played yet in a round where another car finished, because it could cross the line farther and beat that car.
    const lastCarSettled = turnIndex => {
      const racing = activeCars().filter(p => !p.finished);
      if (racing.length !== 1) return false;
      const last = racing[0];
      return grid.indexOf(last) <= turnIndex || !activeCars().some(p => p.finished && p.finishRound === G.round);
    };
    while (!done && G.round < rules.maxRounds) {
      G.round++;
      await E('round', {round: G.round});
      for (let i = 0; i < grid.length && !done; i++) {
        const p = grid[i];
        if (p.bankrupt || p.finished) continue;
        await turn(p);
        done = lastCarSettled(i);
      }
      done = done || activeCars().every(p => p.finished);
    }
    G.phase = 'result';

    // ranking
    const fin = P.filter(p => !p.bankrupt && p.finished).sort((a, b) => a.finishRound - b.finishRound || b.beyond - a.beyond || a.grid - b.grid);
    const rest = P.filter(p => !p.bankrupt && !p.finished).sort((a, b) => progress(b) - progress(a) || a.grid - b.grid);
    const out = P.filter(p => p.bankrupt).sort((a, b) => b.elimOrder - a.elimOrder);
    const ranking = fin.concat(rest, out);
    ranking.forEach((p, i) => { p.raceRank = i; });
    const sponsorGains = {};
    for (const pl of G.plots) {
      const r = P[pl.target].raceRank, g = rules.sponsorPay[r] || 0;
      P[pl.sponsor].cash += g; sponsorGains[pl.sponsor] = (sponsorGains[pl.sponsor] || 0) + g;
    }
    const res = ranking.map((p, i) => {
      const pts = rules.points[i] || 0, prize = rules.prizes[i] || 0;
      p.points += pts; p.cash += prize; if (i === 0) p.wins++;
      return {p, rank: i, pts, prize, sponsor: sponsorGains[p.id] || 0};
    });
    for (const r of res) Object.assign(r, await paySalaries(r.p));
    G.lastResult = res;
    await log(say.result(G.race, res.map(r => (r.rank + 1) + '. ' + r.p.name + ' (+' + r.pts + ')').join('  ')));
    await E('raceEnd', {res});
    return res;
  }

  async function runChampionship() {
    for (let r = 0; r < rules.races; r++) await runRace();
    const final = P.slice().sort((a, b) => b.points - a.points || b.wins - a.wins || b.cash - a.cash);
    G.phase = 'done'; G.final = final;
    await log(say.champion(final[0].name));
    await E('championship', {final});
    return final;
  }

  return {G, runRace, runChampionship, cardInfo, progress};
}

// ---------- bots ----------
// strategy: 'none' (never hires), 'amateur' (up to 3 mechanics), 'pro' (up to 5)
function makeBot(strategy, rng) {
  const maxHire = strategy === 'pro' ? 5 : strategy === 'amateur' ? 3 : 0;
  const leader = (G, p) => G.players.filter(q => q !== p && !q.bankrupt && !q.finished)
    .sort((a, b) => { const T = layout(G.board); return (b.crossings * T.n + idxEq(T, b.pos)) - (a.crossings * T.n + idxEq(T, a.pos)); })[0];
  return {
    strategy,
    cardPhase({G, p, canPlay}) {
      const R = G.rules;
      // Only a complete team unlocks a die (3rd mechanic: Orange, 5th: Green), so a bot starts hiring toward
      // a die only when it can pay for every mechanic still missing to reach it.
      const goal = p.hired < 3 ? 3 : 5;
      if (G.phase === 'race' && p.hired < goal && goal <= maxHire) {
        const missing = R.meccanos.slice(p.hired, goal).reduce((s, m) => s + m.hire, 0);
        if (p.cash >= missing) return {type: 'hire'};
      }
      if (!canPlay) return {type: 'roll'};
      const h = p.hand;
      let i = h.findIndex(c => c.t === 'fix' && p.problems.includes(c.k)); if (i >= 0) return {type: 'play', card: i};
      i = h.findIndex(c => c.t === 'turbo'); if (i >= 0) return {type: 'play', card: i};
      i = h.findIndex(c => c.t === 'drive' && c.n > 0); if (i >= 0) return {type: 'play', card: i, target: p.id};
      const lead = leader(G, p);
      if (lead) {
        i = h.findIndex(c => c.t === 'prob' && lead.pos.path !== 'pit' && !lead.problems.includes(c.k)); if (i >= 0) return {type: 'play', card: i, target: lead.id};
        i = h.findIndex(c => c.t === 'drive' && c.n < 0); if (i >= 0) return {type: 'play', card: i, target: lead.id};
      }
      i = h.findIndex(c => c.t === 'chance'); if (i >= 0 && p.problems.length && p.cash >= R.chanceFixCost + 3000) return {type: 'play', card: i};
      return {type: 'roll'};
    },
    // bots pit to repair, but only when they can actually get in
    pitEntry: ({pts, pitCost, canChance}) => pts >= pitCost || canChance,
    useChance: ({G, p}) => true,
    // team bots put their money into the Orange team before buying sponsor cards
    buySponsor: ({G, p}) => (maxHire === 0 || p.hired >= 3) && p.cash >= G.rules.sponsorCost + 3000 && p.sponsorCards < 2,
    placeSponsors: ({G, p}) => { const a = []; for (let i = 0; i < p.sponsorCards; i++) a.push(p.id); return a; },
    discard: ({G, p, hand}) => {
      let i = hand.findIndex(c => c.t === 'fix' && !p.problems.includes(c.k)); if (i >= 0) return i;
      i = hand.findIndex(c => c.t === 'drive' && c.n < 0); if (i >= 0) return i;
      return 0;
    }
  };
}

// how far a car has gone, for the standings (also used by screens that only receive the state of an online game)
const progressOn = (board, p) => { const T = layout(board); return p.crossings * T.n + idxEq(T, p.pos); };

const api = {DEFAULT_RULES, EVENTS, createGame, makeBot, cardInfo, mulberry32, layout, progressOn, PIT_ENTRY_IDX, MAIN_LEN, PIT_LEN};
if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.CR = api;
})(typeof window !== 'undefined' ? window : globalThis);
