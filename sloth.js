// Ніндзя-лінивець: кімнати та вся логіка гри на сервері
const W = 19, H = 21, DT = 1 / 30;
const DIRS = [[0, -1], [1, 0], [0, 1], [-1, 0]];
const HOME = [[9, 9], [7, 9], [11, 9]], START = [[9, 15], [1, 9], [17, 9], [9, 3]];
const CORNERS = [[1, 1], [17, 1], [1, 19], [17, 19]];
const BOT_NAMES = ['Соня', 'Мокко', 'Банзай', 'Ківі', 'Тофу', 'Борщик'];
const rooms = new Map();
const pick = a => a[Math.random() * a.length | 0];

function maze() {
  const m = Array.from({ length: H }, () => Array(W).fill(1));
  const open = (x, y) => { m[y][x] = 0; m[y][W - 1 - x] = 0; };      // дзеркально, щоб було чесно
  const seen = new Set(['1,1']), stack = [[1, 1]];
  open(1, 1);
  while (stack.length) {
    const [x, y] = stack[stack.length - 1];
    const next = DIRS.map(([a, b]) => [x + a * 2, y + b * 2]).filter(([a, b]) => a >= 1 && a <= 9 && b >= 1 && b <= H - 2 && !seen.has(a + ',' + b));
    if (!next.length) { stack.pop(); continue; }
    const [a, b] = pick(next);
    seen.add(a + ',' + b); open((x + a) / 2, (y + b) / 2); open(a, b); stack.push([a, b]);
  }
  for (let y = 1; y < H - 1; y += 2) for (let x = 1; x <= 9; x += 2) {       // без тупиків: інакше не втекти
    let ways = DIRS.filter(([a, b]) => m[y + b][x + a] === 0).length;
    while (ways < 2) {
      const [a, b] = pick(DIRS.filter(([a, b]) => m[y + b][x + a] && x + a * 2 > 0 && x + a * 2 < W && y + b * 2 > 0 && y + b * 2 < H));
      open(x + a, y + b); ways++;
    }
  }
  for (let x = 6; x <= 12; x++) m[9][x] = 0;                                  // двір сторожів
  return m;
}
const free = (r, x, y) => y >= 0 && y < H && x >= 0 && x < W && !r.maze[y][x];

function entity(r, kind, n, human) {
  const [cx, cy] = kind ? HOME[n % 3] : START[n];
  return { id: r.ids++, kind, n, human, color: kind ? n % 3 : n, name: human ? human.name : BOT_NAMES[(r.ids - 1) % BOT_NAMES.length],
    cx, cy, p: 0, dir: -1, want: -1, power: 0, out: 0, pts: 0 };
}
const place = e => { [e.cx, e.cy] = e.kind ? HOME[e.n % 3] : START[e.n]; e.p = 0; e.dir = e.want = -1; e.power = 0; };

function setup(r) {
  r.maze = maze(); r.items = Array(W * H).fill(' '); r.ids = 0; r.ents = [];
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    if (!r.maze[y][x] && !(y === 9 && x > 4 && x < 14)) r.items[y * W + x] = '.';
  }
  for (const [x, y] of CORNERS) r.items[y * W + x] = 'P';
  for (const [x, y] of START.slice(0, r.mode === 'race' ? 4 : 1)) r.items[y * W + x] = ' ';
  const h = r.humans;
  if (r.mode === 'race') {
    for (let i = 0; i < 4; i++) r.ents.push(entity(r, 0, i, h[i]));
    for (let i = 0; i < 2; i++) r.ents.push(entity(r, 1, i));
  } else {
    // у «Погоні» лінивцем стають по черзі
    const turn = r.mode === 'hunt' ? r.round % Math.max(2, h.length) : 0;
    r.ents.push(entity(r, 0, 0, h[turn]));
    const others = h.filter((_, i) => i !== turn);
    for (let i = 0; i < 3; i++) r.ents.push(entity(r, 1, i, others[i]));
  }
  for (const e of r.ents) if (e.human) e.human.ent = e;
  r.time = r.mode === 'classic' ? 0 : 90; r.lives = r.mode === 'hunt' ? 2 : r.lives;
  r.got = 0; r.goal = r.mode === 'hunt' ? 80 : r.items.filter(c => c === '.').length;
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
    const prey = r.ents.filter(o => !o.kind && !o.out);
    if (!prey.length) return pick(opts);
    const far = bfs(r, at(e));
    const t = prey.reduce((a, o) => far[at(o)] < far[at(a)] ? o : a);
    if (t.power > 0) { const d = bfs(r, at(t)); return best(w => -d[next(w)]); }
    if (Math.random() < (r.mode === 'classic' ? Math.max(0.08, 0.34 - r.level * 0.05) : 0.12)) return pick(opts);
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
  if (e.p > 0 && e.want === (e.dir + 2) % 4) { e.cx += DIRS[e.dir][0]; e.cy += DIRS[e.dir][1]; e.p = 1 - e.p; e.dir = e.want; }   // розворот будь-коли
  // трохи запізнився з поворотом: якщо щойно проминув розвилку, все одно повертаємо
  if (e.human && e.p > 0 && e.p < 0.4 && e.want >= 0 && e.want % 2 !== e.dir % 2 && free(r, e.cx + DIRS[e.want][0], e.cy + DIRS[e.want][1])) { e.p = 0; e.dir = e.want; }
  while (left > 1e-6) {
    if (e.p === 0) {
      if (!e.human) e.want = think(r, e);
      const can = d => d >= 0 && free(r, e.cx + DIRS[d][0], e.cy + DIRS[d][1]);
      if (can(e.want)) e.dir = e.want; else if (!can(e.dir)) { e.dir = -1; return; }
    }
    const step = Math.min(left, 1 - e.p);
    e.p += step; left -= step;
    if (e.p >= 1 - 1e-6) { e.p = 0; e.cx += DIRS[e.dir][0]; e.cy += DIRS[e.dir][1]; if (!e.kind) eat(r, e); }
  }
}
function eat(r, e) {
  const i = at(e), item = r.items[i];
  if (item === ' ') return;
  r.items[i] = ' '; r.ver++;
  if (item === '.') { e.pts += 10; r.got++; r.fx.push([e.cx, e.cy, 0]); }
  else { e.pts += 50; e.power = 7; r.fx.push([e.cx, e.cy, 1]); }
}
const pos = e => e.dir < 0 ? [e.cx, e.cy] : [e.cx + DIRS[e.dir][0] * e.p, e.cy + DIRS[e.dir][1] * e.p];
const touch = (a, b) => { const [x, y] = pos(a), [u, v] = pos(b); return Math.hypot(x - u, y - v) < 0.7; };

