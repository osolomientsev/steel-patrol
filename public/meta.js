// Пригода: збереження, історія, карта, брами, додзьо, налаштування, звук.
'use strict';

// ---- збереження ----
const Save = (() => {
  const blank = () => ({ lives: 3, stars: {}, gate: 0, seen: {}, fails: {} });
  let data = blank();
  try { data = Object.assign(blank(), JSON.parse(store.get('save') || '{}')); } catch {}
  // хто вже грав до появи брам і зірок: пройдені рівні отримують по зірці
  for (let n = 1; n < (Number(store.get('level')) || 1); n++) data.stars[n] ||= 1;
  const keep = () => store.set('save', JSON.stringify(data));
  return {
    get lives() { return data.lives; }, set lives(v) { data.lives = Math.max(0, Math.min(5, v)); keep(); },
    get gate() { return data.gate; }, set gate(v) { data.gate = v; keep(); },
    stars: n => data.stars[n] || 0,
    total: () => Object.values(data.stars).reduce((a, b) => a + b, 0),
    star(n, v) { if (v > (data.stars[n] || 0)) { data.stars[n] = v; keep(); } },
    seen: k => !!data.seen[k], see(k) { data.seen[k] = 1; keep(); },
    fails: k => data.fails[k] || 0, fail(k) { data.fails[k] = (data.fails[k] || 0) + 1; keep(); }, clear(k) { delete data.fails[k]; keep(); },
    reset() { data = blank(); keep(); for (const k of ['level', 'pieces', 'done', 'best']) store.set(k, ''); },
  };
})();
const unlocked = () => Math.min(12, Math.max(1, Number(store.get('level')) || 1));
const pieces = () => new Set((store.get('pieces') || '').split(',').filter(Boolean).map(Number));
const NEED = [0, 5, 11, 17];                                          // зірок, щоб відкрити світ
const PAR = n => n === 12 ? 170 : 100;                                // секунд на третю зірку
const GATES = [null, 'catch', 'slice', 'match', 'pairs', 'sneak', 'lights', 'lock', 'puzzle', 'slice', 'sneak', 'match'];

