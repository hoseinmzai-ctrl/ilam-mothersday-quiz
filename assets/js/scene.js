/*
 * صحنهٔ سه‌بعدی تزئینی و حرکت‌های وابسته به اسکرول — بدون هیچ کتابخانه یا CDN.
 * - خطوط انرژی و ذره‌های نور با تصویرسازی پرسپکتیو روی Canvas 2D؛ دوربین با اسکرول جلو می‌رود و می‌چرخد.
 * - هر فصل متغیرهای CSS به نام --p (موقعیت نسبت به مرکز صفحه) و --in (میزان ورود) می‌گیرد.
 * - در حالت آزمون/نتیجه (body.mode-app) صحنه کاملاً متوقف می‌شود.
 * - با prefers-reduced-motion فقط یک تصویر ثابت کشیده می‌شود و عناصر بدون حرکت نمایش داده می‌شوند.
 */
(function () {
  "use strict";
  var body = document.body;
  var reduce = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  var mobile = window.matchMedia && window.matchMedia("(max-width: 760px), (pointer: coarse)").matches;
  var chapters = Array.prototype.slice.call(document.querySelectorAll("[data-chapter]"));
  var landing = document.getElementById("landing");
  var backdrop = document.querySelector(".backdrop");
  if (reduce) body.classList.add("no-motion");

  /* ---------- متغیرهای اسکرول برای فصل‌ها ---------- */
  var scrollQueued = false;
  function updateScroll() {
    scrollQueued = false;
    if (body.classList.contains("mode-app")) return;
    var vh = window.innerHeight || 1;
    chapters.forEach(function (c) {
      var r = c.getBoundingClientRect();
      var p = reduce ? 0 : ((vh / 2) - (r.top + r.height / 2)) / vh;
      var inn = reduce ? 1 : Math.min(1, Math.max(0, (vh - r.top) / (vh * 0.75)));
      c.style.setProperty("--p", p.toFixed(4));
      c.style.setProperty("--in", inn.toFixed(4));
    });
    // نزدیک فرم ثبت‌نام، پس‌زمینه کم‌رنگ می‌شود تا تمرکز روی فرم باشد
    if (landing && backdrop) {
      var lr = landing.getBoundingClientRect();
      var fade = Math.min(1, Math.max(0, (vh - lr.bottom) / (vh * 0.6)));
      backdrop.style.opacity = String(1 - fade * 0.65);
    }
  }
  function queueScroll() { if (!scrollQueued) { scrollQueued = true; requestAnimationFrame(updateScroll); } }
  window.addEventListener("scroll", queueScroll, { passive: true });
  window.addEventListener("resize", queueScroll);
  updateScroll();

  /* ---------- دکمه‌های «ورود به آزمون» ---------- */
  var intro = document.getElementById("screen-intro");
  var cta = document.getElementById("cta-float");
  Array.prototype.forEach.call(document.querySelectorAll('a[href="#register"]'), function (a) {
    a.addEventListener("click", function (e) {
      var target = document.getElementById("register");
      if (!target) return;
      e.preventDefault();
      target.scrollIntoView({ behavior: reduce ? "auto" : "smooth", block: "start" });
      setTimeout(function () {
        var f = document.getElementById("f-first");
        if (f && !f.disabled) f.focus({ preventScroll: true });
      }, reduce ? 0 : 700);
    });
  });
  if (cta && intro && "IntersectionObserver" in window) {
    new IntersectionObserver(function (entries) {
      cta.classList.toggle("is-hidden", entries[0].isIntersecting);
    }, { threshold: 0.15 }).observe(intro);
  }

  /* ---------- صحنهٔ Canvas ---------- */
  var canvas = document.getElementById("scene");
  var ctx = null;
  try { ctx = canvas && canvas.getContext("2d"); } catch (e) { ctx = null; }
  if (!ctx) return; // جایگزین: فقط نورهای CSS

  var DPR = Math.min(window.devicePixelRatio || 1, mobile ? 1.25 : 1.75);
  var W = 0, H = 0, F = 1;
  function resize() {
    W = canvas.clientWidth; H = canvas.clientHeight;
    canvas.width = Math.round(W * DPR); canvas.height = Math.round(H * DPR);
    ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
    F = Math.min(W, H) * 0.95;
    if (reduce) draw(0);
  }

  // تولید قطعیِ شبه‌تصادفی تا صحنه در هر بار بارگذاری یکسان باشد
  var seed = 7;
  function rnd() { seed = (seed * 16807) % 2147483647; return (seed - 1) / 2147483646; }

  var LINES = mobile ? 7 : 13, PTS = mobile ? 34 : 64, DOTS = mobile ? 22 : 60;
  var lines = [], dots = [];
  for (var i = 0; i < LINES; i++) {
    var kind = i % 6 === 2 ? "red" : (i % 6 === 5 ? "gold" : "blue");
    lines.push({
      z: 1.6 + rnd() * 5.5, y: -0.55 + rnd() * 1.1, amp: 0.07 + rnd() * 0.18,
      freq: 1.2 + rnd() * 2.4, speed: 0.18 + rnd() * 0.35, phase: rnd() * 6.28, tilt: -0.25 + rnd() * 0.5, kind: kind
    });
  }
  for (var j = 0; j < DOTS; j++) {
    dots.push({ x: -2.2 + rnd() * 4.4, y: -1.3 + rnd() * 2.6, z: 1 + rnd() * 8, s: 0.6 + rnd() * 1.4, v: 0.02 + rnd() * 0.05 });
  }
  var COLORS = { blue: "110,150,255", red: "255,92,72", gold: "232,196,128" };

  var camZ = 0, pitch = 0, yaw = 0, tYaw = 0, tPitchPtr = 0;
  function project(x, y, z) {
    // چرخش حول محور Y (yaw) و X (pitch)
    var cy = Math.cos(yaw), sy = Math.sin(yaw), cp = Math.cos(pitch), sp = Math.sin(pitch);
    var x1 = x * cy - z * sy, z1 = x * sy + z * cy;
    var y1 = y * cp - z1 * sp, z2 = y * sp + z1 * cp;
    var zz = z2 - camZ;
    if (zz < 0.35) return null;
    return { x: W / 2 + (x1 / zz) * F, y: H / 2 + (y1 / zz) * F, z: zz };
  }

  function scrollProgress() {
    if (!landing) return 0;
    var max = Math.max(1, landing.offsetHeight - window.innerHeight);
    return Math.min(1, Math.max(0, window.scrollY / max));
  }

  function draw(t) {
    var sp = reduce ? 0.15 : scrollProgress();
    camZ = sp * 2.2;
    pitch = -0.08 + sp * 0.42 + tPitchPtr;
    yaw += (tYaw - yaw) * 0.05;
    ctx.clearRect(0, 0, W, H);
    ctx.globalCompositeOperation = "lighter";
    ctx.lineCap = "round";

    for (var i = 0; i < lines.length; i++) {
      var L = lines[i], prev = null, first = true;
      var depthFade = Math.max(0, Math.min(1, (L.z - camZ) / 2.5));
      var alpha = (L.kind === "blue" ? 0.34 : 0.45) * depthFade;
      if (alpha < 0.02) continue;
      ctx.beginPath();
      for (var k = 0; k < PTS; k++) {
        var u = k / (PTS - 1), x = -2.4 + u * 4.8;
        var y = L.y + L.tilt * x * 0.3 + Math.sin(x * L.freq + t * L.speed + L.phase) * L.amp
              + Math.sin(x * 0.7 - t * 0.12) * 0.05;
        var z = L.z + Math.cos(x * 0.9 + L.phase) * 0.35;
        var p = project(x, y, z);
        if (!p) { first = true; continue; }
        if (first) { ctx.moveTo(p.x, p.y); first = false; } else ctx.lineTo(p.x, p.y);
        prev = p;
      }
      if (!prev) continue;
      var w = Math.max(0.6, 2.6 / prev.z);
      ctx.strokeStyle = "rgba(" + COLORS[L.kind] + "," + (alpha * 0.35).toFixed(3) + ")";
      ctx.lineWidth = w * 4; ctx.stroke(); // هالهٔ نور
      ctx.strokeStyle = "rgba(" + COLORS[L.kind] + "," + alpha.toFixed(3) + ")";
      ctx.lineWidth = w; ctx.stroke();
    }

    for (var d = 0; d < dots.length; d++) {
      var D = dots[d];
      var dy = reduce ? D.y : ((D.y + t * D.v + 1.3) % 2.6) - 1.3;
      var q = project(D.x, dy, D.z);
      if (!q) continue;
      var r = Math.max(0.5, D.s * 2.2 / q.z);
      var a = Math.max(0, Math.min(0.85, 1.6 / q.z));
      ctx.fillStyle = "rgba(220,230,255," + a.toFixed(3) + ")";
      ctx.beginPath(); ctx.arc(q.x, q.y, r, 0, 6.2832); ctx.fill();
    }
    ctx.globalCompositeOperation = "source-over";
  }

  // حرکت بسیار ملایم با نشانگر موس (فقط رایانه)
  if (!mobile && !reduce) {
    window.addEventListener("pointermove", function (e) {
      tYaw = ((e.clientX / (W || 1)) - 0.5) * 0.12;
      tPitchPtr = ((e.clientY / (H || 1)) - 0.5) * 0.05;
    }, { passive: true });
  }

  var raf = 0, last = 0, t0 = performance.now();
  var frameGap = mobile ? 1000 / 30 : 0; // موبایل: حداکثر ۳۰ فریم برای صرفه‌جویی در باتری
  function loop(now) {
    raf = 0;
    if (body.classList.contains("mode-app") || document.hidden) return; // توقف کامل در آزمون
    if (now - last >= frameGap) { last = now; draw((now - t0) / 1000); }
    raf = requestAnimationFrame(loop);
  }
  function start() {
    if (reduce) { draw(0); return; }
    if (!raf && !body.classList.contains("mode-app") && !document.hidden) raf = requestAnimationFrame(loop);
  }
  function stop() { if (raf) { cancelAnimationFrame(raf); raf = 0; } }

  window.addEventListener("resize", resize);
  document.addEventListener("visibilitychange", function () { if (document.hidden) stop(); else start(); });
  new MutationObserver(function () {
    if (body.classList.contains("mode-app")) { stop(); ctx.clearRect(0, 0, W, H); }
    else { updateScroll(); start(); }
  }).observe(body, { attributes: true, attributeFilter: ["class"] });

  resize();
  start();
})();
