// Drones 2026: уся гра працює в браузері, сервер лише віддає сторінку
const http = require('http');
const fs = require('fs');
const page = fs.readFileSync(__dirname + '/public/index.html');
http.createServer((req, res) => {
  if (req.url.split('?')[0] !== '/') { res.writeHead(404).end(); return; }
  res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-cache' }).end(page);
}).listen(process.env.PORT || 3000);