// ---- звук і вібрація ----
const Haptic = p => { if (store.get('vibro') !== '0') navigator.vibrate?.(p); };
const Sound = {
  pick: () => tone(520, 640, 0.06, 'triangle', 0.05),
  good: () => { tone(620, 930, 0.1, 'triangle', 0.07); tone(930, 1240, 0.1, 'triangle', 0.05, 0.07); },
  bad: () => tone(240, 90, 0.25, 'sawtooth', 0.06),
  coin: () => tone(900, 1350, 0.07, 'square', 0.03),
  alert: () => tone(980, 980, 0.12, 'square', 0.05),
  slice: () => tone(1800, 300, 0.09, 'sawtooth', 0.04),
  boom: () => tone(160, 35, 0.45, 'sawtooth', 0.12),
  note: i => tone(330 * 2 ** ([0, 2, 4, 7, 9, 12][i] / 12), 330 * 2 ** ([0, 2, 4, 7, 9, 12][i] / 12), 0.3, 'triangle', 0.09),
  win: () => [0, 4, 7, 12, 16].forEach((s, i) => tone(523 * 2 ** (s / 12), 523 * 2 ** (s / 12) * 1.01, 0.18, 'triangle', 0.08, i * 0.09)),
  lose: () => [0, -3, -7].forEach((s, i) => tone(330 * 2 ** (s / 12), 300 * 2 ** (s / 12), 0.25, 'triangle', 0.07, i * 0.18)),
};
// музика складається на льоту: пентатонічна мелодія й бас, у кожного місця свій настрій
const Music = (() => {
  const SCALE = [0, 2, 4, 7, 9];
  const SONGS = {
    menu: { root: 262, beat: 0.3, lead: [0, 2, 4, 2, 5, 4, 2, null, 3, 4, 5, 7, 4, 2, 0, null], bass: [0, 0, 3, 3, 4, 4, 0, 0] },
    w0: { root: 220, beat: 0.26, lead: [0, null, 2, 3, null, 2, 0, null, 4, null, 3, 2, null, 0, 1, null], bass: [0, 0, 2, 2, 3, 3, 1, 1] },
    w1: { root: 247, beat: 0.24, lead: [4, 3, 2, null, 0, 2, 3, null, 5, 4, 2, 3, 1, null, 0, null], bass: [0, 3, 0, 3, 2, 4, 2, 4] },
    w2: { root: 294, beat: 0.28, lead: [7, null, 5, null, 4, 5, 7, null, 9, null, 7, 5, 4, null, 2, null], bass: [0, 0, 4, 4, 3, 3, 4, 4] },
    w3: { root: 196, beat: 0.22, lead: [0, 0, 3, null, 4, 3, 0, null, 5, 5, 4, 3, 4, null, 1, null], bass: [0, 0, 0, 0, 1, 1, 3, 3] },
    game: { root: 330, beat: 0.2, lead: [0, 2, 4, 5, 4, 2, 0, null, 2, 4, 5, 7, 5, 4, 2, null], bass: [0, 0, 3, 3] },
  };
  let song = 'menu', step = 0, next = 0, fast = false;
  const note = (root, k) => root * 2 ** ((SCALE[((k % 5) + 5) % 5] + 12 * Math.floor(k / 5)) / 12);
  setInterval(() => {
    if (store.get('music') === '0' || muted || !ac || ac.state !== 'running' || document.hidden) { next = 0; return; }
    const s = SONGS[song], beat = s.beat * (fast ? 0.72 : 1);
    if (next < ac.currentTime) next = ac.currentTime + 0.05;
    while (next < ac.currentTime + 0.25) {
      const k = s.lead[step % s.lead.length], delay = next - ac.currentTime;
      if (k !== null) tone(note(s.root * 2, k), note(s.root * 2, k), beat * 0.9, 'triangle', 0.022, delay);
      if (step % 2 === 0) { const b = note(s.root / 2, s.bass[(step / 2) % s.bass.length]); tone(b, b * 0.98, beat * 1.7, 'sine', 0.045, delay); }
      if (step % 4 === 2) tone(5200, 3000, 0.03, 'square', 0.004, delay);
      next += beat; step++;
    }
  }, 80);
  return { play(name) { if (song !== name) { song = name; step = 0; } fast = false; }, hurry(v) { fast = v; } };
})();
function confetti() {
  const box = document.createElement('div'); box.className = 'confetti'; document.body.append(box);
  for (let i = 0; i < 70; i++) { const p = document.createElement('i'); p.style.cssText = `left:${Math.random() * 100}%;background:${['#ffd23f', '#ff5a7a', '#63d51f', '#4db0ff', '#c58bff'][i % 5]};animation-delay:${Math.random() * 0.4}s;--x:${Math.random() * 120 - 60}px;--r:${Math.random() * 900}deg`; box.append(p); }
  setTimeout(() => box.remove(), 2600);
}

// ---- екрани ----
const SCREENS = ['menu', 'map', 'mg', 'game', 'story', 'settings', 'dojo'];
function show(id, how = 'flex') {
  if (id !== 'mg') Mini.stop();
  for (const k of SCREENS) $(k).style.display = k === id ? how : 'none';
  if (id === 'menu' || id === 'map' || id === 'settings' || id === 'story' || id === 'dojo') Music.play('menu');
  if (id === 'mg') Music.play('game');
}

