// Мініігри: брама між рівнями та «Додзьо», де заробляють життя.
// Кожна гра: start(ui, d, assist), де d це складність 1..12. Кінець: ui.end(перемога, ідеально).

// ---- спільна оболонка ----
const Mini = (() => {
  let run = 0, cleanup = [];
  const stop = () => { run++; cleanup.forEach(f => f()); cleanup = []; M = null; };
  function open(kind, d, opts) {                                     // opts: { head, assist, done(won, perfect), back() }
    stop(); const id = ++run, game = GAMES[kind];
    show('mg');
    $('mgtitle').textContent = game.name; $('mgsub').textContent = opts.head;
    $('mghelp').textContent = game.help; $('arena').replaceChildren(); $('arena').className = 'g-' + kind;
    $('mgwin').className = ''; $('mgbar').firstChild.style.width = '0'; $('mginfo').textContent = ''; $('mgleft').textContent = '';
    const g = $('mghero').getContext('2d'); g.clearRect(0, 0, 32, 32); g.drawImage(slothArt[0].walk[2][0], 0, 0);
    let over = false;
    const ui = {
      alive: () => id === run && !over,
      area: $('arena'),
      status(info, progress, left = '') { if (id !== run) return; $('mginfo').textContent = info; $('mgbar').firstChild.style.width = Math.min(100, progress * 100) + '%'; $('mgleft').textContent = left; },
      cheer() { const h = $('mghero'); h.classList.remove('jump'); h.offsetWidth; h.classList.add('jump'); },
      wait(ms, fn) { const t = setTimeout(() => id === run && !over && fn(), ms); cleanup.push(() => clearTimeout(t)); },
      every(ms, fn) { const t = setInterval(() => id === run && !over && !document.hidden && fn(), ms); cleanup.push(() => clearInterval(t)); },
      loop(fn) { let last = performance.now(), h; const step = now => { if (id !== run || over) return; const dt = Math.min(0.05, (now - last) / 1000); last = now; fn(dt, now); h = requestAnimationFrame(step); }; h = requestAnimationFrame(step); cleanup.push(() => cancelAnimationFrame(h)); },
      listen(el, type, fn) { el.addEventListener(type, fn); cleanup.push(() => el.removeEventListener(type, fn)); },
      end(won, perfect = false) {
        if (!ui.alive()) return; over = true;
        const msg = opts.done(won, perfect);                          // { title, text, next, onNext }
        setTimeout(() => {
          if (id !== run) return;
          $('mgwin').className = 'on'; $('mgwtitle').textContent = msg.title; $('mgwtext').textContent = msg.text;
          $('mgwicon').textContent = won ? (perfect ? '🌟' : '🏆') : '🥭';
          $('mgnext').textContent = msg.next; $('mgnext').onclick = msg.onNext;
          won ? (Sound.win(), confetti()) : Sound.lose(); Haptic(won ? [30, 60, 30] : 120);
        }, 450);
      },
    };
    $('mgback').onclick = () => { stop(); opts.back(); };
    game.start(ui, d, !!opts.assist);
  }
  return { open, stop };
})();

// ---- об’ємні блоки: форма й колір свої в кожного фрукта, зверху витиснений знак ----
const poly = (g, pts, rad) => {
  g.beginPath(); const n = pts.length, mid = (a, b) => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
  g.moveTo(...mid(pts[n - 1], pts[0])); for (let i = 0; i < n; i++) g.arcTo(...pts[i], ...mid(pts[i], pts[(i + 1) % n]), rad); g.closePath();
};
const BLOCKS = [
  { shape: [[10, 10], [150, 10], [150, 146], [10, 146]], rad: 34, c: ['#ffd36a', '#ff9410', '#d65f00', '#8f3800'],          // манго
    icon: g => { g.beginPath(); g.moveTo(84, 50); g.bezierCurveTo(122, 52, 126, 92, 100, 110); g.bezierCurveTo(74, 128, 38, 116, 40, 90); g.bezierCurveTo(42, 68, 60, 72, 84, 50); g.fill(); g.beginPath(); g.ellipse(96, 40, 18, 8, -0.5, 0, 7); g.fill(); } },
  { shape: [[80, 5], [150, 43], [150, 115], [80, 153], [10, 115], [10, 43]], rad: 24, c: ['#fff48a', '#ffd514', '#e8a400', '#9a6400'],   // банан
    icon: g => { g.beginPath(); g.moveTo(48, 50); g.bezierCurveTo(46, 90, 76, 108, 118, 90); g.quadraticCurveTo(124, 100, 112, 106); g.bezierCurveTo(68, 132, 28, 100, 38, 52); g.fill(); g.fillRect(40, 40, 10, 14); } },
  { shape: [[80, 1], [157, 78], [80, 155], [3, 78]], rad: 34, c: ['#a6f25a', '#3fc41c', '#1f8f10', '#0f5a08'],                // ківі
    icon: g => { g.beginPath(); g.arc(80, 78, 36, 0, 7); g.arc(80, 78, 26, 0, 7, true); g.fill(); g.beginPath(); g.arc(80, 78, 8, 0, 7); g.fill(); for (let i = 0; i < 8; i++) { g.beginPath(); g.arc(80 + Math.cos(i * 0.785) * 18, 78 + Math.sin(i * 0.785) * 18, 4, 0, 7); g.fill(); } } },
  { shape: [[-4, 14], [164, 14], [80, 164]], rad: 26, c: ['#8fd0ff', '#2b86f5', '#1558c8', '#0a3684'],                        // чорниця
    icon: g => { for (const [x, y] of [[62, 56], [98, 56], [80, 86]]) { g.beginPath(); g.arc(x, y, 17, 0, 7); g.fill(); } g.beginPath(); g.ellipse(80, 36, 16, 6, 0, 0, 7); g.fill(); } },
  { shape: [[50, 6], [110, 6], [152, 48], [152, 108], [110, 150], [50, 150], [8, 108], [8, 48]], rad: 26, c: ['#ff8a9a', '#f4203c', '#bd0a24', '#740414'],   // полуниця
    icon: g => { g.beginPath(); g.moveTo(80, 120); g.bezierCurveTo(56, 106, 34, 80, 42, 64); g.bezierCurveTo(52, 46, 70, 54, 80, 58); g.bezierCurveTo(90, 54, 108, 46, 118, 64); g.bezierCurveTo(126, 80, 104, 106, 80, 120); g.fill(); for (const t of [-0.7, 0, 0.7]) { g.beginPath(); g.ellipse(80 + t * 24, 44 + Math.abs(t) * 6, 7, 16, t, 0, 7); g.fill(); } } },
];
function block({ shape, rad, c: [light, main, deep, edge], icon }) {
  const c = make(160, 172), g = c.getContext('2d');
  const at = (dy, fill) => { g.save(); g.translate(0, dy); poly(g, shape, rad); g.fillStyle = fill; g.fill(); g.restore(); };
  at(12, edge); at(7, deep);                                          // товщина блока
  const f = g.createLinearGradient(30, 0, 120, 160); f.addColorStop(0, light); f.addColorStop(0.4, main); f.addColorStop(1, deep);
  at(0, f);
  g.save(); poly(g, shape, rad); g.clip();
  g.lineWidth = 12; g.strokeStyle = 'rgba(255,255,255,.55)'; g.translate(3, 5); poly(g, shape, rad); g.stroke();    // фаска
  g.translate(-6, -10); g.strokeStyle = 'rgba(0,0,0,.18)'; poly(g, shape, rad); g.stroke(); g.restore();
  for (const [dx, dy, col] of [[0, -3, edge], [0, 4, light], [0, 0, deep]]) {       // витиснений знак
    const k = make(160, 172), h = k.getContext('2d'); h.fillStyle = col; icon(h);
    g.globalAlpha = dy ? 0.75 : 0.85; g.drawImage(k, dx, dy);
  }
  g.globalAlpha = 1;
  const gl = g.createLinearGradient(0, 14, 0, 70); gl.addColorStop(0, 'rgba(255,255,255,.7)'); gl.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = gl; g.beginPath(); g.ellipse(72, shape.length === 3 ? 44 : 36, 44, 17, -0.14, 0, 7); g.fill();
  g.fillStyle = '#fff'; g.beginPath(); g.ellipse(44, 38, 9, 5, -0.6, 0, 7); g.fill();
  return `url(${c.toDataURL()})`;
}
const FRUIT = BLOCKS.map(block);
const COLORS = BLOCKS.map(b => b.c[1]);
const GAMES = {};

