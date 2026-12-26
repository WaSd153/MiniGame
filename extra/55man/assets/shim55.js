/* 55男 · 本地离线兼容垫片（classic script，必须在其它脚本之前加载）
 * 1. 极简模块注册表：__lanDefine / __lanRequire，替代 ES 模块的 import/export
 * 2. file:// 模式下接管 window.fetch：改为读取内联的 base64 资源（JS 数据脚本按需 <script> 加载）
 *    （http:// 本地服务模式下原样交给浏览器原生 fetch，不拦截）
 * 3. file:// 模式下把 prepare 计算脚本作为「主线程版 Worker」执行，替代 module worker
 * 4. file:// 模式下去掉 <img crossOrigin="anonymous">，避免浏览器对本地图片做 CORS 拦截
 */
(function () {
  'use strict';
  if (window.__lanShimReady) return;
  window.__lanShimReady = true;

  var FILE_MODE = location.protocol === 'file:';

  // ---------- 模块注册表 ----------
  var defs = {}, cache = {};
  window.__lanDefine = function (name, fn) { defs[name] = fn; };
  window.__lanRequire = function (name) {
    if (cache[name]) return cache[name].exports;
    var fn = defs[name];
    if (!fn) throw new Error('55男: 找不到模块 ' + name);
    var mod = { exports: {} };
    cache[name] = mod;
    mod.exports = fn();
    return mod.exports;
  };
  try { window.__lanBase = new URL('./assets/', location.href).href; } catch (e) { window.__lanBase = './assets/'; }

  // ---------- 主线程版 Worker（跑 prepare 计算脚本）----------
  window.__lanMakeWorker = function () {
    var w = { onmessage: null, onerror: null, _dead: false };
    w.terminate = function () { w._dead = true; };
    w.postMessage = function () { };
    setTimeout(function () {
      if (w._dead) return;
      try {
        var src = window.__LAN_PREPARE_SRC;
        if (!src) throw new Error('缺少 prepare 源码');
        var selfShim = {
          postMessage: function (data) {
            if (w._dead) return;
            setTimeout(function () {
              if (w._dead) return;
              try { if (w.onmessage) w.onmessage({ data: data }); } catch (e) { if (w.onerror) w.onerror(e); }
            }, 0);
          }
        };
        (new Function('self', src))(selfShim);
      } catch (e) {
        try { if (w.onerror) w.onerror(e); } catch (_) { }
      }
    }, 30);
    return w;
  };

  if (!FILE_MODE) return;   // 以下只对 file:// 生效

  // ---------- 本地图片不走 CORS ----------
  try {
    var d = Object.getOwnPropertyDescriptor(HTMLImageElement.prototype, 'crossOrigin');
    if (d && d.set && d.get) {
      Object.defineProperty(HTMLImageElement.prototype, 'crossOrigin', {
        configurable: true,
        enumerable: d.enumerable,
        get: function () { return d.get.call(this); },
        set: function (v) { if (v === 'anonymous' || v === '') v = null; d.set.call(this, v); }
      });
    }
  } catch (e) { }

  // ---------- 本地图片改走 data: URL ----------
  // file:// 下把相对路径图片画进 canvas 会把 canvas 标成「跨域污染」，之后 getImageData 直接抛 SecurityError；
  // 换成同源的内联 data: URL 就不会污染，游戏里的贴图生成逻辑原样可用。
  var IMG_MIME = { webp: 'image/webp', jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png' };
  function mapImgSrc(v) {
    try {
      var key = keyOf(v);
      if (!key) return v;
      var imgs = window.__LAN_IMGS || {};
      if (!Object.prototype.hasOwnProperty.call(imgs, key)) return v;
      var ext = (key.split('.').pop() || '').toLowerCase();
      return 'data:' + (IMG_MIME[ext] || 'application/octet-stream') + ';base64,' + imgs[key];
    } catch (e) { return v; }
  }
  try {
    var sd = Object.getOwnPropertyDescriptor(HTMLImageElement.prototype, 'src');
    if (sd && sd.set && sd.get) {
      Object.defineProperty(HTMLImageElement.prototype, 'src', {
        configurable: true,
        enumerable: sd.enumerable,
        get: function () { return sd.get.call(this); },
        set: function (v) { return sd.set.call(this, mapImgSrc(v)); }
      });
    }
    var sa = Element.prototype.setAttribute;
    Element.prototype.setAttribute = function (name, value) {
      if (this instanceof HTMLImageElement && String(name).toLowerCase() === 'src') value = mapImgSrc(value);
      return sa.call(this, name, value);
    };
  } catch (e) { }

  // ---------- fetch 垫片 ----------
  var MIME = { wasm: 'application/wasm', json: 'application/json', mp3: 'audio/mpeg', bin: 'application/octet-stream' };
  var pending = {};

  function pageDir() {
    var href = location.href.replace(/[?#].*$/, '');
    return href.replace(/[^\/]*$/, '');
  }
  function keyOf(u) {
    try {
      var s = (u && typeof u === 'object') ? String(u.url || u.href || u) : String(u);
      if (/^https?:\/\//i.test(s)) return null;
      var dir = pageDir();
      if (s.indexOf(dir) === 0) {
        s = s.slice(dir.length);
      } else if (/^file:\/\//i.test(s)) {
        var abs = decodeURI(s.replace(/^file:\/\/\/?/i, ''));
        var base = decodeURI(dir.replace(/^file:\/\/\/?/i, ''));
        if (abs.toLowerCase().indexOf(base.toLowerCase()) === 0) s = abs.slice(base.length);
      }
      s = s.split('?')[0].split('#')[0].replace(/^\.\//, '').replace(/^\/+/, '');
      try { s = decodeURI(s); } catch (_) { }
      return s;
    } catch (e) { return String(u); }
  }
  function toBytes(b64str) {
    var bin = atob(b64str), n = bin.length, out = new Uint8Array(n);
    for (var i = 0; i < n; i++) out[i] = bin.charCodeAt(i);
    return out;
  }
  function serve(key) {
    var files = window.__LAN_FILES || {};
    if (!Object.prototype.hasOwnProperty.call(files, key)) return null;
    var ext = (key.split('.').pop() || '').toLowerCase();
    var type = MIME[ext] || 'application/octet-stream';
    var bytes = toBytes(files[key]);
    return new Response(bytes, { status: 200, statusText: 'OK', headers: { 'Content-Type': type, 'Content-Length': String(bytes.length) } });
  }
  function scriptFor(key) {
    if (key.indexOf('voices-en/') === 0) return 'voices-en/data-en.js';
    if (key.indexOf('voices-ja/') === 0) return 'voices-ja/data-ja.js';
    if (key.indexOf('voices-ko/') === 0) return 'voices-ko/data-ko.js';
    if (key.indexOf('voices/') === 0) return 'voices/data-zh.js';
    return 'assets/lan-data-bin.js';
  }
  function loadScript(src) {
    if (!pending[src]) {
      pending[src] = new Promise(function (resolve, reject) {
        var s = document.createElement('script');
        s.src = src;
        s.async = true;
        s.onload = function () { resolve(true); };
        s.onerror = function () { pending[src] = null; reject(new Error('载入失败 ' + src)); };
        (document.head || document.documentElement).appendChild(s);
      });
    }
    return pending[src];
  }
  var origFetch = window.fetch ? window.fetch.bind(window) : null;
  window.fetch = function (input, init) {
    var key = keyOf(input);
    if (key === null) return origFetch ? origFetch(input, init) : Promise.reject(new Error('fetch unavailable'));
    var r = serve(key);
    if (r) return Promise.resolve(r);
    return loadScript(scriptFor(key)).then(function () {
      var r2 = serve(key);
      if (r2) return r2;
      return new Response('', { status: 404, statusText: 'Not Found' });
    }, function () {
      return new Response('', { status: 404, statusText: 'Not Found' });
    });
  };

  // 提前把二进制数据脚本挂上（defer 顺序里也在 mod-index 之前，这里再保底一次）
  if (!window.__LAN_FILES) loadScript('assets/lan-data-bin.js').catch(function () { });
})();