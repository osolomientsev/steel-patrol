// з’єднуємо кнопки з екранами, коли всі файли вже завантажені
$('classic').onclick = () => story('intro', openMap);
$('home').onclick = () => menu();
$('todojo').onclick = () => openDojo();
$('dback').onclick = openMap;
$('tosettings').onclick = openSettings;
$('sback').onclick = () => menu();
$('wipe').onclick = () => {                                           // двічі, щоб не стерти випадково
  if (!$('wipe').dataset.sure) { $('wipe').dataset.sure = '1'; $('wipe').textContent = 'Точно стерти все? Торкнись ще раз'; return; }
  Save.reset(); menu();
};
$('exit').onclick = () => { if (mode === 'classic') setPause(true); else { quit(); menu(); } };
$('resume').onclick = () => setPause(false);
$('quitmap').onclick = () => { setPause(false); quit(); openMap(); };
document.addEventListener('visibilitychange', () => { if (document.hidden && $('game').style.display !== 'none' && S?.phase === 'play') setPause(true); });
menu();
if (hash.get('r')) { const r = hash.get('r'); $('enter').hidden = false; history.replaceState(null, '', location.pathname + '#r=' + r); $('enter').onclick = () => connect({ t: 'join', code: r, name: name() }); }
