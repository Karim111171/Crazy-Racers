/* Crazy Racers on a phone held upright.
   The rules, sounds and decisions are the same as on a computer: this file only changes how they are shown.
   It loads after the main script and wraps its drawing functions; on a wide screen it passes everything through. */
'use strict';
(() => {
const desktop = {render, renderStrip, renderModal, placeCars};
const mq = window.matchMedia('(max-width:600px) and (orientation:portrait)');
const PH = {on:false, zoom:true, sheet:null, card:null, asked:null, drag:null, manual:null, focus:null, drawn:{}};
window.PHONE = PH;
const wrap = $('boardwrap'), board = wrap.parentElement, side = $('side');
const sheetBox = document.createElement('div'); sheetBox.id = 'sheet'; document.body.appendChild(sheetBox);
const zoomBtn = document.createElement('button'); zoomBtn.className = 'ph-zoom'; zoomBtn.dataset.act = 'phzoom';

const ICON = {
  menu:'<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h16M4 12h16M4 17h16"/></svg>',
  on:'<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 9v6h4l5 4V5L8 9H4zM16.5 9a4 4 0 0 1 0 6M19 6.5a8 8 0 0 1 0 11"/></svg>',
  off:'<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 9v6h4l5 4V5L8 9H4zM16 9.5l5 5M21 9.5l-5 5"/></svg>'
};
// only touch the page when something really changed, so a tap is never lost to a redraw while cars move
function put(id, html){
  const el = $(id); if(!el || PH.drawn[id] === html) return false;
  const row = el.querySelector('.ph-cards'), x = row ? row.scrollLeft : 0, y = el.scrollTop;
  el.innerHTML = html; PH.drawn[id] = html; el.scrollTop = y;
  const next = el.querySelector('.ph-cards'); if(next) next.scrollLeft = x;
  return true;
}
const actor = () => game && (UI.pending ? UI.pending.ctx.p : UI.cur);
// whose team and cards the buttons refer to: the driver acting now, otherwise the first person playing
const viewer = () => actor() || (game && game.G.players.find(p => !p.isBot)) || (game && game.G.players[0]);

// ---------- camera: keep the car that is playing in the middle ----------
function target(){
  if(!game) return null;
  const q = UI.pending;
  if(q && q.type === 'pit'){
    const a = BOARD.pit[0], b = BOARD.main[CR.layout(BOARD).entry + 1], c = cellOf(q.ctx.p);
    return {x:(a.x + b.x + c.x) / 3, y:(a.y + b.y + c.y) / 3, key:'fork'};
  }
  let p = actor();
  if(!p && ['grid', 'sponsors', 'race'].includes(game.G.phase) && !UI.cur) p = game.G.players.find(x => x.grid === 0);
  if(!p) return PH.focus;
  const c = cellOf(p); return c ? {x:c.x, y:c.y, key:p.id + ':' + p.pos.path + p.pos.idx} : PH.focus;
}
function camera(jump){
  if(!PH.on) return;
  const vw = board.clientWidth, vh = board.clientHeight; if(!vw || !vh) return;
  const ratio = BH / BW, f = target(); PH.focus = f;
  const close = PH.zoom && !!f;
  const w = close ? Math.max(vw * 2.2, 840) : Math.min(vw, vh / ratio), h = w * ratio;
  let x = (vw - w) / 2, y = (vh - h) / 2;
  if(close){
    if(PH.manual && PH.manual.key !== f.key) PH.manual = null;   // the car moved on: follow it again
    x = PH.manual ? PH.manual.x : vw / 2 - f.x / BW * w;
    y = PH.manual ? PH.manual.y : vh / 2 - f.y / BH * h;
    const keep = (v, view, size) => size <= view ? (view - size) / 2 : Math.min(0, Math.max(view - size, v));
    x = keep(x, vw, w); y = keep(y, vh, h);
  }
  const resized = wrap.style.width !== w + 'px';
  wrap.classList.toggle('still', !!(jump || resized || PH.drag));
  wrap.style.width = w + 'px'; wrap.style.transform = `translate(${x}px,${y}px)`;
  PH.at = {x, y};
  zoomBtn.hidden = !game; const label = PH.zoom ? L('Whole circuit', 'Circuit entier') : L('Follow car', 'Suivre la voiture'); if(zoomBtn.textContent !== label) zoomBtn.textContent = label;
}
// drag to look around; a simple tap switches between the close view and the whole circuit
board.addEventListener('pointerdown', e => {
  if(!PH.on || !game || e.target.closest('button')) return;
  PH.drag = {x:e.clientX, y:e.clientY, ox:PH.at.x, oy:PH.at.y, moved:false}; board.setPointerCapture(e.pointerId);
});
board.addEventListener('pointermove', e => {
  const d = PH.drag; if(!d) return;
  const dx = e.clientX - d.x, dy = e.clientY - d.y;
  if(!d.moved && Math.hypot(dx, dy) < 9) return;
  d.moved = true;
  if(PH.zoom && PH.focus){ PH.manual = {x:d.ox + dx, y:d.oy + dy, key:PH.focus.key}; camera(); PH.manual = PH.manual && {...PH.at, key:PH.focus.key}; }
});
const release = tap => { const d = PH.drag; PH.drag = null; if(d && !d.moved && tap){ PH.zoom = !PH.zoom; PH.manual = null; camera(true); } };
board.addEventListener('pointerup', () => release(true));
board.addEventListener('pointercancel', () => release(false));
new ResizeObserver(() => camera(true)).observe(board);

// ---------- top bar ----------
renderStrip = function(){
  if(!PH.on) return desktop.renderStrip();
  const G = game && game.G;
  if(!G){ put('strip', ''); return; }
  const p = viewer(), ph = {trial:L('Qualifying lap', 'Qualification'), grid:L('Starting grid', 'Grille de départ'), sponsors:'Sponsors', race:L('Round ', 'Manche ') + G.round, result:L('Race result', 'Résultat'), done:L('Championship over', 'Championnat terminé')}[G.phase] || '';
  const lap = G.phase === 'race' && p && (p.crossings > 0 || p.finished) ? ' · ' + laps(p) : '';
  put('strip', `<button class="ph-icon" data-act="phmenu" aria-label="Menu">${ICON.menu}</button>
    <div class="ph-title"><b>${L('Race', 'Course')} ${G.race}/${G.rules.races}${lap}</b><span>${esc(trackName(BOARD))} · ${ph}</span></div>
    <button class="ph-icon" data-act="sound" aria-label="${UI.sound ? L('Sound on', 'Son activé') : L('Sound off', 'Son coupé')}" aria-pressed="${UI.sound}">${UI.sound ? ICON.on : ICON.off}</button>`);
};

// ---------- bottom area ----------
function driverHTML(p){
  const second = dieName(p.hired >= 5 ? 'green' : p.hired >= 3 ? 'orange' : 'red');
  const mods = p.mods.reduce((s, m) => s + m.n, 0);
  const chips = p.problems.map(k => `<span class="chip bad">${problemName(k)}</span>`).join('')
    + (mods ? `<span class="chip ${mods > 0 ? 'good' : 'bad'}">${mods > 0 ? '+' : ''}${mods} ${L('next roll', 'au lancer')}</span>` : '')
    + (p.sponsorCards ? `<span class="chip spons">S${p.sponsorCards}</span>` : '')
    + (p.isBot ? '<span class="chip">bot</span>' : '');
  return `${chipOf(p)}<div class="ph-who"><b>${esc(p.name)}</b><div class="chips">${chips || `<span class="chip">${p.hand.length} ${L('card', 'carte')}${plural(p.hand.length)}</span>`}</div></div>
    <div class="ph-nums"><b>${money(p.cash)}</b><span>${p.points} pts · ${p.problems.length ? second : L('White + ', 'Blanc + ') + second}</span></div>`;
}
function whyNot(p, c){
  const R = game.G.rules, q = UI.pending;
  if(!q.ctx.canPlay) return L('You have already played a card this turn.', 'Vous avez déjà joué une carte pendant ce tour.');
  if(c.t === 'fix' && !p.problems.includes(c.k)) return L('Your car doesn’t have this problem.', 'Votre voiture n’a pas ce problème.');
  if(c.t === 'chance' && !p.problems.length) return L('Your car has no problem to repair. Keep this card: it is offered at the end of a move when you are a few points short.', 'Votre voiture n’a rien à réparer. Gardez cette carte : elle vous sera proposée en fin de déplacement s’il vous manque des points.');
  if(c.t === 'chance' && p.cash < R.chanceFixCost) return L(`You need ${money(R.chanceFixCost)} to repair a problem with this card.`, `Il faut ${money(R.chanceFixCost)} pour réparer un problème avec cette carte.`);
  return '';
}
const finalTurn = p => !p.isBot && game.G.phase === 'race' && !p.finished && game.G.players.every(q => q === p || q.finished || q.bankrupt);
function actionAreaHTML(p){
  const G = game.G, q = UI.pending;
  if(q && q.type === 'card'){
    const cards = q.ctx.p.hand.map((c, i) => { const ci = cardInfo(c);
      return `<button class="ph-card ${ci.kind}${whyNot(q.ctx.p, c) ? ' off' : ''}" data-act="phcard" data-card="${i}">${ci.title}</button>`; }).join('');
    const hint = finalTurn(q.ctx.p) ? L('Final turn: cross the line farther than the car that finished this round.', 'Dernière chance : franchissez la ligne plus loin que la voiture arrivée.')
      : !cards ? L('No race cards. Roll the dice.', 'Aucune carte. Lancez les dés.') : q.ctx.canPlay ? L('Tap a card to read or play it, then roll.', 'Touchez une carte pour la lire ou la jouer.') : L('Card played. Roll the dice.', 'Carte jouée. Lancez les dés.');
    return `<p class="ph-hint">${hint}</p>${cards ? `<div class="ph-cards">${cards}</div>` : ''}<button class="btn ph-roll" data-act="roll">${L('Roll the dice', 'Lancer les dés')}</button>`;
  }
  if(q && (q.type === 'place' || q.type === 'discard')) return `<p class="ph-wait">${q.type === 'place' ? L('Place your sponsors', 'Placez vos sponsors') : L('Discard a card', 'Défaussez une carte')}</p>`;
  if(q) return actionHTML();   // pit lane, Chance and sponsor questions
  const who = !p ? {trial:L('Qualifying lap', 'Tour de qualification'), grid:L('The grid is set', 'La grille est prête'), sponsors:L('Sponsors are being placed', 'Placement des sponsors'), race:L('Lights out!', 'C’est parti !')}[G.phase] || L('Get ready', 'Préparez-vous')
    : p.isBot ? `${esc(p.name)} ${L('is driving…', 'joue…')}` : L('Your move', 'À vous');
  return (UI.dice ? diceHTML() : '') + `<div class="ph-wait">${who}</div>`;
}
function navHTML(){
  const p = viewer(), q = UI.pending, R = game.G.rules;
  const canHire = q && q.type === 'card' && p === q.ctx.p && p.hired < R.meccanos.length && p.cash >= R.meccanos[p.hired].hire;
  return `<button data-act="phsheet" data-v="standings">${L('Standings', 'Classement')}</button>
    <button data-act="phsheet" data-v="team">${L('Team', 'Équipe')} ${p.hired}/${R.meccanos.length}${canHire ? `<span class="dotmark" aria-label="${L('you can hire', 'recrutement possible')}"></span>` : ''}</button>
    <button data-act="phsheet" data-v="log">${L('Race log', 'Journal')}</button>`;
}

// ---------- panels ----------
function sheetContent(){
  const q = UI.pending;
  // questions that need room open by themselves and stay until answered
  if(q && q.type === 'place') return {title:L('Place sponsors', 'Placer les sponsors'), body:actionHTML(), locked:true};
  if(q && q.type === 'discard') return {title:L('Too many cards: discard one', 'Trop de cartes'), body:actionHTML(), locked:true};
  if(!PH.sheet || !game) return null;
  const G = game.G, p = viewer();
  if(PH.sheet === 'standings') return {title:L('Standings', 'Classement'), body:standingsHTML()};
  if(PH.sheet === 'log') return {title:L('Race log', 'Journal de course'), body:`<div class="log">${G.log.slice(-40).reverse().map(l => `<div>${esc(l)}</div>`).join('')}</div>`};
  if(PH.sheet === 'team'){
    const R = G.rules, canHire = q && q.type === 'card' && q.ctx.p === p;
    const rows = R.meccanos.map((m, i) => {
      const state = i < p.hired ? 'in' : i === p.hired ? 'next' : '';
      const die = i === 2 ? `<em class="ph-die orange">${L('Orange die', 'Dé Orange')}</em>` : i === 4 ? `<em class="ph-die green">${L('Green die', 'Dé Vert')}</em>` : '';
      const right = i < p.hired ? `<span>${L('In team', 'Recruté')}</span>` : i === p.hired && canHire ? `<button class="btn" data-act="hire" ${p.cash >= m.hire ? '' : 'disabled'}>${L('Hire', 'Recruter')}</button>` : '';
      return `<div class="ph-mech ${state}"><img src="assets/mechanics/${i + 1}.png" alt=""><div><b>${L('Mechanic', 'Mécano')} ${i + 1}${die}</b><span>${L(`Hire ${money(m.hire)} · salary ${money(m.salary)} a race`, `Prix ${money(m.hire)} · salaire ${money(m.salary)} par course`)}</span></div>${right}</div>`;
    }).join('');
    const note = canHire ? L(`You have ${money(p.cash)}. A new die needs every mechanic up to its mark.`, `Vous avez ${money(p.cash)}. Un nouveau dé demande tous les Mécanos jusqu’à son repère.`) : L('You can hire on your turn, before rolling the dice.', 'Vous pouvez recruter à votre tour, avant de lancer les dés.');
    return {title:`${esc(p.name)}${L(': team', ' : équipe')}`, body:`<p class="small">${note}</p>${rows}`};
  }
  if(PH.sheet === 'card' && q && q.type === 'card' && q.ctx.p.hand[PH.card]){
    const me = q.ctx.p, c = me.hand[PH.card], ci = cardInfo(c), why = whyNot(me, c), i = PH.card;
    let act = '';
    if(why) act = `<p class="ph-why">${why}</p>`;
    else if(c.t === 'prob' || c.t === 'drive'){
      const list = G.players.filter(x => !x.bankrupt && !x.finished && (c.t === 'prob' ? x !== me && !x.problems.includes(c.k) : true));
      act = list.length ? `<p class="small">${L('Choose the driver:', 'Choisissez le pilote :')}</p><div class="ph-targets">${list.map(x => `<button class="btn alt" data-act="play" data-card="${i}" data-target="${x.id}">${chipOf(x)}${esc(x.name)}${x === me ? youMark() : ''}</button>`).join('')}</div>` : `<p class="ph-why">${L('No driver can receive this card now.', 'Aucun pilote ne peut recevoir cette carte.')}</p>`;
    } else if(c.t === 'chance'){
      act = `<p class="small">${L(`Pay ${money(G.rules.chanceFixCost)} with this card to remove one problem:`, `Payez ${money(G.rules.chanceFixCost)} avec cette carte pour réparer un problème :`)}</p>${me.problems.map(k => `<button class="btn" data-act="play" data-card="${i}" data-fix="${k}">${fixLabel(k)}</button>`).join('')}`;
    } else act = `<button class="btn" data-act="play" data-card="${i}">${L('Play ', 'Jouer : ')}${ci.title}</button>`;
    return {title:ci.title, body:`<p class="ph-desc">${ci.desc}</p>${act}`};
  }
  PH.sheet = null; return null;
}
function renderSheet(){
  const s = PH.on ? sheetContent() : null;
  if(!s){ if(sheetBox.innerHTML) sheetBox.innerHTML = ''; PH.drawn.sheet = ''; PH.sheetTitle = null; return; }
  const same = PH.sheetTitle === s.title, html = `<div class="ph-scrim" ${s.locked ? '' : 'data-act="phclose"'}></div><div class="ph-sheet${same ? ' again' : ''}" role="dialog" aria-modal="true" aria-label="${s.title}">
    <div class="ph-sheethead"><h2>${s.title}</h2>${s.locked ? '' : `<button class="ph-icon" data-act="phclose" aria-label="${L('Close', 'Fermer')}">✕</button>`}</div><div class="ph-sheetbody">${s.body}</div></div>`;
  const key = s.title + s.body + !!s.locked; PH.sheetTitle = s.title;
  if(PH.drawn.sheet === key) return;
  const body = sheetBox.querySelector('.ph-sheetbody'), y = body && same ? body.scrollTop : 0;
  sheetBox.innerHTML = html; PH.drawn.sheet = key; sheetBox.querySelector('.ph-sheetbody').scrollTop = y;
}

// ---------- the screen ----------
render = function(){
  if(!PH.on) return desktop.render();
  renderStrip(); renderFork();
  const q = UI.pending;
  // a new question closes whatever was being looked at, except the team panel while hiring
  if(q && q !== PH.asked){ if(!(PH.sheet === 'team' && q.type === 'card')) PH.sheet = null; PH.manual = null; }
  if(q) PH.asked = q;
  if(!game){ PH.sheet = null; PH.focus = null; put('ph-driver', ''); put('ph-action', ''); put('ph-nav', ''); }
  else {
    const p = actor();
    put('ph-driver', p ? driverHTML(p) : '');
    put('ph-action', actionAreaHTML(p));
    put('ph-nav', navHTML());
  }
  renderSheet(); placeCars(); renderModal();
};
placeCars = function(){ desktop.placeCars(); camera(); };

// ---------- windows ----------
renderModal = function(){
  const m = UI.modal, el = $('modal');
  if(m && m.type === 'phmenu'){
    const html = `<div class="scrim"><div class="modal" role="dialog" aria-modal="true" aria-label="Menu"><h2>${m.confirm ? L('End this game?', 'Quitter la partie ?') : 'Menu'}</h2>
      ${m.confirm ? `<p>${L('The championship in progress will be lost.', 'La partie en cours sera perdue.')}</p><button class="btn" data-act="menu">${L('Yes, new game', 'Oui, nouvelle partie')}</button><button class="btn alt" data-act="phresume">${L('Keep playing', 'Continuer la partie')}</button>`
        : `<p class="small">${L('Speed', 'Vitesse')}</p><div class="ph-speed">${Object.keys(STEP).map(k => `<button class="btn ${UI.speed === k ? '' : 'alt'}" data-act="phspeed" data-v="${k}" aria-pressed="${UI.speed === k}">${speedName(k)}</button>`).join('')}</div>
           <button class="btn alt" data-act="soundtest">${L('Test sound', 'Tester le son')}</button><p class="small" id="soundstatus" role="status"></p><button class="btn alt" data-act="rules">${L('Rules', 'Règles')}</button><button class="btn alt" data-act="phask">${L('New game', 'Nouvelle partie')}</button><button class="btn" data-act="phresume">${L('Back to the race', 'Retour à la course')}</button>`}</div></div>`;
    if(PH.drawn.menu !== html || !el.firstChild){ el.innerHTML = html; PH.drawn.menu = html; }
    return;
  }
  PH.drawn.menu = null;
  if(PH.on && m && m.type === 'result'){
    el.innerHTML = `<div class="scrim"><div class="modal" role="dialog" aria-modal="true"><h2>${L(`Race ${game.G.race} result`, `Course ${game.G.race} : résultat`)}</h2><p class="small">${esc(trackName(BOARD))}. ${L('Earnings = prize + sponsors − salaries, plus any severance.', 'Gains = prime + sponsors − salaires, plus les primes de licenciement.')}</p>
      ${m.rows.map(r => `<section class="ph-res"><header><span>${r.rank + 1}.</span>${chipOf(r.p)}<span>${esc(r.p.name)}${r.p.bankrupt ? L(' (bankrupt)', ' (faillite)') : ''}</span><span>+${r.pts} pts</span></header>
        <dl><dt>${L('Prize', 'Prime')}</dt><dd>${money(r.prize)}</dd><dt>Sponsors</dt><dd>${money(r.sponsor)}</dd><dt>${L('Salaries', 'Salaires')}</dt><dd>${money(-r.salary)}</dd><dt>${L('Earnings', 'Gains')}</dt><dd><b>${money(r.prize + r.sponsor + r.severance - r.salary)}</b></dd></dl>
        ${r.dismissed ? `<p class="small">${L(`${r.dismissed} mechanic${plural(r.dismissed)} dismissed: +`, `${r.dismissed} Mécano${plural(r.dismissed)} licencié${plural(r.dismissed)} : +`)}${money(r.severance)}</p>` : ''}
        <div class="total"><span>Total</span><span><b>${r.p.points}</b> pts · ${money(r.p.cash)}</span></div></section>`).join('')}
      <div class="row actions"><button class="btn" data-act="resultok" id="resok">${m.last ? L('Final standings', 'Classement final') : L('Next race: ', 'Course suivante : ') + esc(m.next)}</button></div></div></div>`;
    return;
  }
  desktop.renderModal();
};

// ---------- buttons ----------
document.addEventListener('click', e => {
  const b = e.target.closest('[data-act]'); if(!b) return;
  switch(b.dataset.act){
    case 'phsheet': PH.sheet = b.dataset.v; renderSheet(); break;
    case 'phcard': PH.sheet = 'card'; PH.card = +b.dataset.card; renderSheet(); break;
    case 'phclose': PH.sheet = null; renderSheet(); break;
    case 'phzoom': PH.zoom = !PH.zoom; PH.manual = null; camera(true); break;
    case 'phmenu': UI.modal = {type:'phmenu'}; renderModal(); break;
    case 'phask': UI.modal = {type:'phmenu', confirm:true}; renderModal(); break;
    case 'phresume': UI.modal = null; renderModal(); break;
    case 'phspeed': UI.speed = b.dataset.v; renderModal(); break;
    case 'sound': PH.drawn.strip = null; renderStrip(); break;
    case 'sideways': document.body.classList.add('keep-sideways'); break;
  }
});

// ---------- the race pauses while the menu is open ----------
const emit = hooks.emit;
hooks.emit = async (t, d, G) => {
  const mine = runToken;
  while(UI.modal && UI.modal.type === 'phmenu') await sleep(120);
  if(mine !== runToken) return new Promise(() => {});   // the game was left from the menu
  return emit(t, d, G);
};

// ---------- keep the screen on during a game ----------
let lock = null;
async function stayAwake(){ try { if(PH.on && navigator.wakeLock && !(lock && !lock.released)) lock = await navigator.wakeLock.request('screen'); } catch {} }
document.addEventListener('visibilitychange', () => { if(document.visibilityState === 'visible' && game) stayAwake(); });
const begin = startGame;
startGame = function(){ PH.zoom = true; PH.sheet = null; PH.manual = null; const run = begin(); stayAwake(); return run; };

// ---------- switch between the two layouts ----------
// On many phones the on-screen keyboard shortens the page so much that it counts as "held sideways".
// While someone types, the layout stays as it is: rebuilding it would remove the box and close the keyboard.
const typing = () => !!document.activeElement && document.activeElement.matches('input[type=text],input[type=number]');
const follow = () => { if(mq.matches !== PH.on && !typing()) apply(); };
document.addEventListener('focusout', () => setTimeout(follow, 600));
window.addEventListener('resize', () => { if(typing()) document.activeElement.scrollIntoView({block:'center'}); });   // show the box above the keyboard
function apply(){
  PH.on = mq.matches; PH.drawn = {}; PH.sheet = null; PH.manual = null;
  document.body.classList.toggle('phone', PH.on);
  $('strip').innerHTML = ''; sheetBox.innerHTML = '';
  if(PH.on){
    board.append($('toast'), zoomBtn);
    side.innerHTML = '<div id="ph-driver"></div><div id="ph-action" aria-live="polite"></div><nav id="ph-nav"></nav>';
  } else {
    wrap.append($('toast')); zoomBtn.remove(); wrap.style.width = ''; wrap.style.transform = ''; side.innerHTML = '';
    if(UI.modal && UI.modal.type === 'phmenu') UI.modal = null;
  }
  render();
}
mq.addEventListener('change', follow);
apply();
})();
