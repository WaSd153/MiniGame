/* 台北車站 BL12 · 本地离线兼容垫片（classic script，必须在其它脚本之前加载）
 * 1. 极简模块注册表 __tpDefine / __tpReq（替代 phone/*.js 的 ES import/export）
 * 2. file:// 模式下接管 window.fetch：读取 localdata/ld-<组>.js 内联 base64 资源（按需 <script> 加载）
 *    http(s):// 模式下原样交给浏览器原生 fetch
 * 3. file:// 模式下去掉 <img crossOrigin="anonymous">，并把本地图片改成同源 data: URL（避免 WebGL 跨域污染）
 */
(function () {
  'use strict';
  if (window.__tpShimReady) return;
  window.__tpShimReady = true;
  var FILE_MODE = location.protocol === 'file:';
  try { window.__TP_BASE = new URL('./', location.href).href; } catch (e) { window.__TP_BASE = location.href.replace(/[^\/]*$/, ''); }
  var BASE = window.__TP_BASE;

  // ---------- 模块注册表 ----------
  var defs = {}, cache = {};
  window.__tpDefine = function (name, fn) { defs[name] = fn; };
  window.__tpRequire = window.__tpReq = function (name) {
    if (cache[name]) return cache[name];
    var fn = defs[name];
    if (!fn) throw new Error('台北車站: 找不到模块 ' + name);
    var exp = fn() || {};
    cache[name] = exp;
    return exp;
  };

  // ---------- 资源表 ----------
  var store = window.__tpStore = {};
  var loaded = {};
  window.__tpGroups = ["art","assets","basis","crowd-ktx2","crowd-webp","crowd-bin","geo","launch","memorial","motion","phone","phone-sound","player","sound","station"];
  window.__tpData = function (name, map) { for (var k in map) store[k] = map[k]; loaded[name] = true; };

  var scripts = {};
  function loadScript(src) {
    if (!scripts[src]) {
      scripts[src] = new Promise(function (resolve) {
        var s = document.createElement('script');
        s.src = src;
        s.async = true;
        s.onload = function () { resolve(true); };
        s.onerror = function () { scripts[src] = null; resolve(false); };
        (document.head || document.documentElement).appendChild(s);
      });
    }
    return scripts[src];
  }
  function has(o, k) { return Object.prototype.hasOwnProperty.call(o, k); }
  function groupFor(key) {
    var ext = (key.split('.').pop() || '').toLowerCase();
    if (key.indexOf('crowd/') === 0) return ext === 'ktx2' ? 'crowd-ktx2' : ext === 'webp' ? 'crowd-webp' : 'crowd-bin';
    if (key.indexOf('phone/sound/') === 0 && (ext === 'mp3' || ext === 'm4a')) return 'phone-sound';
    return key.split('/')[0];
  }
  var groupSet = {};
  window.__tpGroups.forEach(function (g) { groupSet[g] = true; });
  function ensureKey(key) {
    if (has(store, key)) return Promise.resolve(true);
    var g = groupFor(key);
    if (!groupSet[g]) return Promise.resolve(false);
    return loadScript('localdata/ld-' + g + '.js').then(function (ok) {
      return ok && has(store, key);
    });
  }
  function toBytes(b64) {
    var bin = atob(b64), n = bin.length, out = new Uint8Array(n);
    for (var i = 0; i < n; i++) out[i] = bin.charCodeAt(i);
    return out;
  }
  var MIME = {
    ktx2: 'image/ktx2', webp: 'image/webp', png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', svg: 'image/svg+xml',
    json: 'application/json', bin: 'application/octet-stream', bytes: 'application/octet-stream', glb: 'model/gltf-binary',
    m4a: 'audio/mp4', mp3: 'audio/mpeg', ogg: 'audio/ogg', wav: 'audio/wav',
    wasm: 'application/wasm', js: 'text/javascript', mjs: 'text/javascript', css: 'text/css', html: 'text/html', txt: 'text/plain'
  };
  function mimeOf(key) {
    var ext = (key.split('.').pop() || '').toLowerCase();
    return MIME[ext] || 'application/octet-stream';
  }
  function dataUrlFor(key) {
    if (!has(store, key)) return null;
    return 'data:' + mimeOf(key) + ';base64,' + store[key];
  }
  function keyOf(u) {
    try {
      var s = (u && typeof u === 'object') ? String(u.url || u.href || u) : String(u);
      if (!s) return null;
      if (/^(data|blob|javascript|about):/i.test(s)) return null;
      if (/^https?:\/\//i.test(s)) return null;
      if (s.indexOf(BASE) === 0) s = s.slice(BASE.length);
      else if (/^file:\/\//i.test(s)) {
        var abs = decodeURI(s.replace(/^file:\/\/\/?/i, ''));
        var base = decodeURI(BASE.replace(/^file:\/\/\/?/i, ''));
        if (abs.toLowerCase().indexOf(base.toLowerCase()) === 0) s = abs.slice(base.length);
        else {
          var m = abs.match(/\/(taipei\/.+)$/i);
          if (m) s = m[1];
          else {
            // file:///C:/art/x.ktx2 这类由「/绝对路径」在 file:// 下解析到盘符根的结果：还原成页面相对 key
            var m2 = abs.match(/^[A-Za-z]:\/(.+)$/);
            if (!m2) return null;
            s = m2[1];
          }
        }
      } else if (/^[a-z][a-z0-9+.\-]*:/i.test(s)) return null;
      s = s.split('?')[0].split('#')[0].replace(/^\.\//, '').replace(/^\/+/, '');
      try { s = decodeURIComponent(s); } catch (_) { }
      if (!s || s.indexOf('..') >= 0) return null;
      return s;
    } catch (e) { return null; }
  }

  if (!FILE_MODE) return;   // 以下仅 file:// 生效

  // ---------- 本地图片不走 CORS ----------
  try {
    var d = Object.getOwnPropertyDescriptor(HTMLImageElement.prototype, 'crossOrigin');
    if (d && d.set && d.get) {
      Object.defineProperty(HTMLImageElement.prototype, 'crossOrigin', {
        configurable: true,
        enumerable: d.enumerable,
        get: function () { return d.get.call(this); },
        set: function (v) { v = (v === 'anonymous' || v === '') ? null : v; d.set.call(this, v); }
      });
    }
  } catch (e) { }

  // ---------- 本地图片改走 data: URL（WebGL 纹理 / 画布不被 file:// 污染）----------
  function routeImg(el, nativeSet, v) {
    if (typeof v !== 'string') return nativeSet.call(el, v);
    var key = keyOf(v);
    if (key === null) return nativeSet.call(el, v);
    if (has(store, key)) return nativeSet.call(el, dataUrlFor(key));
    var g = groupFor(key);
    if (!groupSet[g]) return nativeSet.call(el, v);       // 不在数据表里的本地文件（如根目录 favicon）：原样相对路径加载
    // 数据组尚未载入：等 ld-<组>.js 到了再设置 src，避免先按 file:// 绝对路径请求报错
    ensureKey(key).then(function (ok) {
      nativeSet.call(el, ok ? dataUrlFor(key) : v);
    }, function () { nativeSet.call(el, v); });
  }
  var sd = Object.getOwnPropertyDescriptor(HTMLImageElement.prototype, 'src');
  try {
    if (sd && sd.set && sd.get) {
      Object.defineProperty(HTMLImageElement.prototype, 'src', {
        configurable: true,
        enumerable: sd.enumerable,
        get: function () { return sd.get.call(this); },
        set: function (v) { return routeImg(this, sd.set, v); }
      });
    }
  } catch (e) { }

  // ---------- fetch 垫片 ----------
  var origFetch = window.fetch ? window.fetch.bind(window) : null;
  window.fetch = function (input, init) {
    var signal = init && init.signal;
    var u = (typeof input === 'string') ? input : ((input && (input.url || input.href)) || String(input));
    var key = keyOf(u);
    if (key === null) return origFetch ? origFetch(input, init) : Promise.reject(new Error('fetch unavailable'));
    return ensureKey(key).then(function (ok) {
      if (signal && signal.aborted) { var err = new Error('Aborted'); err.name = 'AbortError'; throw err; }
      if (!ok) return new Response('', { status: 404, statusText: 'Not Found' });
      var bytes = toBytes(store[key]);
      return new Response(bytes, { status: 200, statusText: 'OK', headers: { 'Content-Type': mimeOf(key), 'Content-Length': String(bytes.length) } });
    });
  };
})();
