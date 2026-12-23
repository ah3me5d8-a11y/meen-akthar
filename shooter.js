/* ===== شوتر — توب داون توين ستيك على كانفس 2D ===== */
(function () {
  "use strict";

  var W = 400, H = 720;
  var canvas = null, ctx = null, rafId = 0, running = false, lastTs = 0;
  var audio = null, hero = null, onExit = null;
  var S = null;

  var COVER = [
    { x: 48, y: 150, w: 80, h: 26 },
    { x: 272, y: 150, w: 80, h: 26 },
    { x: 165, y: 285, w: 70, h: 26 },
    { x: 36, y: 415, w: 74, h: 26 },
    { x: 290, y: 415, w: 74, h: 26 },
    { x: 150, y: 545, w: 100, h: 26 }
  ];

  /* ---------- صوت ---------- */
  function initAudio() {
    if (audio) return;
    try {
      var AC = window.AudioContext || window.webkitAudioContext;
      if (AC) audio = new AC();
    } catch (e) { audio = null; }
  }
  function tone(f, dur, type, vol, to) {
    if (!audio) return;
    if (audio.state === "suspended") audio.resume();
    var t = audio.currentTime, o = audio.createOscillator(), g = audio.createGain();
    o.type = type || "square";
    o.frequency.setValueAtTime(f, t);
    if (to) o.frequency.exponentialRampToValueAtTime(Math.max(40, to), t + dur);
    g.gain.setValueAtTime(vol || 0.07, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g); g.connect(audio.destination);
    o.start(t); o.stop(t + dur + 0.02);
  }
  function sfx(kind) {
    if (kind === "shot") { tone(720, 0.05, "square", 0.05, 380); }
    else if (kind === "hit") { tone(240, 0.06, "triangle", 0.06, 160); }
    else if (kind === "boom") { tone(120, 0.25, "sawtooth", 0.10, 45); tone(400, 0.10, "square", 0.05, 90); }
    else if (kind === "hurt") { tone(180, 0.16, "sawtooth", 0.10, 70); }
    else if (kind === "wave") { tone(520, 0.14, "triangle", 0.07, 760); }
  }

  function toAr(n) { return String(n).replace(/[0-9]/g, function (d) { return "٠١٢٣٤٥٦٧٨٩"[+d]; }); }
  function rnd(a, b) { return a + Math.random() * (b - a); }
  function dist(a, b) { return Math.hypot(a.x - b.x, a.y - b.y); }

  /* ---------- إدخال ---------- */
  function pointerPos(ev) {
    var r = canvas.getBoundingClientRect();
    return { x: (ev.clientX - r.left) * (W / r.width), y: (ev.clientY - r.top) * (H / r.height) };
  }

  function onDown(ev) {
    ev.preventDefault();
    initAudio();
    var p = pointerPos(ev);
    if (!S || S.over) return;
    if (p.x < W / 2) {
      S.stickL = { id: ev.pointerId, ox: p.x, oy: p.y, x: p.x, y: p.y };
    } else {
      S.stickR = { id: ev.pointerId, ox: p.x, oy: p.y, x: p.x, y: p.y };
      S.tapFire = { x: p.x, y: p.y };
      fireAt(p.x, p.y);
    }
  }
  function onMove(ev) {
    if (!S) return;
    var p = pointerPos(ev);
    if (S.stickL && S.stickL.id === ev.pointerId) { S.stickL.x = p.x; S.stickL.y = p.y; }
    if (S.stickR && S.stickR.id === ev.pointerId) {
      S.stickR.x = p.x; S.stickR.y = p.y;
      S.aim = Math.atan2(S.stickR.y - S.stickR.oy, S.stickR.x - S.stickR.ox);
      S.firing = Math.hypot(S.stickR.x - S.stickR.ox, S.stickR.y - S.stickR.oy) > 8;
    }
  }
  function onUp(ev) {
    if (!S) return;
    if (S.stickL && S.stickL.id === ev.pointerId) S.stickL = null;
    if (S.stickR && S.stickR.id === ev.pointerId) { S.stickR = null; S.firing = false; }
  }

  /* ---------- اللعب ---------- */
  function newGame(h) {
    hero = h;
    S = {
      t: 0, wave: 0, score: 0, over: false, paused: false, pauseT: 0,
      player: {
        x: W / 2, y: H - 70, r: 11,
        hp: 60 + h.defense * 6, maxhp: 60 + h.defense * 6,
        speed: 1.7 + h.speed * 0.16,
        dmg: 3 + h.power * 0.9,
        cd: 0, flash: 0, aim: -Math.PI / 2
      },
      bullets: [], ebullets: [], enemies: [], parts: [],
      shake: 0, stickL: null, stickR: null, firing: false, aim: -Math.PI / 2,
      spawnQueue: [], spawnT: 0
    };
    nextWave();
    updateHud();
  }

  function nextWave() {
    S.wave++;
    S.paused = true;
    S.pauseT = 110;
    var n = 3 + S.wave;
    S.spawnQueue = [];
    for (var i = 0; i < n; i++) {
      var shooter = S.wave >= 2 && i % 3 === 2;
      S.spawnQueue.push({ t: i * 26, shooter: shooter });
    }
    banner("الموجة " + toAr(S.wave));
    sfx("wave");
    updateHud();
  }

  function spawnEnemy(kind) {
    var edge = Math.floor(Math.random() * 4);
    var x, y, guard = 0;
    do {
      edge = Math.floor(Math.random() * 4);
      if (edge === 0) { x = rnd(30, W - 30); y = 26; }
      else if (edge === 1) { x = rnd(30, W - 30); y = H - 26; }
      else if (edge === 2) { x = 24; y = rnd(80, H - 60); }
      else { x = W - 24; y = rnd(80, H - 60); }
      guard++;
    } while (Math.hypot(x - S.player.x, y - S.player.y) < 150 && guard < 12);
    var hp = (kind === "shooter" ? 26 : 16) * (1 + (S.wave - 1) * 0.16);
    S.enemies.push({
      x: x, y: y, r: kind === "shooter" ? 11 : 10, kind: kind,
      hp: hp, maxhp: hp, cd: rnd(30, 80), flash: 0,
      speed: (kind === "shooter" ? 0.85 : 1.25) * (1 + (S.wave - 1) * 0.05),
      wob: Math.random() * 6.28
    });
  }

  function fireAt(tx, ty) {
    var p = S.player;
    if (p.cd > 0) return;
    var a = Math.atan2(ty - p.y, tx - p.x);
    p.aim = a;
    p.cd = 9;
    S.bullets.push({ x: p.x + Math.cos(a) * 14, y: p.y + Math.sin(a) * 14, vx: Math.cos(a) * 7.4, vy: Math.sin(a) * 7.4, life: 90 });
    S.parts.push({ x: p.x + Math.cos(a) * 15, y: p.y + Math.sin(a) * 15, life: 5, kind: "muzzle" });
    sfx("shot");
  }

  function fireAim() {
    var p = S.player;
    if (p.cd > 0) return;
    p.cd = 9;
    var a = S.aim;
    S.bullets.push({ x: p.x + Math.cos(a) * 14, y: p.y + Math.sin(a) * 14, vx: Math.cos(a) * 7.4, vy: Math.sin(a) * 7.4, life: 90 });
    S.parts.push({ x: p.x + Math.cos(a) * 15, y: p.y + Math.sin(a) * 15, life: 5, kind: "muzzle" });
    sfx("shot");
  }

  function blocked(x, y, pad) {
    for (var i = 0; i < COVER.length; i++) {
      var c = COVER[i];
      if (x > c.x - pad && x < c.x + c.w + pad && y > c.y - pad && y < c.y + c.h + pad) return true;
    }
    return false;
  }

  function hurt(amount) {
    var p = S.player;
    p.hp -= amount;
    p.flash = 8;
    S.shake = Math.min(9, S.shake + 5);
    sfx("hurt");
    if (p.hp <= 0) {
      p.hp = 0;
      gameOver();
    }
    updateHud();
  }

  function gameOver() {
    S.over = true;
    var best = parseInt(localStorage.getItem("ma_shooter_best") || "0", 10) || 0;
    if (S.score > best) { best = S.score; try { localStorage.setItem("ma_shooter_best", String(best)); } catch (e) {} }
    document.getElementById("sh-over-wave").textContent = "وصلت للموجة " + toAr(S.wave);
    document.getElementById("sh-over-score").textContent = "نتيجتك: " + toAr(S.score);
    document.getElementById("sh-over-best").textContent = "أحسن نتيجة: " + toAr(best);
    document.getElementById("sh-over").classList.remove("hidden");
    sfx("boom");
    updateHud();
  }

  function updateHud() {
    if (!S) return;
    document.getElementById("sh-wave").textContent = "الموجة " + toAr(S.wave);
    document.getElementById("sh-score").textContent = "النقط: " + toAr(S.score);
    var best = parseInt(localStorage.getItem("ma_shooter_best") || "0", 10) || 0;
    document.getElementById("sh-best").textContent = "أحسن: " + toAr(Math.max(best, S.score));
    document.getElementById("sh-hp").style.width = Math.max(0, (S.player.hp / S.player.maxhp) * 100) + "%";
  }

  function banner(text) {
    var b = document.getElementById("sh-banner");
    b.textContent = text;
    b.classList.add("show");
    setTimeout(function () { if (b) b.classList.remove("show"); }, 1100);
  }

  /* ---------- تحديث ---------- */
  function update(dt) {
    if (!S || S.over) return;
    S.t += dt;

    // مؤقت الموجة
    if (S.paused) {
      S.pauseT -= dt;
      if (S.pauseT <= 0) S.paused = false;
    }

    var p = S.player;
    if (p.flash > 0) p.flash -= dt;
    if (p.cd > 0) p.cd -= dt;
    if (S.shake > 0) S.shake = Math.max(0, S.shake - 0.4 * dt);

    // حركة اللاعب
    if (S.stickL) {
      var dx = (S.stickL.x - S.stickL.ox) / 46, dy = (S.stickL.y - S.stickL.oy) / 46;
      var m = Math.hypot(dx, dy);
      if (m > 1) { dx /= m; dy /= m; }
      var nx = p.x + dx * p.speed * dt, ny = p.y + dy * p.speed * dt;
      if (!blocked(nx, p.y, p.r)) p.x = nx;
      if (!blocked(p.x, ny, p.r)) p.y = ny;
      p.x = Math.max(p.r + 4, Math.min(W - p.r - 4, p.x));
      p.y = Math.max(p.r + 4, Math.min(H - p.r - 4, p.y));
    }

    // تصويب وإطلاق
    if (S.stickR) {
      p.aim = Math.atan2(S.stickR.y - S.stickR.oy, S.stickR.x - S.stickR.ox);
      if (S.firing) fireAim();
    }

    // رصاص اللاعب
    for (var i = S.bullets.length - 1; i >= 0; i--) {
      var b = S.bullets[i];
      b.x += b.vx * dt; b.y += b.vy * dt; b.life -= dt;
      if (b.life <= 0 || b.x < 0 || b.x > W || b.y < 0 || b.y > H || blocked(b.x, b.y, 0)) {
        S.bullets.splice(i, 1);
        continue;
      }
      for (var j = S.enemies.length - 1; j >= 0; j--) {
        var e = S.enemies[j];
        if (Math.hypot(b.x - e.x, b.y - e.y) < e.r + 4) {
          e.hp -= p.dmg;
          e.flash = 5;
          S.bullets.splice(i, 1);
          sfx("hit");
          for (var k = 0; k < 4; k++) S.parts.push({ x: b.x, y: b.y, vx: rnd(-2, 2), vy: rnd(-2, 2), life: 12, kind: "spark" });
          if (e.hp <= 0) {
            S.enemies.splice(j, 1);
            S.score += e.kind === "shooter" ? 25 : 10;
            S.parts.push({ x: e.x, y: e.y, life: 14, kind: "boom" });
            sfx("boom");
          }
          break;
        }
      }
    }

    // توليد الأعداء
    if (!S.paused && S.spawnQueue.length) {
      S.spawnT += dt;
      while (S.spawnQueue.length && S.spawnQueue[0].t <= S.spawnT) {
        var item = S.spawnQueue.shift();
        spawnEnemy(item.shooter ? "shooter" : "chaser");
      }
    }

    // الأعداء
    for (var ei = 0; ei < S.enemies.length; ei++) {
      var en = S.enemies[ei];
      if (en.flash > 0) en.flash -= dt;
      var ang = Math.atan2(p.y - en.y, p.x - en.x);
      var sp = en.speed;
      if (en.kind === "shooter" && dist(en, p) < 150) sp *= 0.25;
      var ex = en.x + Math.cos(ang) * sp * dt, ey = en.y + Math.sin(ang) * sp * dt;
      if (!blocked(ex, en.y, en.r)) en.x = ex;
      else en.x += Math.cos(ang + 1.4) * sp * dt;
      if (!blocked(en.x, ey, en.r)) en.y = ey;
      else en.y += Math.sin(ang + 1.4) * sp * dt;
      en.wob += dt * 0.2;

      if (en.kind === "shooter") {
        en.cd -= dt;
        if (en.cd <= 0 && dist(en, p) < 330) {
          en.cd = 78 - Math.min(30, S.wave * 3);
          var ea = Math.atan2(p.y - en.y, p.x - en.x);
          S.ebullets.push({ x: en.x, y: en.y, vx: Math.cos(ea) * 3.1, vy: Math.sin(ea) * 3.1, life: 160 });
        }
      }

      // تلامس
      if (dist(en, p) < en.r + p.r) {
        hurt(0.11 * (1 + (S.wave - 1) * 0.08) * dt);
        var push = Math.atan2(en.y - p.y, en.x - p.x);
        en.x += Math.cos(push) * 1.2 * dt;
        en.y += Math.sin(push) * 1.2 * dt;
      }
    }

    // رصاص الأعداء
    for (var bi = S.ebullets.length - 1; bi >= 0; bi--) {
      var eb = S.ebullets[bi];
      eb.x += eb.vx * dt; eb.y += eb.vy * dt; eb.life -= dt;
      if (eb.life <= 0 || eb.x < 0 || eb.x > W || eb.y < 0 || eb.y > H || blocked(eb.x, eb.y, 0)) {
        S.ebullets.splice(bi, 1);
        continue;
      }
      if (Math.hypot(eb.x - p.x, eb.y - p.y) < p.r + 3) {
        S.ebullets.splice(bi, 1);
        hurt(9);
      }
    }

    // الجزيئات
    for (var pi = S.parts.length - 1; pi >= 0; pi--) {
      var pt = S.parts[pi];
      pt.life -= dt;
      if (pt.vx) { pt.x += pt.vx * dt; pt.y += pt.vy * dt; }
      if (pt.life <= 0) S.parts.splice(pi, 1);
    }

    // خلصت الموجة؟
    if (!S.paused && !S.spawnQueue.length && !S.enemies.length) {
      S.score += 40 + S.wave * 10;
      nextWave();
    }
  }

  /* ---------- رسم ---------- */
  function draw() {
    if (!ctx || !S) return;
    ctx.save();
    if (S.shake > 0.3) ctx.translate((Math.random() - 0.5) * S.shake, (Math.random() - 0.5) * S.shake);

    // أرضية
    var g = ctx.createLinearGradient(0, 0, 0, H);
    g.addColorStop(0, "#101a24");
    g.addColorStop(1, "#0b1219");
    ctx.fillStyle = g;
    ctx.fillRect(-20, -20, W + 40, H + 40);

    ctx.strokeStyle = "rgba(90,140,180,0.13)";
    ctx.lineWidth = 1;
    for (var x = 0; x <= W; x += 40) { ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, H); ctx.stroke(); }
    for (var y = 0; y <= H; y += 40) { ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(W, y); ctx.stroke(); }

    // حواجز
    for (var c = 0; c < COVER.length; c++) {
      var cv = COVER[c];
      ctx.fillStyle = "#22303f";
      ctx.fillRect(cv.x, cv.y, cv.w, cv.h);
      ctx.strokeStyle = "#31465a";
      ctx.lineWidth = 2;
      ctx.strokeRect(cv.x + 1, cv.y + 1, cv.w - 2, cv.h - 2);
    }

    // أعداء
    for (var i = 0; i < S.enemies.length; i++) {
      var e = S.enemies[i];
      ctx.save();
      ctx.translate(e.x, e.y);
      ctx.fillStyle = e.flash > 0 ? "#ffffff" : (e.kind === "shooter" ? "#b06bff" : "#ff5d5d");
      if (e.kind === "shooter") {
        ctx.beginPath(); ctx.arc(0, 0, e.r, 0, 6.2832); ctx.fill();
        ctx.fillStyle = "#0b0f14";
        ctx.beginPath(); ctx.arc(0, 0, e.r * 0.4, 0, 6.2832); ctx.fill();
      } else {
        ctx.rotate(Math.sin(e.wob) * 0.2);
        ctx.fillRect(-e.r, -e.r, e.r * 2, e.r * 2);
        ctx.fillStyle = "rgba(0,0,0,0.35)";
        ctx.fillRect(-e.r * 0.45, -e.r * 0.45, e.r * 0.9, e.r * 0.9);
      }
      ctx.restore();
      // شريط صحة العدو
      var w = e.r * 2;
      ctx.fillStyle = "rgba(0,0,0,0.55)";
      ctx.fillRect(e.x - w / 2, e.y - e.r - 8, w, 3);
      ctx.fillStyle = "#ff8f6b";
      ctx.fillRect(e.x - w / 2, e.y - e.r - 8, w * Math.max(0, e.hp / e.maxhp), 3);
    }

    // رصاص
    ctx.fillStyle = "#9fe8ff";
    for (var b = 0; b < S.bullets.length; b++) {
      var bl = S.bullets[b];
      ctx.beginPath(); ctx.arc(bl.x, bl.y, 3, 0, 6.2832); ctx.fill();
    }
    ctx.fillStyle = "#ffb3c1";
    for (var eb2 = 0; eb2 < S.ebullets.length; eb2++) {
      var ebl = S.ebullets[eb2];
      ctx.beginPath(); ctx.arc(ebl.x, ebl.y, 3.4, 0, 6.2832); ctx.fill();
    }

    // جزيئات
    for (var pi = 0; pi < S.parts.length; pi++) {
      var pt = S.parts[pi];
      var a = Math.max(0, pt.life / 14);
      if (pt.kind === "boom") {
        ctx.fillStyle = "rgba(255,190,90," + a + ")";
        ctx.beginPath(); ctx.arc(pt.x, pt.y, (1 - a) * 22 + 4, 0, 6.2832); ctx.fill();
      } else if (pt.kind === "muzzle") {
        ctx.fillStyle = "rgba(255,255,180," + a + ")";
        ctx.beginPath(); ctx.arc(pt.x, pt.y, 6, 0, 6.2832); ctx.fill();
      } else {
        ctx.fillStyle = "rgba(255,220,150," + a + ")";
        ctx.fillRect(pt.x - 1.5, pt.y - 1.5, 3, 3);
      }
    }

    // اللاعب
    var p = S.player;
    ctx.save();
    ctx.translate(p.x, p.y);
    ctx.fillStyle = p.flash > 0 ? "#ffffff" : hero.color;
    ctx.beginPath(); ctx.arc(0, 0, p.r, 0, 6.2832); ctx.fill();
    ctx.rotate(p.aim);
    ctx.fillStyle = "#e8f4ff";
    ctx.fillRect(6, -3, 14, 6);
    ctx.restore();
    // دائرة حول اللاعب
    ctx.strokeStyle = "rgba(255,255,255,0.18)";
    ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.arc(p.x, p.y, p.r + 4, 0, 6.2832); ctx.stroke();

    // عصي التحكم
    drawStick(S.stickL, "#37d67a");
    drawStick(S.stickR, "#ffc857");
    ctx.restore();
  }

  function drawStick(st, color) {
    if (!st) return;
    var dx = st.x - st.ox, dy = st.y - st.oy;
    var m = Math.hypot(dx, dy);
    var max = 46;
    if (m > max) { dx = dx / m * max; dy = dy / m * max; }
    ctx.strokeStyle = "rgba(255,255,255,0.16)";
    ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(st.ox, st.oy, max, 0, 6.2832); ctx.stroke();
    ctx.fillStyle = color;
    ctx.globalAlpha = 0.35;
    ctx.beginPath(); ctx.arc(st.ox + dx, st.oy + dy, 18, 0, 6.2832); ctx.fill();
    ctx.globalAlpha = 1;
  }

  /* ---------- الحلقة ---------- */
  function loop(ts) {
    if (!running) return;
    if (!lastTs) lastTs = ts;
    var dt = (ts - lastTs) / 16.667;
    lastTs = ts;
    if (dt > 2.5) dt = 2.5;
    update(dt);
    draw();
    if (Math.floor(S.t) % 6 === 0) updateHud();
    rafId = requestAnimationFrame(loop);
  }

  function sizeCanvas() {
    if (!canvas) return;
    canvas.width = W; canvas.height = H;
  }

  var api = {
    start: function (opts) {
      hero = opts.hero; onExit = opts.onExit;
      canvas = document.getElementById("shootcanvas");
      if (!canvas) return;
      ctx = canvas.getContext("2d");
      sizeCanvas();
      document.getElementById("sh-over").classList.add("hidden");
      newGame(hero);
      canvas.addEventListener("pointerdown", onDown);
      canvas.addEventListener("pointermove", onMove);
      canvas.addEventListener("pointerup", onUp);
      canvas.addEventListener("pointercancel", onUp);
      running = true; lastTs = 0;
      rafId = requestAnimationFrame(loop);
    },
    stop: function () {
      running = false;
      if (rafId) cancelAnimationFrame(rafId);
      rafId = 0;
      if (canvas) {
        canvas.removeEventListener("pointerdown", onDown);
        canvas.removeEventListener("pointermove", onMove);
        canvas.removeEventListener("pointerup", onUp);
        canvas.removeEventListener("pointercancel", onUp);
      }
      S = null;
    },
    state: function () { return S; }
  };

  window.Shooter = api;
})();
