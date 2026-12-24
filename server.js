// Віддає сторінки; для «Лінивця» ще тримає гру по WebSocket
const http = require('http');
const fs = require('fs');
const { WebSocketServer } = require('ws');
const sloth = require('./sloth');

// дрони та «Петлю» вимкнено: файли лежать у public, але не віддаються
const pages = { '/': 'sloth', '/sloth': 'sloth' };
for (const k in pages) pages[k] = fs.readFileSync(__dirname + '/public/' + pages[k] + '.html');
const server = http.createServer((req, res) => {
  const page = pages[req.url.split('?')[0]];
  if (!page) { res.writeHead(404).end(); return; }
  res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-cache' }).end(page);
});
new WebSocketServer({ server, maxPayload: 512, perMessageDeflate: true }).on('connection', sloth.connection);
server.listen(process.env.PORT || 3000);
