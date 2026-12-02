(function () {
  "use strict";
  var CFG = window.QUIZ_CONFIG || {};
  var REFRESH_MS = 30000;
  var $ = function (id) { return document.getElementById(id); };
  var board = [];
  var busy = false;

  function fa(n) { return String(n).replace(/\d/g, function (d) { return "۰۱۲۳۴۵۶۷۸۹"[d]; }); }
  function norm(s) { return String(s || "").replace(/[يى]/g, "ی").replace(/ك/g, "ک").replace(/[‌\s]+/g, " ").trim().toLowerCase(); }

  var api = window.QUIZ_API || {
    available: function () { return !!CFG.ENDPOINT; },
    call: function (payload) {
      return fetch(CFG.ENDPOINT, {
        method: "POST", headers: { "Content-Type": "text/plain;charset=utf-8" },
        body: JSON.stringify(payload), redirect: "follow", cache: "no-store"
      }).then(function (r) { if (!r.ok) throw new Error("http"); return r.json(); });
    }
  };

  function renderStats() {
    $("st-count").textContent = fa(board.length);
    if (!board.length) { $("st-top").textContent = "–"; $("st-avg").textContent = "–"; return; }
    var sum = board.reduce(function (s, b) { return s + b.score; }, 0);
    $("st-top").textContent = fa(board[0].score);
    $("st-avg").textContent = fa((Math.round(sum / board.length * 10) / 10).toString()).replace(".", "٫");
  }

  function renderPodium() {
    var box = $("podium");
    box.innerHTML = "";
    if (!board.length) { box.hidden = true; return; }
    // جایگاه‌های ۱ تا ۳ (هم‌امتیازها کنار هم)
    var has = function (r) { return board.some(function (b) { return b.rank === r; }); };
    // اگر هر سه جایگاه باشد: دوم، اول، سوم (اول در وسط)؛ وگرنه به ترتیب از راست
    var order = (has(1) && has(2) && has(3)) ? [2, 1, 3] : [1, 2, 3];
    var any = false, shown = 0;
    order.forEach(function (r) {
      var people = board.filter(function (b) { return b.rank === r; });
      if (!people.length) return; // در تساوی، رتبهٔ بعدی وجود ندارد (مثلاً ۱، ۲، ۲، ۴)
      shown++;
      var el = document.createElement("div");
      el.className = "podium__item podium__item--" + r;
      var medal = document.createElement("div"); medal.className = "podium__medal"; medal.textContent = fa(r);
      var names = document.createElement("div"); names.className = "podium__names";
      var score = document.createElement("div"); score.className = "podium__score";
      if (people.length) {
        any = true;
        names.textContent = people.map(function (p) { return p.name; }).join("، ");
        score.textContent = fa(people[0].score) + " از ۳۰" + (people.length > 1 ? " · " + fa(people.length) + " نفر هم‌امتیاز" : "");
      } else { names.textContent = "—"; }
      el.appendChild(medal); el.appendChild(names); el.appendChild(score);
      box.appendChild(el);
    });
    box.style.gridTemplateColumns = "repeat(" + Math.max(shown, 1) + ", 1fr)";
    box.hidden = !any;
  }

  function renderRows() {
    var q = norm($("search").value);
    var body = $("rows");
    body.innerHTML = "";
    var list = q ? board.filter(function (b) { return norm(b.name).indexOf(q) !== -1; }) : board;
    list.forEach(function (b) {
      var tr = document.createElement("tr");
      if (b.rank <= 3) tr.className = "top-" + b.rank;
      if (q) tr.className += " is-hit";
      [fa(b.rank), b.name, fa(b.score)].forEach(function (v) { var td = document.createElement("td"); td.textContent = v; tr.appendChild(td); });
      body.appendChild(tr);
    });
    if (!list.length) {
      var tr = document.createElement("tr"), td = document.createElement("td");
      td.colSpan = 3; td.textContent = q ? "نامی با این عبارت پیدا نشد." : "هنوز نتیجه‌ای ثبت نشده است.";
      tr.appendChild(td); body.appendChild(tr);
    }
  }

  var PASS_KEY = "fatima_results_pass";
  var password = "";
  try { password = sessionStorage.getItem(PASS_KEY) || ""; } catch (e) { password = ""; }

  function showLogin(msg) {
    password = "";
    try { sessionStorage.removeItem(PASS_KEY); } catch (e) { /* ignore */ }
    $("results").hidden = true; $("login").hidden = false;
    $("login-error").textContent = msg || ""; $("login-error").hidden = !msg;
    $("btn-login").disabled = false; $("btn-login").textContent = "ورود";
    $("password").value = ""; $("password").focus();
  }

  function load() {
    if (busy || !password) return;
    if (!api.available()) { $("updated").textContent = "اتصال به محل ثبت نتایج تنظیم نشده است."; return; }
    busy = true; $("btn-refresh").disabled = true;
    api.call({ action: "adminBoard", password: password }).then(function (res) {
      busy = false; $("btn-refresh").disabled = false;
      if (res && res.error === "BAD_PASSWORD") { showLogin("رمز نادرست است."); return; }
      if (!res || !res.ok || !Array.isArray(res.board)) { $("updated").textContent = "دریافت نتایج ممکن نشد؛ دوباره تلاش می‌شود."; return; }
      try { sessionStorage.setItem(PASS_KEY, password); } catch (e) { /* ignore */ }
      $("login").hidden = true; $("results").hidden = false;
      board = res.board;
      renderStats(); renderPodium(); renderRows();
      var t = new Date();
      $("updated").textContent = "آخرین به‌روزرسانی: " + fa(t.toLocaleTimeString("fa-IR", { hour: "2-digit", minute: "2-digit", second: "2-digit" }).replace(/[۰-۹]/g, function (d) { return d; }));
    }, function () {
      busy = false; $("btn-refresh").disabled = false;
      if (!$("login").hidden) { $("btn-login").disabled = false; $("btn-login").textContent = "ورود"; $("login-error").textContent = "ارتباط با سرور برقرار نشد."; $("login-error").hidden = false; return; }
      $("updated").textContent = "ارتباط با سرور برقرار نشد؛ اتصال اینترنت را بررسی کنید. دوباره تلاش می‌شود.";
    });
  }

  document.addEventListener("DOMContentLoaded", function () {
    $("btn-refresh").addEventListener("click", load);
    $("search").addEventListener("input", renderRows);
    $("btn-logout").addEventListener("click", function () { board = []; $("rows").innerHTML = ""; showLogin(""); });
    $("login-form").addEventListener("submit", function (e) {
      e.preventDefault();
      var p = $("password").value;
      if (!p) return;
      password = p;
      $("login-error").hidden = true;
      $("btn-login").disabled = true; $("btn-login").textContent = "در حال بررسی…";
      load();
    });
    if (password) { $("login").hidden = true; $("results").hidden = false; load(); }
    else $("password").focus();
    setInterval(function () { if (!document.hidden) load(); }, REFRESH_MS);
    document.addEventListener("visibilitychange", function () { if (!document.hidden) load(); });
  });
})();
