// Turns the two rule books in docs/ into PDFs and into the rules shown in the game:
//   docs/regles-du-jeu.html -> docs/Regles-du-jeu.pdf and rules-fr.js
//   docs/rules-en.html      -> docs/Game-rules.pdf and rules-en.js
//   node tools/make_rules_pdf.js
// The card pictures in docs/img are left out of the in-game version, which is public with the game.
// Needs a Chromium browser: set CHROME=/path/to/chrome, or run "npx playwright install chromium".
const {spawn} = require('child_process'), fs = require('fs'), os = require('os'), path = require('path');
const ROOT = path.join(__dirname, '..');
function findChrome() {
  if (process.env.CHROME) return process.env.CHROME;
  const base = path.join(os.homedir(), '.cache/ms-playwright');
  for (const dir of fs.existsSync(base) ? fs.readdirSync(base).sort().reverse() : []) {
    if (!dir.startsWith('chromium')) continue;
    for (const sub of fs.readdirSync(path.join(base, dir))) for (const exe of ['chrome-headless-shell', 'chrome']) {
      const f = path.join(base, dir, sub, exe); if (fs.existsSync(f) && fs.statSync(f).isFile()) return f;
    }
  }
  throw new Error('No Chromium found. Set CHROME=/path/to/chrome');
}
const BOOKS = [
  {source: 'docs/regles-du-jeu.html', pdf: 'docs/Regles-du-jeu.pdf', script: 'rules-fr.js', name: 'RULES_FR', first: 'Présentation', footer: 'Crazy Racers · Règle du jeu · version du 29 novembre 2026'},
  {source: 'docs/rules-en.html', pdf: 'docs/Game-rules.pdf', script: 'rules-en.js', name: 'RULES_EN', first: 'Overview', footer: 'Crazy Racers · Game rules · version of 29 November 2026'}
];
// runs in the browser: one section per big heading, without the card pictures
function sections(first) {
  const main = document.querySelector('main').cloneNode(true);
  main.querySelectorAll('img[src^="img/"], .clear').forEach(e => e.remove());
  main.querySelectorAll('.cartes').forEach(e => e.closest('figure').remove());
  main.querySelectorAll('img').forEach(e => { e.setAttribute('src', e.getAttribute('src').replace(/^\.\.\//, '')); e.setAttribute('loading', 'lazy'); });
  main.querySelectorAll('table').forEach(t => { const box = document.createElement('div'); box.className = 'scroll'; t.replaceWith(box); box.appendChild(t); });
  const list = [{title: first, html: ''}];
  const walk = node => {
    if (node.tagName === 'H1') return;
    if (node.tagName === 'H2') { list.push({title: node.textContent.trim(), html: ''}); return; }
    // a wrapper holding a big heading is opened up, so that heading starts its own section
    if (node.querySelector && node.querySelector('h2')) { [...node.children].forEach(walk); return; }
    list[list.length - 1].html += node.outerHTML;
  };
  [...main.children].forEach(walk);
  return list;
}
(async () => {
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'rules-'));
  const browser = spawn(findChrome(), ['--headless', '--remote-debugging-port=0', '--no-sandbox', '--allow-file-access-from-files', '--user-data-dir=' + profile, 'about:blank'], {stdio: ['ignore', 'ignore', 'pipe']});
  try {
    const port = await new Promise((ok, fail) => { let text = ''; browser.stderr.on('data', d => { text += d; const m = text.match(/127\.0\.0\.1:(\d+)\//); if (m) ok(m[1]); }); browser.on('exit', () => fail(new Error('Chromium stopped: ' + text.slice(-300)))); });
    const tab = (await (await fetch(`http://127.0.0.1:${port}/json`)).json()).find(t => t.type === 'page');
    const ws = new WebSocket(tab.webSocketDebuggerUrl); await new Promise(r => ws.onopen = r);
    let id = 0; const wait = {};
    ws.onmessage = e => { const m = JSON.parse(e.data); if (m.id) wait[m.id](m); };
    const send = (method, params = {}) => new Promise(r => { wait[++id] = r; ws.send(JSON.stringify({id, method, params})); });
    await send('Page.enable');
    for (const book of BOOKS) {
      await send('Page.navigate', {url: 'file://' + encodeURI(path.join(ROOT, book.source))});
      for (let i = 0; i < 100; i++) {
        await new Promise(r => setTimeout(r, 200));
        const r = await send('Runtime.evaluate', {returnByValue: true, expression: `location.pathname.endsWith("${path.basename(book.source)}") && document.readyState === "complete" && document.images.length > 0`});
        if (r.result.result.value) break;
      }
      const broken = await send('Runtime.evaluate', {returnByValue: true, expression: '[...document.images].filter(i => !i.naturalWidth).map(i => i.getAttribute("src"))'});
      if (broken.result.result.value.length) throw new Error('Missing pictures in ' + book.source + ': ' + broken.result.result.value.join(', '));
      const page = await send('Runtime.evaluate', {returnByValue: true, expression: `(${sections})(${JSON.stringify(book.first)})`});
      if (page.result.exceptionDetails) throw new Error(page.result.exceptionDetails.exception.description);
      fs.writeFileSync(path.join(ROOT, book.script), `// made by tools/make_rules_pdf.js from ${book.source}: edit that file, not this one\nwindow.${book.name} = ${JSON.stringify(page.result.result.value)};\n`);
      console.log('written', book.script, page.result.result.value.length, 'sections');
      const pdf = await send('Page.printToPDF', {printBackground: true, preferCSSPageSize: true, displayHeaderFooter: true, headerTemplate: '<span></span>',
        footerTemplate: `<div style="width:100%;font-size:7px;font-family:Arial;color:#555;display:flex;justify-content:space-between;padding:0 12mm"><span>${book.footer}</span><span><span class="pageNumber"></span> / <span class="totalPages"></span></span></div>`});
      const out = path.join(ROOT, book.pdf);
      fs.writeFileSync(out, Buffer.from(pdf.result.data, 'base64'));
      console.log('written', book.pdf, fs.statSync(out).size, 'bytes');
    }
    ws.close();
  } finally { browser.kill(); }
})().catch(e => { console.error(e.message || e); process.exit(1); });
