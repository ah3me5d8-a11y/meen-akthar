/* ===== التطبيق: الشاشات، الأسماء، التصويت، السباق ===== */
(function () {
  "use strict";

  var KEY = "ma_v1";
  var store = { names: null, customVote: [], customRace: [], mode: "shoot", opponent: "ai", render3d: true, sel: { p1: null, p2: null } };

  function load() {
    try {
      var raw = localStorage.getItem(KEY);
      if (raw) {
        var s = JSON.parse(raw);
        if (s && typeof s === "object") {
          if (Array.isArray(s.names) && s.names.length) store.names = s.names.slice(0, 12);
          if (Array.isArray(s.customVote)) store.customVote = s.customVote.slice(0, 60);
          if (Array.isArray(s.customRace)) store.customRace = s.customRace.slice(0, 60);
          if (s.mode) store.mode = s.mode;
          if (s.opponent) store.opponent = s.opponent;
          if (typeof s.render3d === "boolean") store.render3d = s.render3d;
        }
      }
    } catch (e) {}
    if (!store.names) store.names = window.DEFAULT_FRIENDS.slice();
  }
  function save() {
    try {
      localStorage.setItem(KEY, JSON.stringify({
        names: store.names, customVote: store.customVote, customRace: store.customRace,
        mode: store.mode, opponent: store.opponent, render3d: store.render3d
      }));
    } catch (e) {}
  }

  var $ = function (id) { return document.getElementById(id); };
  var screens = ["start", "select", "fight", "fight-result", "custom", "vote", "race", "vote-result", "race-result", "shooter-select", "shooter"];
  var current = "start";

  function go(name) {
    if (current === "fight" && name !== "fight") {
      if (window.Fight) window.Fight.stop();
      if (window.Fight3D) window.Fight3D.stop();
      if (window.Shooter) window.Shooter.stop();
    }
    screens.forEach(function (s) {
      var elx = $("screen-" + s);
      if (elx) elx.classList.toggle("active", s === name);
    });
    current = name;
    var sc = $("screen-" + name);
    if (sc) sc.scrollTop = 0;
  }

  function toAr(n) {
    return String(n).replace(/[0-9]/g, function (d) { return "٠١٢٣٤٥٦٧٨٩"[+d]; });
  }
  function shuffle(a) {
    var r = a.slice();
    for (var i = r.length - 1; i > 0; i--) {
      var j = Math.floor(Math.random() * (i + 1));
      var t = r[i]; r[i] = r[j]; r[j] = t;
    }
    return r;
  }

  /* ---------- الوضع ---------- */
  function setMode(mode) {
    store.mode = mode;
    save();
    var tabs = document.querySelectorAll("#mode-tabs .tab");
    for (var i = 0; i < tabs.length; i++) tabs[i].classList.toggle("active", tabs[i].getAttribute("data-mode") === mode);
    $("names-panel").classList.toggle("hidden", mode === "fight" || mode === "shoot");
    $("custom-panel").classList.toggle("hidden", mode === "fight" || mode === "shoot");
    $("fight-intro").classList.toggle("hidden", mode !== "fight");
    $("shoot-intro").classList.toggle("hidden", mode !== "shoot");
    $("start-note").textContent = mode === "shoot" ? "شوتر · اختار البطل" : mode === "fight" ? "معركة · اختار المقاتلين"
      : mode === "vote" ? "مين الأكتر احتمالاً · " + toAr(votePool().length) + " سؤال"
      : "سباق · " + toAr(3) + " أسئلة لكل واحد";
    $("start-btn").textContent = mode === "fight" ? "يلا نبدأ" : "يلا نبدأ";
  }

  /* ---------- الأسماء ---------- */
  function renderChips() {
    var box = $("chips");
    box.innerHTML = "";
    store.names.forEach(function (n, i) {
      var b = document.createElement("button");
      b.className = "chip";
      b.type = "button";
      b.textContent = n;
      b.addEventListener("click", function () {
        var v = prompt("عدّل الاسم", n);
        if (v === null) return;
        v = v.trim();
        if (!v) return;
        store.names[i] = v.slice(0, 16);
        save(); renderChips(); renderFighterGrid(); refreshCounts();
      });
      box.appendChild(b);
    });
  }

  function addName() {
    var inp = $("new-name");
    var v = inp.value.trim();
    if (!v) return;
    if (store.names.length >= 12) { inp.value = ""; return; }
    store.names.push(v.slice(0, 16));
    inp.value = "";
    save(); renderChips(); refreshCounts();
  }

  function refreshCounts() {
    var nv = store.customVote.length, nr = store.customRace.length;
    var total = nv + nr;
    $("custom-count").textContent = total ? ("عندك " + toAr(nv) + " سؤال تصويت و" + toAr(nr) + " سؤال سباق محفوظين") : "مفيش أسئلة من عندك لسه";
  }

  /* ---------- أسئلتي ---------- */
  function openCustom() {
    var isRace = store.mode === "race";
    $("custom-mode-label").textContent = isRace ? "أسئلة السباق" : "أسئلة التصويت";
    $("race-extra").classList.toggle("hidden", !isRace);
    $("cq-text").placeholder = isRace ? "مثال: كلمة Sun معناها إيه؟" : "مثال: مين اللي هينسى المحفظة؟";
    renderCustomList();
    go("custom");
  }

  function renderCustomList() {
    var box = $("custom-list");
    box.innerHTML = "";
    var isRace = store.mode === "race";
    var list = isRace ? store.customRace : store.customVote;
    if (!list.length) {
      var p = document.createElement("p");
      p.className = "note";
      p.textContent = "مفيش أسئلة هنا لسه. اكتب أول واحد تحت.";
      box.appendChild(p);
      return;
    }
    list.forEach(function (item, i) {
      var row = document.createElement("div");
      row.className = "custom-item";
      var span = document.createElement("span");
      span.textContent = isRace ? (item.q + " — الصح: " + item.options[item.correct]) : item;
      var del = document.createElement("button");
      del.type = "button";
      del.textContent = "امسح";
      del.addEventListener("click", function () {
        list.splice(i, 1);
        save(); renderCustomList(); refreshCounts(); setMode(store.mode);
      });
      row.appendChild(span); row.appendChild(del);
      box.appendChild(row);
    });
  }

  function addCustom() {
    var msg = $("cq-msg");
    var text = $("cq-text").value.trim();
    if (!text) { msg.textContent = "اكتب السؤال الأول."; return; }
    if (store.mode === "race") {
      var opts = [];
      var inputs = document.querySelectorAll(".cq-opt");
      for (var i = 0; i < inputs.length; i++) opts.push(inputs[i].value.trim());
      var empty = opts.filter(function (o) { return !o; }).length;
      if (empty) { msg.textContent = "لازم تكتب الأربع اختيارات."; return; }
      var correct = parseInt($("cq-correct").value, 10) || 0;
      store.customRace.push({ q: text.slice(0, 120), options: opts.map(function (o) { return o.slice(0, 40); }), correct: correct });
      for (var k = 0; k < inputs.length; k++) inputs[k].value = "";
    } else {
      store.customVote.push(text.slice(0, 120));
    }
    $("cq-text").value = "";
    msg.textContent = "اتحفظ ✅";
    save(); renderCustomList(); refreshCounts(); setMode(store.mode);
  }

  /* ---------- التصويت ---------- */
  var vote = null;

  function votePool() {
    return window.VOTE_QUESTIONS.concat(store.customVote || []);
  }

  function startVote() {
    var qs = shuffle(votePool());
    vote = { qs: qs, i: 0, answers: [] };
    go("vote");
    renderVote();
  }

  function renderVote() {
    var q = vote.qs[vote.i];
    $("vote-q").textContent = q;
    $("vote-counter").textContent = "سؤال " + toAr(vote.i + 1) + " من " + toAr(vote.qs.length);
    $("vote-progress").style.width = Math.round((vote.i / vote.qs.length) * 100) + "%";
    $("vote-back").style.visibility = vote.i === 0 ? "hidden" : "visible";

    var box = $("vote-options");
    box.innerHTML = "";
    var opts = shuffle(store.names);
    opts.forEach(function (name) {
      var b = document.createElement("button");
      b.className = "opt-btn";
      b.type = "button";
      b.textContent = name;
      b.addEventListener("click", function () {
        b.classList.add("picked");
        vote.answers[vote.i] = name;
        setTimeout(function () {
          if (vote.i < vote.qs.length - 1) { vote.i++; renderVote(); }
          else showVoteResult();
        }, 170);
      });
      box.appendChild(b);
    });
  }

  function showVoteResult() {
    var counts = {};
    store.names.forEach(function (n) { counts[n] = 0; });
    vote.answers.forEach(function (a) { if (a) counts[a] = (counts[a] || 0) + 1; });
    var ranked = Object.keys(counts).map(function (n) { return { name: n, votes: counts[n] }; })
      .sort(function (a, b) { return b.votes - a.votes; });

    var box = $("vote-rank");
    box.innerHTML = "";
    ranked.forEach(function (r, i) {
      var row = document.createElement("div");
      row.className = "rank-row" + (i === 0 ? " top" : "");
      row.innerHTML = '<span class="rank-num">' + toAr(i + 1) + '</span>' +
        (i === 0 ? '<span class="rank-crown">👑</span>' : '') +
        '<span class="rank-name"></span><span class="rank-score">' + toAr(r.votes) + ' صوت</span>';
      row.querySelector(".rank-name").textContent = r.name;
      box.appendChild(row);
    });

    var champ = ranked[0];
    $("vote-champion").textContent = champ ? ("ملك الموقف: " + champ.name + " بـ " + toAr(champ.votes) + " صوت") : "";

    // أطرف نتيجة: أعلى نسبة إجماع على اسم في سؤال واحد
    var best = { share: -1, name: "", q: "" };
    vote.answers.forEach(function (a, idx) {
      if (!a) return;
      var c = 0;
      for (var k = 0; k < vote.answers.length; k++) if (vote.answers[k] === a) c++;
      var share = c / vote.answers.length;
      if (share > best.share) { best = { share: share, name: a, q: vote.qs[idx] }; }
    });
    var hl = "";
    if (best.share >= 0.99) hl = "إجماع كامل: كل واحد فيكم اختار «" + best.name + "» في «" + best.q + "» 😂";
    else if (best.share > 0.4) hl = "أطرف نتيجة: «" + best.q + "» — " + best.name + " خد " + toAr(Math.round(best.share * 100)) + "% من الأصوات.";
    else hl = "مفيش إجماع خالص النهاردة، كلكم مختلفين على كل حاجة 😄";
    $("vote-highlight").textContent = hl;

    go("vote-result");
  }

  /* ---------- السباق ---------- */
  var race = null, raceTimerId = null;

  function startRace() {
    var pool = shuffle(window.RACE_QUESTIONS.concat(store.customRace || []));
    var players = store.names.slice();
    var perPlayer = 3;
    var need = players.length * perPlayer;
    var qs = [];
    while (qs.length < need) qs = qs.concat(shuffle(pool));
    qs = qs.slice(0, need);
    race = { players: players, qs: qs, turn: 0, scores: {}, perPlayer: perPlayer, locked: false };
    players.forEach(function (p) { race.scores[p] = 0; });
    go("race");
    renderRace();
  }

  function currentRacePlayer() {
    return race.players[Math.floor(race.turn / race.perPlayer) % race.players.length];
  }

  function renderRace() {
    if (race.turn >= race.qs.length) return showRaceResult();
    race.locked = false;
    var q = race.qs[race.turn];
    var player = currentRacePlayer();
    var within = (race.turn % race.perPlayer) + 1;
    $("race-turn").textContent = "دور " + player + " · سؤال " + toAr(within) + " من " + toAr(race.perPlayer);
    $("race-score").textContent = toAr(race.scores[player]) + " نقطة";
    $("race-q").textContent = q.q;
    $("race-feedback").classList.add("hidden");

    var idxs = q.options.map(function (_, i) { return i; });
    var shuffled = shuffle(idxs);
    var box = $("race-options");
    box.innerHTML = "";
    shuffled.forEach(function (origIdx) {
      var b = document.createElement("button");
      b.className = "opt-btn";
      b.type = "button";
      b.textContent = q.options[origIdx];
      b.addEventListener("click", function () { answerRace(origIdx === q.correct, b, q); });
      box.appendChild(b);
    });

    var start = Date.now();
    var total = 10000;
    var bar = $("race-timer");
    bar.style.width = "100%";
    clearInterval(raceTimerId);
    raceTimerId = setInterval(function () {
      var left = total - (Date.now() - start);
      if (left <= 0) {
        bar.style.width = "0%";
        clearInterval(raceTimerId);
        answerRace(false, null, q, true);
        return;
      }
      bar.style.width = Math.max(0, (left / total) * 100) + "%";
    }, 100);
    race.startAt = start;
  }

  function answerRace(correct, btn, q, timeout) {
    if (race.locked) return;
    race.locked = true;
    clearInterval(raceTimerId);
    var player = currentRacePlayer();
    var elapsed = (Date.now() - race.startAt) / 1000;
    var fb = $("race-feedback");
    if (correct) {
      var pts = Math.max(40, Math.round(100 - elapsed * 6));
      race.scores[player] += pts;
      if (btn) btn.classList.add("correct");
      fb.textContent = "صح ✅ +" + toAr(pts) + " نقطة";
      $("race-score").textContent = toAr(race.scores[player]) + " نقطة";
    } else {
      if (btn) btn.classList.add("wrong");
      var all = document.querySelectorAll("#race-options .opt-btn");
      for (var i = 0; i < all.length; i++) if (all[i].textContent === q.options[q.correct]) all[i].classList.add("correct");
      fb.textContent = timeout ? "الوقت خلص ⏰ الصح: " + q.options[q.correct] : "غلط ❌ الصح: " + q.options[q.correct];
    }
    fb.classList.remove("hidden");
    setTimeout(function () {
      race.turn++;
      renderRace();
    }, 1300);
  }

  function showRaceResult() {
    var ranked = race.players.map(function (p) { return { name: p, score: race.scores[p] }; })
      .sort(function (a, b) { return b.score - a.score; });
    var box = $("race-rank");
    box.innerHTML = "";
    ranked.forEach(function (r, i) {
      var row = document.createElement("div");
      row.className = "rank-row" + (i === 0 ? " top" : "");
      row.innerHTML = '<span class="rank-num">' + toAr(i + 1) + '</span>' +
        (i === 0 ? '<span class="rank-crown">🏆</span>' : '') +
        '<span class="rank-name"></span><span class="rank-score">' + toAr(r.score) + ' نقطة</span>';
      row.querySelector(".rank-name").textContent = r.name;
      box.appendChild(row);
    });
    $("race-champion").textContent = ranked[0] ? ("الفايز: " + ranked[0].name + " بـ " + toAr(ranked[0].score) + " نقطة") : "";
    go("race-result");
  }

  /* ---------- اختيار المقاتلين ---------- */
  var sel = { p1: null, p2: null, active: "p1" };

  function renderFighterGrid() {
    var grid = $("fighter-grid");
    if (!grid) return;
    grid.innerHTML = "";
    window.FIGHTERS.forEach(function (f, i) {
      var b = document.createElement("button");
      b.type = "button";
      b.className = "fighter-card";
      b.style.setProperty("--c", f.color);
      if (sel.p1 === i || sel.p2 === i) b.classList.add("picked");
      var html = '<div class="fc-top"><span class="fc-dot"></span><span class="fc-name"></span></div>' +
        '<div class="fc-tag"></div>' +
        statRow("قوة", f.power) + statRow("سرعة", f.speed) + statRow("دفاع", f.defense) +
        '<div class="fc-special">★ <span class="fc-spec"></span></div>';
      b.innerHTML = html;
      b.querySelector(".fc-name").textContent = f.name;
      b.querySelector(".fc-tag").textContent = f.tagline;
      b.querySelector(".fc-spec").textContent = f.special;
      b.addEventListener("click", function () { pickFighter(i); });
      grid.appendChild(b);
    });
    updateSlots();
  }

  function statRow(label, v) {
    return '<div class="stat"><span>' + label + '</span><i><b style="width:' + (v * 10) + '%"></b></i></div>';
  }

  function pickFighter(i) {
    if (sel.active === "p1") {
      if (sel.p2 === i) sel.p2 = null;
      sel.p1 = i;
      sel.active = sel.p2 === null ? "p2" : "p1";
    } else {
      if (sel.p1 === i) sel.p1 = null;
      sel.p2 = i;
      sel.active = sel.p1 === null ? "p1" : "p2";
    }
    renderFighterGrid();
  }

  function updateSlots() {
    $("slot-p1").classList.toggle("active", sel.active === "p1");
    $("slot-p2").classList.toggle("active", sel.active === "p2");
    $("slot-p1-name").textContent = sel.p1 === null ? "—" : window.FIGHTERS[sel.p1].name;
    $("slot-p2-name").textContent = sel.p2 === null ? "—" : window.FIGHTERS[sel.p2].name;
    $("fight-start").disabled = sel.p1 === null || sel.p2 === null;
    $("select-note").textContent = sel.p1 === null || sel.p2 === null
      ? "دوس على صاحب تحطه في الخانة المعلّمة"
      : (store.opponent === "ai" ? "الكمبيوتر هيلعب بـ " + window.FIGHTERS[sel.p2].name : "لاعب ٢ هيلعب بـ " + window.FIGHTERS[sel.p2].name);
  }

  function setOpponent(kind) {
    store.opponent = kind;
    save();
    var pills = document.querySelectorAll(".opponent-row .pill");
    for (var i = 0; i < pills.length; i++) pills[i].classList.toggle("active", pills[i].getAttribute("data-opp") === kind);
    updateSlots();
  }

  /* ---------- المعركة ---------- */
  function startFight() {
    if (sel.p1 === null || sel.p2 === null) return;
    var p1 = window.FIGHTERS[sel.p1], p2 = window.FIGHTERS[sel.p2];
    var use3d = store.render3d && window.THREE && window.Fight3D;
    document.getElementById("arena").classList.toggle("hidden", !!use3d);
    document.getElementById("arena3d").classList.toggle("hidden", !use3d);
    go("fight");
    var engine = use3d ? window.Fight3D : window.Fight;
    engine.start({
      p1: p1, p2: p2, mode: store.opponent === "two" ? "two" : "ai",
      onEnd: function (winner, w1, w2) { showFightResult(winner, w1, w2); }
    });
  }

  function showFightResult(winner, w1, w2) {
    $("fight-result-title").textContent = "ك.أو!";
    $("fight-result-line").textContent = "خلصت المعركة";
    var card = $("fight-result-card");
    card.innerHTML = "";
    var name = document.createElement("div");
    name.className = "wc-name";
    name.textContent = winner ? winner.cfg.name : "تعادل";
    name.style.color = winner ? winner.cfg.color : "#fff";
    var sub = document.createElement("div");
    sub.className = "wc-sub";
    sub.textContent = winner ? "كسب المعركة · " + (winner.cfg.special || "") : "";
    var score = document.createElement("div");
    score.className = "wc-score";
    score.textContent = "النتيجة: " + toAr(w1) + " — " + toAr(w2);
    card.appendChild(name); card.appendChild(sub); card.appendChild(score);
    go("fight-result");
  }

  function setRender(kind) {
    store.render3d = kind === "3d";
    save();
    var btns = document.querySelectorAll("#render-row .pill");
    for (var i = 0; i < btns.length; i++) btns[i].classList.toggle("active", btns[i].getAttribute("data-render") === kind);
  }

  /* ---------- الشوتر ---------- */
  var heroIdx = null;

  function renderHeroGrid() {
    var grid = $("hero-grid");
    if (!grid) return;
    grid.innerHTML = "";
    window.FIGHTERS.forEach(function (f, i) {
      var b = document.createElement("button");
      b.type = "button";
      b.className = "fighter-card" + (heroIdx === i ? " picked" : "");
      b.style.setProperty("--c", f.color);
      b.innerHTML = '<div class="fc-top"><span class="fc-dot"></span><span class="fc-name"></span></div>' +
        '<div class="fc-tag"></div>' +
        statRow("قوة", f.power) + statRow("سرعة", f.speed) + statRow("دفاع", f.defense) +
        '<div class="fc-special">★ <span class="fc-spec"></span></div>';
      b.querySelector(".fc-name").textContent = f.name;
      b.querySelector(".fc-tag").textContent = f.tagline;
      b.querySelector(".fc-spec").textContent = f.special;
      b.addEventListener("click", function () { heroIdx = i; renderHeroGrid(); });
      grid.appendChild(b);
    });
    $("hero-start").disabled = heroIdx === null;
    $("hero-note").textContent = heroIdx === null ? "دوس على صاحب تختاره" : ("البطل: " + window.FIGHTERS[heroIdx].name + " · صحة " + toAr(60 + window.FIGHTERS[heroIdx].defense * 6) + " · ضرر " + (3 + window.FIGHTERS[heroIdx].power * 0.9).toFixed(1));
  }

  function startShooter() {
    if (heroIdx === null) return;
    go("shooter");
    window.Shooter.start({ hero: window.FIGHTERS[heroIdx], onExit: function () { go("start"); } });
  }

  /* ---------- التشغيل ---------- */
  function init() {
    load();
    renderChips();
    renderFighterGrid();
    setMode(store.mode || "fight");
    refreshCounts();
    setOpponent(store.opponent || "ai");

    var tabs = document.querySelectorAll("#mode-tabs .tab");
    for (var i = 0; i < tabs.length; i++) {
      tabs[i].addEventListener("click", function (e) { setMode(e.currentTarget.getAttribute("data-mode")); });
    }
    $("add-name").addEventListener("click", addName);
    $("new-name").addEventListener("keydown", function (e) { if (e.key === "Enter") addName(); });
    $("start-btn").addEventListener("click", function () {
      if (store.mode === "shoot") { renderHeroGrid(); go("shooter-select"); }
      else if (store.mode === "fight") { renderFighterGrid(); go("select"); }
      else if (store.mode === "vote") startVote();
      else startRace();
    });
    $("open-custom").addEventListener("click", openCustom);
    $("cq-add").addEventListener("click", addCustom);

    $("slot-p1").addEventListener("click", function () { sel.active = "p1"; renderFighterGrid(); });
    $("slot-p2").addEventListener("click", function () { sel.active = "p2"; renderFighterGrid(); });
    var opps = document.querySelectorAll(".opponent-row .pill");
    for (var j = 0; j < opps.length; j++) {
      opps[j].addEventListener("click", function (e) { setOpponent(e.currentTarget.getAttribute("data-opp")); });
    }
    var rbtns = document.querySelectorAll("#render-row .pill");
    for (var q = 0; q < rbtns.length; q++) {
      rbtns[q].addEventListener("click", function (e) { setRender(e.currentTarget.getAttribute("data-render")); });
    }
    setRender(store.render3d ? "3d" : "2d");

    $("hero-start").addEventListener("click", startShooter);
    $("sh-again").addEventListener("click", startShooter);
    $("fight-start").addEventListener("click", startFight);
    $("fight-rematch").addEventListener("click", startFight);
    $("fight-change").addEventListener("click", function () { renderFighterGrid(); go("select"); });

    $("vote-back").addEventListener("click", function () {
      if (vote && vote.i > 0) { vote.i--; renderVote(); }
    });
    $("vote-again").addEventListener("click", startVote);
    $("race-again").addEventListener("click", startRace);

    var gos = document.querySelectorAll("[data-go]");
    for (var k = 0; k < gos.length; k++) {
      gos[k].addEventListener("click", function (e) {
        clearInterval(raceTimerId);
        go(e.currentTarget.getAttribute("data-go"));
      });
    }

    // رجوع بنظام الأندرويد يقفل الصوت مش اللعبة
    document.addEventListener("visibilitychange", function () {
      if (document.hidden) {
        if (window.Fight) window.Fight.stop();
        if (window.Fight3D) window.Fight3D.stop();
        if (window.Shooter) window.Shooter.stop();
      }
    });

    if ("serviceWorker" in navigator) {
      window.addEventListener("load", function () {
        navigator.serviceWorker.register("sw.js").catch(function () {});
      });
    }
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init);
  else init();
})();
