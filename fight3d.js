/* ===== معركة 3D — نفس قواعد القتال برسم Three.js ===== */
(function () {
  "use strict";

  var W = 400, H = 420, GROUND = 388, GRAV = 0.34;
  var S = 0.40; // مقياس التحويل من إحداثيات اللعبة لوحدات المشهد

  var ATTACKS = {
    punch:   { dur: 18, from: 4,  to: 9,  dmg: 6,  stun: 11, kb: 1.7, reach: 34, shake: 2 },
    kick:    { dur: 26, from: 8,  to: 15, dmg: 10, stun: 17, kb: 3.0, reach: 42, shake: 4 },
    special: { dur: 38, from: 12, to: 22, dmg: 17, stun: 27, kb: 6.4, reach: 50, shake: 8 }
  };

  var el = {}, renderer = null, scene = null, camera = null, canvas = null;
  var state = null, running = false, rafId = 0, lastTs = 0, opts = null, audio = null;
  var meshes = { p1: null, p2: null };
  var frames = 0, fpsT = 0, fps = 0;

  /* ---------- صوت (زي 2D) ---------- */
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
    var t = audio.currentTime, o = audio.createOscillator(), g = audio.createGain();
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
    return {
      cfg: cfg, side: side, x: x, y: GROUND, vx: 0, vy: 0, facing: facing,
      hp: 100, meter: 0, onGround: true, state: "idle", t: 0,
      attack: null, attackHit: false, hitstun: 0, flash: 0, blocking: false,
      seed: Math.random() * 6.28, wins: 0, spd: 1.35 + cfg.speed * 0.10,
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
        var up = function (ev) { if (ev) ev.preventDefault(); input[pair[0]] = false; b.classList.remove("down"); };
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

  /* ---------- منطق القتال ---------- */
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

    var inp = f.input, canAct = !f.attack;
    f.blocking = false;
    if (canAct && f.onGround) {
      if (inp.left && !inp.right) { f.vx = -f.spd; f.facing = -1; f.state = "walk"; }
      else if (inp.right && !inp.left) { f.vx = f.spd; f.facing = 1; f.state = "walk"; }
      else { f.vx *= Math.pow(0.7, dt); f.state = "idle"; }
      if (inp.block) { f.blocking = true; f.vx = 0; f.state = "block"; }
    } else if (f.onGround && !f.attack) {
      f.vx *= Math.pow(0.8, dt);
    }

    if (inp.pJump && f.onGround && canAct) { f.vy = -6.3; f.onGround = false; f.state = "jump"; sfx("jump"); }
    if (inp.pPunch && canAct) startAttack(f, "punch");
    if (inp.pKick && canAct) startAttack(f, "kick");
    if (inp.pSpecial && canAct) startAttack(f, "special");
    inp.pPunch = inp.pKick = inp.pSpecial = inp.pJump = false;

    if (!f.onGround) {
      f.vy += GRAV * dt;
      f.y += f.vy * dt;
      if (f.y >= GROUND) { f.y = GROUND; f.vy = 0; f.onGround = true; if (!f.attack) f.state = "idle"; }
      else if (!f.attack) f.state = "jump";
    }

    f.x += f.vx * dt;
    f.x = Math.max(22, Math.min(W - 22, f.x));
    if (!f.attack && f.hitstun <= 0) f.facing = other.x >= f.x ? 1 : -1;

    var d = other.x - f.x;
    if (Math.abs(d) < 34 && f.onGround && other.onGround) {
      var push = (34 - Math.abs(d)) * 0.5 * (d > 0 ? -1 : 1);
      f.x += push * 0.6 * dt;
      other.x -= push * 0.6 * dt;
    }

    if (f.attack && !f.attackHit) {
      var at = ATTACKS[f.attack];
      if (f.t >= at.from && f.t <= at.to) {
        var ax = f.x + f.facing * (at.reach * 0.65);
        if (Math.abs(other.x - ax) < at.reach * 0.62 && Math.abs(other.y - f.y) < 60) {
          applyHit(f, other, f.attack);
          f.attackHit = true;
        }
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
      sfx(kind, 0.9 + Math.random() * 0.3);
      if (def.hp < 0) def.hp = 0;
    }
    if (def.hp <= 0) {
      def.hp = 0; def.state = "ko"; def.hitstun = 9999; def.vy = -4; def.vx = att.facing * 4;
      sfx("ko");
      endRound(att);
    }
  }

  function aiThink(me, foe, dt) {
    var inp = me.input;
    me.aiT = (me.aiT || 0) - dt;
    me.aiBlock = me.aiBlock || 0;
    var dist = Math.abs(foe.x - me.x);
    var toward = foe.x > me.x ? 1 : -1;
    inp.left = inp.right = false;
    if (me.aiBlock > 0) { me.aiBlock -= dt; inp.block = true; return; }
    if (foe.attack && dist < 70 && Math.random() < 0.09 * dt) { me.aiBlock = 14 + Math.random() * 10; inp.block = true; return; }

    if (dist > 54) {
      if (toward > 0) inp.right = true; else inp.left = true;
      if (Math.random() < 0.004 * dt) inp.pJump = true;
    } else if (dist > 44) {
      if (me.aiT <= 0) { me.aiT = 14 + Math.random() * 18; if (Math.random() < 0.6) inp.pKick = true; }
      else { if (toward > 0) inp.right = true; else inp.left = true; }
    } else {
      if (me.aiT <= 0) {
        me.aiT = 12 + Math.random() * 20;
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

  function toAr(n) { return String(n).replace(/[0-9]/g, function (d) { return "٠١٢٣٤٥٦٧٨٩"[+d]; }); }

  function endRound(winner) {
    if (state.phase !== "fight") return;
    state.phase = "roundEnd";
    state.roundEndT = 0;
    state.roundWinner = winner;
    if (winner) winner.wins++;
    banner(winner ? ("الجولة لـ " + winner.cfg.name) : "الجولة خلصت تعادل");
    updatePips();
    if (state.p1.wins >= 2 || state.p2.wins >= 2) state.matchOver = true;
  }

  function nextRound() {
    var s = state;
    s.round++;
    s.timer = 60;
    resetFighter(s.p1, 120, 1);
    resetFighter(s.p2, W - 120, -1);
    s.phase = "fight";
    banner("الجولة " + toAr(s.round));
    sfx("round");
  }

  /* ---------- مشهد 3D ---------- */
  var T = null; // THREE
  var world = {};

  function shade(hex, amt) {
    var n = parseInt(hex.slice(1), 16);
    var r = (n >> 16) & 255, g = (n >> 8) & 255, b = n & 255;
    r = Math.max(0, Math.min(255, Math.round(r + r * amt)));
    g = Math.max(0, Math.min(255, Math.round(g + g * amt)));
    b = Math.max(0, Math.min(255, Math.round(b + b * amt)));
    return (r << 16) | (g << 8) | b;
  }

  function buildScene() {
    scene = new T.Scene();
    scene.background = new T.Color(0x0b0f14);
    scene.fog = new T.Fog(0x0b0f14, 190, 420);

    camera = new T.PerspectiveCamera(46, 1, 1, 900);
    camera.position.set(0, 34, 115);
    camera.lookAt(0, 22, 0);

    // إضاءة: واحدة اتجاهية + محيط خفيف
    var dir = new T.DirectionalLight(0xffffff, 0.95);
    dir.position.set(70, 130, 90);
    scene.add(dir);
    scene.add(new T.AmbientLight(0x93a7bd, 0.62));

    // أرضية
    var floor = new T.Mesh(new T.PlaneGeometry(420, 320), new T.MeshLambertMaterial({ color: 0x111a24 }));
    floor.rotation.x = -Math.PI / 2;
    scene.add(floor);

    var grid = new T.GridHelper(420, 28, 0x2b4a63, 0x1a2b3a);
    grid.position.y = 0.4;
    scene.add(grid);

    // بلوكات للعمق
    var blocks = [
      [-70, -55, 26, 20, 26], [-30, -70, 34, 46, 22], [12, -60, 22, 30, 24],
      [52, -75, 40, 54, 26], [92, -58, 24, 26, 24], [-110, -80, 30, 40, 26]
    ];
    for (var i = 0; i < blocks.length; i++) {
      var b = blocks[i];
      var m = new T.Mesh(new T.BoxGeometry(b[2], b[3], b[4]), new T.MeshLambertMaterial({ color: i % 2 ? 0x16212c : 0x1a2632 }));
      m.position.set(b[0], b[3] / 2, b[1]);
      scene.add(m);
    }

    // حيطة خلفية
    var wall = new T.Mesh(new T.PlaneGeometry(420, 160), new T.MeshLambertMaterial({ color: 0x0e1620 }));
    wall.position.set(0, 80, -130);
    scene.add(wall);
  }

  function buildFighterMesh(cfg) {
    var g = new T.Group();
    var mat = new T.MeshLambertMaterial({ color: shade(cfg.color, 0) });
    var darkMat = new T.MeshLambertMaterial({ color: shade(cfg.color, -0.35) });

    var torso = new T.Mesh(new T.BoxGeometry(8, 14, 5), mat);
    torso.position.y = 20;
    g.add(torso);

    var head = new T.Mesh(new T.SphereGeometry(4.2, 10, 8), mat);
    head.position.y = 30;
    g.add(head);

    var nose = new T.Mesh(new T.BoxGeometry(2.4, 1.8, 1.8), darkMat);
    nose.position.set(4.2, 30.5, 0);
    g.add(nose);

    function limb(w, h, d, px, py, pz, m) {
      var pivot = new T.Group();
      pivot.position.set(px, py, pz);
      var mesh = new T.Mesh(new T.BoxGeometry(w, h, d), m);
      mesh.position.y = -h / 2;
      pivot.add(mesh);
      g.add(pivot);
      return pivot;
    }
    var armL = limb(2.6, 11, 2.6, 0, 26, -3.6, mat);
    var armR = limb(2.6, 11, 2.6, 0, 26, 3.6, mat);
    var legL = limb(3, 12, 3, 0, 13, -2.4, darkMat);
    var legR = limb(3, 12, 3, 0, 13, 2.4, darkMat);

    g.userData = { torso: torso, head: head, armL: armL, armR: armR, legL: legL, legR: legR, mats: [mat, darkMat], base: cfg.color };
    return g;
  }

  function poseFighter(f, mesh, dt) {
    var t = state.t;
    var p = Math.min(1, f.attack ? f.t / ATTACKS[f.attack].dur : 0);
    var swing = f.state === "walk" ? Math.sin(t * 0.35 + f.seed) * 0.55 : 0;
    var bob = f.state === "idle" ? Math.sin(t * 0.11 + f.seed) * 0.8 : 0;

    mesh.position.set((f.x - W / 2) * S, (GROUND - f.y) * S + bob, 0);
    mesh.rotation.y = f.facing > 0 ? 0 : Math.PI;
    mesh.rotation.z = 0;

    var u = mesh.userData;
    u.armL.rotation.set(0, 0, 0.25);
    u.armR.rotation.set(0, 0, -0.25);
    u.legL.rotation.set(0, 0, 0);
    u.legR.rotation.set(0, 0, 0);

    if (f.state === "walk") {
      u.legL.rotation.x = swing; u.legR.rotation.x = -swing;
      u.armL.rotation.x = -swing * 0.7; u.armR.rotation.x = swing * 0.7;
    } else if (f.state === "jump") {
      u.legL.rotation.x = -0.5; u.legR.rotation.x = 0.3;
      u.armL.rotation.z = 0.9; u.armR.rotation.z = -0.9;
    } else if (f.state === "block") {
      u.armL.rotation.z = 1.35; u.armR.rotation.z = 1.1;
      u.armL.rotation.x = -0.5; u.armR.rotation.x = -0.5;
      u.legL.rotation.x = 0.12; u.legR.rotation.x = -0.12;
    } else if (f.state === "hit") {
      mesh.rotation.z = 0.18 * (f.facing > 0 ? -1 : 1);
      u.armL.rotation.z = 0.8; u.armR.rotation.z = -0.5;
    } else if (f.state === "ko") {
      mesh.rotation.z = 1.25 * (f.facing > 0 ? 1 : -1);
      mesh.position.y = 6;
      u.armL.rotation.z = 1.1; u.armR.rotation.z = -1.1;
    } else if (f.state === "punch" && f.attack) {
      var ext = p < 0.35 ? p / 0.35 : 1;
      u.armR.rotation.z = -1.5 * ext;
      u.armR.rotation.x = 0.1;
      u.torso.rotation.y = -0.25 * ext;
    } else if (f.state === "kick" && f.attack) {
      var kx = p < 0.4 ? p / 0.4 : 1;
      u.legR.rotation.z = 1.35 * kx;
      u.legR.rotation.x = -0.15;
      mesh.position.y += 1.5 * kx;
      u.armL.rotation.z = 0.7;
    } else if (f.state === "special" && f.attack) {
      var sp = Math.min(1, p / 0.5);
      u.armR.rotation.z = -1.6 * sp;
      u.armL.rotation.z = 0.9 * sp;
      u.torso.rotation.y = -0.35 * sp;
      mesh.position.x += (Math.sin(state.t * 0.6) * 0.4) * sp;
    } else {
      u.torso.rotation.y = 0;
    }

    if (f.state !== "punch" && f.state !== "special") u.torso.rotation.y = 0;

    // وميض عند الإصابة
    var flashOn = f.flash > 0;
    for (var i = 0; i < u.mats.length; i++) {
      if (flashOn) u.mats[i].color.setHex(0xffffff);
      else u.mats[i].color.setHex(i === 0 ? shade(f.cfg.color, 0) : shade(f.cfg.color, -0.35));
    }
  }

  function render3d() {
    if (!renderer || !state) return;
    poseFighter(state.p1, meshes.p1);
    poseFighter(state.p2, meshes.p2);

    var mid = ((state.p1.x + state.p2.x) / 2 - W / 2) * S;
    var gap = Math.abs(state.p1.x - state.p2.x) * S;
    var shakeX = state.shake > 0.2 ? (Math.random() - 0.5) * state.shake * 0.8 : 0;
    var shakeY = state.shake > 0.2 ? (Math.random() - 0.5) * state.shake * 0.8 : 0;
    var targetZ = 112 + gap * 0.95;
    camera.position.x += (mid * 0.55 + shakeX - camera.position.x) * 0.08;
    camera.position.y = 34 + shakeY;
    camera.position.z += (targetZ - camera.position.z) * 0.06;
    camera.lookAt(camera.position.x * 0.7, 21, 0);

    renderer.render(scene, camera);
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
    for (var i = 0; i < 2; i++) { var d = document.createElement("i"); if (i < p1.wins) d.className = "won"; row.appendChild(d); }
    var mid = document.createElement("span");
    mid.textContent = "الجولة " + toAr(state.round);
    mid.className = "round-label";
    var row2 = document.createElement("div");
    row2.className = "pip-row";
    for (var j = 0; j < 2; j++) { var e = document.createElement("i"); if (j < p2.wins) e.className = "won"; row2.appendChild(e); }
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
    if (s.bannerT > 0) { s.bannerT -= dt; if (s.bannerT <= 0) el.banner.classList.remove("show"); }
    if (s.shake > 0) s.shake = Math.max(0, s.shake - 0.35 * dt);

    if (s.phase === "intro") {
      s.introT -= dt;
      if (s.introT <= 0) s.phase = "fight";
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
      stepFighter(s.p1, s.p2, dt * 0.6);
      stepFighter(s.p2, s.p1, dt * 0.6);
      if (s.roundEndT > 95) {
        if (s.matchOver) {
          s.phase = "over";
          var winner = s.p1.wins > s.p2.wins ? s.p1 : s.p2;
          banner("ك.أو!");
          setTimeout(function () { if (opts && opts.onEnd) opts.onEnd(winner, s.p1.wins, s.p2.wins); }, 900);
        } else nextRound();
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
    render3d();
    frames++;
    fpsT += dt;
    if (fpsT > 60) { fps = Math.round(frames / (fpsT / 60)); frames = 0; fpsT = 0; if (window.__F3) window.__F3.fps = fps; }
    rafId = requestAnimationFrame(loop);
  }

  function sizeRenderer() {
    if (!renderer || !canvas) return;
    var w = canvas.clientWidth || 396, h = canvas.clientHeight || 416;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
  }

  var api = {
    start: function (options) {
      opts = options;
      T = window.THREE;
      if (!T) { if (window.Fight) window.Fight.start(options); return; }
      canvas = document.getElementById("arena3d");
      if (!canvas) return;
      el.p1hp = document.getElementById("p1-hp");
      el.p2hp = document.getElementById("p2-hp");
      el.p1meter = document.getElementById("p1-meter");
      el.p2meter = document.getElementById("p2-meter");
      el.timer = document.getElementById("fight-timer");
      el.pips = document.getElementById("round-pips");
      el.banner = document.getElementById("fight-banner");
      document.getElementById("p1-name").textContent = options.p1.name;
      document.getElementById("p2-name").textContent = options.p2.name;

      renderer = new T.WebGLRenderer({ canvas: canvas, antialias: false, alpha: false, powerPreference: "high-performance" });
      renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.75));
      buildScene();
      meshes.p1 = buildFighterMesh(options.p1);
      meshes.p2 = buildFighterMesh(options.p2);
      scene.add(meshes.p1);
      scene.add(meshes.p2);
      sizeRenderer();

      var p1 = makeFighter(options.p1, 120, 1, 1);
      var p2 = makeFighter(options.p2, W - 120, -1, 2);
      p1.input = newInput(); p2.input = newInput();
      state = { p1: p1, p2: p2, mode: options.mode, round: 1, timer: 60, phase: "intro", introT: 70, shake: 0, hitStop: 0, bannerT: 0, roundEndT: 0, t: 0 };
      window.__F = state;
      window.__F3 = { fps: 0, getState: function () { return state; } };

      var pad1 = document.getElementById("pads-p1");
      var pad2 = document.getElementById("pads-p2");
      bindPad(pad1, p1.input, false);
      if (options.mode === "two") { pad2.classList.remove("hidden"); bindPad(pad2, p2.input, true); }
      else { pad2.classList.add("hidden"); pad2.innerHTML = ""; }

      updatePips(); updateHud();
      banner("الجولة ١");
      initAudio();
      running = true; lastTs = 0; frames = 0; fpsT = 0;
      rafId = requestAnimationFrame(loop);
      window.addEventListener("resize", sizeRenderer);
    },
    stop: function () {
      running = false;
      if (rafId) cancelAnimationFrame(rafId);
      rafId = 0;
      window.removeEventListener("resize", sizeRenderer);
      if (renderer) { renderer.dispose(); renderer = null; }
      if (scene) {
        scene.traverse(function (o) { if (o.geometry) o.geometry.dispose(); if (o.material) o.material.dispose(); });
        scene = null;
      }
      meshes.p1 = meshes.p2 = null;
      window.__F = null;
      window.__F3 = null;
      state = null;
    },
    fps: function () { return fps; }
  };

  window.Fight3D = api;
})();
