// Tanks 2026: сервер. Вся логика игры здесь, телефоны только шлют кнопки и рисуют.
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { WebSocketServer } = require('ws');

const N = 26, T = 16, W = N * T;          // поле 26x26 плиток по 16 px
const SIZE = 28, BS = 6;                  // танк и пуля
const DT = 1 / 30;
const EMPTY = 0, BRICK = 1, STEEL = 2, WATER = 3, BUSH = 4;
const DIRS = [[0, -1], [1, 0], [0, 1], [-1, 0]]; // вверх, вправо, вниз, влево
const BASE = { x: 12 * T, y: 24 * T, w: 32, h: 32 };
const SPAWN_P = [[8 * T, 24 * T], [16 * T, 24 * T]];
const SPAWN_E = [[0, 0], [12 * T, 0], [24 * T, 0]];
const SPAWN_DUEL = [[12 * T, 24 * T], [12 * T, 0]];
const HP = 3;                    // здоровье игрока
const BOOST_TIME = 30;           // секунд действует буст, одновременно только один
const BOOSTS = ['armor', 'double', 'rapid', 'pierce', 'fort'];   // fort = броня на базу
const BASE_WALL = [...[11, 12, 13, 14].map(x => 23 * N + x), ...[24, 25].flatMap(y => [y * N + 11, y * N + 14])];

// Свои карты: 13x13, каждая буква = блок 2x2. b кирпич, s сталь, w вода, g кусты
const MAPS = [
  ['.............',
   '.bb..b.b..bb.',
   '.b...b.b...b.',
   '...gg...gg...',
   'bb.gg.s.gg.bb',
   '.....bbb.....',
   '.ww.......ww.',
   '.....bbb.....',
   's.b.......b.s',
   '..b.bb.bb.b..',
   '.gg.b...b.gg.',
   '.b.........b.',
   '.............'],
  ['.............',
   '.s.bbbbbbb.s.',
   '......g......',
   'wwww.ggg.wwww',
   '.....bgb.....',
   '.bb.......bb.',
   '.b..ss.ss..b.',
   '.b.........b.',
   '...wwb.bww...',
   'gg...b.b...gg',
   'bb.b.....b.bb',
   '...b.....b...',
   '.............'],
  ['.............',
   '.b.b.s.s.b.b.',
   '.b.b.....b.b.',
   '...bbb.bbb...',
   'gs.........sg',
   'gg.ww.b.ww.gg',
   '....w.s.w....',
   '.bb.......bb.',
   '....gbbbg....',
   's.b.g...g.b.s',
   '..b.......b..',
   '.bb..b.b..bb.',
   '.............'],
];

function buildMap(level, duel) {
  const rows = MAPS[level % MAPS.length];
  const m = new Array(N * N).fill(EMPTY);
  const code = { b: BRICK, s: STEEL, w: WATER, g: BUSH };
  for (let y = 0; y < 13; y++) for (let x = 0; x < 13; x++) {
    const v = code[rows[y][x]] || EMPTY;
    for (const [dx, dy] of [[0, 0], [1, 0], [0, 1], [1, 1]]) m[(y * 2 + dy) * N + x * 2 + dx] = v;
  }
  const clear = (px, py) => {
    for (let y = py / T; y < py / T + 2; y++) for (let x = px / T; x < px / T + 2; x++) m[y * N + x] = EMPTY;
  };
  (duel ? SPAWN_DUEL : [...SPAWN_P, ...SPAWN_E]).forEach(([x, y]) => clear(x, y));
  if (!duel) {
    clear(BASE.x, BASE.y);
    // кирпичная стенка вокруг базы
    for (let x = 11; x <= 14; x++) m[23 * N + x] = BRICK;
    for (let y = 24; y <= 25; y++) { m[y * N + 11] = BRICK; m[y * N + 14] = BRICK; }
  }
  return m;
}

const overlap = (ax, ay, aw, ah, bx, by, bw, bh) => ax < bx + bw && ax + aw > bx && ay < by + bh && ay + ah > by;

