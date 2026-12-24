// Drones 2026: сервер. Вся логика здесь, телефоны только шлют джойстик и рисуют.
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { WebSocketServer } = require('ws');

const T = 32, N = 26, W = N * T;          // город 26x26 кварталов по 32 px
const DT = 1 / 30;
const R = 11;                             // радиус дрона
const HUMAN_HP = 5, AIM_RANGE = 240;      // людям прочнее дрон и сам наводится на ближайшего
const MAX_DRONES = 10, BOTS = 6, HP = 3;
const SPEED = 130, BULLET_V = 330, BULLET_LIFE = 0.75;
const DRAIN_IDLE = 1.0, DRAIN_MOVE = 1.7, DRAIN_CARGO = 0.8, SHOT_COST = 1.5, CHARGE = 34;
const BOOST_TIME = 20, COLOR_COUNT = 12;
const BOTS_NAMES = ['Taras', 'Оля', 'maks_k', 'Shadow', 'Kotyk', 'Vlad', 'Саня', 'Ірка', 'Grom', 'Artem', 'Соня', 'Козак', 'Pasha', 'Kira', 'Nazar', 'Юрко'];
const rand = (a, b) => a + Math.random() * (b - a);
const pick = list => list[Math.floor(Math.random() * list.length)];

// --- карта с высоты: . земля, r дорога, h дома (на крыши возят посылки), t деревья, w вода,
//     B высотка (не пролететь и не прострелить), p провода (не пролететь, но пули проходят) ---
function buildMap() {
  let seed = 20261224;
  const rnd = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
  const m = new Array(N * N).fill('.');
  const set = (x, y, v) => { if (x >= 0 && y >= 0 && x < N && y < N) m[y * N + x] = v; };
  const scatter = (x0, y0, x1, y1, v, share) => { for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) if (rnd() < share) set(x, y, v); };
  scatter(0, 0, 11, 9, 'h', 0.3); scatter(0, 0, 11, 9, 't', 0.08);              // селище
  scatter(14, 1, 24, 9, 'h', 0.25);                                            // центр з висотками
  for (const [x, y] of [[15, 2], [18, 2], [23, 2], [16, 5], [22, 6], [19, 8], [24, 9], [15, 8]]) { set(x, y, 'B'); set(x, y + 1, 'B'); }
  set(17, 5, 'B'); set(21, 6, 'B');
  scatter(0, 15, 10, 25, 't', 0.45); scatter(0, 15, 10, 25, 'h', 0.05);        // парк і ліс
  scatter(15, 15, 25, 25, 'h', 0.14);                                          // промзона
  for (const [x, y] of [[16, 23], [24, 17], [15, 17]]) set(x, y, 'B');
  scatter(0, 0, 25, 25, 't', 0.03);
  for (let x = 0; x < N; x++) {                                                // річка
    const y = 12 + Math.round(Math.sin(x / 3.5) * 1.6);
    set(x, y, 'w'); set(x, y + 1, 'w');
  }
  for (let i = 0; i < N; i++) { set(i, 6, 'r'); set(i, 19, 'r'); set(12, i, 'r'); }   // дороги та мости
  for (let x = 14; x <= 20; x++) set(x, 17, 'p');                              // лінії проводів
  for (let x = 3; x <= 9; x++) set(x, 9, 'p');
  for (let y = 20; y <= 23; y++) set(21, y, 'p');
  return m;
}
const MAP = buildMap();
const WIND = [[0, 8 * T, W, 2 * T, 55, 0], [9 * T, 14 * T, 2 * T, 12 * T, 0, -50]];   // x, y, ширина, висота, поштовх
const JAM = [[20 * T, 4 * T, 110], [6 * T, 17 * T, 100]];                              // перешкоди: x, y, радіус
const CRANES = [[18 * T + 16, 21 * T + 16, 92, 0.7], [23 * T + 16, 14 * T + 16, 80, -0.9]]; // x, y, стріла, обертів (рад/с)
const PADS = [[4, 4], [20, 4], [4, 20], [20, 20]].map(([x, y]) => [x * T + 16, y * T + 16]);
for (const [px, py] of PADS) MAP[Math.floor(py / T) * N + Math.floor(px / T)] = '.';
for (const [px, py] of CRANES) MAP[Math.floor(py / T) * N + Math.floor(px / T)] = 'B';   // щогла крана
const OPEN = [];
for (let i = 0; i < N * N; i++) if (MAP[i] !== 'B' && MAP[i] !== 'p') OPEN.push([(i % N) * T + 16, Math.floor(i / N) * T + 16]);
const ROOFS = OPEN.filter(([x, y]) => MAP[Math.floor(y / T) * N + Math.floor(x / T)] === 'h');

