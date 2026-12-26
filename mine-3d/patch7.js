const fs=require('fs');
const P='C:/Users/Administartors/Doubao/chats/2026-12-19/new-chat-4/小游戏合集/mine-3d/index.html';
let t=fs.readFileSync(P,'utf8');
const log=[];

/* ================= 1. 隧道段：改成「从玩家身后 12 米一直铺到岩壁前面 4 米」，需要几段就长几段 ================= */
const reSeg=/function ensureSegs\(\)\{[\s\S]*?\r?\n\}\r?\n/;
const nseg=`function relinkSeg(sg,ni){
  var ng=buildSegGeom(ni);
  while(sg.children.length){
    var c=sg.children[0];
    sg.remove(c);
    if(c.geometry && c.geometry!==BLOCK_GEO) c.geometry.dispose();
  }
  while(ng.children.length){ sg.add(ng.children[0]); }
  sg.userData.i=ni;
  sg.visible=true;
  if(!sg.parent) scene.add(sg);
}
function segWindow(){
  var lo=Math.max(0,Math.floor((SEG_START-(P.z+12))/SEG_LEN));
  var hi=Math.floor((SEG_START-(Math.min(P.z,frontZ)-4))/SEG_LEN);
  if(hi<lo) hi=lo;
  if(hi-lo+1>40) lo=hi-39;
  return [lo,hi];
}
function ensureSegs(){
  var w=segWindow(), lo=w[0], hi=w[1];
  while(segs.length<hi-lo+1){
    var g0=buildSegGeom(segs.length);
    g0.userData.i=-999; g0.visible=false;
    scene.add(g0); segs.push(g0);
  }
  var taken={}, spare={}, spareList=[];
  for(var a=0;a<segs.length;a++){
    var sg=segs[a], ii=sg.userData.i;
    if(ii>=lo&&ii<=hi&&!taken[ii]){ taken[ii]=1; }
    else { spareList.push(sg); }
  }
  var sp=0;
  for(var i=lo;i<=hi;i++){
    if(taken[i]) continue;
    if(sp<spareList.length){ relinkSeg(spareList[sp++],i); }
  }
  for(;sp<spareList.length;sp++){ if(spareList[sp].visible) spareList[sp].visible=false; }
}
function segRebuildAll(){
  segs.forEach(function(sg){
    while(sg.children.length){
      var c=sg.children[0];
      sg.remove(c);
      if(c.geometry && c.geometry!==BLOCK_GEO) c.geometry.dispose();
    }
    sg.userData.i=-999; sg.visible=false;
  });
  ensureSegs();
  return segs.length;
}
function segCover(){
  /* 返回当前覆盖到的 z 区间，给开发者面板看 */
  var w=segWindow();
  return {lo:w[0],hi:w[1],a:SEG_START-w[0]*SEG_LEN,b:SEG_START-(w[1]+1)*SEG_LEN};
}
`;
if(reSeg.test(t)){ t=t.replace(reSeg,nseg); log.push('ok    ensureSegs'); }
else log.push('MISS  ensureSegs');

/* ================= 2. devAdvance 之后立刻重铺，别等下一帧 ================= */
const i2=t.indexOf('  toast(\'开发者：往前推了 \'+n+\' 面墙\');');
if(i2>=0){
  t=t.slice(0,i2)+'  ensureSegs();\n'+t.slice(i2);
  log.push('ok    devAdvance-ensure');
}else log.push('MISS  devAdvance-ensure');

/* ================= 3. 开发者面板加一行诊断 + 「重铺隧道」按钮 ================= */
const i3=t.indexOf('<div class="item" style="cursor:default"><div style="flex:1"><div class="n">上帝模式</div>');
if(i3>=0){
  const add='<div class="item" style="cursor:default"><div style="flex:1"><div class="n">隧道段</div><div class="d" id="devDiag">-</div></div><button class="dvb" id="devSegFix">重铺</button></div>\n    ';
  t=t.slice(0,i3)+add+t.slice(i3);
  log.push('ok    devDiag');
}else log.push('MISS  devDiag');

/* 诊断数据 + 重铺按钮的绑定 */
const i4=t.indexOf("  b('devClose',function(){ toggleDev(); });");
if(i4>=0){
  const add="  b('devSegFix',function(){ var n=segRebuildAll(); toast('开发者：隧道重铺 · '+n+' 段'); });\n";
  t=t.slice(0,i4)+add+t.slice(i4);
  log.push('ok    devSegFix-bind');
}else log.push('MISS  devSegFix-bind');

/* devSync 里刷新诊断文字 */
const reSync=/function devSync\(\)\{[\s\S]*?\r?\n\}/;
const nsync=`function devSync(){
  var l=document.getElementById('devLife');
  if(l){ l.textContent=DEV.life?'开':'关'; l.className='dvb'+(DEV.life?' on':''); }
  var g=document.getElementById('devGod');
  if(g){ g.textContent=S.god?'开':'关'; g.className='dvb'+(S.god?' on':''); }
  var dg=document.getElementById('devDiag');
  if(dg){
    var c=segCover();
    dg.textContent='你 '+P.z.toFixed(1)+' · 岩壁 '+frontZ.toFixed(1)+' · 铺 '+c.a.toFixed(0)+' → '+c.b.toFixed(0)+' · '+segs.length+' 段';
  }
}`;
if(reSync.test(t)){ t=t.replace(reSync,nsync); log.push('ok    devSync'); }
else log.push('MISS  devSync');

fs.writeFileSync(P,t,'utf8');
console.log(log.join('\n'));
