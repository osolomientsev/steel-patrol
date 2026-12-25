// Ніндзя-лінивець: кімнати та вся логіка гри на сервері
const W = 19, H = 27, DT = 1 / 30;
const DIRS = [[0, -1], [1, 0], [0, 1], [-1, 0]];
const HOME = [[9, 13], [7, 13], [11, 13]], START = [[9, 25], [1, 19], [17, 19], [9, 3]];
const CORNERS = [[1, 1], [17, 1], [1, 25], [17, 25]];
const BOT_NAMES = ['Соня', 'Мокко', 'Банзай', 'Ківі', 'Тофу', 'Борщик'];
const rooms = new Map();
// чим далі рівень, тим більше випробувань: f туман, t таймер, g зайвий сторож, a тривога (сторожі прискорюються наприкінці)
const MODS = ['', '', '', 'f', 'a', 't', 'fa', '', 'a', 'ft', 'ga', 'fga', 'ga'];
const MAX_LIVES = 5, LIMIT = 135, EXTRA = 45;
const pick = a => a[Math.random() * a.length | 0];

// у кожного рівня свій тип лабіринту. Вузли: i = 0..4 (ліва половина, права дзеркальна), j = 0..12 згори вниз.
// Ребро між вузлами: h = горизонтальне. weight: що менше, то раніше прокладається; wall: сюди ходу немає; all: прокладається завжди.
// кільця: три вкладені прямокутні доріжки вгорі й унизу, з випадковими проходами між ними
function rings(open) {
  for (const top of [1, 15]) {
    for (let k = 0; k < 3; k++) {
      const x0 = 1 + k * 2, y0 = top + k * 2, y1 = top + 10 - k * 2;
      for (let x = x0; x <= 9; x++) { open(x, y0); open(x, y1); }
      for (let y = y0; y <= y1; y++) open(x0, y);
      if (!k) continue;
      const ways = [[2 * k, y0 + (Math.random() * ((y1 - y0) / 2 + 1) | 0) * 2], [pick([5, 7, 9].filter(x => x >= x0)), y0 - 1], [pick([5, 7, 9].filter(x => x >= x0)), y1 + 1]];
      ways.splice(Math.random() * 3 | 0, 1);
      for (const [x, y] of ways) open(x, y);
    }
  }
  for (let x = 1; x <= 9; x++) open(x, 13);
  for (const x of [1, 9]) { open(x, 12); open(x, 14); }
}
const gate = (i, j, h) => !h && (j === 3 || j === 8);                        // межі між чертогами
const SHAPES = [
  { name: 'Садові стежки' },
  { name: 'Довгі алеї', weight: (i, j, h) => h ? 0 : 1 },
  { name: 'Бамбуковий гай', weight: (i, j, h) => h ? 1 : 0 },
  { name: 'Кільця', carve: rings },
  { name: 'Альтанки', rooms: [[1, 3, 5, 7], [1, 17, 5, 21], [7, 7, 9, 9], [7, 21, 9, 23]] },
  { name: 'Колонна зала', all: (i, j) => j >= 3 && j <= 9 && !(j === 9 && i % 2) && !(j === 3 && i % 2) },
  { name: 'Крижаний ставок', rooms: [[5, 7, 9, 11], [5, 15, 9, 19], [1, 11, 3, 15]] },
  { name: 'Квартали', all: () => true, hole: (i, j) => i % 2 === 1 && j % 3 !== 0 },
  { name: 'Великі клумби', hole: (i, j) => (i === 1 || i === 2) && (j === 3 || j === 4 || j === 8 || j === 9), rooms: [] },
  { name: 'Три чертоги', wall: (i, j, h) => gate(i, j, h) && i !== 0 && i !== 4, all: (i, j, h) => !h && (j % 5 === 1) },
  { name: 'Зигзаги', weight: (i, j, h) => ((i + j) % 2 === 0) === h ? 0 : 1 },
  { name: 'Тронна зала', rooms: [[5, 9, 9, 17]], all: (i, j, h) => (i === 0 && !h) || (h && (j === 0 || j === 12)) },
];

