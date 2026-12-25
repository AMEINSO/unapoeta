/* Workshop add-ons: Softmax 3D visualization and 10-minute activity timer. */
(function () {
  "use strict";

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
    var Qc = "#8fd3ff",
      Kc = "#e4eaee",
      Vc = "#ffd166",
      Hi = "#ffffff";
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
      var g = ctx.createRadialGradient(
        a.x - r * 0.3,
        a.y - r * 0.3,
        r * 0.1,
        a.x,
        a.y,
        r
      );
      g.addColorStop(0, "#ffffff");
      g.addColorStop(0.4, color);
      g.addColorStop(1, color);
      ctx.fillStyle = g;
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

    function draw(now) {
      var rect = cv.getBoundingClientRect();
      if (rect.width < 10 || rect.height < 10) return;
      DPR = Math.min(window.devicePixelRatio || 1, 2);
      if (W !== Math.round(rect.width) || H !== Math.round(rect.height)) {
        W = Math.round(rect.width);
        H = Math.round(rect.height);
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
            isPick ? Hi : hot ? Qc : "#eef3f6",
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
          ctx.globalAlpha = 0.22 * a2;
          ctx.fillStyle = "#ffffff";
          ctx.fillRect(barX, y2 - base * 0.28, maxW, base * 0.56);
          ctx.globalAlpha = a2;
          ctx.fillStyle = ch ? Vc : bh ? Qc : "#8fa7b5";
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
    function frame(now) {
      if (seen && cv.clientWidth > 0) draw(now);
      requestAnimationFrame(frame);
    }
    requestAnimationFrame(frame);
  }

  /* ===================== 10-minute timer with ringtone ===================== */
  var timerEl = document.getElementById("actTimer");
  var overlay = document.querySelector(".activityOverlay");
  if (timerEl) {
    var TOTAL = 10 * 60 * 1000;
    var left = TOTAL,
      endAt = 0,
      running = false,
      tickId = null,
      ringId = null,
      ringCount = 0,
      actx = null;
    var startBtn = document.getElementById("actStart");
    var resetBtn = document.getElementById("actReset");
    var cards = document.querySelectorAll("[data-act-card]");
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
    function stopRing() {
      if (ringId) {
        clearInterval(ringId);
        ringId = null;
      }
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
    paint();
    setStartLabel();

    var closeBtn = document.querySelector(".actClose");
    if (closeBtn) {
      closeBtn.addEventListener("click", function () {
        stopRing();
        if (overlay) overlay.scrollTop = 0;
        var v = document.querySelector(".showreelRevealContainer > video");
        if (v) v.click();
      });
    }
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
})();
