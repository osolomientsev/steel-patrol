// Drones 2026: уся гра працює в браузері, сервер лише віддає сторінку
const http = require('http');
const fs = require('fs');
const pages = { '/': 'index', '/loop': 'loop' };
for (const k in pages) pages[k] = fs.readFileSync(__dirname + '/public/' + pages[k] + '.html');
http.createServer((req, res) => {
  const page = pages[req.url.split('?')[0]];
  if (!page) { res.writeHead(404).end(); return; }
  res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-cache' }).end(page);
}).listen(process.env.PORT || 3000);
