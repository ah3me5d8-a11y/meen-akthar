/* ===== معركة — محرك قتال 2D على canvas ===== */
(function () {
  "use strict";

  var W = 400, H = 420, GROUND = 388, GRAV = 0.34;

  var ATTACKS = {
    punch:   { dur: 18, from: 4,  to: 9,  dmg: 6,  stun: 11, kb: 1.7, reach: 34, shake: 2 },
    kick:    { dur: 26, from: 8,  to: 15, dmg: 10, stun: 17, kb: 3.0, reach: 42, shake: 4 },
    special: { dur: 38, from: 12, to: 22, dmg: 17, stun: 27, kb: 6.4, reach: 50, shake: 8 }
  };

  var el = {}, ctx = null, canvas = null;
  var state = null, running = false, rafId = 0, lastTs = 0;
  var opts = null;
  var audio = null;

  /* ---------- صوت ---------- */
  function initAudio() {
    if (audio) return;
    try {
      var AC = window.AudioContext || window.webkitAudioContext;
      if (AC) audio = new AC();
    } catch (e) { audio = null; }
  }
  function tone(freq, dur, type, vol, slideTo) {
    if (!audio) return;
    if (audio.state === "suspended") audio.resume();
    var t = audio.currentTime;
    var o = audio.createOscillator(), g = audio.createGain();
    o.type = type || "square";
    o.frequency.setValueAtTime(freq, t);
    if (slideTo) o.frequency.exponentialRampToValueAtTime(Math.max(40, slideTo), t + dur);
    g.gain.setValueAtTime(vol || 0.09, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g); g.connect(audio.destination);
    o.start(t); o.stop(t + dur + 0.02);
  }
  function sfx(kind, strength) {
    if (!audio) return;
    var s = strength || 1;
    if (kind === "punch") { tone(180 * s, 0.08, "square", 0.10, 90); tone(420, 0.04, "triangle", 0.05, 200); }
    else if (kind === "kick") { tone(120, 0.13, "sawtooth", 0.11, 60); tone(300, 0.06, "square", 0.05, 140); }
    else if (kind === "special") { tone(90, 0.30, "sawtooth", 0.13, 45); tone(700, 0.12, "square", 0.07, 220); }
    else if (kind === "block") { tone(560, 0.05, "square", 0.05, 480); tone(240, 0.06, "triangle", 0.05, 200); }
    else if (kind === "jump") { tone(320, 0.07, "triangle", 0.04, 520); }
    else if (kind === "ko") { tone(420, 0.5, "sawtooth", 0.12, 70); }
    else if (kind === "round") { tone(520, 0.12, "triangle", 0.07, 700); }
  }

  /* ---------- مقاتل ---------- */
  function makeFighter(cfg, x, facing, side) {
    var spd = 1.35 + cfg.speed * 0.10;
    return {
      cfg: cfg, side: side, x: x, y: GROUND, vx: 0, vy: 0, facing: facing,
      hp: 100, meter: 0, onGround: true, state: "idle", t: 0,
      attack: null, attackHit: false, hitstun: 0, flash: 0, blocking: false,
      seed: Math.random() * 6.28, wins: 0, spd: spd,
      dmgMul: 0.72 + cfg.power * 0.045,
      defMul: 1 - (cfg.defense - 5) * 0.045
    };
  }

  function resetFighter(f, x, facing) {
    f.x = x; f.y = GROUND; f.vx = 0; f.vy = 0; f.facing = facing;
    f.hp = 100; f.meter = 0; f.onGround = true; f.state = "idle"; f.t = 0;
    f.attack = null; f.attackHit = false; f.hitstun = 0; f.flash = 0; f.blocking = false;
  }

  /* ---------- إدخال ---------- */
  function newInput() { return { left: false, right: false, up: false, punch: false, kick: false, block: false, special: false, pPunch: false, pKick: false, pSpecial: false, pJump: false }; }

  function bindPad(container, input, rotate) {
    container.innerHTML = "";
    var layout = [
      ["move", [["left", "◀"], ["right", "▶"]]],
      ["act", [["jump", "⤒"], ["punch", "👊"], ["kick", "🦵"], ["block", "🛡"], ["special", "★"]]]
    ];
    layout.forEach(function (group) {
      var g = document.createElement("div");
      g.className = "pad-group " + group[0];
      group[1].forEach(function (pair) {
        var b = document.createElement("button");
        b.className = "pad-btn " + pair[0];
        b.type = "button";
        b.textContent = pair[1];
        b.setAttribute("aria-label", pair[0]);
        var down = function (ev) {
          ev.preventDefault();
          initAudio();
          if (pair[0] === "punch") input.pPunch = true;
          if (pair[0] === "kick") input.pKick = true;
          if (pair[0] === "special") input.pSpecial = true;
          if (pair[0] === "jump") input.pJump = true;
          input[pair[0]] = true;
          b.classList.add("down");
        };
        var up = function (ev) {
          if (ev) ev.preventDefault();
          input[pair[0]] = false;
          b.classList.remove("down");
        };
        b.addEventListener("pointerdown", down);
        b.addEventListener("pointerup", up);
        b.addEventListener("pointercancel", up);
        b.addEventListener("pointerleave", up);
        g.appendChild(b);
      });
      container.appendChild(g);
    });
    if (rotate) container.classList.add("rotated");
  }

  /* ---------- تحديث ---------- */
  function startAttack(f, kind) {
    if (f.hitstun > 0 || f.attack) return;
    if (kind === "special" && f.meter < 100) return;
    if (kind === "special") f.meter = 0;
    f.attack = kind; f.t = 0; f.attackHit = false; f.state = kind; f.blocking = false;
    if (kind === "special") sfx("special");
  }

  function stepFighter(f, other, dt) {
    f.t += dt;
    if (f.flash > 0) f.flash -= dt;

    if (f.hitstun > 0) {
      f.hitstun -= dt;
      f.state = "hit";
      f.x += f.vx * dt;
      f.vx *= Math.pow(0.86, dt);
      if (f.hitstun <= 0 && f.hp > 0) { f.state = "idle"; f.vx = 0; }
      return;
    }

    if (f.attack) {
      var a = ATTACKS[f.attack];
      if (f.t >= a.dur) { f.attack = null; f.state = "idle"; }
    }

    var inp = f.input;
    var canAct = !f.attack;

    // حركة
    f.blocking = false;
    if (canAct && f.onGround) {
      if (inp.left && !inp.right) { f.vx = -f.spd; f.facing = -1; f.state = "walk"; }
      else if (inp.right && !inp.left) { f.vx = f.spd; f.facing = 1; f.state = "walk"; }
      else { f.vx *= Math.pow(0.7, dt); f.state = "idle"; }

      if (inp.block) { f.blocking = true; f.vx = 0; f.state = "block"; }
    } else if (f.onGround && !f.attack) {
      f.vx *= Math.pow(0.8, dt);
    }

    if (inp.pJump && f.onGround && canAct) {
      f.vy = -6.3; f.onGround = false; f.state = "jump"; sfx("jump");
    }
    if (inp.pPunch && canAct) startAttack(f, "punch");
    if (inp.pKick && canAct) startAttack(f, "kick");
    if (inp.pSpecial && canAct) startAttack(f, "special");
    inp.pPunch = inp.pKick = inp.pSpecial = inp.pJump = false;

    // جاذبية
    if (!f.onGround) {
      f.vy += GRAV * dt;
      f.y += f.vy * dt;
      if (f.y >= GROUND) { f.y = GROUND; f.vy = 0; f.onGround = true; if (!f.attack) f.state = "idle"; }
      else if (!f.attack) f.state = "jump";
    }

    f.x += f.vx * dt;
    f.x = Math.max(22, Math.min(W - 22, f.x));

    // بيتلف ناحية الخصم أوتوماتيك
    if (!f.attack && f.hitstun <= 0) f.facing = other.x >= f.x ? 1 : -1;

    // التقاء الأجسام
    var d = other.x - f.x;
    if (Math.abs(d) < 34 && f.onGround && other.onGround) {
      var push = (34 - Math.abs(d)) * 0.5 * (d > 0 ? -1 : 1);
      f.x += push * 0.6 * dt;
      other.x -= push * 0.6 * dt;
    }

    // اللكمة توصل
    if (f.attack && !f.attackHit) {
      var at = ATTACKS[f.attack];
      if (f.t >= at.from && f.t <= at.to) {
        var reach = at.reach;
        var ax = f.x + f.facing * (reach * 0.65);
        var hit = Math.abs(other.x - ax) < reach * 0.62 && Math.abs(other.y - f.y) < 60;
        if (hit) { applyHit(f, other, f.attack); f.attackHit = true; }
      }
    }
  }

  function applyHit(att, def, kind) {
    var a = ATTACKS[kind];
    var dmg = a.dmg * att.dmgMul * def.defMul;
    var blocked = def.blocking && def.facing === -att.facing;
    if (blocked) {
      dmg *= 0.18;
      def.hp -= dmg;
      def.vx = att.facing * a.kb * 0.35;
      att.meter = Math.min(100, att.meter + 4);
      sfx("block");
      state.shake = Math.max(state.shake, 1.5);
    } else {
      def.hp -= dmg;
      def.hitstun = a.stun;
      def.state = "hit";
      def.flash = 6;
      def.vx = att.facing * a.kb;
      def.attack = null;
      att.meter = Math.min(100, att.meter + (kind === "special" ? 0 : 9));
      def.meter = Math.min(100, def.meter + 5);
      state.shake = Math.max(state.shake, a.shake);
      state.hitStop = Math.max(state.hitStop, kind === "special" ? 7 : 3);
      sfx(kind === "punch" ? "punch" : kind === "kick" ? "kick" : "special", 0.9 + Math.random() * 0.3);
      state.hits = (state.hits || 0) + 1;
      if (def.hp < 0) def.hp = 0;
    }
    if (def.hp <= 0) {
      def.hp = 0; def.state = "ko"; def.hitstun = 9999; def.vy = -4; def.vx = att.facing * 4;
      sfx("ko");
      endRound(att);
    }
  }

  /* ---------- الكمبيوتر ---------- */
  function aiThink(me, foe, dt) {
    var inp = me.input;
    me.aiT = (me.aiT || 0) - dt;
    me.aiBlock = me.aiBlock || 0;
    var dist = Math.abs(foe.x - me.x);
    var toward = foe.x > me.x ? 1 : -1;

    inp.left = inp.right = false;
    if (me.aiBlock > 0) { me.aiBlock -= dt; inp.block = true; return; }

    // يدافع لو الخصم بيهجم وجنبه
    if (foe.attack && dist < 70 && Math.random() < 0.09 * dt) { me.aiBlock = 14 + Math.random() * 10; inp.block = true; return; }

    if (dist > 96) {
      if (toward > 0) inp.right = true; else inp.left = true;
      if (Math.random() < 0.004 * dt) inp.pJump = true;
    } else if (dist > 58) {
      if (Math.random() < 0.5) { if (toward > 0) inp.right = true; else inp.left = true; }
      if (me.aiT <= 0) {
        me.aiT = 16 + Math.random() * 26;
        if (Math.random() < 0.5) inp.pKick = true; else inp.pPunch = true;
      }
    } else {
      if (me.aiT <= 0) {
        me.aiT = 12 + Math.random() * 22;
        var r = Math.random();
        if (me.meter >= 100 && r < 0.5) inp.pSpecial = true;
        else if (r < 0.45) inp.pPunch = true;
        else if (r < 0.8) inp.pKick = true;
        else inp.block = true;
      }
      if (Math.random() < 0.006 * dt) inp.pJump = true;
    }
    if (me.meter >= 100 && dist < 70 && Math.random() < 0.02 * dt) inp.pSpecial = true;
  }

  /* ---------- الجولات ---------- */
  function endRound(winner) {
    if (state.phase !== "fight") return;
    state.phase = "roundEnd";
    state.roundEndT = 0;
    state.roundWinner = winner;
    if (winner) winner.wins++;
    var p1 = state.p1, p2 = state.p2;
    var winnerName = winner ? winner.cfg.name : "تعادل";
    banner(winner ? ("الجولة لـ " + winnerName) : "الجولة خلصت تعادل");
    updatePips();
    if (p1.wins >= 2 || p2.wins >= 2) {
      state.matchOver = true;
    }
  }

  function nextRound() {
    var s = state;
    s.round++;
    s.timer = 60;
    s.hits = 0;
    resetFighter(s.p1, 120, 1);
    resetFighter(s.p2, W - 120, -1);
    s.phase = "fight";
    banner("الجولة " + toAr(s.round));
    sfx("round");
  }

  function toAr(n) {
    return String(n).replace(/[0-9]/g, function (d) { return "٠١٢٣٤٥٦٧٨٩"[+d]; });
  }

  /* ---------- رسم ---------- */
  function limb(x1, y1, x2, y2, color, w) {
    ctx.strokeStyle = color; ctx.lineWidth = w; ctx.lineCap = "round";
    ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke();
  }

  function drawFighter(f) {
    var col = f.flash > 0 ? "#ffffff" : f.cfg.color;
    var dark = f.flash > 0 ? "#ffffff" : shade(f.cfg.color, -0.42);
    var t = state.t;
    var bob = 0, lean = 0, crouch = 0;

    // ظل
    ctx.fillStyle = "rgba(0,0,0,0.42)";
    ctx.beginPath();
    ctx.ellipse(f.x, GROUND + 2, 22, 6, 0, 0, 6.2832);
    ctx.fill();

    ctx.save();
    ctx.translate(f.x, f.y);

    if (f.state === "ko") {
      ctx.translate(0, -6);
      ctx.rotate(f.facing > 0 ? -1.35 : 1.35);
    }
    ctx.scale(f.facing, 1);

    var s = f.state;
    if (s === "idle") bob = Math.sin(t * 0.11 + f.seed) * 1.6;
    if (s === "block") crouch = 4;
    if (s === "hit") lean = -6;
    if (s === "walk") bob = Math.sin(t * 0.35 + f.seed) * 1.2;

    // رجلين
    var swing = s === "walk" ? Math.sin(t * 0.35 + f.seed) * 9 : 0;
    if (s === "jump") {
      limb(-4, -30 + crouch, -6, -12, dark, 7);
      limb(5, -30 + crouch, 11, -16, dark, 7);
    } else if (s === "kick" && f.attack) {
      var kp = Math.min(1, f.t / 10);
      limb(-3, -30 + crouch, -8, 0, dark, 7);
      limb(4, -30 + crouch, 4 + 28 * kp, -30 - 16 * kp, col, 7);
    } else if (s === "ko") {
      limb(-4, -30, -16, -2, dark, 7);
      limb(4, -30, 16, -6, dark, 7);
    } else {
      limb(-4, -30 + crouch, -6 + swing, 0, dark, 7);
      limb(4, -30 + crouch, 6 - swing, 0, col, 7);
    }

    // جسم
    ctx.fillStyle = col;
    ctx.beginPath();
    var bx = lean * 0.4;
    if (ctx.roundRect) {
      ctx.roundRect(bx - 9, -64 + crouch + bob, 18, 36, 7);
    } else {
      ctx.rect(bx - 9, -64 + crouch + bob, 18, 36);
    }
    ctx.fill();

    // راس
    ctx.fillStyle = col;
    ctx.beginPath();
    ctx.arc(bx + 1, -74 + crouch + bob, 10, 0, 6.2832);
    ctx.fill();
    // عين
    ctx.fillStyle = "#0b0f14";
    ctx.beginPath();
    ctx.arc(bx + 5, -76 + crouch + bob, 2.2, 0, 6.2832);
    ctx.fill();
    // شرطة الحزام
    ctx.fillStyle = dark;
    ctx.fillRect(bx - 9, -38 + crouch + bob, 18, 4);

    // دراعات
    var sy = -58 + crouch + bob;
    if (s === "punch" && f.attack) {
      var pp = Math.min(1, f.t / 8);
      limb(bx, sy, bx + 10 + 24 * pp, sy + 2, col, 6);
      ctx.fillStyle = col;
      ctx.beginPath(); ctx.arc(bx + 12 + 24 * pp, sy + 2, 6, 0, 6.2832); ctx.fill();
      limb(bx - 2, sy, bx - 10, sy + 12, dark, 6);
    } else if (s === "special" && f.attack) {
      var sp = Math.min(1, f.t / 14);
      limb(bx, sy, bx + 8 + 26 * sp, sy - 4, col, 6);
      limb(bx - 2, sy, bx - 8, sy + 10, dark, 6);
      if (sp > 0.5) {
        ctx.strokeStyle = "rgba(255,255,255,0.75)";
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(bx + 34, sy - 4, 10 + Math.sin(state.t * 0.5) * 3, 0, 6.2832);
        ctx.stroke();
      }
    } else if (s === "block") {
      limb(bx, sy, bx + 12, sy - 8, col, 6);
      limb(bx - 2, sy + 6, bx + 11, sy - 2, dark, 6);
    } else if (s === "hit") {
      limb(bx, sy, bx - 4, sy + 14, col, 6);
      limb(bx - 2, sy, bx - 14, sy + 6, dark, 6);
    } else {
      limb(bx, sy, bx + 11, sy + 16, col, 6);
      limb(bx - 2, sy, bx - 10, sy + 14, dark, 6);
    }

    // هالة الضربة الخاصة
    if (f.state === "special" && f.attack && f.t < 12) {
      ctx.strokeStyle = "rgba(255,255,255,0.5)";
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(0, -50, 30 + f.t * 2, 0, 6.2832);
      ctx.stroke();
    }

    ctx.restore();
  }

  function shade(hex, amt) {
    var n = parseInt(hex.slice(1), 16);
    var r = (n >> 16) & 255, g = (n >> 8) & 255, b = n & 255;
    r = Math.max(0, Math.min(255, Math.round(r + r * amt)));
    g = Math.max(0, Math.min(255, Math.round(g + g * amt)));
    b = Math.max(0, Math.min(255, Math.round(b + b * amt)));
    return "rgb(" + r + "," + g + "," + b + ")";
  }

  function drawBackground() {
    var g = ctx.createLinearGradient(0, 0, 0, H);
    g.addColorStop(0, "#101826");
    g.addColorStop(0.62, "#1a2434");
    g.addColorStop(1, "#0c121b");
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, W, H);

    // قمر
    ctx.fillStyle = "rgba(255,255,255,0.07)";
    ctx.beginPath(); ctx.arc(318, 74, 30, 0, 6.2832); ctx.fill();

    // عمارات
    ctx.fillStyle = "rgba(255,255,255,0.045)";
    var buildings = [[6, 120, 44], [58, 96, 38], [104, 134, 52], [164, 108, 40], [212, 128, 46], [266, 100, 38], [312, 126, 44], [364, 112, 36]];
    for (var i = 0; i < buildings.length; i++) {
      var b = buildings[i];
      ctx.fillRect(b[0], GROUND - b[1], b[2], b[1]);
    }

    // أرضية
    ctx.fillStyle = "#0a0f16";
    ctx.fillRect(0, GROUND, W, H - GROUND);
    ctx.strokeStyle = "rgba(120,180,255,0.18)";
    ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(0, GROUND); ctx.lineTo(W, GROUND); ctx.stroke();

    // شبكة بسيطة
    ctx.strokeStyle = "rgba(120,180,255,0.07)";
    ctx.lineWidth = 1;
    for (var x = 20; x < W; x += 40) {
      ctx.beginPath(); ctx.moveTo(x, GROUND + 4); ctx.lineTo(x - 10, H); ctx.stroke();
    }
  }

  function render() {
    ctx.save();
    if (state.shake > 0.2) {
      ctx.translate((Math.random() - 0.5) * state.shake, (Math.random() - 0.5) * state.shake);
    }
    drawBackground();
    drawFighter(state.p2);
    drawFighter(state.p1);
    ctx.restore();
  }

  /* ---------- HUD ---------- */
  function updateHud() {
    var p1 = state.p1, p2 = state.p2;
    el.p1hp.style.width = Math.max(0, p1.hp) + "%";
    el.p2hp.style.width = Math.max(0, p2.hp) + "%";
    el.p1meter.style.width = p1.meter + "%";
    el.p2meter.style.width = p2.meter + "%";
    el.timer.textContent = toAr(Math.max(0, Math.ceil(state.timer)));
    el.p1meter.classList.toggle("full", p1.meter >= 100);
    el.p2meter.classList.toggle("full", p2.meter >= 100);
  }

  function updatePips() {
    var p1 = state.p1, p2 = state.p2;
    el.pips.innerHTML = "";
    var row = document.createElement("div");
    row.className = "pip-row";
    for (var i = 0; i < 2; i++) {
      var d = document.createElement("i");
      if (i < p1.wins) d.className = "won";
      row.appendChild(d);
    }
    var mid = document.createElement("span");
    mid.textContent = "الجولة " + toAr(state.round);
    mid.className = "round-label";
    var row2 = document.createElement("div");
    row2.className = "pip-row";
    for (var j = 0; j < 2; j++) {
      var e = document.createElement("i");
      if (j < p2.wins) e.className = "won";
      row2.appendChild(e);
    }
    el.pips.appendChild(row); el.pips.appendChild(mid); el.pips.appendChild(row2);
  }

  function banner(text) {
    el.banner.textContent = text;
    el.banner.classList.add("show");
    state.bannerT = 70;
  }

  /* ---------- الحلقة ---------- */
  function update(dt) {
    var s = state;
    if (s.bannerT > 0) {
      s.bannerT -= dt;
      if (s.bannerT <= 0) el.banner.classList.remove("show");
    }
    if (s.shake > 0) s.shake = Math.max(0, s.shake - 0.35 * dt);

    if (s.phase === "intro") {
      s.introT -= dt;
      if (s.introT <= 0) { s.phase = "fight"; }
      updateHud();
      return;
    }

    if (s.phase === "fight") {
      if (s.hitStop > 0) { s.hitStop -= dt; updateHud(); return; }
      s.timer -= dt / 60;
      if (s.timer <= 0) {
        s.timer = 0;
        var w = s.p1.hp === s.p2.hp ? null : (s.p1.hp > s.p2.hp ? s.p1 : s.p2);
        endRound(w);
      }
      if (s.mode === "ai") aiThink(s.p2, s.p1, dt);
      stepFighter(s.p1, s.p2, dt);
      stepFighter(s.p2, s.p1, dt);
      updateHud();
      return;
    }

    if (s.phase === "roundEnd") {
      s.roundEndT += dt;
      // تكملة فيزياء بسيطة
      stepFighter(s.p1, s.p2, dt * 0.6);
      stepFighter(s.p2, s.p1, dt * 0.6);
      if (s.roundEndT > 95) {
        if (s.matchOver) {
          s.phase = "over";
          var winner = s.p1.wins > s.p2.wins ? s.p1 : s.p2;
          banner("ك.أو!");
          setTimeout(function () { if (opts && opts.onEnd) opts.onEnd(winner, s.p1.wins, s.p2.wins); }, 900);
        } else {
          nextRound();
        }
      }
      updateHud();
    }
  }

  function loop(ts) {
    if (!running) return;
    if (!lastTs) lastTs = ts;
    var dt = (ts - lastTs) / 16.667;
    lastTs = ts;
    if (dt > 2.5) dt = 2.5;
    state.t += dt;
    update(dt);
    render();
    rafId = requestAnimationFrame(loop);
  }

  /* ---------- API ---------- */
  var api = {
    start: function (options) {
      opts = options;
      canvas = document.getElementById("arena");
      if (!canvas) return;
      canvas.width = W; canvas.height = H;
      ctx = canvas.getContext("2d");
      el.p1hp = document.getElementById("p1-hp");
      el.p2hp = document.getElementById("p2-hp");
      el.p1meter = document.getElementById("p1-meter");
      el.p2meter = document.getElementById("p2-meter");
      el.timer = document.getElementById("fight-timer");
      el.pips = document.getElementById("round-pips");
      el.banner = document.getElementById("fight-banner");
      document.getElementById("p1-name").textContent = options.p1.name;
      document.getElementById("p2-name").textContent = options.p2.name;

      var p1 = makeFighter(options.p1, 120, 1, 1);
      var p2 = makeFighter(options.p2, W - 120, -1, 2);
      p1.input = newInput(); p2.input = newInput();
      state = { p1: p1, p2: p2, mode: options.mode, round: 1, timer: 60, phase: "intro", introT: 70, shake: 0, hitStop: 0, bannerT: 0, hits: 0, roundEndT: 0, t: 0 };

      var pad1 = document.getElementById("pads-p1");
      var pad2 = document.getElementById("pads-p2");
      bindPad(pad1, p1.input, false);
      if (options.mode === "two") { pad2.classList.remove("hidden"); bindPad(pad2, p2.input, true); }
      else { pad2.classList.add("hidden"); pad2.innerHTML = ""; }

      window.__F = state;
      updatePips();
      updateHud();
      banner("الجولة ١");
      initAudio();
      running = true;
      lastTs = 0;
      rafId = requestAnimationFrame(loop);
    },
    stop: function () {
      running = false;
      if (rafId) cancelAnimationFrame(rafId);
      rafId = 0;
      window.__F = null;
      state = null;
    }
  };

  window.Fight = api;
})();
