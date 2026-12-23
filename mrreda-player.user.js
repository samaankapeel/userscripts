// ==UserScript==
// @name         مشغل محاضرات مستر رضا الفاروق
// @namespace    https://samaankapeel.github.io/userscripts/
// @version      1.6.6
// @description  اختصارات كيبورد، وتسريع مؤقت بالضغط المطول على المسطرة أو كلك شمال، من غير أي حاجة ظاهرة على الصفحة، mrredaelfarouk.com
// @author       samaankapeel
// @match        *://*/*
// @run-at       document-start
// @grant        none
// @updateURL    https://samaankapeel.github.io/userscripts/mrreda-player.user.js
// @downloadURL  https://samaankapeel.github.io/userscripts/mrreda-player.user.js
// ==/UserScript==

/*
  1.6.6 - Number keys 0-4 set 1x through 2x. The parent page routes the
  shortcut to the cross-origin VdoCipher frame; no menu or indicator is drawn.
  1.6.5 - Holds from a paused state play at 2x, then return to paused on release.
  All holds restore the exact prior playback rate; a short Space press still
  toggles play/pause. Nothing is drawn or stored for this feature.

  1.6.3 — back to keyboard only. The resume position and the remembered
  speed/quality are gone, and the keys they left in localStorage are removed
  once. Nothing is saved, nothing is drawn, nothing extra runs.

  1.6.0 — keyboard only.
  Nothing is drawn, injected or moved on the page: no bar, no pill, no badge,
  no avatar, no stylesheet, no extra element of any kind. The script only
  listens for keys and talks to the video or the player frame already there.
*/

