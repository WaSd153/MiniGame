const fs=require('fs');
const P='C:/Users/Administartors/Doubao/chats/2026-12-19/new-chat-4/小游戏合集/mine-3d/index.html';
let t=fs.readFileSync(P,'utf8');
const log=[];

/* 1) 声明里加上 AI_BASE */
if(t.indexOf('var AI_ON=false, AI_CHECKED=false;')>=0){
  t=t.replace('var AI_ON=false, AI_CHECKED=false;','var AI_ON=false, AI_CHECKED=false, AI_BASE=null;');
  log.push('ok    ai-decl');
}else log.push('MISS  ai-decl');

/* 2) 整个 aiPing 换掉 */
const re=/function aiPing\(cb\)\{[\s\S]*?\n\}\r?\nfunction aiFlagSync\(\)\{/;
const neu=`function aiBases(){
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
}
function aiFlagSync(){`;
if(re.test(t)){
  t=t.replace(re,neu);
  log.push('ok    aiPing');
}else log.push('MISS  aiPing');

fs.writeFileSync(P,t,'utf8');
console.log(log.join('\n'));
