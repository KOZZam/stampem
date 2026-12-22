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
  var CAP_MIN = 0.35;      // fallen snow stops growing between these depths
  var CAP_MAX = 0.75;
  var GROWTH = 0.006;      // depth added per second while snowing
  var RIDGE_MAX = 2.4;     // ploughed drifts may pile up this high
  var BRUSH = 62;          // plough radius in CSS px

  var cols, rows, depth, cap, grain, docW, docH;
  var vw, vh, dpr;
  var small, sctx, img;    // low-res buffer: soft body of the snow layer
  var grains, gctx, gimg;  // full-res buffer: the tiny snow balls on top
  var dirty = true, settleDirty = false, lastBuild = 0, builtX = -1, builtY = -1;
  var STAMPS;              // pre-shaded little balls of a few sizes
  var flakes = [];
  var sprite;
  var last = null;
  // after this many wipe strokes the settled snow melts away; flakes keep falling
  var STROKES_TO_MELT = 2, STROKE_MIN = 180, MELT_TIME = 1.6;
  var strokes = 0, strokeDist = 0, strokeTimer = null;
  var melting = false, meltStart = 0, cover = 1;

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
    grains = document.createElement("canvas");
    grains.width = vw; grains.height = vh;
    gctx = grains.getContext("2d");
    gimg = gctx.createImageData(vw, vh);
    dirty = true;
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
        settleDirty = true;
      }
    }
  }

  function snowfall(dt) {
    if (melting) return;
    // fine powder settles everywhere, until each spot reaches its own depth
    var add = GROWTH * dt;
    for (var i = 0; i < depth.length; i++) {
      if (depth[i] < cap[i]) depth[i] += add * (0.6 + 0.8 * grain[i]);
    }
    settleDirty = true;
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
        if (!melting) deposit(f.x, f.y, 0.12 * f.size);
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

  function endStroke() {
    clearTimeout(strokeTimer);
    if (strokeDist >= STROKE_MIN) {
      strokes++;
      if (strokes >= STROKES_TO_MELT && !melting) { melting = true; meltStart = 0; }
    }
    strokeDist = 0;
    last = null;
  }

  function wipeTo(x, y) {
    if (!depth || cover <= 0) return;
    if (!last) { plough(x, y, 0, 0); last = { x: x, y: y }; dirty = true; return; }
    var dx = x - last.x, dy = y - last.y;
    var dist = Math.sqrt(dx * dx + dy * dy);
    if (dist < 2) return;
    var ux = dx / dist, uy = dy / dist;
    strokeDist += dist;
    clearTimeout(strokeTimer);
    strokeTimer = setTimeout(endStroke, 350);   // a pause ends the stroke
    var step = BRUSH / 4, steps = Math.min(80, Math.ceil(dist / step));
    for (var k = 1; k <= steps; k++) plough(last.x + dx * k / steps, last.y + dy * k / steps, ux, uy);
    last = { x: x, y: y };
    dirty = true;
  }

  /* ---------- drawing ---------- */

  // cheap integer hash -> [0,1), so every cell keeps the same grains between frames
  function hash(n) {
    n = (n ^ 61) ^ (n >>> 16); n = n + (n << 3); n = n ^ (n >>> 4);
    n = Math.imul(n, 0x27d4eb2d); n = n ^ (n >>> 15);
    return (n >>> 0) / 4294967296;
  }

  function makeStamps() {
    var radii = [0.9, 1.25, 1.6, 2.0], out = [];
    radii.forEach(function (r) {
      var px = [], R = Math.ceil(r + 1);
      for (var y = -R; y <= R; y++) {
        for (var x = -R; x <= R; x++) {
          var d = Math.sqrt(x * x + y * y);
          var a = Math.max(0, Math.min(1, r + 0.5 - d));     // anti-aliased edge
          if (a <= 0) continue;
          // lit from the top left, shaded bottom right, small specular dot
          var l = Math.max(-1, Math.min(1, -(x + y) / (r * 1.6)));
          var c = 228 + l * 27;
          var spec = (x === -1 && y === -1 && r >= 1.25) ? 1 : 0;
          px.push(x, y, a, spec ? 255 : c, spec ? 255 : c - 2, spec ? 255 : Math.min(255, c + 8));
        }
      }
      out.push(px);
    });
    return out;
  }

  function stamp(data, W, H, cx, cy, st, alpha) {
    for (var k = 0; k < st.length; k += 6) {
      var x = cx + st[k], y = cy + st[k + 1];
      if (x < 0 || y < 0 || x >= W || y >= H) continue;
      var o = (y * W + x) * 4;
      var sa = st[k + 2] * alpha, da = data[o + 3] / 255;
      var oa = sa + da * (1 - sa);
      if (oa <= 0) continue;
      var f = da * (1 - sa);
      data[o] = (st[k + 3] * sa + data[o] * f) / oa;
      data[o + 1] = (st[k + 4] * sa + data[o + 1] * f) / oa;
      data[o + 2] = (st[k + 5] * sa + data[o + 2] * f) / oa;
      data[o + 3] = oa * 255;
    }
  }

  function build() {
    var sx = Math.round(window.scrollX), sy = Math.round(window.scrollY);
    builtX = sx; builtY = sy;
    var c0 = Math.floor(sx / CELL) - 1, r0 = Math.floor(sy / CELL) - 1;

    // soft body: a thin veil under the grains so deep snow reads as a layer
    var w = small.width, h = small.height, data = img.data;
    for (var y = 0; y < h; y++) {
      var gy = r0 + y;
      for (var x = 0; x < w; x++) {
        var gx = c0 + x, o = (y * w + x) * 4;
        if (gx < 0 || gy < 0 || gx >= cols || gy >= rows) { data[o + 3] = 0; continue; }
        var d = depth[gy * cols + gx];
        data[o] = 246; data[o + 1] = 244; data[o + 2] = 250;
        data[o + 3] = Math.min(90, d * 38);
      }
    }
    sctx.putImageData(img, 0, 0);

    // grains: each cell shows more little balls the deeper its snow is
    var G = gimg.data, W = vw, H = vh;
    G.fill(0);
    var cEnd = Math.min(cols - 1, Math.ceil((sx + vw) / CELL) + 1);
    var rEnd = Math.min(rows - 1, Math.ceil((sy + vh) / CELL) + 1);
    for (var gy2 = Math.max(0, r0); gy2 <= rEnd; gy2++) {
      for (var gx2 = Math.max(0, c0); gx2 <= cEnd; gx2++) {
        var i = gy2 * cols + gx2, dd = depth[i];
        if (dd < 0.03) continue;
        var n = Math.min(8, Math.floor(dd * 2.4 + hash(i * 7 + 1)));
        var bx = gx2 * CELL - sx, by = gy2 * CELL - sy;
        for (var k = 0; k < n; k++) {
          var hk = i * 16 + k * 3;
          var ox = (hash(hk) * 1.3 - 0.15) * CELL;
          var oy = (hash(hk + 1) * 1.3 - 0.15) * CELL;
          var size = hash(hk + 2);
          var st = STAMPS[size < 0.45 ? 0 : size < 0.8 ? 1 : size < 0.96 ? 2 : 3];
          stamp(G, W, H, (bx + ox) | 0, (by + oy) | 0, st, 0.4 + 0.2 * grain[i]);
        }
      }
    }
    gctx.putImageData(gimg, 0, 0);
    dirty = false; settleDirty = false;
  }

  function render(now) {
    var sx = window.scrollX, sy = window.scrollY;
    if (melting) {
      if (!meltStart) meltStart = now;
      cover = Math.max(0, 1 - (now - meltStart) / (MELT_TIME * 1000));
    }
    if (cover > 0 && (dirty || Math.round(sx) !== builtX || Math.round(sy) !== builtY ||
        (settleDirty && now - lastBuild > 450))) {
      build();
      lastBuild = now;
    }
    var c0 = Math.floor(builtX / CELL) - 1, r0 = Math.floor(builtY / CELL) - 1;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, vw, vh);
    ctx.imageSmoothingEnabled = true;
    if (cover > 0) {
    ctx.globalAlpha = cover;
    ctx.drawImage(small, c0 * CELL - builtX, r0 * CELL - builtY, small.width * CELL, small.height * CELL);
    ctx.drawImage(grains, 0, 0, vw, vh);
    ctx.globalAlpha = 1;
    }

    // flakes still in the air: big and soft when high, a small crisp grain near the ground
    for (var f = 0; f < flakes.length; f++) {
      var fl = flakes[f];
      var size = (2.4 + fl.z * 11) * fl.size;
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
    render(now);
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
  document.documentElement.addEventListener("mouseleave", endStroke);
  document.addEventListener("touchend", endStroke, { passive: true });

  var lastW = 0;
  window.addEventListener("resize", function () {
    var w = document.documentElement.clientWidth;
    if (w !== lastW) { lastW = w; setup(); } else resizeView();
  });

  sprite = makeSprite();
  STAMPS = makeStamps();
  lastW = document.documentElement.clientWidth;
  setup();
  window.addEventListener("load", function () {
    var h = Math.max(document.body.scrollHeight, document.documentElement.scrollHeight);
    if (Math.ceil(h / CELL) !== rows) setup();
  });
  requestAnimationFrame(frame);

  window.__snow = { wipeTo: wipeTo, endStroke: endStroke }; // for testing
})();