// ---- історія ----
const WHO = {
  sloth: { name: 'Лінько', art: () => slothArt[0].walk[2][0] },
  sensei: { name: 'Сенсей Панцир', icon: '🐢' },
  chief: { name: 'Головний сторож', art: () => guardArt[1][2][0] },
  guard: { name: 'Сторож Борщик', art: () => guardArt[0][2][0] },
};
const STORY = {
  intro: [
    ['sensei', 'Прокинься, Лінько! Уночі Головний сторож викрав Золоте манго нашого клану.'],
    ['sloth', 'Угу… А можна прокинутися трохи згодом?'],
    ['sensei', 'Без манго клан залишиться без свята Врожаю. Карту до нього порвано на 12 кусочків.'],
    ['sensei', 'Кожен крок треба заслужити. І кожне життя теж. Даром тобі ніхто нічого не дасть.'],
    ['sloth', 'Гаразд. Але біжу я тільки за манго.'],
  ],
  w0: [['sensei', 'Нічний сад. Тут сторожі ще сонні. Навчися ховатися в живій стіні.'], ['sloth', 'Ховатися й не рухатися? Це мій найсильніший прийом.']],
  w1: [['guard', 'Осінній парк під моєю охороною! Мимо не пройдеш, соню.'], ['sensei', 'Збирай банани. Шкірка під ногами зупинить будь-якого сторожа.']],
  w2: [['sensei', 'Зимовий двір. Лід не прощає поспіху: посковзнувся, і вже не повернути.'], ['sloth', 'Холодно… Нагадайте, навіщо я встав з гілки?']],
  w3: [['chief', 'То ти дійшов аж до Храму манго? Мої люди тут не сплять.'], ['sloth', 'А я й не проти: поспіть, поки я заберу наше.']],
  boss: [['chief', 'Золоте манго моє! Тричі мене не дістанеш.'], ['sensei', 'З’їж перчину і вдар тричі. І пильнуй: перчини з’являються знову.']],
  end: [
    ['chief', 'Гаразд, гаразд! Забирай своє манго.'],
    ['sensei', 'Ти повернув свято клану. Тепер ти справжній Ніндзя-лінивець.'],
    ['sloth', 'Чудово. Розбудіть мене, коли воно почнеться.'],
  ],
};
function story(key, then) {
  const lines = STORY[key]; if (!lines || Save.seen(key)) return then();
  let i = 0; show('story');
  const g = $('face').getContext('2d');
  const done = () => { Save.see(key); then(); };
  const paint = () => {
    const [id, text] = lines[i], who = WHO[id];
    g.clearRect(0, 0, 32, 32); if (who.art) g.drawImage(who.art(), 0, 0);
    $('face').hidden = !who.art; $('faceicon').hidden = !!who.art; $('faceicon').textContent = who.icon || '';
    $('who').textContent = who.name; $('line').textContent = text;
    $('talk').className = ''; $('talk').offsetWidth; $('talk').className = id === 'sloth' ? 'in me' : 'in';
    $('snext').textContent = i === lines.length - 1 ? 'Вперед!' : 'Далі';
  };
  $('snext').onclick = () => { Sound.pick(); ++i < lines.length ? paint() : done(); };
  $('sskip').onclick = done;
  paint();
}