class Room {
  constructor(code, mode, hard) {
    this.hard = hard === true;   // складний: буст не чинить танк, бусти рідші, вороги сильніші
    this.code = code;
    this.key = crypto.randomBytes(16).toString('hex'); // секрет из ссылки-приглашения
    this.mode = mode === 'duel' || mode === 'solo' ? mode : 'coop';
    this.players = [null, null];
    this.state = 'wait';
    this.level = 0;
    this.map = buildMap(0, this.mode === 'duel');
    this.mapDirty = true;
    this.tanks = []; this.bullets = []; this.fx = [];
    this.bonuses = [];
    this.emptySince = Date.now();
  }

  start(level = 0) {
    const duel = this.mode === 'duel';
    this.level = level;
    this.map = buildMap(level, duel);
    this.mapDirty = true;
    this.bullets = []; this.fx = []; this.tanks = [];
    this.bonuses = [];
    this.bonusTimer = 8;
    this.fort = 0; this.fortOwner = -1;
    this.baseAlive = !duel;
    this.enemiesLeft = duel ? 0 : 12 + level * 3;
    this.spawnTimer = 1;
    this.spawnCount = 0;
    this.winner = null;
    this.state = 'play';
    for (let i = 0; i < 3; i++) this.dropBonus();   // сразу три буста в случайных местах
    this.players.forEach((p, i) => {
      if (!p) return;
      if (level === 0) { p.lives = 3; p.score = 0; }
      p.respawn = 0;
      this.spawnPlayer(i);
    });
  }

  // в одиночной игре хватает одного игрока, в остальных режимах нужны оба
  ready() {
    const need = this.mode === 'solo' ? this.players.slice(0, 1) : this.players;
    return need.every(p => p?.ws && !p.away);
  }

  spawnPlayer(i) {
    const [x, y] = (this.mode === 'duel' ? SPAWN_DUEL : SPAWN_P)[i];
    this.tanks = this.tanks.filter(t => t.p !== i);
    this.tanks.push({ p: i, x: x + 2, y: y + 2, d: this.mode === 'duel' && i === 1 ? 2 : 0, shield: 2.5, cd: 0, speed: 92, hp: HP, boost: null, boostT: 0 });
  }

  spawnEnemy() {
    const [x, y] = SPAWN_E[this.spawnCount % 3];
    if (this.tanks.some(t => overlap(x + 2, y + 2, SIZE, SIZE, t.x, t.y, SIZE, SIZE))) return;
    const n = this.spawnCount++;
    this.enemiesLeft--;
    const kind = n % 6 === 5 ? 2 : n % 4 === 2 ? 1 : 0;   // 0 обычный, 1 быстрый, 2 тяжёлый
    this.tanks.push({ p: -1, kind, hp: kind === 2 ? 3 : 2, x: x + 2, y: y + 2, d: 2, shield: 0, cd: 1,
      speed: [52, 88, 40][kind] * (this.hard ? 1.25 : 1), turn: 1, carrier: n % 4 === 3 });
  }

  blocked(t, x, y) {
    if (x < 0 || y < 0 || x + SIZE > W || y + SIZE > W) return true;
    for (let ty = Math.floor(y / T); ty <= Math.floor((y + SIZE - 0.01) / T); ty++)
      for (let tx = Math.floor(x / T); tx <= Math.floor((x + SIZE - 0.01) / T); tx++) {
        const v = this.map[ty * N + tx];
        if (v === BRICK || v === STEEL || v === WATER) return true;
      }
    if (this.mode !== 'duel' && overlap(x, y, SIZE, SIZE, BASE.x, BASE.y, BASE.w, BASE.h)) return true;
    return this.tanks.some(o => o !== t && overlap(x, y, SIZE, SIZE, o.x, o.y, SIZE, SIZE)
      && !overlap(t.x, t.y, SIZE, SIZE, o.x, o.y, SIZE, SIZE)); // уже слипшиеся могут разъехаться
  }

  move(t, d, dist) {
    if (d !== t.d) {
      // при повороте притягиваемся к сетке, чтобы легко заезжать в проходы
      if ((d & 1) !== (t.d & 1)) {
        const axis = d & 1 ? 'y' : 'x';
        const snapped = Math.round((t[axis] - 2) / 8) * 8 + 2;
        const nx = axis === 'x' ? snapped : t.x, ny = axis === 'y' ? snapped : t.y;
        if (!this.blocked(t, nx, ny)) { t.x = nx; t.y = ny; }
      }
      t.d = d;
    }
    const nx = t.x + DIRS[d][0] * dist, ny = t.y + DIRS[d][1] * dist;
    if (this.blocked(t, nx, ny)) return false;
    t.x = nx; t.y = ny;
    return true;
  }