// ---- 1. три в ряд ----
let M = null;
const rand = () => Math.random() * 5 | 0;
const lines = g => {
  const hit = new Set();
  for (let a = 0; a < 6; a++) for (let b = 0; b < 4; b++) for (const [i, s] of [[a * 6 + b, 1], [b * 6 + a, 6]]) if (g[i] === g[i + s] && g[i] === g[i + s * 2]) hit.add(i).add(i + s).add(i + s * 2);
  return hit;
};
const swap = (g, a, b) => [g[a], g[b]] = [g[b], g[a]];
const near = (a, b) => Math.abs(a % 6 - b % 6) + Math.abs((a / 6 | 0) - (b / 6 | 0)) === 1;
// ---- бонуси: 4 в ряд дають ракету (1 — ряд, 2 — стовпець), 5 або куточок дають бомбу (3) ----
function bonuses(g, moved = []) {
  const runs = [], made = new Map();
  for (let dir = 0; dir < 2; dir++) for (let a = 0; a < 6; a++) {
    const at = b => dir ? b * 6 + a : a * 6 + b;
    for (let b = 0, e; b < 6; b = e) { for (e = b + 1; e < 6 && g[at(e)] === g[at(b)]; e++); if (e - b >= 3 && g[at(b)] >= 0) runs.push({ dir, cells: Array.from({ length: e - b }, (_, k) => at(b + k)) }); }
  }
  const spot = cells => moved.find(i => cells.includes(i)) ?? cells[cells.length >> 1];
  for (const r of runs) if (r.cells.length >= 4) made.set(spot(r.cells), r.cells.length >= 5 ? 3 : r.dir + 1);
  for (const h of runs) if (!h.dir) for (const v of runs) if (v.dir) { const x = h.cells.find(i => v.cells.includes(i)); if (x !== undefined) made.set(x, 3); }
  return made;
}
function reach(i, type) {                                             // які клітинки зносить бонус
  const x = i % 6, y = i / 6 | 0;
  return Array.from({ length: 36 }, (_, k) => k).filter(k => type === 1 ? (k / 6 | 0) === y : type === 2 ? k % 6 === x : Math.abs(k % 6 - x) + Math.abs((k / 6 | 0) - y) <= 2);
}
const BADGE = [null, ...[1, 2, 3].map(type => { const c = make(128), g = c.getContext('2d'); g.lineJoin = g.lineCap = 'round';
  if (type < 3) {                                                     // ракета: вказує, що саме знесе
    g.translate(64, 64); if (type === 2) g.rotate(Math.PI / 2);
    const path = () => { g.beginPath(); g.moveTo(-58, 0); g.lineTo(-30, -22); g.lineTo(-30, -11); g.lineTo(30, -11); g.lineTo(30, -22); g.lineTo(58, 0); g.lineTo(30, 22); g.lineTo(30, 11); g.lineTo(-30, 11); g.lineTo(-30, 22); g.closePath(); };
    path(); g.lineWidth = 10; g.strokeStyle = '#3a1a6a'; g.stroke(); g.fillStyle = '#fff'; g.fill(); g.fillStyle = '#ff3d8a'; for (const x of [-18, -3, 12]) g.fillRect(x, -10, 7, 20);
  } else {                                                            // фруктова бомба
    const f = g.createRadialGradient(50, 58, 4, 66, 76, 46); f.addColorStop(0, '#8a7ad0'); f.addColorStop(0.5, '#342766'); f.addColorStop(1, '#140c2e');
    g.fillStyle = f; g.strokeStyle = '#fff'; g.lineWidth = 6; g.beginPath(); g.arc(64, 74, 36, 0, 7); g.fill(); g.stroke();
    g.fillStyle = '#d8d8f0'; g.fillRect(52, 28, 24, 14); g.strokeStyle = '#c98a2a'; g.lineWidth = 7; g.beginPath(); g.moveTo(64, 28); g.quadraticCurveTo(70, 6, 94, 14); g.stroke();
    for (let k = 0; k < 8; k++) { g.strokeStyle = k % 2 ? '#ffd23f' : '#ff5a1f'; g.lineWidth = 5; g.beginPath(); g.moveTo(98, 14); g.lineTo(98 + Math.cos(k * 0.785) * 16, 14 + Math.sin(k * 0.785) * 16); g.stroke(); }
    g.fillStyle = 'rgba(255,255,255,.8)'; g.beginPath(); g.ellipse(50, 60, 10, 6, -0.7, 0, 7); g.fill();
  }
  return `url(${c.toDataURL()})`; })];