// ---- карта пригоди ----
function treasureMap() {                                              // картинка, яку збирають по кусочках
  const c = make(480, 360), g = c.getContext('2d');
  const r = (col, x, y, w, h) => { g.fillStyle = col; g.fillRect(x, y, w, h); };
  const disc = (col, x, y, rad) => { g.fillStyle = col; g.beginPath(); g.arc(x, y, rad, 0, 7); g.fill(); };
  r('#2b6f9e', 0, 0, 480, 360);
  for (let i = 0; i < 70; i++) r('#5aa6cf', (i * 97) % 470, (i * 53) % 350, 12, 3);
  for (const [x, y, rad] of [[120, 120, 92], [220, 170, 112], [350, 140, 96], [300, 250, 86], [150, 250, 80]]) disc('#e8cf8e', x, y, rad + 10);
  for (const [x, y, rad] of [[120, 120, 92], [220, 170, 112], [350, 140, 96], [300, 250, 86], [150, 250, 80]]) disc('#5ea84a', x, y, rad);
  for (let i = 0; i < 60; i++) { const x = 70 + (i * 139) % 330, y = 60 + (i * 83) % 240; disc('#2f7a3a', x, y, 9); disc('#3f9446', x - 2, y - 3, 6); }
  for (const [x, y] of [[90, 90], [125, 75], [160, 95]]) { g.fillStyle = '#8a7a6a'; g.beginPath(); g.moveTo(x - 30, y + 30); g.lineTo(x, y - 30); g.lineTo(x + 30, y + 30); g.fill(); r('#fff', x - 6, y - 26, 12, 8); }
  g.strokeStyle = '#7a2a14'; g.lineWidth = 7; g.setLineDash([14, 10]); g.beginPath(); g.moveTo(75, 300); g.bezierCurveTo(230, 330, 120, 150, 250, 190); g.bezierCurveTo(360, 225, 300, 90, 372, 105); g.stroke(); g.setLineDash([]);
  g.strokeStyle = '#d61f2f'; g.lineWidth = 12; g.beginPath(); g.moveTo(348, 82); g.lineTo(400, 132); g.moveTo(400, 82); g.lineTo(348, 132); g.stroke();
  g.imageSmoothingEnabled = false;
  g.drawImage(MANGO, 318, 130, 128, 128); g.drawImage(slothArt[0].walk[2][0], 20, 232, 110, 110);
  disc('#f3e2bd', 424, 310, 32); g.fillStyle = '#7a2a14'; g.beginPath(); g.moveTo(424, 282); g.lineTo(434, 310); g.lineTo(414, 310); g.fill(); g.fillStyle = '#2a1606'; g.beginPath(); g.moveTo(424, 338); g.lineTo(434, 310); g.lineTo(414, 310); g.fill();
  return c;
}
let treasure = null;
function paintPuzzle() {
  const have = pieces(), g = $('puzzle').getContext('2d'); treasure ||= treasureMap();
  g.drawImage(treasure, 0, 0);
  for (let i = 0; i < 12; i++) {
    const x = (i % 4) * 120, y = Math.floor(i / 4) * 120;
    if (!have.has(i + 1)) { g.fillStyle = '#1b1440'; g.fillRect(x, y, 120, 120); g.fillStyle = '#5a5590'; g.font = 'bold 40px monospace'; g.textAlign = 'center'; g.fillText(i + 1, x + 60, y + 74); }
    g.strokeStyle = 'rgba(255,214,107,.5)'; g.lineWidth = 2; g.strokeRect(x, y, 120, 120);
  }
  return have.size;
}
const MODNAME = { f: '🌫️', t: '⏱️', g: '👮', a: '🚨' };
function openMap() {
  show('map');
  const have = paintPuzzle(), done = store.get('done') === '1';
  $('found').textContent = have === 12 && done ? '🏆 Золоте манго вдома! Клан пишається тобою.' : 'Карта скарбу: ' + have + ' з 12 кусочків';
  $('mlives').textContent = '❤'.repeat(Save.lives) + '🤍'.repeat(5 - Save.lives);
  $('mstars').textContent = '⭐ ' + Save.total() + ' / 36';
  $('todojo').className = Save.lives ? 'alt' : 'hot';
  const MODS = ['', '', '', 'f', 'a', 't', 'fa', '', 'a', 'ft', 'ga', 'fga', 'ga'];
  $('worlds').replaceChildren(...THEMES.map((th, w) => {
    const card = document.createElement('section'), locked = Save.total() < NEED[w] && unlocked() <= w * 3 + 1;
    card.style.background = `linear-gradient(${th.main},${th.edge})`;
    const h = document.createElement('h3'); h.textContent = th.name + (locked ? '  🔒 ⭐ ' + NEED[w] : ''); card.append(h);
    const row = document.createElement('div'); card.append(row);
    for (let n = w * 3 + 1; n <= w * 3 + 3; n++) {
      const b = document.createElement('button'), open = n <= unlocked() && !locked, gate = Save.gate === n;
      b.className = 'node' + (open ? n === unlocked() ? ' now' : ' open' : '') + (gate ? ' gate' : '');
      b.disabled = !open && !gate;
      const top = document.createElement('b'), mid = document.createElement('span'), low = document.createElement('small');
      top.textContent = gate ? GAMES[GATES[n - 1]].icon : n === 12 ? '👑' : n;
      mid.textContent = gate ? 'брама' : '★'.repeat(Save.stars(n)) + '☆'.repeat(3 - Save.stars(n));
      low.textContent = (pieces().has(n) ? '🧩' : '') + [...MODS[n]].map(m => MODNAME[m]).join('');
      b.append(top, mid, low); row.append(b);
      b.onclick = () => gate ? openGate(n - 1) : startLevel(n);
    }
    if (locked) { const p = document.createElement('p'); p.textContent = 'Перепройди рівні краще, щоб зібрати зірки.'; card.append(p); }
    return card;
  }));
  $('worlds').querySelector('.gate, .now')?.scrollIntoView({ block: 'center' });
}
function startLevel(n) {
  Sound.pick();
  if (!Save.lives) return openDojo('Життя скінчилися. Зароби нове, щоб грати далі.');
  const w = (n - 1) / 3 | 0;
  const go = () => connect({ t: 'create', mode: 'classic', name: name(), level: n, have: pieces().has(n), lives: Save.lives });
  story('w' + w, () => n === 12 ? story('boss', go) : go());
}

