/* 矿井深处 3D · AI 商人本地桥
 * 用法：双击「启动（AI商人）.bat」，浏览器会自己打开 http://127.0.0.1:8777/
 * 作用：把网页里的 /api/chat 转发给智谱 glm-4-flash，绕开浏览器 CORS 限制。
 * 不需要联网安装任何依赖，只要有 Node.js 就能跑。
 */
const http = require('http');
const https = require('https');
const fs = require('fs');
const path = require('path');
const os = require('os');
const { exec } = require('child_process');

const ROOT = __dirname;
const PORT = 8777;
const KEY = '1e24228dc98c4043a46ced8d4e2a0006.XddAr6JocdJY8tYh';
const MODEL = 'glm-4-flash';

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.glb': 'model/gltf-binary',
  '.gltf': 'model/gltf+json',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon'
};

function reply(res, code, type, data) {
  res.writeHead(code, {
    'Content-Type': type,
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Private-Network': 'true',
    'Cache-Control': 'no-store'
  });
  res.end(data);
}

function replyPreflight(res) {
  res.writeHead(204, {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization',
    'Access-Control-Allow-Private-Network': 'true',
    'Access-Control-Max-Age': '86400'
  });
  res.end();
}

function askZhipu(messages, opts, cb) {
  opts = opts || {};
  var useModel = (typeof opts.model === 'string' && /^glm-[\w.\-]+$/.test(opts.model)) ? opts.model : MODEL;
  const payload = JSON.stringify({
    model: useModel,
    messages: messages,
    temperature: (typeof opts.temperature === 'number') ? Math.max(0, Math.min(1.5, opts.temperature)) : 0.95,
    top_p: 0.9,
    max_tokens: (typeof opts.max_tokens === 'number') ? Math.max(16, Math.min(1024, opts.max_tokens)) : 200
  });
  const req = https.request({
    hostname: 'open.bigmodel.cn',
    path: '/api/paas/v4/chat/completions',
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Authorization': 'Bearer ' + KEY,
      'Content-Length': Buffer.byteLength(payload)
    },
    timeout: 20000
  }, (r) => {
    let buf = '';
    r.on('data', (c) => { buf += c; });
    r.on('end', () => {
      let text = '';
      try {
        const o = JSON.parse(buf);
        if (o.choices && o.choices[0] && o.choices[0].message) text = o.choices[0].message.content || '';
        else if (o.error) text = '';
      } catch (e) { text = ''; }
      cb(null, text);
    });
  });
  req.on('timeout', () => { req.destroy(); cb(new Error('timeout')); });
  req.on('error', (e) => cb(e));
  req.write(payload);
  req.end();
}

/* 找出手机能用的局域网地址（跳过 VMware / Hyper-V 这类虚拟网卡） */
function lanAddrs() {
  const out = [];
  const ifs = os.networkInterfaces();
  Object.keys(ifs).forEach((name) => {
    if (/vmware|vethernet|virtual|loopback|hyper-v|bluetooth|tap|tun|docker|vbox/i.test(name)) return;
    (ifs[name] || []).forEach((a) => {
      if (a.family === 'IPv4' && !a.internal && !/^169\.254\./.test(a.address)) {
        out.push({ name: name, address: a.address });
      }
    });
  });
  return out;
}

const server = http.createServer((req, res) => {
  const u = new URL(req.url, 'http://127.0.0.1');

  /* 跨端口调用（比如 Live Server 5500）会先发 OPTIONS 预检 */
  if (req.method === 'OPTIONS') { replyPreflight(res); return; }

  if (u.pathname === '/api/lan') {
    const list = lanAddrs();
    const url = list.length ? ('http://' + list[0].address + ':' + PORT + '/') : '';
    reply(res, 200, 'text/plain; charset=utf-8', url);
    return;
  }

  if (u.pathname === '/api/ping') {
    reply(res, 200, 'application/json', JSON.stringify({ ok: true, model: MODEL }));
    return;
  }

  if (u.pathname === '/api/chat' && req.method === 'POST') {
    let body = '';
    req.on('data', (c) => { body += c; if (body.length > 40000) req.destroy(); });
    req.on('end', () => {
      let msgs = [], opts = {};
      try {
        const o = JSON.parse(body || '{}');
        msgs = o.messages || [];
        opts = { model: o.model, temperature: o.temperature, max_tokens: o.max_tokens };
      } catch (e) { msgs = []; }
      if (!msgs.length) { reply(res, 200, 'application/json', JSON.stringify({ text: '' })); return; }
      askZhipu(msgs, opts, (err, text) => {
        reply(res, 200, 'application/json', JSON.stringify({ text: text || '', error: err ? String(err.message || err) : '' }));
      });
    });
    return;
  }

  if (u.pathname === '/api/chat') { reply(res, 405, 'text/plain', 'POST only'); return; }

  let p = decodeURIComponent(u.pathname);
  if (p === '/' || p === '') p = '/index.html';
  const file = path.join(ROOT, p);
  if (!file.startsWith(ROOT)) { reply(res, 403, 'text/plain', '403'); return; }
  fs.readFile(file, (e, d) => {
    if (e) { reply(res, 404, 'text/plain', '404 ' + p); return; }
    reply(res, 200, MIME[path.extname(file).toLowerCase()] || 'application/octet-stream', d);
  });
});

server.listen(PORT, () => {
  try { fs.writeFileSync(path.join(ROOT, '.server.pid'), String(process.pid)); } catch (e) {}
  const list = lanAddrs();
  console.log('');
  console.log('  矿井深处 3D · AI 商人已就位');
  console.log('  本机：    http://127.0.0.1:' + PORT + '/');
  list.forEach((a, i) => {
    console.log('  手机：    http://' + a.address + ':' + PORT + '/   (' + a.name + ')' + (i === 0 ? '  ← 手机连同一个 WiFi 用这个' : ''));
  });
  if (!list.length) console.log('  手机：    没找到局域网地址，检查一下是不是没连 WiFi');
  console.log('  模型：' + MODEL);
  console.log('');
  if (process.argv.indexOf('--noopen') < 0) {
    exec('start "" "http://127.0.0.1:' + PORT + '/"');
  }
});

function quit() {
  try { fs.unlinkSync(path.join(ROOT, '.server.pid')); } catch (e) {}
  process.exit(0);
}
process.on('SIGINT', quit);
process.on('SIGTERM', quit);
process.on('SIGHUP', quit);