function maze(shape) {
  const m = Array.from({ length: H }, () => Array(W).fill(1));
  const open = (x, y) => { m[y][x] = 0; m[y][W - 1 - x] = 0; };      // дзеркально, щоб було чесно
  const { weight, all, wall, hole, carve } = shape, edges = [], up = {};
  const find = k => up[k] === undefined || up[k] === k ? k : (up[k] = find(up[k]));
  for (let i = 0; !carve && i < 5; i++) for (let j = 0; j < 13; j++) {
    if (hole?.(i, j)) continue;
    for (const h of [true, false]) {
      const [a, b] = h ? [i + 1, j] : [i, j + 1];
      if (a > 4 || b > 12 || hole?.(a, b) || wall?.(i, j, h)) continue;
      edges.push({ i, j, h, a, b, x: i * 2 + 1, y: j * 2 + 1, w: (weight ? weight(i, j, h) : 0) + Math.random() * 0.6 });
    }
  }
  for (const e of edges.sort((p, q) => p.w - q.w)) {                 // з’єднуємо все, без замкнених шматків
    const p = find(e.i + ',' + e.j), q = find(e.a + ',' + e.b), must = all?.(e.i, e.j, e.h);
    if (p === q && !must) continue;
    up[p] = q; up[q] = q;
    open(e.x, e.y); open(e.x + (e.h ? 1 : 0), e.y + (e.h ? 0 : 1)); open(e.a * 2 + 1, e.b * 2 + 1);
  }
  shape.carve?.(open);
  for (const [x0, y0, x1, y1] of shape.rooms || []) for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) open(x, y);
  for (let x = 6; x <= 12; x++) m[13][x] = 0;                                  // двір сторожів
  const at = (x, y) => y >= 0 && y < H && x >= 0 && x < W && !m[y][x];
  for (let again = true; again;) {                                    // без тупиків: інакше не втекти
    again = false;
    for (let y = 1; y < H - 1; y++) for (let x = 1; x <= 9; x++) {
      if (m[y][x] || DIRS.filter(([a, b]) => at(x + a, y + b)).length > 1) continue;
      const more = edges.filter(e => { const mx = e.x + (e.h ? 1 : 0), my = e.y + (e.h ? 0 : 1); return m[my][mx] && ((e.x === x && e.y === y) || (e.a * 2 + 1 === x && e.b * 2 + 1 === y) || (x === 9 && e.h && e.a === 4 && e.y === y)); });
      if (more.length) { const e = pick(more); open(e.x + (e.h ? 1 : 0), e.y + (e.h ? 0 : 1)); again = true; }
    }
  }
  return m;
}
const free = (r, x, y) => y >= 0 && y < H && x >= 0 && x < W && !r.maze[y][x];

function entity(r, kind, n, human) {
  const [cx, cy] = kind ? HOME[n % 3] : START[n];
  return { id: r.ids++, kind, n, human, color: kind ? n % 3 : n, name: human ? human.name : BOT_NAMES[(r.ids - 1) % BOT_NAMES.length],
    cx, cy, p: 0, dir: -1, want: -1, power: 0, out: 0, pts: 0, hold: kind ? 1 + n * 1.8 : 0 };      // сторожі виходять по черзі
}
const place = e => { [e.cx, e.cy] = e.kind ? HOME[e.n % 3] : START[e.n]; e.p = 0; e.dir = e.want = -1; e.power = 0; e.hidden = false; e.stun = 0; e.hold = e.kind ? 1 + e.n * 1.8 : 0; };

