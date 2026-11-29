// Draws the extra circuits in the style of the classic board and writes their game data.
//
//   node tools/make_circuits.js
//
// Input : tools/circuits.json  (for each circuit: points along the middle of the road, in driving order,
//                               on a 1600 x 1291 board, and the point where the start line crosses)
// Output: assets/circuits/<id>.jpg (and <id>-fr.jpg when "nameFr" differs), small pictures in assets/thumbs,
//         and  circuits.js
// Options per circuit: "pitSide": -1 puts the pit lane on the left of the driving direction; "bridge": true
// when the road crosses itself (also writes <id>-bridge.png, the deck that hides the cars underneath).
// The grass, card pictures, pond and logos are cut out of board.jpg. Needs a Chromium browser:
// set CHROME=/path/to/chrome, or install one with "npx playwright install chromium".
const {spawn} = require('child_process'), fs = require('fs'), os = require('os'), path = require('path');
const ROOT = path.join(__dirname, '..'), DEFS = require('./circuits.json');

// ------------------------------------------------------------------ runs inside the browser
async function draw(def, classicSrc) {
  const W = 1600, H = 1291, ROAD = 100, PITW = 62, PITGAP = 125;
  const classic = new Image(); classic.src = classicSrc; await classic.decode();
  const cv = document.createElement('canvas'); cv.width = W; cv.height = H; const g = cv.getContext('2d');
  let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;

  // ---- the middle of the road: a smooth closed curve through the points, measured along its length
  const P = def.points, n0 = P.length, raw = [];
  for (let i = 0; i < n0; i++) {
    const [a, b, c, d] = [P[(i - 1 + n0) % n0], P[i], P[(i + 1) % n0], P[(i + 2) % n0]];
    const knot = (t, p, q) => t + Math.max(1e-4, Math.sqrt(Math.hypot(q[0] - p[0], q[1] - p[1])));
    const t0 = 0, t1 = knot(t0, a, b), t2 = knot(t1, b, c), t3 = knot(t2, c, d);
    const mix = (p, q, ta, tb, t) => [0, 1].map(k => (tb - t) / (tb - ta) * p[k] + (t - ta) / (tb - ta) * q[k]);
    for (let j = 0; j < 40; j++) {
      const t = t1 + (t2 - t1) * j / 40;
      const A1 = mix(a, b, t0, t1, t), A2 = mix(b, c, t1, t2, t), A3 = mix(c, d, t2, t3, t);
      const B1 = mix(A1, A2, t0, t2, t), B2 = mix(A2, A3, t1, t3, t);
      raw.push(mix(B1, B2, t1, t2, t));
    }
  }
  const acc = [0];
  for (let i = 1; i <= raw.length; i++) { const p = raw[i % raw.length], q = raw[i - 1]; acc.push(acc[i - 1] + Math.hypot(p[0] - q[0], p[1] - q[1])); }
  const L = acc[raw.length];
  let start = 0, best = 1e9;
  raw.forEach((p, i) => { const d = Math.hypot(p[0] - def.line[0], p[1] - def.line[1]); if (d < best) { best = d; start = acc[i]; } });
  // point at distance s after the start line
  const at = s => {
    const u = ((s + start) % L + L) % L; let lo = 0, hi = raw.length;
    while (hi - lo > 1) { const m = (lo + hi) >> 1; if (acc[m] <= u) lo = m; else hi = m; }
    const p = raw[lo], q = raw[(lo + 1) % raw.length], f = (u - acc[lo]) / (acc[lo + 1] - acc[lo] || 1);
    return [p[0] + (q[0] - p[0]) * f, p[1] + (q[1] - p[1]) * f];
  };
  const dir = s => { const a = at(s - 6), b = at(s + 6); return Math.atan2(b[1] - a[1], b[0] - a[0]); };
  // a point `side` pixels to the right of the driving direction
  const off = (s, side) => { const p = at(s), a = dir(s); return [p[0] - Math.sin(a) * side, p[1] + Math.cos(a) * side]; };
  const turnBetween = (s0, s1) => { let t = 0, last = dir(s0); for (let s = s0 + 8; s <= s1 + .1; s += 8) { const a = dir(s); t += Math.atan2(Math.sin(a - last), Math.cos(a - last)); last = a; } return t; };

  // ---- squares
  const N = Math.max(36, Math.min(48, Math.round(L / 128))), C = L / N;
  // "bridge": the road crosses itself once; the part driven later in the lap passes over the earlier one
  let over = null;
  if (def.bridge) {
    const side = (a, b, c) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
    for (let s = 0; s < L && !over; s += 6) for (let t = s + 400; t < L - 6; t += 6) {
      if (L - t + s < 400) continue;
      const a = at(s), b = at(s + 6), c = at(t), d = at(t + 6);
      if (side(a, b, c) * side(a, b, d) <= 0 && side(c, d, a) * side(c, d, b) <= 0) { over = {low: s + 3, high: t + 3}; break; }
    }
    if (!over) throw new Error(def.name + ': "bridge" is set but the road does not cross itself');
  }
  // where each square starts. With a bridge, a square starts exactly at the crossing on both roads,
  // so that no car stands in the middle of it
  let B = i => i * C, mid = i => (i + .5) * C;
  if (over) {
    const cuts = [0, over.low, over.high, L], len = [0, 1, 2].map(k => cuts[k + 1] - cuts[k]), num = len.map(d => Math.max(1, Math.round(d / C)));
    while (num[0] + num[1] + num[2] !== N) { const more = num[0] + num[1] + num[2] < N ? 1 : -1;
      let pick = 0; for (let k = 1; k < 3; k++) if (more * (len[k] / num[k] - len[pick] / num[pick]) > 0) pick = k; num[pick] += more; }
    const starts = []; num.forEach((n, k) => { for (let j = 0; j < n; j++) starts.push(cuts[k] + len[k] * j / n); }); starts.push(L);
    B = i => starts[i]; mid = i => (starts[i] + starts[i + 1]) / 2;
  }
  const main = Array.from({length: N}, (_, i) => {
    const turn = turnBetween(B(i), B(i + 1)) * 180 / Math.PI, centre = at(mid(i));
    return {id: i + 1, turn, cost: Math.abs(turn) < 24 ? 1 : Math.abs(turn) < 62 ? 2 : 3, sym: [],
      x: +centre[0].toFixed(1), y: +centre[1].toFixed(1), a: +(dir(mid(i)) * 180 / Math.PI + 90).toFixed(1)};
  });
  const entry = N - 4, exit = 1;
  main[exit].cost = 2;

  // ---- pit lane: leaves from the middle of the fork square, runs inside the start straight, rejoins after the line
  const sFork = mid(entry) - L, sBack = mid(exit), ramp = .95 * C, side = def.pitSide || 1;
  const ease = t => { t = Math.max(0, Math.min(1, t)); return t * t * (3 - 2 * t); };
  const pitOff = s => PITGAP * side * Math.min(ease((s - sFork) / ramp), ease((sBack - s) / ramp));
  const pitAt = s => off(s, pitOff(s));
  const p0 = sFork + .42 * C, p1 = sBack - .42 * C, PC = (p1 - p0) / 5;
  const pit = Array.from({length: 5}, (_, i) => {
    const s = p0 + (i + .5) * PC, a = pitAt(s - 6), b = pitAt(s + 6), m = pitAt(s);
    return {id: 101 + i, cost: 2, sym: [], x: +m[0].toFixed(1), y: +m[1].toFixed(1), a: +(Math.atan2(b[1] - a[1], b[0] - a[0]) * 180 / Math.PI + 90).toFixed(1)};
  });

  // ---- symbols: the same numbers of each as on the classic board
  const place = (i, ok, sym) => { for (let k = 0; k < N; k++) { const c = main[(i + k) % N]; if (ok(c, (i + k) % N)) { c.sym.push(sym); return; } } };
  const has = (c, ...t) => c.sym.some(s => t.includes(s.t));
  const frac = f => Math.round(f / 43 * N) % N;
  const corners = main.map((c, i) => [Math.abs(c.turn), i]).filter(([, i]) => i > 2 && i < N - 4).sort((a, b) => b[0] - a[0]);
  const bad = [];
  corners.forEach(([, i]) => { if (bad.length < 4 && bad.every(j => Math.abs(i - j) > 5)) bad.push(i); });
  bad.forEach(i => main[i].sym.push({t: 'malus', n: 9}));
  [1, 4, 11, 20, 28, 34].forEach(f => place(frac(f), c => !has(c, 'course', 'event', 'malus'), {t: 'course'}));
  [1, 17, 33].forEach(f => place(frac(f), c => !has(c, 'sponsor', 'malus'), {t: 'sponsor'}));
  [[1, 8], [10, 8], [29, 9], [36, 8]].forEach(([f, v]) => place(frac(f), c => !has(c, 'bonus', 'malus'), {t: 'bonus', n: v}));
  [6, 14, 24, 32].forEach(f => place(frac(f), c => !has(c, 'course', 'event', 'malus', 'bonus'), {t: 'event'}));

  // ------------------------------------------------------------ painting
  // grass: soft round patches taken at random from two clean areas of the classic board, so no tiling shows
  const areas = [[283, 470, 62, 300], [560, 455, 165, 140]], D = 56;
  const stamps = Array.from({length: 40}, (_, i) => { const [ax, ay, aw, ah] = areas[i % 2], c = document.createElement('canvas'); c.width = c.height = D; const cg = c.getContext('2d');
    cg.drawImage(classic, ax + rnd() * (aw - D), ay + rnd() * (ah - D), D, D, 0, 0, D, D);
    const fade = cg.createRadialGradient(D / 2, D / 2, D * .22, D / 2, D / 2, D / 2); fade.addColorStop(0, '#000'); fade.addColorStop(1, 'transparent'); cg.globalCompositeOperation = 'destination-in'; cg.fillStyle = fade; cg.fillRect(0, 0, D, D); return c; });
  g.drawImage(classic, 565, 460, 150, 130, 0, 0, W, H);
  for (let y = -D / 2; y < H; y += D * .42) for (let x = -D / 2; x < W; x += D * .42) g.drawImage(stamps[Math.floor(rnd() * stamps.length)], x + rnd() * 14 - 7, y + rnd() * 14 - 7);

  const line = (pts, width, style, dash) => { g.beginPath(); pts.forEach((p, i) => i ? g.lineTo(p[0], p[1]) : g.moveTo(p[0], p[1])); g.lineWidth = width; g.strokeStyle = style; g.setLineDash(dash || []); g.lineJoin = 'round'; g.stroke(); g.setLineDash([]); };
  const run = (f, s0, s1, step = 4) => { const a = []; for (let s = s0; s < s1; s += step) a.push(f(s)); a.push(f(s1)); return a; };
  const whole = run(at, 0, L);
  // distance from a spot to the nearest road or pit lane
  const roadPts = run(at, 0, L, 10).concat(run(pitAt, sFork, sBack, 10));
  const clear = (x, y) => roadPts.reduce((m, p) => Math.min(m, Math.hypot(p[0] - x, p[1] - y)), 1e9);

  // bends, for sand traps, kerbs and tyres
  const bends = []; let open = null;
  for (let s = 0; s <= L; s += 8) {
    const t = turnBetween(s - 40, s + 40) * 180 / Math.PI, sign = Math.abs(t) > 22 ? Math.sign(t) : 0;
    if (open && sign !== open.sign) { open.s1 = s; if (open.s1 - open.s0 > 40) bends.push(open); open = null; }
    if (!open && sign) open = {s0: s, sign, peak: 0};
    if (open) open.peak = Math.max(open.peak, Math.abs(t));
  }
  if (open) { open.s1 = L; bends.push(open); }
  const sharp = bends.slice().sort((a, b) => b.peak - a.peak);
  sharp.slice(0, 5).forEach(b => {          // sand behind the sharpest bends
    const out = -b.sign, pts = [];
    for (let s = b.s0 - 50; s <= b.s1 + 50; s += 16) pts.push(off(s, out * (ROAD / 2 + 34)));
    g.lineCap = 'round'; line(pts, 92, '#d8b768'); line(pts.map(p => [p[0] + rnd() * 10 - 5, p[1] + rnd() * 10 - 5]), 60, '#d3b060'); g.lineCap = 'butt';
  });
  bends.forEach(b => {                      // red and white kerbs outside each bend, a short one inside gentle bends
    for (const [sideOf, extra, inside] of [[-b.sign, 34, false], [b.sign, -30, true]]) {
      if (inside && b.peak > 55) continue;
      const k = sideOf * (ROAD / 2 + 12), pts = run(s => off(s, k), b.s0 - Math.max(0, extra), b.s1 + extra, 4);
      if (pts.length < 6) continue;
      line(pts, 30, '#fff'); line(pts, 26, '#e8222b', [22, 22]);
    }
  });

  // pit lane, drawn first so the main road covers the junctions
  const lane = run(pitAt, sFork, sBack, 4);
  line(lane, PITW + 6, '#fff'); line(lane, PITW, '#5f6065');
  line(whole, ROAD + 7, '#fff'); line(whole, ROAD, '#5f6065');
  g.lineCap = 'butt';
  const cross = (f, s, half) => { const p = f(s), q = f(s + 5), h = Math.atan2(q[1] - p[1], q[0] - p[0]);
    const x = -Math.sin(h) * half, y = Math.cos(h) * half; line([[p[0] - x, p[1] - y], [p[0] + x, p[1] + y]], 2.5, '#fff'); };
  for (let i = 1; i < N; i++) cross(at, B(i), ROAD / 2);
  for (let i = 1; i < 5; i++) cross(pitAt, p0 + i * PC, PITW / 2);

  // start line (chequered) and the staggered grid brackets
  const local = (s, f, draw) => { const p = at(s); g.save(); g.translate(p[0], p[1]); g.rotate(dir(s)); draw(); g.restore(); };
  local(0, at, () => { for (let i = 0; i < 12; i++) for (let j = 0; j < 2; j++) { g.fillStyle = (i + j) % 2 ? '#111' : '#fff'; g.fillRect(-9 + j * 9, -ROAD / 2 + i * ROAD / 12, 9, ROAD / 12); } });
  for (let k = 1; k <= 3; k++) { const s = mid(N - k), half = (B(N - k + 1) - B(N - k)) / 2; local(s, at, () => {
    for (const [fx, y] of [[Math.min(61, half - 6), -31], [28, 25]]) line([[fx - 11, y - 17], [fx, y - 17], [fx, y + 17], [fx - 11, y + 17]], 3, '#fff'); }); }

  // the bridge: shadow, deck, side rails, then the square lines of the road on top
  const bridgeHalf = 112;
  if (over) {
    const deck = run(at, over.high - bridgeHalf, over.high + bridgeHalf, 4);
    line(run(at, over.high - bridgeHalf + 12, over.high + bridgeHalf - 12, 4), ROAD + 50, 'rgba(0,0,0,.38)');
    line(deck, ROAD + 26, '#4c4f55'); line(deck, ROAD + 20, '#dcdcd6'); line(deck, ROAD + 7, '#fff'); line(deck, ROAD, '#5f6065');
    for (let i = 1; i < N; i++) if (Math.abs(B(i) - over.high) < bridgeHalf) cross(at, B(i), ROAD / 2);
  }
  // true for a spot of the lower road that the bridge hides
  const hidden = p => over && run(at, over.high - bridgeHalf, over.high + bridgeHalf, 8).some(q => Math.hypot(q[0] - p[0], q[1] - p[1]) < ROAD / 2 + 30);

  // cost and symbol discs: near the edges, at the start of each square, clear of the middle where cars sit
  const disc = (p, fill, text, ink) => { g.beginPath(); g.arc(p[0], p[1], 13.5, 0, 7); g.fillStyle = fill; g.fill(); g.fillStyle = ink; g.font = 'bold 19px "Rockwell","Roboto Slab","DejaVu Serif",serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(text, p[0], p[1] + 1); };
  const looks = {course: ['#ee6b25', 'P', '#111'], event: ['#38a6bd', 'P', '#111'], sponsor: ['#f7ea16', 'S', '#111'], bonus: ['#6cbb45', null, '#111'], malus: ['#d71f26', null, '#111']};
  main.forEach((c, i) => {
    let s0 = B(i); const inner = c.turn >= 0 ? 1 : -1, near = inner * (ROAD / 2 - 16);
    // a square that starts under the bridge shows its discs at its other end
    if (over && (B(i) < over.high - bridgeHalf || B(i) > over.high + bridgeHalf) && hidden(off(s0 + 19, near))) s0 = B(i + 1) - 38 - Math.max(0, c.sym.length - 1) * 31;
    disc(off(s0 + 19 + (i === 0 ? 14 : 0), near), '#fff', String(c.cost), '#111');
    c.sym.forEach((m, k) => { const [fill, t, ink] = looks[m.t]; disc(off(s0 + 19 + (i === 0 ? 14 : 0) + k * 31, -near), fill, t || String(m.n), ink); });
  });
  pit.forEach((c, i) => { const s = p0 + i * PC + 19, p = pitAt(s), q = pitAt(s + 5), h = Math.atan2(q[1] - p[1], q[0] - p[0]);
    disc([p[0] - Math.sin(h) * side * 14, p[1] + Math.cos(h) * side * 14], '#fff', '2', '#111'); });

  // crowds: a strip between the road and the pit lane, and grandstands where there is room
  const colours = ['#111', '#111', '#111', '#f4e52a', '#8a3f1d', '#f2f2ee', '#c9d92c', '#7a2a77', '#a85a24'];
  const crowd = (f, s0, s1, width) => {
    const pts = run(f, s0, s1, 6); line(pts, width, '#a9a9a6'); line(pts, width - 6, '#b9bab6', [3, 3]);
    for (let s = s0 + 5; s < s1 - 3; s += 13) for (let r = -width / 2 + 9; r <= width / 2 - 8; r += 15) {
      const p = f(s), q = f(s + 4), h = Math.atan2(q[1] - p[1], q[0] - p[0]), x = p[0] - Math.sin(h) * r + rnd() * 5, y = p[1] + Math.cos(h) * r + rnd() * 3;
      line([[x - 6, y + 5], [x + 6, y + 5]], 1.5, '#45b7e0'); g.beginPath(); g.ellipse(x, y, 4.2, 6.2, 0, 0, 7); g.fillStyle = colours[Math.floor(rnd() * colours.length)]; g.fill();
    }
  };
  crowd(s => off(s, side * (ROAD / 2 + (PITGAP - ROAD / 2 - PITW / 2) / 2 + 1)), sFork + ramp * 1.35, sBack - ramp * 1.35, 36);
  const taken = [];
  const free = (x, y, r) => x > r && x < W - r && y > r && y < H - r && taken.every(t => Math.hypot(t[0] - x, t[1] - y) > t[2] + r);
  const reserve = (x, y, r) => taken.push([x, y, r]);
  // team boxes beside the pit lane, in the six car colours
  const boxes = ['#fbb53c', '#10a14b', '#f7ea16', '#ee2a24', '#4a5caa', '#a2489b'];
  boxes.forEach((col, i) => { const s = -2.35 * C + i * 52, p = off(s, side * (PITGAP + PITW / 2 + 20)); if (run(at, 0, L, 8).some(q => Math.hypot(q[0] - p[0], q[1] - p[1]) < ROAD / 2 + 52)) return; g.save(); g.translate(p[0], p[1]); g.rotate(dir(s));
    g.fillStyle = col; g.fillRect(-25, -15, 50, 30); g.strokeStyle = '#333'; g.lineWidth = 1.5; g.strokeRect(-25, -15, 50, 30); g.restore(); reserve(p[0], p[1], 36); });
  // grandstand across the road from the pits
  let stands = 0;
  // distance to every part of the track except the stretch a grandstand belongs to
  const elsewhere = (p, s0, s1) => { let m = 1e9; for (let t = 0; t < L; t += 8) { if (((t - (s0 - 90)) % L + L) % L <= s1 - s0 + 180) continue; const q = at(t); m = Math.min(m, Math.hypot(p[0] - q[0], p[1] - q[1])); } return m; };
  const standAt = (s0, s1, sd) => { const gap = ROAD / 2 + 62, ok = run(s => off(s, sd * gap), s0, s1, 20).every(p => p[0] > 55 && p[0] < W - 55 && p[1] > 55 && p[1] < H - 55 && clear(p[0], p[1]) > gap - 6 && elsewhere(p, s0, s1) > gap + 22 && free(p[0], p[1], 38));
    if (ok) { crowd(s => off(s, sd * gap), s0, s1, 78); run(s => off(s, sd * gap), s0, s1, 40).forEach(p => reserve(p[0], p[1], 50)); stands++; } return ok; };
  standAt(-2.6 * C, 0.2 * C, -side) || standAt(-2 * C, -.3 * C, -side) || standAt(-1.6 * C, -.4 * C, -side);
  for (let s = 3 * C; s < L - 6 * C && stands < 3; s += C)
    if ([0, .5, 1, 1.5].every(k => Math.abs(turnBetween(s + k * C, s + (k + .7) * C)) < .22)) standAt(s, s + 2.2 * C, -side) || standAt(s, s + 2.2 * C, side);   // straights only
  // tyre walls behind two of the sharpest bends
  let walls = 0;
  for (const b of sharp) {
    if (walls === 2) break;
    const out = -b.sign, spots = [];
    for (let s = b.s0 - 20; s <= b.s1 + 20; s += 5) { const p = off(s, out * (ROAD / 2 + 52)); const last = spots[spots.length - 1];
      if ((!last || Math.hypot(p[0] - last[0], p[1] - last[1]) > 31) && p[0] > 20 && p[0] < W - 20 && p[1] > 20 && p[1] < H - 20 && clear(p[0], p[1]) > ROAD / 2 + 42 && free(p[0], p[1], 14)) spots.push(p); }
    if (spots.length < 5) continue;
    walls++;
    spots.forEach(([x, y]) => { g.beginPath(); g.arc(x, y, 13, 0, 7); g.lineWidth = 9; g.strokeStyle = '#26262a'; g.stroke(); g.beginPath(); g.arc(x, y, 13, 3.6, 5.2); g.lineWidth = 3; g.strokeStyle = '#55565c'; g.stroke(); reserve(x, y, 20); });
  }
  // the PIT sign beside the fork
  for (const [k, sd] of [1, -1].flatMap(sd => [1.0, 1.35, .6, 1.8, 2.3, 2.8, .2].map(k => [k, sd * side]))) { const p = off(sFork - C * (k - 1), sd * (ROAD / 2 + 52)); if (p[1] > H - 50 || clear(p[0], p[1]) < ROAD / 2 + 22 || !free(p[0], p[1], 30)) continue;
    g.save(); g.translate(p[0], p[1]); g.fillStyle = '#8b8e92'; g.fillRect(-3, 20, 6, 26); g.beginPath(); g.moveTo(0, -34); g.lineTo(30, 22); g.lineTo(-30, 22); g.closePath(); g.fillStyle = '#fff'; g.fill(); g.lineWidth = 6; g.strokeStyle = '#d71f26'; g.stroke(); g.fillStyle = '#111'; g.font = 'bold 17px "DejaVu Sans",Arial,sans-serif'; g.textAlign = 'center'; g.fillText('PIT', 0, 12); g.restore(); reserve(p[0], p[1], 44); break; }

  // pictures cut out of the classic board, placed in the biggest empty spaces
  const spot = (w, h, margin = 14) => {
    let found = null, score = -1e9;
    for (let y = h / 2 + 12; y < H - h / 2 - 12; y += 12) for (let x = w / 2 + 12; x < W - w / 2 - 12; x += 12) {
      let room = 1e9;
      search: for (const fx of [-.5, -.25, 0, .25, .5]) for (const fy of [-.5, -.25, 0, .25, .5]) { const px = x + fx * w, py = y + fy * h;
        room = Math.min(room, clear(px, py) - (ROAD / 2 + 28 + margin), ...taken.map(t => Math.hypot(t[0] - px, t[1] - py) - t[2]));
        if (room < 0) break search; }
      if (room < 0) continue;
      const v = Math.min(room, 90) + rnd() * 8;
      if (v > score) { score = v; found = [x, y]; }
    }
    return found;
  };
  const cut = (poly, w, label) => {
    const xs = poly.map(p => p[0]), ys = poly.map(p => p[1]), x0 = Math.min(...xs), y0 = Math.min(...ys), sw = Math.max(...xs) - x0, sh = Math.max(...ys) - y0;
    for (const k of [1, .85, .7, .55]) {
      const dw = w * k, dh = dw * sh / sw, p = spot(dw, dh);
      if (!p) continue;
      g.save(); g.beginPath(); poly.forEach((q, i) => { const x = p[0] - dw / 2 + (q[0] - x0) * dw / sw, y = p[1] - dh / 2 + (q[1] - y0) * dh / sh; i ? g.lineTo(x, y) : g.moveTo(x, y); }); g.closePath(); g.clip();
      g.drawImage(classic, x0, y0, sw, sh, p[0] - dw / 2, p[1] - dh / 2, dw, dh); g.restore();
      for (let fx = -.5; fx <= .5; fx += .25) for (let fy = -.5; fy <= .5; fy += .25) reserve(p[0] + fx * dw, p[1] + fy * dh, Math.max(dw, dh) / 8);
      return;
    }
  };
  // circuit name
  const title = spot(330, 90);
  if (title) { g.save(); g.translate(...title); g.fillStyle = '#4a5f8c'; g.fillRect(-165, -40, 330, 80); g.fillStyle = '#f7ea16'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.font = 'italic bold 50px "Barlow Condensed","DejaVu Sans Condensed",Impact,sans-serif'; g.fillText(def.name.toUpperCase(), 0, 3, 305); g.restore();
    for (let fx = -150; fx <= 150; fx += 50) reserve(title[0] + fx, title[1], 46); }
  cut([[743, 440], [859, 410], [906, 573], [790, 605]], 163, 'race card');
  cut([[52, 81], [167, 50], [211, 214], [96, 244]], 159, 'event card');
  cut([[1465, 1027], [1570, 1085], [1488, 1231], [1381, 1170]], 175, 'sponsor card');
  cut([[1024, 790], [1034, 760], [1062, 740], [1100, 728], [1150, 727], [1212, 736], [1262, 762], [1286, 800], [1284, 830], [1262, 852], [1232, 880], [1190, 890], [1160, 872], [1135, 850], [1080, 850], [1040, 832]], 270, 'pond');
  cut([[1480, 447], [1569, 447], [1569, 760], [1480, 760]], 78, 'logo');
  for (let i = 0; i < 2; i++) cut([[505, 1190], [625, 1190], [625, 1265], [505, 1265]], 118, 'logo');

  // ---- checks reported back to the script
  let tight = 1e9;
  for (let s = 0; s < L; s += 12) for (let t = s + 12; t < L; t += 12) { const along = Math.min(t - s, L - t + s); if (along < 330) continue; if (over && Math.abs(s - over.low) < 330 && Math.abs(t - over.high) < 330) continue; const a = at(s), b = at(t); tight = Math.min(tight, Math.hypot(a[0] - b[0], a[1] - b[1])); }
  const edge = Math.min(...whole.map(p => Math.min(p[0], W - p[0], p[1], H - p[1])));
  let pitRoom = 1e9;
  for (let s = sFork + ramp; s < sBack - ramp; s += 10) { const a = pitAt(s); for (let t = 0; t < L; t += 10) { const d = ((t - s) % L + L) % L; if (Math.min(d, L - d) < 260) continue; const b = at(t); pitRoom = Math.min(pitRoom, Math.hypot(a[0] - b[0], a[1] - b[1])); } }
  main.forEach(c => delete c.turn);
  // the deck again on its own (transparent around it): the game lays it over the cars that are underneath
  let bridge = null;
  if (over) {
    // the two squares of the lower road that touch the bridge: their cars stand a bit further from it, to stay visible
    main.forEach((c, i) => {
      const before = Math.abs(B(i + 1) - over.low) < 1, after = Math.abs(B(i) - over.low) < 1; if (!before && !after) return;
      const s = before ? B(i + 1) - .72 * (B(i + 1) - B(i)) : B(i) + .72 * (B(i + 1) - B(i)), p = at(s);
      Object.assign(c, {under: true, x: +p[0].toFixed(1), y: +p[1].toFixed(1), a: +(dir(s) * 180 / Math.PI + 90).toFixed(1)});
    });
    const deck = run(at, over.high - bridgeHalf, over.high + bridgeHalf, 4), pad = ROAD / 2 + 20;
    const x = Math.floor(Math.min(...deck.map(p => p[0])) - pad), y = Math.floor(Math.min(...deck.map(p => p[1])) - pad);
    const w = Math.ceil(Math.max(...deck.map(p => p[0])) + pad) - x, h = Math.ceil(Math.max(...deck.map(p => p[1])) + pad) - y;
    const layer = document.createElement('canvas'); layer.width = w; layer.height = h; const lg = layer.getContext('2d');
    lg.beginPath(); deck.forEach((p, i) => i ? lg.lineTo(p[0] - x, p[1] - y) : lg.moveTo(p[0] - x, p[1] - y)); lg.lineWidth = ROAD + 26; lg.stroke();
    lg.globalCompositeOperation = 'source-in'; lg.drawImage(cv, -x, -y);
    bridge = {x, y, w, h, png: layer.toDataURL('image/png').split(',')[1]};
  }
  // how far the nearest car positions of each road are from the crossing
  const bridgeReport = () => { const x = at(over.high), d = c => Math.round(Math.hypot(c.x - x[0], c.y - x[1])), near = main.map(d).sort((a, b) => a - b);
    return {at: x.map(Math.round).join(), angle: Math.round(Math.abs(Math.sin(dir(over.high) - dir(over.low))) * 100) / 100, nearestSquares: near.slice(0, 4).join('/')}; };
  return {bridge, data: {name: def.name, w: W, h: H, pitEntry: entry, pitExit: exit, main, pit}, jpg: cv.toDataURL('image/jpeg', .9).split(',')[1],
    report: {squares: N, squareLength: Math.round(C), lapCost: main.reduce((a, c) => a + c.cost, 0), costs: [1, 2, 3].map(k => main.filter(c => c.cost === k).length).join('/'),
      closestRoads: Math.round(tight), pitToOtherRoad: Math.round(pitRoom), closestToEdge: Math.round(edge), grandstands: stands, ...(over ? {bridge: bridgeReport()} : {})}};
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
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'circuits-'));
  const browser = spawn(findChrome(), ['--headless', '--remote-debugging-port=0', '--no-sandbox', '--user-data-dir=' + profile, 'about:blank'], {stdio: ['ignore', 'ignore', 'pipe']});
  try {
    const port = await new Promise((ok, fail) => { let text = ''; browser.stderr.on('data', d => { text += d; const m = text.match(/127\.0\.0\.1:(\d+)\//); if (m) ok(m[1]); }); browser.on('exit', () => fail(new Error('Chromium stopped: ' + text.slice(-300)))); });
    const tab = (await (await fetch(`http://127.0.0.1:${port}/json`)).json()).find(t => t.type === 'page');
    const ws = new WebSocket(tab.webSocketDebuggerUrl); await new Promise(r => ws.onopen = r);
    let id = 0; const wait = {};
    ws.onmessage = e => { const m = JSON.parse(e.data); if (m.id) wait[m.id](m); };
    const send = (method, params) => new Promise(r => { wait[++id] = r; ws.send(JSON.stringify({id, method, params})); });
    const classic = 'data:image/jpeg;base64,' + fs.readFileSync(path.join(ROOT, 'board.jpg')).toString('base64');
    fs.mkdirSync(path.join(ROOT, 'assets/circuits'), {recursive: true});
    fs.mkdirSync(path.join(ROOT, 'assets/thumbs'), {recursive: true});
    const run = async expression => { const r = await send('Runtime.evaluate', {awaitPromise: true, returnByValue: true, expression}); if (r.result.exceptionDetails) throw new Error(r.result.exceptionDetails.exception.description); return r.result.result.value; };
    // a 320-pixel-wide picture for the circuit buttons
    const thumb = async (name, jpg) => { const small = await run(`(async () => { const im = new Image(); im.src = 'data:image/jpeg;base64,${jpg}'; await im.decode(); let src = im, w = im.width, h = im.height;
        while (w > 320) { const nw = Math.max(320, Math.round(w / 2)), nh = Math.round(h * nw / w), c = document.createElement('canvas'); c.width = nw; c.height = nh; const g = c.getContext('2d'); g.imageSmoothingQuality = 'high'; g.drawImage(src, 0, 0, nw, nh); src = c; w = nw; h = nh; }
        return src.toDataURL('image/jpeg', .85).split(',')[1]; })()`); fs.writeFileSync(path.join(ROOT, 'assets/thumbs', name + '.jpg'), Buffer.from(small, 'base64')); return `assets/thumbs/${name}.jpg`; };
    await thumb('classic', fs.readFileSync(path.join(ROOT, 'board.jpg')).toString('base64'));
    const all = {};
    for (const [key, def] of Object.entries(DEFS)) {
      const v = await run(`(${draw})(${JSON.stringify(def)}, ${JSON.stringify(classic)})`);
      fs.writeFileSync(path.join(ROOT, 'assets/circuits', key + '.jpg'), Buffer.from(v.jpg, 'base64'));
      all[key] = {...v.data, nameFr: def.nameFr || def.name, image: `assets/circuits/${key}.jpg`, thumb: await thumb(key, v.jpg)};
      if (v.bridge) { const {png, ...place} = v.bridge; fs.writeFileSync(path.join(ROOT, 'assets/circuits', key + '-bridge.png'), Buffer.from(png, 'base64'));
        all[key].bridge = {...place, image: `assets/circuits/${key}-bridge.png`}; }
      if (def.nameFr && def.nameFr !== def.name) {           // the same board with its French name painted on it
        const f = await run(`(${draw})(${JSON.stringify({...def, name: def.nameFr})}, ${JSON.stringify(classic)})`);
        if (JSON.stringify(f.data.main) !== JSON.stringify(v.data.main)) throw new Error(key + ': the French board has different squares');
        fs.writeFileSync(path.join(ROOT, 'assets/circuits', key + '-fr.jpg'), Buffer.from(f.jpg, 'base64'));
        Object.assign(all[key], {imageFr: `assets/circuits/${key}-fr.jpg`, thumbFr: await thumb(key + '-fr', f.jpg)});
      }
      console.log(key.padEnd(8), JSON.stringify(v.report));
    }
    fs.writeFileSync(path.join(ROOT, 'circuits.js'), '// made by tools/make_circuits.js from tools/circuits.json: edit those, not this file\nglobalThis.CIRCUITS=' + JSON.stringify(all) + ';\n');
    ws.close();
  } finally { browser.kill(); }
})().catch(e => { console.error(e.message || e); process.exit(1); });