(function () {
  'use strict';
  if (window.__MRFE_KEYS_V2__) return;

  var SITE = /(^|\.)mrredaelfarouk\.com$/i;
  var PLAYER_HOSTS = /(vdocipher|youtube|youtu\.be|vimeo|bunny|mediadelivery|mux\.com|cloudflarestream|jwplayer|wistia|dailymotion|streamtape)/i;
  var VDOCIPHER_ORIGIN = 'https://player.vdocipher.com';
  var SPEEDS = [0.75, 1, 1.25, 1.5, 1.75, 2];

  // Runs on every site so it can reach a cross-origin player frame; it only
  // activates when this page, an ancestor frame, or the referrer is the platform.
  function isRelevant() {
    try { if (SITE.test(location.hostname)) return true; } catch (e) {}
    try {
      var anc = location.ancestorOrigins;
      if (anc) for (var i = 0; i < anc.length; i++) { if (/mrredaelfarouk\.com/i.test(anc[i])) return true; }
    } catch (e) {}
    try { if (/mrredaelfarouk\.com/i.test(document.referrer || '')) return true; } catch (e) {}
    return false;
  }
  if (!isRelevant()) return;
  window.__MRFE_KEYS_V2__ = true;

  // One-time cleanup: 1.6.1/1.6.2 saved the resume position and the speed and
  // quality under mrfe:* keys. They are not used any more, so drop them.
  try {
    if (SITE.test(location.hostname)) {
      for (var _k = localStorage.length - 1; _k >= 0; _k--) {
        var _name = localStorage.key(_k);
        if (_name && _name.indexOf('mrfe:') === 0) localStorage.removeItem(_name);
      }
    }
  } catch (e) {}

  var state = { video: null, frame: null, speedIdx: 1, pendingSpeed: null };
  window.__MRFE_KEY_STATE__ = state;

  function isTyping(el) {
    if (!el) return false;
    var tag = (el.tagName || '').toUpperCase();
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return true;
    if (el.isContentEditable) return true;
    try { if ((el.getAttribute('role') || '').toLowerCase() === 'searchbox') return true; } catch (e) {}
    var root = el.getRootNode && el.getRootNode();
    if (root && root.host && root.host.isContentEditable) return true;
    return false;
  }

  /* ---------- finding the player (read only, nothing is added) ---------- */
  function areaOf(el) {
    try {
      var r = el.getBoundingClientRect();
      if (!r.width || !r.height) return 0;
      var cs = getComputedStyle(el);
      if (cs.display === 'none' || cs.visibility === 'hidden' || parseFloat(cs.opacity) === 0) return 0;
      return r.width * r.height;
    } catch (e) { return 0; }
  }
  function walkVideos(root, out, depth) {
    if (!root || depth > 8) return out;
    var list;
    try { list = root.querySelectorAll('video'); } catch (e) { list = []; }
    for (var i = 0; i < list.length; i++) out.push(list[i]);
    var all;
    try { all = root.querySelectorAll('*'); } catch (e) { all = []; }
    for (var j = 0; j < all.length && j < 6000; j++) {
      var sr = null;
      try { sr = all[j].shadowRoot; } catch (e) {}
      if (sr) walkVideos(sr, out, depth + 1);
    }
    return out;
  }
  function videosIn(doc) {
    var out = [];
    try {
      var quick = doc.querySelectorAll('video');
      for (var i = 0; i < quick.length; i++) out.push(quick[i]);
      if (out.length) return out;
      walkVideos(doc, out, 0);
    } catch (e) {}
    return out;
  }
  function pickBest(list) {
    var best = null, bestScore = -1;
    for (var i = 0; i < list.length; i++) {
      var v = list[i];
      var a = areaOf(v);
      var score = a;
      if (!v.paused && !v.ended) score += 1e7;
      if (v.readyState > 0) score += 1e5;
      if (a === 0 && !v.paused) score = 1e6;
      if (score > bestScore) { bestScore = score; best = v; }
    }
    return best;
  }
  function framesIn(doc) {
    var out = [];
    try {
      var fr = doc.querySelectorAll('iframe, frame');
      for (var i = 0; i < fr.length; i++) out.push(fr[i]);
    } catch (e) {}
    return out;
  }
  function docOf(frame) {
    try {
      var d = frame.contentDocument;
      if (d && d.documentElement) return d;
    } catch (e) {}
    return null;
  }
  function resolve() {
    var own = videosIn(document);
    if (own.length) {
      var v = pickBest(own);
      if (v) return { video: v };
    }
    var frames = framesIn(document);
    for (var i = 0; i < frames.length; i++) {
      var d = docOf(frames[i]);
      if (!d) continue;
      var vs = videosIn(d);
      if (vs.length) {
        var vv = pickBest(vs);
        if (vv) return { video: vv };
      }
    }
    return null;
  }
  function playerFrame() {
    var best = null, bestA = 0;
    var fr = framesIn(document);
    for (var i = 0; i < fr.length; i++) {
      var f = fr[i];
      if (!PLAYER_HOSTS.test(f.src || '')) continue;
      var a = areaOf(f);
      if (a > bestA) { bestA = a; best = f; }
    }
    return bestA > 40000 ? best : null;
  }
  function vdoCipherFrame() {
    var best = null, bestA = 0;
    var fr = framesIn(document);
    for (var i = 0; i < fr.length; i++) {
      var f = fr[i];
      var origin = '';
      try { origin = new URL(f.src, location.href).origin; } catch (e) {}
      if (origin !== VDOCIPHER_ORIGIN) continue;
      var a = areaOf(f);
      if (a > bestA) { bestA = a; best = f; }
    }
    return best;
  }
  function inVdoCipherFrame() {
    try { return location.origin === VDOCIPHER_ORIGIN; } catch (e) { return false; }
  }

  /* ---------- fullscreen ---------- */
  function fsEl() {
    return document.fullscreenElement || document.webkitFullscreenElement || document.mozFullScreenElement || null;
  }
  function exitFs() {
    var fn = document.exitFullscreen || document.webkitExitFullscreen || document.mozCancelFullScreen || document.msExitFullscreen;
    if (!fn) return;
    try {
      var p = fn.call(document);
      if (p && p.catch) p.catch(function () {});
    } catch (e) {}
  }
  function requestFs(node, onFail) {
    var fn = node && (node.requestFullscreen || node.webkitRequestFullscreen || node.mozRequestFullScreen || node.msRequestFullscreen);
    if (!fn) { if (onFail) onFail(); return; }
    var p = null;
    try { p = fn.call(node); } catch (e) { p = null; }
    if (p && p.catch) p.catch(function () { if (onFail) onFail(); });
  }
  // a box big enough to be the player, inside this document
  function fsTarget() {
    var v = state.video;
    if (!v) return null;
    var el = v.parentElement;
    for (var i = 0; i < 4 && el && el !== document.body && el !== document.documentElement; i++) {
      var r = el.getBoundingClientRect();
      if (r.width > 240 && r.height > 140) return el;
      el = el.parentElement;
    }
    if (v.parentElement && v.parentElement !== document.documentElement) return v.parentElement;
    return v;
  }
  // Ask the page above us to fullscreen the player frame instead. This is the
  // path that works when the key is pressed inside the VdoCipher frame.
  function askParent() {
    if (window.top === window) return false;
    try { window.top.postMessage({ mrfe: 'fs' }, '*'); return true; } catch (e) { return false; }
  }
  function fullscreenFrame() {
    var f = playerFrame();
    if (!f) return false;
    requestFs(f, function () {});
    return true;
  }
  function toggleFullscreen() {
    if (fsEl()) { exitFs(); return; }
    var t = fsTarget();
    if (t) {
      requestFs(t, function () {
        // the player's own container refused: fall back to the frame we live in
        if (askParent()) return;
        var v = state.video;
        if (v && v !== t) requestFs(v, function () {});
      });
      return;
    }
    if (askParent()) return;
    fullscreenFrame();
  }
  function onFsMessage(ev) {
    var d = ev && ev.data;
    if (!d || typeof d !== 'object') return;
    if (d.mrfe === 'set-speed') {
      if (window.top === window || ev.source !== window.parent || !/^https?:\/\/(?:www\.)?mrredaelfarouk\.com$/i.test(ev.origin || '')) return;
      var speedIdx = SPEEDS.indexOf(Number(d.rate));
      if (speedIdx < 0) return;
      state.speedIdx = speedIdx;
      if (state.video) {
        try { state.video.playbackRate = SPEEDS[speedIdx]; } catch (e) {}
        state.pendingSpeed = null;
      } else state.pendingSpeed = SPEEDS[speedIdx];
      return;
    }
    if (d.mrfe === 'fs') {
      if (window.top !== window) return;
      if (fsEl()) { exitFs(); return; }
      fullscreenFrame();
      return;
    }
  }

  /* ---------- actions ---------- */
  function togglePlay() {
    var v = state.video; if (!v) return;
    if (v.paused || v.ended) { var p = v.play(); if (p && p.catch) p.catch(function () {}); }
    else v.pause();
  }
  function seekBy(delta) {
    var v = state.video; if (!v) return;
    var d = isFinite(v.duration) ? v.duration : 1e9;
    v.currentTime = Math.min(Math.max(0, v.currentTime + delta), Math.max(0, d - 0.25));
  }
  function nudgeVolume(delta) {
    var v = state.video; if (!v) return;
    v.muted = false;
    v.volume = Math.min(1, Math.max(0, v.volume + delta));
  }
  function toggleMute() {
    var v = state.video; if (!v) return;
    v.muted = !v.muted;
  }
  function cycleSpeed(dir) {
    state.speedIdx = (state.speedIdx + (dir > 0 ? 1 : SPEEDS.length - 1)) % SPEEDS.length;
    var r = SPEEDS[state.speedIdx];
    if (state.video) state.video.playbackRate = r;
  }
  function speedRateForDigit(e) {
    if (e.shiftKey) return null;
    var code = e.code || '';
    var match = /^Digit([0-4])$/.exec(code);
    if (match) return [1, 1.25, 1.5, 1.75, 2][Number(match[1])];
    var key = e.key || '';
    var digit = '01234'.indexOf(key);
    if (digit >= 0 && (code === '' || /^Numpad[0-4]$/.test(code))) return [1, 1.25, 1.5, 1.75, 2][digit];
    var arabicDigit = '٠١٢٣٤'.indexOf(key);
    if (arabicDigit >= 0 && code === '') return [1, 1.25, 1.5, 1.75, 2][arabicDigit];
    return null;
  }
  function setSpeed(rate) {
    var idx = SPEEDS.indexOf(Number(rate));
    if (idx < 0) return false;
    state.speedIdx = idx;
    if (state.video) {
      try { state.video.playbackRate = SPEEDS[idx]; return true; } catch (e) { return false; }
    }
    if (inVdoCipherFrame()) {
      state.pendingSpeed = SPEEDS[idx];
      return true;
    }
    var frame = vdoCipherFrame();
    if (!frame || !frame.contentWindow) return false;
    try {
      frame.contentWindow.postMessage({ mrfe: 'set-speed', rate: SPEEDS[idx] }, VDOCIPHER_ORIGIN);
      return true;
    } catch (e) { return false; }
  }

  /* ---------- keyboard shortcuts ---------- */
  // The physical key comes first: event.code is the same on every keyboard
  // layout, so the shortcuts keep working while the Arabic layout is on (there
  // the F key types ب). The produced character is only a fallback, and it
  // accepts the Latin and the Arabic letter that share each key.
  function onKey(e) {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (isTyping(e.target)) return;

    var code = e.code || '';
    var k = e.key || '';
    var shift = e.shiftKey;
    var handled = true;
    var speedRate = speedRateForDigit(e);

    if (speedRate !== null && (state.video || vdoCipherFrame() || inVdoCipherFrame())) setSpeed(speedRate);
    else if (code === 'Space' || k === ' ' || k === 'Spacebar') {
      var holdKeyDown = window.__MRFE_HOLD_SPACE_KEYDOWN__;
      if (typeof holdKeyDown === 'function') holdKeyDown(); else togglePlay();
    }
    else if (code === 'KeyK' || k === 'k' || k === 'K' || k === 'ن') togglePlay();
    else if (code === 'ArrowLeft' || k === 'ArrowLeft') seekBy(shift ? -30 : -5);
    else if (code === 'ArrowRight' || k === 'ArrowRight') seekBy(shift ? 30 : 5);
    else if (code === 'ArrowUp' || k === 'ArrowUp') nudgeVolume(0.1);
    else if (code === 'ArrowDown' || k === 'ArrowDown') nudgeVolume(-0.1);
    else if (code === 'KeyM' || k === 'm' || k === 'M' || k === 'ة') toggleMute();
    else if (code === 'KeyF' || k === 'f' || k === 'F' || k === 'ب') toggleFullscreen();
    else if (code === 'KeyJ' || k === 'j' || k === 'J' || k === 'ت') seekBy(-10);
    else if (code === 'KeyL' || k === 'l' || k === 'L' || k === 'م') seekBy(10);
    else if ((code === 'Period' || code === 'Comma') && shift) cycleSpeed(code === 'Period' ? 1 : -1);
    else if (k === '>') cycleSpeed(1);
    else if (k === '<') cycleSpeed(-1);
    else handled = false;

    if (handled) {
      e.preventDefault();
      e.stopImmediatePropagation();
      e.stopPropagation();
    }
  }

  /* ---------- keep track of the player, draw nothing ---------- */
  function tick() {
    var r = null;
    try { r = resolve(); } catch (e) { r = null; }
    state.video = r ? r.video : null;
    if (state.video) {
      if (state.pendingSpeed !== null) {
        try { state.video.playbackRate = state.pendingSpeed; } catch (e) {}
        state.pendingSpeed = null;
      }
      var idx = SPEEDS.indexOf(Number(state.video.playbackRate) || 1);
      if (idx >= 0 && !state.speedTouched) state.speedIdx = idx;
    }
    state.frame = playerFrame();
  }
  var started = false;
  function boot() {
    if (started) return;
    started = true;
    window.addEventListener('keydown', onKey, true);
    window.addEventListener('keyup', function (e) {
      if (isTyping(e.target) || !(e.code === 'Space' || e.key === ' ' || e.key === 'Spacebar')) return;
      var holdKeyUp = window.__MRFE_HOLD_SPACE_KEYUP__;
      if (typeof holdKeyUp === 'function') holdKeyUp(togglePlay); else togglePlay();
      e.preventDefault();
      e.stopImmediatePropagation();
      e.stopPropagation();
    }, true);
    window.addEventListener('message', onFsMessage, false);
    tick();
    try { new MutationObserver(tick).observe(document.documentElement, { childList: true, subtree: true }); } catch (e) {}
    setInterval(tick, 1500);
  }
  if (document.documentElement) boot();
  else {
    try {
      var mo0 = new MutationObserver(function () {
        if (document.documentElement) { mo0.disconnect(); boot(); }
      });
      mo0.observe(document, { childList: true, subtree: true });
    } catch (e) {}
    setTimeout(boot, 300);
  }
})();

