/**
 * Particle Photo v18
 * - Force / Response / Recovery fully independent
 * - Repel only when mouse is MOVING; recover only when mouse is STILL
 * - Density 50-100%, circle/square toggle on upload screen
 * - Back button with X icon
 */
(function () {
  'use strict';

  var canvas = document.getElementById('main-canvas');
  var ctx = canvas.getContext('2d');
  var uploadOverlay = document.getElementById('upload-overlay');
  var uploadZone = document.getElementById('upload-zone');
  var fileInput = document.getElementById('file-input');
  var sliders = document.getElementById('sliders');
  var forceSlider = document.getElementById('force-slider');
  var forceVal = document.getElementById('force-value');
  var driftSlider = document.getElementById('drift-slider');
  var driftVal = document.getElementById('drift-value');
  var speedSlider = document.getElementById('speed-slider');
  var speedVal = document.getElementById('speed-value');
  var densitySlider = document.getElementById('density-select');
  var shapeBtn = document.getElementById('shape-btn');
  var boundBtn = document.getElementById('bound-btn');
  var recoverBtn = document.getElementById('recover-btn');
  var langBtn = document.getElementById('lang-btn');
  var backBtn = document.getElementById('back-btn');

  var PAD = 0.82, BREATH = 0.35;

  // Independent physics params
  var repelForce = 180;
  var driftSpeed = 0.006;
  var responseR = 200;
  var boundsOn = false;          // default OFF
  var stopToRecover = false;     // default OFF — always recover
  var shapeCircle = true;

  // Density: 50-100
  var densityPct = 100;
  var currentDotS = 0.42;
  var currentStep = 1;

  var lang = 'en';
  var ready = false;
  var scale = 1, ox = 0, oy = 0, pw = 0, ph = 0, ps = [];
  var mx = 0, my = 0, pmx = 0, pmy = 0, mouseMoving = false, t = 0;

  // ── i18n ─────────────────────────────────────────────────

  var i18n = {
    en: {
      'upload-title': 'Drop or click to upload a photo',
      'upload-desc': 'Move your mouse over the particles to push them apart',
      force: 'Force', recover: 'Recovery', response: 'Response',
      density: 'Particle Density',
      shape_circle: 'Shape: Circle', shape_square: 'Shape: Square',
      recover_on: 'Pause: ON', recover_off: 'Pause: OFF',
      bound_on: 'Bounds: ON', bound_off: 'Bounds: OFF'
    },
    zh: {
      'upload-title': '拖放或点击上传照片',
      'upload-desc': '移动鼠标推开粒子，观察照片散开与重组',
      force: '推开力度', recover: '恢复速度', response: '响应范围',
      density: '粒子密度',
      shape_circle: '形状: 圆形', shape_square: '形状: 方形',
      recover_on: '暂停: 开', recover_off: '暂停: 关',
      bound_on: '边界: 开', bound_off: '边界: 关'
    }
  };

  function setLang(l) {
    lang = l;
    langBtn.textContent = l === 'en' ? '中' : 'EN';
    document.querySelectorAll('[data-i18n]').forEach(function (el) {
      var k = el.getAttribute('data-i18n');
      if (i18n[lang] && i18n[lang][k]) el.textContent = i18n[lang][k];
    });
    updateBoundLabel();
    updateRecoverLabel();
    updateShapeLabel();
  }

  function updateBoundLabel() {
    boundBtn.textContent = i18n[lang][boundsOn ? 'bound_on' : 'bound_off'];
    boundBtn.classList.toggle('off', !boundsOn);
  }

  function updateRecoverLabel() {
    recoverBtn.textContent = i18n[lang][stopToRecover ? 'recover_on' : 'recover_off'];
    recoverBtn.classList.toggle('off', !stopToRecover);
  }

  function updateShapeLabel() {
    shapeBtn.textContent = i18n[lang][shapeCircle ? 'shape_circle' : 'shape_square'];
  }

  // ── Density → sampling ──────────────────────────────────

  function computeDensity() {
    if (densityPct >= 100) currentStep = 1;
    else if (densityPct >= 75) currentStep = 2;
    else if (densityPct >= 50) currentStep = 3;
    else currentStep = 4;
    currentDotS = 0.60;
  }

  // ── Geometry ────────────────────────────────────────────

  function distToSegment(px, py, ax, ay, bx, by) {
    var abx = bx - ax, aby = by - ay;
    var len2 = abx*abx + aby*aby;
    if (len2 < 0.01) return Math.sqrt((px-ax)*(px-ax) + (py-ay)*(py-ay));
    var dot = ((px-ax)*abx + (py-ay)*aby) / len2;
    var cx = ax + Math.max(0, Math.min(1, dot)) * abx;
    var cy = ay + Math.max(0, Math.min(1, dot)) * aby;
    return Math.sqrt((px-cx)*(px-cx) + (py-cy)*(py-cy));
  }

  function resize() {
    var dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = window.innerWidth * dpr; canvas.height = window.innerHeight * dpr;
    canvas.style.width = window.innerWidth + 'px'; canvas.style.height = window.innerHeight + 'px';
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  function loadImage(file) {
    return new Promise(function (ok, no) {
      var r = new FileReader();
      r.onload = function (e) { var i = new Image(); i.onload = function () { ok(i); }; i.onerror = no; i.src = e.target.result; };
      r.onerror = no; r.readAsDataURL(file);
    });
  }

  function sample(img) {
    var step = currentStep;
    var maxG = Math.round(120 / step);
    var w = img.width, h = img.height;
    var s = Math.min(maxG * step / w, maxG * step / h);
    w = Math.round(w * s); h = Math.round(h * s);
    var c = document.createElement('canvas'); c.width = w; c.height = h;
    var cx = c.getContext('2d'); cx.drawImage(img, 0, 0, w, h);
    var d = cx.getImageData(0, 0, w, h).data, list = [];
    for (var y = 0; y < h; y += step) {
      for (var x = 0; x < w; x += step) {
        var idx = (y * w + x) * 4;
        if (d[idx + 3] < 30) continue;
        if (0.299*d[idx] + 0.587*d[idx+1] + 0.114*d[idx+2] < 10) continue;
        list.push({ hx: x, hy: y, dx: 0, dy: 0, r: d[idx], g: d[idx+1], b: d[idx+2], a: d[idx+3], phase: Math.random()*Math.PI*2 });
      }
    }
    return { list: list, w: w, h: h };
  }

  function fit() {
    var vw = window.innerWidth, vh = window.innerHeight;
    scale = Math.min(vw * PAD / pw, vh * PAD / ph);
    ox = (vw - pw * scale) / 2; oy = (vh - ph * scale) / 2;
  }

  function refit() {
    fit();
    for (var i = 0; i < ps.length; i++) {
      var p = ps[i];
      p.homeX = p.hx * scale + ox;
      p.homeY = p.hy * scale + oy;
    }
  }

  function homeX(p) { return p.hx*scale+ox; }
  function homeY(p) { return p.hy*scale+oy; }
  function screenX(p) { return homeX(p) + p.dx; }
  function screenY(p) { return homeY(p) + p.dy; }
  function dotR() { return Math.max(1.0, scale * currentStep * currentDotS / 2); }

  // ── Physics ──────────────────────────────────────────────

  function update() {
    if (!ready) return;
    t += 0.016;

    var forceMul = repelForce / 100;
    var radius = responseR;

    for (var i = 0; i < ps.length; i++) {
      var p = ps[i];
      var sx = screenX(p), sy = screenY(p);

      // REPEL: only when mouse is moving
      if (mouseMoving) {
        var dist = distToSegment(sx, sy, pmx, pmy, mx, my);
        if (dist < radius && dist > 0.2) {
          var rdx = sx - mx, rdy = sy - my;
          var rdist = Math.sqrt(rdx*rdx + rdy*rdy);
          if (rdist > 0.3) {
            var influence = (1 - dist/radius);
            influence = influence * influence;
            p.dx += (rdx/rdist) * influence * forceMul;
            p.dy += (rdy/rdist) * influence * forceMul;
          }
        }
      }

      // Bounds
      if (boundsOn) {
        var maxDisp = repelForce * 0.3;
        var pd = Math.sqrt(p.dx*p.dx + p.dy*p.dy);
        if (pd > maxDisp) {
          p.dx *= maxDisp / pd;
          p.dy *= maxDisp / pd;
        }
      }

      // RECOVER: always recover unless stopToRecover is ON AND mouse is moving
      if (!stopToRecover || !mouseMoving) {
        p.dx += (0 - p.dx) * driftSpeed;
        p.dy += (0 - p.dy) * driftSpeed;
      }

      if (Math.abs(p.dx) < 0.005 && Math.abs(p.dy) < 0.005) { p.dx = 0; p.dy = 0; }
    }
  }

  function render() {
    ctx.clearRect(0, 0, window.innerWidth, window.innerHeight);
    if (!ready) return;
    var r = dotR();
    for (var i = 0; i < ps.length; i++) {
      var p = ps[i];
      var bx = Math.sin(t*0.7 + p.phase) * BREATH * (1 - Math.min(1, Math.abs(p.dx)*3));
      var by = Math.cos(t*0.9 + p.phase) * BREATH * (1 - Math.min(1, Math.abs(p.dy)*3));
      var sx = screenX(p) + bx, sy = screenY(p) + by;
      ctx.fillStyle = 'rgba('+p.r+','+p.g+','+p.b+','+(p.a/255)+')';
      ctx.beginPath();
      if (shapeCircle) {
        ctx.arc(sx, sy, r, 0, Math.PI*2);
      } else {
        var cr = r * 0.4;
        if (cr < 0.3) cr = 0;
        ctx.roundRect(sx - r, sy - r, r*2, r*2, cr);
      }
      ctx.fill();
    }
  }

  function loop() { requestAnimationFrame(loop); update(); render(); }

  // ── Mouse-move idle detection ────────────────────────────

  var idleTimer = 0;

  function setMouseMoving(val) {
    if (mouseMoving !== val) {
      mouseMoving = val;
    }
  }

  function onPointerMove(e) {
    pmx = mx; pmy = my; mx = e.clientX; my = e.clientY;
    var dx = mx - pmx, dy = my - pmy;
    if (dx*dx + dy*dy > 0.5) {
      setMouseMoving(true);
      idleTimer = 0;
    }
  }

  function onPointerDown(e) {
    pmx = mx = e.clientX; pmy = my = e.clientY;
    setMouseMoving(false);
  }

  // Check mouse stillness each frame
  function checkIdle() {
    idleTimer += 0.016;
    if (idleTimer > 0.08) {
      setMouseMoving(false);
    }
  }

  // ── Upload ───────────────────────────────────────────────

  async function upload(file) {
    computeDensity();
    var sr = sample(await loadImage(file));
    ps = sr.list; pw = sr.w; ph = sr.h; fit();
    for (var i = 0; i < ps.length; i++) {
      var p = ps[i];
      p.homeX = p.hx*scale+ox; p.homeY = p.hy*scale+oy;
      p.x = p.homeX; p.y = p.homeY; p.dx = 0; p.dy = 0;
    }
    ready = true;
    uploadOverlay.classList.add('hidden');
    sliders.classList.add('visible');
    recoverBtn.classList.add('visible');
    boundBtn.classList.add('visible');
    backBtn.classList.add('visible');
  }

  function goBack() {
    ps=[]; ready=false; pw=0; ph=0;
    uploadOverlay.classList.remove('hidden');
    sliders.classList.remove('visible');
    recoverBtn.classList.remove('visible');
    boundBtn.classList.remove('visible');
    backBtn.classList.remove('visible');
    fileInput.value='';
  }

  // ── Events ───────────────────────────────────────────────

  document.addEventListener('pointermove', onPointerMove);
  document.addEventListener('pointerdown', onPointerDown);

  forceSlider.addEventListener('input', function () {
    repelForce = parseInt(forceSlider.value); forceVal.textContent = forceSlider.value;
  });
  driftSlider.addEventListener('input', function () {
    driftSpeed = parseInt(driftSlider.value) / 1000; driftVal.textContent = driftSpeed.toFixed(3);
  });
  speedSlider.addEventListener('input', function () {
    responseR = parseInt(speedSlider.value); speedVal.textContent = speedSlider.value;
  });
  densitySlider.addEventListener('change', function () {
    densityPct = parseInt(densitySlider.value);
  });

  shapeBtn.addEventListener('click', function () {
    shapeCircle = !shapeCircle;
    updateShapeLabel();
  });

  boundBtn.addEventListener('click', function () {
    boundsOn = !boundsOn;
    updateBoundLabel();
  });
  recoverBtn.addEventListener('click', function () {
    stopToRecover = !stopToRecover;
    updateRecoverLabel();
  });
  langBtn.addEventListener('click', function () { setLang(lang === 'en' ? 'zh' : 'en'); });
  backBtn.addEventListener('click', goBack);

  uploadZone.addEventListener('dragover', function (e) { e.preventDefault(); uploadZone.classList.add('dragover'); });
  uploadZone.addEventListener('dragleave', function () { uploadZone.classList.remove('dragover'); });
  uploadZone.addEventListener('drop', function (e) {
    e.preventDefault(); uploadZone.classList.remove('dragover');
    var f = e.dataTransfer.files[0]; if (f && f.type.indexOf('image/')===0) upload(f);
  });
  fileInput.addEventListener('change', function (e) { var f = e.target.files[0]; if (f) upload(f); });

  // ── Init ─────────────────────────────────────────────────

  setLang('en');
  langBtn.classList.add('visible');
  resize();
  window.addEventListener('resize', function () { resize(); if (ready) refit(); });
  requestAnimationFrame(function anim(ts) {
    loop();
    // Also run idle check: if mouse hasn't moved in ~80ms, mark still
    (function idleLoop() {
      requestAnimationFrame(idleLoop);
      checkIdle();
    })();
  });
})();
