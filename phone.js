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
const PROBLEM = {tire:'Worn tyre', engine:'Engine', gear:'Gearbox'};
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
  zoomBtn.hidden = !game; const label = PH.zoom ? 'Whole circuit' : 'Follow car'; if(zoomBtn.textContent !== label) zoomBtn.textContent = label;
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
  const p = viewer(), ph = {trial:'Qualifying lap', grid:'Starting grid', sponsors:'Sponsors', race:'Round ' + G.round, result:'Race result', done:'Championship over'}[G.phase] || '';
  const lap = G.phase === 'race' && p && (p.crossings > 0 || p.finished) ? ' · ' + laps(p) : '';
  put('strip', `<button class="ph-icon" data-act="phmenu" aria-label="Menu">${ICON.menu}</button>
    <div class="ph-title"><b>Race ${G.race}/${G.rules.races}${lap}</b><span>${esc(BOARD.name)} · ${ph}</span></div>
    <button class="ph-icon" data-act="sound" aria-label="Sound ${UI.sound ? 'on' : 'off'}" aria-pressed="${UI.sound}">${UI.sound ? ICON.on : ICON.off}</button>`);
};

// ---------- bottom area ----------
function driverHTML(p){
  const second = p.hired >= 5 ? 'Green' : p.hired >= 3 ? 'Orange' : 'Red';
  const mods = p.mods.reduce((s, m) => s + m.n, 0);
  const chips = p.problems.map(k => `<span class="chip bad">${PROBLEM[k]}</span>`).join('')
    + (mods ? `<span class="chip ${mods > 0 ? 'good' : 'bad'}">${mods > 0 ? '+' : ''}${mods} next roll</span>` : '')
    + (p.sponsorCards ? `<span class="chip spons">S${p.sponsorCards}</span>` : '')
    + (p.isBot ? '<span class="chip">bot</span>' : '');
  return `${chipOf(p)}<div class="ph-who"><b>${esc(p.name)}</b><div class="chips">${chips || `<span class="chip">${p.hand.length} card${p.hand.length === 1 ? '' : 's'}</span>`}</div></div>
    <div class="ph-nums"><b>$${fmt(p.cash)}</b><span>${p.points} pts · ${p.problems.length ? second : 'White + ' + second}</span></div>`;
}
function whyNot(p, c){
  const R = game.G.rules, q = UI.pending;
  if(!q.ctx.canPlay) return 'You have already played a card this turn.';
  if(c.t === 'fix' && !p.problems.includes(c.k)) return 'Your car doesn’t have this problem.';
  if(c.t === 'chance' && !p.problems.length) return 'Your car has no problem to repair. Keep this card: it is offered at the end of a move when you are a few points short.';
  if(c.t === 'chance' && p.cash < R.chanceFixCost) return `You need $${fmt(R.chanceFixCost)} to repair a problem with this card.`;
  return '';
}
const finalTurn = p => !p.isBot && game.G.phase === 'race' && !p.finished && game.G.players.every(q => q === p || q.finished || q.bankrupt);
function actionAreaHTML(p){
  const G = game.G, q = UI.pending;
  if(q && q.type === 'card'){
    const cards = q.ctx.p.hand.map((c, i) => { const ci = cardInfo(c);
      return `<button class="ph-card ${ci.kind}${whyNot(q.ctx.p, c) ? ' off' : ''}" data-act="phcard" data-card="${i}">${ci.title}</button>`; }).join('');
    const hint = finalTurn(q.ctx.p) ? 'Final turn: cross the line farther than the car that finished this round.'
      : !cards ? 'No race cards. Roll the dice.' : q.ctx.canPlay ? 'Tap a card to read or play it, then roll.' : 'Card played. Roll the dice.';
    return `<p class="ph-hint">${hint}</p>${cards ? `<div class="ph-cards">${cards}</div>` : ''}<button class="btn ph-roll" data-act="roll">Roll the dice</button>`;
  }
  if(q && (q.type === 'place' || q.type === 'discard')) return `<p class="ph-wait">${q.type === 'place' ? 'Place your sponsors' : 'Discard a card'}</p>`;
  if(q) return actionHTML();   // pit lane, Chance and sponsor questions
  const who = !p ? {trial:'Qualifying lap', grid:'The grid is set', sponsors:'Sponsors are being placed', race:'Lights out!'}[G.phase] || 'Get ready'
    : p.isBot ? `${esc(p.name)} is driving…` : 'Your move';
  return (UI.dice ? diceHTML() : '') + `<div class="ph-wait">${who}</div>`;
}
function navHTML(){
  const p = viewer(), q = UI.pending, R = game.G.rules;
  const canHire = q && q.type === 'card' && p === q.ctx.p && p.hired < R.meccanos.length && p.cash >= R.meccanos[p.hired].hire;
  return `<button data-act="phsheet" data-v="standings">Standings</button>
    <button data-act="phsheet" data-v="team">Team ${p.hired}/${R.meccanos.length}${canHire ? '<span class="dotmark" aria-label="you can hire"></span>' : ''}</button>
    <button data-act="phsheet" data-v="log">Race log</button>`;
}