function badge(el, type) { el.firstChild.replaceChildren(); if (!type) return; const b = document.createElement('b'); b.style.backgroundImage = BADGE[type]; el.firstChild.append(b); }
function blast(i, type) {                                             // видимий ефект бонуса
  const add = (cls, css) => { const d = document.createElement('div'); d.className = cls; d.style.cssText = css; $('board').append(d); setTimeout(() => d.remove(), 520); };
  const x = (i % 6 + 0.5) * 16.667, y = ((i / 6 | 0) + 0.5) * 16.667;
  if (type === 1) { add('beam h', `top:${y}%`); for (const to of [-1, 1]) add('jet', `left:${x}%;top:${y}%;--x:${to * 380}px;--y:0px;--turn:${to > 0 ? 45 : 225}deg`); tone(300, 1500, 0.35, 'sawtooth', 0.05); }
  else if (type === 2) { add('beam v', `left:${x}%`); for (const to of [-1, 1]) add('jet', `left:${x}%;top:${y}%;--x:0px;--y:${to * 380}px;--turn:${to > 0 ? 135 : -45}deg`); tone(300, 1500, 0.35, 'sawtooth', 0.05); }
  else { add('wave', `left:${x}%;top:${y}%`); tone(180, 40, 0.5, 'sawtooth', 0.1); const f = $('frame'); f.classList.remove('quake'); f.offsetWidth; f.classList.add('quake'); }
}
const movable = g => { if (M?.g === g && M.sp.some(Boolean)) return true; for (let i = 0; i < 36; i++) for (const s of [1, 6]) { if (i + s > 35 || !near(i, i + s)) continue; swap(g, i, i + s); const n = lines(g).size; swap(g, i, i + s); if (n) return true; } return false; };
const fresh = () => { let g; do g = Array.from({ length: 36 }, rand); while (lines(g).size || !movable(g)); return g; };
const place = (el, x, y) => el.style.transform = `translate(${x * 100}%,${y * 100}%)`;
function tile(kind, x, y) {
  const el = document.createElement('div'), i = document.createElement('i');
  el.className = 't'; i.style.backgroundImage = FRUIT[kind]; el.append(i); place(el, x, y); $('board').append(el);
  return el;
}
function deal() {                                                    // фрукти сиплються згори
  $('board').replaceChildren();
  M.el = M.g.map((k, i) => tile(k, i % 6, (i / 6 | 0) - 7)); M.sp = Array(36).fill(0);
  $('board').offsetHeight;
  M.el.forEach((el, i) => { el.style.transitionDelay = (i % 6) * 40 + 'ms'; place(el, i % 6, i / 6 | 0); setTimeout(() => el.style.transitionDelay = '', 600); });
}
function status() {
  M.ui.status('Зібрано фруктів: ' + Math.min(M.got, M.goal) + ' з ' + M.goal, M.got / M.goal, 'ходів ' + M.moves);
}
function select(i) { M.el[M.sel]?.classList.remove('sel'); M.sel = i; M.el[i]?.classList.add('sel'); }
function sparks(i, color) {
  for (let k = 0; k < 7; k++) {
    const p = document.createElement('div'), a = k * 0.9 + Math.random(), d = 24 + Math.random() * 26;
    p.className = 'spark'; p.style.cssText = `left:${(i % 6 + 0.5) * 16.667}%;top:${((i / 6 | 0) + 0.5) * 16.667}%;background:${color};box-shadow:0 0 8px ${color};--x:${Math.cos(a) * d}px;--y:${Math.sin(a) * d}px`;
    $('board').append(p); setTimeout(() => p.remove(), 520);
  }
}
function praise(text) { const w = document.createElement('div'); w.className = 'word'; w.textContent = text; $('board').append(w); setTimeout(() => w.remove(), 760); }
const cheer = () => M?.ui.cheer();
const pause = ms => new Promise(ok => setTimeout(ok, ms));
function exchange(m, a, b) { swap(m.g, a, b); swap(m.el, a, b); swap(m.sp, a, b); for (const i of [a, b]) place(m.el[i], i % 6, i / 6 | 0); }
async function play(a, b) {
  const m = M;
  if (m.busy || m.moves <= 0 || m.got >= m.goal || !near(a, b)) return;
  m.busy = true; select(-1); exchange(m, a, b); await pause(180);
  let hit = lines(m.g);
  const used = [a, b].filter(i => m.sp[i]);                          // бонус спрацьовує від будь-якого обміну
  if (!hit.size && !used.length) { tone(220, 140, 0.15, 'triangle', 0.07); exchange(m, a, b); await pause(180); m.busy = false; return; }
  m.moves--;
  let combo = 0;
  for (let chain = 0; hit.size || (!chain && used.length); chain++) {
    combo = chain + 1;
    const made = bonuses(m.g, chain ? [] : [a, b]), out = new Set(hit), fired = [];
    if (!chain) used.forEach(i => out.add(i));
    for (const i of out) if (m.sp[i]) { fired.push([i, m.sp[i]]); for (const k of reach(i, m.sp[i])) out.add(k); }   // ланцюгова реакція: Set дочитує й нові
    for (const [i, type] of fired) { blast(i, type); m.sp[i] = 0; }
    for (const i of out) { if (!made.has(i)) m.el[i].classList.add('pop'); sparks(i, COLORS[m.g[i]]); }
    const big = fired.some(f => f[1] === 3) ? 'Бабах!' : fired.length ? 'Вжух!' : chain ? ['Класно!', 'Супер!', 'Неймовірно!'][Math.min(2, chain - 1)] : '';
    if (big) { praise(big); cheer(); }
    tone(420 + chain * 140, 800 + chain * 140, 0.12); m.got += out.size - made.size; status(); await pause(fired.length ? 380 : 230); if (m !== M) return;
    for (const [i, type] of made) { m.sp[i] = type; badge(m.el[i], type); m.el[i].classList.remove('pop'); }
    for (const i of out) if (!made.has(i)) { m.el[i].remove(); m.g[i] = -1; m.sp[i] = 0; }
    for (let x = 0; x < 6; x++) {
      const kept = [0, 1, 2, 3, 4, 5].map(y => y * 6 + x).filter(i => m.g[i] >= 0).map(i => [m.g[i], m.el[i], m.sp[i]]), gap = 6 - kept.length;
      for (let k = gap - 1; k >= 0; k--) { const kind = rand(); kept.unshift([kind, tile(kind, x, k - gap), 0]); }
      $('board').offsetHeight;
      kept.forEach(([kind, el, sp], y) => { const i = y * 6 + x; m.g[i] = kind; m.el[i] = el; m.sp[i] = sp; place(el, x, y); });
    }
    await pause(230); if (m !== M) return; hit = lines(m.g);
  }
  if (combo >= 3) {                                                   // довгий ланцюжок: подарунковий бонус
    const free = m.sp.map((v, i) => v ? -1 : i).filter(i => i >= 0), i = free[Math.random() * free.length | 0];
    m.sp[i] = combo >= 4 ? 3 : 1 + (Math.random() * 2 | 0); badge(m.el[i], m.sp[i]); sparks(i, '#fff'); praise('Подарунок!'); cheer();
  }
  if (!movable(m.g)) { praise('Перемішую!'); m.g = fresh(); deal(); await pause(600); }
  m.busy = false;
  if (m.got >= m.goal) finale(m, true); else if (!m.moves) finale(m, false);
}
function finale(m, won) { m.ui.end(won, won && m.moves >= 4); }
let from = null;
const cellAt = e => { const r = $('board').getBoundingClientRect(), x = Math.floor((e.clientX - r.left) / r.width * 6), y = Math.floor((e.clientY - r.top) / r.height * 6); return x >= 0 && x < 6 && y >= 0 && y < 6 ? y * 6 + x : -1; };
GAMES.match = { name: 'Фруктова брама', icon: '🍓', help: 'Проведи по фрукту в бік сусіднього. 4 в ряд: ракета, 5 або куточок: бомба.',
  start(ui, d, assist) {
    ui.area.innerHTML = '<div id="frame"><div id="board"></div></div>';
    const g = fresh(); M = { g, sp: Array(36).fill(0), got: 0, goal: 38 + d * 2 - (assist ? 8 : 0), moves: assist ? 14 : 12, sel: -1, busy: false, ui };
    deal(); status();
    let from = null;
    ui.listen($('board'), 'pointerdown', e => {
      const i = cellAt(e); if (i < 0 || !M || M.busy) return;
      if (M.sel >= 0 && near(M.sel, i)) { play(M.sel, i); return; }
      select(i); from = { i, x: e.clientX, y: e.clientY };
    });
    ui.listen(window, 'pointermove', e => {
      if (!from) return;
      const dx = e.clientX - from.x, dy = e.clientY - from.y;
      if (Math.hypot(dx, dy) < 16) return;
      const side = Math.abs(dx) > Math.abs(dy), to = from.i + (side ? Math.sign(dx) : Math.sign(dy) * 6), a = from.i; from = null;
      if (to >= 0 && to < 36) play(a, to);
    });
    ui.listen(window, 'pointerup', () => from = null);
  } };