// ---- брама: мініігра, без якої наступний рівень не відкриється ----
function openGate(level) {
  const kind = GATES[level], key = 'g' + level, assist = Save.fails(key) >= 3;
  if (!kind) return openMap();
  Mini.open(kind, level, {
    head: 'Випробування: рівень ' + (level + 1) + (assist ? ' · сенсей допомагає' : ''), assist, back: openMap,
    done(won, perfect) {
      if (!won) { Save.fail(key); return { title: 'Не цього разу', text: Save.fails(key) >= 3 ? 'Сенсей трохи полегшить наступну спробу.' : 'Рівень треба заслужити. Спробуй ще!', next: 'Ще спроба', onNext: () => openGate(level) }; }
      Save.clear(key); Save.gate = 0;
      if (unlocked() <= level) store.set('level', String(level + 1));
      const extra = perfect && Save.lives < 5; if (extra) Save.lives++;
      const w = level / 3 | 0, ready = Save.total() >= NEED[w];
      return { title: 'Браму відчинено!', text: (extra ? 'Бездоганно! +1 ❤. ' : '') + (ready ? 'Рівень ' + (level + 1) + ' чекає.' : 'Для світу «' + THEMES[w].name + '» потрібно ⭐ ' + NEED[w] + '.'), next: ready ? 'На рівень ' + (level + 1) : 'До карти', onNext: () => ready ? startLevel(level + 1) : openMap() };
    },
  });
}

// ---- додзьо: тут заробляють життя ----
function openDojo(note) {
  show('dojo');
  $('dnote').textContent = note || 'Перемога в будь-якому випробуванні дає ❤, бездоганна дає ❤❤.';
  $('dlives').textContent = '❤'.repeat(Save.lives) + '🤍'.repeat(5 - Save.lives);
  const reached = unlocked();
  $('trials').replaceChildren(...Object.entries(GAMES).map(([kind, game]) => {
    // нові випробування відкриваються разом із брамами
    const first = GATES.indexOf(kind), open = ['catch', 'match', 'pairs'].includes(kind) || first <= reached;
    const b = document.createElement('button'); b.className = 'trial'; b.disabled = !open || Save.lives >= 5;
    const i = document.createElement('b'), t = document.createElement('span');
    i.textContent = open ? game.icon : '🔒'; t.textContent = open ? game.name : 'після рівня ' + first;
    b.append(i, t); b.onclick = () => lifeGame(kind); return b;
  }));
}
function lifeGame(kind) {
  const key = 'l' + kind, assist = Save.fails(key) >= 3, d = Math.max(1, Math.min(9, unlocked()));
  Mini.open(kind, d, {
    head: 'Додзьо: нове життя' + (assist ? ' · сенсей допомагає' : ''), assist, back: () => openDojo(),
    done(won, perfect) {
      if (!won) { Save.fail(key); return { title: 'Ще не заслужив', text: 'Життя даром не дають. Спробуй ще раз.', next: 'Ще спроба', onNext: () => lifeGame(kind) }; }
      Save.clear(key); const before = Save.lives; Save.lives += perfect ? 2 : 1;
      return { title: perfect ? 'Бездоганно!' : 'Заслужено!', text: '+' + '❤'.repeat(Save.lives - before) + '  Тепер у тебе ' + Save.lives + ' з 5.', next: 'До карти', onNext: openMap };
    },
  });
}