// пригода: 12 рівнів, 4 світи по 3. У 2-му світі банани, у 3-му лід, у 4-му портали, на 12-му головний сторож
function decorate(r) {
  r.deco = Array(W * H).fill('.'); r.peels = []; r.bananas = 0; r.cool = 0; r.piece = null; r.pieceT = 0; r.gotPiece = false; r.pepperT = 0;
  if (r.mode !== 'classic') return;
  r.world = (r.level - 1) / 3 | 0;
  r.mods = MODS[r.level]; r.clock = 0; r.left = r.mods.includes('t') ? LIMIT : 0; r.hurt = 0; r.alarm = false;
  const cells = [];
  for (let i = 0; i < W * H; i++) if (r.items[i] === '.' && Math.abs(i % W - 9) + Math.abs((i / W | 0) - 25) > 3) cells.push(i);
  const take = () => cells.splice(Math.random() * cells.length | 0, 1)[0];
  if (r.world === 3) for (const [x, y] of [[3, 5], [15, 21]]) { r.deco[y * W + x] = 'O'; r.items[y * W + x] = ' '; cells.splice(cells.indexOf(y * W + x), 1); }
  if (r.world === 2) for (let k = 0; k < 28; k++) r.deco[take()] = 'I';
  if (r.world >= 1) for (let k = 0; k < 4; k++) r.items[take()] = 'B';
}

function setup(r) {
  r.shape = r.mode === 'classic' ? SHAPES[(r.level - 1) % SHAPES.length] : pick(SHAPES);
  r.maze = maze(r.shape); r.items = Array(W * H).fill(' '); r.ids = 0; r.ents = [];
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    if (!r.maze[y][x] && !(y === 13 && x > 4 && x < 14)) r.items[y * W + x] = '.';
  }
  for (const [x, y] of CORNERS) r.items[y * W + x] = 'P';
  for (const [x, y] of START.slice(0, r.mode === 'race' ? 4 : 1)) r.items[y * W + x] = ' ';
  decorate(r);
  const h = r.humans;
  if (r.mode === 'race') {
    for (let i = 0; i < 4; i++) r.ents.push(entity(r, 0, i, h[i]));
    for (let i = 0; i < 2; i++) r.ents.push(entity(r, 1, i));
  } else {
    // у «Погоні» лінивцем стають по черзі
    const turn = r.mode === 'hunt' ? r.round % Math.max(2, h.length) : 0;
    r.ents.push(entity(r, 0, 0, h[turn]));
    const others = h.filter((_, i) => i !== turn);
    for (let i = 0; i < (r.mode !== 'classic' ? 3 : r.level < 3 ? 2 : r.mods.includes('g') ? 4 : 3); i++) r.ents.push(entity(r, 1, i, others[i]));
    if (r.mode === 'classic' && r.level === 12) Object.assign(r.ents[1], { boss: true, hp: 3, name: 'Головний' });
  }
  for (const e of r.ents) if (e.human) e.human.ent = e;
  r.time = r.mode === 'classic' ? 0 : 90; r.lives = r.mode === 'hunt' ? 2 : r.lives;
  r.got = 0; r.goal = r.mode === 'hunt' ? 100 : r.items.filter(c => c === '.').length;
  r.phase = 'ready'; r.wait = 2.5; r.msg = ''; r.ver++;
}

function bfs(r, from, blocked) {
  const d = new Int16Array(W * H).fill(-1), q = [from]; d[from] = 0;
  for (let i = 0; i < q.length; i++) {
    const c = q[i], x = c % W, y = c / W | 0;
    for (const [a, b] of DIRS) {
      const n = c + b * W + a;
      if (free(r, x + a, y + b) && d[n] < 0 && !blocked?.has(n)) { d[n] = d[c] + 1; q.push(n); }
    }
  }
  return d;
}
const at = e => e.cy * W + e.cx;