// ---- 2. пари: запам’ятай, де які картки ----
GAMES.pairs = { name: 'Пам’ять клану', icon: '🃏', help: 'Запам’ятай картки й відкрий усі пари. Помилок обмежена кількість.',
  start(ui, d, assist) {
    const n = d < 4 ? 6 : d < 8 ? 8 : 10, faces = ['🥥', '🥝', '🍍', '🍉', '🍋', '🍇', '🍒', '🍑', '🌶️', '🥭'];
    let miss = (n === 6 ? 5 : n === 8 ? 8 : 11) + (assist ? 4 : 0), found = 0, open = [], lock = true, wrong = 0;
    const deck = [...faces.slice(0, n), ...faces.slice(0, n)].sort(() => Math.random() - 0.5);
    const grid = document.createElement('div'); grid.className = 'cards'; ui.area.append(grid);
    const status = () => ui.status('Пар: ' + found + ' з ' + n, found / n, 'помилок ' + miss);
    const cards = deck.map(face => {
      const b = document.createElement('button'); b.className = 'card up'; b.innerHTML = '<i>🌿</i><b></b>'; b.lastChild.textContent = face; grid.append(b);
      ui.listen(b, 'click', () => {
        if (lock || !ui.alive() || b.classList.contains('up')) return;
        b.classList.add('up'); Sound.pick(); open.push(b);
        if (open.length < 2) return;
        const [x, y] = open; open = [];
        if (x.lastChild.textContent === y.lastChild.textContent) {
          x.classList.add('done'); y.classList.add('done'); found++; Sound.good(); ui.cheer(); status();
          if (found === n) ui.end(true, wrong <= 2);
        } else {
          lock = true; miss--; wrong++; Sound.bad(); status();
          ui.wait(700, () => { x.classList.remove('up'); y.classList.remove('up'); lock = false; });
          if (miss <= 0) ui.end(false);
        }
      });
      return b;
    });
    status();
    ui.wait(1600 + n * 250 + (assist ? 1500 : 0), () => { cards.forEach(c => c.classList.remove('up')); lock = false; });
  } };

