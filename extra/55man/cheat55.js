/* 55男 · 本地修改器
 * 快捷键：Ctrl + `（键盘左上角 · / ~ 那个键）开关面板
 * 功能：无限做奶茶时间 · 评分永远 5.0 · 理智永远 100 · 速度倍率滑杆 · FOV 视野滑杆 · 一键赶走所有客人 · 立马下班
 * 说明：指针被游戏锁定时鼠标看不到光标，所以面板支持纯键盘操作：↑↓ 选择 · ←→ 调整/切换 · Enter 或 空格 确认/重置滑杆 · Ctrl+` 关闭；未锁鼠标时也可直接用鼠标点。
 * 样式类名统一带 c55- 前缀，避免和游戏自身的 .logo 等选择器冲突。
 */
(function () {
  'use strict';
  var S = { time: false, rating: false, sanity: false, zheWork: false, speed: 1, fov: 64 };
  window.__lanCheat = S;
  window.__lanSpeed = 1;

  // 滑杆配置（key 与 S 里的字段同名）
  var SLIDERS = {
    speed: { min: 0.25, max: 5, step: 0.05, big: 0.25, def: 1, fmt: function (v) { return v.toFixed(2) + '×'; } },
    fov:   { min: 40,   max: 103, step: 1,  big: 5,    def: 64, fmt: function (v) { return Math.round(v) + '°'; } }
  };

  var ITEMS = [
    { key: 'time',   name: '无限做奶茶时间', desc: '每张订单的倒计时不再往下扣：做奶茶/摇杯/封口想拖多久拖多久，客人永远等得及、绝不会超时退单（沙漏条保持满格）；世界时钟和打烊时间照常走' },
    { key: 'rating', name: '评分永远 5.0',  desc: '顾客再怎么投诉、写差评，店家评分始终锁 5.0 星' },
    { key: 'sanity', name: '理智永远 100',  desc: '被气到也不会掉理智，不会崩溃提前收摊' },
    { key: 'zheWork', name: '阿哲无限工作', desc: '阿哲不再摸鱼、滑手机、挖鼻孔或出去倒垃圾/吃饭：永远处于工作状态（自动封膜、补珍珠、修封膜机、擦台面），考核单里「阿哲实际工作」一路涨；关闭后恢复正常' },
    { key: 'speed',  name: '速度倍率',      desc: '整个游戏世界的流速（时钟 / 顾客 / 动画 / 物理）0.25× ~ 5.00×', slider: true },
    { key: 'fov',    name: 'FOV 视野',      desc: '垂直视野角度 40° ~ 103°（游戏自身限制最大 103，再大也会被钳住）；越大画面越广，越小越有长焦压缩感', slider: true },
    { key: 'kick',   name: '一键赶走所有客人', desc: '瞬间清空排队的所有客人（不扣钱、不扣评分），手里的杯子/封膜机里的饮料一并丢掉；柜台只留 1 位新客人（没有柜台位游戏会崩），之后要等 28 秒才会再有人来排队', action: true, btn: '赶走 →' },
    { key: 'offwork', name: '立马下班', desc: '立即结束本班：直接进入结局演出 → 当班结算（评分/营收/准确率按当前数据结算，结局按游戏规则自动判定）', action: true, go: true, btn: '下班 →' }
  ];
  var ITEM_BY_KEY = {};
  ITEMS.forEach(function (it) { ITEM_BY_KEY[it.key] = it; });

  // ---------- 挂钩游戏状态 ----------
  // 注意：游戏每次「回主画面 home()」或「开局 start()」都会 new 一个新的状态对象 this.g，
  // 所以这里要盯住 lan.g 的引用，换新对象就重新挂一次。
  var hooked = null, hookedG = null, attachedOnce = false;
  function attach() {
    var lan = window.__lan;
    if (!lan || !lan.g) return false;
    if (hooked === lan && hookedG === lan.g) return true;
    var g = lan.g;
    hooked = lan; hookedG = g;
    attachedOnce = true;
    try {
      var proto = Object.getPrototypeOf(g);
      // 无限做奶茶时间：每张订单的倒计时扣减都发生在 tickOrder(dt) 里（remaining -= dt，到 0 就 timeout 退单）。
      // 开启后直接跳过整个 tickOrder：订单剩余时间不再减少、不会催单、不会超时；顺手把剩余时间顶满让沙漏条保持满格。
      var origTickOrder = proto.tickOrder;
      if (typeof origTickOrder === 'function') {
        g.tickOrder = function (e) {
          if (S.time) {
            if (this.order) this.order.remaining = Math.max(this.order.remaining, this.order.limit);
            return;
          }
          return origTickOrder.call(this, e);
        };
      }
      g.sane = function (v) {
        if (S.sanity) { this.sanity = 100; return; }
        return proto.sane.call(this, v);
      };
      g.stars = function (v) {
        if (S.rating) { this.rating = 5; return; }
        return proto.stars.call(this, v);
      };
      if (S.sanity) g.sanity = 100;
      if (S.rating) g.rating = 5;
      if (S.zheWork) applyZhe(g.staff);
    } catch (e) {
      /* 状态结构变了也不崩：记下原因并允许下一轮重试，后面定时兜底 */
      window.__lanHookErr = String((e && e.stack) || e);
      hooked = null; hookedG = null;
    }
    return true;
  }

  // ---------- 阿哲无限工作 ----------
  // 游戏里阿哲（g.staff）的状态全靠原型上的 getter 决定：
  //   get away()    => game.time < awayUntil     （出去倒垃圾/吃饭/上厕所期间为 true）
  //   get working() => !away && game.time < atWork（被叫/被打后 atWork = time + 15/16 秒）
  //   get hurt()    => game.time - lastHit       （刚被打的 2.3 秒内 true 时不算在工作）
  // tick() 里只要 working && hurt>2.3 就会：stats.work 累加、自动切到 work/wipe/straws 姿势、补珍珠、修封膜机。
  // 所以在实例上盖一层同名 getter（遮蔽原型）：away 永远 false、working 永远 true、hurt 永远 999，
  // 再把 atWork 顶到极大、「请假」时间清零即可；关闭时 delete 掉自有属性恢复原型行为。
  function applyZhe(st) {
    if (!st) return;
    try {
      if (!Object.getOwnPropertyDescriptor(st, 'working')) {
        Object.defineProperty(st, 'away', { configurable: true, enumerable: false, get: function () { return false; } });
        Object.defineProperty(st, 'working', { configurable: true, enumerable: false, get: function () { return true; } });
        Object.defineProperty(st, 'hurt', { configurable: true, enumerable: false, get: function () { return 999; } });
      }
      st.awayUntil = 0;
      st.atWork = 1e9;
      if (['work', 'wipe', 'straws'].indexOf(st.pose) < 0 && typeof st.react === 'function') st.react('work', 4.5);
      st.__c55zhe = true;
    } catch (e) { window.__lanHookErr = String((e && e.stack) || e); }
  }
  function clearZhe(st) {
    if (!st) return;
    try {
      delete st.away; delete st.working; delete st.hurt; delete st.__c55zhe;
      if (st.game && typeof st.game.time === 'number') st.atWork = st.game.time; // 立刻停止工作，回到摸鱼
    } catch (e) { }
  }

  // ---------- FOV ----------
  // 游戏设置对象 y 同时挂在 lan.opts（Yf.opts = y）和 lan.panels.opts（设置面板的 opts）上，
  // 帧循环里每帧读 y.fov 推相机 fov：s.fov = Math.min(103, y.fov + 竖屏补偿)。所以只要改 opts.fov 就实时生效。
  var fovTouched = false, gameFovBound = false;
  function gameOpts() {
    var lan = window.__lan;
    if (!lan) return null;
    return lan.opts || (lan.panels && lan.panels.opts) || null;
  }
  function syncGameFovUI(v) {
    try {
      var gi = document.querySelector('[data-option="fov"]');
      if (gi && gi.type === 'range') {
        if (Number(gi.max) < v) gi.max = v;       // 游戏自带滑杆上限 84，这里放开到我们的上限，免得回显被夹住
        gi.value = v;
        var lab = gi.nextElementSibling;
        if (lab) lab.textContent = Math.round(v) + '°';
      }
    } catch (e) { }
  }
  function applyFov(v) {
    var lan = window.__lan;
    if (!lan) return;
    var o = gameOpts();
    if (o) o.fov = v;
    syncGameFovUI(v);
    try {
      if (lan.panels && typeof lan.panels.changed === 'function') lan.panels.changed(); // 走游戏自己的 change()：重配相机 + 存设置
      else if (typeof lan.change === 'function') lan.change();
    } catch (e) { window.__lanHookErr = String((e && e.stack) || e); }
  }

  setInterval(function () {
    attach();
    var lan = window.__lan;
    var ok = !!(hooked && hooked === lan);
    if (ok && lan.g) {
      if (S.sanity && lan.g.sanity !== 100) lan.g.sanity = 100;
      if (S.rating && lan.g.rating !== 5) lan.g.rating = 5;
      if (S.zheWork && lan.g.staff) {
        var stf = lan.g.staff;
        if (stf.__c55zhe !== true) applyZhe(stf);
        if (stf.awayUntil !== 0) stf.awayUntil = 0;
        if (!(stf.atWork > 1e8)) stf.atWork = 1e9;
        if (['work', 'wipe', 'straws'].indexOf(stf.pose) < 0 && typeof stf.react === 'function') stf.react('work', 4.5);
      }
    }
    // 同步游戏设置里的 FOV：第一次连上时沿用游戏存的值；之后用户拖游戏自带滑杆也回显到我们的滑杆
    if (ok) {
      var o = gameOpts();
      if (o && typeof o.fov === 'number') {
        var cur = Math.round(o.fov);
        if (cur >= SLIDERS.fov.min && cur <= SLIDERS.fov.max && cur !== S.fov) { S.fov = cur; paintSlider('fov'); }
      }
      if (!gameFovBound) {
        var gi = document.querySelector('[data-option="fov"]');
        if (gi && gi.type === 'range') {
          gameFovBound = true;
          gi.addEventListener('input', function () {
            var v = Math.round(parseFloat(gi.value));
            if (isFinite(v) && v !== S.fov) { fovTouched = true; S.fov = v; paintSlider('fov'); }
          });
        }
      }
    }
    var dot = document.getElementById('c55-dot');
    var dotT = document.getElementById('c55-dot-t');
    // 赶走客人那一行上的实时排队人数
    var qEl = document.getElementById('c55-queue');
    if (qEl) {
      var gq = ok ? window.__lan.g : null;
      var qn = gq && gq.line ? gq.line.length : -1;
      var qt = qn < 0 ? '排队 — 人' : ('排队 ' + qn + ' 人');
      if (qEl.textContent !== qt) qEl.textContent = qt;
      var actRow = qEl.closest ? qEl.closest('.c55-row') : null;
      if (actRow) {
        var z = (qn <= 1);
        if (actRow.classList.contains('zero') !== z) actRow.classList.toggle('zero', z);
      }
    }
    if (dot && dotT) {
      var txt = ok ? '已连接游戏' : '等待游戏加载…';
      if (dotT.textContent !== txt) dotT.textContent = txt;
      var cls = 'c55-dot' + (ok ? ' on' : '');
      if (dot.className !== cls) dot.className = cls;
    }
  }, 100);

  // ---------- 样式（全部 #c55 作用域 + c55- 前缀） ----------
  var css = ''
    + '#c55{position:fixed;inset:0;z-index:2147483000;display:none;align-items:center;justify-content:center;background:rgba(4,10,22,.46);backdrop-filter:blur(3px);font-family:"Microsoft YaHei","PingFang SC",system-ui,sans-serif;color:#e8f1ff;}'
    + '#c55.open{display:flex;}'
    + '#c55 .c55-box{width:min(480px,92vw);max-height:92vh;overflow:auto;border-radius:16px;padding:18px 20px 16px;box-sizing:border-box;background:linear-gradient(165deg,#101c33 0%,#0a1222 60%,#08101d 100%);border:1px solid #2c4a78;box-shadow:0 24px 70px rgba(0,0,0,.65),0 0 0 1px rgba(110,170,255,.08) inset;}'
    + '#c55 .c55-hd{display:flex;align-items:center;gap:10px;margin-bottom:4px;}'
    + '#c55 .c55-logo{width:34px;height:34px;border-radius:9px;display:flex;align-items:center;justify-content:center;font-size:19px;background:linear-gradient(135deg,#1e4f9c,#3b8cff);box-shadow:0 0 16px rgba(59,140,255,.45);}'
    + '#c55 h1{margin:0;font-size:17px;letter-spacing:1px;background:linear-gradient(90deg,#8fd4ff,#ffffff,#8fd4ff);-webkit-background-clip:text;background-clip:text;color:transparent;font-weight:900;line-height:1.25;}'
    + '#c55 .c55-sub{font-size:11px;color:#6f88aa;letter-spacing:.5px;margin-left:2px;}'
    + '#c55 .c55-dot{margin-left:auto;font-size:11px;color:#7b8fa8;display:flex;align-items:center;gap:5px;white-space:nowrap;}'
    + '#c55 .c55-dot i{width:7px;height:7px;border-radius:50%;background:#5a6a80;display:inline-block;}'
    + '#c55 .c55-dot.on i{background:#3ee07f;box-shadow:0 0 8px #3ee07f;}'
    + '#c55 .c55-list{margin-top:12px;display:flex;flex-direction:column;gap:8px;}'
    + '#c55 .c55-row{display:flex;align-items:center;gap:10px;padding:10px 12px;border-radius:11px;background:rgba(20,36,62,.72);border:1px solid #223a5c;cursor:pointer;transition:border-color .12s,background .12s,box-shadow .12s;user-select:none;}'
    + '#c55 .c55-row:hover{background:rgba(26,48,84,.85);}'
    + '#c55 .c55-row.sel{border-color:#4d9bff;background:rgba(30,62,110,.92);box-shadow:0 0 0 1px rgba(77,155,255,.35),0 0 18px rgba(60,130,255,.22);}'
    + '#c55 .c55-txt{flex:1;min-width:0;}'
    + '#c55 .c55-nm{font-size:14px;font-weight:700;color:#eaf3ff;letter-spacing:.5px;display:flex;align-items:center;gap:6px;}'
    + '#c55 .c55-nm b{font-size:10px;font-weight:600;color:#8fb6e8;background:#152a4a;border:1px solid #2a4a78;border-radius:5px;padding:1px 5px;}'
    + '#c55 .c55-ds{font-size:11px;color:#7e97b8;line-height:1.5;margin-top:3px;}'
    + '#c55 .c55-sw{width:46px;height:24px;border-radius:12px;background:#22344f;border:1px solid #2f4a6e;position:relative;flex:0 0 auto;transition:background .15s,border-color .15s;}'
    + '#c55 .c55-sw::after{content:"";position:absolute;top:2px;left:2px;width:18px;height:18px;border-radius:50%;background:#8ea4c2;transition:transform .15s,background .15s;}'
    + '#c55 .c55-row.on .c55-sw{background:linear-gradient(90deg,#2f7cff,#3fe0a0);border-color:#4d9bff;}'
    + '#c55 .c55-row.on .c55-sw::after{transform:translateX(22px);background:#fff;}'
    + '#c55 .c55-row.on .c55-nm{color:#9fe8c4;}'
    + '#c55 .c55-sl{flex:0 0 150px;display:flex;flex-direction:column;align-items:flex-end;gap:5px;}'
    + '#c55 .c55-val{font-size:14px;font-weight:800;color:#8fd4ff;font-variant-numeric:tabular-nums;}'
    + '#c55 input[type=range]{width:150px;height:4px;-webkit-appearance:none;appearance:none;background:linear-gradient(90deg,#2f7cff var(--p,20%),#263a55 var(--p,20%));border-radius:3px;outline:none;cursor:pointer;}'
    + '#c55 input[type=range]::-webkit-slider-thumb{-webkit-appearance:none;width:16px;height:16px;border-radius:50%;background:#fff;border:3px solid #3b8cff;box-shadow:0 0 10px rgba(59,140,255,.7);}'
    + '#c55 .c55-foot{margin-top:12px;display:flex;align-items:center;justify-content:space-between;gap:8px;font-size:11px;color:#6f88aa;line-height:1.6;}'
    + '#c55 kbd{background:#16263f;border:1px solid #2c4468;border-radius:5px;padding:0 5px;color:#a9c8ee;font-size:10.5px;margin:0 1px;}'
    + '#c55 .c55-row.act{background:linear-gradient(120deg,rgba(84,32,40,.85),rgba(46,22,42,.85));border-color:#7a3348;}'
    + '#c55 .c55-row.act:hover{background:linear-gradient(120deg,rgba(120,42,52,.92),rgba(66,28,58,.92));}'
    + '#c55 .c55-row.act.sel{border-color:#ff7a90;box-shadow:0 0 0 1px rgba(255,122,144,.4),0 0 20px rgba(255,80,110,.25);}'
    + '#c55 .c55-row.act .c55-nm{color:#ffd3db;}'
    + '#c55 .c55-act{flex:0 0 auto;padding:8px 14px;border-radius:9px;font-size:13px;font-weight:800;letter-spacing:1px;color:#fff;background:linear-gradient(135deg,#ff5a7a,#d6304f);border:1px solid #ff8fa3;box-shadow:0 0 14px rgba(255,80,110,.35);white-space:nowrap;transition:transform .08s,filter .12s;}'
    + '#c55 .c55-row.act:hover .c55-act{filter:brightness(1.12);}'
    + '#c55 .c55-row.act:active .c55-act{transform:scale(.94);}'
    + '#c55 .c55-row.act.zero{opacity:.55;}'
    + '#c55 .c55-row.act.go{background:linear-gradient(120deg,rgba(24,74,96,.85),rgba(20,44,66,.85));border-color:#2f7a96;}'
    + '#c55 .c55-row.act.go:hover{background:linear-gradient(120deg,rgba(30,98,126,.92),rgba(24,58,86,.92));}'
    + '#c55 .c55-row.act.go.sel{border-color:#6fd6ff;box-shadow:0 0 0 1px rgba(111,214,255,.4),0 0 20px rgba(60,180,240,.25);}'
    + '#c55 .c55-row.act.go .c55-nm{color:#c6f0ff;}'
    + '#c55 .c55-row.act.go .c55-act{background:linear-gradient(135deg,#39b6e0,#1f7fb8);border-color:#8fdcff;box-shadow:0 0 14px rgba(60,180,240,.35);}'
    + '#c55 .c55-q{font-size:11px;font-weight:700;color:#ffb3c0;background:rgba(40,10,18,.6);border:1px solid rgba(255,140,160,.35);border-radius:5px;padding:1px 6px;font-variant-numeric:tabular-nums;}'
    + '#c55 .c55-reset{padding:6px 12px;border-radius:8px;border:1px solid #2e4a72;background:#13233c;color:#b9d2f0;font-size:11.5px;cursor:pointer;white-space:nowrap;}'
    + '#c55 .c55-reset:hover{background:#1b3152;border-color:#4d9bff;color:#fff;}'
    + '#c55-badge{position:fixed;left:12px;bottom:10px;z-index:2147482900;font:11px/1.6 "Microsoft YaHei",system-ui,sans-serif;color:rgba(200,222,255,.5);background:rgba(6,14,28,.42);border:1px solid rgba(90,140,210,.22);border-radius:8px;padding:2px 8px;pointer-events:none;letter-spacing:.5px;}';
  var st = document.createElement('style'); st.id = 'c55-style'; st.textContent = css; document.head.appendChild(st);

  // ---------- DOM ----------
  var root = document.createElement('div'); root.id = 'c55';
  var box = document.createElement('div'); box.className = 'c55-box';
  box.innerHTML = ''
    + '<div class="c55-hd"><div class="c55-logo">🧋</div><div><h1>55男 · 修改器</h1><div class="c55-sub">CTRL + ` 开关面板</div></div>'
    + '<div class="c55-dot" id="c55-dot"><i></i><span id="c55-dot-t">等待游戏加载…</span></div></div>'
    + '<div class="c55-list" id="c55-list"></div>'
    + '<div class="c55-foot"><span><kbd>↑</kbd><kbd>↓</kbd> 选择 &nbsp;<kbd>←</kbd><kbd>→</kbd> 调整 &nbsp;<kbd>Enter</kbd> 切换/重置 &nbsp;<kbd>Ctrl</kbd>+<kbd>`</kbd> 关闭</span><button class="c55-reset" id="c55-reset">全部关闭</button></div>';
  root.appendChild(box);
  var list = box.querySelector('#c55-list');
  var rows = [];
  ITEMS.forEach(function (it, i) {
    var r = document.createElement('div'); r.className = 'c55-row'; r.dataset.i = i;
    if (it.slider) {
      var cfg = SLIDERS[it.key];
      r.innerHTML = '<div class="c55-txt"><div class="c55-nm">' + it.name + ' <b>← → 调</b></div><div class="c55-ds">' + it.desc + '</div></div>'
        + '<div class="c55-sl"><div class="c55-val" id="c55-' + it.key + '-val"></div><input type="range" id="c55-' + it.key + '" min="' + cfg.min + '" max="' + cfg.max + '" step="' + cfg.step + '" value="' + cfg.def + '"></div>';
    } else if (it.action) {
      r.className = 'c55-row act' + (it.go ? ' go' : '');
      r.innerHTML = '<div class="c55-txt"><div class="c55-nm">' + it.name + (it.key === 'kick' ? ' <span class="c55-q" id="c55-queue">排队 — 人</span>' : '') + '</div><div class="c55-ds">' + it.desc + '</div></div>'
        + '<div class="c55-act">' + it.btn + '</div>';
    } else {
      r.innerHTML = '<div class="c55-txt"><div class="c55-nm">' + it.name + '</div><div class="c55-ds">' + it.desc + '</div></div><div class="c55-sw"></div>';
    }
    r.addEventListener('mouseenter', function () { sel = i; paint(); });
    r.addEventListener('click', function (ev) {
      sel = i; paint();
      if (it.slider) return; // 滑块自己处理
      if (it.action) { runAction(it.key); return; }
      toggle(it.key);
    });
    list.appendChild(r); rows.push(r);
    if (it.slider) {
      it.el = r.querySelector('input[type=range]');
      it.val = r.querySelector('.c55-val');
      (function (item) {
        item.el.addEventListener('input', function () {
          if (item.key === 'fov') fovTouched = true;
          setSlider(item.key, parseFloat(item.el.value));
        });
        item.el.addEventListener('click', function (ev) { ev.stopPropagation(); });
      })(it);
    }
  });
  document.body.appendChild(root);
  var badge = document.createElement('div'); badge.id = 'c55-badge';
  badge.textContent = '修改器 Ctrl+`'; document.body.appendChild(badge);

  box.querySelector('#c55-reset').addEventListener('click', function (ev) {
    ev.stopPropagation();
    S.time = S.rating = S.sanity = false;
    S.zheWork = false;
    var stR = (window.__lan && window.__lan.g && window.__lan.g.staff) || null;
    clearZhe(stR);
    setSlider('speed', SLIDERS.speed.def);
    fovTouched = true; setSlider('fov', SLIDERS.fov.def);
    paint();
  });

  var sel = 0;
  function toggle(key) {
    S[key] = !S[key];
    if (key === 'sanity' && S.sanity && hooked && hooked.g) hooked.g.sanity = 100;
    if (key === 'rating' && S.rating && hooked && hooked.g) hooked.g.rating = 5;
    if (key === 'zheWork') {
      var st = (hooked && hooked === window.__lan && hooked.g && hooked.g.staff) || null;
      if (S.zheWork) applyZhe(st); else clearZhe(st);
    }
    paint();
  }
  function paintSlider(key) {
    var cfg = SLIDERS[key], it = ITEM_BY_KEY[key];
    var v = S[key];
    if (!it || !it.el) return;
    it.el.value = v;
    if (it.val) it.val.textContent = cfg.fmt(v);
    var p = (v - cfg.min) / (cfg.max - cfg.min) * 100;
    it.el.style.setProperty('--p', Math.max(0, Math.min(100, p)).toFixed(1) + '%');
  }
  function setSlider(key, v) {
    var cfg = SLIDERS[key];
    if (key === 'speed') v = Math.round(v * 100) / 100; else v = Math.round(v);
    v = Math.max(cfg.min, Math.min(cfg.max, v));
    S[key] = v;
    if (key === 'speed') window.__lanSpeed = v;
    if (key === 'fov') applyFov(v);
    paintSlider(key);
  }
  function paint() {
    rows.forEach(function (r, i) {
      r.classList.toggle('sel', i === sel);
      var it = ITEMS[i];
      if (!it.slider && !it.action) r.classList.toggle('on', !!S[it.key]);
    });
  }

  // ---------- 一键赶走所有客人 ----------
  // 游戏规定 line[0] 必须是「柜台前那位客人」（hud / 顾客动画 / 点单逻辑都会直接读 g.head.role），
  // 所以不能把队列清成 0：清到只剩当前这位 → 走游戏自己的 advance() 让他离场并把手里/机器里的东西丢掉
  // → advance() 末尾会自动 join() 补 1 位新客人站柜台。之后 lastQueueJoin 重置，28 秒内不会再涌人来排队。
  function kickAll() {
    var lan = window.__lan;
    var g = lan && lan.g;
    if (!g || hooked !== lan || g.ended) return;
    if (!g.line || !g.line.length) return;
    var n = g.line.length;
    try {
      g.line.length = 1;            // 除了柜台前这位，后面排队的全部清掉
      g.failed = true;              // 让 advance() 走「当前客人离场」分支，并触发 bar.retireOrder() 丢掉手上的杯子/封膜机饮料
      g.secretDue = false; g.bulkDue = false; g.waitingGroup = false; g.waitingEvent = null;
      try { g.speech && g.speech.clear && g.speech.clear(); } catch (e) { }
      g.advance();                  // 当前客人被赶走 → 补 1 位新客人当柜台位（stage 回到 ready，order 清空，offer 重新生成）
      g.lastQueueJoin = g.time;     // 推迟下一次自然排队
      g.impatience = 0; g.shout = false; g.remark = false; g.scheduledConfirm = false; g.angrySince = -100;
      try { g.sound && g.sound('error'); } catch (e) { }
      try { g.message('已趕走 ' + n + ' 位客人', 'event', 2.5); } catch (e) { }
    } catch (e) {
      window.__lanHookErr = String((e && e.stack) || e);
    }
    paint();
  }

  // ---------- 立马下班 ----------
  // 游戏标准收摊流程：g.finish(结局id) 设置 ended → 下一帧 frame() 里 if(r.ended){ this.reveal(); return }
  // → reveal() 播结局演出（this.cinema.finish）→ 进 ending → 结算页 report。结局 id 用游戏自己的 chooseEnding() 判定。
  function offWork() {
    var lan = window.__lan;
    var g = lan && lan.g;
    if (!g || hooked !== lan) return;
    if (g.ended) { close(); return; }
    if (lan.mode !== 'play') return;        // 只有在上班中才能下班（主菜单/片头/结算页不响应）
    try {
      var why = (typeof g.chooseEnding === 'function') ? g.chooseEnding() : 'normal';
      if (typeof g.finish === 'function') g.finish(why);
      else g.ended = why || 'normal';
      window.__lanCheatLastEnding = why;
    } catch (e) {
      window.__lanHookErr = String((e && e.stack) || e);
    }
    close();                                // 收起面板，别挡住结局演出和结算页
  }
  function runAction(key) {
    if (key === 'kick') kickAll();
    else if (key === 'offwork') offWork();
  }

  paintSlider('speed'); paintSlider('fov'); paint();

  function open() { root.classList.add('open'); paint(); }
  function close() { root.classList.remove('open'); }
  function isOpen() { return root.classList.contains('open'); }

  // ---------- 键盘 ----------
  window.addEventListener('keydown', function (e) {
    var isToggleKey = (e.code === 'Backquote') || e.key === '`' || e.key === '~' || e.key === '·';
    if (e.ctrlKey && isToggleKey) {
      e.preventDefault(); e.stopPropagation(); e.stopImmediatePropagation();
      if (isOpen()) close(); else open();
      return;
    }
    if (!isOpen()) return;
    // 面板打开时吞掉所有按键，别让游戏跟着反应（WASD 走动 / E 互动等）
    var handled = true;
    var it = ITEMS[sel];
    switch (e.key) {
      case 'ArrowUp': sel = (sel + ITEMS.length - 1) % ITEMS.length; break;
      case 'ArrowDown': sel = (sel + 1) % ITEMS.length; break;
      case 'ArrowLeft':
        if (it.slider) { if (it.key === 'fov') fovTouched = true; var cl = SLIDERS[it.key]; setSlider(it.key, S[it.key] - (e.shiftKey ? cl.big : cl.step)); }
        else if (!it.action) toggle(it.key);
        break;
      case 'ArrowRight':
        if (it.slider) { if (it.key === 'fov') fovTouched = true; var cr = SLIDERS[it.key]; setSlider(it.key, S[it.key] + (e.shiftKey ? cr.big : cr.step)); }
        else if (!it.action) toggle(it.key);
        break;
      case 'Enter': case ' ':
        if (it.slider) { if (it.key === 'fov') fovTouched = true; setSlider(it.key, SLIDERS[it.key].def); }
        else if (it.action) runAction(it.key);
        else toggle(it.key);
        break;
      case 'Escape': close(); break;
      case 'Tab': sel = (sel + 1) % ITEMS.length; break;
      default: handled = false;
    }
    if (handled) { e.preventDefault(); }
    e.stopPropagation(); e.stopImmediatePropagation();
    paint();
  }, true);
  window.addEventListener('keyup', function (e) {
    if (isOpen()) { e.stopPropagation(); e.stopImmediatePropagation(); }
  }, true);
})();