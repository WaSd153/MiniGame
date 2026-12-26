// Browser gestures own cursor lock and Web Audio activation. The renderer reads the
// input buffers from Update, outside the browser's event dispatch stack.
'use strict'
;(() => {
// The game clock. 自動 follows Taipei time. 營運中 and 收班後 shift the clock by whole
// hours into service (12:30–18:20) or into the closed hours (00:55–05:40), so the
// timetable, boards, lighting and the phone all agree. The shift only changes when
// the shifted time leaves that window. Storage is optional.
const clock=(()=>{
  const key='bl12.clock',H=3600000,listeners=new Set()
  let mode='auto',offset=0
  try{const saved=localStorage.getItem(key);if(saved==='day'||saved==='night')mode=saved}catch{}
  // (2026-12-20) 跨年倒數 moves the clock to Dec 31 23:58:00 of this (Taipei) year and lets it run on from there.
  // New Year's night runs all night (src/newyear/hours.ts), so 收班後 then goes on to the night after.
  const newYear=y=>Date.UTC(y,0,1)-8*H
  const allNight=ms=>{const y=new Date(ms+8*H).getUTCFullYear();return [y,y+1].some(n=>ms>=newYear(n)-65400000&&ms<newYear(n)+89400000)}
  const countdown=real=>newYear(new Date(real+8*H).getUTCFullYear()+1)-120000-real
  try{
    const saved=/^newyear:(-?\d+)$/.exec(localStorage.getItem(key)||'')
    // Kept across a reload until 06:00 on the shifted New Year's Day.
    if(saved){const shifted=Date.now()+ +saved[1],y=new Date(shifted+20*H).getUTCFullYear();if(shifted<newYear(y)+6*H&&allNight(shifted)){mode='newyear';offset=+saved[1]}else localStorage.removeItem(key)}
  }catch{}
  const minute=ms=>((ms+8*H)%86400000+86400000)%86400000/60000
  const open=m=>m>=380||m<30,shut=m=>m>=55&&m<340
  function fit(real,fresh){
    if(mode==='auto'){offset=0;return}
    if(mode==='newyear'){if(fresh)offset=countdown(real);return}
    const inside=mode==='day'?open:shut
    if(!fresh&&inside(minute(real+offset))&&!(mode==='night'&&allNight(real+offset)))return
    const m=minute(real)
    // 營運中 moves 00:30–06:20 forward 12 hours. 收班後 moves the hour to 01:xx.
    offset=inside(m)&&!(mode==='night'&&allNight(real))?0:mode==='day'?12*H:Math.round((60+m%60-m+1440)%1440)*60000
    if(mode==='night'&&allNight(real+offset))offset+=24*H
  }
  return {
    get mode(){return mode},
    now(){const real=Date.now();fit(real,false);return real+offset},
    set(value){
      // (2026-12-20) Choosing 跨年倒數 again starts the countdown over.
      if(!['auto','day','night','newyear'].includes(value)||value===mode&&value!=='newyear')return
      mode=value;fit(Date.now(),true)
      try{if(mode==='auto')localStorage.removeItem(key);else localStorage.setItem(key,mode==='newyear'?'newyear:'+offset:mode)}catch{}
      for(const f of listeners)try{f(mode)}catch{}
    },
    listen(f){listeners.add(f)},
    // (2026-12-20) New Year's night: the station stays open until Jan 1 05:50 (the phone's 末班車 texts).
    allNight(){const ms=this.now(),y=new Date(ms+20*H).getUTCFullYear();return ms>=newYear(y)-65400000&&ms<newYear(y)+21000000}
  }
})()
window.bl12Clock=clock
// The browser owns fetch deadlines, including the response body. The simulation
// pulls at most one small snapshot per feed outside event callbacks.
// Nothing here is awaited by the loader, audio, phone or rendering.
function feed(interval,limit){
  let active,ready=null,due=0,misses=0,until=0
  function done(valid){
    misses=valid?0:Math.min(5,misses+1)
    const delay=valid?interval:Math.min(240000,interval*2**misses)*(1+Math.random()*.15)
    due=Math.max(performance.now()+delay,until)
  }
  async function request(url){
    const ctl=new AbortController()
    active=ctl
    const timer=setTimeout(()=>{
      if(active!==ctl)return
      active=null;done(false);ctl.abort()
    },8000)
    try{
      const res=await fetch(url,{credentials:'omit',cache:'no-store',signal:ctl.signal})
      if(active!==ctl)return
      if(!res.ok){
        const value=res.headers.get('Retry-After')
        const ms=/^\d+$/.test(value)?Number(value)*1000:Date.parse(value)-Date.now()
        if(Number.isFinite(ms)&&ms>0)until=performance.now()+ms
        throw Error()
      }
      if(Number(res.headers.get('Age'))>45||Number(res.headers.get('Content-Length'))>limit||!res.body)throw Error()
      const reader=res.body.getReader(),decoder=new TextDecoder()
      let size=0,text=''
      while(active===ctl){
        const {value,done}=await reader.read()
        if(done)break
        if((size+=value.byteLength)>limit)throw Error()
        text+=decoder.decode(value,{stream:true})
      }
      if(active!==ctl)return
      text+=decoder.decode()
      const data=JSON.parse(text),rows=Array.isArray(data)?data:data?.features
      if(!Array.isArray(rows)||!rows.length||rows.length>128)throw Error()
      // Keep unknown fields and nested values out of the feed parser.
      const scalar=v=>typeof v==='string'||Number.isFinite(v)
      if(Array.isArray(data)){
        const clean=rows.filter(r=>typeof r?.destinationStationId==='string'&&scalar(r.estimateTime)&&
          (r.secondsAgo==null||Number.isInteger(r.secondsAgo)&&r.secondsAgo>=0&&r.secondsAgo<=45)&&
          (r.updateTime==null||typeof r.updateTime==='string'))
        if(!clean.length)throw Error()
        text=JSON.stringify(clean,['destinationStationId','estimateTime','secondsAgo','updateTime'])
      }else{
        const keys=['cid','next_stationid','car1','car2','car3','car4','car5','car6','data_time']
        if(typeof data.timeStamp!=='string')throw Error()
        const features=rows.filter(r=>r?.properties&&keys.every(k=>r.properties[k]==null||scalar(r.properties[k])))
        text=JSON.stringify({timeStamp:data.timeStamp,features},['timeStamp','features','properties',...keys])
      }
      ready={text,at:Date.now()}
      if(Array.isArray(data))window.bl12Board=ready
    }catch{
      if(active===ctl){done(false);ctl.abort()}
    }finally{
      if(active===ctl)active=null
      clearTimeout(timer)
    }
  }
  return {done,poll(url){
    if(ready){
      const {text,at}=ready;ready=null
      if(Math.abs(Date.now()-at)<9000)return text
      done(false)
    }
    if(window.platform&&!document.hidden&&!active&&performance.now()>=due)request(url).catch(()=>done(false))
    return null
  },cancel(){
    active?.abort();active=ready=null
    due=Math.max(until,misses?due:0)
  }}
}
window.bl12Feeds=[feed(15000,32768),feed(40000,131072)]

// (2026-12-20) 外掛 App (phone/cheat.js) 的即時參數：玩家速度、視角靈敏度、畫面亮度、世界音量。
const hack=window.bl12Hack=Object.assign({speed:1,look:1,bright:100,worldVolume:1,fov:0,infExt:false,dlss:1},window.bl12Hack)
let worldGain=null
function applyWorldVolume(){if(worldGain){try{worldGain.gain.value=hack.worldVolume}catch{}}}
window.bl12WorldVolume=v=>{hack.worldVolume=Math.max(0,Math.min(1,+v||0));applyWorldVolume()}
// The station mixer sets its own master gain every frame, so an inserted gain between the mixer's
// output and the speakers is the one place a world-volume slider can live. Any node that connects
// straight to an AudioContext destination goes through a gain of its own (1 by default); the world
// context handed to bl12Bind claims its gain below.
const mixGains=new WeakMap()
if(window.AudioNode){
  const nativeConnect=AudioNode.prototype.connect
  AudioNode.prototype.connect=function(dest,...rest){
    try{
      if(typeof AudioDestinationNode!=='undefined'&&dest instanceof AudioDestinationNode&&this.context&&this.context instanceof AudioContext){
        let g=mixGains.get(this.context)
        if(!g){g=this.context.createGain();g.gain.value=1;mixGains.set(this.context,g)}
        nativeConnect.call(this,g)
        return nativeConnect.call(g,dest)
      }
    }catch{}
    return nativeConnect.call(this,dest,...rest)
  }
}

const canvas=document.getElementById('game')
const boot=window.stationLoad
if(boot.failed)return
if(!window.bl12Ads){boot.fail('Station scripts unavailable');return}
const ads=window.bl12Ads
const pad=document.getElementById('pad'),stick=document.getElementById('stick')
const volume=document.getElementById('volume'),body=document.body
// (2026-12-20) 電腦/手機偵測：只有真正的行動裝置（手機、平板）才顯示觸控搖桿等手機介面；
// 電腦（包含帶觸控螢幕的筆電）一律當作桌機，不顯示 #pad。
const coarse=matchMedia('(pointer:coarse)').matches
const mobileUA=/Android|iPhone|iPad|iPod|Mobile|HarmonyOS|OpenHarmony/i.test(navigator.userAgent)
const touchDevice=mobileUA||(coarse&&navigator.maxTouchPoints>0&&Math.min(screen.width,screen.height)<=820)
body.classList.toggle('touch',touchDevice)
window.bl12Device={mobile:!!touchDevice,coarse,maxTouchPoints:navigator.maxTouchPoints}
const axes=window.bl12Touch=[0,0,0,0,0,0,0,0,0,0,touchDevice?1:0]
const motion=matchMedia('(prefers-reduced-motion: reduce)')
let steady=null
function syncMotion(){axes[34]=Number(steady??motion.matches)}
motion.addEventListener?.('change',syncMotion)
syncMotion()
const MOVE_X=0,MOVE_Y=1,YAW=2,PITCH=3,ACTIVE=4,LOCK=5,RUNNING=6,RECOVERY=7,MUTE=8,FAST=9
let audio, away=document.hidden, muted=false, failures=0, retryId=0, checkedAt=0, wasInterrupted=false
// iPhone Safari can hand back a context after a background tab that never sounds
// again: resume() stays pending, or it reports running with a stopped clock. From
// the return until the context runs with its clock moving, the next real tap, click
// or key replaces it with a fresh one made inside that gesture (src/audio.ts).
let rebuildAudio, rebuilding=false, doubt=null, rebuilds=0, left=false
let heardDay=false, nightClock, nightRebuilds=0
let closed=false, torch=false, restoreLamp=false, start=-1, end=-1, cutoff, parkTimer
const screen={x:0,y:0,w:0,h:0}
// The simulation owns occupancy, world hit tests and food. JS supplies discrete
// and held commands and the same touch targets and shortcuts on desktop and phone.
let onboard=false,meal=-1,canSit=false,atSeat=false
const $ride=id=>document.getElementById(id)
const chair=$ride('chair'),bite=$ride('bite'),toss=$ride('toss')
function order(n,x,y){
  if(!onboard&&((n<3&&!canSit&&!atSeat)||n===6||n===7))return
  if(n===5||n===8)endBite(true)
  axes[43]=n
  if(n===2){axes[44]=x/canvas.clientWidth;axes[45]=y/canvas.clientHeight}
  canvas.focus({preventScroll:true})
}
chair.onclick=()=>order(1)
// (2026-12-18) Throw what is in hand: at the rider under the screen centre, else on the floor (src/player/litter.ts).
toss.onclick=()=>order(8)
// (2026-12-18) Breakfast is ordered on the phone (早點到, phone/delivery.js), no bag: the app asks for the drop
// (21–26) and the game brings it down as soon as the hands are free. A lit torch is put down for it and comes
// back once the breakfast is gone, as the bag used to do.
function deliver(id){
  endBite(true)
  if(torch){restoreLamp=closed;setLight(false)}
  axes[43]=20+id
}
function openFood(){
  const p=window.bl12Phone
  if(!p)return
  if(document.pointerLockElement)document.exitPointerLock()
  p.food.open()
}

// A hold is sampled by the game when a gesture ends. A short tap starts
// immediately and stays a single action even on a low frame rate phone.
let biteSource=null,dwell=0
function endBite(cancel=false){
  clearTimeout(dwell);dwell=0
  if(cancel&&axes[43]===4)axes[43]=0
  biteSource=null;axes[46]=0
  bite.classList.remove('held')
}
function startBite(source){
  if(meal<1||axes[35]||biteSource!==null)return
  biteSource=source;axes[46]=meal
  bite.classList.add('held')
  order(4)
}
function holdScene(press){
  if(meal<1||!press||axes[35]||biteSource!==null)return
  const id=meal
  clearTimeout(dwell)
  dwell=setTimeout(()=>{
    if((press===mousePress||press===tap)&&!press.moved&&meal===id){
      press.held=true;startBite(press)
    }
  },275)
}
function leaveScene(press,cancel=false){
  if(press&&press===biteSource)endBite(cancel)
  else {clearTimeout(dwell);dwell=0}
}
bite.addEventListener('pointerdown',e=>{
  if(e.button!==0||biteSource!==null)return
  e.preventDefault()
  bite.setPointerCapture(e.pointerId)
  startBite(e.pointerId)
})
bite.addEventListener('pointermove',e=>{
  if(e.pointerId!==biteSource)return
  const r=bite.getBoundingClientRect()
  if(e.clientX<r.left-14||e.clientX>r.right+14||e.clientY<r.top-14||e.clientY>r.bottom+14)endBite(true)
})
for(const kind of ['pointerup','pointercancel','lostpointercapture'])
  bite.addEventListener(kind,e=>{if(e.pointerId===biteSource)endBite(kind!=='pointerup')})
bite.addEventListener('contextmenu',e=>e.preventDefault())
// Enter and screen reader activation do not produce pointer events.
bite.onclick=e=>{if(e.detail===0&&meal>0&&biteSource===null)order(4)}
function rideTap(x,y){
  if(window.bl12Memorial?.blocks('tap')||window.bl12Duel?.blocks('tap'))return false
  if(axes[35]||(!onboard&&!canSit&&meal<0))return false
  if(meal>0&&!airborne){order(4);return true}
  if(!atSeat&&canSit&&y>canvas.clientHeight*.46){order(2,x,y);return true}
  return false
}
// The ride array (src/journey.ts): [106] the hands (0 free, 1 food, 2 an empty), [107] the order (1 waiting, 2 in the air).
const state=new Float32Array(108)
let uiState,airborne=false
window.bl12Ride=data=>{
  state.set(data)
  onboard=data[0]>=0
  canSit=data[6]>=0
  atSeat=(data[5]>=0||data[7]>0)
  const available=data[47]>0
  const oldMeal=meal
  meal=available?data[20]:-1
  airborne=data[107]===2
  if(oldMeal!==meal){
    endBite(true)
    if(meal<0&&restoreLamp){
      restoreLamp=false
      if(closed&&!axes[35])setLight(true)
    }
  }
  if(!window.bl12Trip)window.bl12Trip=state
  // Subtitles: src/captions.ts.
  const ui=Number(onboard)+2*canSit+4*atSeat+8*available+16*(meal+1)+128*data[21]+1024*data[22]+2048*airborne
  if(uiState!==ui){
    uiState=ui
    body.classList.toggle('onboard',onboard)
    chair.hidden=!atSeat&&!canSit
    chair.classList.toggle('up',atSeat)
    chair.setAttribute('aria-label',atSeat?'起身':'坐下')
    chair.title=(atSeat?'起身':'坐下')+' (C)'
    chair.querySelector('span').textContent=atSeat?'起身':'坐下'
    // In the air the parcel isn't in hand yet: the bite button waits for the catch.
    bite.hidden=meal<=0||airborne
    body.classList.toggle('holding',meal>0)
    bite.classList.toggle('busy',!data[22])
    bite.title=!data[21]?(meal===6?'點一下插吸管，按住直接喝':'點一下拆開，按住直接吃'):
      meal===6?'點一下喝一口，按住連續喝':'點一下吃一口，按住繼續吃'
    bite.setAttribute('aria-description',bite.title)
    bite.setAttribute('aria-label',meal===6?'按住喝':'按住吃')
    body.classList.toggle("breakfast",meal>=0)
    extras=''
  }
  breakfastExtras(data)
  eatSlots()
  if(meal>0)bite.style.setProperty('--step',data[100]===3||data[100]===4?String(data[101]):'0')
}
// (2026-12-18) The eat and throw buttons keep both their slots from the order (早點到 sets foodOrder) through the
// drop and the meal until the empty is gone. The row: [seat][alarm] [mouth][throw] [spray][throw it][take / put
// back] [phone]. What can come and go mid-meal (seat, alarm) sits left of the pair, so nothing in the row moves
// under a finger; the fire extinguisher's buttons, right of it, are offered only to empty hands and never move when
// the pair goes. After the throw the two slots stay until the phone goes up or no seat or alarm is left for their
// going to shift (station.css: .eatSlots).
let slots=false
const passing=['chair','alarm','serviceBell']
function eatSlots(){
  if(meal>0||state[106]>0||state[107]>0||body.classList.contains('foodOrder'))slots=true
  else if(slots&&(body.classList.contains('raised')||!passing.some(id=>{const b=$ride(id);return b&&!b.hidden})))slots=false
  body.classList.toggle('eatSlots',slots)
}
// (2026-12-18) The throw button and its aim mark; once only the empty is left the bite button goes.
let extras=''
function breakfastExtras(data){
  const aim=meal>0?data[102]:0,use=meal>0?data[105]:0
  const key=[aim,use,meal].join()
  if(key===extras)return
  extras=key
  toss.hidden=!aim
  toss.classList.toggle('target',aim===2)
  toss.setAttribute('aria-label',aim===2?'丟向乘客':'丟地上')
  toss.title=toss.getAttribute('aria-label')+' (T)'
  body.classList.toggle('tossing',aim>0)
  body.classList.toggle('tossTarget',aim===2)
  if(meal>0&&use===3){
    bite.hidden=true
    endBite(true)
  }
}

// The hours come from the same timetable used by the simulation. Suppress a queued
// Safari resume if it fires before the first frame after an overnight sleep.
function quiet(){
  const minute=(Math.floor(clock.now()/60000)+480)%1440
  return !onboard&&(closed||(minute>=start&&minute<end))
}
function park(){
  clearTimeout(parkTimer);parkTimer=0
  if(quiet()&&audio?.state==='running'){
    wasInterrupted=true
    try{audio.suspend().catch(()=>{})}catch{}
  }
}
function silence(){
  mobileWeb.playback("station",false)
  clearTimeout(retryId);checkedAt++
  axes[RUNNING]=0
  if(audio?.state!=='running')return
  // A sleeping tab may still have active audio when the deadline fires.
  if(document.hidden||!closed){park();return}
  // The mixer has already stopped all sources here. Allow its 400 ms startup
  // retry to retire before parking the now silent mixer for the night.
  if(!parkTimer)parkTimer=setTimeout(park,850)
}
function setLight(on){
  if(on&&meal>=0){endBite(true);axes[43]=5}
  torch=!!on
  axes[36]=+torch
  // Control Center can close before the next handset clock tick.
  const phone=window.bl12Phone
  if(phone?.page==='torch')phone.torch.refresh()
}
function onPhone(x,y){
  if(meal>=0||axes[35]||(!closed&&!torch)||axes[LOCK]||screen.w<=0)return false
  const box=canvas.getBoundingClientRect()
  return Math.abs(x-box.left-screen.x*box.width)<=Math.max(22,screen.w*box.width)&&
         Math.abs(y-box.top-screen.y*box.height)<=Math.max(22,screen.h*box.height)
}
// (2026-12-20) The torch's brightness, 1 (dim, short) to 5 (bright, far), set in the 手電筒 app (phone/torch.js);
// 4 is the torch as it always was. The game reads 0 while the torch is off.
let lampLevel=4
window.bl12Torch=(x,y,w,h)=>{
  screen.x=x;screen.y=y;screen.w=w;screen.h=h
  return torch?lampLevel:0
}
window.bl12Hours=(night,from,to)=>{
  start=from;end=to
  closed=night;body.classList.toggle('closed',night)
  window.bl12Board=null
  restoreLamp=night&&meal>=0
  screen.w=0;setLight(night&&!restoreLamp)
  clearTimeout(cutoff);clearTimeout(parkTimer);parkTimer=0
  if(closed){
    // Closing on a player who's already listening must not wait for another gesture. Only the
    // daytime mixer parks. The existing handset output carries the whole overnight scene.
    if(!muted&&!away&&(audio?.state==='running'||heardDay))window.bl12Phone?.a.sound.enable()
    silence()
  }else{
    // Web Audio can continue after a tab stops drawing frames.
    const day=86400000,t=(clock.now()+28800000)%day
    cutoff=setTimeout(()=>{if(quiet())silence()},(from*60000-t+day)%day+1)
    returned()
  }
  updateButton()
  window.bl12Phone?.update('hours')
  nightPhone()
}
// After closing the phone is the light: lowered, it stays in hand with the torch on (src/journey.ts walk).
// (2026-12-20) 收班後的北車 (src/night): the station no longer raises it when the lights go out (or on a night
// start), so it no longer lowers it in the morning either; the player raises it to film. The day is unchanged.
let raisedForNight=false
function nightPhone(){
  if(!window.bl12Phone)return
  raisedForNight=closed
}
function updateButton(){
  volume.classList.toggle('off',muted)
  const title=muted?'開啟聲音':'靜音'
  volume.setAttribute('aria-label',title);volume.title=title
  volume.setAttribute('aria-pressed',String(!muted))
}
function stateChanged(){
  if(!audio)return
  const running=audio.state==='running'
  // A tap can both start playback and open a poster link. On Safari the
  // first resume can finish after the station tab has already disappeared.
  if(quiet()){silence();return}
  if(running&&(document.hidden||muted||away)){
    axes[RUNNING]=0;wasInterrupted=true
    try{audio.suspend().catch(()=>{})}catch{}
    updateButton()
    return
  }
  axes[RUNNING]=running?1:0
  if(running){
    heardDay=true
    if(wasInterrupted)axes[RECOVERY]++
    wasInterrupted=false
    failures=0;clearTimeout(retryId)
  }else{
    wasInterrupted=true
    if(!document.hidden&&!away&&!muted&&failures<3){
      clearTimeout(retryId);retryId=setTimeout(()=>wake(false),350+400*failures)
    }
  }
  updateButton()
}
function unproven(){
  if(!audio||!doubt)return false
  if(audio.state==='running'&&audio.currentTime>doubt.t+.05){doubt=null;return false}
  return performance.now()-doubt.at>150
}
function wake(gesture,activation=gesture){
  if(muted||away||document.hidden||boot.failed)return
  if(gesture)failures=0
  const handset=window.bl12Phone?.a.sound
  if(quiet()){
    if(!handset||!gesture)return
    // Use the same trusted pointer-up, touch-end, click and key activations as the daytime mixer.
    // A WebKit route change can leave 'running' with a frozen clock, or a pending resume().
    const ctx=handset.ctx
    if(activation&&ctx&&nightClock?.ctx===ctx&&performance.now()-nightClock.at>400&&
       ctx.currentTime<=nightClock.t+.004&&nightRebuilds<2){
      nightRebuilds++;handset.rebuild()
    }else if(!ctx||ctx.state!=='running'||!handset.output.gain.value)handset.enable()
    const live=handset.ctx
    if(live&&(!nightClock||live!==nightClock.ctx||live.currentTime>nightClock.t+.004)){
      nightClock={ctx:live,t:live.currentTime,at:performance.now()}
    }
    return
  }
  mobileWeb.playback('station')
  if(activation&&rebuildAudio&&rebuilds<2&&unproven()){
    rebuilds++
    rebuilding=true;rebuildAudio();rebuilding=false
    handset?.rebuild()
    doubt={t:audio.currentTime,at:performance.now()}
  }else if(handset?.ctx&&handset.ctx.state!=='running')handset.enable()
  if(!audio)return
  if(audio.state==='closed'){updateButton();return}
  if(audio.state!=='running'){
    if(!gesture&&failures>=3)return
    failures++
    // Call resume synchronously inside the actual gesture, including touchend.
    // Safari may defer a foreground resume until the next user activation.
    try{audio.resume().then(stateChanged,updateButton)}catch{updateButton()}
    updateButton()
  }else if(!axes[RUNNING]||gesture)stateChanged()
}
function returned(){
  away=document.hidden
  if(left&&!away&&audio){left=false;rebuilds=0;doubt={t:audio.currentTime,at:performance.now()}}
  const phone=window.bl12Phone?.a.sound
  if(!muted&&!away&&phone?.ctx)phone.enable()
  if(quiet()){
    if(!away&&phone?.ctx){
      nightClock={ctx:phone.ctx,t:phone.ctx.currentTime,at:performance.now()}
      nightRebuilds=0
    }
    silence();return
  }
  if(muted||!audio||document.hidden)return
  failures=0;wake(false)
  // Safari can report running with a frozen clock after a route interruption.
  // Only rebuild that transport if its actual sample clock stopped advancing.
  const mark=++checkedAt, t=audio.currentTime
  setTimeout(()=>{
    if(mark!==checkedAt||document.hidden||muted||quiet())return
    if(audio.state!=='running'){wake(false);return}
    if(audio.currentTime<=t+.004){
      try{audio.suspend().then(()=>wake(false),()=>{})}catch{}
    }
  },650)
}
window.bl12Bind=(ctx,rebuild)=>{
  audio?.removeEventListener('statechange',stateChanged)
  audio=ctx;axes[ACTIVE]=1;rebuildAudio=rebuild
  // (2026-12-20) 認出車站主混音器的那顆總音量 gain，套用「世界音量」滑桿。
  worldGain=ctx?(mixGains.get(ctx)||null):null
  applyWorldVolume()
  if(audio){audio.addEventListener('statechange',stateChanged);stateChanged();if(!rebuilding)wake(false)}
  updateButton()
}
function toggleSound(){
  muted=!muted
  nightClock=undefined
  axes[MUTE]=Number(muted)
  if(!muted)wake(true)
  else{
    checkedAt++;clearTimeout(retryId)
    axes[RUNNING]=0
    mobileWeb.playback('station',false)
    audio?.suspend().catch(()=>{})
    window.bl12Phone?.a.sound.suspend()
  }
  updateButton()
  window.bl12Phone?.center.refresh()
}
// Resume on any press. Only a user activation (HTML's list, which Safari follows)
// may replace a context that did not come back.
const activation=e=>e.type==='touchend'||e.type==='click'||e.type==='keydown'||e.type==='mousedown'||
  e.type==='pointerdown'&&e.pointerType==='mouse'||e.type==='pointerup'&&e.pointerType!=='mouse'
for(const name of ['touchstart','pointerdown','pointerup','mousedown','touchend','click','keydown'])window.addEventListener(name,e=>{
  if(e.isTrusted&&e.code!=='KeyV'&&!e.target.closest?.('#volume,[for=volume]'))wake(true,activation(e))
},{passive:true,capture:true})
volume.addEventListener('click',()=>{toggleSound();canvas.focus({preventScroll:true})})
function pointerLock(){
  axes[LOCK]=Number(document.pointerLockElement===canvas)
  axes[YAW]=axes[PITCH]=0
  body.classList.toggle('locked',!!axes[LOCK])
  leaveScene(mousePress,true)
  mousePress=null
  // A delayed grant can arrive with the phone up or breakfast in hand: both need a cursor.
  if(axes[LOCK]&&(axes[35]||meal>=0))document.exitPointerLock()
  else if(axes[LOCK])canvas.focus()
}
document.addEventListener('pointerlockchange',pointerLock)
document.addEventListener('pointerlockerror',pointerLock)
// (2026-12-20) 收起手機時把滑鼠鎖回遊戲畫面（桌機限定；手機/平板不需要）。
function relock(){
  if(touchDevice||axes[LOCK]||axes[35]||document.hidden)return
  try{canvas.requestPointerLock?.()?.catch?.(()=>{})}catch{}
}
let mousePress
canvas.addEventListener('pointerdown',e=>{
  canvas.focus({preventScroll:true})
  // (2026-12-19) 博愛座保衛戰 (src/duel): in the fight the left button charges; nothing else happens on the view.
  if(window.bl12Duel?.pointer(e,true))return
  if(e.pointerType==='mouse'&&e.button===0&&!ads.leaving()){
    if(!axes[LOCK])canvas.setPointerCapture(e.pointerId)
    mousePress={id:e.pointerId,x:e.clientX,y:e.clientY,lastX:e.clientX,lastY:e.clientY,moved:!!axes[35],
      phone:onPhone(e.clientX,e.clientY),ad:ads.point(e.clientX,e.clientY)}
    if(!mousePress.ad?.kind)holdScene(mousePress)
    else if(window.bl12Hands)e.stopImmediatePropagation()
  }
})
function cancelMouse(e){if(e.pointerId===mousePress?.id){leaveScene(mousePress,true);mousePress=null}}
canvas.addEventListener('pointercancel',cancelMouse)
canvas.addEventListener('lostpointercapture',cancelMouse)
canvas.addEventListener('pointermove',e=>{
  const p=mousePress
  if(!p||p.id!==e.pointerId||axes[LOCK])return
  if(!p.moved&&Math.hypot(e.clientX-p.x,e.clientY-p.y)<=4)return
  if(!p.moved)leaveScene(p,true)
  p.moved=true
  const scale=(axes[34]?79.52:112)/Math.min(canvas.clientWidth,canvas.clientHeight)
  axes[YAW]+=(e.clientX-p.lastX)*scale;axes[PITCH]-=(e.clientY-p.lastY)*scale
  p.lastX=e.clientX;p.lastY=e.clientY
})
canvas.addEventListener('pointerup',e=>{
  if(window.bl12Duel?.pointer(e,false))return
  if(e.pointerId!==mousePress?.id)return
  const press=mousePress;mousePress=null
  leaveScene(press)
  if(press.moved||press.held||axes[35])return
  if(e.pointerType!=='mouse'||e.button!==0||!press||!window.platform)return
  if(Math.hypot(e.clientX-press.x,e.clientY-press.y)>4)return
  // A person can step in front of the same print between down and up.
  // A cancelled visit must not incidentally capture the mouse.
  if(press.ad?.kind){ads.tap(press.ad,e.clientX,e.clientY);return}
  if(axes[LOCK]&&(onboard||canSit||meal>=0)){
    // A captured pointer reports its old lock location. Aim with the
    // centre of the view, even when the last click was on the platform.
    rideTap(canvas.clientWidth*.5,canvas.clientHeight*.5)
    return
  }
  if(press.phone){setLight(!torch);return}
  if(rideTap(e.clientX,e.clientY))return
  if(press.ad&&!onboard){ads.tap(press.ad,e.clientX,e.clientY);return}
  if(axes[LOCK])return
  // Browsers in restricted frames keep drag look if pointer lock is denied.
  try{canvas.requestPointerLock?.()?.catch?.(pointerLock)}catch{pointerLock()}
})
document.addEventListener('mousemove',e=>{
  if(!axes[LOCK])return
  const dx=e.movementX||0,dy=e.movementY||0
  const sensitivity=(axes[34] ? .074 : .106)*hack.look
  axes[YAW]+=dx*sensitivity;axes[PITCH]-=dy*sensitivity
})
canvas.addEventListener('contextmenu',e=>e.preventDefault())
let move=null,look=null,tap=null
function center(){
  pad.classList.remove('engaged')
  pad.style.left=pad.style.top=pad.style.bottom=''
  stick.style.transform=''
  axes[MOVE_X]=axes[MOVE_Y]=axes[FAST]=0;move=null
}
function reset(){
  endBite(true)
  center();look=null;mousePress=null;tap=null;ads.reset()
  clearKeys();axes[YAW]=axes[PITCH]=0
}
function beginMove(t){
  const x=t.clientX,y=t.clientY,r=pad.getBoundingClientRect(),radius=r.width/2
  let a=r.left+radius,b=r.top+radius
  if(Math.hypot(x-a,y-b)>radius*1.16){
    a=x;b=y
    pad.style.left=(x-radius)+'px';pad.style.top=(y-radius-pad.offsetHeight+r.height)+'px';pad.style.bottom='auto'
  }
  pad.classList.add('engaged')
  move={id:t.identifier,x:a,y:b,r:radius*.63}
  steer(t)
}
function steer(t){
  const dx=t.clientX-move.x,dy=t.clientY-move.y,d=Math.hypot(dx,dy)
  const x=dx/Math.max(.1,d),y=dy/Math.max(.1,d),r=Math.min(move.r,d)
  const power=Math.max(0,Math.min(1,(d/move.r-.10)/.9))
  axes[MOVE_X]=x*power;axes[MOVE_Y]=-y*power
  axes[FAST]=d>move.r*2.08?1:0
  stick.style.transform='translate3d('+x*r+'px,'+y*r+'px,0)'
}
// Reserve a possible visit until it resolves as a tap or a gesture. A
// deliberate swipe (including one that returns to its starting position)
// or a second finger hands the original position back to the controls.
function startGesture(id,x,y,left){
  if(left&&!move)beginMove({identifier:id,clientX:x,clientY:y})
  else if(!look)look={id,x,y}
}
function releaseTap(){
  const q=tap;leaveScene(q,true);tap=null
  if(q)startGesture(q.id,q.x,q.y,q.left)
}
function touch(e){
  if(e.type==='touchcancel'&&e.target===canvas){leaveScene(tap,true);tap=null}
  // A thumb on the walking stick is independent of a food tap or hold.
  // Keep cancelling ordinary world taps when starting a multi-touch drag.
  if(e.touches.length>1&&tap&&meal<0)releaseTap()
  if(e.target!==canvas)return
  // (2026-12-19) 博愛座保衛戰: no walking, looking or tapping on the view during the fight (a tap skips the K.O.).
  if(window.bl12Duel?.blocks('touch')){
    e.stopImmediatePropagation();if(e.cancelable)e.preventDefault()
    if(move)center();look=null;if(tap){leaveScene(tap,true);tap=null}
    return
  }
  // Keep native touch entrypoints out of JSPI callbacks. Our own
  // audio unlock below runs before propagation is stopped.
  e.stopImmediatePropagation()
  if(e.cancelable)e.preventDefault()
  const width=canvas.clientWidth,size=Math.min(width,canvas.clientHeight)
  for(const t of e.changedTouches){
    const id=t.identifier,x=t.clientX,y=t.clientY
    if(e.type==='touchstart'){
      if(touchDevice)body.classList.add('touch')
      const r=pad.getBoundingClientRect()
      const onPad=Math.hypot(x-(r.left+r.width*.5),y-(r.top+r.height*.5))<r.width*.58
      const hit=!axes[35]&&ads.touchDown(x,y)
      const poster=(hit?.kind||!onboard&&meal<0)&&hit
      const left=onPad||(!axes[35]&&x<width*.44)
      const phone=onPhone(x,y)
      const foodFinger=meal>=0&&move&&!tap&&!left&&!look
      if((e.touches.length===1||foodFinger)&&!onPad&&(phone||poster||(onboard||canSit||meal>=0)&&!axes[35])){
        tap={id,x,y,left,poster,phone,start:performance.now()}
        if(!poster?.kind)holdScene(tap)
      }
      else startGesture(id,x,y,left)
    }else if(e.type==='touchmove'){
      if(tap?.id===id&&Math.hypot(x-tap.x,y-tap.y)>8)releaseTap()
      if(move?.id===id)steer(t)
      if(look?.id===id){
        axes[YAW]+=(x-look.x)*(axes[34]?78:107)/size*hack.look
        axes[PITCH]+=(look.y-y)*(axes[34]?68:93)/size*hack.look
        look.x=x;look.y=y
      }
    }else{
      if(move?.id===id)center()
      if(look?.id===id)look=null
      if(tap?.id===id){
        leaveScene(tap,e.type!=='touchend')
        if(!tap.held&&e.type==='touchend'&&performance.now()-tap.start<520&&Math.hypot(x-tap.x,y-tap.y)<=8){
           if(tap.poster?.kind)ads.tap(tap.poster,x,y)
           else if(tap.phone){setLight(!torch)}
           else if(!rideTap(x,y)&&tap.poster)ads.tap(tap.poster,x,y)
        }
        tap=null
      }
    }
  }
}
for(const kind of ['touchstart','touchmove','touchend','touchcancel'])
  window.addEventListener(kind,touch,{capture:true,passive:false})
const held=new Set()
function syncKeys(){
  const k=code=>Number(held.has(code))
  axes[37]=k('KeyD')-k('KeyA')+k('ArrowRight')-k('ArrowLeft')
  axes[38]=k('KeyW')-k('KeyS')+k('ArrowUp')-k('ArrowDown')
  axes[39]=k('KeyE')-k('KeyQ')+k('KeyK')-k('KeyJ')
  axes[40]=k('PageDown')-k('PageUp')
  axes[42]=k('ShiftLeft')||k('ShiftRight')
}
function clearKeys(){held.clear();syncKeys();axes[41]=0}
window.addEventListener('keyup',e=>{window.bl12Duel?.key(e.code,false,e);if(e.code===biteSource)endBite();held.delete(e.code);syncKeys()},true)
document.addEventListener('focusin',e=>{if(e.target.isContentEditable||e.target.matches('input:not([type=range]),textarea,select,iframe'))clearKeys()})
window.addEventListener('keydown',e=>{
  const p=window.bl12Phone
  // (2026-12-20) 手機開著時按 Ctrl：把遊戲內的手機橫過來／轉回直向（頁面重新排版成橫向）。
  if((e.code==='ControlLeft'||e.code==='ControlRight')&&!e.altKey&&!e.metaKey&&!e.shiftKey){
    if(p?.open&&!e.repeat){e.preventDefault();p.rotate()}
    return
  }
  if(e.altKey||e.ctrlKey||e.metaKey||e.isComposing)return
  // (2026-12-19) 余家昶先生紀念角 (src/memorial): in its zone only 獻花 (H) and the story (I) are kept, and during the
  // flower shot only walking, sound, fullscreen and steady; the rest is ignored here and in the extinguisher's and the
  // alarm's own handlers, which come after this one.
  if(window.bl12Memorial?.blocks(e.code)){e.preventDefault();e.stopImmediatePropagation();return}
  // (2026-12-19) 博愛座保衛戰 (src/duel): 1/2 answer her; in the fight Space charges, Escape leaves, the rest waits.
  if(e.target.isContentEditable||e.target.matches?.('textarea,select,input:not([type=range])')){
    if(e.code==='Escape')e.target.blur()
    return
  }
  if(window.bl12Duel?.key(e.code,true,e)){e.preventDefault();e.stopImmediatePropagation();return}
  if(e.target.matches?.('input[type=range]')&&!e.code.startsWith('Key')&&e.code!=='Tab')return
  if(e.code==='Tab'||e.code.startsWith('Arrow')||['Home','PageUp','PageDown'].includes(e.code))e.preventDefault()
  if(e.repeat)return
  // (2026-12-20) Z 召喚／收起手機（桌機也可用；P、Tab 仍保留）。
  if(p&&['KeyZ','KeyP','Tab'].includes(e.code)){e.preventDefault();p.toggle();return}
  // 手機開著時：方向鍵選取、Enter 點擊、Esc 返回、Q 控制中心（都交給手機自己處理）。
  if(p?.open&&['Escape','Backspace','Enter','KeyQ','ArrowUp','ArrowDown','ArrowLeft','ArrowRight'].includes(e.code)){
    if(e.code==='Enter'&&e.target.closest?.('button'))return
    e.preventDefault();p.key(e);return
  }
  // (2026-12-20) E 拿 / 放下滅火器：只要右下角的滅火器按鈕亮著，E 就交給滅火器（拿、放回、放下），
  // 這時不當作「向右轉頭」用；按鈕沒亮時 E 仍是原本的鍵盤右轉。
  const extE=e.code==='KeyE'&&!document.getElementById('extinguisher')?.hidden
  if(!p?.open){
    let n=0
    if((atSeat||canSit)&&e.code==='KeyC'||atSeat&&e.code==='KeyE'&&!extE)n=1
    // (2026-12-18) B opens 早點到 on the phone (the bag's key).
    if(e.code==='KeyB'&&p){e.preventDefault();openFood();return}
    if(meal>0&&!airborne&&e.code==='Space'){e.preventDefault();startBite(e.code);return}
    if(meal>0&&!toss.hidden&&e.code==='KeyT')n=8
    if(n){e.preventDefault();order(n);return}
  }
  if(e.code==='Home')axes[41]=1
  if(!extE&&['KeyW','KeyA','KeyS','KeyD','KeyQ','KeyE','KeyJ','KeyK','ShiftLeft','ShiftRight','ArrowLeft','ArrowRight','ArrowUp','ArrowDown','PageDown','PageUp'].includes(e.code)){
    held.add(e.code);syncKeys()
  }
  if(e.code==='KeyM'){steady=!axes[34];syncMotion();return}
  if(e.code==='KeyV'){toggleSound();return}
  if(e.code==='KeyF'){
    if(document.fullscreenElement)document.exitFullscreen()
    else if(document.documentElement.requestFullscreen)document.documentElement.requestFullscreen().catch(()=>{})
    else window.platform?.SetFullscreen(1)
  }
},true)
window.addEventListener('blur',reset)
window.addEventListener('resize',reset)
function background(){
  reset();checkedAt++;clearTimeout(retryId)
  away=true;left=true;doubt=null;axes[RUNNING]=0
  window.bl12Phone?.a.sound.suspend()
  if(!audio)return
  wasInterrupted=true
  if(audio.state==='running'){
    try{audio.suspend().catch(()=>{})}catch{}
  }
}
window.addEventListener('stationlost',()=>{
  muted=true;axes[MUTE]=1;silence();background()
})
window.addEventListener('pagehide',background)
window.addEventListener('pageshow',returned)
window.addEventListener('focus',returned)
document.addEventListener('visibilitychange',()=>{if(document.hidden)background();else returned()})
document.addEventListener('resume',returned)
updateButton()
// Keep the handset independent of the station startup and feeds.
Promise.resolve(window.__tpReq('phone/phone.js')).then(({mount})=>{
  window.bl12Phone=mount({
    get closed(){return closed},get torch(){return torch},
    get muted(){return muted},get steady(){return !!axes[34]},
    motion(){steady=!axes[34];syncMotion()},
    lamp:()=>setLight(!torch),
    // (2026-12-20) 手電筒 (phone/torch.js): on or off, and the brightness, shared with 控制中心.
    light:on=>setLight(on),
    get level(){return lampLevel},
    set level(n){lampLevel=Math.max(1,Math.min(5,Math.round(n)))},
    look(x,y){axes[YAW]-=x;axes[PITCH]+=y},
    // 早點到 (phone/delivery.js): the hands, the drop, and where the food goes.
    food:{root:'phone/',at:'station',
      state:()=>({ready:!!window.bl12Trip,pantry:state[106],pending:state[107],night:closed}),
      deliver,
      where:()=>window.bl12Social?.place().text??'台北車站 · 板南線月台'},
    raise(on){
      if(on&&meal>=0){endBite(true);axes[43]=5}
      // (2026-12-18) Lowered at night with breakfast put away: the torch goes down so it comes back to the hand.
      if(!on&&torch&&state[106]>0&&meal<0){restoreLamp=closed;torch=false}
      axes[35]=+on
      if(axes[LOCK])document.exitPointerLock()
      // Keep the other thumb's stick and any active look drag.
      if(mousePress)mousePress.moved=true
      tap=null;ads.reset();setLight(torch)
      // (2026-12-20) 收起手機後，桌上型電腦自動重新鎖定滑鼠，不必再點一下畫面就能繼續轉頭。
      if(!on)relock()
    }
  })
  nightPhone()
}).catch(error=>console.error('Handset unavailable',error))
})()