  shoot(t) {
    const boost = t.boost;
    const max = boost === 'double' ? 4 : boost === 'rapid' ? 3 : 1;
    if (t.cd > 0 || this.bullets.filter(b => b.owner === t).length >= max) return;
    t.cd = t.p < 0 ? (this.hard ? 0.8 : 1.2) : boost === 'rapid' ? 0.12 : 0.35;
    const [dx, dy] = DIRS[t.d];
    const size = boost === 'pierce' ? 12 : BS;
    for (const side of boost === 'double' ? [-7, 7] : [0]) {
      this.bullets.push({ owner: t, p: t.p, d: t.d, size, v: boost === 'rapid' ? 340 : 250, pierce: boost === 'pierce',
        x: t.x + SIZE / 2 - size / 2 + dx * SIZE / 2 + Math.abs(dy) * side,
        y: t.y + SIZE / 2 - size / 2 + dy * SIZE / 2 + Math.abs(dx) * side });
    }
  }

  boom(x, y, big) { this.fx.push([Math.round(x), Math.round(y), big ? 1 : 0]); }

  killTank(t, byPlayer) {
    this.tanks = this.tanks.filter(o => o !== t);
    this.boom(t.x + SIZE / 2, t.y + SIZE / 2, true);
    if (t.p >= 0) {
      const p = this.players[t.p];
      if (this.mode === 'duel') {
        const other = this.players[1 - t.p];
        other.score++;
        if (--p.lives > 0) p.respawn = 1.5;          // 3 жизни: кончились, победил другой
        else { this.state = 'over'; this.winner = 1 - t.p; }
      } else if (--p.lives > 0) p.respawn = 1.5;
    } else {
      if (byPlayer >= 0) this.players[byPlayer].score += [100, 200, 300][t.kind] * (this.hard ? 2 : 1);
      if (t.carrier) this.dropBonus();
    }
  }

  // бонус появляется на свободном месте, не больше трёх на карте
  dropBonus() {
    if (this.bonuses.length >= 3) return;
    for (let tries = 0; tries < 60; tries++) {
      const x = Math.floor(Math.random() * 13) * 32, y = (1 + Math.floor(Math.random() * 11)) * 32;
      const free = [0, 1, N, N + 1].every(o => [EMPTY, BUSH].includes(this.map[y / T * N + x / T + o]));
      if (!free || this.tanks.some(t => overlap(x, y, 32, 32, t.x, t.y, SIZE, SIZE))
        || this.bonuses.some(b => Math.abs(b.x - x) + Math.abs(b.y - y) < 160)) continue;   // не кучкуются
      const life = this.mode !== 'duel' && Math.random() < 0.1;
      const pool = this.mode === 'duel' ? BOOSTS.filter(k => k !== 'fort') : BOOSTS;   // в дуэли базы нет
      this.bonuses.push({ type: life ? 'life' : pool[Math.floor(Math.random() * pool.length)], x, y, ttl: 20 });
      return;
    }
  }

  // стенка вокруг базы; клетки под танками не трогаем, чтобы никого не замуровать
  setBaseWall(v) {
    for (const i of BASE_WALL) {
      const x = (i % N) * T, y = Math.floor(i / N) * T;
      if (!this.tanks.some(t => overlap(x, y, T, T, t.x, t.y, SIZE, SIZE))) this.map[i] = v;
    }
    this.mapDirty = true;
  }

  endFort() {
    if (this.fortOwner < 0) return;
    this.fort = 0; this.fortOwner = -1;
    this.setBaseWall(BRICK);                          // стенка возвращается целой
  }

