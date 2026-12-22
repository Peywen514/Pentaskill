const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
http.createServer((req, res) => {
  if (req.url !== '/' && req.url !== '/coaching-request.html') { res.writeHead(404); return res.end(); }
  res.writeHead(200, {'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store'});
  fs.createReadStream(path.join(__dirname, 'coaching-request.html')).pipe(res);
}).listen(46321, '127.0.0.1');