// ---- 3. ліхтарики: повтори порядок ----
GAMES.lights = { name: 'Ліхтарики храму', icon: '🏮', help: 'Дивись, у якому порядку спалахують ліхтарики, і повтори. Ряд щоразу довшає.',
  start(ui, d, assist) {
    const count = d < 7 ? 4 : 6, target = 4 + Math.floor(d / 3) - (assist ? 1 : 0), seq = [];
    let lives = assist ? 3 : 2, at = 0, turn = false;
    const box = document.createElement('div'); box.className = 'lamps'; ui.area.append(box);
    const hues = [8, 45, 130, 205, 280, 325];
    const lamps = Array.from({ length: count }, (_, i) => {
      const b = document.createElement('button'); b.className = 'lamp'; b.style.setProperty('--h', hues[i]); b.textContent = '🏮'; box.append(b);
      ui.listen(b, 'pointerdown', () => press(i)); return b;
    });
    const flash = i => { lamps[i].classList.add('on'); Sound.note(i); setTimeout(() => lamps[i].classList.remove('on'), 320); };
    const status = text => ui.status(text, (seq.length - 1) / (target - 2 || 1) * 0.9, '❤'.repeat(Math.max(0, lives)));
    function show() {
      turn = false; at = 0; status('Дивись…');
      const gap = Math.max(380, 640 - d * 22);
      seq.forEach((k, i) => ui.wait(600 + i * gap, () => flash(k)));
      ui.wait(600 + seq.length * gap, () => { turn = true; status('Повторюй: ' + seq.length + ' з ' + target); });
    }
    const grow = () => { do seq.push(Math.random() * count | 0); while (seq.length < 3); show(); };
    function press(i) {
      if (!turn || !ui.alive()) return;
      flash(i);
      if (i !== seq[at]) { lives--; turn = false; Sound.bad(); Haptic(80); status('Не той! Дивись ще раз'); if (lives <= 0) return ui.end(false); return ui.wait(800, show); }
      if (++at < seq.length) return;
      turn = false; ui.cheer();
      if (seq.length >= target) { ui.status('Готово!', 1); return ui.end(true, lives === (assist ? 3 : 2)); }
      ui.wait(600, grow);
    }
    grow();
  } };

// ---- 4. замок: зупини стрілку в зеленій зоні ----
GAMES.lock = { name: 'Таємний замок', icon: '🔐', help: 'Тисни, коли стрілка проходить зелену зону. Три промахи, і замок заклинить.',
  start(ui, d, assist) {
    const need = 3 + Math.floor(d / 3), c = make(640), g = c.getContext('2d'); c.className = 'dial'; ui.area.append(c);
    const b = document.createElement('button'); b.className = 'strike'; b.textContent = 'ВДАРИТИ'; ui.area.append(b);
    let angle = 0, dir = 1, hits = 0, miss = assist ? 4 : 3, zone = 2, flash = 0, good = true, bad = 0;
    const width = () => Math.max(0.32, 0.66 - d * 0.022 - hits * 0.022) * (assist ? 1.4 : 1);
    const status = () => ui.status('Замків відкрито: ' + hits + ' з ' + need, hits / need, '❤'.repeat(Math.max(0, miss)));
    const press = e => {
      e.preventDefault(); if (!ui.alive()) return;
      const off = Math.abs(Math.atan2(Math.sin(angle - zone), Math.cos(angle - zone)));
      good = off <= width() / 2 + 0.05; flash = 0.3;
      if (good) { hits++; Sound.good(); ui.cheer(); dir = -dir; zone = angle + dir * (1.6 + Math.random() * 2.6); }
      else { miss--; bad++; Sound.bad(); Haptic(80); }
      status();
      if (hits >= need) ui.end(true, !bad); else if (miss <= 0) ui.end(false);
    };
    ui.listen(b, 'pointerdown', press); ui.listen(c, 'pointerdown', press);
    status();
    ui.loop(dt => {
      angle += dir * (1.8 + d * 0.1 + hits * 0.14) * (assist ? 0.8 : 1) * dt; flash = Math.max(0, flash - dt);
      g.clearRect(0, 0, 640, 640);
      const ring = (r, w, col, a = 0, b = 7) => { g.strokeStyle = col; g.lineWidth = w; g.beginPath(); g.arc(320, 320, r, a, b); g.stroke(); };
      ring(268, 88, '#5a3012'); ring(268, 66, '#8a5426'); ring(268, 58, '#2a1d52');
      ring(268, 58, '#63d51f', zone - width() / 2, zone + width() / 2); ring(268, 20, '#d8ff8a', zone - width() / 4, zone + width() / 4);
      for (let k = 0; k < 24; k++) { g.fillStyle = '#f2c14e'; g.beginPath(); g.arc(320 + Math.cos(k / 24 * 6.283) * 311, 320 + Math.sin(k / 24 * 6.283) * 311, 6, 0, 7); g.fill(); }
      g.save(); g.translate(320, 320); g.rotate(angle); g.fillStyle = flash ? (good ? '#d8ff8a' : '#ff4d5e') : '#fff'; g.strokeStyle = '#3a1a0a'; g.lineWidth = 8;
      g.beginPath(); g.moveTo(0, -18); g.lineTo(300, 0); g.lineTo(0, 18); g.closePath(); g.stroke(); g.fill(); g.restore();
      g.fillStyle = '#f2c14e'; g.beginPath(); g.arc(320, 320, 96, 0, 7); g.fill(); g.fillStyle = '#8a5426'; g.beginPath(); g.arc(320, 320, 76, 0, 7); g.fill();
      g.imageSmoothingEnabled = true; g.drawImage(MANGO, 256, 256, 128, 128);
    });
  } };

