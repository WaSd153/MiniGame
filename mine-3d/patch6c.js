const fs=require('fs');
const P='C:/Users/Administartors/Doubao/chats/2026-12-19/new-chat-4/小游戏合集/mine-3d/index.html';
let t=fs.readFileSync(P,'utf8');
const log=[];
function one(n,a,b){ const i=t.indexOf(a); if(i<0){log.push('MISS '+n);return;} t=t.slice(0,i)+b+t.slice(i+a.length); log.push('ok   '+n); }

/* 前进：不管你在洞口还是隧道里，都把你带到新的最前面 */
one('devAdvance',
`  if(P.z<1){ P.x=0; P.z=frontZ+2.0; P.y=floorY(P.x,P.z); }`,
`  if(P.z>frontZ+2.0){ P.x=0; P.z=frontZ+2.0; P.y=floorY(P.x,P.z); }`);

/* 面板上写清楚 */
one('devTip',
`<div class="tip">Ctrl + Shift + · 呼出 / 收起 · 打开时游戏暂停</div>`,
`<div class="tip">顶栏「开发者」按钮 / Ctrl + Shift + · / F9 · 打开时游戏暂停</div>`);

fs.writeFileSync(P,t,'utf8');
console.log(log.join('\n'));