  updateBonuses() {
    if (this.fort > 0 && (this.fort -= DT) <= 0) this.endFort();
    if ((this.bonusTimer -= DT) <= 0) { this.dropBonus(); this.bonusTimer = this.hard ? 14 : 8; }
    for (const b of [...this.bonuses]) {
      b.ttl -= DT;
      const t = this.tanks.find(t => t.p >= 0 && overlap(t.x, t.y, SIZE, SIZE, b.x, b.y, 32, 32));
      if (t) {
        const p = this.players[t.p];
        if (b.type === 'life') p.lives++;
        else {                                       // новый буст заменяет старый; на лёгком уровне ещё и чинит танк
          if (this.fortOwner === t.p) this.endFort();
          t.boost = b.type; t.boostT = BOOST_TIME;
          if (!this.hard) t.hp = HP;
          if (b.type === 'fort') { this.fort = BOOST_TIME; this.fortOwner = t.p; this.setBaseWall(STEEL); }
        }
        if (this.mode !== 'duel') p.score += 500;
      }
      if (t || b.ttl <= 0) this.bonuses = this.bonuses.filter(o => o !== b);
    }
  }

  // true, если пуля во что-то попала
  hit(b) {
    const S = b.size;
    if (b.x < 0 || b.y < 0 || b.x + S > W || b.y + S > W) return true;
    // взрыв шириной в танк, чтобы одним выстрелом пробивать проезд в половину блока
    const side = b.d & 1, cx = b.x + S / 2, cy = b.y + S / 2;
    let solid = false;
    if (this.fort > 0 && overlap(b.x, b.y, S, S, BASE.x - T, BASE.y - T, BASE.w + 2 * T, BASE.h + T)) return true; // база под бронёй
    const at = (x, y) => (x >= 0 && y >= 0 && x < W && y < W) ? Math.floor(y / T) * N + Math.floor(x / T) : -1;
    const cells = [-10, 0, 10].map(o => at(cx + (side ? 0 : o), cy + (side ? o : 0)));
    const core = at(cx, cy);
    if (core >= 0 && (this.map[core] === BRICK || this.map[core] === STEEL)) {
      solid = true;
      for (const i of cells) if (i >= 0 && (this.map[i] === BRICK || (b.pierce && this.map[i] === STEEL))) {
        this.map[i] = EMPTY; this.mapDirty = true;
      }
    }
    if (solid) return true;
    if (this.baseAlive && overlap(b.x, b.y, S, S, BASE.x, BASE.y, BASE.w, BASE.h)) {
      this.baseAlive = false; this.state = 'over'; this.boom(BASE.x + 16, BASE.y + 16, true);
      return true;
    }
    for (const t of this.tanks) {
      if (t === b.owner || !overlap(b.x, b.y, S, S, t.x, t.y, SIZE, SIZE)) continue;
      if (b.p < 0 && t.p < 0) continue;                              // враги друг друга не бьют
      if (this.mode !== 'duel' && b.p >= 0 && t.p >= 0) return true; // свои не ранят своих
      if (t.shield > 0) return true;
      if (!b.pierce) {                                              // бронебойный убивает сразу
        if (t.boost === 'armor') return true;                        // броня держит обычные пули
        if (--t.hp > 0) return true;
      }
      this.killTank(t, b.p);
      return true;
    }
    return false;
  }