const cellAt = (x, y) => (x < 0 || y < 0 || x >= W || y >= W) ? 'B' : MAP[Math.floor(y / T) * N + Math.floor(x / T)];
const tower = (x, y) => cellAt(x, y) === 'B';                      // зупиняє і дрони, і кулі
const solid = (x, y) => tower(x, y) || cellAt(x, y) === 'p';       // зупиняє дрони
const free = (x, y, r = R) => !solid(x - r, y - r) && !solid(x + r, y - r) && !solid(x - r, y + r) && !solid(x + r, y + r);
const dist = (ax, ay, bx, by) => Math.hypot(ax - bx, ay - by);

// путь для ботов по кварталам (поиск в ширину)
function findPath(fx, fy, tx, ty) {
  const cell = (x, y) => Math.floor(y / T) * N + Math.floor(x / T);
  const start = cell(fx, fy), goal = cell(tx, ty);
  const prev = new Int16Array(N * N).fill(-1); prev[start] = start;
  const q = [start];
  for (let h = 0; h < q.length && prev[goal] < 0; h++) {
    const c = q[h], x = c % N, y = (c - x) / N;
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const nx = x + dx, ny = y + dy, n = ny * N + nx;
      if (nx < 0 || ny < 0 || nx >= N || ny >= N || prev[n] >= 0 || MAP[n] === 'B' || MAP[n] === 'p') continue;
      prev[n] = c; q.push(n);
    }
  }
  const out = [];
  if (prev[goal] < 0) return out;
  for (let c = goal; c !== start; c = prev[c]) out.push([(c % N) * T + 16, Math.floor(c / N) * T + 16]);
  return out.reverse();
}

class Room {
  constructor(code) {
    this.code = code;
    this.open = code === 'MAIN';
    this.key = crypto.randomBytes(16).toString('hex');
    this.players = new Array(MAX_DRONES).fill(null);
    this.watchers = new Set();
    this.bullets = []; this.cargo = []; this.bonuses = []; this.fx = [];
    this.cargoT = 0; this.bonusT = 3;
    this.emptySince = Date.now();
  }

  humans() { return this.players.filter(p => p && !p.bot && p.ws && !p.away).length; }

  spot(list, away = 160) {
    let s = pick(list);
    for (let k = 0; k < 30; k++) {
      if (this.players.every(p => !p?.d || dist(p.d.x, p.d.y, s[0], s[1]) > away)) break;
      s = pick(list);
    }
    return s;
  }

  spawn(p) {
    const [x, y] = this.spot(OPEN, 220);
    p.d = { x, y, vx: 0, vy: 0, a: -Math.PI / 2, hp: p.bot ? HP : HUMAN_HP, bat: 100, cd: 0, shield: p.bot ? 2.5 : 4, boost: null, boostT: 0, cargo: null };
    p.cam = [x, y];
  }

  setName(i, raw) {
    let name = Array.from(String(raw || '').replace(/\p{C}/gu, '').trim()).slice(0, 10).join('') || 'Пілот ' + (i + 1);
    if (this.players.some((p, j) => j !== i && p?.name === name)) name += ' ' + (i + 1);
    this.players[i].name = name;
  }

  freeColor(want, self) {
    const used = new Set(this.players.filter((p, j) => p && j !== self).map(p => p.color));
    let c = Number.isInteger(want) && want >= 0 && want < COLOR_COUNT ? want : Math.floor(Math.random() * COLOR_COUNT);
    for (let k = 0; k < COLOR_COUNT && used.has(c); k++) c = (c + 1) % COLOR_COUNT;
    return c;
  }

