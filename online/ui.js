/* Online play on screen: create or join a room, the lobby, then the ordinary game screens fed by messages.
   Loaded last; it adds to the game and changes nothing while playing on one device. */
'use strict';
(() => {
if(!window.CR_ONLINE || !window.CRRoom || !window.crypto || !crypto.subtle) return;   // needs https (or localhost)

const O = {room:null, mirror:null, queue:[], busy:false, token:0, clock:null, away:false, offline:false, screen:'start', message:'', code:'', lobby:null, seat:-1};
const connect = CRRealtime.createConnector(CR_ONLINE);
window.ONLINE = O;
const store = {
  get(k){ try { return JSON.parse(localStorage.getItem('crazyracers.' + k)); } catch { return null; } },
  set(k, v){ try { if(v === null) localStorage.removeItem('crazyracers.' + k); else localStorage.setItem('crazyracers.' + k, JSON.stringify(v)); } catch {} }
};
const myName = () => store.get('name') || '';
const playing = () => !!(game && game.online);
const KIND = {cardPhase:'card', pitEntry:'pit', useChance:'chance', buySponsor:'sponsor', placeSponsors:'place', discard:'discard'};
const SAVED_FOR_MS = 12 * 3600 * 1000;
const savedHost = () => { const s = store.get('hosted'); return s && Date.now() - s.at < SAVED_FOR_MS ? s : null; };
const savedSeat = () => { const s = store.get('joined'); return s && Date.now() - s.at < SAVED_FOR_MS ? s : null; };

// ---------- room messages ----------
const handlers = {
  onLobby(lobby, seat){ O.lobby = lobby; O.seat = seat; O.message = '';
    if(!playing() && !lobby.started){ O.screen = 'lobby'; show(); }
    else if(!playing() && O.screen !== 'wait'){ O.screen = 'wait'; show(); }
    else if(playing()) status(); },
  onGame(msg){
    // the others are ready and the next race starts: close the results
    if(msg.t === 'event' && msg.type === 'raceStart' && UI.modal && UI.modal.type === 'result'){ const m = UI.modal; UI.modal = null; render(); m.res(); }
    if((msg.t === 'ask' || msg.t === 'waiting') && msg.msLeft != null) msg.until = performance.now() + msg.msLeft;
    O.queue.push(msg); pump();
  },
  onStatus(s){ O.offline = s === 'offline'; status(); },
  onHost(here){ O.away = !here; if(here && O.room && !O.room.host) O.room.hello(); status(); },
  onError(reason){
    if(O.over && reason === 'closed'){ O.room = null; return status(); }   // the results stay on screen
    const text = {notfound:L('No room answers to this code. Check it, and that its creator has the game open.', 'Aucun salon ne répond à ce code. Vérifiez-le, et que son créateur a le jeu ouvert.'),
      full:L('This room is full.', 'Ce salon est complet.'), started:L('This game has already started.', 'Cette partie a déjà commencé.'), closed:L('The creator closed the room.', 'Le créateur a fermé le salon.')}[reason];
    const was = playing(); O.room = null; store.set('joined', null); reset();
    O.screen = 'start'; O.message = text; if(was) resetGame(); show();
  }
};

// messages are shown one after the other, at the pace of the animations
async function pump(){
  if(O.busy) return; O.busy = true; const token = O.token;
  while(O.queue.length && token === O.token){
    const msg = O.queue.shift();
    if(!O.mirror) O.mirror = CRMirror.createMirror({boards:TRACKS, seat:O.seat});
    if(!playing() && msg.t !== 'state' && msg.t !== 'hand') continue;
    const got = O.mirror.apply(msg);
    try {
      if(got.t === 'state') enter();
      else if(got.t === 'hand'){ if(playing()) render(); }
      else if(got.t === 'event'){
        UI.pending = null; UI.sel = null; O.clock = null;
        const behind = O.queue.length > 14; UI.speed = behind ? 'instant' : 'normal';   // catch up after an absence
        await hooks.emit(got.type, got.data, O.mirror.G);
        if(got.type === 'raceEnd' && token === O.token && O.room) O.room.send({t:'ready'});
      } else if(got.t === 'waiting'){ O.clock = {seat:got.seat, until:msg.until}; render(); }
      else if(got.t === 'ask') question(got.ask, msg.until);
      else if(got.t === 'closed'){ if(UI.pending && UI.pending.askId === got.id){ UI.pending = null; UI.sel = null; toast(L('Time is up.', 'Temps écoulé.')); setTimeout(() => toast(''), 1600); render(); } }
      else if(got.t === 'end'){ UI.pending = null; UI.cur = null; O.clock = null; O.over = true; store.set('hosted', null); store.set('joined', null); sfx('champion'); UI.modal = {type:'final', final:O.mirror.G.final}; render(); }
    } catch(err){ console.error(err); }
    status();
  }
  if(token === O.token) O.busy = false;
}
// the first (or a fresh) picture of the game
function enter(){
  const G = O.mirror.G;
  if(!playing()){
    runToken++; stopSfx('theme'); stopSounds(); UI.waiting = false; UI.gridWait = false; O.over = false;
    UI.humans = 1; UI.dice = null; UI.cur = null; UI.pending = null; UI.speed = 'normal';
    game = {G, online:true, seat:O.seat, progress:O.mirror.progress};
    UI.boards = O.lobby.boardKeys.map(k => TRACKS[k]);
    UI.boards.forEach(t => { new Image().src = trackImage(t); });
    document.body.classList.add('online'); showBoard(G.board); UI.modal = null; buildCars();
    try { if(navigator.wakeLock) navigator.wakeLock.request('screen').catch(() => {}); } catch {}
  } else { UI.pending = null; showBoard(G.board); if(UI.modal && UI.modal.type !== 'final') UI.modal = null; }
  render(); snapCars();
}
function question(a, until){
  O.clock = {seat:O.seat, until};
  UI.cur = a.ctx.p;
  if(a.kind === 'placeSponsors') UI.place = {};
  const q = {type:KIND[a.kind], ctx:a.ctx, askId:a.id}, token = O.token;
  ask(q).then(value => { O.clock = null; if(token === O.token && O.room) O.room.send({t:'answer', id:a.id, value}); });
}
function reset(){ O.token++; O.busy = false; O.queue = []; O.mirror = null; O.clock = null; O.away = false; O.offline = false; O.lobby = null; O.seat = -1; O.over = false; document.body.classList.remove('online'); status(); }
function leave(){
  if(O.room){ O.room.leave(); if(O.room.host) store.set('hosted', null); }
  store.set('joined', null); O.room = null; reset();
}

// ---------- create, join, resume ----------
const saveHost = s => store.set('hosted', s && s.record !== undefined ? {...s, at:Date.now()} : null);
async function create(){
  O.screen = 'wait'; O.message = L('Opening the room…', 'Ouverture du salon…'); show();
  reset(); O.room = await CRRoom.createRoom({connect, boards:TRACKS, name:myName() || L('Player 1', 'Joueur 1'), lang:UI.lang, handlers, save:saveHost, pace:CR_ONLINE.pace});
}
async function resume(){
  const saved = savedHost(); if(!saved) return;
  O.screen = 'wait'; O.message = L('Reopening the room…', 'Réouverture du salon…'); show();
  reset(); O.seat = 0; O.lobby = saved.lobby; O.room = await CRRoom.resumeRoom({connect, boards:TRACKS, saved, handlers, save:saveHost, pace:CR_ONLINE.pace});
}
async function join(code, identity){
  code = CRRoom.cleanCode(code);
  if(code.length !== 5){ O.message = L('A room code has 5 letters or figures.', 'Un code de salon a 5 lettres ou chiffres.'); return show(); }
  O.screen = 'wait'; O.message = L('Looking for the room…', 'Recherche du salon…'); show();
  reset(); O.room = await CRRoom.joinRoom({connect, code, name:myName() || L('Friend', 'Ami'), identity, handlers});
  store.set('joined', {code, identity:O.room.identity, at:Date.now()});
}

// ---------- windows ----------
const link = code => location.origin + location.pathname + '?room=' + code;
function startHTML(){
  const host = savedHost(), seat = savedSeat();
  return `<label class="f" for="onname">${L('Your name', 'Votre nom')}<input type="text" id="onname" maxlength="14" autocomplete="nickname" value="${esc(myName())}" placeholder="${L('Your name', 'Votre nom')}"></label>
    ${host ? `<button class="btn wide" data-act="onresume">${L('Reopen my room', 'Rouvrir mon salon')} ${esc(host.lobby.code)}</button>` : ''}
    ${seat && !O.code ? `<button class="btn wide" data-act="onrejoin">${L('Return to room', 'Revenir au salon')} ${esc(seat.code)}</button>` : ''}
    ${O.code ? '' : `<button class="btn wide${host || seat ? ' alt' : ''}" data-act="oncreate">${L('Create a room', 'Créer un salon')}</button><p class="or">${L('or join your friends', 'ou rejoignez vos amis')}</p>`}
    <div class="joinrow"><input type="text" id="oncode" maxlength="7" autocapitalize="characters" autocomplete="off" spellcheck="false" aria-label="${L('Room code', 'Code du salon')}" placeholder="${L('CODE', 'CODE')}" value="${esc(O.code)}"><button class="btn" data-act="onjoin">${L('Join', 'Rejoindre')}</button></div>`;
}
function lobbyHTML(){
  const l = O.lobby, host = O.room && O.room.host, s = l.settings;
  const levels = [['open','Open to a friend','Libre pour un ami'], ['none','Novice bot','Bot novice'], ['amateur','Amateur bot','Bot amateur'], ['pro','Pro bot','Bot pro'], ['random','Random bot','Bot au hasard']];
  const label = k => { const x = levels.find(v => v[0] === k); return x ? L(x[1], x[2]) : k; };
  const seats = l.seats.map((x, i) => {
    let body;
    if(x.kind === 'human') body = `<span class="who"><b>${esc(x.name)}</b>${i === O.seat ? youMark() : ''}</span><span class="dot ${x.here ? 'on' : ''}" title="${x.here ? L('Connected', 'Connecté') : L('Away', 'Absent')}"></span>`;
    else if(host) body = `<select data-seat="${i}" aria-label="${L('Place', 'Place')} ${i + 1}">${levels.map(([k]) => `<option value="${k}" ${x.kind === k ? 'selected' : ''}>${label(k)}</option>`).join('')}</select>`;
    else if(x.kind === 'open') body = `<button class="btn alt sm" data-act="onsit" data-v="${i}">${L('Free: take this car', 'Libre : prendre cette voiture')}</button>`;
    else body = `<span class="who">${label(x.kind)}</span>`;
    return `<div class="seat">${carIcon(i)}${body}</div>`;
  }).join('');
  const presets = [[1,3,L('Quick', 'Rapide')], [3,3,'Standard'], [5,3,L('Championship', 'Championnat')]];
  const setup = host ? `<div class="hostset">
      <div class="row"><span class="label">${L('Players', 'Joueurs')}</span><div class="seg">${[2,3,4,5,6].map(n => `<button data-act="onplayers" data-v="${n}" aria-pressed="${l.seats.length === n}">${n}</button>`).join('')}</div></div>
      <label class="f">${L('Length', 'Durée')}<select id="onlength">${presets.map(([r, laps, n]) => `<option value="${r},${laps}" ${s.races === r && s.laps === laps ? 'selected' : ''}>${n}: ${r} ${racesWord(r)}, ${laps} ${lapsWord(laps)}</option>`).join('')}</select></label>
      <label class="f">${L('Circuit', 'Circuit')}<select id="oncircuit"><option value="random" ${s.circuit === 'random' ? 'selected' : ''}>${L('Random', 'Au hasard')}</option>${Object.entries(TRACKS).map(([k, t]) => `<option value="${k}" ${s.circuit === k ? 'selected' : ''}>${trackName(t)}</option>`).join('')}</select></label></div>`
    : `<p class="small">${s.races} ${racesWord(s.races)}, ${s.laps} ${lapsWord(s.laps)} · ${nameOf(s.circuit)}</p>`;
  const open = l.seats.filter(x => x.kind === 'open').length;
  return `<div class="codebox"><span class="label">${L('Room code', 'Code du salon')}</span><b class="code">${esc(l.code)}</b><button class="btn alt sm" data-act="onshare" id="onshare">${L('Share the link', 'Partager le lien')}</button></div>
    <div class="lobbycols"><div class="seats">${seats}</div>${setup}</div>
    <p class="small">${L('30 seconds a turn.', '30 secondes par tour.')} ${host ? (open ? L('Free places become random bots when you start.', 'Les places libres deviennent des bots au hasard au départ.') : '') + ' ' + L('Keep this screen open: your device runs the game.', 'Gardez cet écran ouvert : votre appareil fait tourner la partie.') : L('Waiting for the creator to start…', 'En attente du départ par le créateur…')}</p>
    ${host ? `<button class="btn wide go" data-act="onstart">${L('Start the game', 'Lancer la partie')}</button>` : ''}`;
}
function windowHTML(){
  const title = O.screen === 'lobby' ? L('Waiting room', 'Salle d’attente') : L('Play online', 'Jouer en ligne');
  const body = O.screen === 'lobby' && O.lobby ? lobbyHTML() : O.screen === 'wait' ? `<p class="wait">${esc(O.message || L('Joining the game…', 'Connexion à la partie…'))}</p>` : startHTML();
  return `<div class="scrim"><div class="modal online" role="dialog" aria-modal="true" aria-label="${title}"><div class="row head"><h2 class="grow">${title}</h2><button class="btn alt close" data-act="onclose" aria-label="${L('Close and go back to the opening page', 'Fermer et revenir à l’accueil')}">✕</button></div>
    ${O.screen !== 'wait' && O.message ? `<p class="problem" role="alert">${esc(O.message)}</p>` : ''}${body}</div></div>`;
}
function show(){ UI.modal = {type:'online'}; renderModal(); }

const baseModal = renderModal;
renderModal = function(){
  const m = UI.modal, el = $('modal');
  if(m && m.type === 'online'){
    queueMicrotask(theme);
    const active = document.activeElement, id = active && el.contains(active) ? active.id : '', typed = id === 'onname' || id === 'oncode' ? active.value : null;
    const html = windowHTML(); if(el.dataset.online === html && el.querySelector('.modal.online')) return;
    el.innerHTML = html; el.dataset.online = html;
    if(typed !== null && $(id)){ $(id).value = typed; $(id).focus({preventScroll:true}); }
    return;
  }
  if(m && m.type === 'onleave'){
    el.innerHTML = `<div class="scrim"><div class="modal" role="dialog" aria-modal="true"><h2>${L('Leave the game?', 'Quitter la partie ?')}</h2><p>${O.room && O.room.host ? L('Your device runs this game: it will end for everyone.', 'Votre appareil fait tourner la partie : elle s’arrêtera pour tout le monde.') : L('A bot will drive your car.', 'Un bot conduira votre voiture.')}</p>
      <div class="row actions"><button class="btn" data-act="onleave">${L('Leave', 'Quitter')}</button><button class="btn alt" data-act="onstay">${L('Keep playing', 'Continuer')}</button></div></div></div>`;
    return;
  }
  baseModal();
};
const baseHome = homeHTML;
homeHTML = function(){
  return baseHome().replace('<button class="btn alt" data-act="rules">', `<button class="btn alt" data-act="online" id="onlinebtn">${L('Play online', 'Jouer en ligne')}</button><button class="btn alt" data-act="rules">`);
};

// ---------- during the game: the turn clock, and news of the connection ----------
const net = document.createElement('div'); net.id = 'netbar'; net.hidden = true; net.setAttribute('role', 'status'); document.body.appendChild(net);
const baseStrip = renderStrip;
renderStrip = function(){
  baseStrip(); if(!playing()) return;
  const el = $('strip'), phone = document.body.classList.contains('phone');
  const quit = el.querySelector('button[data-act=menu]'); if(quit) quit.textContent = L('Leave', 'Quitter');
  if(!el.querySelector('#turnclock')){ const c = document.createElement('span'); c.id = 'turnclock'; c.className = 'clock'; (phone ? el.querySelector('.ph-title span') : el).appendChild(c); }
  status();
};
function status(){
  const c = $('turnclock');
  if(c){
    let text = '', urgent = false;
    if(playing() && O.clock && !O.over){
      const left = Math.max(0, Math.ceil((O.clock.until - performance.now()) / 1000)), p = O.clock.seat == null ? null : game.G.players[O.clock.seat];
      const mine = O.clock.seat === O.seat;
      text = (mine ? L('Your turn', 'À vous') : p ? esc(p.name) : game.G.phase === 'result' ? L('Results', 'Résultats') : L('Starting grid', 'Grille')) + ' · ' + left + ' s'; urgent = mine && left <= 10;
    }
    if(c.textContent !== text) c.textContent = text;
    c.classList.toggle('urgent', urgent); c.classList.toggle('mine', !!(O.clock && O.clock.seat === O.seat));
  }
  const news = !O.room || O.over ? '' : O.offline ? L('Connection lost. Reconnecting…', 'Connexion perdue. Reconnexion…') : O.away && !O.room.host ? L('The room creator is away. The game resumes when they return.', 'Le créateur du salon est absent. La partie reprendra à son retour.') : '';
  if(net.textContent !== news) net.textContent = news; net.hidden = !news;
}
setInterval(status, 250);

// ---------- buttons ----------
document.addEventListener('click', e => {
  const b = e.target.closest('[data-act]'); if(!b) return;
  const a = b.dataset.act;
  // leaving an online game: these buttons mean "new game" or "quit" on one device
  if((a === 'menu' || a === 'quit' || a === 'phask') && playing()){
    e.stopPropagation();
    if(O.over){ leave(); UI.modal = 'home'; resetGame(); } else { O.paused = UI.modal; UI.modal = {type:'onleave'}; renderModal(); }
    return;
  }
  if(a === 'readygo' && playing() && O.room) O.room.send({t:'ready'});   // the grid is read: the game may go on
  if(!a.startsWith('on')) return;
  e.stopPropagation();
  const typed = () => { const n = $('onname'); if(n) store.set('name', CRRoom.cleanName(n.value)); };
  if(a === 'online'){ O.screen = O.room && O.lobby ? 'lobby' : 'start'; O.message = ''; show(); }
  else if(a === 'onclose'){ if(O.room) leave(); O.code = ''; O.message = ''; UI.modal = 'home'; renderModal(); }
  else if(a === 'oncreate'){ typed(); create(); }
  else if(a === 'onresume'){ resume(); }
  else if(a === 'onrejoin'){ typed(); const s = savedSeat(); join(s.code, s.identity); }
  else if(a === 'onjoin'){ typed(); const code = CRRoom.cleanCode($('oncode').value), s = savedSeat(); O.code = ''; join(code, s && s.code === code ? s.identity : undefined); }
  else if(a === 'onsit'){ O.room.sit(+b.dataset.v); }
  else if(a === 'onplayers'){ O.room.setPlayers(+b.dataset.v); }
  else if(a === 'onstart'){ O.screen = 'wait'; O.message = L('Starting…', 'Départ…'); show(); O.room.start(); }
  else if(a === 'onshare'){
    const url = link(O.lobby.code), done = () => { const el = $('onshare'); if(el) el.textContent = L('Link copied', 'Lien copié'); };
    if(navigator.share && matchMedia('(pointer:coarse)').matches) navigator.share({title:'Crazy Racers', text:L('Join my race! Room code ', 'Rejoins ma course ! Code du salon ') + O.lobby.code, url}).catch(() => {});
    else if(navigator.clipboard) navigator.clipboard.writeText(url).then(done, () => window.prompt(L('Copy this link', 'Copiez ce lien'), url));
    else window.prompt(L('Copy this link', 'Copiez ce lien'), url);
  }
  else if(a === 'onleave'){ leave(); UI.modal = 'home'; resetGame(); }
  else if(a === 'onstay'){ UI.modal = O.paused && O.paused.type === 'result' ? O.paused : null; render(); }
}, true);
document.addEventListener('change', e => {
  if(!O.room || !O.room.host) return;
  const t = e.target;
  if(t.dataset.seat) O.room.setSeat(+t.dataset.seat, t.value);
  else if(t.id === 'onlength'){ const [races, laps] = t.value.split(',').map(Number); O.room.setSettings({races, laps}); }
  else if(t.id === 'oncircuit'){ O.room.setSettings({circuit:t.value}); useCircuit(t.value); }
});
document.addEventListener('keydown', e => { if(e.key === 'Enter' && e.target.id === 'oncode') document.querySelector('[data-act=onjoin]').click(); });
// closing the creator's page stops the game for everyone: ask first
window.addEventListener('beforeunload', e => { if(O.room && O.room.host && !O.over && (playing() || (O.lobby && O.lobby.seats.some((s, i) => i && s.kind === 'human')))){ e.preventDefault(); e.returnValue = ''; } });

// a shared link opens the game on the join screen
const wanted = CRRoom.cleanCode(new URLSearchParams(location.search).get('room'));
if(wanted.length === 5){ O.code = wanted; history.replaceState(null, '', location.pathname); O.screen = 'start'; show(); }
else if(UI.modal === 'home') renderModal();
})();