  step() {
    if (this.state !== 'play') return;
    if (!this.ready()) return; // пауза, пока не все в игре

    this.players.forEach((p, i) => {
      if (p?.respawn > 0 && (p.respawn -= DT) <= 0) this.spawnPlayer(i);
    });

    for (const t of [...this.tanks]) {
      t.cd -= DT; t.shield = Math.max(0, t.shield - DT);
      if (t.boost && (t.boostT -= DT) <= 0) t.boost = null;
      if (t.p >= 0) {
        const p = this.players[t.p];
        if (p.dir >= 0) this.move(t, p.dir, t.speed * DT);
        if (p.fire || p.tap) this.shoot(t);
        p.tap = false;
      } else {
        t.turn -= DT;
        const ok = this.move(t, t.d, t.speed * DT);
        if (!ok || t.turn <= 0) {
          t.turn = 0.5 + Math.random() * 2;
          const r = Math.random();
          const d = r < 0.35 ? 2 : r < 0.55 ? (t.x < BASE.x ? 1 : 3) : Math.floor(Math.random() * 4);
          this.move(t, d, 0);
        }
        if (Math.random() < (this.hard ? 0.05 : 0.025)) this.shoot(t);
      }
    }

    for (const b of [...this.bullets]) {
      for (let s = 0; s < 3; s++) {           // мелкими шагами, чтобы не пролетать стены
        b.x += DIRS[b.d][0] * b.v * DT / 3;
        b.y += DIRS[b.d][1] * b.v * DT / 3;
        const other = this.bullets.find(o => o !== b && (o.p >= 0) !== (b.p >= 0) && overlap(b.x, b.y, b.size, b.size, o.x, o.y, o.size, o.size));
        if (other) this.bullets = this.bullets.filter(o => o !== other);
        if (other || this.hit(b)) {
          this.boom(b.x + b.size / 2, b.y + b.size / 2, false);
          this.bullets = this.bullets.filter(o => o !== b);
          break;
        }
      }
      if (this.state !== 'play') return;
    }

    this.updateBonuses();
    if (this.mode === 'duel') return;

    const alive = this.tanks.filter(t => t.p < 0).length;
    this.spawnTimer -= DT;
    if (this.enemiesLeft > 0 && alive < (this.hard ? 5 : 4) && this.spawnTimer <= 0) { this.spawnEnemy(); this.spawnTimer = 2; }

    if (this.players.every(p => !p || p.lives <= 0)) this.state = 'over';
    else if (this.enemiesLeft === 0 && !this.tanks.some(t => t.p < 0)) this.state = 'clear';
  }

  snapshot(full) {
    const s = {
      t: 's', st: this.state, mode: this.mode, hard: this.hard, lv: this.level + 1, win: this.winner,
      on: this.players.map(p => !!(p && p.ws)),
      aw: this.players.map(p => !!p?.away),
      pl: this.players.map(p => p ? [p.lives ?? 3, p.score ?? 0] : null),
      left: this.enemiesLeft || 0, base: !!this.baseAlive,
      tk: this.tanks.map(t => [Math.round(t.x), Math.round(t.y), t.d, t.p, t.kind || 0, t.shield > 0 ? 1 : 0, t.carrier ? 1 : 0, t.hp, t.boost || 0, Math.ceil(t.boostT || 0)]),
      bl: this.bullets.map(b => [Math.round(b.x), Math.round(b.y), b.size]),
      fort: Math.ceil(this.fort || 0),
      bn: this.bonuses.map(b => [b.x, b.y, b.type]),
      fx: this.fx,
    };
    if (full || this.mapDirty) s.map = this.map.join('');
    return s;
  }

  // Телефон подтверждает полученные кадры. Если он отстал, новые не шлём:
  // иначе они копятся в очереди по дороге и игра всё позже отвечает на кнопки.
  broadcast() {
    const n = this.seq = (this.seq || 0) + 1;
    let msg, full;
    for (const p of this.players) {
      if (p?.ws?.readyState !== 1) continue;
      const behind = n - p.ack > 20 || p.ws.bufferedAmount > 4096;
      if (behind && n - p.last < 30) { p.lag = true; continue; }   // отставшему хватит кадра в секунду
      const data = p.lag ? (full ||= JSON.stringify({ ...this.snapshot(true), n })) : (msg ||= JSON.stringify({ ...this.snapshot(false), n }));
      p.ws.send(data);
      p.lag = false; p.last = n;
    }
    this.mapDirty = false;
    this.fx = [];
  }
}

const rooms = new Map();
const newCode = () => {
  const A = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
  let c;
  do c = Array.from({ length: 4 }, () => A[crypto.randomInt(A.length)]).join(''); while (rooms.has(c));
  return c;
};

const server = http.createServer((req, res) => {
  const url = req.url.split('?')[0];
  if (url === '/health') return res.end('ok');
  if (url !== '/' && url !== '/index.html') { res.writeHead(404); return res.end('Not found'); }
  res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-cache' });
  fs.createReadStream(path.join(__dirname, 'public', 'index.html')).pipe(res);
});

