/* The rules, readable inside the game, in the language chosen on the opening page (UI.lang).
   Any button with data-act="rules" opens them. The text comes from rules-en.js and rules-fr.js. The race waits while the page is open, and closing it changes nothing. */
'use strict';
(() => {
const page = document.createElement('div');
page.id = 'rules'; page.hidden = true;
page.setAttribute('role', 'dialog'); page.setAttribute('aria-modal', 'true'); page.setAttribute('aria-labelledby', 'rulestitle');
let opener = null;

const WORDS = {
  en: {title:'Game rules', close:'Close', missing:'The rules could not be loaded.',
    app:'The app is played by 2 to 6 drivers. Team mode and games with more than 6 players are for the board game. The app’s Event cards and Race card quantities are provisional.'},
  fr: {title:'Règles du jeu', close:'Fermer', missing:'Les règles n’ont pas pu être chargées.',
    app:'Dans l’application, on joue de 2 à 6 pilotes. Le mode Écuries et les parties à plus de 6 joueurs se jouent avec le jeu de plateau. Les cartes Événement et la répartition des cartes Course de l’application sont provisoires.'}
};
function build(){
  const lang = UI.lang === 'fr' ? 'fr' : 'en', w = WORDS[lang], sections = (lang === 'fr' ? window.RULES_FR : window.RULES_EN) || [];
  page.lang = lang; page.dataset.built = lang;
  page.innerHTML = `<div class="rules-box">
    <header><h2 id="rulestitle">${w.title}</h2><button class="btn" data-act="rulesclose">${w.close}</button></header>
    <div class="rules-body">
      <p class="rules-app">${w.app}</p>
      ${sections.length ? sections.map((s, i) => `<details ${i === 0 ? 'open' : ''}><summary>${s.title}</summary><div class="rules-text">${s.html}</div></details>`).join('') : `<p>${w.missing}</p>`}
    </div></div>`;
  // opening a section brings its title to the top, so it can be read from the beginning
  page.querySelectorAll('summary').forEach(s => s.addEventListener('click', () => setTimeout(() => { if(s.parentElement.open) s.scrollIntoView({block:'start'}); }, 0)));
}
const behind = () => [document.querySelector('.app'), $('modal'), $('sheet')].filter(Boolean);
function open(from){
  if(page.dataset.built !== (UI.lang === 'fr' ? 'fr' : 'en')) build();   // rebuilt only when the language changes
  opener = from; page.hidden = false;
  behind().forEach(e => { e.inert = true; });
  page.querySelector('[data-act=rulesclose]').focus();
}
function close(){
  if(page.hidden) return;
  page.hidden = true;
  behind().forEach(e => { e.inert = false; });
  if(opener && opener.isConnected) opener.focus();
}
document.body.appendChild(page);
document.addEventListener('click', e => {
  const b = e.target.closest('[data-act]'); if(!b) return;
  if(b.dataset.act === 'rules') open(b);
  if(b.dataset.act === 'rulesclose') close();
});
document.addEventListener('keydown', e => { if(e.key === 'Escape') close(); });

// the race pauses while someone is reading
const emit = hooks.emit;
hooks.emit = async (t, d, G) => {
  const mine = runToken;
  while(!page.hidden) await sleep(120);
  if(mine !== runToken) return new Promise(() => {});
  return emit(t, d, G);
};
})();
