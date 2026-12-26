/* DLSS 帧生成（外掛）2026-12-20
 * 只做「插帧」，不动渲染分辨率/画质：游戏照原样按自己的节奏画满分辨率画面，
 * 本脚本在它上面盖一层 2D 画布，用两次真实画面之间的时间做交叉混合，把显示帧数补齐。
 * 外掛 App 的「DLSS 帧生成」滑杆 = 每个真实帧后面最多插多少张生成帧（1×~6×，最终受屏幕刷新率封顶）。
 * 统计：window.bl12FG.fpsReal（真实帧/秒）、fpsOut（输出帧/秒）。
 */
(function () {
  'use strict'
  var nraf = window.requestAnimationFrame.bind(window)
  var now0 = function () { return performance.now() }
  var hack = window.bl12Hack = Object.assign(
    {speed: 1, look: 1, bright: 100, worldVolume: 1, fov: 0, infExt: false, dlss: 1}, window.bl12Hack)
  var S = window.bl12FG = {n: 1, on: false, fpsReal: 0, fpsOut: 0, ready: false}
  var game = null, ov = null, octx = null, A = null, B = null, actx = null, bctx = null
  var probe = null, pctx = null
  var lastReal = 0, interval = 16.7, gen = 0, lastHash = -1
  var realTimes = [], outTimes = [], idleSince = 0

  // 为了能在任意时刻把 WebGL 画布复制出来（否则合成后 backbuffer 会被清空变黑），
  // 给 WebGL 上下文强制加上 preserveDrawingBuffer:true —— 只影响拷贝方式，不改分辨率/画质。
  try {
    var origGet = HTMLCanvasElement.prototype.getContext
    HTMLCanvasElement.prototype.getContext = function (type, attrs) {
      if (type === 'webgl2' || type === 'webgl' || type === 'experimental-webgl') {
        attrs = Object.assign({}, attrs || {}, {preserveDrawingBuffer: true})
      }
      return origGet.call(this, type, attrs)
    }
  } catch (e) {}

  function ensure () {
    if (ov) return true
    game = game || document.getElementById('game')
    if (!game) return false
    ov = document.createElement('canvas')
    ov.id = 'dlssFg'
    ov.setAttribute('aria-hidden', 'true')
    ov.style.cssText = 'position:fixed;left:0;top:0;width:100vw;height:100vh;height:100dvh;pointer-events:none;display:none;background:#000'
    game.insertAdjacentElement('afterend', ov) // #game 之后、其余 UI 之前：盖住 3D 画面但不遮手机/按钮
    octx = ov.getContext('2d', {alpha: false})
    A = document.createElement('canvas'); B = document.createElement('canvas')
    actx = A.getContext('2d', {alpha: false}); bctx = B.getContext('2d', {alpha: false})
    probe = document.createElement('canvas'); probe.width = 32; probe.height = 24
    pctx = probe.getContext('2d', {alpha: false, willReadFrequently: true})
    return true
  }

  function syncSize () {
    if (!game || !ov) return false
    var w = game.width | 0, h = game.height | 0
    if (!w || !h) return false
    if (ov.width !== w || ov.height !== h) {
      ov.width = w; ov.height = h
      A.width = w; A.height = h
      B.width = w; B.height = h
    }
    return true
  }

  // 缩小到 32×24 采样，哈希变了 = 游戏真的画了新的一帧
  function frameHash () {
    try {
      pctx.drawImage(game, 0, 0, 32, 24)
      var d = pctx.getImageData(0, 0, 32, 24).data
      var h = 2166136261
      for (var i = 0; i < d.length; i += 4) {
        h = (h ^ d[i]) * 16777619
        h = (h ^ d[i + 1]) * 16777619
        h = (h ^ d[i + 2]) * 16777619
      }
      return h | 0
    } catch (e) { return -2 }
  }

  function stats (now) {
    while (realTimes.length && now - realTimes[0] > 1000) realTimes.shift()
    while (outTimes.length && now - outTimes[0] > 1000) outTimes.shift()
    S.fpsReal = realTimes.length
    S.fpsOut = outTimes.length
  }

  function off (restoreHack) {
    S.on = false
    if (restoreHack) hack.dlss = 1
    if (ov) ov.style.display = 'none'
  }

  function tick () {
    nraf(tick)
    if (!S.on) return
    if (!ensure() || !syncSize()) return
    var now = now0()
    if (!idleSince) idleSince = now
    var h = frameHash()
    if (h !== lastHash && h !== -2) {
      lastHash = h
      idleSince = 0
      if (lastReal) {
        var d = now - lastReal
        if (d > 2 && d < 400) interval = interval * 0.7 + d * 0.3
      }
      var first = !lastReal
      // A <- 上一张完整画面, B <- 刚画好的这一张
      var tc = A; A = B; B = tc
      var tx = actx; actx = bctx; bctx = tx
      try { bctx.drawImage(game, 0, 0, B.width, B.height) } catch (e) {}
      lastReal = now
      gen = 0
      realTimes.push(now)
      octx.globalAlpha = 1
      octx.drawImage(first ? B : A, 0, 0)
      outTimes.push(now)
      stats(now)
      return
    }
    // 没有新真实帧：按时间在 A→B 之间插值（最多 N-1 张）
    if (!lastReal) {
      if (now - idleSince > 2000) off(true) // 2 秒都没见到真实帧：说明挂不上，自动退回原生画质
      return
    }
    var ph = Math.min(1, (now - lastReal) / Math.max(4, interval))
    if (gen >= S.n - 1) ph = 1; else gen++
    octx.globalAlpha = 1
    if (ph >= 1) {
      octx.drawImage(B, 0, 0)
    } else {
      octx.drawImage(A, 0, 0)
      octx.globalAlpha = ph
      octx.drawImage(B, 0, 0)
      octx.globalAlpha = 1
    }
    outTimes.push(now)
    stats(now)
  }
  nraf(tick)

  S.set = function (n) {
    n = Math.max(1, Math.min(6, Math.round(+n || 1)))
    S.n = n
    hack.dlss = n
    if (n <= 1) { off(false); return }
    if (!ensure()) { hack.dlss = 1; S.n = 1; return }
    syncSize()
    ov.style.display = 'block'
    S.on = true
    lastReal = 0; gen = 0; interval = 16.7; idleSince = 0; lastHash = -1
    realTimes.length = 0; outTimes.length = 0
  }

  // 启动时按 window.bl12Hack.dlss 恢复（默认 1 = 关闭）
  S.set(hack.dlss || 1)
  S.ready = true
})()