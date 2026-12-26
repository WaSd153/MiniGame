/* 55男 · 一人手搖飲生存模擬器 —— 本地离线服务器
 * 用法：node 55man-server.js        （默认 127.0.0.1:8790，自动用默认浏览器打开）
 *       node 55man-server.js --noopen --port 8790
 * 说明：游戏是 ES 模块 + fetch + WASM + module Worker 的 Vite 静态包，直接双击 index.html（file://）会被浏览器跨源策略拦，
 *       所以用这个零依赖小服务器把 extra/55man 文件夹通过 http://127.0.0.1:8790/ 提供出来，全部资源已下载到本机，完全离线可玩。
 */
const http = require('http');
const fs = require('fs');
const path = require('path');
const { exec } = require('child_process');

const args = process.argv.slice(2);
const has = (f) => args.includes(f);
const argVal = (f, d) => { const i = args.indexOf(f); return i >= 0 && args[i + 1] ? args[i + 1] : d; };
const PORT = parseInt(argVal('--port', '8790'), 10);
const ROOT = __dirname;
const LOG404 = path.join(__dirname, '_missing.log');

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp',
  '.svg': 'image/svg+xml', '.ico': 'image/x-icon',
  '.wasm': 'application/wasm',
  '.mp3': 'audio/mpeg', '.wav': 'audio/wav', '.ogg': 'audio/ogg',
  '.woff2': 'font/woff2', '.woff': 'font/woff', '.ttf': 'font/ttf',
  '.bin': 'application/octet-stream', '.txt': 'text/plain; charset=utf-8'
};

function logMissing(reqPath) {
  try { fs.appendFileSync(LOG404, new Date().toISOString() + ' ' + reqPath + '\n'); } catch { }
}

const server = http.createServer((req, res) => {
  let p;
  try { p = decodeURIComponent((req.url || '/').split('?')[0].split('#')[0]); } catch { res.writeHead(400); return res.end('bad url'); }
  if (p.endsWith('/')) p += 'index.html';
  const file = path.normalize(path.join(ROOT, p));
  if (!file.startsWith(ROOT)) { res.writeHead(403); return res.end('forbidden'); }
  fs.stat(file, (err, st) => {
    if (err || !st.isFile()) { logMissing(p); res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }); return res.end('404 ' + p); }
    const type = MIME[path.extname(file).toLowerCase()] || 'application/octet-stream';
    res.writeHead(200, {
      'Content-Type': type,
      'Content-Length': st.size,
      'Cache-Control': 'no-cache',
      'Access-Control-Allow-Origin': '*'
    });
    if (req.method === 'HEAD') return res.end();
    fs.createReadStream(file).on('error', () => res.end()).pipe(res);
  });
});

server.on('error', (e) => {
  if (e.code === 'EADDRINUSE') console.log('端口 ' + PORT + ' 已被占用：服务可能已经在跑了，直接开 http://127.0.0.1:' + PORT + '/ 即可。');
  else console.log('启动失败：' + e.message);
  process.exit(1);
});

server.listen(PORT, '127.0.0.1', () => {
  const url = 'http://127.0.0.1:' + PORT + '/';
  const pidFile = path.join(__dirname, '.server.pid');
  try { fs.writeFileSync(pidFile, String(process.pid)); } catch { }
  const clean = () => { try { if (fs.readFileSync(pidFile, 'utf8').trim() === String(process.pid)) fs.unlinkSync(pidFile); } catch { } };
  process.on('exit', clean);
  process.on('SIGINT', () => { clean(); process.exit(0); });
  process.on('SIGTERM', () => { clean(); process.exit(0); });
  console.log('55男 离线服务已启动：' + url);
  console.log('站点目录：' + ROOT);
  console.log('关掉这个窗口或 Ctrl+C 即可停止服务。');
  if (!has('--noopen')) {
    const cmd = process.platform === 'win32' ? 'start "" "' + url + '"' : process.platform === 'darwin' ? 'open "' + url + '"' : 'xdg-open "' + url + '"';
    exec(cmd, () => { });
  }
});