(function () {
  'use strict';
  if (window.__MRFE_HOLD_164__) return;

  var SITE = /(^|\.)mrredaelfarouk\.com$/i;
  var PLAYER_ORIGIN = 'https://player.vdocipher.com';
  var HOLD_MS = 350;
  var mouseTimer = null;
  var spaceTimer = null;
  var active = null;
  var remoteFrame = null;
  var spaceDown = false;
  var spaceLongTriggered = false;

  function isRelevant() {
    try { if (SITE.test(location.hostname)) return true; } catch (e) {}
    try {
      var origins = location.ancestorOrigins;
      if (origins) for (var i = 0; i < origins.length; i++) {
        if (/mrredaelfarouk\.com/i.test(origins[i])) return true;
      }
    } catch (e) {}
    try { return /mrredaelfarouk\.com/i.test(document.referrer || ''); } catch (e) {}
    return false;
  }
  if (!isRelevant()) return;
  window.__MRFE_HOLD_164__ = true;

  function platformOrigin(origin) {
    return /^https?:\/\/(?:www\.)?mrredaelfarouk\.com$/i.test(origin || '');
  }
  function vdoFrameFor(source) {
    var frames;
    try { frames = document.querySelectorAll('iframe,frame'); } catch (e) { return null; }
    for (var i = 0; i < frames.length; i++) {
      var frame = frames[i];
      if (frame.contentWindow !== source) continue;
      try { if (new URL(frame.src, location.href).origin === PLAYER_ORIGIN) return frame; } catch (e) {}
    }
    return null;
  }
  function notifyParent(kind) {
    if (window.top === window) return;
    try { window.top.postMessage({ mrfe: kind }, '*'); } catch (e) {}
  }
  function chooseVideo() {
    var videos;
    try { videos = document.querySelectorAll('video'); } catch (e) { return null; }
    var best = null;
    var score = -1;
    for (var i = 0; i < videos.length; i++) {
      var video = videos[i];
      var r;
      try { r = video.getBoundingClientRect(); } catch (e) { r = null; }
      var area = r && r.width && r.height ? r.width * r.height : 0;
      var candidate = area + (video.readyState > 0 ? 100000 : 0) + (!video.paused && !video.ended ? 10000000 : 0);
      if (candidate > score) { score = candidate; best = video; }
    }
    return best;
  }
  function beginRateHold(source) {
    if (active) return;
    var video = chooseVideo();
    if (!video) return;
    var rate = Number(video.playbackRate);
    if (!isFinite(rate)) return;
    var idx = -1;
    try {
      var keyState = window.__MRFE_KEY_STATE__;
      if (keyState && typeof keyState.speedIdx === 'number') idx = keyState.speedIdx;
    } catch (e) {}
    active = { source: source, video: video, rate: rate, speedIdx: idx, wasPaused: !!video.paused };
    try { video.playbackRate = 2; } catch (e) { active = null; return; }
    if (active.wasPaused) {
      try {
        var playResult = video.play();
        if (playResult && playResult.catch) playResult.catch(function () {});
      } catch (e) {}
    }
  }
  function restoreRate(source) {
    if (!active || (source && active.source !== source)) return;
    var held = active;
    try { held.video.playbackRate = held.rate; } catch (e) {}
    if (held.speedIdx >= 0) {
      try {
        var keyState = window.__MRFE_KEY_STATE__;
        if (keyState) keyState.speedIdx = held.speedIdx;
      } catch (e) {}
    }
    if (held.wasPaused) {
      try { held.video.pause(); } catch (e) {}
      setTimeout(function () {
        try { if (!held.video.paused) held.video.pause(); } catch (e) {}
      }, 0);
    }
    active = null;
  }
  function startMouse(event) {
    if (!event || event.button !== 0 || mouseTimer !== null) return;
    if (window.top === window) {
      var target = event.target;
      var tag = target && (target.tagName || '').toUpperCase();
      if (tag !== 'VIDEO' && !(target && target.closest && target.closest('video'))) return;
    }
    if (window.top !== window) notifyParent('hold-start');
    mouseTimer = setTimeout(function () {
      mouseTimer = null;
      beginRateHold('mouse');
    }, HOLD_MS);
  }
  function releaseMouse(notify) {
    if (mouseTimer !== null) {
      clearTimeout(mouseTimer);
      mouseTimer = null;
    }
    restoreRate('mouse');
    if (notify) notifyParent('hold-end');
  }
  function startSpace() {
    if (spaceDown) return;
    spaceDown = true;
    spaceLongTriggered = false;
    spaceTimer = setTimeout(function () {
      spaceTimer = null;
      spaceLongTriggered = true;
      beginRateHold('space');
    }, HOLD_MS);
  }
  function releaseSpace(togglePlay) {
    if (!spaceDown) return;
    spaceDown = false;
    if (spaceTimer !== null) {
      clearTimeout(spaceTimer);
      spaceTimer = null;
    }
    var wasLong = spaceLongTriggered;
    spaceLongTriggered = false;
    restoreRate('space');
    if (!wasLong && typeof togglePlay === 'function') togglePlay();
  }
  function handleMessage(event) {
    var data = event && event.data;
    if (!data || typeof data !== 'object') return;

    if (window.top !== window) {
      if (data.mrfe === 'hold-release' && event.source === window.top && platformOrigin(event.origin)) {
        releaseMouse(true);
      }
      return;
    }

    if (data.mrfe === 'hold-start' && event.origin === PLAYER_ORIGIN) {
      if (vdoFrameFor(event.source)) remoteFrame = event.source;
    } else if (data.mrfe === 'hold-end' && event.origin === PLAYER_ORIGIN && remoteFrame === event.source) {
      remoteFrame = null;
    }
  }
  function releaseRemote() {
    var source = remoteFrame;
    remoteFrame = null;
    if (!source) return;
    try { source.postMessage({ mrfe: 'hold-release' }, PLAYER_ORIGIN); } catch (e) {}
  }
  function onMouseUp() {
    releaseMouse(true);
    if (window.top === window) releaseRemote();
  }
  function onBlur() {
    if (window.top === window) releaseRemote();
    releaseMouse(true);
    releaseSpace(null);
  }
  function onVisibilityChange() {
    if (document.visibilityState === 'hidden') onBlur();
  }

  window.__MRFE_HOLD_SPACE_KEYDOWN__ = startSpace;
  window.__MRFE_HOLD_SPACE_KEYUP__ = releaseSpace;
  window.addEventListener('mousedown', startMouse, true);
  window.addEventListener('mouseup', onMouseUp, true);
  window.addEventListener('pointercancel', onMouseUp, true);
  window.addEventListener('blur', onBlur, false);
  window.addEventListener('message', handleMessage, false);
  document.addEventListener('visibilitychange', onVisibilityChange, false);
})();
