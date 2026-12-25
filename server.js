// Віддає гру; для «Погоні» та «Гонки» тримає кімнати по WebSocket
const http = require('http');
const fs = require('fs');
const { WebSocketServer } = require('ws');
const sloth = require('./sloth');

const file = name => fs.readFileSync(__dirname + '/' + name);
const page = [file('public/sloth.html'), 'text/html; charset=utf-8'];
// той самий рушій віддається в браузер для гри без інтернету
const engine = 'window.Engine=(()=>{const module={};\n' + file('sloth.js') + '\nreturn module.exports})();';
// дрони та «Петлю» вимкнено: файли лежать у public, але не віддаються
const routes = {
  '/': page, '/sloth': page,
  '/engine.js': [engine, 'text/javascript; charset=utf-8'],
  ...Object.fromEntries(['games', 'meta', 'boot'].map(n => ['/' + n + '.js', [file('public/' + n + '.js'), 'text/javascript; charset=utf-8']])),
  '/sw.js': [file('public/sw.js'), 'text/javascript; charset=utf-8'],
  '/manifest.json': [file('public/manifest.json'), 'application/manifest+json'],
  '/icon.png': [file('public/icon.png'), 'image/png'],
};
const server = http.createServer((req, res) => {
  const found = routes[req.url.split('?')[0]];
  if (!found) { res.writeHead(404).end(); return; }
  res.writeHead(200, { 'content-type': found[1], 'cache-control': 'no-cache' }).end(found[0]);
});
new WebSocketServer({ server, maxPayload: 512, perMessageDeflate: { threshold: 128 } }).on('connection', sloth.connection);
server.listen(process.env.PORT || 3000);