function think(r, e) {
  const ways = [0, 1, 2, 3].filter(d => free(r, e.cx + DIRS[d][0], e.cy + DIRS[d][1]));
  const fwd = ways.filter(d => e.dir < 0 || d !== (e.dir + 2) % 4);
  const opts = fwd.length ? fwd : ways;
  const next = d => at(e) + DIRS[d][1] * W + DIRS[d][0];
  const best = score => opts.reduce((a, d) => score(d) < score(a) ? d : a, opts[0]);
  if (e.kind) {                                                            // сторож
    const prey = r.ents.filter(o => !o.kind && !o.out && !o.hidden);
    if (!prey.length) return pick(opts);
    const far = bfs(r, at(e));
    const t = prey.reduce((a, o) => far[at(o)] < far[at(a)] ? o : a);
    if (t.power > 0) { const d = bfs(r, at(t)); return best(w => -d[next(w)]); }
    if (Math.random() < (r.mode === 'classic' ? Math.max(0.1, 0.36 - r.level * 0.022) : 0.12)) return pick(opts);
    let goal = at(t);
    if (e.n === 1 && t.dir >= 0) { let x = t.cx, y = t.cy; for (let k = 0; k < 4 && free(r, x + DIRS[t.dir][0], y + DIRS[t.dir][1]); k++) { x += DIRS[t.dir][0]; y += DIRS[t.dir][1]; } goal = y * W + x; }
    if (e.n === 2 && far[goal] < 5) { const [x, y] = CORNERS[2]; goal = y * W + x; }
    const d = bfs(r, goal);
    return best(w => d[next(w)]);
  }
  // бот-лінивець: по манго, обминаючи сторожів; з перцем сам полює
  const guards = r.ents.filter(o => o.kind && !o.out);
  const bad = new Set();
  if (e.power <= 1) for (const g of guards) { const d = bfs(r, at(g)); for (let i = 0; i < W * H; i++) if (d[i] >= 0 && d[i] <= 2 && i !== at(e)) bad.add(i); }
  const dist = bfs(r, at(e), bad);
  let goal = -1;
  for (let i = 0; i < W * H; i++) {
    const want = e.power > 1.5 ? guards.some(g => at(g) === i) || r.items[i] === '.' : r.items[i] !== ' ';
    if (want && dist[i] > 0 && (goal < 0 || dist[i] < dist[goal])) goal = i;
  }
  if (goal < 0) { const ds = guards.map(g => bfs(r, at(g))); return best(w => -Math.min(99, ...ds.map(d => d[next(w)]))); }
  const back = bfs(r, goal, bad);
  return ways.reduce((a, w) => (back[next(w)] >= 0 && (back[next(a)] < 0 || back[next(w)] < back[next(a)])) ? w : a, ways[0]);
}

function move(r, e, speed) {
  let left = speed * DT;
  const icy = r.deco[at(e)] === 'I';
  if (!icy && e.p > 0 && e.want === (e.dir + 2) % 4) { e.cx += DIRS[e.dir][0]; e.cy += DIRS[e.dir][1]; e.p = 1 - e.p; e.dir = e.want; }   // розворот будь-коли
  // трохи запізнився з поворотом: якщо щойно проминув розвилку, все одно повертаємо
  if (!icy && e.human && e.p > 0 && e.p < 0.4 && e.want >= 0 && e.want % 2 !== e.dir % 2 && free(r, e.cx + DIRS[e.want][0], e.cy + DIRS[e.want][1])) { e.p = 0; e.dir = e.want; }
  while (left > 1e-6) {
    if (e.p === 0) {
      if (!e.human) e.want = think(r, e);
      const can = d => d >= 0 && free(r, e.cx + DIRS[d][0], e.cy + DIRS[d][1]);
      if (r.deco[at(e)] === 'I' && can(e.dir)) { } else if (can(e.want)) e.dir = e.want; else if (!can(e.dir)) { e.dir = -1; return; }
    }
    const step = Math.min(left, 1 - e.p);
    e.p += step; left -= step;
    if (e.p >= 1 - 1e-6) { e.p = 0; e.cx += DIRS[e.dir][0]; e.cy += DIRS[e.dir][1];
      if (r.deco[at(e)] === 'O') { const to = r.deco.findIndex((c, i) => c === 'O' && i !== at(e)); e.cx = to % W; e.cy = to / W | 0; r.fx.push([e.cx, e.cy, 2]); }
      if (!e.kind) eat(r, e);
    }
  }
}
function eat(r, e) {
  const i = at(e), item = r.items[i];
  if (item === ' ') return;
  r.items[i] = ' '; r.ver++;
  if (item === '.') { e.pts += 10; r.got++; r.fx.push([e.cx, e.cy, 0]); }
  else if (item === 'B') { e.pts += 20; r.bananas++; r.fx.push([e.cx, e.cy, 0]); }
  else { e.pts += 50; e.power = 7; r.fx.push([e.cx, e.cy, 1]); }
}
const pos = e => e.dir < 0 ? [e.cx, e.cy] : [e.cx + DIRS[e.dir][0] * e.p, e.cy + DIRS[e.dir][1] * e.p];
const touch = (a, b) => { const [x, y] = pos(a), [u, v] = pos(b); return Math.hypot(x - u, y - v) < 0.7; };

