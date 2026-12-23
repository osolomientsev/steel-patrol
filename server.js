// Tanks 2026: сервер. Вся логика игры здесь, телефоны только шлют кнопки и рисуют.
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { WebSocketServer } = require('ws');

const N = 26, T = 16, W = N * T;          // поле 26x26 плиток по 16 px
const SIZE = 28, BS = 6;                  // танк и пуля
const DT = 1 / 30;
const PROTO = 2;                 // версия обмена; менять вместе с PROTO в index.html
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
    this.mode = ['duel', 'solo', 'arena'].includes(mode) ? mode : 'coop';
    this.n = N;                  // сторона поля в плитках
    this.maxBonus = 3;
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
    const W = this.n * T;
    if (x < 0 || y < 0 || x + SIZE > W || y + SIZE > W) return true;
    for (let ty = Math.floor(y / T); ty <= Math.floor((y + SIZE - 0.01) / T); ty++)
      for (let tx = Math.floor(x / T); tx <= Math.floor((x + SIZE - 0.01) / T); tx++) {
        const v = this.map[ty * this.n + tx];
        if (v === BRICK || v === STEEL || v === WATER) return true;
      }
    if ((this.mode === 'coop' || this.mode === 'solo') && overlap(x, y, SIZE, SIZE, BASE.x, BASE.y, BASE.w, BASE.h)) return true;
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

  gun(t) { return { rapid: t.boost === 'rapid', double: t.boost === 'double', pierce: t.boost === 'pierce' }; }
  maxHp() { return HP; }

  shoot(t) {
    const g = this.gun(t);
    const max = g.double ? 4 : g.rapid ? 3 : 1;
    if (t.cd > 0 || this.bullets.filter(b => b.owner === t).length >= max) return;
    t.cd = t.p < 0 ? (this.hard ? 0.8 : 1.2) : g.rapid ? 0.12 : 0.35;
    const [dx, dy] = DIRS[t.d];
    const size = g.pierce ? 12 : BS;
    for (const side of g.double ? [-7, 7] : [0]) {
      this.bullets.push({ owner: t, p: t.p, d: t.d, size, v: g.rapid ? 340 : 250, pierce: g.pierce,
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
    if (this.bonuses.length >= this.maxBonus) return;
    const N = this.n, half = N / 2;
    for (let tries = 0; tries < 60; tries++) {
      const x = Math.floor(Math.random() * half) * 32, y = (1 + Math.floor(Math.random() * (half - 2))) * 32;
      const free = [0, 1, N, N + 1].every(o => [EMPTY, BUSH].includes(this.map[y / T * N + x / T + o]));
      if (!free || this.tanks.some(t => overlap(x, y, 32, 32, t.x, t.y, SIZE, SIZE))
        || this.bonuses.some(b => Math.abs(b.x - x) + Math.abs(b.y - y) < 160)) continue;   // не кучкуются
      const coop = this.mode === 'coop' || this.mode === 'solo';
      const life = coop && Math.random() < 0.1;
      const pool = coop ? BOOSTS : BOOSTS.filter(k => k !== 'fort');   // базы нет в дуэли и на арене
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
      const t = this.tanks.find(t => t.p >= 0 && !t.boss && overlap(t.x, t.y, SIZE, SIZE, b.x, b.y, 32, 32));
      if (t) {
        const p = this.players[t.p];
        if (b.type === 'life') p.lives++;
        else {                                       // новый буст заменяет старый; на лёгком уровне ещё и чинит танк
          if (this.fortOwner === t.p) this.endFort();
          t.boost = b.type; t.boostT = BOOST_TIME;
          if (!this.hard) t.hp = Math.max(t.hp, this.maxHp(t));
          if (b.type === 'fort') { this.fort = BOOST_TIME; this.fortOwner = t.p; this.setBaseWall(STEEL); }
        }
        if (this.mode === 'coop' || this.mode === 'solo') p.score += 500;
      }
      if (t || b.ttl <= 0) this.bonuses = this.bonuses.filter(o => o !== b);
    }
  }

  // true, если пуля во что-то попала
  hit(b) {
    const S = b.size, N = this.n, W = N * T;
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
      if ((this.mode === 'coop' || this.mode === 'solo') && b.p >= 0 && t.p >= 0) return true; // свои не ранят своих
      if (t.shield > 0) return true;
      if (!b.pierce) {                                              // бронебойный убивает сразу
        if (t.boost === 'armor') return true;                        // броня держит обычные пули
        if (--t.hp > 0) return true;
      } else if (t.boss && (t.hp -= 3) > 0) return true;             // босса одним выстрелом не снять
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
    if (this.mode === 'duel' || this.mode === 'arena') return;

    const alive = this.tanks.filter(t => t.p < 0).length;
    this.spawnTimer -= DT;
    if (this.enemiesLeft > 0 && alive < (this.hard ? 5 : 4) && this.spawnTimer <= 0) { this.spawnEnemy(); this.spawnTimer = 2; }

    if (this.players.every(p => !p || p.lives <= 0)) this.state = 'over';
    else if (this.enemiesLeft === 0 && !this.tanks.some(t => t.p < 0)) this.state = 'clear';
  }

  // номер предмета, чтобы телефон узнавал его в следующем кадре и двигал плавно
  id(o) { return o.id ||= (this.lastId = (this.lastId || 0) + 1); }

  // карту целиком шлём только при входе и новом уровне, дальше лишь изменившиеся клетки
  diffMap() {
    this.delta = null; this.sendAll = false;
    // раз в 5 секунд всё же шлём карту целиком: если телефон разошёлся с сервером, он догонит
    if (this.seq % 150 === 0) { this.sendAll = true; this.sentMap = this.map.slice(); return; }
    if (!this.mapDirty) return;
    if (this.sentMap?.length !== this.map.length) this.sendAll = true;
    else {
      const d = [];
      for (let i = 0; i < this.map.length; i++) if (this.map[i] !== this.sentMap[i]) d.push([i, this.map[i]]);
      if (d.length > 200) this.sendAll = true; else if (d.length) this.delta = d;
    }
    this.sentMap = this.map.slice();
  }

  addMap(s, full) {
    if (full || this.sendAll) s.map = this.map.join('');
    else if (this.delta) s.md = this.delta;
    return s;
  }

  snapshot(full) {
    const s = {
      t: 's', st: this.state, mode: this.mode, hard: this.hard, lv: this.level + 1, win: this.winner,
      on: this.players.map(p => !!(p && p.ws)),
      aw: this.players.map(p => !!p?.away),
      pl: this.players.map(p => p ? [p.lives ?? 3, p.score ?? 0] : null),
      left: this.enemiesLeft || 0, base: !!this.baseAlive,
      tk: this.tanks.map(t => [Math.round(t.x), Math.round(t.y), t.d, t.p, t.kind || 0, t.shield > 0 ? 1 : 0, t.carrier ? 1 : 0, t.hp, t.boost || 0, Math.ceil(t.boostT || 0), 0, this.id(t)]),
      bl: this.bullets.map(b => [Math.round(b.x), Math.round(b.y), b.size, this.id(b)]),
      fort: Math.ceil(this.fort || 0),
      bn: this.bonuses.map(b => [b.x, b.y, b.type]),
      fx: this.fx,
    };
    return this.addMap(s, full);
  }

  // Телефон подтверждает полученные кадры. Если он отстал, новые не шлём:
  // иначе они копятся в очереди по дороге и игра всё позже отвечает на кнопки.
  broadcast() {
    const n = this.seq = (this.seq || 0) + 1;
    this.diffMap();
    const cache = new Map();
    for (const [i, p] of this.players.entries()) {
      if (p?.ws?.readyState !== 1) continue;
      const behind = n - p.ack > 20 || p.ws.bufferedAmount > 4096;
      if (behind && n - p.last < 30) { p.lag = true; continue; }   // отставшему хватит кадра в секунду
      const full = !!p.lag, id = (this.perPlayer ? i : '') + ':' + full;
      if (!cache.has(id)) cache.set(id, JSON.stringify({ ...this.snapshot(full, i), n }));
      p.ws.send(cache.get(id));
      p.lag = false; p.last = n;
    }
    this.mapDirty = false;
    this.fx = [];
  }
}

// ---- арена: большое поле, каждый сам за себя ----
const ARENA_N = 52, ARENA_MAX = 12, BOSS_TIME = 30, BOSS_HP = 8, HUNT_AT = 3, VIEW = 416;

function buildArena() {
  const m = new Array(ARENA_N * ARENA_N).fill(EMPTY);
  [0, 1, 2, 0].forEach((level, q) => {                 // четыре обычные карты квадратом
    const part = buildMap(level, true);
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) m[(y + (q > 1) * N) * ARENA_N + x + (q % 2) * N] = part[y * N + x];
  });
  return m;
}

class Arena extends Room {
  constructor(code, mode, hard) {
    super(code, mode, hard);
    this.players = new Array(ARENA_MAX).fill(null);
    this.n = ARENA_N;
    this.maxBonus = 10;
    this.perPlayer = true;
  }

  start() {
    this.map = buildArena();
    this.mapDirty = true;
    this.tanks = []; this.bullets = []; this.fx = []; this.bonuses = [];
    this.bonusTimer = 4; this.repairTimer = 60;
    this.fort = 0; this.fortOwner = -1; this.baseAlive = false;
    this.mark = -1; this.boss = -1; this.bossT = 0;    // цель охоты и босс (номера игроков)
    this.state = 'play';
    for (let i = 0; i < 8; i++) this.dropBonus();
  }

  ready() { return this.players.some(p => p?.ws && !p.away); }

  // случайное свободное место, по возможности не под носом у чужого танка
  spawnPlayer(i) {
    this.tanks = this.tanks.filter(t => t.p !== i);
    const probe = { p: i, x: -99, y: -99 };
    let best = null;
    for (let tries = 0; tries < 300; tries++) {
      const x = Math.floor(Math.random() * ARENA_N / 2) * 32 + 2, y = Math.floor(Math.random() * ARENA_N / 2) * 32 + 2;
      if (this.blocked(probe, x, y)) continue;
      best = [x, y];
      if (this.tanks.every(t => Math.hypot(t.x - x, t.y - y) > 200)) break;
    }
    if (!best) return;
    const p = this.players[i];
    p.streak = 0; p.cam = best;
    this.tanks.push({ p: i, x: best[0], y: best[1], d: Math.floor(Math.random() * 4), shield: 2.5, cd: 0, speed: 92, hp: HP, boost: null, boostT: 0 });
  }

  // ники на арене не повторяются
  setName(i, raw) {
    const clean = Array.from(String(raw || '').replace(/[\p{C}]/gu, '').trim()).slice(0, 10).join('');
    let name = clean || 'Гравець ' + (i + 1);
    if (this.players.some((p, j) => j !== i && p?.name === name)) name += ' ' + (i + 1);
    this.players[i].name = name;
  }

  // серия убийств без гибели усиливает танк: 1 — прочность, 3 — скорострельность, 5 — две пули
  streak(t) { return this.players[t.p]?.streak || 0; }
  maxHp(t) { return t.boss ? BOSS_HP : HP + (this.streak(t) >= 1 ? 1 : 0); }
  gun(t) {
    const g = super.gun(t), s = this.streak(t);
    return { rapid: g.rapid || s >= 3 || !!t.boss, double: g.double || s >= 5 || !!t.boss, pierce: g.pierce };
  }

  crown(i) {
    const t = this.tanks.find(t => t.p === i);
    if (!t) return;
    this.boss = i; this.bossT = BOSS_TIME;
    t.boss = true; t.hp = BOSS_HP; t.boost = null;
  }

  dethrone() {
    const t = this.tanks.find(t => t.p === this.boss);
    if (t) { t.boss = false; t.hp = Math.min(t.hp, this.maxHp(t)); }
    this.boss = -1; this.bossT = 0;
  }

  // если босса нет, охота идёт на того, у кого самая длинная серия (не меньше HUNT_AT)
  pickMark() {
    if (this.boss >= 0) { this.mark = -1; return; }
    const alive = this.tanks.map(t => t.p);
    if (alive.includes(this.mark)) return;
    this.mark = alive.filter(i => this.players[i].streak >= HUNT_AT)
      .sort((a, b) => this.players[b].streak - this.players[a].streak)[0] ?? -1;
  }

  killTank(t, by) {
    this.tanks = this.tanks.filter(o => o !== t);
    this.boom(t.x + SIZE / 2, t.y + SIZE / 2, true);
    const victim = this.players[t.p], killer = this.players[by];
    const hunted = t.p === this.mark || t.p === this.boss;
    if (t.p === this.boss) this.dethrone();
    if (t.p === this.mark) this.mark = -1;
    if (victim) { victim.respawn = 2; victim.streak = 0; }
    if (killer && by !== t.p) {
      killer.score += 100;
      const k = this.tanks.find(o => o.p === by);
      if (k) {                                  // посмертная пуля серию не растит
        killer.streak = (killer.streak || 0) + 1;
        if (killer.streak === 1) k.hp++;
      }
      if (hunted) { killer.score += 500; if (this.boss >= 0) this.dethrone(); this.crown(by); }
    }
    this.pickMark();
  }

  // разбитые стены со временем восстанавливаются, но не под танками
  repair() {
    const fresh = buildArena();
    for (let i = 0; i < fresh.length; i++) {
      if (this.map[i] === fresh[i]) continue;
      const x = (i % ARENA_N) * T, y = Math.floor(i / ARENA_N) * T;
      if (!this.tanks.some(t => overlap(x, y, T, T, t.x, t.y, SIZE, SIZE))) this.map[i] = fresh[i];
    }
    this.mapDirty = true;
  }

  step() {
    if (!this.ready()) return;
    this.players.forEach((p, i) => {
      if (!p) return;
      const here = p.ws && !p.away;
      if (!here) {                               // ушёл или свернул игру: танк убираем
        this.tanks = this.tanks.filter(t => t.p !== i);
        p.respawn = 0;
        if (this.boss === i) { this.boss = -1; this.bossT = 0; }
        if (i > 0 && !p.ws && Date.now() - p.left > 60000) this.players[i] = null;
      } else if (!(p.respawn > 0) && !this.tanks.some(t => t.p === i)) this.spawnPlayer(i);
    });
    if (this.boss >= 0 && (this.bossT -= DT) <= 0) this.dethrone();
    if ((this.repairTimer -= DT) <= 0) { this.repair(); this.repairTimer = 60; }
    this.pickMark();
    super.step();
  }

  snapshot(full, i) {
    const me = this.players[i], own = this.tanks.find(t => t.p === i);
    if (own) me.cam = [Math.round(own.x), Math.round(own.y)];
    const max = ARENA_N * T - VIEW;
    const cam = (me?.cam || [0, 0]).map(v => Math.max(0, Math.min(max, v + SIZE / 2 - VIEW / 2)));
    // шлём только то, что рядом с экраном игрока
    const near = (x, y) => x > cam[0] - 64 && x < cam[0] + VIEW + 64 && y > cam[1] - 64 && y < cam[1] + VIEW + 64;
    const flag = t => t.p === this.boss ? 2 : t.p === this.mark ? 1 : 0;
    const s = {
      t: 's', st: this.state, mode: this.mode, hard: this.hard, cam,
      tk: this.tanks.filter(t => near(t.x, t.y)).map(t => [Math.round(t.x), Math.round(t.y), t.d, t.p, 0, t.shield > 0 ? 1 : 0, 0, t.hp, t.boost || 0, Math.ceil(t.boostT || 0), flag(t), this.id(t)]),
      bl: this.bullets.filter(b => near(b.x, b.y)).map(b => [Math.round(b.x), Math.round(b.y), b.size, this.id(b)]),
      bn: this.bonuses.filter(b => near(b.x, b.y)).map(b => [b.x, b.y, b.type]),
      fx: this.fx.filter(f => near(f[0], f[1])),
      mm: this.tanks.map(t => [Math.round(t.x), Math.round(t.y), t.p, flag(t)]),
      top: this.players.map((p, i) => p?.ws ? [i, p.score || 0] : null).filter(Boolean).sort((a, b) => b[1] - a[1]),
      nm: this.players.map(p => p?.name || ''),
      mark: this.mark, boss: this.boss, bossT: Math.ceil(this.bossT), fort: 0,
      dead: !own,
    };
    return this.addMap(s, full);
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

const wss = new WebSocketServer({
  server, maxPayload: 1024,
  // сжатие: соседние кадры почти одинаковые, трафик падает примерно в 10 раз
  perMessageDeflate: { zlibDeflateOptions: { level: 3, memLevel: 6 }, serverMaxWindowBits: 13, threshold: 128, concurrencyLimit: 10 },
});
wss.on('connection', ws => {
  let room = null, slot = -1;
  ws.alive = true;
  ws.on('pong', () => (ws.alive = true));
  const send = o => ws.readyState === 1 && ws.send(JSON.stringify(o));
  const leave = () => {
    const p = room?.players[slot];
    if (p && p.ws === ws) { p.ws = null; p.dir = -1; p.fire = false; p.left = Date.now(); }
  };
  const sit = (r, i, token, name) => {
    leave();
    room = r; slot = i;
    const old = r.players[i];
    const p = old || { token: null, lives: 3, score: 0, respawn: 0 };
    if (!p.token || p.token !== token) p.token = crypto.randomUUID(); // новое место или освобождённое
    if (old?.ws && old.ws !== ws) old.ws.close();
    Object.assign(p, { ws, ack: r.seq || 0, last: r.seq || 0, lag: false, away: false, dir: -1, fire: false, tap: false });
    r.players[i] = p;
    if (r.setName && (name || !p.name)) r.setName(i, name);
    send({ t: 'joined', code: r.code, you: i, token: p.token, key: i === 0 ? r.key : null });
    if (r.state === 'wait' && r.ready()) r.start(0);
    send(r.snapshot(true, i));
  };

  ws.on('message', raw => {
    let m;
    try { m = JSON.parse(raw); } catch { return; }
    if (!m || typeof m !== 'object') return;
    // открытая со старых пор страница не понимает новых сообщений: просим обновить
    if ((m.t === 'create' || m.t === 'join') && m.v !== PROTO) return send({ t: 'error', msg: 'Гру оновлено. Оновіть сторінку', reload: true });
    if (m.t === 'create') {
      if (rooms.size >= 500) return send({ t: 'error', msg: 'Сервер зайнятий, спробуйте пізніше' });
      const r = m.mode === 'arena' ? new Arena(newCode(), m.mode, m.hard) : new Room(newCode(), m.mode, m.hard);
      rooms.set(r.code, r);
      sit(r, 0, null, m.name);
    } else if (m.t === 'join') {
      const r = rooms.get(String(m.code || '').toUpperCase());
      if (!r) return send({ t: 'error', msg: 'Кімнату не знайдено' });
      // вернуться можно по своему токену, новому игроку нужен секрет из приглашения
      let i = r.players.findIndex(p => p?.token && p.token === m.token);
      if (i < 0) {
        if (m.key !== r.key) return send({ t: 'error', msg: 'Запрошення недійсне' });
        if (r.mode === 'solo') return send({ t: 'error', msg: 'Це гра для одного' });
        i = r.players.findIndex(p => !p || !p.token);
        if (i < 0) return send({ t: 'error', msg: r.mode === 'arena' ? 'Арена заповнена' : 'У кімнаті вже двоє' });
      }
      sit(r, i, m.token, m.name);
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