  addBot() {
    const i = this.players.findIndex(p => !p);
    if (i < 0) return;
    const used = this.players.map(p => p?.name);
    this.players[i] = { bot: true, name: pick(BOTS_NAMES.filter(n => !used.includes(n))), color: this.freeColor(undefined, i), score: 0, kills: 0, deaths: 0, sent: 0, respawn: 0, jx: 0, jy: 0, fire: false, ai: { plan: 0, path: [], skill: rand(0.4, 0.9), see: 0 } };
  }

  // боты добирают комнату до BOTS участников и уступают места людям
  balance() {
    const people = this.players.filter(p => p && !p.bot).length;
    const want = Math.max(0, BOTS - people);
    const bots = this.players.map((p, i) => p?.bot ? i : -1).filter(i => i >= 0);
    if (bots.length < want) this.addBot();
    else if (bots.length > want) this.remove(bots[bots.length - 1]);
  }

  remove(i) {
    const p = this.players[i];
    if (p?.d?.cargo) this.drop(p.d);
    this.players[i] = null;
    this.bullets = this.bullets.filter(b => b.p !== i);
  }

  drop(d) {
    const c = d.cargo; d.cargo = null;
    c.x = d.x; c.y = d.y; c.held = false; c.ttl = 25; c.wait = 0.5;
  }

  kill(i, by) {
    const p = this.players[i], d = p.d;
    if (d.cargo) this.drop(d);
    this.fx.push([Math.round(d.x), Math.round(d.y), 1]);
    p.d = null; p.respawn = 2.5; p.deaths++;
    const k = by !== i && this.players[by];
    if (k) { k.score += 100; k.kills++; }
  }

  shoot(i) {
    const p = this.players[i], d = p.d;
    if (d.cd > 0 || d.cargo) return;              // с грузом не стреляют
    d.cd = (d.boost === 'rapid' ? 0.16 : 0.3) * (p.bot ? 2.4 : 1);      // боты стреляют заметно реже
    // человеку достаточно жать «вогонь»: пуля летит в ближайшего видимого противника
    let a = d.a, best = AIM_RANGE;
    if (!p.bot) for (const o of this.players) {
      if (!o?.d || o === p) continue;
      const far = dist(d.x, d.y, o.d.x, o.d.y);
      if (far < best && [0.25, 0.5, 0.75].every(k => !tower(d.x + (o.d.x - d.x) * k, d.y + (o.d.y - d.y) * k))) { best = far; a = Math.atan2(o.d.y - d.y, o.d.x - d.x); }
    }
    d.a = a;
    d.bat -= SHOT_COST;
    this.bullets.push({ id: this.nextId(), p: i, x: d.x + Math.cos(a) * 14, y: d.y + Math.sin(a) * 14, vx: Math.cos(a) * BULLET_V, vy: Math.sin(a) * BULLET_V, ttl: BULLET_LIFE });
  }

  nextId() { return this.lastId = (this.lastId || 0) + 1; }

