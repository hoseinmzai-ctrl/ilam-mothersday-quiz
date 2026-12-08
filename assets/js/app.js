(function () {
  "use strict";

  var CFG = window.QUIZ_CONFIG || {};
  var QS = window.QUIZ_QUESTIONS || [];
  var N = QS.length;
  var Q_MS = (CFG.QUESTION_SECONDS || 45) * 1000;
  var TOTAL_MS = (CFG.TOTAL_SECONDS || 1500) * 1000;
  var ADV_MS = CFG.ADVANCE_DELAY_MS || 900;
  var STORE_KEY = "fatima_quiz_state_v1";
  var KEYS = ["الف", "ب", "ج", "د"];
  var RING = 119.38;

  var $ = function (id) { return document.getElementById(id); };
  var state = null;
  var ticker = null;
  var advancing = false;
  var boardTimer = null;

  /* ---------- ابزارها ---------- */
  function fa(n) { return String(n).replace(/\d/g, function (d) { return "۰۱۲۳۴۵۶۷۸۹"[d]; }); }
  function toLatinDigits(s) {
    return String(s).replace(/[۰-۹]/g, function (d) { return d.charCodeAt(0) - 1776; })
                    .replace(/[٠-٩]/g, function (d) { return d.charCodeAt(0) - 1632; });
  }
  function cleanName(s) { return String(s || "").replace(/\s+/g, " ").trim(); }
  function cleanCode(s) { return toLatinDigits(String(s || "")).replace(/[\s\-_]/g, "").trim(); }
  function mmss(ms) {
    var t = Math.max(0, Math.ceil(ms / 1000));
    var m = Math.floor(t / 60), s = t % 60;
    return fa((m < 10 ? "0" : "") + m + ":" + (s < 10 ? "0" : "") + s);
  }

  // ترتیب تصادفی سؤال‌ها برای هر شرکت‌کننده (ترتیب گزینه‌ها تغییر نمی‌کند)
  function randInt(n) {
    if (window.crypto && crypto.getRandomValues) {
      var a = new Uint32Array(1), lim = Math.floor(4294967296 / n) * n;
      do { crypto.getRandomValues(a); } while (a[0] >= lim);
      return a[0] % n;
    }
    return Math.floor(Math.random() * n);
  }
  function shuffledOrder(n) {
    var o = []; for (var i = 0; i < n; i++) o.push(i);
    for (var j = n - 1; j > 0; j--) { var k = randInt(j + 1), t = o[j]; o[j] = o[k]; o[k] = t; }
    return o;
  }
  function validOrder(o) {
    if (!Array.isArray(o) || o.length !== N) return false;
    var seen = {}; for (var i = 0; i < N; i++) { if (typeof o[i] !== "number" || o[i] < 0 || o[i] >= N || seen[o[i]]) return false; seen[o[i]] = 1; }
    return true;
  }
  function qIndex(pos) { return state && validOrder(state.order) ? state.order[pos] : pos; }
  // تبدیل آرایهٔ «به ترتیب نمایش» به «ترتیب اصلی سؤال‌ها» برای ارسال به سرور
  function toOriginal(arr) {
    var out = new Array(N);
    for (var p = 0; p < N; p++) out[qIndex(p)] = arr[p];
    return out;
  }

  function save() { try { localStorage.setItem(STORE_KEY, JSON.stringify(state)); } catch (e) { /* ignore */ } }
  function load() {
    try {
      var s = JSON.parse(localStorage.getItem(STORE_KEY) || "null");
      if (s && s.v === 1 && s.phase === "done" && s.result) return s; // نتیجهٔ ثبت‌شده پس از بارگذاری مجدد هم نمایش داده شود
      if (s && s.v === 1 && Array.isArray(s.answers) && s.answers.length === N) return s;
    } catch (e) { /* ignore */ }
    return null;
  }
  function clearState() { try { localStorage.removeItem(STORE_KEY); } catch (e) { /* ignore */ } state = null; }

  function show(id) {
    ["screen-intro", "screen-quiz", "screen-submit", "screen-result", "screen-message"].forEach(function (s) {
      $(s).hidden = s !== id;
    });
    // حالت صفحه: در صفحهٔ آغاز، فصل‌های اسکرولی نمایش داده می‌شوند؛ در آزمون و نتیجه، صفحه آرام و بدون جلوه است
    var landing = id === "screen-intro";
    document.body.classList.toggle("mode-landing", landing);
    document.body.classList.toggle("mode-app", !landing);
    if (!landing) window.scrollTo(0, 0);
  }
  function message(title, text) { $("msg-title").textContent = title; $("msg-text").textContent = text; show("screen-message"); }

  /* ---------- ارتباط با سرور ---------- */
  var api = window.QUIZ_API || {
    available: function () { return !!CFG.ENDPOINT; },
    call: function (payload) {
      var ctrl = typeof AbortController !== "undefined" ? new AbortController() : null;
      var timer = setTimeout(function () { if (ctrl) ctrl.abort(); }, 25000);
      return fetch(CFG.ENDPOINT, {
        method: "POST",
        // text/plain از درخواست preflight جلوگیری می‌کند (سازگار با Apps Script)
        headers: { "Content-Type": "text/plain;charset=utf-8" },
        body: JSON.stringify(payload),
        redirect: "follow",
        cache: "no-store",
        signal: ctrl ? ctrl.signal : undefined
      }).then(function (r) {
        clearTimeout(timer);
        if (!r.ok) throw new Error("http");
        return r.json();
      }, function (e) { clearTimeout(timer); throw e; });
    }
  };

  var ERR = {
    ALREADY_SUBMITTED: "با این کد قبلاً پاسخ‌نامه ثبت شده است و امکان شرکت دوباره وجود ندارد.",
    ALREADY_STARTED: "آزمون با این کد قبلاً آغاز شده است و امکان شروع دوباره وجود ندارد. در صورت بروز مشکل با روابط عمومی منطقه تماس بگیرید.",
    CLOSED: "مسابقه در حال حاضر باز نیست.",
    INVALID: "اطلاعات واردشده معتبر نیست. لطفاً دوباره بررسی کنید.",
    BUSY: "سرور در حال حاضر شلوغ است. چند لحظه بعد دوباره تلاش کنید.",
    BAD_TOKEN: "این نشست آزمون معتبر نیست. لطفاً با روابط عمومی منطقه تماس بگیرید.",
    NETWORK: "ارتباط با سرور برقرار نشد. اتصال اینترنت را بررسی کنید."
  };
  function errText(code) { return ERR[code] || ERR.NETWORK; }

  /* ---------- صفحهٔ آغاز ---------- */
  function initIntro() {
    show("screen-intro");
    if (CFG.EVENT_TIME_TEXT) { $("event-time").textContent = CFG.EVENT_TIME_TEXT; $("event-time").hidden = false; }
    var form = $("register-form"), btn = $("btn-start"), status = $("backend-status");

    function disable(text) {
      status.textContent = text; status.hidden = false;
      Array.prototype.forEach.call(form.elements, function (el) { el.disabled = true; });
    }

    if (!api.available()) {
      disable("ثبت‌نام هنوز فعال نشده است؛ محل ثبت امن نتایج آماده نیست. لطفاً در زمان اعلام‌شده دوباره مراجعه کنید.");
      return;
    }

    btn.disabled = true; btn.textContent = "در حال بررسی اتصال…";
    api.call({ action: "ping" }).then(function (res) {
      btn.textContent = "شروع آزمون";
      if (!res || !res.ok) { disable(ERR.NETWORK); return; }
      if (!res.open) { disable(ERR.CLOSED); return; }
      btn.disabled = false;
    }, function () { btn.textContent = "شروع آزمون"; disable(ERR.NETWORK + " سپس صفحه را دوباره بارگذاری کنید."); });

    form.addEventListener("submit", function (e) {
      e.preventDefault();
      var err = $("form-error"); err.hidden = true;
      var first = cleanName($("f-first").value), last = cleanName($("f-last").value), code = cleanCode($("f-code").value);
      var nameRe = /^[\p{L}\p{M}‌‍ .'\-]{2,40}$/u;
      var bad = [];
      [["f-first", nameRe.test(first)], ["f-last", nameRe.test(last)], ["f-code", /^[0-9A-Za-z]{3,20}$/.test(code)]]
        .forEach(function (p) { $(p[0]).setAttribute("aria-invalid", p[1] ? "false" : "true"); if (!p[1]) bad.push(p[0]); });
      if (bad.length) { err.textContent = "لطفاً نام، نام خانوادگی و کد را به‌درستی وارد کنید (کد فقط شامل رقم یا حروف لاتین)."; err.hidden = false; $(bad[0]).focus(); return; }
      if (!$("f-consent").checked) { err.textContent = "برای شروع، تأیید اطلاع‌رسانی دربارهٔ استفاده از اطلاعات لازم است."; err.hidden = false; return; }

      btn.disabled = true; btn.textContent = "در حال ثبت‌نام…";
      api.call({ action: "start", firstName: first, lastName: last, code: code }).then(function (res) {
        if (!res || !res.ok) {
          err.textContent = errText(res && res.error); err.hidden = false;
          btn.disabled = false; btn.textContent = "شروع آزمون"; return;
        }
        var now = Date.now();
        state = {
          v: 1, code: code, firstName: first, token: res.token,
          startedAt: now, totalDeadline: now + TOTAL_MS,
          idx: 0, shownAt: now, phase: "quiz", order: shuffledOrder(N),
          answers: new Array(N).fill(null), times: new Array(N).fill(null), result: null
        };
        save();
        startQuiz();
      }, function () {
        err.textContent = ERR.NETWORK; err.hidden = false;
        btn.disabled = false; btn.textContent = "شروع آزمون";
      });
    });
  }

  /* ---------- آزمون ---------- */
  function guardNavigation() {
    try { history.pushState({ quiz: 1 }, "", location.href); } catch (e) { /* ignore */ }
    window.addEventListener("popstate", function () {
      if (state && state.phase === "quiz") { try { history.pushState({ quiz: 1 }, "", location.href); } catch (e) { /* ignore */ } }
    });
    window.addEventListener("beforeunload", function (e) {
      if (state && (state.phase === "quiz" || state.phase === "submit")) { e.preventDefault(); e.returnValue = ""; }
    });
  }

  function startQuiz() {
    show("screen-quiz");
    $("q-total").textContent = fa(N);
    guardNavigation();
    // بازیابی پس از بارگذاری مجدد: پاسخ‌های ثبت‌شده حفظ می‌شوند و زمان سؤال جاری از سر گرفته نمی‌شود
    var now = Date.now();
    if (now >= state.totalDeadline) { finish(); return; }
    if (state.answers[state.idx] !== null) { advance(); return; }
    if (now >= state.shownAt + Q_MS) { state.answers[state.idx] = -1; state.times[state.idx] = Q_MS; save(); advance(); return; }
    renderQuestion();
    if (!ticker) ticker = setInterval(tick, 200);
    tick();
  }

  function renderQuestion() {
    var i = state.idx, item = QS[qIndex(i)];
    advancing = false;
    $("q-num").textContent = fa(i + 1);
    $("progress-bar").style.width = (i / N * 100) + "%";
    $("q-text").textContent = fa(i + 1) + ". " + item.q;
    setStatus("wait");
    var box = $("options");
    box.innerHTML = "";
    box.classList.remove("is-locked");
    item.o.forEach(function (text, k) {
      var b = document.createElement("button");
      b.type = "button"; b.className = "option";
      b.setAttribute("role", "radio"); b.setAttribute("aria-checked", "false");
      var key = document.createElement("span"); key.className = "option__key"; key.textContent = KEYS[k];
      var t = document.createElement("span"); t.textContent = text;
      b.appendChild(key); b.appendChild(t);
      b.addEventListener("click", function () { choose(k); });
      box.appendChild(b);
    });
    $("q-text").focus({ preventScroll: true });
  }

  function setStatus(kind) {
    var el = $("answer-status");
    el.className = "status status--" + kind;
    el.textContent = kind === "done" ? "پاسخ ثبت شد" : kind === "miss" ? "زمان تمام شد — بدون پاسخ" : "در انتظار پاسخ";
  }

  function lockOptions(selected) {
    var box = $("options");
    box.classList.add("is-locked");
    Array.prototype.forEach.call(box.children, function (b, k) {
      b.disabled = true;
      if (k === selected) { b.classList.add("is-selected"); b.setAttribute("aria-checked", "true"); }
    });
  }

  function choose(k) {
    if (advancing || state.phase !== "quiz" || state.answers[state.idx] !== null) return;
    var now = Date.now();
    if (now >= state.shownAt + Q_MS) return; // زمان این سؤال گذشته است
    state.answers[state.idx] = k;
    state.times[state.idx] = now - state.shownAt;
    save(); // ثبت و قفل فوری
    lockOptions(k);
    setStatus("done");
    advancing = true;
    setTimeout(advance, ADV_MS);
  }

  function timeout() {
    if (advancing) return;
    state.answers[state.idx] = -1;
    state.times[state.idx] = Q_MS;
    save();
    lockOptions(-1);
    setStatus("miss");
    advancing = true;
    setTimeout(advance, ADV_MS);
  }

  function advance() {
    if (state.phase !== "quiz") return;
    state.idx += 1;
    if (state.idx >= N) { finish(); return; }
    state.shownAt = Date.now();
    save();
    renderQuestion();
    if (!ticker) ticker = setInterval(tick, 200);
    tick();
  }

  function tick() {
    if (!state || state.phase !== "quiz") return;
    var now = Date.now();
    if (state.shownAt > now) { state.shownAt = now; save(); } // ساعت دستگاه به عقب رفته است
    var totalLeft = state.totalDeadline - now;
    $("total-left").textContent = mmss(totalLeft);
    if (totalLeft <= 0) { finish(); return; }

    var answered = state.answers[state.idx] !== null;
    var left = answered ? Math.max(0, state.shownAt + Q_MS - (state.shownAt + (state.times[state.idx] || 0)))
                        : state.shownAt + Q_MS - now;
    left = Math.max(0, Math.min(left, totalLeft, Q_MS));
    var secs = Math.ceil(left / 1000);
    $("timer-text").textContent = fa(secs);
    $("timer-ring").style.strokeDashoffset = String(RING * (1 - left / Q_MS));
    $("timer").classList.toggle("is-low", secs <= 10);
    if (!answered && left <= 0) timeout();
  }

  function finish() {
    if (ticker) { clearInterval(ticker); ticker = null; }
    for (var i = 0; i < N; i++) if (state.answers[i] === null) { state.answers[i] = -1; state.times[i] = state.times[i] || 0; }
    state.phase = "submit";
    $("progress-bar").style.width = "100%";
    save();
    submit();
  }

  /* ---------- ثبت نهایی ---------- */
  var retries = 0;
  function submit() {
    show("screen-submit");
    $("submit-error").hidden = true;
    api.call({ action: "submit", code: state.code, token: state.token, answers: toOriginal(state.answers), times: toOriginal(state.times) }).then(function (res) {
      if (res && res.ok) {
        state.phase = "done";
        state.result = { score: res.score, total: res.total, review: res.review || null, note: res.note || "" };
        // کد و token فقط روی همین دستگاه می‌مانند تا جایگاه شخص در جدول نتایج نمایش داده شود
        state.answers = []; state.times = [];
        save();
        showResult();
      } else if (res && (res.error === "BAD_TOKEN" || res.error === "NOT_FOUND")) {
        showSubmitError(ERR.BAD_TOKEN, false);
      } else {
        retryLater(res && res.error);
      }
    }, function () { retryLater("NETWORK"); });
  }
  function retryLater(code) {
    retries += 1;
    showSubmitError(errText(code) + " پاسخ‌های شما روی این دستگاه محفوظ است.", true);
    if (retries <= 3) setTimeout(function () { if (state && state.phase === "submit") submit(); }, 4000 * retries);
  }
  function showSubmitError(text, canRetry) {
    $("submit-error-text").textContent = text;
    $("btn-retry").hidden = !canRetry;
    $("submit-error").hidden = false;
  }

  /* ---------- نتیجه ---------- */
  function showResult() {
    var r = state.result;
    show("screen-result");
    $("result-name").textContent = (state.firstName || "") + " گرامی";
    $("score-value").textContent = fa(r.score);
    $("score-total").textContent = fa(r.total);
    $("result-note").textContent = r.note || "نتیجهٔ نهایی و برگزیدگان پس از پایان مسابقه از سوی روابط عمومی اعلام می‌شود.";
    var box = $("review");
    box.innerHTML = "";
    if (Array.isArray(r.review) && r.review.length === N) {
      r.review.forEach(function (it, i) {
        var d = document.createElement("div");
        d.className = "review__item " + (it.chosen === it.correct ? "ok" : "bad");
        var q = document.createElement("div"); q.className = "review__q"; q.textContent = fa(i + 1) + ". " + QS[i].q;
        var a = document.createElement("div"); a.className = "review__a";
        a.textContent = "پاسخ شما: " + (it.chosen >= 0 ? KEYS[it.chosen] + ") " + QS[i].o[it.chosen] : "بدون پاسخ") +
                        " — پاسخ صحیح: " + KEYS[it.correct] + ") " + QS[i].o[it.correct];
        d.appendChild(q); d.appendChild(a); box.appendChild(d);
      });
      box.hidden = false;
    } else { box.hidden = true; }

    loadBoard();
    if (!boardTimer) {
      // به‌روزرسانی خودکار جدول تا قرعه‌کشی و رتبهٔ نهایی بی‌درنگ دیده شود
      boardTimer = setInterval(function () {
        if (!document.hidden && !$("screen-result").hidden && !$("btn-board-refresh").disabled) loadBoard();
      }, 30000);
    }

    if (!$("btn-new")) {
      var b = document.createElement("button");
      b.id = "btn-new"; b.type = "button"; b.className = "btn"; b.style.marginTop = "16px";
      b.style.background = "var(--blue-soft)"; b.style.color = "var(--navy)";
      b.textContent = "ورود شرکت‌کنندهٔ دیگر در این دستگاه";
      b.addEventListener("click", function () {
        if (confirm("نتیجهٔ شما ثبت شده است. صفحه برای شرکت‌کنندهٔ دیگر آماده شود؟")) { clearState(); location.reload(); }
      });
      $("screen-result").appendChild(b);
    }
  }

  /* ---------- جدول نتایج ---------- */
  function loadBoard() {
    var btn = $("btn-board-refresh"), status = $("board-status"), body = $("board-body");
    btn.disabled = true;
    status.textContent = "در حال دریافت جدول نتایج…";
    api.call({ action: "leaderboard", code: state && state.code, token: state && state.token }).then(function (res) {
      btn.disabled = false;
      if (!res || !res.ok || !Array.isArray(res.board)) { status.textContent = "دریافت جدول نتایج ممکن نشد. دوباره تلاش کنید."; return; }
      status.textContent = res.drawn
        ? "رتبه‌بندی نهایی (پس از قرعه‌کشی) · " + fa(res.count) + " نفر"
        : "تعداد شرکت‌کنندگان تا این لحظه: " + fa(res.count) + " نفر";
      var me = res.me || null, marked = false;
      if (me) {
        $("my-rank").textContent = (res.drawn ? "رتبهٔ نهایی شما: " : "رتبهٔ شما: ") + fa(me.rank) + " از " + fa(me.count) + " نفر";
        $("my-rank").hidden = false;
      }
      var note = document.querySelector("#board .board__note");
      if (note) note.textContent = res.drawn
        ? "قرعه‌کشی انجام شده است؛ جایگاه افراد هم‌امتیاز با قرعه تعیین شده و با برچسب «با قرعه» مشخص است."
        : "در صورت تساوی امتیاز، جایگاه نهایی با قرعه‌کشی تعیین و در همین جدول اعلام می‌شود. این جدول خودکار به‌روز می‌شود.";
      body.innerHTML = "";
      res.board.forEach(function (b) {
        var tr = document.createElement("tr");
        if (me && !marked && b.rank === me.rank && b.score === me.score && b.name === me.name) { tr.className = "is-me"; marked = true; }
        [fa(b.rank), b.name, fa(b.score)].forEach(function (v, k) {
          var td = document.createElement("td"); td.textContent = v;
          if (k === 1 && (b.drawn || b.tie)) {
            var tag = document.createElement("span");
            tag.className = "tag " + (b.drawn ? "tag--draw" : "tag--tie");
            tag.textContent = b.drawn ? "با قرعه" : "هم‌امتیاز";
            td.appendChild(tag);
          }
          tr.appendChild(td);
        });
        body.appendChild(tr);
      });
      if (!res.board.length) {
        var tr = document.createElement("tr"), td = document.createElement("td");
        td.colSpan = 3; td.textContent = "هنوز نتیجه‌ای ثبت نشده است."; tr.appendChild(td); body.appendChild(tr);
      }
      var mine = body.querySelector(".is-me");
      if (mine) mine.scrollIntoView({ block: "nearest" });
    }, function () { btn.disabled = false; status.textContent = ERR.NETWORK; });
  }

  /* ---------- آغاز ---------- */
  document.addEventListener("DOMContentLoaded", function () {
    if (N !== 30) { message("خطا در بارگذاری سؤال‌ها", "لطفاً صفحه را دوباره بارگذاری کنید."); return; }
    $("btn-retry").addEventListener("click", function () { retries = 0; submit(); });
    $("btn-board-refresh").addEventListener("click", loadBoard);
    state = load();
    if (state && state.phase === "quiz") { startQuiz(); return; }
    if (state && state.phase === "submit") { guardNavigation(); submit(); return; }
    if (state && state.phase === "done" && state.result) { showResult(); return; }
    clearState();
    initIntro();
  });
})();