function finish(r, msg, over) {
  r.phase = over ? 'over' : 'end'; r.wait = 5; r.msg = msg;
  for (const e of r.ents) if (e.human) e.human.score += e.pts;
}

function tick(r) {
  if (r.phase === 'over') return;
  if (r.phase !== 'play') {
    if ((r.wait -= DT) > 0) return;
    if (r.phase === 'ready') r.phase = 'play';
    else { if (r.mode === 'classic') r.level++; r.round++; setup(r); }
    return;
  }
  if (r.mode !== 'classic') r.time -= DT;
  for (const e of r.ents) {
    if (e.out > 0) { if ((e.out -= DT) <= 0) { e.out = 0; place(e); } continue; }
    e.power = Math.max(0, e.power - DT);
    let speed = e.kind ? (r.mode === 'classic' ? Math.min(5, 3.7 + r.level * 0.2) : e.human ? 4.7 : 4.3) : 5.1;
    if (e.kind && r.ents.some(o => !o.kind && o.power > 0)) speed = 3;
    e.speed = speed;
    move(r, e, speed);
  }
  const sloths = r.ents.filter(e => !e.kind);
  for (const s of sloths) {
    for (const o of r.ents) {
      if (s.out || o.out || o === s || !touch(s, o)) continue;
      if (o.kind) {
        if (s.power > 0) { s.pts += 200; o.out = 3; r.fx.push([...pos(o), 2]); }
        else {
          r.fx.push([...pos(s), 3]);
          if (r.mode === 'race') { s.pts = Math.max(0, s.pts - 50); s.out = 2; }
          else {
            r.lives--;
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
  if (r.mode === 'classic' && !mango) { sloths[0].pts += 500; finish(r, 'Рівень пройдено!'); }
  else if (r.mode === 'hunt' && (r.got >= r.goal || !mango)) { sloths[0].pts += 500; finish(r, 'Лінивець наївся і переміг!'); }
  else if (r.mode === 'hunt' && r.time <= 0) { for (const e of r.ents) if (e.kind) e.pts += 100; finish(r, 'Час вийшов: перемогли сторожі'); }
  else if (r.mode === 'race' && (r.time <= 0 || !mango)) { const w = sloths.reduce((a, b) => b.pts > a.pts ? b : a); finish(r, 'Переміг ' + w.name + ': ' + w.pts); }
}

function snapshot(r) {
  const full = r.sent !== r.ver, fresh = r.sentMaze !== r.maze;
  const s = { t: 's', phase: r.phase, mode: r.mode, msg: r.msg, time: Math.max(0, Math.ceil(r.time)), level: r.level, lives: r.lives, got: r.got, goal: r.goal, people: r.humans.length, fx: r.fx,
    e: r.ents.map(e => [e.id, ...pos(e).map(v => Math.round(v * 100) / 100), e.dir, e.kind, e.color, e.out ? 2 : e.power > 0 ? 1 : 0, e.name, e.pts, e.speed || 0]),
    scared: r.ents.some(e => !e.kind && e.power > 0) };
  if (full) { s.items = r.items.join(''); r.sent = r.ver; }
  if (fresh) { s.maze = r.maze.flat().join(''); r.sentMaze = r.maze; }        // лабіринт лише раз на рівень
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
    } else if (m.t === 'd' && me?.ent && [0, 1, 2, 3].includes(m.d)) me.ent.want = m.d;
    else if (m.t === 'again' && room?.phase === 'over') { room.level = 1; room.lives = 3; me.score = 0; setup(room); }
    else if (m.t === 'leave') leave();
  });
  ws.on('close', leave);
  ws.on('error', () => {});
}
module.exports = { connection };