  think(i) {
    const p = this.players[i], a = p.ai, d = p.d;
    p.fire = false; p.jx = 0; p.jy = 0;
    if (!d) return;
    const near = (list, x, y) => list.slice().sort((m, n) => dist(d.x, d.y, x(m), y(m)) - dist(d.x, d.y, x(n), y(n)))[0];
    const enemies = this.players.filter(o => o && o !== p && o.d);
    const enemy = near(enemies, o => o.d.x, o => o.d.y);
    const carrier = enemies.find(o => o.d.cargo && dist(d.x, d.y, o.d.x, o.d.y) < 320);

    if ((a.plan -= DT) <= 0) {
      a.plan = rand(0.3, 0.6);
      let goal;
      const battery = this.bonuses.find(b => b.type === 'battery' && dist(d.x, d.y, b.x, b.y) < 200);
      if (d.bat < 35 || (a.charging && d.bat < 85)) {
        a.charging = true;
        const pad = battery || { x: near(PADS, q => q[0], q => q[1])[0], y: near(PADS, q => q[0], q => q[1])[1] };
        goal = [pad.x, pad.y];
      } else {
        a.charging = false;
        const box = near(this.cargo.filter(c => !c.held), c => c.x, c => c.y);
        if (d.cargo) goal = [d.cargo.tx, d.cargo.ty];
        else if (carrier) goal = [carrier.d.x, carrier.d.y];
        else if (box) goal = [box.x, box.y];
        else if (enemy) goal = [enemy.d.x, enemy.d.y];
      }
      a.goal = goal;
      a.path = goal ? findPath(d.x, d.y, goal[0], goal[1]) : [];
    }
    while (a.path.length && dist(d.x, d.y, a.path[0][0], a.path[0][1]) < 20) a.path.shift();
    const step = a.path[0] || a.goal;
    if (step) {
      const dx = step[0] - d.x, dy = step[1] - d.y, len = Math.hypot(dx, dy);
      const stay = !a.path.length && len < 8;           // долетели: висим (например, заряжаемся)
      if (!stay && len) { p.jx = dx / len; p.jy = dy / len; }
    }

    // стрельба: цель близко и не за высоткой; реагируют не мгновенно
    const target = carrier || enemy;
    const seen = target && !d.cargo && d.bat > 20 && dist(d.x, d.y, target.d.x, target.d.y) < 160 && !(target.d.shield > 0) && [0.25, 0.5, 0.75].every(k => !tower(d.x + (target.d.x - d.x) * k, d.y + (target.d.y - d.y) * k));
    a.see = seen ? a.see + DT : 0;
    if (a.see > 1.2 - a.skill * 0.5) {                   // боты долго целятся и часто мажут
      d.a = Math.atan2(target.d.y - d.y, target.d.x - d.x) + rand(-1, 1) * (1 - a.skill * 0.6);
      p.fire = true;
    }
  }