// ---- 5. пазл: склади картину, міняючи шматочки місцями ----
function picture() {                                                  // сад, манго та лінивець
  const c = make(480), g = c.getContext('2d');
  const disc = (col, x, y, r) => { g.fillStyle = col; g.beginPath(); g.arc(x, y, r, 0, 7); g.fill(); };
  const f = g.createLinearGradient(0, 0, 0, 480); f.addColorStop(0, '#271d5e'); f.addColorStop(0.55, '#c2568a'); f.addColorStop(1, '#ffb45e'); g.fillStyle = f; g.fillRect(0, 0, 480, 480);
  disc('#fff2b0', 370, 96, 54); disc('#ffe27a', 356, 84, 14);
  for (let i = 0; i < 40; i++) disc('#fff', (i * 137) % 480, (i * 71) % 200, 1.5 + i % 3);
  g.fillStyle = '#5a2e6e'; g.beginPath(); g.moveTo(0, 300); g.lineTo(130, 150); g.lineTo(250, 300); g.lineTo(350, 190); g.lineTo(480, 320); g.lineTo(480, 480); g.lineTo(0, 480); g.fill();
  for (let x = -20; x < 520; x += 56) { disc('#1f6b4a', x, 370 + (x * 7 % 40), 52); disc('#2f8a5a', x - 12, 352 + (x * 7 % 40), 26); }
  g.fillStyle = '#1d5a3c'; g.fillRect(0, 392, 480, 88);
  g.strokeStyle = '#6b3b17'; g.lineWidth = 18; g.beginPath(); g.moveTo(-10, 70); g.quadraticCurveTo(120, 120, 250, 70); g.stroke();
  for (let i = 0; i < 16; i++) disc(i % 2 ? '#3fae4a' : '#2a8a3a', 10 + i * 17, 70 + Math.sin(i) * 34, 20);
  for (const [x, y] of [[60, 108], [132, 128], [205, 100]]) g.drawImage(MANGO, x - 32, y - 32, 64, 64);
  g.imageSmoothingEnabled = false; g.drawImage(slothArt[0].walk[2][0], 130, 220, 240, 240); g.imageSmoothingEnabled = true;
  g.drawImage(PEPPER, 36, 390, 72, 72); g.drawImage(BANANA, 392, 384, 72, 72);
  return c;
}
GAMES.puzzle = { name: 'Стара картина', icon: '🖼️', help: 'Торкнись двох шматочків, щоб поміняти їх місцями. Обміни пораховані!',
  start(ui, d, assist) {
    const n = d < 7 ? 3 : 4, total = n * n, art = picture(), url = art.toDataURL('image/jpeg', 0.92);
    const order = Array.from({ length: total }, (_, i) => i);
    const need = () => { const seen = new Set(); let cycles = 0; for (let i = 0; i < total; i++) if (!seen.has(i)) { cycles++; for (let j = i; !seen.has(j); j = order[j]) seen.add(j); } return total - cycles; };
    do order.sort(() => Math.random() - 0.5); while (need() < total - 3);
    let moves = need() + (n === 3 ? 2 : 3) + (assist ? 4 : 0), pick = -1; const spare = moves - need();
    const grid = document.createElement('div'); grid.className = 'jig'; grid.style.gridTemplateColumns = `repeat(${n},1fr)`; ui.area.append(grid);
    const small = document.createElement('div'); small.className = 'sample'; small.style.backgroundImage = `url(${url})`; ui.area.append(small);
    const cells = order.map((_, i) => { const b = document.createElement('button'); grid.append(b); ui.listen(b, 'click', () => tap(i)); return b; });
    const paint = () => {
      cells.forEach((b, i) => {
        const k = order[i];
        b.style.backgroundImage = `url(${url})`; b.style.backgroundSize = `${n * 100}%`; b.style.backgroundPosition = `${(k % n) / (n - 1) * 100}% ${Math.floor(k / n) / (n - 1) * 100}%`;
        b.className = (i === pick ? 'sel' : '') + (k === i ? ' home' : '');
      });
      const ok = order.filter((k, i) => k === i).length; ui.status('На місці: ' + ok + ' з ' + total, ok / total, 'обмінів ' + moves);
    };
    function tap(i) {
      if (!ui.alive()) return;
      if (pick < 0 || pick === i) { pick = pick === i ? -1 : i; Sound.pick(); return paint(); }
      [order[i], order[pick]] = [order[pick], order[i]]; pick = -1; moves--; Sound.good(); paint();
      if (order.every((k, j) => k === j)) { ui.cheer(); ui.end(true, moves >= spare); }
      else if (moves < need()) ui.end(false);
    }
    paint();
  } };

