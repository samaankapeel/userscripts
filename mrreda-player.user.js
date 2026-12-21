// ==UserScript==
// @name         مشغل محاضرات مستر رضا الفاروق
// @namespace    https://samaankapeel.github.io/userscripts/
// @version      1.6.2
// @description  اختصارات كيبورد للمحاضرات + سرعة وجودة محفوظتين تلقائياً، من غير أي حاجة ظاهرة على الصفحة — mrredaelfarouk.com
// @author       samaankapeel
// @match        *://*/*
// @run-at       document-start
// @grant        none
// @updateURL    https://samaankapeel.github.io/userscripts/mrreda-player.user.js
// @downloadURL  https://samaankapeel.github.io/userscripts/mrreda-player.user.js
// ==/UserScript==

/*
  1.6.2 — remembers the speed and the quality he picks in the player's own
  menu (and keeps the last position), then puts them back on every lecture.
  Still nothing drawn: no bar, no badge, no stylesheet, no extra element.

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

  var state = { video: null, frame: null, speedIdx: 1 };

  function isTyping(el) {
    if (!el) return false;
    var tag = (el.tagName || '').toUpperCase();
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return true;
    if (el.isContentEditable) return true;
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

  /* ---------- remembered speed and quality ---------- */
  // He sets both from the player's own menu; this only writes them down and
  // puts them back next time. Nothing is drawn and no key is added for them.
  var PREFS_KEY = 'mrfe:prefs';
  var DEF_SPEED = 1.5;
  var DEF_QUALITY = 800000;          // 800 kbps; 0 means "leave it on Auto"
  var prefs = null;

  function siteOwner() { return window.top === window && SITE.test(location.hostname); }
  function loadPrefs() {
    if (prefs) return prefs;
    prefs = { speed: DEF_SPEED, quality: DEF_QUALITY };
    try {
      var raw = localStorage.getItem(PREFS_KEY);
      if (raw) {
        var o = JSON.parse(raw);
        if (o) {
          var s = Number(o.speed);
          if (isFinite(s) && s >= 0.25 && s <= 4) prefs.speed = s;
          var q = Number(o.quality);
          if (isFinite(q) && q >= 0) prefs.quality = q;
        }
      }
    } catch (e) {}
    return prefs;
  }
  function savePrefs() {
    if (!siteOwner()) return;
    try { localStorage.setItem(PREFS_KEY, JSON.stringify(prefs)); } catch (e) {}
  }

  // The site builds the player itself and leaves its documented API on the
  // page (window.VdoPlayer). We only ask for the instance once the player is
  // already talking, so we never race the site's own creation.
  var playerLive = false, liveFrame = null;
  function playerFrameNow() {
    var f = playerFrame();
    if (f !== liveFrame) { liveFrame = f; playerLive = false; }
    return f;
  }
  function vdoPlayer() {
    if (!playerLive) return null;
    try {
      var V = window.VdoPlayer;
      if (!V || !V.getInstance) return null;
      var f = playerFrameNow();
      if (!f) return null;
      return V.getInstance(f) || null;
    } catch (e) { return null; }
  }
  function onPlayerMessage(ev) {
    if (playerLive) return;
    try {
      if (!ev || typeof ev.data !== 'string') return;
      if (ev.data.indexOf('{"type":"@vdo/') !== 0) return;
      var f = playerFrameNow();
      if (f && ev.source === f.contentWindow) playerLive = true;
    } catch (e) {}
  }

  var quals = null, qualAt = 0, qualBusy = false;
  function fetchQualities(cb) {
    var p = vdoPlayer();
    if (!p || !p.api || !p.api.getVideoQualities) { if (cb) cb(null); return; }
    if (qualBusy) return;
    qualBusy = true;
    var done = function (res) {
      qualBusy = false;
      qualAt = Date.now();
      var list = (res && res.qualities) ? res.qualities.slice() : null;
      if (list && list.length) {
        list.sort(function (a, b) { return (a.bandwidth || 0) - (b.bandwidth || 0); });
        list.adaptive = !!(res && res.adaptive);
        quals = list;
      }
      if (cb) cb(quals);
    };
    try {
      var r = p.api.getVideoQualities();
      if (r && r.then) r.then(done, function () { qualBusy = false; if (cb) cb(null); });
      else done(r);
    } catch (e) { qualBusy = false; if (cb) cb(null); }
  }
  function activeQual() {
    if (!quals) return null;
    for (var i = 0; i < quals.length; i++) if (quals[i].active) return quals[i];
    return null;
  }
  function nearestQual(bw) {
    if (!quals || !quals.length) return null;
    var best = quals[0], bestD = Math.abs((best.bandwidth || 0) - bw);
    for (var i = 1; i < quals.length; i++) {
      var d = Math.abs((quals[i].bandwidth || 0) - bw);
      if (d < bestD) { best = quals[i]; bestD = d; }
    }
    return best;
  }
  function setQuality(q) {
    var p = vdoPlayer();
    if (!p || !p.api || !q) return false;
    try { p.api.setVideoQuality(q.id); return true; } catch (e) { return false; }
  }
  function curRate(p) {
    try { var r = Number(p.video && p.video.playbackRate); return isFinite(r) ? r : 0; } catch (e) { return 0; }
  }
  function putRate(p, r) {
    try { p.video.playbackRate = r; return true; } catch (e) { return false; }
  }

  var applyAt = 0, appliedSpeed = false, appliedQual = false, appliedBw = 0;
  var asserts = 0, lastAssert = 0;
  var seenRate = 0, seenRateN = 0, seenBw = 0, seenBwN = 0, hasPlayed = false;

  function applyAndWatch() {
    if (!siteOwner()) return;
    var p = vdoPlayer();
    if (!p || !p.video) return;
    var pr = loadPrefs();
    if (!applyAt) applyAt = Date.now();
    var age = Date.now() - applyAt;

    if (!appliedSpeed) {
      var r0 = curRate(p);
      if (r0 > 0) {
        if (Math.abs(r0 - pr.speed) > 0.02) putRate(p, pr.speed);
        appliedSpeed = true;
      }
    }
    if (!appliedQual && pr.quality > 0 && Date.now() - qualAt > 2500) {
      fetchQualities(function (list) {
        if (!list || !list.length || appliedQual) return;
        var q = nearestQual(loadPrefs().quality);
        if (!q) return;
        appliedBw = q.bandwidth || 0;
        if (!q.active) setQuality(q);
        appliedQual = true;
      });
    }

    var playing = false;
    try { playing = !p.video.paused; } catch (e) {}
    if (playing) hasPlayed = true;
    if (age < 20000 && !playing && asserts < 3 && Date.now() - lastAssert > 2000) {
      lastAssert = Date.now();
      asserts++;
      if (appliedSpeed && Math.abs(curRate(p) - pr.speed) > 0.02) putRate(p, pr.speed);
      if (appliedQual && appliedBw && pr.quality > 0 && Date.now() - qualAt > 2500) {
        fetchQualities(function (list) {
          if (!list || !list.length) return;
          var a = activeQual();
          if (a && (a.bandwidth || 0) !== appliedBw) setQuality(nearestQual(appliedBw));
        });
      }
    }

    if (appliedSpeed && age > 4000) {
      var r = curRate(p);
      if (r > 0 && Math.abs(r - pr.speed) > 0.02) {
        if (seenRate && Math.abs(r - seenRate) < 0.02) seenRateN++;
        else { seenRate = r; seenRateN = 1; }
        if (seenRateN >= 3) { pr.speed = Math.round(r * 100) / 100; savePrefs(); seenRateN = 0; }
      } else { seenRate = 0; seenRateN = 0; }
    }
    // Quality: only a level he picked by hand (adaptive off) counts, and only
    // once it has stayed there for a while, so a buffer hiccup or the player's
    // own start-up choice is not mistaken for a choice of his.
    if (appliedQual && hasPlayed && age > 15000 && Date.now() - qualAt > 2500) {
      fetchQualities(function (list) {
        if (!list || !list.length || quals.adaptive) { seenBw = 0; seenBwN = 0; return; }
        var prr = loadPrefs();
        var a = activeQual();
        var bw = a ? (a.bandwidth || 0) : 0;
        if (bw && bw !== appliedBw && bw !== prr.quality) {
          if (seenBw === bw) seenBwN++; else { seenBw = bw; seenBwN = 1; }
          if (seenBwN >= 5) { prr.quality = bw; savePrefs(); seenBwN = 0; }
        } else { seenBw = 0; seenBwN = 0; }
      });
    }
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
    if (d.mrfe === 'fs') {
      if (window.top !== window) return;
      if (fsEl()) { exitFs(); return; }
      fullscreenFrame();
      return;
    }
    if (d.mrfe === 'pos-query' || d.mrfe === 'pos-set' || d.mrfe === 'pos-clear') {
      if (window.top !== window || !SITE.test(location.hostname)) return;
      if (!fromChildFrame(ev)) return;
      if (d.mrfe === 'pos-query') {
        try { ev.source.postMessage({ mrfe: 'pos', t: readPos() }, '*'); } catch (e) {}
      } else if (d.mrfe === 'pos-set') {
        if (typeof d.t === 'number') writePos(d.t);
      } else clearPos();
      return;
    }
    if (d.mrfe === 'speed-set') {
      if (!siteOwner() || !fromChildFrame(ev)) return;
      var sp = Number(d.v);
      if (isFinite(sp) && sp >= 0.25 && sp <= 4) { loadPrefs().speed = sp; savePrefs(); }
      return;
    }
    if (d.mrfe === 'pos') resumeAt(state.video, d.t);
  }

  /* ---------- silent resume: remember where he stopped ---------- */
  var lastWrite = 0, resumed = false, endedHooked = null;

  function posKey() { return 'mrfe:pos:' + location.pathname; }
  function readPos() {
    try { var r = localStorage.getItem(posKey()); var n = r ? Number(r) : -1; return isFinite(n) ? n : -1; } catch (e) { return -1; }
  }
  function writePos(t) { try { localStorage.setItem(posKey(), String(Math.max(0, Math.floor(t)))); } catch (e) {} }
  function clearPos() { try { localStorage.removeItem(posKey()); } catch (e) {} }
  function fromChildFrame(ev) {
    if (!ev || !ev.source) return false;
    var fr = framesIn(document);
    for (var i = 0; i < fr.length; i++) {
      try { if (fr[i].contentWindow === ev.source) return true; } catch (e) {}
    }
    return false;
  }
  function resumeAt(v, t) {
    if (resumed || !v || typeof t !== 'number' || !isFinite(t) || t < 5) return;
    var d = v.duration;
    if (!isFinite(d) || d <= 0) return;
    resumed = true;
    if (t > d - 20) {                               // finished: start from the top next time
      if (window.top === window) { if (SITE.test(location.hostname)) clearPos(); }
      else { try { window.top.postMessage({ mrfe: 'pos-clear' }, '*'); } catch (e) {} }
      return;
    }
    try { v.currentTime = t; } catch (e) {}
  }
  function trackPosition() {
    var v = state.video;
    if (!v) return;
    if (endedHooked !== v) {
      endedHooked = v;
      v.addEventListener('ended', function () {
        if (window.top === window) { if (SITE.test(location.hostname)) clearPos(); }
        else { try { window.top.postMessage({ mrfe: 'pos-clear' }, '*'); } catch (e) {} }
      });
    }
    if (!resumed) {
      if (window.top === window) resumeAt(v, readPos());
      else { try { window.top.postMessage({ mrfe: 'pos-query' }, '*'); } catch (e) {} }
    }
    if (v.paused || v.ended) return;
    var now = Date.now();
    if (now - lastWrite < 4000) return;
    lastWrite = now;
    if (window.top === window) { if (SITE.test(location.hostname)) writePos(v.currentTime); }
    else { try { window.top.postMessage({ mrfe: 'pos-set', t: v.currentTime }, '*'); } catch (e) {} }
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
    // keep the remembered speed in step, so the next lecture opens at it
    if (siteOwner()) { loadPrefs().speed = r; savePrefs(); }
    else { try { window.top.postMessage({ mrfe: 'speed-set', v: r }, '*'); } catch (e) {} }
  }

  /* ---------- keyboard (the only thing this script does) ---------- */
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

    if (code === 'Space' || k === ' ' || k === 'Spacebar') togglePlay();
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
      var idx = SPEEDS.indexOf(Number(state.video.playbackRate) || 1);
      if (idx >= 0 && !state.speedTouched) state.speedIdx = idx;
    }
    state.frame = playerFrame();
    trackPosition();
    try { applyAndWatch(); } catch (e) {}
  }
  var started = false;
  function boot() {
    if (started) return;
    started = true;
    window.addEventListener('keydown', onKey, true);
    window.addEventListener('message', onFsMessage, false);
    window.addEventListener('message', onPlayerMessage, false);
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
