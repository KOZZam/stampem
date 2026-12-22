/* Stamp'em snow layer.
 * The page is seen from above, like paper lying on the ground. Flakes fall
 * slowly onto it and settle into a snow layer. Moving the cursor (or a finger)
 * ploughs through it: the snow is pushed out to both sides of the path and
 * piles up there instead of vanishing.
 */
(function () {
  "use strict";
  if (window.matchMedia && matchMedia("(prefers-reduced-motion: reduce)").matches) return;

  var cv = document.getElementById("snow");
  if (!cv || !cv.getContext) return;
  var ctx = cv.getContext("2d");

  var CELL = 5;            // size of one snow cell in CSS px
  var CAP_MIN = 0.45;      // fallen snow stops growing between these depths
  var CAP_MAX = 0.95;
  var GROWTH = 0.006;      // depth added per second while snowing
  var RIDGE_MAX = 2.4;     // ploughed drifts may pile up this high
  var BRUSH = 38;          // plough radius in CSS px

  var cols, rows, depth, cap, grain, docW, docH;
  var vw, vh, dpr;
  var small, sctx, img;    // low-res buffer for the visible part of the snow
  var flakes = [];
  var sprite;
  var last = null;

  function rand(a, b) { return a + Math.random() * (b - a); }

  // Smooth value noise in [0,1] over the grid, for uneven drifts.
  function smoothNoise(scale) {
    var gw = Math.ceil(cols / scale) + 2, gh = Math.ceil(rows / scale) + 2;
    var g = new Float32Array(gw * gh);
    for (var i = 0; i < g.length; i++) g[i] = Math.random();
    var out = new Float32Array(cols * rows);
    for (var y = 0; y < rows; y++) {
      var fy = y / scale, y0 = fy | 0, ty = fy - y0;
      ty = ty * ty * (3 - 2 * ty);
      for (var x = 0; x < cols; x++) {
        var fx = x / scale, x0 = fx | 0, tx = fx - x0;
        tx = tx * tx * (3 - 2 * tx);
        var a = g[y0 * gw + x0], b = g[y0 * gw + x0 + 1];
        var c = g[(y0 + 1) * gw + x0], d = g[(y0 + 1) * gw + x0 + 1];
        out[y * cols + x] = (a + (b - a) * tx) * (1 - ty) + (c + (d - c) * tx) * ty;
      }
    }
    return out;
  }

  function makeSprite() {
    var s = document.createElement("canvas");
    s.width = s.height = 32;
    var c = s.getContext("2d");
    var g = c.createRadialGradient(16, 16, 0, 16, 16, 16);
    g.addColorStop(0, "rgba(255,255,255,1)");
    g.addColorStop(0.35, "rgba(255,255,255,.85)");
    g.addColorStop(1, "rgba(255,255,255,0)");
    c.fillStyle = g;
    c.fillRect(0, 0, 32, 32);
    return s;
  }

  function setup() {
    docW = document.documentElement.clientWidth;
    docH = Math.max(document.body.scrollHeight, document.documentElement.scrollHeight);
    CELL = docW < 600 ? 6 : 5;
    cols = Math.ceil(docW / CELL);
    rows = Math.ceil(docH / CELL);
    depth = new Float32Array(cols * rows);
    grain = new Float32Array(cols * rows);
    var n1 = smoothNoise(14), n2 = smoothNoise(40), n3 = smoothNoise(6);
    cap = new Float32Array(cols * rows);
    for (var i = 0; i < depth.length; i++) {
      var drift = 0.55 * n2[i] + 0.3 * n1[i] + 0.15 * n3[i];
      cap[i] = CAP_MIN + (CAP_MAX - CAP_MIN) * drift;
      depth[i] = cap[i] * (0.25 + 0.2 * n1[i]);   // a light layer is already there
      grain[i] = Math.random();
    }
    flakes = [];
    last = null;
    resizeView();
  }

  function resizeView() {
    vw = window.innerWidth;
    vh = window.innerHeight;
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    cv.width = Math.round(vw * dpr);
    cv.height = Math.round(vh * dpr);
    cv.style.width = vw + "px";
    cv.style.height = vh + "px";
    small = document.createElement("canvas");
    small.width = Math.ceil(vw / CELL) + 3;
    small.height = Math.ceil(vh / CELL) + 3;
    sctx = small.getContext("2d");
    img = sctx.createImageData(small.width, small.height);
  }

  /* ---------- settling ---------- */

  function deposit(px, py, amount) {
    var cx = (px / CELL) | 0, cy = (py / CELL) | 0;
    for (var dy = -1; dy <= 1; dy++) {
      for (var dx = -1; dx <= 1; dx++) {
        var x = cx + dx, y = cy + dy;
        if (x < 0 || y < 0 || x >= cols || y >= rows) continue;
        var i = y * cols + x;
        var w = (dx === 0 && dy === 0) ? 1 : (dx === 0 || dy === 0) ? 0.5 : 0.25;
        if (depth[i] < cap[i] * 1.15) depth[i] += amount * w;
      }
    }
  }

  function snowfall(dt) {
    // fine powder settles everywhere, until each spot reaches its own depth
    var add = GROWTH * dt;
    for (var i = 0; i < depth.length; i++) {
      if (depth[i] < cap[i]) depth[i] += add * (0.6 + 0.8 * grain[i]);
    }
  }

  /* ---------- falling flakes (in view) ---------- */

  function spawnFlakes(dt) {
    var perSecond = (vw * vh) / 9000;          // ~110/s on a laptop screen
    var n = perSecond * dt;
    while (n > 0) {
      if (n < 1 && Math.random() > n) break;
      n -= 1;
      flakes.push({
        x: window.scrollX + rand(-20, vw + 20),
        y: window.scrollY + rand(-20, vh + 20),
        z: 1,                                   // 1 = high in the air, 0 = landed
        life: rand(3.5, 7),                      // seconds to fall
        size: rand(0.7, 1.4),
        sway: rand(0, 6.28),
        wind: rand(6, 16)
      });
    }
  }

  function updateFlakes(dt, t) {
    for (var i = flakes.length - 1; i >= 0; i--) {
      var f = flakes[i];
      f.z -= dt / f.life;
      f.x += (f.wind + Math.sin(t * 1.3 + f.sway) * 10) * dt;
      f.y += (Math.cos(t * 0.9 + f.sway) * 6 + 4) * dt;
      if (f.z <= 0) {
        deposit(f.x, f.y, 0.12 * f.size);
        flakes.splice(i, 1);
      }
    }
  }

  /* ---------- ploughing ---------- */

  function plough(x, y, dirX, dirY) {
    var r = BRUSH, r2 = r * r;
    var x0 = Math.max(0, ((x - r) / CELL) | 0), x1 = Math.min(cols - 1, ((x + r) / CELL) | 0);
    var y0 = Math.max(0, ((y - r) / CELL) | 0), y1 = Math.min(rows - 1, ((y + r) / CELL) | 0);
    var px = -dirY, py = dirX;                   // perpendicular to the movement
    for (var cy = y0; cy <= y1; cy++) {
      for (var cx = x0; cx <= x1; cx++) {
        var i = cy * cols + cx;
        var d = depth[i];
        if (d < 0.01) continue;
        var vx = (cx + 0.5) * CELL - x, vy = (cy + 0.5) * CELL - y;
        var dist2 = vx * vx + vy * vy;
        if (dist2 > r2) continue;
        var tx, ty;
        if (dirX === 0 && dirY === 0) {
          // not moving yet: push straight out from the centre
          var dist = Math.sqrt(dist2) || 1;
          var o2 = r * 0.92 + Math.pow(Math.random(), 1.6) * r * 0.6;
          tx = x + vx / dist * o2;
          ty = y + vy / dist * o2;
        } else {
          var side = vx * px + vy * py;
          var s = side > 0 ? 1 : side < 0 ? -1 : (Math.random() < 0.5 ? -1 : 1);
          var along = vx * dirX + vy * dirY;
          var out = r * 0.92 + Math.pow(Math.random(), 1.6) * r * 0.75;
          tx = x + px * s * out + dirX * along * 0.6;
          ty = y + py * s * out + dirY * along * 0.6;
        }
        var tcx = (tx / CELL) | 0, tcy = (ty / CELL) | 0;
        depth[i] = 0;
        if (tcx < 0 || tcy < 0 || tcx >= cols || tcy >= rows) continue;
        var j = tcy * cols + tcx;
        depth[j] = Math.min(RIDGE_MAX, depth[j] + d * 0.97);
      }
    }
  }

  function wipeTo(x, y) {
    if (!depth) return;
    if (!last) { plough(x, y, 0, 0); last = { x: x, y: y }; return; }
    var dx = x - last.x, dy = y - last.y;
    var dist = Math.sqrt(dx * dx + dy * dy);
    if (dist < 2) return;
    var ux = dx / dist, uy = dy / dist;
    var step = BRUSH / 4, steps = Math.min(80, Math.ceil(dist / step));
    for (var k = 1; k <= steps; k++) plough(last.x + dx * k / steps, last.y + dy * k / steps, ux, uy);
    last = { x: x, y: y };
  }

  /* ---------- drawing ---------- */

  function render() {
    var sx = window.scrollX, sy = window.scrollY;
    var c0 = Math.floor(sx / CELL) - 1, r0 = Math.floor(sy / CELL) - 1;
    var w = small.width, h = small.height, data = img.data;
    for (var y = 0; y < h; y++) {
      var gy = r0 + y;
      for (var x = 0; x < w; x++) {
        var gx = c0 + x, o = (y * w + x) * 4;
        if (gx < 0 || gy < 0 || gx >= cols || gy >= rows) { data[o + 3] = 0; continue; }
        var i = gy * cols + gx;
        var d = depth[i];
        if (d < 0.004) { data[o + 3] = 0; continue; }
        // light from the top left: slopes facing it are bright, the others get a soft shadow
        var ia = (gx > 0 && gy > 0) ? i - cols - 1 : i;
        var ib = (gx < cols - 1 && gy < rows - 1) ? i + cols + 1 : i;
        var slope = (depth[ia] - depth[ib]) * 1.2;
        var shade = Math.max(-1, Math.min(1, slope));
        var g = grain[i];
        var base = 238 + g * 17;
        var r = base, gg = base, b = Math.min(255, base + 6);
        if (shade < 0) { r += shade * 48; gg += shade * 42; b += shade * 30; }
        else { r = Math.min(255, r + shade * 20); gg = Math.min(255, gg + shade * 20); }
        var a = d < 1 ? d * 0.72 : 0.72 + (d - 1) * 0.2;
        a *= 0.85 + g * 0.3;
        data[o] = r; data[o + 1] = gg; data[o + 2] = b;
        data[o + 3] = Math.min(255, a * 255);
      }
    }
    sctx.putImageData(img, 0, 0);

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, vw, vh);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(small, c0 * CELL - sx, r0 * CELL - sy, w * CELL, h * CELL);

    // sparkles: a few ice crystals catching the light
    ctx.fillStyle = "rgba(255,255,255,.95)";
    for (var yy = 1; yy < h - 1; yy++) {
      var gy2 = r0 + yy;
      if (gy2 < 0 || gy2 >= rows) continue;
      for (var xx = 1; xx < w - 1; xx++) {
        var gx2 = c0 + xx;
        if (gx2 < 0 || gx2 >= cols) continue;
        var k = gy2 * cols + gx2;
        if (grain[k] > 0.985 && depth[k] > 0.3) {
          ctx.fillRect(gx2 * CELL - sx + 2, gy2 * CELL - sy + 2, 1.4, 1.4);
        }
      }
    }

    // flakes still in the air: big and soft when high, small and crisp near the ground
    for (var f = 0; f < flakes.length; f++) {
      var fl = flakes[f];
      var size = (3 + fl.z * 12) * fl.size;
      ctx.globalAlpha = Math.min(1, (1 - fl.z) * 2.5) * (0.6 + 0.35 * (1 - fl.z));
      ctx.drawImage(sprite, fl.x - sx - size / 2, fl.y - sy - size / 2, size, size);
    }
    ctx.globalAlpha = 1;
  }

  /* ---------- loop & input ---------- */

  var prev = 0;
  function frame(now) {
    var dt = prev ? Math.min(0.05, (now - prev) / 1000) : 0.016;
    prev = now;
    snowfall(dt);
    spawnFlakes(dt);
    updateFlakes(dt, now / 1000);
    render();
    requestAnimationFrame(frame);
  }

  document.addEventListener("pointermove", function (e) {
    if (e.pointerType === "mouse" || e.pointerType === "pen") wipeTo(e.pageX, e.pageY);
  }, { passive: true });
  document.addEventListener("touchstart", function (e) {
    var t = e.touches[0]; last = null; if (t) wipeTo(t.pageX, t.pageY);
  }, { passive: true });
  document.addEventListener("touchmove", function (e) {
    var t = e.touches[0]; if (t) wipeTo(t.pageX, t.pageY);
  }, { passive: true });
  document.documentElement.addEventListener("mouseleave", function () { last = null; });

  var lastW = 0;
  window.addEventListener("resize", function () {
    var w = document.documentElement.clientWidth;
    if (w !== lastW) { lastW = w; setup(); } else resizeView();
  });

  sprite = makeSprite();
  lastW = document.documentElement.clientWidth;
  setup();
  window.addEventListener("load", function () {
    var h = Math.max(document.body.scrollHeight, document.documentElement.scrollHeight);
    if (Math.ceil(h / CELL) !== rows) setup();
  });
  requestAnimationFrame(frame);

  window.__snow = { wipeTo: wipeTo, reset: function () { last = null; } }; // for testing
})();