// ---- 6. ловля: лови манго, ухиляйся від каменів ----
GAMES.catch = { name: 'Дощ із манго', icon: '🧺', help: 'Води пальцем і лови манго. Камені та перець забирають серця.',
  start(ui, d, assist) {
    const need = 14 + d, c = make(720, 900), g = c.getContext('2d'); c.className = 'rain'; ui.area.append(c);
    let x = 360, goal = 360, got = 0, hearts = assist ? 4 : 3, lost = 0, time = 38 + d, next = 0, items = [], facing = 0, step = 0;
    const move = e => { const r = c.getBoundingClientRect(); goal = Math.max(60, Math.min(660, (e.clientX - r.left) / r.width * 720)); };
    ui.listen(c, 'pointerdown', move); ui.listen(c, 'pointermove', move);
    ui.listen(window, 'keydown', e => { if (e.code === 'ArrowLeft') goal = Math.max(60, goal - 110); if (e.code === 'ArrowRight') goal = Math.min(660, goal + 110); });
    ui.loop((dt, now) => {
      time -= dt;
      if ((next -= dt) <= 0) {
        next = Math.max(0.34, 0.72 - d * 0.025) * (assist ? 1.15 : 1);
        const bad = Math.random() < 0.2 + d * 0.015;
        items.push({ x: 60 + Math.random() * 600, y: -40, v: (270 + d * 24 + Math.random() * 90) * (assist ? 0.82 : 1), bad, rock: Math.random() < 0.5, turn: Math.random() * 6 });
      }
      const d0 = goal - x; x += d0 * Math.min(1, dt * 14); if (Math.abs(d0) > 6) { facing = d0 > 0 ? 1 : -1; step += dt * 12; } else facing = 0;
      for (const it of items) {
        it.y += it.v * dt; it.turn += dt * 3;
        if (!it.hit && it.y > 720 && it.y < 830 && Math.abs(it.x - x) < 74) {
          it.hit = true;
          if (it.bad) { hearts--; lost++; Sound.bad(); Haptic(80); } else { got++; Sound.coin(); if (got % 5 === 0) ui.cheer(); }
        }
      }
      items = items.filter(it => !it.hit && it.y < 940);
      const sky = g.createLinearGradient(0, 0, 0, 900); sky.addColorStop(0, '#2b2a6e'); sky.addColorStop(0.7, '#e07a7a'); sky.addColorStop(1, '#ffc46a'); g.fillStyle = sky; g.fillRect(0, 0, 720, 900);
      for (let i = 0; i < 14; i++) { g.fillStyle = i % 2 ? '#2f8a4a' : '#1d6b3c'; g.beginPath(); g.arc(i * 56, 6 + (i % 3) * 16, 66, 0, 7); g.fill(); }
      g.fillStyle = '#2f7a3a'; g.fillRect(0, 840, 720, 60); g.fillStyle = '#4fae4a'; g.fillRect(0, 840, 720, 14);
      for (const it of items) {
        if (!it.bad) g.drawImage(MANGO, it.x - 40, it.y - 40, 80, 80);
        else if (!it.rock) g.drawImage(PEPPER, it.x - 42, it.y - 42, 84, 84);
        else { g.save(); g.translate(it.x, it.y); g.rotate(it.turn); g.fillStyle = '#4a4660'; g.beginPath(); for (let k = 0; k < 7; k++) g.lineTo(Math.cos(k * 0.9) * (34 + (k % 2) * 9), Math.sin(k * 0.9) * (34 + (k % 2) * 9)); g.fill(); g.fillStyle = '#8a86a8'; g.fillRect(-18, -20, 18, 12); g.restore(); }
      }
      g.imageSmoothingEnabled = false; g.save(); g.translate(x, 790); if (facing < 0) g.scale(-1, 1);
      g.drawImage(slothArt[0].walk[facing ? 1 : 2][facing ? Math.floor(step) % 4 : 0], -80, -96, 160, 160); g.restore(); g.imageSmoothingEnabled = true;
      g.fillStyle = '#c98a3a'; g.strokeStyle = '#4a2a10'; g.lineWidth = 6; g.beginPath(); g.moveTo(x - 72, 716); g.lineTo(x + 72, 716); g.lineTo(x + 52, 752); g.lineTo(x - 52, 752); g.closePath(); g.fill(); g.stroke();
      ui.status('Манго: ' + got + ' з ' + need, got / need, '❤'.repeat(Math.max(0, hearts)) + '  ' + Math.max(0, Math.ceil(time)) + ' с');
      if (got >= need) ui.end(true, !lost); else if (hearts <= 0 || time <= 0) ui.end(false);
    });
  } };

// ---- 7. тихо повз сторожа: тримай, щоб красти́ся, відпусти, поки він дивиться ----
GAMES.sneak = { name: 'Тихо повз сторожа', icon: '🤫', help: 'Тримай палець, щоб крастися. Щойно сторож озирається, відпусти!',
  start(ui, d, assist) {
    const c = make(720, 900), g = c.getContext('2d'); c.className = 'rain'; ui.area.append(c);
    let way = 0, held = false, lives = assist ? 4 : 3, state = 'back', t = 2, safe = 0, step = 0, caught = 0, time = 34 + d;
    const warn = () => Math.max(0.32, 0.75 - d * 0.035) * (assist ? 1.35 : 1);
    ui.listen(c, 'pointerdown', e => { e.preventDefault(); held = true; });
    ui.listen(window, 'pointerup', () => held = false); ui.listen(window, 'pointercancel', () => held = false);
    ui.listen(window, 'keydown', e => { if (e.code === 'Space') { e.preventDefault(); held = true; } }); ui.listen(window, 'keyup', e => { if (e.code === 'Space') held = false; });
    ui.loop(dt => {
      time -= dt; safe -= dt;
      if ((t -= dt) <= 0) {
        if (state === 'back') { state = 'warn'; t = warn(); Sound.alert(); }
        else if (state === 'warn') { state = 'look'; t = 0.8 + Math.random() * (0.6 + d * 0.07); }
        else { state = 'back'; t = 0.8 + Math.random() * Math.max(0.8, 2.6 - d * 0.14); }
      }
      if (held && safe <= 0) {
        way += dt * (0.085 - d * 0.0016); step += dt * 8;
        if (state === 'look') { lives--; caught++; safe = 1.2; held = false; way = Math.max(0, way - 0.18); Sound.bad(); Haptic(200); }
      }
      const look = state === 'look';
      g.fillStyle = look ? '#5a1f3a' : '#1d2a55'; g.fillRect(0, 0, 720, 900);
      for (let i = 0; i < 9; i++) { g.fillStyle = i % 2 ? '#2f6a4a' : '#24583d'; g.beginPath(); g.arc(i * 90, 130 + (i % 3) * 20, 90, 0, 7); g.fill(); g.beginPath(); g.arc(i * 90 + 40, 900 - (i % 3) * 12, 70, 0, 7); g.fill(); }
      g.fillStyle = '#7a5a3a'; g.fillRect(250, 180, 220, 640); g.fillStyle = '#8f6c46'; for (let y = 200; y < 820; y += 70) g.fillRect(264, y, 192, 8);
      if (look) { g.fillStyle = 'rgba(255,240,140,.28)'; g.beginPath(); g.moveTo(360, 210); g.lineTo(60, 900); g.lineTo(660, 900); g.fill(); }
      g.imageSmoothingEnabled = false;
      g.drawImage(MANGO, 424, 90, 120, 120);
      g.drawImage(guardArt[1][look ? 2 : state === 'warn' ? 1 : 0][0], 250, 50, 220, 220);
      const y = 800 - way * 520;
      g.globalAlpha = safe > 0 && Math.floor(safe * 8) % 2 ? 0.35 : 1;
      g.drawImage(slothArt[0].walk[held ? 0 : 2][held ? Math.floor(step) % 4 : 0], 276, y - 84, 168, 168); g.globalAlpha = 1; g.imageSmoothingEnabled = true;
      g.font = 'bold 62px sans-serif'; g.textAlign = 'center'; g.fillStyle = '#fff';
      if (state === 'warn') { g.fillStyle = '#ffd23f'; g.fillText('❗', 500, 110); }
      g.fillStyle = '#fff'; g.font = 'bold 34px monospace'; g.fillText(look ? 'ЗАМРИ!' : state === 'warn' ? 'озирається…' : 'крадись', 140, 80);
      ui.status('Пройдено: ' + Math.floor(Math.min(1, way) * 100) + '%', way, '❤'.repeat(Math.max(0, lives)) + '  ' + Math.max(0, Math.ceil(time)) + ' с');
      if (way >= 1) { ui.cheer(); ui.end(true, !caught); } else if (lives <= 0 || time <= 0) ui.end(false);
    });
  } };