// ---------- panels ----------
function sheetContent(){
  const q = UI.pending;
  // questions that need room open by themselves and stay until answered
  if(q && q.type === 'place') return {title:'Place sponsors', body:actionHTML(), locked:true};
  if(q && q.type === 'discard') return {title:`Too many cards: discard one`, body:actionHTML(), locked:true};
  if(!PH.sheet || !game) return null;
  const G = game.G, p = viewer();
  if(PH.sheet === 'standings') return {title:'Standings', body:standingsHTML()};
  if(PH.sheet === 'log') return {title:'Race log', body:`<div class="log">${G.log.slice(-40).reverse().map(l => `<div>${esc(l)}</div>`).join('')}</div>`};
  if(PH.sheet === 'team'){
    const R = G.rules, canHire = q && q.type === 'card' && q.ctx.p === p;
    const rows = R.meccanos.map((m, i) => {
      const state = i < p.hired ? 'in' : i === p.hired ? 'next' : '';
      const die = i === 2 ? '<em class="ph-die orange">Orange die</em>' : i === 4 ? '<em class="ph-die green">Green die</em>' : '';
      const right = i < p.hired ? '<span>In team</span>' : i === p.hired && canHire ? `<button class="btn" data-act="hire" ${p.cash >= m.hire ? '' : 'disabled'}>Hire</button>` : '';
      return `<div class="ph-mech ${state}"><img src="assets/mechanics/${i + 1}.png" alt=""><div><b>Mechanic ${i + 1}${die}</b><span>Hire $${fmt(m.hire)} · salary $${fmt(m.salary)} a race</span></div>${right}</div>`;
    }).join('');
    const note = canHire ? `You have $${fmt(p.cash)}. A new die needs every mechanic up to its mark.` : 'You can hire on your turn, before rolling the dice.';
    return {title:`${esc(p.name)}: team`, body:`<p class="small">${note}</p>${rows}`};
  }
  if(PH.sheet === 'card' && q && q.type === 'card' && q.ctx.p.hand[PH.card]){
    const me = q.ctx.p, c = me.hand[PH.card], ci = cardInfo(c), why = whyNot(me, c), i = PH.card;
    let act = '';
    if(why) act = `<p class="ph-why">${why}</p>`;
    else if(c.t === 'prob' || c.t === 'drive'){
      const list = G.players.filter(x => !x.bankrupt && !x.finished && (c.t === 'prob' ? x !== me && !x.problems.includes(c.k) : true));
      act = list.length ? `<p class="small">Choose the driver:</p><div class="ph-targets">${list.map(x => `<button class="btn alt" data-act="play" data-card="${i}" data-target="${x.id}">${chipOf(x)}${esc(x.name)}${x === me ? ' (you)' : ''}</button>`).join('')}</div>` : '<p class="ph-why">No driver can receive this card now.</p>';
    } else if(c.t === 'chance'){
      act = `<p class="small">Pay $${fmt(G.rules.chanceFixCost)} with this card to remove one problem:</p>${me.problems.map(k => `<button class="btn" data-act="play" data-card="${i}" data-fix="${k}">Fix ${PROBLEM[k].toLowerCase()}</button>`).join('')}`;
    } else act = `<button class="btn" data-act="play" data-card="${i}">Play ${ci.title}</button>`;
    return {title:ci.title, body:`<p class="ph-desc">${ci.desc}</p>${act}`};
  }
  PH.sheet = null; return null;
}
function renderSheet(){
  const s = PH.on ? sheetContent() : null;
  if(!s){ if(sheetBox.innerHTML) sheetBox.innerHTML = ''; PH.drawn.sheet = ''; PH.sheetTitle = null; return; }
  const same = PH.sheetTitle === s.title, html = `<div class="ph-scrim" ${s.locked ? '' : 'data-act="phclose"'}></div><div class="ph-sheet${same ? ' again' : ''}" role="dialog" aria-modal="true" aria-label="${s.title}">
    <div class="ph-sheethead"><h2>${s.title}</h2>${s.locked ? '' : '<button class="ph-icon" data-act="phclose" aria-label="Close">✕</button>'}</div><div class="ph-sheetbody">${s.body}</div></div>`;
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
    const html = `<div class="scrim"><div class="modal" role="dialog" aria-modal="true" aria-label="Menu"><h2>${m.confirm ? 'End this game?' : 'Menu'}</h2>
      ${m.confirm ? '<p>The championship in progress will be lost.</p><button class="btn" data-act="menu">Yes, new game</button><button class="btn alt" data-act="phresume">Keep playing</button>'
        : `<p class="small">Speed</p><div class="ph-speed">${Object.keys(STEP).map(k => `<button class="btn ${UI.speed === k ? '' : 'alt'}" data-act="phspeed" data-v="${k}" aria-pressed="${UI.speed === k}">${k[0].toUpperCase() + k.slice(1)}</button>`).join('')}</div>
           <button class="btn alt" data-act="soundtest">Test sound</button><p class="small" id="soundstatus" role="status"></p><button class="btn alt" data-act="rules" lang="${UI.lang}">${HOME[UI.lang].rules}</button><button class="btn alt" data-act="phask">New game</button><button class="btn" data-act="phresume">Back to the race</button>`}</div></div>`;
    if(PH.drawn.menu !== html || !el.firstChild){ el.innerHTML = html; PH.drawn.menu = html; }
    return;
  }
  PH.drawn.menu = null;
  if(PH.on && m && m.type === 'result'){
    const money = n => (n < 0 ? '−$' : '$') + fmt(Math.abs(n));
    el.innerHTML = `<div class="scrim"><div class="modal" role="dialog" aria-modal="true"><h2>Race ${game.G.race} result</h2><p class="small">${esc(BOARD.name)}. Earnings = prize + sponsors − salaries, plus any severance.</p>
      ${m.rows.map(r => `<section class="ph-res"><header><span>${r.rank + 1}.</span>${chipOf(r.p)}<span>${esc(r.p.name)}${r.p.bankrupt ? ' (bankrupt)' : ''}</span><span>+${r.pts} pts</span></header>
        <dl><dt>Prize</dt><dd>$${fmt(r.prize)}</dd><dt>Sponsors</dt><dd>$${fmt(r.sponsor)}</dd><dt>Salaries</dt><dd>${money(-r.salary)}</dd><dt>Earnings</dt><dd><b>${money(r.prize + r.sponsor + r.severance - r.salary)}</b></dd></dl>
        ${r.dismissed ? `<p class="small">${r.dismissed} mechanic${r.dismissed > 1 ? 's' : ''} dismissed: +$${fmt(r.severance)}</p>` : ''}
        <div class="total"><span>Total</span><span><b>${r.p.points}</b> pts · $${fmt(r.p.cash)}</span></div></section>`).join('')}
      <div class="row actions"><button class="btn" data-act="resultok" id="resok">${m.last ? 'Final standings' : 'Next race: ' + esc(m.next)}</button></div></div></div>`;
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
function apply(){
  PH.on = mq.matches; PH.drawn = {}; PH.sheet = null; PH.manual = null;
  document.body.classList.toggle('phone', PH.on);
  $('strip').innerHTML = ''; sheetBox.innerHTML = '';
  if(PH.on){
    board.append($('toast'), zoomBtn);
    side.innerHTML = '<div id="ph-driver"></div><div id="ph-action" aria-live="polite"></div><nav id="ph-nav" aria-label="Game panels"></nav>';
  } else {
    wrap.append($('toast')); zoomBtn.remove(); wrap.style.width = ''; wrap.style.transform = ''; side.innerHTML = '';
    if(UI.modal && UI.modal.type === 'phmenu') UI.modal = null;
  }
  render();
}
mq.addEventListener('change', apply);
apply();
})();