  step() {
    if (!this.open && !this.humans()) return;          // своя комната без людей стоит на паузе
    this.balance();
    this.clock = (this.clock || 0) + DT;

    this.players.forEach((p, i) => {
      if (!p) return;
      if (!p.bot && (!p.ws || p.away)) {               // свернул игру или отключился
        if (p.d) { if (p.d.cargo) this.drop(p.d); p.d = null; }
        p.respawn = 0;
        if (!p.ws && Date.now() - p.left > 60000) this.players[i] = null;
        return;
      }
      if (!p.d) { if ((p.respawn -= DT) <= 0) this.spawn(p); return; }
      if (p.bot) this.think(i);
      const d = p.d;
      const moving = Math.hypot(p.jx, p.jy) > 0.15;
      const max = SPEED * (p.bot ? 0.8 : 1) * (d.boost === 'turbo' ? 1.45 : 1) * (d.cargo ? 0.82 : 1);
      const jammed = JAM.some(([x, y, r]) => dist(d.x, d.y, x, y) < r);
      const k = 1 - Math.exp(-DT * (jammed ? 1.4 : 6));   // инерция; в помехах дрон слушается с опозданием
      d.vx += (p.jx * max - d.vx) * k; d.vy += (p.jy * max - d.vy) * k;
      let gx = 0, gy = 0;                                 // ветер сносит
      for (const [x, y, w, h, fx, fy] of WIND) if (d.x > x && d.x < x + w && d.y > y && d.y < y + h) { gx += fx; gy += fy; }
      const nx = d.x + (d.vx + gx) * DT, ny = d.y + (d.vy + gy) * DT;
      if (free(nx, d.y)) d.x = nx; else d.vx *= -0.3;
      if (free(d.x, ny)) d.y = ny; else d.vy *= -0.3;
      if (moving && !(p.bot && p.fire)) d.a = Math.atan2(p.jy, p.jx);
      // стрела крана: задел — минус прочность и отбрасывает
      d.hurt = Math.max(0, (d.hurt || 0) - DT);
      for (const [x, y, len, spin] of CRANES) {
        const a = this.clock * spin, t = Math.max(12, Math.min(len, (d.x - x) * Math.cos(a) + (d.y - y) * Math.sin(a)));
        const px = x + Math.cos(a) * t, py = y + Math.sin(a) * t;
        if (dist(d.x, d.y, px, py) > R + 4 || d.hurt > 0) continue;
        d.hurt = 1;
        const side = Math.sign(spin);
        d.vx = -Math.sin(a) * side * 220; d.vy = Math.cos(a) * side * 220;
        this.fx.push([Math.round(d.x), Math.round(d.y), 0]);
        if (d.shield <= 0 && d.boost !== 'shield' && --d.hp <= 0) return this.kill(i, i);
      }
      d.cd -= DT; d.shield = Math.max(0, d.shield - DT);
      if (d.boost && (d.boostT -= DT) <= 0) d.boost = null;
      if (p.fire || p.tap) { this.shoot(i); p.tap = false; }

      const onPad = PADS.some(([x, y]) => dist(d.x, d.y, x, y) < 22);
      if (onPad) {                                     // на площадке и заряд, и ремонт
        d.bat = Math.min(100, d.bat + CHARGE * DT);
        if (!p.bot && d.hp < HUMAN_HP && (d.fix = (d.fix || 0) + DT) > 1) { d.fix = 0; d.hp++; }
      }
      else d.bat -= ((moving ? DRAIN_MOVE : DRAIN_IDLE) + (d.cargo ? DRAIN_CARGO : 0)) * DT;
      if (d.bat <= 0) return this.kill(i, i);           // сел аккумулятор: дрон падает

      if (!d.cargo) {
        const c = this.cargo.find(c => !c.held && !(c.wait > 0) && dist(d.x, d.y, c.x, c.y) < 20);
        if (c) { c.held = true; d.cargo = c; d.shield = 0; }
      } else if (dist(d.x, d.y, d.cargo.tx, d.cargo.ty) < 20) {
        p.score += 300; p.sent++;
        d.bat = Math.min(100, d.bat + 15);
        this.fx.push([Math.round(d.x), Math.round(d.y), 2]);
        this.cargo = this.cargo.filter(c => c !== d.cargo); d.cargo = null;
      }
      const b = this.bonuses.find(b => dist(d.x, d.y, b.x, b.y) < 20);
      if (b) {
        if (b.type === 'battery') d.bat = Math.min(100, d.bat + 50);
        else if (b.type === 'repair') d.hp = p.bot ? HP : HUMAN_HP;
        else { d.boost = b.type; d.boostT = BOOST_TIME; }
        this.bonuses = this.bonuses.filter(o => o !== b);
      }
    });

    for (const b of [...this.bullets]) {
      let gone = (b.ttl -= DT) <= 0;
      for (let s = 0; s < 3 && !gone; s++) {
        b.x += b.vx * DT / 3; b.y += b.vy * DT / 3;
        if (tower(b.x, b.y)) gone = true;
        else for (let j = 0; j < this.players.length; j++) {
          const d = this.players[j]?.d;
          if (j === b.p || !d || dist(b.x, b.y, d.x, d.y) > R + 2) continue;
          gone = true;
          if (d.shield <= 0 && d.boost !== 'shield' && --d.hp <= 0) this.kill(j, b.p);
          break;
        }
        if (gone) this.fx.push([Math.round(b.x), Math.round(b.y), 0]);
      }
      if (gone) this.bullets = this.bullets.filter(o => o !== b);
    }

    // посылки: всегда есть что везти
    for (const c of this.cargo) if (!c.held) { c.ttl -= DT; c.wait -= DT; }
    this.cargo = this.cargo.filter(c => c.held || c.ttl > 0);
    if ((this.cargoT -= DT) <= 0 && this.cargo.length < 3) {
      const [x, y] = this.spot(OPEN);
      let to = pick(ROOFS);
      for (let k = 0; k < 30 && dist(x, y, to[0], to[1]) < 350; k++) to = pick(ROOFS);
      this.cargo.push({ id: this.nextId(), x, y, tx: to[0], ty: to[1], held: false, ttl: 40 });
      this.cargoT = 2;
    }
    for (const b of this.bonuses) b.ttl -= DT;
    this.bonuses = this.bonuses.filter(b => b.ttl > 0);
    if ((this.bonusT -= DT) <= 0 && this.bonuses.length < 6) {
      const [x, y] = this.spot(OPEN, 100);
      this.bonuses.push({ type: pick(['battery', 'battery', 'battery', 'repair', 'turbo', 'rapid', 'shield']), x, y, ttl: 25 });
      this.bonusT = 5;
    }
  }

