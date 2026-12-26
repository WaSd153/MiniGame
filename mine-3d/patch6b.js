const fs=require('fs');
const P='C:/Users/Administartors/Doubao/chats/2026-12-19/new-chat-4/小游戏合集/mine-3d/index.html';
let t=fs.readFileSync(P,'utf8');
const re=/function toggleDev\(\)\{[\s\S]*?\r?\n\}/;
const neu=`function toggleDev(){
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
}`;
if(!re.test(t)){ console.log('MISS toggleDev'); process.exit(1); }
t=t.replace(re,neu);
fs.writeFileSync(P,t,'utf8');
console.log('ok toggleDev');