function finish(r, msg, over) {
  r.phase = over ? 'over' : r.mode === 'classic' ? 'won' : 'end'; r.wait = 5; r.msg = msg;
  for (const e of r.ents) if (e.human) e.human.score += e.pts;
}

function tick(r) {
  if (r.phase === 'over' || r.phase === 'won' || r.paused) return;
  if (r.phase !== 'play') {
    if ((r.wait -= DT) > 0) return;
    if (r.phase === 'ready') r.phase = 'play';
    else { r.round++; setup(r); }
    return;
  }
  if (r.mode !== 'classic') r.time -= DT;
  for (const e of r.ents) {
    if (e.out > 0) { if ((e.out -= DT) <= 0) { e.out = 0; place(e); } continue; }
    e.power = Math.max(0, e.power - DT);
    if (e.hidden) { e.speed = 0; continue; }
    if (e.hold > 0) { e.hold -= DT; e.speed = 0; continue; }
    if (e.stun > 0) { e.stun -= DT; e.speed = 0; continue; }
    let speed = e.kind ? (r.mode === 'classic' ? (e.boss ? 3.9 : 3.6 + r.level * 0.09 - (r.world === 2 ? 0.45 : 0) - (r.mods.includes('g') ? 0.25 : 0) + (r.alarm ? 0.4 : 0)) : e.human ? 4.7 : 4.3) : 5.1;
    if (e.kind && r.ents.some(o => !o.kind && o.power > 0)) speed = 3;
    e.speed = speed;
    move(r, e, speed);
    if (e.kind) { const i = r.peels.indexOf(at(e)); if (i >= 0) { r.peels.splice(i, 1); e.stun = 3; r.fx.push([e.cx, e.cy, 5]); } }
  }
  if (r.mode === 'classic') { adventure(r); if (r.phase !== 'play') return; }
  const sloths = r.ents.filter(e => !e.kind);
  for (const s of sloths) {
    for (const o of r.ents) {
      if (s.out || o.out || o === s || s.hidden || !touch(s, o)) continue;
      if (o.stun > 0 && s.power === 0) continue;
      if (o.kind) {
        if (s.power > 0) { s.pts += 200; o.out = 3; if (o.boss && --o.hp <= 0) o.out = 1e9; r.fx.push([...pos(o), 2]); }
        else {
          r.fx.push([...pos(s), 3]);
          if (r.mode === 'race') { s.pts = Math.max(0, s.pts - 50); s.out = 2; }
          else {
            r.lives--; r.hurt++;
            if (r.mode === 'hunt') o.pts += 300;
            if (r.lives <= 0) return r.mode === 'hunt' ? finish(r, 'Сторожі перемогли!') : finish(r, 'Тебе спіймали', true);
            for (const e of r.ents) { place(e); e.out = 0; }
            r.phase = 'ready'; r.wait = 1.6;
            return;
          }
        }
      } else if (s.power > 0 && o.power === 0) { const loot = Math.min(50, o.pts); o.pts -= loot; s.pts += loot + 50; o.out = 2; r.fx.push([...pos(o), 3]); }
    }
  }
  const mango = r.items.includes('.');
  const boss = r.ents.find(e => e.boss);
  if (r.mode === 'classic' && (boss ? boss.hp <= 0 : !mango)) { sloths[0].pts += boss ? 2000 : 500; r.piece = null; finish(r, boss ? 'Головного сторожа переможено!' : 'Рівень пройдено!'); }
  else if (r.mode === 'hunt' && (r.got >= r.goal || !mango)) { sloths[0].pts += 500; finish(r, 'Лінивець наївся і переміг!'); }
  else if (r.mode === 'hunt' && r.time <= 0) { for (const e of r.ents) if (e.kind) e.pts += 100; finish(r, 'Час вийшов: перемогли сторожі'); }
  else if (r.mode === 'race' && (r.time <= 0 || !mango)) { const w = sloths.reduce((a, b) => b.pts > a.pts ? b : a); finish(r, 'Переміг ' + w.name + ': ' + w.pts); }
}

