// ==UserScript==
// @name         مشغل محاضرات مستر رضا الفاروق
// @namespace    https://samaankapeel.github.io/userscripts/
// @version      1.5.0
// @description  شريط تحكم عايم + كيبورد + ملء الشاشة بـ F + وضع مخفي بـ H + شكل داكن للمنصة بـ T + صورة شخصية محلية + شخصية متحركة + قائمة جانبية بتتقفل + استكمال من آخر مكان على منصة mrredaelfarouk.com
// @author       samaankapeel
// @match        *://*/*
// @run-at       document-start
// @grant        none
// @updateURL    https://samaankapeel.github.io/userscripts/mrreda-player.user.js
// @downloadURL  https://samaankapeel.github.io/userscripts/mrreda-player.user.js
// ==/UserScript==

(function () {
  'use strict';
  if (window.__MRFE_PLAYER_V1__) return;

  var SITE = /(^|\.)mrredaelfarouk\.com$/i;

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
  window.__MRFE_PLAYER_V1__ = true;

  var SPEEDS = [0.75, 1, 1.25, 1.5, 1.75, 2];
  var SAVE_EVERY = 4000;      // ms between position saves
  var RESUME_MIN = 8;         // don't offer resume before 8s in
  var RESUME_TAIL = 20;       // don't offer resume near the end
  var HIDE_KEY = 'mrfe:hidden'; // localStorage flag: 1 = the bar is completely hidden
  var THEME_KEY = 'mrfe:theme'; // localStorage flag: '0' = the site's own look, anything else = the dark restyle
  var AVATAR_KEY = 'mrfe:avatar'; // localStorage: a small square data URI the user picked from his own disk
  var NAV_KEY = 'mrfe:nav';       // localStorage: '1' = the right sidebar is collapsed
  var ON_SITE = SITE.test(location.hostname);                                 // this document is a platform page
  var THEME_OFF_PAGE = /^\/(login|register)(\/|$)/i.test(location.pathname); // never restyle the sign-in screens

  var state = {
    video: null,
    embed: null,          // {iframe, adapter}
    bar: null,
    speedIdx: 1,
    collapsed: false,
    hidden: false,        // H: nothing of ours is drawn at all
    themeOn: true,        // T: dark restyle of the platform (default on)
    avatar: '',           // data URI, only ever on the platform page's own localStorage
    navCollapsed: false,  // right sidebar slid away
    mascot: null,         // the little character element
    lastSave: 0,
    resumeOffered: false,
    hideTimer: 0
  };

  /* ---------- tiny helpers ---------- */
  function fmt(t) {
    if (!isFinite(t) || t < 0) t = 0;
    var m = Math.floor(t / 60), s = Math.floor(t % 60);
    return m + ':' + (s < 10 ? '0' : '') + s;
  }
  function isTyping(el) {
    if (!el) return false;
    var tag = (el.tagName || '').toUpperCase();
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return true;
    if (el.isContentEditable) return true;
    var host = el.getRootNode && el.getRootNode();
    if (host && host.host && host.host.isContentEditable) return true;
    return false;
  }
  function keyFor() {
    var base = location.origin + location.pathname;
    try {
      if (window.top !== window) {
        var ref = document.referrer || '';
        if (ref) {
          var u = new URL(ref);
          base = u.hostname + u.pathname + '|' + base;
        }
      }
    } catch (e) {}
    return 'mrfe:pos:' + base;
  }
  function readPos() {
    try {
      var raw = localStorage.getItem(keyFor());
      if (!raw) return null;
      var o = JSON.parse(raw);
      if (!o || typeof o.t !== 'number') return null;
      return o;
    } catch (e) { return null; }
  }
  function writePos(t, d) {
    try {
      localStorage.setItem(keyFor(), JSON.stringify({ t: Math.floor(t), d: Math.floor(d || 0), ts: Date.now() }));
    } catch (e) {}
  }

  /* ---------- hidden mode (H) ---------- */
  function isHidden() {
    try { return localStorage.getItem(HIDE_KEY) === '1'; } catch (e) { return false; }
  }
  function paintHidden() {
    try { document.documentElement.classList.toggle('mrfe-hidden', !!state.hidden); } catch (e) {}
  }
  function detachBar() {
    if (state.bar && state.bar.parentElement) state.bar.parentElement.removeChild(state.bar);
  }
  function dropPrompt() {
    var b = document.querySelectorAll('.mrfe-resume, .mrfe-hint');
    for (var i = 0; i < b.length; i++) if (b[i].parentElement) b[i].parentElement.removeChild(b[i]);
  }
  function setHidden(v) {
    state.hidden = !!v;
    try { localStorage.setItem(HIDE_KEY, state.hidden ? '1' : '0'); } catch (e) {}
    paintHidden();
    if (state.hidden) {
      detachBar();
      dropPrompt();
    } else {
      if (state.bar) {
        state.bar.classList.remove('mrfe-off');
        attachBar(state.bar);
      }
      queueTick();
      flash('الشريط رجع — H يخفيه تاني');
    }
  }
  function toggleHidden() { setHidden(!state.hidden); }

  /* ---------- dark restyle of the platform (T) ---------- */
  function themeWanted() {
    try { return localStorage.getItem(THEME_KEY) !== '0'; } catch (e) { return true; }
  }
  function paintTheme() {
    try {
      if (state.themeOn && ON_SITE && !THEME_OFF_PAGE) document.documentElement.setAttribute('data-mrfe-theme', 'on');
      else document.documentElement.removeAttribute('data-mrfe-theme');
    } catch (e) {}
    paintThemeBtn();
  }
  function paintThemeBtn() {
    if (!state.themeBtn) return;
    state.themeBtn.innerHTML = state.themeOn ? ICON.moon : ICON.sun;
    state.themeBtn.title = state.themeOn ? 'رجّع شكل المنصة الأصلي (T)' : 'شغّل الوضع الداكن (T)';
    state.themeBtn.setAttribute('aria-label', state.themeBtn.title);
    state.themeBtn.classList.toggle('mrfe-theme-on', !!state.themeOn);
  }
  function broadcastTheme() {
    var fr = document.querySelectorAll('iframe');
    for (var i = 0; i < fr.length; i++) {
      try { if (fr[i].contentWindow) fr[i].contentWindow.postMessage({ mrfe: 'theme-state', on: !!state.themeOn }, '*'); } catch (e) {}
    }
  }
  function setTheme(on) {
    state.themeOn = !!on;
    try { localStorage.setItem(THEME_KEY, state.themeOn ? '1' : '0'); } catch (e) {}
    paintTheme();
    broadcastTheme();
    flash(state.themeOn ? 'الوضع الداكن' : 'شكل المنصة الأصلي');
  }
  // the bar lives inside the player frame, so T there asks the page itself
  function requestThemeToggle() {
    if (window.top !== window) {
      try { window.top.postMessage({ mrfe: 'theme-toggle' }, '*'); } catch (e) {}
      return;
    }
    setTheme(!state.themeOn);
  }
  function onThemeMessage(ev) {
    var d = ev && ev.data;
    if (!d || typeof d !== 'object' || !d.mrfe) return;
    if (d.mrfe === 'theme-toggle') {
      if (ON_SITE && window.top === window) setTheme(!state.themeOn);
      return;
    }
    if (d.mrfe === 'theme-state') { state.themeOn = !!d.on; paintThemeBtn(); return; }
    if (d.mrfe === 'theme-query' && ON_SITE && window.top === window) broadcastTheme();
    if (d.mrfe === 'avatar-set' && ON_SITE && window.top === window) storeAvatar(String(d.data || ''));
    if (d.mrfe === 'avatar-clear' && ON_SITE && window.top === window) clearAvatar();
  }

  /* ---------- local-only avatar ---------- */
  function pickAvatar() {
    var inp = document.getElementById('mrfe-avatar-input');
    if (!inp) {
      inp = document.createElement('input');
      inp.type = 'file';
      inp.accept = 'image/*';
      inp.id = 'mrfe-avatar-input';
      inp.style.cssText = 'position:fixed;left:-9999px;top:0;width:1px;height:1px;opacity:0';
      inp.addEventListener('change', onAvatarFile);
      (document.body || document.documentElement).appendChild(inp);
    }
    try { inp.click(); } catch (e) {}
  }
  function onAvatarFile(ev) {
    var f = ev && ev.target && ev.target.files && ev.target.files[0];
    if (!f) return;
    try {
      var fr = new FileReader();
      fr.onload = function () {
        var im = new Image();
        im.onload = function () {
          try {
            var S = 128, c = document.createElement('canvas');
            c.width = S; c.height = S;
            var ctx = c.getContext('2d');
            var side = Math.min(im.width || S, im.height || S);
            ctx.drawImage(im, ((im.width || side) - side) / 2, ((im.height || side) - side) / 2, side, side, 0, 0, S, S);
            var uri = c.toDataURL('image/jpeg', 0.85);   // stays in this browser
            if (window.top !== window) {
              try { window.top.postMessage({ mrfe: 'avatar-set', data: uri }, '*'); } catch (e) {}
              flash('الصورة اتحفظت على الجهاز');
            } else storeAvatar(uri);
          } catch (e) { flash('مش قادر أقرا الصورة'); }
        };
        im.onerror = function () { flash('الملف ده مش صورة'); };
        im.src = String(fr.result || '');
      };
      fr.readAsDataURL(f);
    } catch (e) {}
    try { ev.target.value = ''; } catch (e) {}
  }
  function storeAvatar(uri) {
    state.avatar = uri || '';
    try { if (uri) localStorage.setItem(AVATAR_KEY, uri); else localStorage.removeItem(AVATAR_KEY); } catch (e) {}
    paintAvatar();
    flash(uri ? 'الصورة اتحفظت على الجهاز' : 'الصورة اتشالت');
  }
  function clearAvatar() { storeAvatar(''); }
  function avatarWanted() { try { return localStorage.getItem(AVATAR_KEY) || ''; } catch (e) { return ''; } }
  function paintAvatar() {
    if (!ON_SITE) return;
    var box = document.querySelector('.main-con-user-content-side-bar');
    var wrap = document.getElementById('mrfe-avatar');
    if (!state.avatar) {
      if (wrap && wrap.parentElement) wrap.parentElement.removeChild(wrap);
      if (box) box.classList.remove('mrfe-has-avatar');
      return;
    }
    if (!box) return;
    if (!wrap) {
      wrap = document.createElement('span');
      wrap.id = 'mrfe-avatar';
      wrap.className = 'mrfe-avatar';
      var im = document.createElement('img');
      im.alt = 'صورتك';
      wrap.appendChild(im);
      var x = document.createElement('button');
      x.type = 'button';
      x.className = 'mrfe-avatar-x';
      x.title = 'امسح الصورة';
      x.setAttribute('aria-label', 'امسح الصورة');
      x.textContent = '×';
      x.addEventListener('click', function (ev) { ev.preventDefault(); ev.stopPropagation(); clearAvatar(); });
      wrap.appendChild(x);
      box.insertBefore(wrap, box.firstChild);
    }
    var img = wrap.querySelector('img');
    if (img && img.getAttribute('src') !== state.avatar) img.setAttribute('src', state.avatar);
    box.classList.add('mrfe-has-avatar');
  }

  /* ---------- the little character ---------- */
  var MASCOT_SVG = '<svg viewBox="0 0 56 66" aria-hidden="true"><g class="mrfe-m-body">' +
    '<rect x="20" y="44" width="6" height="15" rx="3" fill="#1f2b3d"/><rect x="30" y="44" width="6" height="15" rx="3" fill="#1f2b3d"/>' +
    '<rect x="15" y="26" width="26" height="22" rx="10" fill="#0ea5e9"/>' +
    '<rect x="9" y="29" width="6" height="15" rx="3" fill="#0ea5e9"/><rect x="41" y="29" width="6" height="15" rx="3" fill="#0ea5e9"/>' +
    '<circle cx="28" cy="16" r="13" fill="#fbe0c4"/>' +
    '<path d="M16 10c2-6 8-9 12-9s10 3 12 9c-6-2-18-2-24 0z" fill="#1f2b3d"/>' +
    '<g class="mrfe-m-eyes"><circle cx="23" cy="16" r="1.9" fill="#0f172a"/><circle cx="33" cy="16" r="1.9" fill="#0f172a"/></g>' +
    '<path d="M23 21q5 4 10 0" stroke="#0f172a" stroke-width="1.6" fill="none" stroke-linecap="round"/>' +
    '</g></svg>';
  function paintMascot() {
    if (!ON_SITE || !document.body) return;
    if (state.hidden) {
      if (state.mascot && state.mascot.parentElement) state.mascot.parentElement.removeChild(state.mascot);
      state.mascot = null;
      return;
    }
    if (state.mascot && state.mascot.parentElement) return;
    var d = document.createElement('div');
    d.className = 'mrfe-mascot';
    d.title = 'رفيقك في المذاكرة';
    d.innerHTML = MASCOT_SVG;
    document.body.appendChild(d);
    state.mascot = d;
  }

  /* ---------- collapsible right sidebar ---------- */
  function navWanted() {
    try { return localStorage.getItem(NAV_KEY) === '1'; } catch (e) { return false; }
  }
  function paintNav() {
    if (!ON_SITE) return;
    try { document.documentElement.classList.toggle('mrfe-nav-collapsed', !!state.navCollapsed); } catch (e) {}
    if (!state.navCollapsed) {
      var sb = document.querySelector('.main-con-side-bar-web');
      var w = sb ? Math.round(sb.getBoundingClientRect().width) : 0;
      if (w > 40) { try { document.documentElement.style.setProperty('--mrfe-nav-w', w + 'px'); } catch (e) {} }
    }
    var b = document.getElementById('mrfe-nav-toggle');
    if (b) {
      b.title = state.navCollapsed ? 'افتح القائمة الجانبية' : 'اقفل القائمة الجانبية';
      b.setAttribute('aria-label', b.title);
      b.setAttribute('aria-expanded', state.navCollapsed ? 'false' : 'true');
    }
  }
  function toggleNav() {
    state.navCollapsed = !state.navCollapsed;
    try { localStorage.setItem(NAV_KEY, state.navCollapsed ? '1' : '0'); } catch (e) {}
    paintNav();
  }
  function ensureNavToggle() {
    if (!ON_SITE || !document.body) return;
    if (!document.querySelector('.main-con-side-bar-web')) return;
    if (document.getElementById('mrfe-nav-toggle')) return;
    var b = document.createElement('button');
    b.type = 'button';
    b.id = 'mrfe-nav-toggle';
    b.className = 'mrfe-nav-toggle';
    b.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M15 6l-6 6 6 6" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg>';
    b.addEventListener('click', function (ev) { ev.preventDefault(); ev.stopPropagation(); toggleNav(); });
    document.body.appendChild(b);
    paintNav();
  }

  /* ---------- finding the player ---------- */
  function areaOf(el) {
    try {
      var r = el.getBoundingClientRect();
      if (!r.width || !r.height) return 0;
      var cs = getComputedStyle(el);
      if (cs.display === 'none' || cs.visibility === 'hidden' || parseFloat(cs.opacity) === 0) return 0;
      return r.width * r.height;
    } catch (e) { return 0; }
  }

  // all <video> under a root, walking open shadow roots recursively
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

  function sameOriginFrames(doc) {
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

  function embedAdapter(src) {
    if (!src) return null;
    if (/youtube\.com\/embed|youtube-nocookie\.com\/embed|youtu\.be\//i.test(src)) return 'youtube';
    if (/player\.vimeo\.com\/video\//i.test(src)) return 'vimeo';
    return null;
  }

  // resolve what we can control from THIS document
  function resolve() {
    var own = videosIn(document);
    if (own.length) {
      var v = pickBest(own);
      if (v) return { kind: 'native', video: v, owner: true };
    }
    // same-origin child frames: the child's own script instance draws the bar,
    // we only take the video so keyboard works while focus is on the top page
    var frames = sameOriginFrames(document);
    for (var i = 0; i < frames.length; i++) {
      var d = docOf(frames[i]);
      if (!d) continue;
      var vs = videosIn(d);
      if (vs.length) {
        var vv = pickBest(vs);
        if (vv) return { kind: 'native', video: vv, owner: false };
      }
    }
    // cross-origin embeds: best effort postMessage
    for (var j = 0; j < frames.length; j++) {
      var f = frames[j];
      if (docOf(f)) continue;
      var ad = embedAdapter(f.src || '');
      if (ad) return { kind: 'embed', iframe: f, adapter: ad, owner: true };
    }
    return null;
  }

  /* ---------- cross-origin embed control (best effort) ---------- */
  function embedPost(cmd, arg) {
    var e = state.embed;
    if (!e || !e.iframe.contentWindow) return;
    var w = e.iframe.contentWindow;
    if (e.adapter === 'youtube') {
      var yt = { play: ['playVideo'], pause: ['pauseVideo'], mute: ['mute'], unmute: ['unMute'] };
      if (cmd === 'play' || cmd === 'pause' || cmd === 'mute' || cmd === 'unmute') {
        w.postMessage(JSON.stringify({ event: 'command', func: yt[cmd][0], args: [] }), '*');
      } else if (cmd === 'seek') {
        w.postMessage(JSON.stringify({ event: 'command', func: 'seekTo', args: [Math.round(arg), true] }), '*');
      } else if (cmd === 'rate') {
        w.postMessage(JSON.stringify({ event: 'command', func: 'setPlaybackRate', args: [arg] }), '*');
      }
      // ask the player to start talking to us
      w.postMessage(JSON.stringify({ event: 'listening', id: 1 }), '*');
    } else if (e.adapter === 'vimeo') {
      var map = { play: 'play', pause: 'pause', mute: 'setVolume', unmute: 'setVolume' };
      if (cmd === 'play' || cmd === 'pause') {
        w.postMessage(JSON.stringify({ method: map[cmd] }), '*');
      } else if (cmd === 'seek') {
        w.postMessage(JSON.stringify({ method: 'setCurrentTime', value: Math.max(0, arg) }), '*');
      } else if (cmd === 'rate') {
        w.postMessage(JSON.stringify({ method: 'setPlaybackRate', value: arg }), '*');
      } else if (cmd === 'mute' || cmd === 'unmute') {
        w.postMessage(JSON.stringify({ method: 'setVolume', value: cmd === 'mute' ? 0 : 1 }), '*');
      }
    }
  }

  /* ---------- actions ---------- */
  function togglePlay() {
    if (state.embed) { embedPost('play'); return; }   // no reliable state; nudge
    var v = state.video; if (!v) return;
    if (v.paused || v.ended) { var p = v.play(); if (p && p.catch) p.catch(function () {}); }
    else v.pause();
  }
  function seekBy(delta) {
    if (state.embed) { flash('التنقل مش متاح جوه مشغل خارجي'); return; }
    var v = state.video; if (!v) return;
    var d = isFinite(v.duration) ? v.duration : 1e9;
    v.currentTime = Math.min(Math.max(0, v.currentTime + delta), Math.max(0, d - 0.25));
    flash(delta > 0 ? '+' + delta + ' ث' : delta + ' ث');
  }
  function nudgeVolume(delta) {
    if (state.embed) { embedPost(delta > 0 ? 'unmute' : 'mute'); flash(delta > 0 ? 'صوت' : 'صامت'); return; }
    var v = state.video; if (!v) return;
    v.muted = false;
    v.volume = Math.min(1, Math.max(0, v.volume + delta));
    flash('الصوت ' + Math.round(v.volume * 100) + '%');
  }
  function toggleMute() {
    if (state.embed) { embedPost('mute'); return; }
    var v = state.video; if (!v) return;
    v.muted = !v.muted;
    flash(v.muted ? 'صامت' : 'صوت شغال');
  }
  function cycleSpeed() {
    state.speedIdx = (state.speedIdx + 1) % SPEEDS.length;
    var r = SPEEDS[state.speedIdx];
    if (state.embed) embedPost('rate', r);
    else if (state.video) state.video.playbackRate = r;
    paintSpeed();
    flash('السرعة ' + r + '×');
  }
  function fsTarget() {
    var v = state.video;
    if (!v) return null;
    var el = v.parentElement;
    for (var i = 0; i < 4 && el && el !== document.body && el !== document.documentElement; i++) {
      var r = el.getBoundingClientRect();
      if (r.width > 240 && r.height > 140) return el;
      el = el.parentElement;
    }
    // no wrapper found: the parent still works as a fullscreen host
    if (v.parentElement && v.parentElement !== document.documentElement) return v.parentElement;
    return v;
  }
  function exitFullscreen() {
    var fn = document.exitFullscreen || document.webkitExitFullscreen || document.mozCancelFullScreen || document.msExitFullscreen;
    if (!fn) return;
    try {
      var p = fn.call(document);
      if (p && p.catch) p.catch(function () { flash('مقدرتش أخرج من ملء الشاشة'); });
    } catch (e) {}
  }
  function requestFs(node, onFail) {
    var fn = node && (node.requestFullscreen || node.webkitRequestFullscreen || node.mozRequestFullScreen || node.msRequestFullscreen);
    if (!fn) { onFail(); return; }
    var p = null;
    try { p = fn.call(node); } catch (e) { p = null; }
    if (p && p.catch) p.catch(onFail);
  }
  function toggleFullscreen() {
    if (fsEl()) { exitFullscreen(); return; }
    var v = state.video;
    if (v && v.webkitDisplayingFullscreen && v.webkitExitFullscreen) {   // iOS Safari
      try { v.webkitExitFullscreen(); } catch (e) {}
      return;
    }
    var t = state.embed ? state.embed.iframe : fsTarget();
    if (!t) { flash('مفيش فيديو أعملّه ملء الشاشة'); return; }
    requestFs(t, function () {
      // the container refused or the browser blocked it: try the video itself
      var alt = (state.video && state.video !== t) ? state.video : null;
      if (alt && !alt.requestFullscreen && alt.webkitEnterFullscreen) {  // iOS Safari
        try { alt.webkitEnterFullscreen(); return; } catch (e) {}
      }
      if (alt) requestFs(alt, function () { flash('ملء الشاشة مرفوض من المتصفح'); });
      else flash('ملء الشاشة مرفوض من المتصفح');
    });
  }

  /* ---------- the bar ---------- */
  function el(tag, cls, txt) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (txt) n.textContent = txt;
    return n;
  }
  function mkBtn(label, title, onClick, cls) {
    var b = el('button', 'mrfe-b ' + (cls || ''), label);
    b.type = 'button';
    b.title = title;
    b.setAttribute('aria-label', title);
    b.addEventListener('click', function (ev) {
      ev.preventDefault(); ev.stopPropagation();
      onClick();
    });
    return b;
  }

  var ICON = {
    play: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5v14l11-7z"/></svg>',
    pause: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 5h4v14H6zM14 5h4v14h-4z"/></svg>',
    full: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 9V4h5v2H6v3H4zm16 0h-2V6h-3V4h5v5zM4 15h2v3h3v2H4v-5zm14 3v-3h2v5h-5v-2h3z"/></svg>',
    exitFull: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 16h3v3h2v-5H5v2zm3-8H5v2h5V5H8v3zm6 11h2v-3h3v-2h-5v5zm2-11V5h-2v5h5V8h-3z"/></svg>',
    moon: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12.3 3a9 9 0 1 0 8.7 11.3 7.2 7.2 0 0 1-8.7-11.3z"/></svg>',
    avatar: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zm0 2c-4.2 0-7 2.1-7 4.6V21h14v-2.4c0-2.5-2.8-4.6-7-4.6z"/></svg>',
    sun: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 7a5 5 0 1 0 0 10 5 5 0 0 0 0-10zm0-5a1 1 0 0 1 1 1v2h-2V3a1 1 0 0 1 1-1zm0 17a1 1 0 0 1 1 1v2h-2v-2a1 1 0 0 1 1-1zM2 11h3v2H2zm17 0h3v2h-3zM4.2 5.6l1.4-1.4 2.1 2.1-1.4 1.4zm12.1 12.1 1.4-1.4 2.1 2.1-1.4 1.4zM5.6 19.8l-1.4-1.4 2.1-2.1 1.4 1.4zM17.7 7.7l-1.4-1.4 2.1-2.1 1.4 1.4z"/></svg>',
    grip: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 6h2v2H9zm4 0h2v2h-2zM9 11h2v2H9zm4 0h2v2h-2zM9 16h2v2H9zm4 0h2v2h-2z"/></svg>'
  };

  function buildBar() {
    if (state.bar) return state.bar;
    var bar = el('div', 'mrfe-bar');
    bar.setAttribute('dir', 'rtl');

    var grip = el('div', 'mrfe-grip');
    grip.innerHTML = ICON.grip;
    grip.title = 'اسحب الشريط أو اضغط للتصغير';

    var row = el('div', 'mrfe-row');
    var play = mkBtn(ICON.play, 'تشغيل / إيقاف (مسافة)', togglePlay, 'mrfe-play');
    play.innerHTML = ICON.play;
    var back = mkBtn('−10', 'لخلف ١٠ ثواني', function () { seekBy(-10); }, 'mrfe-seek');
    var fwd = mkBtn('+10', 'لقدام ١٠ ثواني', function () { seekBy(10); }, 'mrfe-seek');
    var spd = mkBtn('1×', 'سرعة التشغيل', cycleSpeed, 'mrfe-spd');
    var full = mkBtn(ICON.full, 'ملء الشاشة (F)', toggleFullscreen, 'mrfe-fs-btn');
    full.innerHTML = ICON.full;

    var thm = mkBtn(ICON.moon, 'الوضع الداكن (T)', requestThemeToggle, 'mrfe-theme-btn');
    thm.innerHTML = ICON.moon;
    var av = mkBtn(ICON.avatar, 'اختار صورة شخصية من جهازك', pickAvatar, 'mrfe-avatar-btn');
    av.innerHTML = ICON.avatar;
    var min = mkBtn('–', 'تصغير الشريط', function () { setCollapsed(true); }, 'mrfe-min-btn');
    [play, back, fwd, spd, full, thm, av, min].forEach(function (b) { row.appendChild(b); });
    var flashEl = el('div', 'mrfe-flash');
    bar.appendChild(grip);
    bar.appendChild(row);
    bar.appendChild(flashEl);
    state.bar = bar;
    state.playBtn = play;
    state.speedBtn = spd;
    state.fullBtn = full;
    state.themeBtn = thm;
    state.flashEl = flashEl;
    makeDraggable(bar, grip);
    restoreBarPos(bar);
    attachBar(bar);
    syncFsBtn();
    paintThemeBtn();
    return bar;
  }

  /* drag + remembered position */
  function restoreBarPos(bar) {
    try {
      var p = JSON.parse(localStorage.getItem('mrfe:barpos') || 'null');
      if (p && typeof p.left === 'number' && typeof p.top === 'number') placeBar(bar, p.left, p.top);
    } catch (e) {}
  }
  function placeBar(bar, left, top) {
    var w = bar.offsetWidth || 340, h = bar.offsetHeight || 90;
    left = Math.max(6, Math.min(left, innerWidth - w - 6));
    top = Math.max(6, Math.min(top, innerHeight - h - 6));
    bar.style.setProperty('--mrfe-x', left + 'px');
    bar.style.setProperty('--mrfe-y', top + 'px');
    bar.style.setProperty('--mrfe-tf', 'none');
    bar.style.setProperty('--mrfe-b', 'auto');
  }
  function makeDraggable(bar, grip) {
    var drag = null;
    grip.addEventListener('pointerdown', function (e) {
      var r = bar.getBoundingClientRect();
      drag = { dx: e.clientX - r.left, dy: e.clientY - r.top, moved: false };
      try { grip.setPointerCapture && grip.setPointerCapture(e.pointerId); } catch (err) {}
      e.preventDefault();
    });
    grip.addEventListener('pointermove', function (e) {
      if (!drag) return;
      placeBar(bar, e.clientX - drag.dx, e.clientY - drag.dy);
      drag.moved = true;
    });
    grip.addEventListener('pointerup', function (e) {
      if (!drag) return;
      var wasMoved = drag.moved;
      drag = null;
      if (!wasMoved) { setCollapsed(!state.collapsed); return; }
      try {
        localStorage.setItem('mrfe:barpos', JSON.stringify({
          left: Math.round(bar.getBoundingClientRect().left),
          top: Math.round(bar.getBoundingClientRect().top)
        }));
      } catch (err) {}
    });
  }

  function fsEl() {
    return document.fullscreenElement || document.webkitFullscreenElement || document.mozFullScreenElement || null;
  }
  // a fullscreen element only shows our bar if it can hold child nodes
  function canHostBar(node) {
    if (!node || !node.appendChild) return false;
    var tag = (node.tagName || '').toUpperCase();
    return tag !== 'VIDEO' && tag !== 'IFRAME' && tag !== 'AUDIO' && tag !== 'IMG';
  }
  function attachBar(bar) {
    if (!bar || state.hidden) return;
    var fs = fsEl();
    var host = (fs && canHostBar(fs)) ? fs : (document.body || document.documentElement);
    if (!host) return;
    if (bar.parentElement !== host) host.appendChild(bar);
  }

  function setCollapsed(v) {
    state.collapsed = v;
    if (!state.bar) return;
    state.bar.classList.toggle('mrfe-min', v);
    try { localStorage.setItem('mrfe:collapsed', v ? '1' : '0'); } catch (e) {}
  }

  function paintSpeed() {
    if (state.speedBtn) state.speedBtn.textContent = SPEEDS[state.speedIdx] + '×';
  }

  var flashTimer = 0;
  function flash(msg) {
    if (state.hidden || !state.flashEl) return;
    state.flashEl.textContent = msg;
    state.flashEl.classList.add('mrfe-on');
    clearTimeout(flashTimer);
    flashTimer = setTimeout(function () { state.flashEl.classList.remove('mrfe-on'); }, 900);
  }

  function syncFsBtn() {
    if (!state.fullBtn) return;
    var on = !!fsEl();
    state.fullBtn.innerHTML = on ? ICON.exitFull : ICON.full;
    state.fullBtn.title = on ? 'خروج من ملء الشاشة (F)' : 'ملء الشاشة (F)';
    state.fullBtn.setAttribute('aria-label', state.fullBtn.title);
    state.fullBtn.classList.toggle('mrfe-fs-on', on);
  }

  function syncPlayIcon() {
    if (!state.playBtn) return;
    var playing = false;
    if (state.embed) playing = true;
    else if (state.video) playing = !state.video.paused && !state.video.ended;
    state.playBtn.innerHTML = playing ? ICON.pause : ICON.play;
  }

  /* ---------- resume prompt ---------- */
  function offerResume() {
    var v = state.video;
    if (!v || state.resumeOffered || state.hidden) return;
    var saved = readPos();
    if (!saved || saved.t < RESUME_MIN) return;
    var d = v.duration;
    if (isFinite(d) && d > 0 && saved.t > d - RESUME_TAIL) return;
    if (Math.abs(v.currentTime - saved.t) < 3) return;   // already there
    state.resumeOffered = true;

    var box = el('div', 'mrfe-resume');
    box.setAttribute('dir', 'rtl');
    var txt = el('span', 'mrfe-rtxt', 'كمّل من ' + fmt(saved.t) + '؟');
    var yes = mkBtn('رجوع', 'كمّل من آخر مكان', function () {
      try { v.currentTime = saved.t; } catch (e) {}
      var p = v.play(); if (p && p.catch) p.catch(function () {});
      box.remove();
    }, 'mrfe-yes');
    var no = mkBtn('من الأول', 'ابدأ من أول المحاضرة', function () {
      try { v.currentTime = 0; } catch (e) {}
      box.remove();
    }, 'mrfe-no');
    box.appendChild(txt); box.appendChild(yes); box.appendChild(no);
    var host = (state.bar && state.bar.parentElement) ? state.bar.parentElement : (document.body || document.documentElement);
    if (host) host.appendChild(box);
    setTimeout(function () { if (box.parentElement) box.remove(); }, 25000);
  }

  /* ---------- per-video wiring ---------- */
  function hookVideo() {
    var v = state.video;
    if (!v || v.__mrfeHooked) return;
    v.__mrfeHooked = true;
    state.speedIdx = Math.max(0, SPEEDS.indexOf(Number(v.playbackRate) || 1));
    paintSpeed();
    v.addEventListener('timeupdate', function () {
      var now = Date.now();
      if (now - state.lastSave > SAVE_EVERY) { state.lastSave = now; writePos(v.currentTime, v.duration); }
      syncPlayIcon();
    });
    v.addEventListener('play', function () { syncPlayIcon(); offerResume(); });
    v.addEventListener('pause', function () { syncPlayIcon(); writePos(v.currentTime, v.duration); });
    v.addEventListener('ended', function () { syncPlayIcon(); });
    v.addEventListener('loadedmetadata', function () { offerResume(); });
    if (v.readyState >= 1) offerResume();
  }

  /* ---------- keyboard ---------- */
  function onKey(e) {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (isTyping(e.target)) return;

    var k = e.key;
    var code = e.code;
    var handled = true;
    var shift = e.shiftKey;

    // H is the way back from hidden mode, so it works with no video and no bar
    if (k === 'h' || k === 'H') {
      toggleHidden();
      e.preventDefault();
      e.stopImmediatePropagation();
      e.stopPropagation();
      return;
    }

    if ((k === 't' || k === 'T') && (ON_SITE || window.top !== window)) {
      requestThemeToggle();
      e.preventDefault();
      e.stopImmediatePropagation();
      e.stopPropagation();
      return;
    }

    if (!state.video && !state.embed) return;

    if (k === ' ' || k === 'Spacebar' || code === 'Space') togglePlay();
    else if (k === 'ArrowLeft') seekBy(shift ? -30 : -5);
    else if (k === 'ArrowRight') seekBy(shift ? 30 : 5);
    else if (k === 'ArrowUp') nudgeVolume(0.1);
    else if (k === 'ArrowDown') nudgeVolume(-0.1);
    else if (k === 'm' || k === 'M') toggleMute();
    else if (k === 'f' || k === 'F') toggleFullscreen();
    else if (k === 'k' || k === 'K') togglePlay();
    else if (k === 'j' || k === 'J') seekBy(-10);
    else if (k === 'l' || k === 'L') seekBy(10);
    else if (k === '>' || (shift && k === '.')) cycleSpeed();
    else if (k === '<' || (shift && k === ',')) { state.speedIdx = (state.speedIdx + SPEEDS.length - 1) % SPEEDS.length; var r = SPEEDS[state.speedIdx]; if (state.video) state.video.playbackRate = r; else if (state.embed) embedPost('rate', r); paintSpeed(); flash('السرعة ' + r + '×'); }
    else handled = false;

    if (handled) {
      // capture phase + stopImmediatePropagation: the site's own handler never sees it,
      // so a shortcut can't fire twice
      e.preventDefault();
      e.stopImmediatePropagation();
      e.stopPropagation();
    }
  }

  /* ---------- styles ---------- */
  function injectCSS() {
    if (document.getElementById('mrfe-css')) return;
    var css = document.createElement('style');
    css.id = 'mrfe-css';
    css.textContent = [
      '.mrfe-bar{position:fixed!important;left:var(--mrfe-x,50%)!important;top:var(--mrfe-y,auto)!important;',
      'transform:var(--mrfe-tf,translateX(-50%))!important;bottom:var(--mrfe-b,64px)!important;z-index:2147483000!important;',
      'display:flex!important;flex-direction:column!important;align-items:center!important;gap:6px!important;',
      'background:rgba(17,20,28,.86)!important;border:1px solid rgba(255,255,255,.14)!important;border-radius:16px!important;',
      'padding:8px 10px!important;box-shadow:0 10px 28px rgba(0,0,0,.45)!important;backdrop-filter:blur(8px)!important;',
      'font-family:"Segoe UI",Tahoma,Arial,sans-serif!important;direction:rtl!important;transition:opacity .18s!important}',
      '.mrfe-row{display:flex!important;align-items:center!important;gap:6px!important}',
      '.mrfe-b svg{width:22px!important;height:22px!important;fill:#fff!important;display:block!important}',
      '.mrfe-grip{color:rgba(255,255,255,.55)!important;cursor:grab!important;display:flex!important;align-items:center!important;justify-content:center!important;touch-action:none!important}',
      '.mrfe-grip svg{width:20px!important;height:20px!important;fill:currentColor!important;display:block!important}',
      '.mrfe-b{min-width:46px!important;height:46px!important;padding:0 10px!important;border-radius:12px!important;cursor:pointer!important;',
      'background:rgba(255,255,255,.1)!important;color:#fff!important;border:1px solid rgba(255,255,255,.16)!important;',
      'font-size:19px!important;line-height:1!important;display:flex!important;align-items:center!important;justify-content:center!important;',
      'font-family:inherit!important;transition:background .12s!important}',
      '.mrfe-b:hover{background:rgba(255,255,255,.22)!important}',
      '.mrfe-b:active{transform:scale(.96)!important}',
      '.mrfe-spd{font-size:15px!important;font-weight:700!important;min-width:54px!important;direction:ltr!important}',
      '.mrfe-min-btn{font-size:22px!important;font-weight:700!important;line-height:1!important}',
      '.mrfe-seek{font-size:16px!important;font-weight:600!important;direction:ltr!important;min-width:56px!important}',
      '.mrfe-flash{color:#9fe6b0!important;font-size:13px!important;height:0!important;overflow:hidden!important;opacity:0!important;transition:opacity .15s!important}',
      '.mrfe-flash.mrfe-on{height:auto!important;opacity:1!important}',
      '.mrfe-bar.mrfe-min .mrfe-row,.mrfe-bar.mrfe-min .mrfe-flash{display:none!important}',
      '.mrfe-bar.mrfe-min .mrfe-grip{padding:6px 10px!important}',
      '.mrfe-bar.mrfe-min{padding:4px 8px!important;opacity:.55!important}',
      '.mrfe-bar.mrfe-off{display:none!important}',
      '.mrfe-fs-btn.mrfe-fs-on{background:rgba(46,204,113,.35)!important;border-color:rgba(46,204,113,.6)!important}',
      '.mrfe-hidden .mrfe-bar,.mrfe-hidden .mrfe-resume,.mrfe-hidden .mrfe-hint,.mrfe-hidden .mrfe-mascot{display:none!important}',
      '.mrfe-avatar{display:inline-flex!important;position:relative!important;flex:0 0 auto!important;width:42px!important;height:42px!important;margin-inline-end:8px!important}',
      '.mrfe-avatar img{width:42px!important;height:42px!important;border-radius:50%!important;object-fit:cover!important;border:2px solid rgba(255,255,255,.6)!important;box-shadow:0 2px 8px rgba(0,0,0,.35)!important;display:block!important}',
      '.mrfe-avatar-x{position:absolute!important;top:-4px!important;left:-4px!important;width:18px!important;height:18px!important;border-radius:50%!important;border:0!important;background:#dc2626!important;color:#fff!important;font-size:13px!important;line-height:1!important;padding:0!important;cursor:pointer!important;opacity:0!important;transition:opacity .15s!important;display:flex!important;align-items:center!important;justify-content:center!important}',
      '.mrfe-avatar:hover .mrfe-avatar-x{opacity:1!important}',
      '.main-con-user-content-side-bar.mrfe-has-avatar>img{display:none!important}',
      '.mrfe-mascot{position:fixed!important;left:16px!important;bottom:12px!important;width:56px!important;height:66px!important;z-index:2147482000!important;pointer-events:none!important;animation:mrfe-walk 26s ease-in-out infinite!important}',
      '.mrfe-mascot svg{display:block!important;width:56px!important;height:66px!important;pointer-events:auto!important;cursor:pointer!important;filter:drop-shadow(0 5px 8px rgba(0,0,0,.35))!important}',
      '.mrfe-mascot .mrfe-m-body{animation:mrfe-bob 3.4s ease-in-out infinite!important;transform-box:fill-box!important;transform-origin:50% 100%!important}',
      '.mrfe-mascot .mrfe-m-eyes{animation:mrfe-blink 4.4s steps(1,end) infinite!important;transform-box:fill-box!important;transform-origin:50% 50%!important}',
      'html.mrfe-paused .mrfe-mascot,html.mrfe-paused .mrfe-mascot *{animation-play-state:paused!important}',
      '@keyframes mrfe-bob{0%,100%{transform:translateY(0)}50%{transform:translateY(-3px)}}',
      '@keyframes mrfe-blink{0%,90%{transform:scaleY(1)}93%{transform:scaleY(.12)}96%,100%{transform:scaleY(1)}}',
      '@keyframes mrfe-walk{0%,55%{transform:translateX(0)}68%,80%{transform:translateX(120px)}93%,100%{transform:translateX(0)}}',
      '.mrfe-nav-toggle{position:fixed!important;top:50%!important;right:var(--mrfe-nav-w,350px)!important;transform:translateY(-50%)!important;z-index:2147482100!important;width:22px!important;height:56px!important;border-radius:12px 0 0 12px!important;border:1px solid rgba(255,255,255,.2)!important;border-inline-end:0!important;background:rgba(17,20,28,.92)!important;color:#7dd3fc!important;display:flex!important;align-items:center!important;justify-content:center!important;cursor:pointer!important;padding:0!important;transition:right .22s ease,background .15s!important}',
      '.mrfe-nav-toggle:hover{background:rgba(14,165,233,.9)!important;color:#fff!important}',
      '.mrfe-nav-toggle svg{width:16px!important;height:16px!important;transition:transform .22s!important}',
      'html.mrfe-nav-collapsed .mrfe-nav-toggle{right:0!important}',
      'html.mrfe-nav-collapsed .mrfe-nav-toggle svg{transform:rotate(180deg)!important}',
      'html.mrfe-nav-collapsed .main-con-side-bar-web{width:0!important;min-width:0!important;max-width:0!important;padding:0!important;margin:0!important;overflow:hidden!important;border:0!important;opacity:0!important;pointer-events:none!important}',
      '.mrfe-theme-btn.mrfe-theme-on{background:rgba(14,165,233,.28)!important;border-color:rgba(14,165,233,.55)!important}',
      'html[data-mrfe-theme="on"]{--bg:#0b1220!important;--bg-alt:#101a2c!important;--bg-soft:#0f1729!important;--bg-white:#121c2e!important;--bg-body:#0b1220!important;--border:#243049!important;--text:#e8eefc!important;--text-soft:#a8b6d1!important;--color-1:#a8b6d1!important;--brand:#0ea5e9!important;--brand-hover:#38bdf8!important;--brand-dark:#0b3b5a!important;--brand-mid:#0e7490!important;--brand-mid2:#0b3b5a!important;--brand-mid3:#082433!important;--brand-darker:#082433!important;--gold:#22c55e!important;--header-bg:#15803d!important;--header-shadow:rgba(0,0,0,.45)!important;--card-shadow:rgba(0,0,0,.35)!important;--card-shadow-hover:rgba(0,0,0,.55)!important;--badge-brand-bg:#0e2a3d!important;--badge-brand-text:#7dd3fc!important;--badge-gold-bg:#123524!important;--badge-gold-text:#86efac!important;background:#0b1220!important;color-scheme:dark}',
      'html[data-mrfe-theme="on"] body{background:#0b1220!important;color:#e8eefc!important}',
      'html[data-mrfe-theme="on"] header{background:linear-gradient(180deg,#16a34a,#15803d)!important;border-bottom:1px solid #0f6a30!important;box-shadow:0 2px 18px rgba(0,0,0,.45)!important}',
      'html[data-mrfe-theme="on"] header a,html[data-mrfe-theme="on"] header span,html[data-mrfe-theme="on"] header p,html[data-mrfe-theme="on"] header button,html[data-mrfe-theme="on"] header svg{color:#fff!important;fill:#fff!important}',
      'html[data-mrfe-theme="on"] .main-con-lecture-header{background:linear-gradient(180deg,#16a34a,#15803d)!important;border-bottom:1px solid #0f6a30!important;border-radius:0 0 14px 14px!important;box-shadow:0 4px 18px rgba(0,0,0,.4)!important}',
      'html[data-mrfe-theme="on"] .main-con-lecture-header a,html[data-mrfe-theme="on"] .main-con-lecture-header p,html[data-mrfe-theme="on"] .main-con-lecture-header span,html[data-mrfe-theme="on"] .main-con-lecture-header svg{color:#fff!important;fill:#fff!important}',
      'html[data-mrfe-theme="on"] .main-con-switch-btn-theme,html[data-mrfe-theme="on"] .main-con-log-out-lec-icon,html[data-mrfe-theme="on"] .main-con-side-bar-lec-icon{background:rgba(255,255,255,.16)!important;border-radius:10px!important}',
      'html[data-mrfe-theme="on"] .main-con-side-bar-lec-ins{background:#0d1524!important;border-inline-end:1px solid #1e2a42!important}',
      'html[data-mrfe-theme="on"] .main-con-header-lec-side{color:#9fb0cc!important;background:transparent!important}',
      'html[data-mrfe-theme="on"] .main-con-lectures-info-list{background:#0e1626!important;border:1px solid #243049!important;border-radius:14px!important;padding:6px!important;gap:6px!important}',
      'html[data-mrfe-theme="on"] .main-con-one-lectures-info{color:#a8b6d1!important;border-radius:10px!important;padding:8px 14px!important}',
      'html[data-mrfe-theme="on"] .main-con-one-lectures-info.active{background:linear-gradient(90deg,#0284c7,#2563eb)!important;color:#fff!important}',
      'html[data-mrfe-theme="on"] .main-con-one-lectures-info.active a,html[data-mrfe-theme="on"] .main-con-one-lectures-info.active span{color:#fff!important}',
      'html[data-mrfe-theme="on"] .main-con-one-lec-content-ins-side{display:flex!important;align-items:center!important;gap:10px!important;background:#121c2e!important;border:1px solid #243049!important;border-radius:12px!important;padding:10px 12px!important;margin:0 0 8px!important;color:#e8eefc!important;cursor:pointer!important;transition:background .15s,border-color .15s!important}',
      'html[data-mrfe-theme="on"] .main-con-one-lec-content-ins-side:hover{background:#17243a!important;border-color:#2b7fd0!important}',
      'html[data-mrfe-theme="on"] .main-con-one-lec-content-ins-side.active{background:linear-gradient(90deg,#0284c7,#2563eb)!important;border-color:#38bdf8!important;box-shadow:0 8px 22px rgba(14,165,233,.35)!important}',
      'html[data-mrfe-theme="on"] .main-con-one-lec-content-ins-side i{color:#38bdf8!important;font-size:15px!important;flex:0 0 auto!important}',
      'html[data-mrfe-theme="on"] .main-con-one-lec-content-ins-side p{margin:0!important;color:inherit!important;font-size:13.5px!important;line-height:1.45!important;flex:1 1 auto!important;min-width:0!important}',
      'html[data-mrfe-theme="on"] .main-con-one-lec-content-ins-side.active i,html[data-mrfe-theme="on"] .main-con-one-lec-content-ins-side.active p{color:#fff!important}',
      'html[data-mrfe-theme="on"] .main-con-one-lec-content-ins-side::after,html[data-mrfe-theme="on"] .main-con-one-curclim .curclim-body::after{flex:0 0 auto!important;margin-inline-start:auto!important;font-size:11px!important;font-weight:700!important;padding:5px 9px!important;border-radius:8px!important;white-space:nowrap!important;color:#eaf8ff!important;background:#0e7490!important;font-family:inherit!important}',
      'html[data-mrfe-theme="on"] .main-con-one-lec-content-ins-side:has(.flaticon-video-marketing)::after,html[data-mrfe-theme="on"] .main-con-one-curclim:has(.flaticon-video-marketing) .curclim-body::after{content:"مشاهدة"!important;background:#0891b2!important}',
      'html[data-mrfe-theme="on"] .main-con-one-lec-content-ins-side:has(.flaticon-file-1)::after,html[data-mrfe-theme="on"] .main-con-one-curclim:has(.flaticon-file-1) .curclim-body::after{content:"فتح الملف"!important;background:#1d4ed8!important}',
      'html[data-mrfe-theme="on"] .main-con-one-lec-content-ins-side:has(.flaticon-test-3)::after,html[data-mrfe-theme="on"] .main-con-one-curclim:has(.flaticon-test-3) .curclim-body::after{content:"فتح الواجب"!important;background:#db2777!important}',
      'html[data-mrfe-theme="on"] .main-con-one-lec-content-ins-side.active::after{background:rgba(255,255,255,.22)!important;color:#fff!important}',
      'html[data-mrfe-theme="on"] .main-con-one-curclim{display:flex!important;align-items:center!important;gap:10px!important;background:#121c2e!important;border:1px solid #243049!important;border-radius:12px!important;padding:10px 12px!important;margin-bottom:8px!important;color:#e8eefc!important}',
      'html[data-mrfe-theme="on"] .main-con-one-curclim:hover{background:#17243a!important;border-color:#2b7fd0!important}',
      'html[data-mrfe-theme="on"] .main-con-one-curclim>span{flex:0 0 auto!important;width:26px!important;height:26px!important;border-radius:50%!important;background:#1d4ed8!important;color:#fff!important;display:flex!important;align-items:center!important;justify-content:center!important;font-size:12px!important;font-weight:700!important}',
      'html[data-mrfe-theme="on"] .main-con-one-curclim .curclim-body{display:flex!important;align-items:center!important;gap:10px!important;flex:1 1 auto!important;min-width:0!important}',
      'html[data-mrfe-theme="on"] .main-con-one-curclim .curclim-body i{color:#38bdf8!important}',
      'html[data-mrfe-theme="on"] .main-con-one-curclim .curclim-body p{margin:0!important;color:#e8eefc!important;font-size:13.5px!important}',
      'html[data-mrfe-theme="on"] .main-con-lecture-nav-link button{border:0!important;border-radius:10px!important;font-weight:700!important;padding:10px 18px!important;background:#0ea5e9!important;color:#062033!important}',
      'html[data-mrfe-theme="on"] .main-con-lecture-nav-link button.pre{background:#243049!important;color:#e8eefc!important}',
      'html[data-mrfe-theme="on"] .main-con-lecture-nav-link button span{color:inherit!important}',
      'html[data-mrfe-theme="on"] .main-con-header-pages{background:linear-gradient(180deg,#16a34a,#15803d)!important;border-bottom:1px solid #0f6a30!important;box-shadow:0 2px 18px rgba(0,0,0,.45)!important;border-radius:14px!important}',
      'html[data-mrfe-theme="on"] .main-con-header-pages a,html[data-mrfe-theme="on"] .main-con-header-pages p,html[data-mrfe-theme="on"] .main-con-header-pages span,html[data-mrfe-theme="on"] .main-con-header-pages svg,html[data-mrfe-theme="on"] .main-con-header-pages i{color:#fff!important;fill:#fff!important}',
      'html[data-mrfe-theme="on"] .main-con-links-side-bar a,html[data-mrfe-theme="on"] .main-con-links-side-bar a span,html[data-mrfe-theme="on"] .main-con-links-side-bar a i,html[data-mrfe-theme="on"] .main-con-side-bar-drop-down span,html[data-mrfe-theme="on"] .main-con-side-bar-drop-down i{color:#d7e3f7!important}',
      'html[data-mrfe-theme="on"] .main-con-links-side-bar a:hover,html[data-mrfe-theme="on"] .main-con-links-side-bar a:hover span{color:#7dd3fc!important}',
      'html[data-mrfe-theme="on"] .main-con-box-sub-info-user{background:linear-gradient(135deg,#0ea5e9,#2563eb)!important;border-radius:14px!important}',
      'html[data-mrfe-theme="on"] .main-con-box-sub-info-user *{color:#fff!important}',
      'html[data-mrfe-theme="on"] .main-con-user-content-side-bar *{color:#e8eefc!important}',
      'html[data-mrfe-theme="on"] .start-btn{background:linear-gradient(180deg,#0ea5e9,#2563eb)!important;color:#fff!important;border-radius:12px!important;box-shadow:0 6px 18px rgba(14,165,233,.35)!important}',
      'html[data-mrfe-theme="on"] footer{background:#081b2b!important}',
      'html[data-mrfe-theme="on"] .main-con-header-lec-side,html[data-mrfe-theme="on"] .main-con-header-lec-side *{color:#9fb0cc!important}',
      'html[data-mrfe-theme="on"] .content-header{color:#e8eefc!important}',
      'html[data-mrfe-theme="on"] .main-con-user-box-side-bar{background-image:linear-gradient(135deg,#0d2137,#123b56)!important}',
      'html[data-mrfe-theme="on"] .main-con-lec-top-lev-head{background:transparent!important}',
      '.mrfe-bar.mrfe-min:hover{opacity:1!important}',
      '.mrfe-hint{position:fixed!important;left:var(--mrfe-x,16px)!important;top:var(--mrfe-y,16px)!important;z-index:2147483002!important;',
      'background:rgba(17,20,28,.92)!important;color:#fff!important;border:1px solid rgba(255,255,255,.2)!important;border-radius:10px!important;',
      'padding:8px 12px!important;font-size:13px!important;font-family:"Segoe UI",Tahoma,Arial,sans-serif!important;pointer-events:none!important;',
      'box-shadow:0 6px 18px rgba(0,0,0,.4)!important}',
      '.mrfe-resume{position:fixed!important;left:50%!important;transform:translateX(-50%)!important;bottom:112px!important;z-index:2147483001!important;',
      'display:flex!important;align-items:center!important;gap:10px!important;background:rgba(17,20,28,.94)!important;color:#fff!important;',
      'border:1px solid rgba(255,255,255,.18)!important;border-radius:14px!important;padding:10px 14px!important;',
      'font-family:"Segoe UI",Tahoma,Arial,sans-serif!important;direction:rtl!important;box-shadow:0 10px 28px rgba(0,0,0,.5)!important}',
      '.mrfe-rtxt{font-size:15px!important}',
      '.mrfe-yes{background:#2ecc71!important;color:#08130c!important;font-weight:700!important;font-size:15px!important;min-width:70px!important;height:40px!important}',
      '.mrfe-no{background:rgba(255,255,255,.14)!important;font-size:14px!important;min-width:80px!important;height:40px!important}'
    ].join('');
    var host = document.head || document.documentElement;
    if (!host) { setTimeout(injectCSS, 50); return; }
    host.appendChild(css);
  }

  function v0info(v) {
    try { return (v.tagName + ' ' + Math.round(v.duration || 0) + 's src=' + String(v.currentSrc || v.src || '').slice(0, 90)); }
    catch (e) { return 'video'; }
  }

  var PLAYER_HOSTS = /(vdocipher|youtube|youtu\.be|vimeo|bunny|mediadelivery|mux\.com|cloudflarestream|jwplayer|wistia|dailymotion|streamtape)/i;

  function showHint(frame) {
    if (state.hintShown || state.hidden || !document.body) return;
    state.hintShown = true;
    var r = frame.getBoundingClientRect();
    var pill = el('div', 'mrfe-hint', 'شريط التحكم جوه الفيديو — F ملء الشاشة، H يخفي الشريط');
    pill.setAttribute('dir', 'rtl');
    pill.style.setProperty('--mrfe-x', Math.round(Math.max(8, r.left + 16)) + 'px');
    pill.style.setProperty('--mrfe-y', Math.round(Math.max(8, r.top + 16)) + 'px');
    document.body.appendChild(pill);
    setTimeout(function () { if (pill.parentElement) pill.remove(); }, 8000);
  }

  function maybeHint() {
    if (state.hintShown) return;
    var frames = document.querySelectorAll('iframe');
    for (var i = 0; i < frames.length; i++) {
      var f = frames[i];
      if (f.offsetWidth < 320 || f.offsetHeight < 200) continue;
      if (PLAYER_HOSTS.test(f.src || '')) { showHint(f); return; }
    }
  }

  /* ---------- main loop ---------- */
  function tick() {
    if (ON_SITE) { ensureNavToggle(); paintAvatar(); paintMascot(); }
    var r = null;
    try { r = resolve(); } catch (e) { r = null; }

    // hidden mode: keep tracking the video (keys still work) but draw nothing
    if (state.hidden) {
      detachBar();
      dropPrompt();
      if (r && r.kind === 'native') {
        state.embed = null;
        if (state.video !== r.video) { state.video = r.video; state.resumeOffered = false; hookVideo(); }
      } else if (r && r.kind === 'embed') {
        state.video = null;
        state.embed = { iframe: r.iframe, adapter: r.adapter };
      }
      return;
    }

    if (!r) {
      if (state.bar) state.bar.classList.add('mrfe-off');
      maybeHint();
      state.video = null;
      state.embed = null;
      return;
    }

    if (r.kind === 'native') {
      state.embed = null;
      if (state.video !== r.video) {
        state.video = r.video;
        state.resumeOffered = false;
        hookVideo();
      }
      if (r.owner) {
        buildBar();
        if (!state.logged) {
          state.logged = true;
          console.info('[MRFE] video found:', v0info(r.video));
        }
        state.bar.classList.remove('mrfe-off');
        attachBar(state.bar);
        syncPlayIcon();
      } else if (state.bar) {
        // the video lives in a child frame; that frame draws its own bar
        state.bar.classList.add('mrfe-off');
      }
    } else {
      state.video = null;
      if (!state.embed || state.embed.iframe !== r.iframe) {
        state.embed = { iframe: r.iframe, adapter: r.adapter };
        state.resumeOffered = true;
      }
      buildBar();
      state.bar.classList.remove('mrfe-off');
      attachBar(state.bar);
    }
  }

  var tickTimer = 0;
  function queueTick() {
    clearTimeout(tickTimer);
    tickTimer = setTimeout(tick, 300);
  }

  function onFS() {
    syncFsBtn();
    if (state.hidden || !state.bar) return;
    attachBar(state.bar);
    // the viewport just changed size: keep the bar inside it
    var r = state.bar.getBoundingClientRect();
    if (r.width && (r.left < 0 || r.top < 0 || r.right > innerWidth || r.bottom > innerHeight)) {
      placeBar(state.bar, r.left, r.top);
    }
  }

  function onLeave() {
    if (state.video) writePos(state.video.currentTime, state.video.duration);
  }

  function boot() {
    injectCSS();
    state.hidden = isHidden();      // hidden mode survives a reload
    paintHidden();
    if (ON_SITE && !THEME_OFF_PAGE) { state.themeOn = themeWanted(); paintTheme(); }
    else if (window.top !== window) { try { window.top.postMessage({ mrfe: 'theme-query' }, '*'); } catch (e) {} }
    window.addEventListener('message', onThemeMessage, false);
    if (ON_SITE) {
      state.avatar = avatarWanted();
      state.navCollapsed = navWanted();
      try { paintNav(); } catch (e) {}
      try { document.documentElement.classList.toggle('mrfe-paused', document.visibilityState === 'hidden'); } catch (e) {}
    }
    window.addEventListener('keydown', onKey, true);
    document.addEventListener('fullscreenchange', onFS, true);
    document.addEventListener('webkitfullscreenchange', onFS, true);
    window.addEventListener('beforeunload', onLeave);
    document.addEventListener('visibilitychange', function () {
      if (document.visibilityState === 'hidden') onLeave();
      try { document.documentElement.classList.toggle('mrfe-paused', document.visibilityState === 'hidden'); } catch (e) {}
    });
    window.addEventListener('popstate', function () {
      state.resumeOffered = false;
      queueTick();
    });
    ['pushState', 'replaceState'].forEach(function (m) {
      var orig = history[m];
      if (!orig || orig.__mrfe) return;
      var wrapped = function () {
        var out = orig.apply(this, arguments);
        state.resumeOffered = false;
        queueTick();
        return out;
      };
      wrapped.__mrfe = true;
      history[m] = wrapped;
    });

    try {
      new MutationObserver(queueTick).observe(document.documentElement, { childList: true, subtree: true });
    } catch (e) {}
    setInterval(tick, 1500);
    tick();
    console.info('[MRFE] v1.5.0 active on', location.hostname + location.pathname, '| frames:', document.querySelectorAll('iframe').length);
  }

  // document-start: the DOM may not exist yet, so everything is tolerant of that
  // and the observers pick the player up whenever it mounts.
  var started = false;
  function start() { if (started) return; started = true; boot(); }
  if (document.documentElement) start();
  else {
    try {
      var mo0 = new MutationObserver(function () {
        if (document.documentElement) { mo0.disconnect(); start(); }
      });
      mo0.observe(document, { childList: true, subtree: true });
    } catch (e) {}
    setTimeout(start, 300);
  }
})();
