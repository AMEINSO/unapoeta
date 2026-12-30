/* Workshop add-ons: Softmax 3D visualization, 3D elements, task timers and activities. */
(function () {
  "use strict";

  /* True while a full-screen overlay (Activity or AI Mafia) covers the page. Checked at most 4 times a second. */
  var overlayOn = (function () {
    var t = -1e9,
      on = false;
    return function (now) {
      if (now - t >= 250 || now < t) {
        t = now;
        on = false;
        var sr = document.querySelector(".showreelRevealContainer");
        if (sr) {
          var cs = window.getComputedStyle(sr),
            cp = cs.clipPath || cs.webkitClipPath || "none",
            mm = cp.match(/(-?[\d.]+)%/);
          if (parseFloat(cs.opacity) > 0.5 && (!mm || parseFloat(mm[1]) < 4))
            on = true;
        }
        if (!on) {
          var mf = document.querySelector(".mafiaRevealContainer");
          if (mf && mf.classList.contains("is-open")) on = true;
        }
      }
      return on;
    };
  })();

  /* ===================== Softmax 3D visualization ===================== */
  var cv = document.getElementById("softmaxCanvas");
  if (cv) {
    var ctx = cv.getContext("2d");
    var W = 0,
      H = 0,
      DPR = 1,
      yaw = -0.55,
      pitch = 0.24,
      drag = false,
      lx = 0,
      ly = 0,
      seen = false,
      t0 = performance.now(),
      lastStep = -1,
      hoverWord = -1,
      pickWord = -1,
      moved = false,
      downX = 0,
      downY = 0,
      hits = [];
    var steps = document.querySelectorAll(".softmaxStep");
    var Qc = "#1f6fd0",
      Kc = "#2b3a44",
      Vc = "#b86a00",
      Hi = "#11181d";
    var O = [0, 0, 0];
    var Q = [0.95, 2.0, 0.45];
    var words = [
      { w: "moon", p: 0.62, k: [1.8, 1.75, 0.1] },
      { w: "light", p: 0.14, k: [2.3, 0.55, 0.6] },
      { w: "night", p: 0.11, k: [1.3, 0.0, 1.4] },
      { w: "star", p: 0.08, k: [0.55, 1.1, 1.9] },
      { w: "sun", p: 0.05, k: [2.1, -0.8, -0.3] }
    ];

    function rot(p) {
      var cy = Math.cos(yaw),
        sy = Math.sin(yaw),
        cp = Math.cos(pitch),
        sp = Math.sin(pitch);
      var x = p[0] * cy - p[2] * sy;
      var z = p[0] * sy + p[2] * cy;
      var y = p[1] * cp - z * sp;
      var z2 = p[1] * sp + z * cp;
      return [x, y, z2];
    }
    function proj(p) {
      var r = rot(p);
      var f = Math.min(W, H * 1.25) * 1.42;
      var s = f / Math.max(2, 10.5 + r[2]);
      return {
        x: W * 0.54 + (r[0] - 0.85) * s,
        y: H * 0.55 - r[1] * s,
        z: r[2],
        s: s
      };
    }
    function clamp(v, a, b) {
      return v < a ? a : v > b ? b : v;
    }
    function ease(v) {
      v = clamp(v, 0, 1);
      return v * v * (3 - 2 * v);
    }
    function seg(a, b, w, color, alpha) {
      ctx.globalAlpha = alpha;
      ctx.strokeStyle = color;
      ctx.lineWidth = w;
      ctx.lineCap = "round";
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
      ctx.stroke();
      ctx.globalAlpha = 1;
    }
    function dot(a, r, color, alpha) {
      ctx.globalAlpha = alpha;
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.arc(a.x, a.y, r, 0, Math.PI * 2);
      ctx.fill();
      ctx.globalAlpha = 1;
    }
    function label(text, x, y, color, alpha, size, align, weight) {
      ctx.globalAlpha = alpha;
      ctx.fillStyle = color;
      ctx.font =
        (weight || 500) +
        " " +
        Math.round(size) +
        "px Arial, Helvetica, sans-serif";
      ctx.textAlign = align || "left";
      ctx.textBaseline = "middle";
      ctx.fillText(text, x, y);
      ctx.globalAlpha = 1;
    }
    function hitAt(x, y) {
      for (var i = hits.length - 1; i >= 0; i--) {
        var r = hits[i];
        if (x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h) {
          return r.i;
        }
      }
      return -1;
    }
    function canvasPos(e) {
      var b = cv.getBoundingClientRect();
      return { x: e.clientX - b.left, y: e.clientY - b.top };
    }

    var rectAt = 0,
      rectW = 0,
      rectH = 0;
    function draw(now) {
      /* Measure only now and then: no layout read on every frame. */
      if (!rectW || now - rectAt > 300 || now < rectAt) {
        var rect = cv.getBoundingClientRect();
        rectW = rect.width;
        rectH = rect.height;
        rectAt = now;
      }
      if (rectW < 10 || rectH < 10) return;
      DPR = Math.min(window.devicePixelRatio || 1, rectW > 620 ? 1.5 : 2);
      if (W !== Math.round(rectW) || H !== Math.round(rectH)) {
        W = Math.round(rectW);
        H = Math.round(rectH);
        cv.width = Math.round(W * DPR);
        cv.height = Math.round(H * DPR);
      }
      ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
      ctx.clearRect(0, 0, W, H);

      var phase = ((now - t0) % 10000) / 10000;
      var step = phase < 0.24 ? 0 : phase < 0.48 ? 1 : phase < 0.68 ? 2 : 3;
      if (step !== lastStep) {
        lastStep = step;
        for (var q1 = 0; q1 < steps.length; q1++) {
          steps[q1].classList.toggle("is-on", q1 === step);
        }
      }
      var pScore = ease(phase / 0.2);
      var pSoft = ease((phase - 0.24) / 0.14);
      var pPick = ease((phase - 0.48) / 0.12);
      var pVal = ease((phase - 0.68) / 0.16);
      var base = Math.max(12, W * 0.02);
      hits.length = 0;

      var o = proj(O);
      var qp = proj(Q);
      var ks = words.map(function (d, wi) {
        return {
          d: d,
          i: wi,
          k: proj(d.k),
          v: proj([d.k[0], d.k[1] + (0.15 + d.p * 1.15) * pVal, d.k[2]])
        };
      });

      var axes = [
        { direction: [1, 0, 0], length: 4 },
        { direction: [0, 1, 0], length: 4 },
        { direction: [0, 0, 1], length: 4 }
      ];
      axes.forEach(function (axis) {
        var end = axis.direction.map(function (value) {
          return value * axis.length;
        });
        var start = end.map(function (value) {
          return -value;
        });
        var a = proj(start);
        var b = proj(end);
        var dx = b.x - a.x;
        var dy = b.y - a.y;
        var length = Math.sqrt(dx * dx + dy * dy);
        var tickX = (-dy / length) * 4;
        var tickY = (dx / length) * 4;

        seg(a, b, 1.4, Kc, 0.88);
        [-3, -2, -1, 1, 2, 3].forEach(function (step) {
          var point = proj(
            axis.direction.map(function (value) {
              return value * step;
            })
          );
          seg(
            { x: point.x - tickX, y: point.y - tickY },
            { x: point.x + tickX, y: point.y + tickY },
            1.2,
            Kc,
            0.92
          );
        });
      });

      // K arrows and attention lines (far to near)
      ks
        .slice()
        .sort(function (a, b) {
          return a.k.z - b.k.z;
        })
        .forEach(function (n) {
          var chosen = n.i === 0;
          var isPick = chosen && pPick > 0;
          var hot = n.i === hoverWord || n.i === pickWord;
          var bright = isPick || hot;
          var alphaK = step >= 2 ? (bright ? 1 : 0.55) : 0.88;
          var nodeColor = isPick ? Hi : hot ? Qc : Kc;
          seg(
            qp,
            n.k,
            0.6 + n.d.p * 5.5 * pSoft + (hot ? 1.8 : 0),
            nodeColor,
            Math.min(1, (0.22 + 0.78 * pScore) * alphaK * (hot ? 1.4 : 1))
          );
          seg(o, n.k, hot ? 2.8 : 1.6, nodeColor, 0.95 * alphaK);
          dot(
            n.k,
            Math.max(3.5, base * 0.42) * (hot ? 1.35 : 1),
            nodeColor,
            0.95 * alphaK
          );
          var txt = n.d.w + "  " + Math.round(n.d.p * 100) + "%";
          var lsize = base * (hot ? 1.14 : 1.04);
          var lx = n.k.x + base * 0.7;
          var ly = n.k.y - base * 0.5;
          label(
            txt,
            lx,
            ly,
            isPick ? Hi : hot ? Qc : "#1c262d",
            bright ? 1 : 0.95 * alphaK,
            lsize,
            "left",
            bright ? 700 : 500
          );
          var tw = ctx.measureText(txt).width;
          hits.push({
            i: n.i,
            x: lx - 8,
            y: ly - lsize * 0.85,
            w: tw + 16,
            h: lsize * 1.7
          });
          if (pVal > 0.01) {
            seg(
              n.k,
              n.v,
              1.2 + (chosen ? n.d.p * 5 : 0),
              Vc,
              (chosen ? 0.95 : 0.35) * pVal
            );
            dot(n.v, Math.max(2.5, base * 0.28), Vc, (chosen ? 0.95 : 0.4) * pVal);
            if (chosen) {
              label(
                "V",
                n.v.x + base * 0.6,
                n.v.y - base * 0.4,
                Vc,
                pVal,
                base * 1.1
              );
            }
          }
        });

      // Q arrow from origin
      seg(o, qp, 2.4, Qc, 0.95);
      dot(qp, Math.max(4.5, base * 0.5), Qc, 1);
      label(
        "Q",
        qp.x + base * 0.75,
        qp.y - base * 1.0,
        Qc,
        1,
        base * 1.3,
        "left",
        700
      );
      label(
        '"I saw the ___"',
        qp.x + base * 0.75,
        qp.y + base * 1.25,
        Qc,
        0.95,
        base * 0.95,
        "left",
        500
      );
      dot(o, Math.max(2.5, base * 0.26), Kc, 0.75);

      // Softmax bar chart (screen space, bottom left)
      if (pSoft > 0.01) {
        var rows = words.length;
        var rowH = base * 1.55;
        var bx = W * 0.035;
        var by = H - base * 1.3 - rows * rowH;
        var maxW = Math.min(W * 0.22, base * 15);
        var barX = bx + base * 5.2;
        label(
          "SOFTMAX \u2192 PROBABILITY",
          bx,
          by - base * 1.15,
          Kc,
          0.92 * pSoft,
          base * 0.86,
          "left",
          600
        );
        for (var i = 0; i < rows; i++) {
          var d2 = words[i];
          var ch = d2.w === "moon";
          var bh = i === hoverWord || i === pickWord;
          var y2 = by + i * rowH;
          var a2 = (ch || bh ? 1 : 0.8) * pSoft;
          var tc = ch ? Hi : bh ? Qc : Kc;
          label(d2.w, bx, y2, tc, a2, base * 0.9, "left", bh || ch ? 700 : 500);
          ctx.globalAlpha = 0.14 * a2;
          ctx.fillStyle = "#14181c";
          ctx.fillRect(barX, y2 - base * 0.28, maxW, base * 0.56);
          ctx.globalAlpha = a2;
          ctx.fillStyle = ch ? Vc : bh ? Qc : "#7c909c";
          ctx.fillRect(
            barX,
            y2 - base * 0.28,
            maxW * (d2.p / 0.62) * pSoft,
            base * 0.56
          );
          ctx.globalAlpha = 1;
          label(
            Math.round(d2.p * 100 * pSoft) + "%",
            barX + maxW + base * 0.6,
            y2,
            ch ? Hi : bh ? Qc : Kc,
            a2,
            base * 0.86,
            "left",
            bh || ch ? 700 : 500
          );
          hits.push({
            i: i,
            x: bx - 8,
            y: y2 - rowH * 0.45,
            w: maxW + base * 9,
            h: rowH * 0.9
          });
        }
      }

      // Output when V is added
      if (pVal > 0.01) {
        label(
          "OUTPUT \u2192 VALUE (V) JOINS THE LINE",
          W * 0.04,
          H * 0.075,
          Vc,
          0.95 * pVal,
          base * 0.86,
          "left",
          600
        );
        label(
          "\u2192  I saw the moon",
          W * 0.04,
          H * 0.075 + base * 2.1,
          Hi,
          pVal,
          base * 1.55,
          "left",
          700
        );
      }
    }

    // Stop the template "hold to load the next page" timer on the canvas.
    cv.addEventListener("mousedown", function (e) {
      e.stopPropagation();
    });
    cv.addEventListener(
      "touchstart",
      function (e) {
        e.stopPropagation();
      },
      { passive: true }
    );
    cv.addEventListener("pointerdown", function (e) {
      e.stopPropagation();
      drag = true;
      moved = false;
      downX = e.clientX;
      downY = e.clientY;
      lx = e.clientX;
      ly = e.clientY;
      hoverWord = -1;
      cv.style.cursor = "grabbing";
      if (cv.setPointerCapture) cv.setPointerCapture(e.pointerId);
    });
    cv.addEventListener("pointermove", function (e) {
      if (drag) {
        if (
          Math.abs(e.clientX - downX) + Math.abs(e.clientY - downY) >
          5
        ) {
          moved = true;
        }
        yaw += (e.clientX - lx) * 0.008;
        pitch = clamp(pitch + (e.clientY - ly) * 0.006, -0.75, 0.9);
        lx = e.clientX;
        ly = e.clientY;
        return;
      }
      var p = canvasPos(e);
      var h = hitAt(p.x, p.y);
      if (h !== hoverWord) hoverWord = h;
      cv.style.cursor = h >= 0 ? "pointer" : "grab";
    });
    function endDrag(e) {
      if (drag && !moved && e && typeof e.clientX === "number") {
        var p = canvasPos(e);
        var h = hitAt(p.x, p.y);
        if (h >= 0) {
          pickWord = h === pickWord ? -1 : h;
        } else {
          pickWord = -1;
        }
        hoverWord = h;
      }
      drag = false;
      moved = false;
      cv.style.cursor = hoverWord >= 0 ? "pointer" : "grab";
    }
    cv.addEventListener("pointerup", endDrag);
    cv.addEventListener("pointercancel", function () {
      drag = false;
      moved = false;
      cv.style.cursor = "grab";
    });
    cv.addEventListener("pointerleave", function () {
      if (!drag) {
        hoverWord = -1;
        cv.style.cursor = "grab";
      }
    });

    cv.__draw = draw;
    if ("IntersectionObserver" in window) {
      new IntersectionObserver(
        function (es) {
          seen = es[0].isIntersecting;
          if (seen) draw(performance.now());
        },
        { threshold: 0.05 }
      ).observe(cv);
    } else {
      seen = true;
    }
    var lastDraw = 0;
    function frame(now) {
      /* Draw at most 30 times a second, only when the canvas is on screen and no overlay covers it. */
      if (seen && !overlayOn(now) && now - lastDraw >= 30) {
        lastDraw = now;
        draw(now);
      }
      requestAnimationFrame(frame);
    }
    requestAnimationFrame(frame);
  }

  /* ===================== Task timers (5 minutes each) with ringtone ===================== */
  var actx = null;
  function ensureCtx() {
    if (!actx) {
      var AC = window.AudioContext || window.webkitAudioContext;
      if (AC) actx = new AC();
    }
    if (actx && actx.state === "suspended") actx.resume();
  }
  function beep(freq, start, dur, vol) {
    var o = actx.createOscillator();
    var g = actx.createGain();
    o.type = "triangle";
    o.frequency.value = freq;
    g.gain.setValueAtTime(0.0001, start);
    g.gain.exponentialRampToValueAtTime(vol, start + 0.02);
    g.gain.exponentialRampToValueAtTime(0.0001, start + dur);
    o.connect(g);
    g.connect(actx.destination);
    o.start(start);
    o.stop(start + dur + 0.05);
  }
  function ringOnce() {
    if (!actx) return;
    var t = actx.currentTime + 0.03;
    for (var i = 0; i < 4; i++) {
      beep(i === 3 ? 1175 : 880, t + i * 0.26, 0.19, 0.28);
    }
  }

  /* One timer per task. The timer flips only the cards in its own scope. */
  function makeTimer(group) {
    var timerEl = group.querySelector("[data-act-timer]");
    var startBtn = group.querySelector("[data-act-start]");
    var resetBtn = group.querySelector("[data-act-reset]");
    if (!timerEl || !startBtn) return;
    var scope =
      group.closest("[data-act-scope]") ||
      group.closest(".actSection") ||
      group.closest(".activityOverlay") ||
      group.parentNode;
    var cards = scope ? scope.querySelectorAll("[data-act-card]") : [];
    var TOTAL = (parseInt(group.getAttribute("data-act-minutes") || "5", 10) || 5) * 60000;
    var left = TOTAL,
      endAt = 0,
      running = false,
      tickId = null,
      ringId = null,
      ringCount = 0;

    function flipCards(on) {
      for (var i = 0; i < cards.length; i++) {
        cards[i].classList[on ? "add" : "remove"]("is-flipped");
      }
    }
    function fmt(ms) {
      var s = Math.max(0, Math.ceil(ms / 1000));
      var m = Math.floor(s / 60);
      s = s % 60;
      return (m < 10 ? "0" + m : m) + ":" + (s < 10 ? "0" + s : s);
    }
    function paint() {
      timerEl.textContent = left <= 0 ? "TIME UP" : fmt(left);
      timerEl.classList.toggle("is-up", left <= 0);
    }
    function setStartLabel() {
      startBtn.textContent = running ? "PAUSE" : left > 0 && left < TOTAL ? "RESUME" : "START";
      startBtn.classList.toggle("is-running", running);
    }
    function stopRing() {
      if (ringId) {
        clearInterval(ringId);
        ringId = null;
      }
    }
    function startRing() {
      stopRing();
      ensureCtx();
      if (!actx) return;
      ringOnce();
      ringCount = 0;
      ringId = setInterval(function () {
        ringCount++;
        if (ringCount > 22) {
          stopRing();
          return;
        }
        ringOnce();
      }, 1500);
    }
    function stopTick() {
      if (tickId) {
        clearInterval(tickId);
        tickId = null;
      }
    }
    function tick() {
      left = Math.max(0, endAt - Date.now());
      if (left <= 0) {
        stopTick();
        running = false;
        left = 0;
        paint();
        setStartLabel();
        startRing();
        flipCards(true);
        return;
      }
      paint();
    }
    startBtn.addEventListener("click", function () {
      if (running) {
        left = Math.max(0, endAt - Date.now());
        stopTick();
        running = false;
        paint();
        setStartLabel();
        return;
      }
      stopRing();
      if (left <= 0) {
        left = TOTAL;
        flipCards(false);
      }
      ensureCtx();
      endAt = Date.now() + left;
      running = true;
      stopTick();
      tickId = setInterval(tick, 200);
      paint();
      setStartLabel();
    });
    if (resetBtn) {
      resetBtn.addEventListener("click", function () {
        stopTick();
        stopRing();
        running = false;
        left = TOTAL;
        endAt = 0;
        flipCards(false);
        paint();
        setStartLabel();
      });
    }
    paint();
    setStartLabel();
  }
  var timerGroups = document.querySelectorAll("[data-act-timer-group]");
  for (var ti = 0; ti < timerGroups.length; ti++) makeTimer(timerGroups[ti]);

  var closeBtn = document.querySelector(".actClose");
  var overlay = document.querySelector(".showreelRevealContainer .activityOverlay");
  if (closeBtn) {
    closeBtn.addEventListener("click", function () {
      if (overlay) overlay.scrollTop = 0;
      var av = document.querySelectorAll(".activityOverlay video");
      for (var i = 0; i < av.length; i++) av[i].pause();
      var v = document.querySelector(".showreelRevealContainer > video");
      if (v) v.click();
    });
  }

  /* ===================== Missing media notes ===================== */
  function watchMedia(mediaId, noteId) {
    var m = document.getElementById(mediaId);
    var note = document.getElementById(noteId);
    if (!m || !note) return;
    var src = m.querySelector("source");
    if (src) {
      src.addEventListener("error", function () {
        note.classList.add("is-on");
      });
    }
    m.addEventListener("error", function () {
      note.classList.add("is-on");
    });
  }
  watchMedia("actClip", "clipMissing");

  /* ===================== 3D elements (canvas scenes) ===================== */
  (function () {
    var nodes = document.querySelectorAll("[data-el3d]");
    if (!nodes.length) return;
    var INK = "#14181c",
      BLUE = "#1f6fd0",
      AMBER = "#b86a00",
      STEEL = "#7c909c",
      BLUE_TOP = "#1f6fd0",
      BLUE_SIDE = "#5b93d6",
      BLUE_SIDE2 = "#3f7fce",
      AMBER_TOP = "#b86a00",
      AMBER_SIDE = "#d08a2e",
      AMBER_SIDE2 = "#c07a1a";
    var items = [];
    Array.prototype.forEach.call(nodes, function (el, idx) {
      var cv = document.createElement("canvas");
      cv.setAttribute("aria-hidden", "true");
      el.appendChild(cv);
      items.push({
        el: el,
        cv: cv,
        ctx: cv.getContext("2d"),
        W: 0,
        H: 0,
        DPR: 1,
        seen: false,
        active: false,
        lastDraw: 0,
        w: 0,
        h: 0,
        phase: idx * 1.3
      });
    });

    function rot(p, yaw, pitch) {
      var cy = Math.cos(yaw),
        sy = Math.sin(yaw),
        cp = Math.cos(pitch),
        sp = Math.sin(pitch);
      var x = p[0] * cy - p[2] * sy;
      var z = p[0] * sy + p[2] * cy;
      var y = p[1] * cp - z * sp;
      var z2 = p[1] * sp + z * cp;
      return [x, y, z2];
    }
    function view(it, yaw, pitch, zoom, dy) {
      var w = it.W,
        h = it.H,
        dist = 9;
      return {
        W: w,
        H: h,
        cx: w * 0.5,
        cy: h * 0.52 + (dy || 0) * h,
        yaw: yaw,
        pitch: pitch,
        dist: dist,
        focal: Math.min(w, h) * dist * 0.13 * (zoom || 1),
        p: function (pt) {
          var r = rot(pt, this.yaw, this.pitch);
          var s = this.focal / Math.max(1.5, this.dist + r[2]);
          return { x: this.cx + r[0] * s, y: this.cy - r[1] * s, z: r[2], s: s };
        }
      };
    }
    function fontPx(it, f) {
      return Math.max(9, Math.min(it.W, it.H) * (f || 0.05));
    }
    function seg(ctx, a, b, w, color, alpha) {
      ctx.globalAlpha = alpha;
      ctx.strokeStyle = color;
      ctx.lineWidth = w;
      ctx.lineCap = "round";
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
      ctx.stroke();
      ctx.globalAlpha = 1;
    }
    function dot(ctx, p, rw, color, alpha, ring) {
      var r = Math.max(1.2, rw * p.s);
      if (ring) {
        ctx.globalAlpha = Math.max(0, Math.min(1, alpha * 0.35));
        ctx.strokeStyle = color;
        ctx.lineWidth = 1.4;
        ctx.beginPath();
        ctx.arc(p.x, p.y, r * (1.7 + ring), 0, Math.PI * 2);
        ctx.stroke();
      }
      ctx.globalAlpha = alpha;
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.arc(p.x, p.y, r, 0, Math.PI * 2);
      ctx.fill();
      ctx.globalAlpha = 1;
    }
    function text(ctx, str, x, y, color, alpha, px, align, weight, family) {
      ctx.globalAlpha = alpha;
      ctx.fillStyle = color;
      ctx.font =
        (weight || 700) +
        " " +
        Math.round(px) +
        "px " +
        (family || "Arial, Helvetica, sans-serif");
      ctx.textAlign = align || "left";
      ctx.textBaseline = "middle";
      ctx.fillText(str, x, y);
      ctx.globalAlpha = 1;
    }
    function poly(ctx, pts, fill, stroke, lw, alpha) {
      ctx.beginPath();
      pts.forEach(function (p, i) {
        i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y);
      });
      ctx.closePath();
      if (fill) {
        ctx.globalAlpha = alpha;
        ctx.fillStyle = fill;
        ctx.fill();
      }
      if (stroke) {
        ctx.globalAlpha = Math.min(1, alpha + 0.25);
        ctx.strokeStyle = stroke;
        ctx.lineWidth = lw || 1;
        ctx.lineJoin = "round";
        ctx.stroke();
      }
      ctx.globalAlpha = 1;
    }
    function box(ctx, st, cx, cz, w, d, y0, y1, topCol, sideCol, sideCol2, alpha) {
      var pts = [];
      for (var xi = -1; xi <= 1; xi += 2) {
        for (var zi = -1; zi <= 1; zi += 2) {
          pts.push(st.p([cx + (xi * w) / 2, y0, cz + (zi * d) / 2]));
          pts.push(st.p([cx + (xi * w) / 2, y1, cz + (zi * d) / 2]));
        }
      }
      // 0 (-,-,base) 1 (-,-,top) 2 (-,+,base) 3 (-,+,top) 4 (+,-,base) 5 (+,-,top) 6 (+,+,base) 7 (+,+,top)
      var faces = [
        { idx: [1, 5, 7, 3], fill: topCol, a: alpha },
        { idx: [0, 4, 5, 1], fill: sideCol, a: alpha * 0.92 },
        { idx: [2, 3, 7, 6], fill: sideCol, a: alpha * 0.92 },
        { idx: [0, 1, 3, 2], fill: sideCol2, a: alpha * 0.86 },
        { idx: [4, 6, 7, 5], fill: sideCol2, a: alpha * 0.86 }
      ];
      faces.sort(function (a, b) {
        var za = 0,
          zb = 0;
        a.idx.forEach(function (k) {
          za += pts[k].z;
        });
        b.idx.forEach(function (k) {
          zb += pts[k].z;
        });
        return zb - za;
      });
      faces.forEach(function (f) {
        poly(
          ctx,
          f.idx.map(function (k) {
            return pts[k];
          }),
          f.fill,
          INK,
          1,
          f.a
        );
      });
    }

    var SCENES = {};

    /* Overview: words as points in 3D space. One path is chosen: I, saw, the, moon. */
    SCENES.model = function (it, t) {
      var ctx = it.ctx;
      var st = view(it, t * 0.32, 0.34, 1.3, 0.03);
      var N = 3,
        gap = 1.5,
        i,
        j,
        k;
      for (i = 0; i < N; i++) {
        for (j = 0; j < N; j++) {
          for (k = 0; k < N; k++) {
            if (i === N - 1 && j === N - 1 && k === 0) continue;
            var q = st.p([(i - 1) * gap, (j - 1) * gap, (k - 1) * gap]);
            dot(ctx, q, 0.045, STEEL, 0.55, 0);
          }
        }
      }
      var path = [
        { p: [-gap, -gap, -gap], l: "I" },
        { p: [0, -gap, gap], l: "saw" },
        { p: [gap, 0, 0], l: "the" },
        { p: [gap, gap, -gap], l: "moon 62%" }
      ];
      var pts = path.map(function (n) {
        return st.p(n.p);
      });
      var lw = Math.max(2, Math.min(it.W, it.H) * 0.011);
      for (i = 0; i < pts.length - 1; i++) {
        seg(ctx, pts[i], pts[i + 1], lw, BLUE, 0.9);
      }
      var fs = fontPx(it, 0.058);
      for (i = 0; i < pts.length; i++) {
        var last = i === pts.length - 1;
        dot(
          ctx,
          pts[i],
          last ? 0.16 : 0.11,
          last ? AMBER : BLUE,
          1,
          last ? 0.4 + 0.4 * Math.sin(t * 3) : 0
        );
        text(
          ctx,
          path[i].l,
          pts[i].x + 12,
          pts[i].y - fs * 0.9,
          last ? AMBER : INK,
          1,
          last ? fs * 1.12 : fs,
          "left",
          700
        );
      }
    };

    /* Benchmarks: quality metrics as 3D bars on a 3D grid. */
    SCENES.metrics = function (it, t) {
      var ctx = it.ctx;
      var st = view(it, -0.5 + 0.32 * Math.sin(t * 0.45), 0.34, 1.38, 0.04);
      var y0 = -1.05,
        i,
        xs = [-1.8, -0.9, 0, 0.9, 1.8],
        hs = [1.9, 1.62, 1.42, 1.78, 1.5],
        lbl = ["ACC", "FLU", "TER", "STY", "FIT"];
      for (i = -4; i <= 4; i++) {
        seg(ctx, st.p([i * 0.6, y0, -1.2]), st.p([i * 0.6, y0, 1.2]), 1, STEEL, 0.3);
        seg(ctx, st.p([-2.4, y0, i * 0.3]), st.p([2.4, y0, i * 0.3]), 1, STEEL, 0.3);
      }
      var order = [];
      for (i = 0; i < 5; i++) {
        var grow = 0.86 + 0.14 * Math.sin(t * 1.1 + i * 0.7);
        order.push({ i: i, z: st.p([xs[i], y0, 0]).z, top: y0 + hs[i] * grow, grow: grow });
      }
      order.sort(function (a, b) {
        return b.z - a.z;
      });
      order.forEach(function (o) {
        var best = o.i === 0;
        box(
          ctx,
          st,
          xs[o.i],
          0,
          0.56,
          0.56,
          y0,
          o.top,
          best ? AMBER_TOP : BLUE_TOP,
          best ? AMBER_SIDE : BLUE_SIDE,
          best ? AMBER_SIDE2 : BLUE_SIDE2,
          0.95
        );
      });
      var fs = fontPx(it, 0.052);
      for (i = 0; i < 5; i++) {
        var g = 0.86 + 0.14 * Math.sin(t * 1.1 + i * 0.7);
        var bp = st.p([xs[i], y0 - 0.3, 0.85]);
        text(ctx, lbl[i], bp.x, bp.y, INK, 0.92, fs * 0.9, "center", 700);
        var tp = st.p([xs[i], y0 + hs[i] * g + 0.28, 0]);
        text(ctx, String(Math.round(hs[i] * 50 * g)), tp.x, tp.y, i === 0 ? AMBER : INK, 1, fs, "center", 700);
      }
    };

    /* Jokes: one pun enters a 3D prism and splits into two meanings. */
    SCENES.jokes = function (it, t) {
      var ctx = it.ctx;
      var st = view(it, 0.2 + 0.42 * Math.sin(t * 0.5), 0.22, 0.98);
      var A = [-0.9, 1.15],
        B = [-0.9, -1.15],
        C = [1.25, 0];
      var zf = -0.6,
        zb = 0.6;
      var f = [st.p([A[0], A[1], zf]), st.p([B[0], B[1], zf]), st.p([C[0], C[1], zf])];
      var bk = [st.p([A[0], A[1], zb]), st.p([B[0], B[1], zb]), st.p([C[0], C[1], zb])];
      poly(ctx, bk, BLUE, INK, 1.4, 0.16);
      poly(ctx, [bk[0], bk[1], f[1], f[0]], BLUE, INK, 1.2, 0.1);
      poly(ctx, [bk[1], bk[2], f[2], f[1]], BLUE, INK, 1.2, 0.1);
      poly(ctx, [bk[2], bk[0], f[0], f[2]], BLUE, INK, 1.2, 0.1);
      poly(ctx, f, BLUE, INK, 1.6, 0.2);
      var inA = st.p([-3.4, 0.55, 0]),
        inB = st.p([-0.95, 0.55, 0]),
        outP = st.p([C[0], 0, 0]),
        o1 = st.p([3.2, 1.8, 0.5]),
        o2 = st.p([3.2, -1.15, -0.5]);
      seg(ctx, inA, inB, 4, INK, 0.95);
      dot(ctx, inA, 0.08, INK, 1);
      seg(ctx, outP, o1, 4, AMBER, 0.95);
      seg(ctx, outP, o2, 4, BLUE, 0.95);
      dot(ctx, o1, 0.11, AMBER, 1);
      dot(ctx, o2, 0.11, BLUE, 1);
      var fs = fontPx(it, 0.055);
      text(ctx, "PUN", inA.x + 4, inA.y - fs * 1.05, INK, 1, fs, "left", 700);
      text(ctx, "MEANING 1", o1.x - 8, o1.y - fs * 0.95, AMBER, 1, fs, "right", 700);
      text(ctx, "MEANING 2", o2.x - 8, o2.y + fs * 0.95, BLUE, 1, fs, "right", 700);
      // laughing "HA"s on a tilted orbit
      for (var i = 0; i < 3; i++) {
        var a = t * (0.9 + i * 0.2) + i * 2.2;
        var hp = st.p([Math.cos(a) * 2.7, 1.95 + 0.3 * Math.sin(t * 1.8 + i), Math.sin(a) * 2.7]);
        text(ctx, "HA", hp.x, hp.y, STEEL, 0.8, fs * 0.95, "center", 700);
      }
    };

    /* Poetry: layers of a verse (image, voice, rhythm, mood) as stacked 3D plates. */
    SCENES.poetry = function (it, t) {
      var ctx = it.ctx;
      var st = view(it, t * 0.34, 0.26, 1.32);
      var hs = [-1.5, -0.5, 0.5, 1.5],
        lbl = ["IMAGE", "VOICE", "RHYTHM", "MOOD"];
      var i;
      seg(ctx, st.p([0, hs[0] - 0.3, 0]), st.p([0, hs[3] + 0.4, 0]), 3, AMBER, 0.9);
      var hw = 1.8,
        hd = 1.05;
      for (i = 0; i < 4; i++) {
        var y = hs[i];
        var c = [
          st.p([-hw, y, -hd]),
          st.p([hw, y, -hd]),
          st.p([hw, y, hd]),
          st.p([-hw, y, hd])
        ];
        var even = i % 2 === 0;
        poly(ctx, c, even ? BLUE : AMBER, INK, 1.5, even ? 0.15 : 0.12);
        c.forEach(function (p) {
          dot(ctx, p, 0.05, INK, 0.75, 0);
        });
        var mid = st.p([0, y, 0]);
        text(ctx, lbl[i], mid.x, mid.y, even ? BLUE : AMBER, 1, fontPx(it, 0.06), "center", 700);
      }
      dot(ctx, st.p([0, hs[3] + 0.4, 0]), 0.12, AMBER, 1, 0.4 + 0.4 * Math.sin(t * 2.4));
    };

    /* Songs: a 3D ring of equalizer bars with floating notes. */
    SCENES.songs = function (it, t) {
      var ctx = it.ctx;
      var st = view(it, t * 0.35, 0.36, 1.22, 0.03);
      var n = 24,
        R = 1.8,
        y0 = -1.25,
        i;
      var ring = [];
      for (i = 0; i <= 48; i++) {
        var a = (i / 48) * Math.PI * 2;
        ring.push(st.p([Math.cos(a) * R, y0, Math.sin(a) * R]));
      }
      for (i = 0; i < 48; i++) seg(ctx, ring[i], ring[i + 1], 1.4, STEEL, 0.5);
      var bars = [];
      for (i = 0; i < n; i++) {
        var ang = (i / n) * Math.PI * 2;
        var h =
          0.45 +
          1.0 * Math.abs(Math.sin(t * 2.1 + i * 0.55)) +
          0.4 * Math.abs(Math.sin(t * 1.3 + i * 0.23));
        var x = Math.cos(ang) * R,
          z = Math.sin(ang) * R;
        bars.push({ i: i, x: x, z: z, h: h, zz: st.p([x, y0, z]).z });
      }
      bars.sort(function (a, b) {
        return b.zz - a.zz;
      });
      bars.forEach(function (b) {
        var amber = b.i % 4 === 0;
        box(
          ctx,
          st,
          b.x,
          b.z,
          0.2,
          0.2,
          y0,
          y0 + b.h,
          amber ? AMBER_TOP : BLUE_TOP,
          amber ? AMBER_SIDE : BLUE_SIDE,
          amber ? AMBER_SIDE2 : BLUE_SIDE2,
          0.95
        );
      });
      for (i = 0; i < 3; i++) {
        var na = t * (0.7 + i * 0.22) + i * 2.1;
        var np = st.p([Math.cos(na) * 2.35, 0.5 + 0.7 * Math.sin(t * 1.4 + i * 1.7), Math.sin(na) * 2.35]);
        text(
          ctx,
          "\u266A",
          np.x,
          np.y,
          i === 1 ? AMBER : INK,
          0.9,
          fontPx(it, 0.075),
          "center",
          700,
          '"Segoe UI Symbol", "Arial Unicode MS", Arial, sans-serif'
        );
      }
    };

    /* An element draws only when it is on screen and its page is really open. */
    function isShown(el) {
      var n = el,
        depth = 0;
      while (n && n.nodeType === 1 && depth < 14) {
        var cs = window.getComputedStyle(n);
        if (
          cs.display === "none" ||
          cs.visibility === "hidden" ||
          parseFloat(cs.opacity) < 0.05
        ) {
          return false;
        }
        if (n === document.body) break;
        n = n.parentElement;
        depth++;
      }
      return true;
    }
    function measure(it) {
      var b = it.el.getBoundingClientRect();
      var w = Math.round(b.width),
        h = Math.round(b.height);
      var dpr = Math.min(window.devicePixelRatio || 1, w > 520 ? 1.5 : 2);
      if (it.W !== w || it.H !== h || it.DPR !== dpr) {
        it.W = w;
        it.H = h;
        it.DPR = dpr;
        it.w = w;
        it.h = h;
        it.cv.width = Math.round(w * dpr);
        it.cv.height = Math.round(h * dpr);
      }
      it.w = w;
      it.h = h;
    }
    function renderItem(it, t) {
      if (it.w < 8 || it.h < 8) return;
      var dpr = it.DPR;
      it.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      it.ctx.clearRect(0, 0, it.w, it.h);
      var kind = it.el.getAttribute("data-el3d");
      var fn = SCENES[kind] || SCENES.model;
      fn(it, t + it.phase);
    }
    var lastCheck = 0;
    function frame(now) {
      var t = now / 1000;
      var check = now - lastCheck >= 250;
      if (check) lastCheck = now;
      for (var n = 0; n < items.length; n++) {
        var it = items[n];
        if (check) {
          var on = it.seen && !overlayOn(now) && isShown(it.el);
          if (on) measure(it);
          it.active = on;
        }
        /* Draw at most 30 times a second. */
        if (it.active && now - it.lastDraw >= 32) {
          it.lastDraw = now;
          renderItem(it, t);
        }
      }
      requestAnimationFrame(frame);
    }
    if ("IntersectionObserver" in window) {
      var io = new IntersectionObserver(
        function (es) {
          es.forEach(function (e) {
            for (var n = 0; n < items.length; n++) {
              if (items[n].el === e.target) {
                items[n].seen = e.isIntersecting;
                items[n].lastDraw = 0;
              }
            }
          });
        },
        { threshold: 0.05 }
      );
      items.forEach(function (it) {
        io.observe(it.el);
      });
    } else {
      items.forEach(function (it) {
        it.seen = true;
      });
    }
    requestAnimationFrame(frame);
  })();

  /* ===================== Team signatures: write in ink during the Activity loading transition ===================== */
  (function () {
    var loader = document.getElementById("sigLoader");
    if (!loader) return;
    var els = loader.querySelectorAll(".sigLine, .sigFlourish");
    var outId = null,
      hideId = null;
    function writeSig() {
      Array.prototype.forEach.call(els, function (el, i) {
        var len = 300;
        var flourish = el.classList.contains("sigFlourish");
        try {
          if (flourish && el.getTotalLength) len = el.getTotalLength();
          else if (el.getComputedTextLength) len = el.getComputedTextLength() * 1.12;
        } catch (e) {}
        el.style.transition = "none";
        el.style.fillOpacity = "0";
        el.style.strokeDasharray = len + " " + len;
        el.style.strokeDashoffset = len;
        void el.getBoundingClientRect();
        var delay = 0.15 + i * 0.5;
        el.style.transition =
          "stroke-dashoffset .85s cubic-bezier(.55,.05,.25,1) " +
          delay +
          "s, fill-opacity .45s ease " +
          (delay + 0.62) +
          "s";
        el.style.strokeDashoffset = "0";
        if (!flourish) el.style.fillOpacity = "1";
      });
    }
    function showSig() {
      clearTimeout(hideId);
      clearTimeout(outId);
      loader.classList.remove("is-out");
      loader.classList.add("is-on");
      writeSig();
      hideId = setTimeout(function () {
        loader.classList.add("is-out");
        outId = setTimeout(function () {
          loader.classList.remove("is-on");
          loader.classList.remove("is-out");
        }, 650);
      }, 2900);
    }
    var links = document.querySelectorAll(
      ".homeLink--showreel, .menuReveal .link--showreel"
    );
    Array.prototype.forEach.call(links, function (el) {
      el.addEventListener("click", showSig, true);
    });
  })();

  /* ===================== Spinning wheel: 6 groups of 5 names, each group gets 1 of the 3 tasks ===================== */
  (function () {
    var wrap = document.getElementById("actWheel");
    if (!wrap) return;
    var cv = document.getElementById("wheelCanvas");
    var spinBtn = document.getElementById("wheelSpin");
    var resEl = document.getElementById("wheelResult");
    var countEl = document.getElementById("wheelCount");
    if (!cv || !spinBtn || !resEl) return;
    var ctx = cv.getContext("2d");
    var ALL = [
      "Asmae Ajebli",
      "Israe Alla",
      "Hiba Allay",
      "Douae Belmahi",
      "Jaouad Benamrane",
      "Salsabil Bouanou",
      "Nisrine Boujnane",
      "Imane Boussetta",
      "Yousra Chihi",
      "Mohamed El Hadri",
      "Fatima Zahra Et Tirach",
      "Nadir Fassi",
      "Siham Hajjaj",
      "Rawane Hali",
      "Fatima Zohra Haouas",
      "Hajar Hassaine",
      "Chaymae Jellad",
      "Ibtissam Karim",
      "Ahmed Khomsi",
      "Hiba Krim",
      "Mohammed Lamouafek",
      "Jihane Mbarki",
      "Aymane Mesbah",
      "Hind Mrani",
      "Souad Nakhil",
      "Naimi Radouane",
      "Salah Eddine Salhi",
      "Rania Sayidoun",
      "Ouafae Sekhsoukh",
      "Taha Smaili",
      "Amine Yacoubi",
      "Yasser Zeggai",
    ];
    var TASKS = [
      { no: 1, name: "THE GUMBALL CLIP" },
      { no: 2, name: "THE SONG" },
      { no: 3, name: "THE POEM" },
    ];
    var MAX_GROUPS = 6;
    var pool = ALL.slice();
    var taskLeft = [2, 2, 2];
    var groups = 0;
    var angle = 0;
    var spinning = false;

    function draw() {
      var S = cv.width,
        c = S / 2,
        r = c - 12;
      ctx.clearRect(0, 0, S, S);
      ctx.lineWidth = 3;
      ctx.strokeStyle = "rgba(20,24,28,.45)";
      ctx.beginPath();
      ctx.arc(c, c, r + 6, 0, Math.PI * 2);
      ctx.stroke();
      var n = pool.length,
        seg = n ? (Math.PI * 2) / n : 0;
      var fs = n > 24 ? 15 : n > 12 ? 17 : 20;
      for (var i = 0; i < n; i++) {
        var a0 = i * seg,
          a1 = a0 + seg,
          mid = a0 + seg / 2;
        ctx.beginPath();
        ctx.moveTo(c, c);
        ctx.arc(c, c, r, a0, a1);
        ctx.closePath();
        ctx.fillStyle = i % 2 ? "#f7f4ee" : "#e4ddd0";
        ctx.fill();
        ctx.lineWidth = 1.4;
        ctx.strokeStyle = "rgba(20,24,28,.28)";
        ctx.stroke();
        ctx.save();
        ctx.translate(c, c);
        ctx.rotate(mid);
        ctx.fillStyle = "#14181c";
        ctx.font = "700 " + fs + "px Arial, Helvetica, sans-serif";
        ctx.textBaseline = "middle";
        if (Math.cos(mid) < 0) {
          ctx.rotate(Math.PI);
          ctx.textAlign = "left";
          ctx.fillText(pool[i].toUpperCase(), -(r - 18), 0);
        } else {
          ctx.textAlign = "right";
          ctx.fillText(pool[i].toUpperCase(), r - 18, 0);
        }
        ctx.restore();
        ctx.beginPath();
        ctx.arc(
          c + Math.cos(mid) * (r - 7),
          c + Math.sin(mid) * (r - 7),
          3.4,
          0,
          Math.PI * 2
        );
        ctx.fillStyle = i % 4 === 0 ? "#b86a00" : "#1f6fd0";
        ctx.fill();
      }
      ctx.beginPath();
      ctx.arc(c, c, 62, 0, Math.PI * 2);
      ctx.fillStyle = "#14181c";
      ctx.fill();
      ctx.fillStyle = "#f4f1ea";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.font = "700 15px Arial, Helvetica, sans-serif";
      ctx.fillText("GROUPS", c, c - 14);
      ctx.font = "700 24px Arial, Helvetica, sans-serif";
      ctx.fillText(groups + " / " + MAX_GROUPS, c, c + 14);
    }

    function pickTask() {
      var open = [];
      for (var i = 0; i < 3; i++) if (taskLeft[i] > 0) open.push(i);
      return open[Math.floor(Math.random() * open.length)];
    }

    function finish(names, task) {
      pool = pool.filter(function (nm) {
        return names.indexOf(nm) === -1;
      });
      groups++;
      taskLeft[task]--;
      spinning = false;
      if (countEl) countEl.textContent = "GROUP " + groups + " / " + MAX_GROUPS;
      /* The names come in one by one. */
      var html =
        '<span class="actWheelGroup">GROUP ' +
        groups +
        " &middot; TASK " +
        TASKS[task].no +
        " &mdash; " +
        TASKS[task].name +
        "</span>";
      for (var k = 0; k < names.length; k++) {
        html +=
          '<span class="actWheelName" style="animation-delay:' +
          (0.15 + k * 0.14).toFixed(2) +
          's">' +
          names[k] +
          "</span>";
      }
      resEl.innerHTML = html;
      angle = angle % (Math.PI * 2);
      cv.style.transform = "rotate(" + angle + "rad)";
      draw();
      if (groups >= MAX_GROUPS || pool.length < 5) {
        spinBtn.disabled = true;
        spinBtn.textContent = "ALL 6 GROUPS ARE DRAWN";
        resEl.insertAdjacentHTML(
          "beforeend",
          '<span class="actWheelNote">The wheel is done.' +
            (pool.length
              ? " " + pool.length + " names are left with no group."
              : "") +
            "</span>"
        );
      } else {
        spinBtn.disabled = false;
      }
    }

    function spin() {
      if (spinning || groups >= MAX_GROUPS || pool.length < 5) return;
      spinning = true;
      spinBtn.disabled = true;
      // Pick 5 names at random from the names that are still on the wheel.
      var idx = pool.map(function (_, i) {
        return i;
      });
      for (var i = idx.length - 1; i > 0; i--) {
        var j = Math.floor(Math.random() * (i + 1));
        var t = idx[i];
        idx[i] = idx[j];
        idx[j] = t;
      }
      var chosenIdx = idx.slice(0, 5).sort(function (a, b) {
        return a - b;
      });
      var names = chosenIdx.map(function (k) {
        return pool[k];
      });
      var task = pickTask();
      // The pointer is at the top. Stop on the middle of one chosen segment.
      var n = pool.length,
        seg = (Math.PI * 2) / n;
      var hit = chosenIdx[Math.floor(Math.random() * chosenIdx.length)];
      var target =
        -Math.PI / 2 -
        (hit + 0.5) * seg +
        Math.PI * 2 * (5 + Math.floor(Math.random() * 3));
      while (target < angle + Math.PI * 2 * 4) target += Math.PI * 2;
      var from = angle,
        delta = target - from,
        dur = 3600,
        t0 = 0;
      resEl.textContent = "THE WHEEL IS SPINNING\u2026";
      /* The wheel turns with a CSS rotation (no canvas redraw), so the spin stays smooth. */
      cv.style.willChange = "transform";
      function step(now) {
        if (!t0) t0 = now;
        var p = Math.min(1, (now - t0) / dur);
        var e = 1 - Math.pow(1 - p, 4);
        angle = from + delta * e;
        cv.style.transform = "rotate(" + angle + "rad)";
        if (p < 1) requestAnimationFrame(step);
        else finish(names, task);
      }
      requestAnimationFrame(step);
    }

    spinBtn.addEventListener("click", spin);
    draw();
  })();

  /* ===================== Verse: 3D tilt with pointer ===================== */
  (function () {
    var wrap = document.querySelector("[data-poem3d]");
    if (!wrap) return;
    var inner = wrap.querySelector(".actPoem3dInner");
    if (!inner) return;
    var target = { rx: 4, ry: -10 },
      cur = { rx: 4, ry: -10 },
      active = false;
    wrap.addEventListener("pointermove", function (e) {
      var b = wrap.getBoundingClientRect();
      var nx = ((e.clientX - b.left) / Math.max(1, b.width)) * 2 - 1;
      var ny = ((e.clientY - b.top) / Math.max(1, b.height)) * 2 - 1;
      target.ry = nx * 13;
      target.rx = -ny * 8;
      active = true;
    });
    wrap.addEventListener("pointerleave", function () {
      active = false;
    });
    /* The tilt runs only while the Activity page is open, at most 30 times a second. */
    var sc = document.querySelector(".showreelRevealContainer"),
      shown = false,
      checkAt = -1e9,
      lastPaint = 0;
    function overlayShown() {
      if (!sc) return true;
      var cs = window.getComputedStyle(sc);
      if (parseFloat(cs.opacity) < 0.05) return false;
      var cp = cs.clipPath || cs.webkitClipPath || "none";
      if (cp === "none") return true;
      var mm = cp.match(/(-?[\d.]+)%/);
      return !mm || parseFloat(mm[1]) < 4;
    }
    (function tilt(now) {
      if (now - checkAt >= 300 || now < checkAt) {
        checkAt = now;
        shown = overlayShown();
      }
      if (!shown || overlayOn(now) || now - lastPaint < 32) {
        requestAnimationFrame(tilt);
        return;
      }
      lastPaint = now;
      var t = now / 1000;
      var trx = active ? target.rx : 4 + 2.2 * Math.sin(t * 0.6);
      var tryy = active ? target.ry : -10 + 8 * Math.sin(t * 0.42);
      cur.rx += (trx - cur.rx) * 0.08;
      cur.ry += (tryy - cur.ry) * 0.08;
      inner.style.transform =
        "rotateX(" + cur.rx.toFixed(2) + "deg) rotateY(" + cur.ry.toFixed(2) + "deg)";
      requestAnimationFrame(tilt);
    })(performance.now());
  })();

  /* ===================== AI Mafia: click and hold on the benchmark item ===================== */
  (function () {
    var mafia = document.getElementById("mafiaReveal");
    var trigger = document.querySelector(".mafiaTrigger");
    if (!mafia || !trigger) return;
    var holdMs = 1000,
      holdId = null;
    /* Translation cards: REVEAL flips all 4 cards; the AI card turns red and moves to the center. */
    var cardsWrap = mafia.querySelector(".mafiaCards");
    var revealBtn = mafia.querySelector(".mafiaRevealBtn");
    var cards = mafia.querySelectorAll(".mafiaCard");
    var aiId = null;
    function resetCards() {
      if (aiId) {
        clearTimeout(aiId);
        aiId = null;
      }
      for (var i = 0; i < cards.length; i++) {
        cards[i].classList.remove("is-flipped", "is-ai");
        cards[i].style.transform = "";
      }
      if (cardsWrap) cardsWrap.classList.remove("is-revealed");
      if (revealBtn) {
        revealBtn.disabled = false;
        revealBtn.textContent = "REVEAL THE AI";
      }
    }
    function revealCards() {
      if (!cards.length || cards[0].classList.contains("is-flipped")) return;
      if (cardsWrap) cardsWrap.classList.add("is-revealed");
      for (var i = 0; i < cards.length; i++) cards[i].classList.add("is-flipped");
      if (revealBtn) {
        revealBtn.disabled = true;
        revealBtn.textContent = "THE AI IS SHOWN";
      }
      aiId = setTimeout(function () {
        aiId = null;
        if (!cardsWrap) return;
        var wr = cardsWrap.getBoundingClientRect();
        var cx = wr.left + wr.width / 2,
          cy = wr.top + wr.height / 2;
        for (var k = 0; k < cards.length; k++) {
          var card = cards[k];
          if (card.getAttribute("data-verdict") !== "ai") continue;
          var r = card.getBoundingClientRect();
          var dx = cx - (r.left + r.width / 2),
            dy = cy - (r.top + r.height / 2);
          card.classList.add("is-ai");
          card.style.transform =
            "translate(" + dx.toFixed(1) + "px," + dy.toFixed(1) + "px) scale(1.12)";
        }
      }, 950);
    }
    if (revealBtn) revealBtn.addEventListener("click", revealCards);
    function isOpen() {
      return mafia.classList.contains("is-open");
    }
    function clearHold() {
      if (holdId) {
        clearTimeout(holdId);
        holdId = null;
      }
      trigger.classList.remove("is-holding");
    }
    function openMafia() {
      clearHold();
      mafia.classList.add("is-open");
      mafia.setAttribute("aria-hidden", "false");
    }
    function closeMafia() {
      clearHold();
      mafia.classList.remove("is-open");
      mafia.setAttribute("aria-hidden", "true");
      var mv = mafia.querySelectorAll("video");
      for (var i = 0; i < mv.length; i++) mv[i].pause();
      resetCards();
      var r = mafia.querySelector("[data-act-reset]");
      if (r) r.click();
    }
    function startHold(e) {
      if (e) e.stopPropagation();
      if (isOpen() || holdId) return;
      trigger.classList.add("is-holding");
      holdId = setTimeout(function () {
        holdId = null;
        openMafia();
      }, holdMs);
    }
    function cancelHold(e) {
      if (e) e.stopPropagation();
      clearHold();
    }
    trigger.addEventListener("pointerdown", startHold);
    trigger.addEventListener("mousedown", startHold);
    trigger.addEventListener("touchstart", startHold, { passive: true });
    trigger.addEventListener("pointerup", cancelHold);
    trigger.addEventListener("pointercancel", cancelHold);
    trigger.addEventListener("pointerleave", cancelHold);
    trigger.addEventListener("mouseup", cancelHold);
    trigger.addEventListener("mouseleave", cancelHold);
    trigger.addEventListener("touchend", cancelHold);
    trigger.addEventListener("touchcancel", cancelHold);
    trigger.addEventListener("keydown", function (e) {
      if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        e.stopPropagation();
        openMafia();
      }
    });
    var closeBtn = mafia.querySelector(".mafiaClose");
    if (closeBtn) closeBtn.addEventListener("click", closeMafia);
    document.addEventListener("keydown", function (e) {
      if (e.key === "Escape" && isOpen()) closeMafia();
    });
  })();
})();