const wss = new WebSocketServer({ server, maxPayload: 1024 });
wss.on('connection', ws => {
  let room = null, slot = -1;
  ws.alive = true;
  ws.on('pong', () => (ws.alive = true));
  const send = o => ws.readyState === 1 && ws.send(JSON.stringify(o));
  const leave = () => {
    const p = room?.players[slot];
    if (p && p.ws === ws) { p.ws = null; p.dir = -1; p.fire = false; p.left = Date.now(); }
  };
  const sit = (r, i, token) => {
    leave();
    room = r; slot = i;
    const old = r.players[i];
    const p = old || { token: null, lives: 3, score: 0, respawn: 0 };
    if (!p.token || p.token !== token) p.token = crypto.randomUUID(); // новое место или освобождённое
    if (old?.ws && old.ws !== ws) old.ws.close();
    Object.assign(p, { ws, ack: r.seq || 0, last: r.seq || 0, lag: false, away: false, dir: -1, fire: false, tap: false });
    r.players[i] = p;
    send({ t: 'joined', code: r.code, you: i, token: p.token, key: i === 0 ? r.key : null });
    if (r.state === 'wait' && r.ready()) r.start(0);
    send(r.snapshot(true));
  };

  ws.on('message', raw => {
    let m;
    try { m = JSON.parse(raw); } catch { return; }
    if (!m || typeof m !== 'object') return;
    if (m.t === 'create') {
      if (rooms.size >= 500) return send({ t: 'error', msg: 'Сервер зайнятий, спробуйте пізніше' });
      const r = new Room(newCode(), m.mode, m.hard);
      rooms.set(r.code, r);
      sit(r, 0);
    } else if (m.t === 'join') {
      const r = rooms.get(String(m.code || '').toUpperCase());
      if (!r) return send({ t: 'error', msg: 'Кімнату не знайдено' });
      // вернуться можно по своему токену, новому игроку нужен секрет из приглашения
      let i = r.players.findIndex(p => p?.token && p.token === m.token);
      if (i < 0) {
        if (m.key !== r.key) return send({ t: 'error', msg: 'Запрошення недійсне' });
        if (r.mode === 'solo') return send({ t: 'error', msg: 'Це гра для одного' });
        i = r.players.findIndex(p => !p || !p.token);
        if (i < 0) return send({ t: 'error', msg: 'У кімнаті вже двоє' });
      }
      sit(r, i, m.token);
    } else if (m.t === 'ping') {
      send({ t: 'pong', at: m.at });
    } else if (room) {
      const p = room.players[slot];
      if (!p || p.ws !== ws) return;
      if (m.t === 'ack') {
        if (Number.isInteger(m.n)) p.ack = m.n;
      } else if (m.t === 'reinvite') {       // хозяин отзывает старое приглашение, если друг отвалился
        const friend = room.players[1];
        if (slot !== 0 || friend?.ws) return;
        room.key = crypto.randomBytes(16).toString('hex');
        if (friend) friend.token = null;
        send({ t: 'key', key: room.key });
      } else if (m.t === 'away') {      // свернули игру или пришёл звонок
        p.away = !!m.v;
        if (p.away) { p.dir = -1; p.fire = false; p.tap = false; }
      } else if (m.t === 'in') {
        p.dir = [0, 1, 2, 3].includes(m.d) ? m.d : -1;
        if (m.f && !p.fire) p.tap = true;   // короткое нажатие не теряется
        p.fire = !!m.f;
      } else if (m.t === 'next') {
        if (room.state === 'clear') room.start(room.level + 1);
        else if (room.state === 'over') room.start(0);
        room.mapDirty = true;
      }
    }
  });
  ws.on('close', leave);
  ws.on('error', () => {});
});

let frame = 0;
setInterval(() => {
  frame++;
  for (const [code, r] of rooms) {
    r.step();
    if (frame % 30 === 0) r.mapDirty = true;
    r.broadcast();
    if (r.players.some(p => p?.ws)) r.emptySince = Date.now();
    else if (Date.now() - r.emptySince > 10 * 60000) rooms.delete(code);
  }
}, 1000 * DT);
setInterval(() => wss.clients.forEach(ws => {
  if (!ws.alive) return ws.terminate();
  ws.alive = false; ws.ping();
}), 10000);

server.listen(process.env.PORT || 3000, () => console.log('Tanks 2026 на порту', server.address().port));
