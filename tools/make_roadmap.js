// Notes where the road is on every board, so that the game can show its messages beside it.
//
//   node tools/make_roadmap.js        (after node tools/make_circuits.js, or after changing board.jpg)
//
// Output: roadmap.js, one line of 0/1 per circuit: the board cut into 64 x 52 squares, 1 = road, kerb or pit lane.
// Needs a Chromium browser: set CHROME=/path/to/chrome, or install one with "npx playwright install chromium".
const {spawn} = require('child_process'), fs = require('fs'), os = require('os'), path = require('path');
const ROOT = path.join(__dirname, '..'), COLS = 64, ROWS = 52;
require(path.join(ROOT, 'circuits.js'));

// ------------------------------------------------------------------ runs inside the browser
async function read(src, COLS, ROWS) {
  const im = new Image(); im.src = src; await im.decode();
  const c = document.createElement('canvas'); c.width = COLS * 10; c.height = ROWS * 10; const g = c.getContext('2d'); g.drawImage(im, 0, 0, c.width, c.height);
  const d = g.getImageData(0, 0, c.width, c.height).data;
  // asphalt: a middle-to-dark grey with hardly any colour
  const asphalt = i => { const r = d[i], gr = d[i + 1], b = d[i + 2]; return r > 66 && r < 118 && Math.abs(gr - r) < 9 && b - r > -6 && b - r < 17; };
  const road = Array.from({length: ROWS}, (_, y) => Array.from({length: COLS}, (_, x) => {
    let n = 0; for (let j = 0; j < 10; j++) for (let i = 0; i < 10; i++) n += asphalt(((y * 10 + j) * c.width + x * 10 + i) * 4) ? 1 : 0; return n >= 22; }));
  // a lone square is a detail of a picture, not a road; then one more square all round for the kerbs
  const at = (m, x, y) => y >= 0 && y < ROWS && x >= 0 && x < COLS && m[y][x];
  const near = (m, x, y) => [-1, 0, 1].flatMap(dy => [-1, 0, 1].map(dx => at(m, x + dx, y + dy))).filter(Boolean).length;
  const solid = road.map((row, y) => row.map((v, x) => v && near(road, x, y) >= 3));
  return solid.map((row, y) => row.map((_, x) => near(solid, x, y) ? 1 : 0).join('')).join('');
}

// ------------------------------------------------------------------ the script itself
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
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'roadmap-'));
  const browser = spawn(findChrome(), ['--headless', '--remote-debugging-port=0', '--no-sandbox', '--user-data-dir=' + profile, 'about:blank'], {stdio: ['ignore', 'ignore', 'pipe']});
  try {
    const port = await new Promise((ok, fail) => { let text = ''; browser.stderr.on('data', d => { text += d; const m = text.match(/127\.0\.0\.1:(\d+)\//); if (m) ok(m[1]); }); browser.on('exit', () => fail(new Error('Chromium stopped: ' + text.slice(-300)))); });
    const tab = (await (await fetch(`http://127.0.0.1:${port}/json`)).json()).find(t => t.type === 'page');
    const ws = new WebSocket(tab.webSocketDebuggerUrl); await new Promise(r => ws.onopen = r);
    let id = 0; const wait = {};
    ws.onmessage = e => { const m = JSON.parse(e.data); if (m.id) wait[m.id](m); };
    const send = (method, params) => new Promise(r => { wait[++id] = r; ws.send(JSON.stringify({id, method, params})); });
    const all = {cols: COLS, rows: ROWS, maps: {}};
    const boards = {classic: 'board.jpg', ...Object.fromEntries(Object.entries(globalThis.CIRCUITS).map(([k, c]) => [k, c.image]))};
    for (const [key, file] of Object.entries(boards)) {
      const src = 'data:image/jpeg;base64,' + fs.readFileSync(path.join(ROOT, file)).toString('base64');
      const r = await send('Runtime.evaluate', {awaitPromise: true, returnByValue: true, expression: `(${read})(${JSON.stringify(src)}, ${COLS}, ${ROWS})`});
      if (r.result.exceptionDetails) throw new Error(r.result.exceptionDetails.exception.description);
      all.maps[key] = r.result.result.value;
      console.log(key.padEnd(8), Math.round(100 * all.maps[key].split('1').length / (COLS * ROWS)) + '% of the board is road');
    }
    fs.writeFileSync(path.join(ROOT, 'roadmap.js'), '// made by tools/make_roadmap.js: where the road is on each board (1), row by row\nglobalThis.ROADMAP=' + JSON.stringify(all) + ';\n');
    ws.close();
  } finally { browser.kill(); }
})().catch(e => { console.error(e.message || e); process.exit(1); });