// ---- під час рівня ----
let finished = null;
function adventureHud(s) {                                            // кличе головний файл на кожне повідомлення гри
  if (s.gotPiece) { const have = pieces(); if (!have.has(s.level)) store.set('pieces', [...have.add(s.level)].join()); }
  if (s.phase === 'play' || s.phase === 'ready' || s.phase === 'over' || s.phase === 'won') Save.lives = s.lives;
  Music.hurry(s.alarm || (s.left && s.left < 30));
  if (s.phase !== 'won' && s.phase !== 'over') { finished = null; return; }
  if (finished) return finished;
  if (s.phase === 'over') { Sound.lose(); return finished = { title: s.msg, sub: 'Життя скінчилися.\nНове треба заслужити.', next: '❤ До додзьо', go: () => { quit(); openDojo('Переможи у випробуванні, щоб повернутися в гру.'); } }; }
  const stars = 1 + (s.hurt ? 0 : 1) + (s.secs <= PAR(s.level) ? 1 : 0);
  Save.star(s.level, stars); Sound.win(); confetti();
  const why = (s.hurt ? '○' : '●') + ' без втрат   ' + (s.secs <= PAR(s.level) ? '●' : '○') + ' швидше ' + PAR(s.level) + ' с (' + s.secs + ' с)';
  const piece = pieces().has(s.level) ? '🧩 Кусочок карти твій!' : 'Кусочок карти втік: можна перепройти.';
  let next, go;
  if (s.level === 12) { store.set('done', '1'); next = 'Фінал'; go = () => { quit(); story('end', openMap); }; }
  else if (s.level === unlocked()) { Save.gate = s.level + 1; next = 'До брами: ' + GAMES[GATES[s.level]].name; go = () => { quit(); openGate(s.level); }; }
  else { next = 'До карти'; go = () => { quit(); openMap(); }; }
  return finished = { title: s.msg, sub: '★'.repeat(stars) + '☆'.repeat(3 - stars) + '\n' + why + '\n' + piece, next, go };
}
function setPause(on) {
  if (mode !== 'classic') return;
  ws?.send(JSON.stringify({ t: 'pause', on }));
  $('pause').className = on ? 'on' : '';
}

// ---- налаштування ----
function openSettings() {
  show('settings');
  const rows = [['muted', '🔊 Звуки', () => !muted, () => $('mute').click()], ['music', '🎵 Музика', () => store.get('music') !== '0', on => store.set('music', on ? '0' : '1')],
    ['vibro', '📳 Вібрація', () => store.get('vibro') !== '0', on => store.set('vibro', on ? '0' : '1')], ['pad', '🎮 Кнопки-стрілки', () => store.get('pad') === '1', () => $('ctl').click()]];
  $('toggles').replaceChildren(...rows.map(([, label, get, flip]) => {
    const b = document.createElement('button'); b.className = get() ? '' : 'off'; b.textContent = label + ': ' + (get() ? 'так' : 'ні');
    b.onclick = () => { flip(get()); openSettings(); Sound.pick(); }; return b;
  }));
  $('wipe').textContent = 'Почати гру спочатку'; $('wipe').dataset.sure = '';
}