  snapshot(me, watching) {
    return {
      t: 's', watch: watching ? me : undefined, ck: Math.round((this.clock || 0) * 100) / 100,
      dr: this.players.map((p, i) => p?.d ? [i, Math.round(p.d.x), Math.round(p.d.y), Math.round(p.d.a * 100) / 100, p.d.hp, Math.ceil(p.d.bat), p.d.boost || 0, p.d.shield > 0 ? 1 : 0, p.d.cargo ? p.d.cargo.id : 0] : null).filter(Boolean),
      bl: this.bullets.map(b => [Math.round(b.x), Math.round(b.y), b.id, b.p]),
      cg: this.cargo.map(c => [c.id, Math.round(c.x), Math.round(c.y), c.tx, c.ty, c.held ? 1 : 0]),
      bn: this.bonuses.map(b => [b.x, b.y, b.type]),
      top: this.players.map((p, i) => p && (p.bot || p.ws) ? [i, p.score, p.kills, p.deaths, p.sent] : null).filter(Boolean).sort((a, b) => b[1] - a[1]),
      nm: this.players.map(p => p?.name || ''),
      cl: this.players.map(p => p?.color ?? 0),
      fx: this.fx,
    };
  }

  // если телефон отстаёт, кадры не копим: шлём реже, пока не догонит
  broadcast() {
    const n = this.seq = (this.seq || 0) + 1;
    const views = [...this.players.map((p, i) => [p, i]), ...[...this.watchers].map(w => [w, -1])];
    let base = null;
    for (const [v, i] of views) {
      if (v?.ws?.readyState !== 1) continue;
      if ((n - v.ack > 20 || v.ws.bufferedAmount > 4096) && n - v.last < 31) continue;
      base ||= this.snapshot(-1, false);
      let watch;
      if (i < 0) {
        if (!this.players[v.follow]?.d) v.follow = base.top.find(r => this.players[r[0]].d)?.[0] ?? -1;
        watch = v.follow;
      }
      v.ws.send(JSON.stringify({ ...base, watch, n }));
      v.last = n;
    }
    this.fx = [];
  }
}

const rooms = new Map([['MAIN', new Room('MAIN')]]);
const newCode = () => {
  const A = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
  let c;
  do c = Array.from({ length: 4 }, () => A[crypto.randomInt(A.length)]).join(''); while (rooms.has(c));
  return c;
};

// перевірка карти: з будь-якої вільної клітинки можна долетіти до майданчика
for (const [x, y] of OPEN) if (dist(x, y, PADS[0][0], PADS[0][1]) > T && !findPath(x, y, PADS[0][0], PADS[0][1]).length) console.warn('карта: тупик', x / T | 0, y / T | 0);

const server = http.createServer((req, res) => {
  const url = req.url.split('?')[0];
  if (url === '/health') return res.end('ok');
  if (url !== '/' && url !== '/index.html') { res.writeHead(404); return res.end('Not found'); }
  res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-cache' });
  fs.createReadStream(path.join(__dirname, 'public', 'index.html')).pipe(res);
});

