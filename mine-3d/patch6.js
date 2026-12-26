const fs=require('fs');
const P='C:/Users/Administartors/Doubao/chats/2026-12-19/new-chat-4/小游戏合集/mine-3d/index.html';
let t=fs.readFileSync(P,'utf8');
const log=[];
function one(name,a,b){
  const i=t.indexOf(a);
  if(i<0){ log.push('MISS  '+name); return; }
  t=t.slice(0,i)+b+t.slice(i+a.length);
  log.push('ok    '+name);
}

/* 1) 顶栏加一个能点的「开发者」按钮 */
one('topR-btn',
'    <button id="btnSound">音效</button>',
'    <button id="btnSound">音效</button>\n    <button id="btnDev">开发者</button>');

/* 2) 按钮绑定改成 DOM 就绪后再绑（原来写在面板之前，getElementById 全是 null） */
const oldBind = t.match(/\(function\(\)\{\r?\n  function b\(id,fn\)\{[\s\S]*?\r?\n\}\)\(\);\r?\nwindow\.addEventListener\('keydown',function\(e\)\{[\s\S]*?\},true\);/);
if(!oldBind){ log.push('MISS  dev-bind-block'); }
else{
  const neu = `var devBound=false;
function bindDev(){
  if(devBound) return;
  var box=document.getElementById('panelDev');
  if(!box) return;              /* 面板还没解析出来，等下次 */
  devBound=true;
  function b(id,fn){
    var el=document.getElementById(id); if(!el) return;
    el.onclick=function(ev){
      ev.preventDefault(); ev.stopPropagation();
      try{ fn(); }catch(err){ toast('开发者：'+err.message); }
      devSync();
    };
  }
  b('devLife',function(){ DEV.life=!DEV.life; toast(DEV.life?'开发者：无限生命 开':'开发者：无限生命 关'); });
  b('devPick0',function(){ devGivePick(0); });
  b('devPick1',function(){ devGivePick(1); });
  b('devPick2',function(){ devGivePick(2); });
  b('devCoinSet',function(){ devCoin(parseInt(document.getElementById('devCoin').value,10)||0); });
  b('devCoinMax',function(){ devCoin(GOD_COST); });
  b('devHitsSet',function(){ DEV.hits=Math.max(0,parseInt(document.getElementById('devHits').value,10)||0); devApplyHits(); toast('开发者：每面墙 '+(DEV.hits>0?DEV.hits+' 下':'按镐子原本次数')); });
  b('devStepGo',function(){ var n=Math.max(1,Math.min(500,parseInt(document.getElementById('devStep').value,10)||1)); devAdvance(n); });
  b('devGod',function(){ S.god=!S.god; S.godUnlocked=true; devApplyHits(); save(); syncHud(); toast(S.god?'开发者：上帝模式 开':'开发者：上帝模式 关'); });
  b('devClose',function(){ toggleDev(); });
}
document.addEventListener('DOMContentLoaded',bindDev);
window.addEventListener('load',bindDev);

/* 顶栏那个按钮：脚本跑的时候它已经在了 */
(function(){
  var bd=document.getElementById('btnDev');
  if(bd) bd.onclick=function(){ toggleDev(); };
})();

window.addEventListener('keydown',function(e){
  if(e.ctrlKey&&e.shiftKey&&(e.code==='Backquote'||e.key==='\`'||e.key==='·'||e.key==='~')){
    e.preventDefault(); e.stopPropagation(); toggleDev(); return;
  }
  if(e.key==='F9'){ e.preventDefault(); e.stopPropagation(); toggleDev(); return; }
  if(DEV.on&&(e.key==='Escape'||e.key==='Esc')){
    e.preventDefault(); e.stopPropagation(); toggleDev();
  }
},true);`;
  t=t.replace(oldBind[0],neu);
  log.push('ok    dev-bind-block');
}

/* 3) toggleDev：打开前先确保绑定，关闭时不要把开始菜单解除暂停 */
one('toggleDev-body',
`function toggleDev(){
  DEV.on=!DEV.on;
  var el=document.getElementById('panelDev');
  if(el) el.classList.toggle('show',DEV.on);
  if(DEV.on){
    paused=true;
    if(document.pointerLockElement) document.exitPointerLock();
    devSync();
  }else{
    paused=false;
    lock();
  }
}`,
`function toggleDev(){
  DEV.on=!DEV.on;
  try{ bindDev(); }catch(e){}
  var el=document.getElementById('panelDev');
  if(el) el.classList.toggle('show',DEV.on);
  if(DEV.on){
    paused=true;
    if(document.pointerLockElement) document.exitPointerLock();
    devSync();
  }else{
    var sp=document.getElementById('panelStart');
    var startOpen=!!(sp&&sp.classList.contains('show'));
    var hp=document.getElementById('panelHelp');
    var helpOpen=!!(hp&&hp.classList.contains('show'));
    if(started&&!menuOpen&&!startOpen&&!helpOpen){ paused=false; lock(); }
  }
}`);

fs.writeFileSync(P,t,'utf8');
console.log(log.join('\n'));