// лінивець вийшов зі стіни: схованка перезаряджається
function reveal(r, s) { s.hidden = false; r.cool = 10; r.fx.push([...pos(s), 6]); }
// схованка, кусочок карти та перчини на фінальному рівні
function adventure(r) {
  const s = r.ents[0], here = at(s);
  r.clock += DT;
  if (!r.alarm && r.mods.includes('a') && r.got >= r.goal * 0.65) { r.alarm = true; r.fx.push([...pos(s), 7]); }
  if (r.left && (r.left -= DT) <= 0) {                                   // не встиг: мінус життя і ще трохи часу
    r.left = EXTRA; r.lives--; r.hurt++; r.fx.push([...pos(s), 3]);
    if (r.lives <= 0) return finish(r, 'Час вийшов', true);
  }
  if (s.hidden) { if ((s.hide -= DT) <= 0) reveal(r, s); }
  else r.cool = Math.max(0, r.cool - DT);
  if (!r.have && !r.gotPiece) {
    if (r.piece) {
      const [x, y] = pos(s);
      if (Math.hypot(x - r.piece[0], y - r.piece[1]) < 0.7) { r.gotPiece = true; s.pts += 300; r.fx.push([...r.piece, 4]); r.piece = null; }
      else if ((r.pieceT -= DT) <= 0) { r.piece = null; r.pieceT = 8; }
    } else if (r.got >= r.goal * 0.2 && (r.pieceT -= DT) <= 0) {
      const d = bfs(r, here), list = [];
      for (let i = 0; i < W * H; i++) if (d[i] >= 7 && d[i] <= 16 && r.deco[i] === '.') list.push(i);
      const i = pick(list); r.piece = [i % W, i / W | 0]; r.pieceT = 15;
    }
  }
  if (r.level === 12 && (r.pepperT += DT) > 9) {
    r.pepperT = 0;
    const empty = CORNERS.map(([x, y]) => y * W + x).filter(i => r.items[i] !== 'P');
    if (empty.length > 2) { r.items[pick(empty)] = 'P'; r.ver++; }
  }
}

function snapshot(r) {
  const full = r.sent !== r.ver, fresh = r.sentMaze !== r.maze;
  const s = { t: 's', phase: r.phase, mode: r.mode, msg: r.msg, time: Math.max(0, Math.ceil(r.time)), level: r.level, lives: r.lives, got: r.got, goal: r.goal, people: r.humans.length, fx: r.fx,
    e: r.ents.map(e => [e.id, ...pos(e).map(v => Math.round(v * 100) / 100), e.dir, e.kind, e.color, e.out ? 2 : e.power > 0 ? 1 : e.hidden ? 3 : e.stun > 0 ? 4 : 0, e.name, e.pts, e.speed || 0, e.boss ? e.hp : 0]),
    world: r.world || 0, piece: r.piece, gotPiece: r.gotPiece, bananas: r.bananas, nap: r.ents[0]?.hidden ? Math.round(r.ents[0].hide / 3 * 100) / 100 : 0, cool: Math.ceil(r.cool || 0), peels: r.peels,
    scared: r.ents.some(e => !e.kind && e.power > 0) };
  if (r.mode === 'classic') Object.assign(s, { mods: r.mods, secs: Math.round(r.clock), left: Math.ceil(r.left), hurt: r.hurt, alarm: r.alarm });
  if (full) { s.items = r.items.join(''); r.sent = r.ver; }
  if (fresh) { s.maze = r.maze.flat().join(''); s.deco = r.deco.join(''); s.shape = r.shape.name; r.sentMaze = r.maze; }        // лабіринт лише раз на рівень
  return s;
}
const send = (ws, m) => ws.readyState === 1 && ws.bufferedAmount < 30000 && ws.send(JSON.stringify(m));