const wss = new WebSocketServer({ server, maxPayload: 1024, perMessageDeflate: { zlibDeflateOptions: { level: 3, memLevel: 6 }, serverMaxWindowBits: 13, threshold: 128 } });
wss.on('connection', ws => {
  let room = null, slot = -1, watcher = null;
  ws.alive = true;
  ws.on('pong', () => (ws.alive = true));
  const send = o => ws.readyState === 1 && ws.send(JSON.stringify(o));
  const leave = () => {
    if (watcher) { room?.watchers.delete(watcher); watcher = null; }
    const p = room?.players[slot];
    if (p && p.ws === ws) { p.ws = null; p.jx = p.jy = 0; p.fire = false; p.left = Date.now(); }
    slot = -1;
  };
  const sit = (r, i, token, name, color) => {
    leave();
    room = r; slot = i;
    if (r.players[i]?.bot) r.remove(i);
    const old = r.players[i];
    const p = old || { score: 0, kills: 0, deaths: 0, sent: 0, respawn: 0, d: null };
    if (!p.token || p.token !== token) p.token = crypto.randomUUID();
    if (old?.ws && old.ws !== ws) old.ws.close();
    Object.assign(p, { ws, ack: r.seq || 0, last: r.seq || 0, away: false, jx: 0, jy: 0, fire: false, tap: false });
    r.players[i] = p;
    if (name || !p.name) r.setName(i, name);
    p.color = r.freeColor(color, i);
    send({ t: 'joined', code: r.code, you: i, token: p.token, key: r.open ? null : r.key, map: MAP.join(''), pads: PADS, wind: WIND, jam: JAM, cranes: CRANES });
  };

  ws.on('message', raw => {
    let m;
    try { m = JSON.parse(raw); } catch { return; }
    if (!m || typeof m !== 'object') return;
    if (m.t === 'ping') return send({ t: 'pong', at: m.at });
    if (m.t === 'watch') {
      const r = rooms.get('MAIN');
      if (r.watchers.size >= 50) return send({ t: 'error', msg: 'Забагато глядачів, спробуйте пізніше' });
      leave(); room = r;
      watcher = { ws, follow: -1, ack: r.seq || 0, last: r.seq || 0 };
      r.watchers.add(watcher);
      return send({ t: 'joined', code: 'MAIN', you: -1, map: MAP.join(''), pads: PADS, wind: WIND, jam: JAM, cranes: CRANES });
    }
    if (m.t === 'create') {
      if (rooms.size >= 300) return send({ t: 'error', msg: 'Сервер зайнятий, спробуйте пізніше' });
      const r = new Room(newCode());
      rooms.set(r.code, r);
      return sit(r, 0, null, m.name, m.color);
    }
    if (m.t === 'join') {
      const r = rooms.get(String(m.code || '').toUpperCase());
      if (!r) return send({ t: 'error', msg: 'Кімнату не знайдено' });
      let i = r.players.findIndex(p => p?.token && p.token === m.token);
      if (i < 0) {
        if (!r.open && m.key !== r.key) return send({ t: 'error', msg: 'Запрошення недійсне' });
        i = r.players.findIndex(p => !p);
        if (i < 0) i = r.players.findIndex(p => p.bot);
        if (i < 0) return send({ t: 'error', msg: 'Кімната заповнена' });
      }
      return sit(r, i, m.token, m.name, m.color);
    }
    if (watcher) {
      if (m.t === 'ack' && Number.isInteger(m.n)) watcher.ack = m.n;
      else if (m.t === 'follow') {
        const live = room.players.map((p, i) => p?.d ? i : -1).filter(i => i >= 0);
        watcher.follow = live.find(i => i > watcher.follow) ?? live[0] ?? -1;
      }
      return;
    }
    const p = room?.players[slot];
    if (!p || p.ws !== ws) return;
    if (m.t === 'ack') { if (Number.isInteger(m.n)) p.ack = m.n; }
    else if (m.t === 'away') { p.away = !!m.v; if (p.away) { p.jx = p.jy = 0; p.fire = false; } }
    else if (m.t === 'in') {
      let x = Number(m.x) || 0, y = Number(m.y) || 0;
      const len = Math.hypot(x, y);
      if (len > 1) { x /= len; y /= len; }             // быстрее своего дрона не полетишь
      p.jx = x; p.jy = y;
      if (m.f && !p.fire) p.tap = true;
      p.fire = !!m.f;
    }
  });
  ws.on('close', leave);
  ws.on('error', () => {});
});

setInterval(() => {
  for (const [code, r] of rooms) {
    r.step();
    r.broadcast();
    if (r.players.some(p => p?.ws)) r.emptySince = Date.now();
    else if (!r.open && Date.now() - r.emptySince > 10 * 60000) rooms.delete(code);
  }
}, 1000 * DT);
setInterval(() => wss.clients.forEach(ws => {
  if (!ws.alive) return ws.terminate();
  ws.alive = false; ws.ping();
}), 10000);

server.listen(process.env.PORT || 3000, () => console.log('Drones 2026 на порту', server.address().port));