// ---- 8. ніндзя-ніж: розсікай фрукти свайпом, не чіпай бомби ----
GAMES.slice = { name: 'Клинок ніндзя', icon: '🗡️', help: 'Розсікай фрукти, проводячи пальцем. Бомбу не чіпай, фрукти не губи.',
  start(ui, d, assist) {
    const need = 16 + d * 2, c = make(720, 900), g = c.getContext('2d'); c.className = 'rain'; ui.area.append(c);
    let got = 0, lives = assist ? 5 : 3, things = [], halves = [], trail = [], next = 0.4, down = false, last = null, lost = 0, time = 40 + d;
    const at = e => { const r = c.getBoundingClientRect(); return [(e.clientX - r.left) / r.width * 720, (e.clientY - r.top) / r.height * 900]; };
    ui.listen(c, 'pointerdown', e => { e.preventDefault(); down = true; last = at(e); });
    ui.listen(window, 'pointerup', () => down = false); ui.listen(window, 'pointercancel', () => down = false);
    ui.listen(c, 'pointermove', e => {
      if (!down || !ui.alive()) return;
      const p = at(e), [ax, ay] = last, dx = p[0] - ax, dy = p[1] - ay, len = dx * dx + dy * dy || 1;
      trail.push({ a: last, b: p, life: 0.16 }); last = p;
      if (len < 60) return;                                         // торкання без руху не ріже
      for (const f of things) {
        if (f.cut) continue;
        const k = Math.max(0, Math.min(1, ((f.x - ax) * dx + (f.y - ay) * dy) / len));
        if (Math.hypot(ax + dx * k - f.x, ay + dy * k - f.y) > 58) continue;
        f.cut = true;
        if (f.bomb) { lives--; lost++; Sound.boom(); Haptic(200); }
        else { got++; Sound.slice(); if (got % 6 === 0) ui.cheer(); for (const side of [-1, 1]) halves.push({ ...f, side, vx: f.vx + side * 130, angle: Math.atan2(dy, dx) }); }
      }
    });
    ui.loop(dt => {
      time -= dt;
      if ((next -= dt) <= 0) {
        next = Math.max(0.75, 1.35 - d * 0.05) * (assist ? 1.15 : 1);
        const amount = 1 + (Math.random() * (d > 6 ? 3 : 2) | 0);
        for (let i = 0; i < amount; i++) { const x = 100 + Math.random() * 520; things.push({ x, y: 950, vx: (360 - x) * (0.3 + Math.random() * 0.4), vy: -(1000 + Math.random() * 220), art: [MANGO, BANANA, PEPPER][Math.random() * 3 | 0], bomb: Math.random() < 0.1 + d * 0.014, turn: 0 }); }
      }
      const fall = f => { f.vy += 900 * dt; f.x += f.vx * dt; f.y += f.vy * dt; f.turn += dt * (f.vx > 0 ? 3 : -3); };
      things.forEach(fall); halves.forEach(fall);
      for (const f of things) if (!f.cut && f.vy > 0 && f.y > 950) { f.cut = true; if (!f.bomb) { lives--; lost++; Sound.bad(); } }
      things = things.filter(f => !f.cut); halves = halves.filter(f => f.y < 1000);
      const bg = g.createRadialGradient(360, 300, 40, 360, 450, 640); bg.addColorStop(0, '#7a4a2a'); bg.addColorStop(1, '#2a1408'); g.fillStyle = bg; g.fillRect(0, 0, 720, 900);
      g.strokeStyle = 'rgba(0,0,0,.25)'; g.lineWidth = 6; for (let x = 90; x < 720; x += 120) { g.beginPath(); g.moveTo(x, 0); g.lineTo(x, 900); g.stroke(); }
      for (const f of things) {
        g.save(); g.translate(f.x, f.y); g.rotate(f.turn);
        if (f.bomb) { g.fillStyle = '#181028'; g.strokeStyle = '#ff4d5e'; g.lineWidth = 6; g.beginPath(); g.arc(0, 6, 46, 0, 7); g.fill(); g.stroke(); g.fillStyle = '#d8d8f0'; g.fillRect(-14, -52, 28, 18); g.font = '40px sans-serif'; g.textAlign = 'center'; g.fillText('☠️', 0, 20); g.fillStyle = Math.random() < 0.5 ? '#ffd23f' : '#ff5a1f'; g.beginPath(); g.arc(8, -62, 10, 0, 7); g.fill(); }
        else g.drawImage(f.art, -56, -56, 112, 112);
        g.restore();
      }
      for (const h of halves) { g.save(); g.translate(h.x, h.y); g.rotate(h.angle); g.beginPath(); g.rect(-70, h.side < 0 ? -70 : 0, 140, 70); g.clip(); g.rotate(-h.angle + h.turn * 0.4); g.drawImage(h.art, -56, -56, 112, 112); g.restore(); }
      trail = trail.filter(s => (s.life -= dt) > 0);
      g.lineCap = 'round'; for (const s of trail) { g.strokeStyle = `rgba(255,255,255,${s.life * 6})`; g.lineWidth = 4 + s.life * 70; g.beginPath(); g.moveTo(...s.a); g.lineTo(...s.b); g.stroke(); }
      ui.status('Розсічено: ' + got + ' з ' + need, got / need, '❤'.repeat(Math.max(0, lives)) + '  ' + Math.max(0, Math.ceil(time)) + ' с');
      if (got >= need) ui.end(true, !lost); else if (lives <= 0 || time <= 0) ui.end(false);
    });
  } };
