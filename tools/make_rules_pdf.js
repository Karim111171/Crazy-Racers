// Turns docs/regles-du-jeu.html into docs/Regles-du-jeu.pdf:   node tools/make_rules_pdf.js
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
    await send('Page.navigate', {url: 'file://' + encodeURI(path.join(ROOT, 'docs/regles-du-jeu.html'))});
    for (let i = 0; i < 100; i++) {
      await new Promise(r => setTimeout(r, 200));
      const r = await send('Runtime.evaluate', {returnByValue: true, expression: 'document.readyState === "complete" && document.images.length > 0'});
      if (r.result.result.value) break;
    }
    const broken = await send('Runtime.evaluate', {returnByValue: true, expression: '[...document.images].filter(i => !i.naturalWidth).map(i => i.getAttribute("src"))'});
    if (broken.result.result.value.length) throw new Error('Missing pictures: ' + broken.result.result.value.join(', '));
    const pdf = await send('Page.printToPDF', {printBackground: true, preferCSSPageSize: true, displayHeaderFooter: true, headerTemplate: '<span></span>',
      footerTemplate: '<div style="width:100%;font-size:7px;font-family:Arial;color:#555;display:flex;justify-content:space-between;padding:0 12mm"><span>Crazy Racers · Règle du jeu · version du 29 novembre 2026</span><span><span class="pageNumber"></span> / <span class="totalPages"></span></span></div>'});
    const out = path.join(ROOT, 'docs/Regles-du-jeu.pdf');
    fs.writeFileSync(out, Buffer.from(pdf.result.data, 'base64'));
    console.log('written', out, fs.statSync(out).size, 'bytes');
    ws.close();
  } finally { browser.kill(); }
})().catch(e => { console.error(e.message || e); process.exit(1); });