setInterval(() => {
  if (typeof document !== 'undefined' && document.hidden) return;        // у телефоні: згорнув, і гра на паузі
  for (const r of rooms.values()) {
    tick(r);
    // по мережі досить 10 разів на секунду: рух між повідомленнями телефон домальовує сам
    if (!r.local && (r.frame = (r.frame || 0) + 1) % 3) continue;
    const m = snapshot(r);
    for (const h of r.humans) { send(h.ws, { ...m, you: h.ent?.id ?? -1, score: h.score }); }
    r.fx = [];
  }
}, DT * 1000);

const code = () => Array.from({ length: 8 }, () => 'abcdefghjkmnpqrstuvwxyz23456789'[Math.random() * 31 | 0]).join('');

function connection(ws) {
  let room = null, me = null;
  const leave = () => {
    if (!room) return;
    room.humans.splice(room.humans.indexOf(me), 1);
    for (const e of room.ents) if (e.human === me) { e.human = null; e.name += ' (бот)'; }
    if (!room.humans.length) rooms.delete(room.code);
    room = null;
  };
  ws.on('message', raw => {
    let m; try { m = JSON.parse(raw); } catch { return; }
    if (!m || typeof m !== 'object') return;
    if (m.t === 'create' || m.t === 'join') {
      leave();
      me = { ws, name: String(m.name || '').replace(/[<>]/g, '').trim().slice(0, 10) || 'Гравець', score: 0 };
      let r = m.t === 'join' ? rooms.get(String(m.code)) : null;
      if (m.t === 'join' && (!r || r.mode === 'classic' || r.humans.length >= 4)) return send(ws, { t: 'error', msg: r ? 'Кімната повна' : 'Кімнату вже закрито' });
      if (!r) {
        if (rooms.size >= 100) return send(ws, { t: 'error', msg: 'Забагато кімнат, спробуй пізніше' });
        r = { local: !!ws.local, code: code(), mode: ['classic', 'hunt', 'race'].includes(m.mode) ? m.mode : 'classic', humans: [me], level: 1, round: 0, lives: 3, ver: 0, fx: [] };
        if (r.mode === 'classic') { r.level = Math.min(12, Math.max(1, m.level | 0)); r.have = !!m.have; r.lives = Math.min(MAX_LIVES, Math.max(1, m.lives | 0 || 3)); }
        setup(r); rooms.set(r.code, r);
      } else {
        r.humans.push(me);
        const bot = r.ents.find(e => !e.human && e.kind === (r.mode === 'hunt' ? 1 : 0));   // одразу займає місце бота
        if (bot) { bot.human = me; bot.name = me.name; bot.want = -1; me.ent = bot; }
        r.ver++;
      }
      room = r;
      send(ws, { t: 'joined', code: r.code, mode: r.mode });
      r.ver++; r.sentMaze = null;
    } else if (m.t === 'd' && me?.ent && [0, 1, 2, 3].includes(m.d)) { me.ent.want = m.d; if (me.ent.hidden) reveal(room, me.ent); }
    else if (m.t === 'freeze' && room?.mode === 'classic' && room.phase === 'play' && me.ent) {   // миттєво сховатися в стіну на 3 секунди
      if (me.ent.hidden) reveal(room, me.ent);
      else if (room.cool <= 0) { me.ent.hidden = true; me.ent.hide = 3; room.fx.push([...pos(me.ent), 6]); }
    }
    else if (m.t === 'banana' && room?.mode === 'classic' && room.phase === 'play' && room.bananas > 0 && me.ent) { room.bananas--; room.peels.push(at(me.ent)); }
    else if (m.t === 'pause' && room?.mode === 'classic') room.paused = !!m.on;
    else if (m.t === 'leave') leave();
  });
  ws.on('close', leave);
  ws.on('error', () => {});
}
module.exports = { connection };
