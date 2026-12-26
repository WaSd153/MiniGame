const fs=require('fs');
const G='C:/Users/Administartors/Doubao/chats/2026-12-19/new-chat-4/小游戏合集/mine-3d/';
let t=fs.readFileSync(G+'index.html','utf8');
const log=[];
function rep(name,a,b){
  const i=t.indexOf(a);
  if(i<0){ log.push('MISS  '+name); return false; }
  t=t.slice(0,i)+b+t.slice(i+a.length);
  log.push('ok    '+name); return true;
}

/* ---------- 1. 自动找 AI 服务（Live Server 5500 也能接上） ---------- */
rep('ai-base',
`var AI_ON=false, AI_CHECKED=false;
function aiPing(cb){
  try{
    fetch('/api/ping',{cache:'no-store'}).then(function(r){ return r.json(); }).then(function(j){
      AI_ON=!!(j&&j.ok); AI_CHECKED=true; aiFlagSync(); if(cb) cb();
    }).catch(function(){ AI_CHECKED=true; AI_ON=false; aiFlagSync(); if(cb) cb(); });
  }catch(e){ AI_CHECKED=true; AI_ON=false; aiFlagSync(); if(cb) cb(); }
}`,
`var AI_ON=false, AI_CHECKED=false, AI_BASE=null;
function aiBases(){
  var list=[];
  try{
    var m=location.search.match(/[?&]ai=([^&]+)/);
    if(m) list.push(decodeURIComponent(m[1]).replace(/\\/$/,''));
  }catch(e){}
  if(location.protocol==='http:'||location.protocol==='https:'){
    if(location.port==='8777'){ list.push(''); }
    else { list.push('http://127.0.0.1:8777'); list.push(''); }
  }else{
    list.push('http://127.0.0.1:8777');
  }
  return list;
}
function aiPing(cb){
  var bases=aiBases(), i=0;
  function finish(ok){
    AI_ON=!!ok; AI_CHECKED=true; aiFlagSync(); if(cb) cb();
  }
  function next(){
    if(i>=bases.length){ AI_BASE=null; finish(false); return; }
    var b=bases[i++];
    try{
      fetch(b+'/api/ping',{cache:'no-store'}).then(function(r){ return r.json(); }).then(function(j){
        if(j&&j.ok){ AI_BASE=b; finish(true); }
        else next();
      }).catch(next);
    }catch(e){ next(); }
  }
  next();
}`);

rep('ai-flag',
"    : '<b>AI 没接上</b> · 他现在只会背几句老话（双击 mine-3d 里的「启动（AI商人）.bat」）';",
"    : '<b>AI 没接上</b> · 本地服务 http://127.0.0.1:8777 没起（双击「启动（AI商人）.hta」），<br>或者你现在开的是 Live Server，服务没在跑。';");

rep('ai-chat',
`  fetch('/api/chat',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)})`,
`  fetch((AI_BASE||'')+'/api/chat',{method:'POST',headers:{'Content-Type':'text/plain;charset=UTF-8'},body:JSON.stringify(body)})`);

fs.writeFileSync(G+'index.html',t,'utf8');
console.log(log.join('\n'));

/* ---------- 2. 服务端补 OPTIONS 预检 ---------- */
let s=fs.readFileSync(G+'ai-server.js','utf8');
const slog=[];
function srep(name,a,b){
  const i=s.indexOf(a);
  if(i<0){ slog.push('MISS  '+name); return; }
  s=s.slice(0,i)+b+s.slice(i+a.length);
  slog.push('ok    '+name);
}
srep('cors-headers',
`function reply(res, code, type, data) {
  res.writeHead(code, {
    'Content-Type': type,
    'Access-Control-Allow-Origin': '*',
    'Cache-Control': 'no-store'
  });
  res.end(data);
}`,
`function reply(res, code, type, data) {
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
}`);

srep('options-route',
`  const u = new URL(req.url, 'http://127.0.0.1');
`,
`  const u = new URL(req.url, 'http://127.0.0.1');

  /* 跨端口调用（比如 Live Server 5500）会先发 OPTIONS 预检 */
  if (req.method === 'OPTIONS') { replyPreflight(res); return; }
`);

fs.writeFileSync(G+'ai-server.js',s,'utf8');
console.log(slog.join('\n'));
