/* The mountain island: a small team of robots that acts out each section of the page.
   Plain script, no build step. Needs three.min.js. site.js talks to it through window.world:
     world.act(name)        hello | carry | table | map | cameras | crowd | cover | cable | stroll | fly | rest
     world.set(key, value)  team | agents | rig | drones
     world.time(name)       seconds since that scene began, 0 if another one is on
     world.sign(color)      recolours the trail sign
     world.pause()          toggles, returns true while paused
   These are toy versions made for this page, not the methods from the papers. */
(function () {
  'use strict';
  var stage = document.querySelector('.stage'), canvas = stage.querySelector('canvas'), count = stage.querySelector('.count');
  var calm = matchMedia('(prefers-reduced-motion: reduce)').matches, T = window.THREE, renderer;
  try { renderer = new T.WebGLRenderer({ canvas: canvas, antialias: true, alpha: true }); }
  catch (e) { document.documentElement.classList.add('nogl'); return; }
  renderer.shadowMap.enabled = true; renderer.shadowMap.type = T.PCFSoftShadowMap;

  var scene = new T.Scene(), camera = new T.PerspectiveCamera(24, 1, 1, 200);
  var V = function (x, y, z) { return new T.Vector3(x, y, z); }, Y = V(0, 1, 0), TAU = Math.PI * 2;
  function clamp(x, a, b) { return x < a ? a : x > b ? b : x; }
  function mix(a, b, k) { return a + (b - a) * k; }
  function ease(k, dt) { return 1 - Math.exp(-k * dt); }
  function turn(a, b, k) { var d = (b - a) % TAU; if (d > Math.PI) d -= TAU; if (d < -Math.PI) d += TAU; return a + d * k; }
  var seed = 7; function rnd() { seed = (seed * 16807) % 2147483647; return seed / 2147483647; }

  /* ---------- light ---------- */
  var hemi = new T.HemisphereLight(0xfff4e6, 0x8a7f6a, 1.6), sun = new T.DirectionalLight(0xfff0d8, 2.6);
  sun.position.set(9, 15, 8); sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048); sun.shadow.bias = -0.0006; sun.shadow.normalBias = 0.03;
  var sc = sun.shadow.camera; sc.left = sc.bottom = -11; sc.right = sc.top = 11; sc.near = 1; sc.far = 40;
  scene.add(hemi, sun);

  /* ---------- materials: the landscape can dissolve, the actors cannot ---------- */
  var gone = { value: 0 };
  function paint(color, opt) { return new T.MeshLambertMaterial(Object.assign({ color: color }, opt)); }
  function earth(color, opt) {
    var m = paint(color, Object.assign({ flatShading: true }, opt));
    m.onBeforeCompile = function (s) {
      s.uniforms.gone = gone;
      s.fragmentShader = 'uniform float gone;\n' + s.fragmentShader.replace('void main() {', 'void main() {\n if (fract(sin(dot(floor(gl_FragCoord.xy / 2.0), vec2(12.9898, 78.233))) * 43758.5453) < gone) discard;');
    };
    return m;
  }
  var post = earth(0x297195), postTo = post.color.clone();   // the trail sign follows the label colour, see world.sign
  function add(parent, geo, mat, x, y, z) { var m = new T.Mesh(geo, mat); m.position.set(x || 0, y || 0, z || 0); m.castShadow = m.receiveShadow = true; parent.add(m); return m; }
  function rbox(w, h, d, r) {   // a box with round edges, centred
    var s = new T.Shape(), x = w / 2 - r, y = h / 2 - r;
    s.absarc(x, y, r, 0, TAU / 4); s.absarc(-x, y, r, TAU / 4, TAU / 2); s.absarc(-x, -y, r, TAU / 2, TAU * 0.75); s.absarc(x, -y, r, TAU * 0.75, TAU);
    var b = r * 0.6, g = new T.ExtrudeGeometry(s, { depth: d - 2 * b, bevelEnabled: true, bevelThickness: b, bevelSize: b, bevelOffset: -b, bevelSegments: 3, curveSegments: 5 });
    g.translate(0, 0, -d / 2 + b); return g;
  }
  var rod = new T.CylinderGeometry(1, 1, 1, 10), ball = new T.SphereGeometry(1, 20, 14), tmp = V(0, 0, 0);
  function between(m, a, b, r) { tmp.subVectors(b, a); var l = tmp.length() || 1e-4; m.position.copy(a).addScaledVector(tmp, 0.5); m.quaternion.setFromUnitVectors(Y, tmp.divideScalar(l)); m.scale.set(r, l, r); }
  /* the joint of a two-part limb from a to b, bending towards the side given by `side` */
  function joint(a, b, l1, l2, side, out) {
    var d = tmp.subVectors(b, a), len = clamp(d.length(), 0.05, l1 + l2 - 0.002), u = d.normalize(), k = (l1 * l1 - l2 * l2 + len * len) / (2 * len), h = Math.sqrt(Math.max(0, l1 * l1 - k * k));
    var s = side.clone().addScaledVector(u, -side.dot(u)).normalize();
    return out.copy(a).addScaledVector(u, k).addScaledVector(s, h);
  }

  /* ---------- the island ---------- */
  var R = 9.2, land = new T.Group(); scene.add(land);
  var MX = -3.6, MZ = -4, MR = 3.7, MH = 5.4;
  function dry(p) {   // a foothold in the pond moves to the nearest bank
    var dx = p.x - 6.5, dz = p.z - 2.6, q = Math.max(0.05, Math.hypot(dx / 1.82, dz / 1.37)); if (q < 1) { p.x = 6.5 + dx / q; p.z = 2.6 + dz / q; } return p;
  }
  function height(x, z) {
    var dx = x - MX, dz = z - MZ, q = Math.hypot(dx, dz) / MR; if (q >= 1) return 0;
    var a = Math.atan2(dz, dx), side = Math.hypot(dx - 1.5, dz - 0.9);
    return MH * Math.pow(1 - q, 1.2) * (1 + 0.55 * q * Math.sin(a * 5 + 0.8) + 0.3 * q * Math.sin(a * 11 + q * 7)) + 1.3 * Math.exp(-side * side * 1.6) * (1 - q);
  }
  function lift(x, z, up) { return V(x, height(x, z) + up, z); }

  function shore(i) { return R * (1 + 0.018 * Math.sin(i * 1.3) + 0.014 * Math.sin(i * 2.9)); }   // radius of the outline, i = 0 to 72 once round
  (function () {   // the meadow and the rock underneath
    var n = 72, edge = [], i, k;
    for (i = 0; i < n; i++) edge.push(shore(i));
    var s = new T.Shape(); for (i = 0; i < n; i++) s[i ? 'lineTo' : 'moveTo'](Math.cos(i / n * TAU) * edge[i], -Math.sin(i / n * TAU) * edge[i]);
    add(land, new T.ShapeGeometry(s).rotateX(-TAU / 4), earth(0x8fb35a)); land.children[0].castShadow = false; land.children[0].plain = true;   // `plain`: the reconstruction makes its own surface here
    var rings = [[1, 0], [1.005, -0.28], [0.95, -0.55], [0.86, -1.3], [0.62, -2.4], [0.3, -3.3], [0, -3.7]], pos = [], col = [], ix = [], c = new T.Color();
    rings.forEach(function (g, j) {
      for (i = 0; i < n; i++) {
        var w = j > 1 ? 1 + (rnd() - 0.5) * 0.13 : 1, r = edge[i] * g[0] * w; pos.push(Math.cos(i / n * TAU) * r, g[1] + (j > 2 ? (rnd() - 0.5) * 0.5 : 0), Math.sin(i / n * TAU) * r);
        c.set(j < 2 ? 0x6f8f42 : j < 4 ? 0x9a7a5c : 0x7d6a5c); col.push(c.r, c.g, c.b);
      }
    });
    for (k = 0; k < rings.length - 1; k++) for (i = 0; i < n; i++) { var a = k * n + i, b = k * n + (i + 1) % n; ix.push(a, b, a + n, b, b + n, a + n); }
    var g = new T.BufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute(pos, 3)); g.setAttribute('color', new T.Float32BufferAttribute(col, 3)); g.setIndex(ix); g.computeVertexNormals();
    add(land, g, earth(0xffffff, { vertexColors: true, side: T.DoubleSide }));
    var rim = new T.BufferGeometry().setFromPoints(edge.map(function (r, i) { return V(Math.cos(i / n * TAU) * r, 0, Math.sin(i / n * TAU) * r); }));
    land.rim = new T.LineLoop(rim, new T.LineBasicMaterial({ color: 0x17211c, transparent: true, opacity: 0 })); scene.add(land.rim);
  })();

  var peak = (function () {   // the mountain; its vertex colours are also the canvas for the coverage scene
    var A = 96, B = 44, pos = [], col = [], ix = [], i, j, c = new T.Color(), g = new T.BufferGeometry();
    for (j = 0; j <= B; j++) for (i = 0; i < A; i++) {
      var q = Math.pow(j / B, 0.85), a = i / A * TAU, x = MX + Math.cos(a) * q * MR, z = MZ + Math.sin(a) * q * MR, h = height(x, z);
      pos.push(x, h - (j === B ? 0.05 : 0), z);
      var line = 2.7 + 0.5 * Math.sin(a * 5 + 0.8) + 0.25 * Math.sin(a * 13); c.set(h > line ? 0xfffaf2 : h > 0.75 + 0.25 * Math.sin(a * 7) ? (i + j) % 5 ? 0x9b8f83 : 0x8b8076 : 0x7da04f); col.push(c.r, c.g, c.b);
    }
    for (j = 0; j < B; j++) for (i = 0; i < A; i++) { var p = j * A + i, r = j * A + (i + 1) % A; ix.push(p, r, p + A, r, r + A, p + A); }
    g.setAttribute('position', new T.Float32BufferAttribute(pos, 3)); g.setAttribute('color', new T.Float32BufferAttribute(col, 3)); g.setIndex(ix); g.computeVertexNormals();
    var m = add(land, g, earth(0xffffff, { vertexColors: true })); m.base = Float32Array.from(col); m.plain = true; m.at = function (x, z) { var q = Math.hypot(x - MX, z - MZ) / MR; return (Math.min(B, Math.round(Math.pow(q, 1 / 0.85) * B)) * A + (Math.round(Math.atan2(z - MZ, x - MX) / TAU * A) + A) % A) * 3; }; return m;
  })();

  (function () {   // path, pond, hut, trees, rocks and a trail sign in the label colour
    var path = new T.CatmullRomCurve3([V(4.1, 0, -2.3), V(2.6, 0, -0.9), V(-1.6, 0, 0.6), V(-4.2, 0, 2.2), V(-6.2, 0, 5.9)]), sand = earth(0xe0c58e);
    for (var i = 0; i <= 26; i++) { var p = path.getPoint(i / 26), st = add(land, new T.CylinderGeometry(0.3 + rnd() * 0.1, 0.36, 0.05, 7), sand, p.x + (rnd() - 0.5) * 0.12, 0.012, p.z); st.rotation.y = rnd() * 6; st.castShadow = false; st.plain = true; }
    land.path = path.getPoints(60); land.trees = [];
    var pond = add(land, new T.CircleGeometry(1.45, 26).rotateX(-TAU / 4).scale(1.1, 1, 0.8), earth(0x5fb4c9), 6.5, 0.03, 2.6); pond.castShadow = false; pond.plain = true;
    add(land, new T.TorusGeometry(1.45, 0.1, 5, 26).rotateX(TAU / 4).scale(1.1, 0.7, 0.8), earth(0xcdbf9e), 6.5, 0, 2.6);

    var hut = new T.Group(), wood = earth(0x8a5a36), dark = earth(0x5d3b26); hut.position.set(4.7, 0, -4.1); hut.rotation.y = -0.35; land.add(hut);
    add(hut, new T.BoxGeometry(2.9, 0.45, 2.3), earth(0xb9b0a2), 0, 0.22, 0); add(hut, new T.BoxGeometry(2.7, 1.25, 2.1), wood, 0, 1.05, 0);
    var gable = new T.Shape(); gable.moveTo(-1.35, 0); gable.lineTo(1.35, 0); gable.lineTo(0, 0.95); gable.closePath();
    add(hut, new T.ExtrudeGeometry(gable, { depth: 2.1, bevelEnabled: false }), wood, 0, 1.67, -1.05);
    [-1, 1].forEach(function (s) { var r = add(hut, new T.BoxGeometry(2.05, 0.12, 2.8), dark, s * 0.84, 2.17, 0); r.rotation.z = -s * 0.615; });
    add(hut, new T.BoxGeometry(0.34, 0.8, 0.34), earth(0xb9b0a2), 0.75, 2.75, -0.5); add(hut, new T.BoxGeometry(0.55, 1, 0.06), dark, 0.6, 0.95, 1.06);
    land.panes = earth(0xfde9b0, { emissive: 0xffb43c, emissiveIntensity: 0 });
    add(hut, new T.BoxGeometry(0.62, 0.5, 0.07), land.panes, -0.55, 1.15, 1.06); add(hut, new T.BoxGeometry(0.4, 0.36, 0.07), land.panes, 0, 2, 1.06); add(hut, new T.BoxGeometry(0.07, 0.5, 0.7), land.panes, 1.36, 1.15, 0);
    [0, 1, 2, 3].forEach(function (k) { add(hut, new T.BoxGeometry(0.6, 0.16, 0.3), earth(0xb98652), -1.85, 0.1 + k * 0.17, 0.4 - (k % 2) * 0.1); });

    var bark = earth(0x6b4a30), pine = [earth(0x3f6e4a), earth(0x4f8052), earth(0x356046)];
    [[7.5, -1.3, 1.2], [7.7, -3.3, 0.95], [6.9, -5.1, 1.25], [2.2, -7.9, 1.3], [3.7, -7.5, 1], [0.9, -7.5, 0.95], [-7.7, 1.1, 1.15], [-7.9, 2.9, 0.9], [-6.8, -0.4, 0.8], [8.3, 0.5, 0.75], [-7, 4.5, 0.7]].forEach(function (t, i) {
      land.trees.push(t);
      var g = new T.Group(); g.position.set(t[0], 0, t[1]); g.scale.setScalar(t[2]); g.rotation.y = i; land.add(g);
      add(g, new T.CylinderGeometry(0.1, 0.14, 0.6, 6), bark, 0, 0.3, 0);
      [[0.78, 1.05, 0.95], [0.62, 0.95, 1.5], [0.42, 0.85, 2.05]].forEach(function (c) { add(g, new T.ConeGeometry(c[0], c[1], 8), pine[i % 3], 0, c[2], 0); });
    });
    [[-5.6, 3.9, 0.42], [-6, 3.5, 0.26], [4.9, 6.6, 0.4], [5.4, 6.2, 0.24], [1.5, -5.2, 0.3], [-1.4, 7.9, 0.3]].forEach(function (r, i) { var m = add(land, new T.IcosahedronGeometry(r[2], 0), earth(0xa79c90), r[0], r[2] * 0.4, r[1]); m.rotation.set(i, i * 2, 0); });
    var bloom = [earth(0xffffff), earth(0xf0587a), earth(0xffcf24)], petal = new T.IcosahedronGeometry(0.055, 0);
    for (i = 0; i < 90; i++) { var a = rnd() * TAU, r = 2 + rnd() * 6.7, x = Math.cos(a) * r, z = Math.sin(a) * r; if (Math.hypot(x - MX, z - MZ) < MR + 0.2 || Math.hypot(x - 6.5, z - 2.6) < 1.9 || Math.hypot(x - 4.7, z + 4.1) < 2.2) continue; add(land, petal, bloom[i % 3], x, 0.06, z).castShadow = false; }
    add(land, new T.CylinderGeometry(0.05, 0.05, 2.2, 7), earth(0xd9d5cc), -5.1, 1.1, 2.7);
    [[1.95, 0.5], [1.62, 3.5]].forEach(function (s) {
      var f = new T.Shape(); f.moveTo(0, -0.13); f.lineTo(0.95, -0.13); f.lineTo(1.13, 0); f.lineTo(0.95, 0.13); f.lineTo(0, 0.13); f.closePath();
      add(land, new T.ExtrudeGeometry(f, { depth: 0.05, bevelEnabled: false }), post, -5.1, s[0], 2.7).rotation.y = s[1];
    });
  })();

  /* ---------- the actors. Each has a `show` flag and grows or shrinks when it changes ---------- */
  var actors = [];
  function actor(a) { a.show = false; a.size = 0; a.root.visible = false; scene.add(a.root); actors.push(a); return a; }
  var COL = [0xffcf24, 0xff6b4a, 0x37c8c3, 0xb692ff], ink = paint(0x23282b), steel = paint(0xcfd3d3), red = paint(0xd8291c), lampMat = new T.MeshBasicMaterial({ color: 0xf6fbff });

  /* the pyramid of view of a camera */
  function frustum(color) {
    var w = 0.62, h = 0.4, d = 1.05, c = [[d, h, w], [d, h, -w], [d, -h, -w], [d, -h, w]], p = [];
    c.forEach(function (a, i) { var b = c[(i + 1) % 4]; p.push(0, 0, 0, a[0], a[1], a[2], a[0], a[1], a[2], b[0], b[1], b[2]); });
    var g = new T.BufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute(p, 3));
    var l = new T.LineSegments(g, new T.LineBasicMaterial({ color: color })); l.visible = false; return l;
  }

  function Dog(i) {
    var root = new T.Group(), body = new T.Group(); root.add(body); this.root = root; this.body = body;
    this.x = this.z = this.a = 0; this.vx = this.vz = 0; this.rest = 0; this.phase = 0; this.hold = null; this.bob = 0;
    add(body, rbox(1.3, 0.34, 0.5, 0.12), red); add(body, rbox(0.8, 0.12, 0.34, 0.05), ink, -0.08, 0.2, 0);
    add(body, rbox(0.12, 0.26, 0.4, 0.05), ink, 0.63, 0.01, 0); add(body, new T.BoxGeometry(0.02, 0.05, 0.26), lampMat, 0.695, 0.03, 0);
    add(body, rbox(0.12, 0.24, 0.38, 0.05), ink, -0.63, 0, 0); add(body, new T.CylinderGeometry(0.09, 0.09, 0.12, 14), steel, -0.36, 0.31, 0);
    this.tag = add(body, new T.CylinderGeometry(0.095, 0.095, 0.045, 14), paint(COL[i]), -0.36, 0.39, 0);
    this.legs = [[1, 1], [1, -1], [-1, 1], [-1, -1]].map(function (s, k) {
      var hip = V(s[0] * 0.47, 0, s[1] * 0.33); add(body, new T.CylinderGeometry(0.11, 0.11, 0.16, 14).rotateX(TAU / 4), ink, hip.x, hip.y, hip.z);
      return { hip: hip, bend: V(-s[0], 0, 0), group: k === 0 || k === 3 ? 0 : 1, foot: V(0, 0, 0), from: V(0, 0, 0), swing: false, a: add(root, rod, red), b: add(root, rod, steel), knee: add(root, ball, ink), toe: add(root, ball, ink) };
    });
    this.arm = { a: add(root, rod, steel), b: add(root, rod, steel), j: add(root, ball, ink), s: add(root, ball, ink), h: add(root, rbox(0.16, 0.1, 0.18, 0.03), ink), at: V(0.62, 1.2, 0) };
    this.eyes = [0, 1, 2, 3].map(function (k) { var f = frustum(COL[i]); f.rotation.y = -k * TAU / 4; f.position.set(k === 0 ? 0.7 : k === 2 ? -0.7 : 0, 0.05, k === 1 ? 0.3 : k === 3 ? -0.3 : 0); body.add(f); return f; });
    actor(this);
  }
  Dog.prototype.put = function (x, z, a) { this.x = x; this.z = z; this.a = a; this.vx = this.vz = 0; this.hold = null; this.rest = 0; this.bare = false; var me = this; this.legs.forEach(function (l) { me.plant(l, 0, l.foot); l.swing = false; }); };
  Dog.prototype.plant = function (l, ahead, out) { var c = Math.cos(this.a), s = Math.sin(this.a), wide = 1.1 + this.rest * 0.35; return dry(out.set(this.x + c * l.hip.x * (1 + this.rest * 0.25) - s * l.hip.z * wide + this.vx * ahead, 0.05, this.z + s * l.hip.x * (1 + this.rest * 0.25) + c * l.hip.z * wide + this.vz * ahead)); };
  Dog.prototype.local = function (p, out) { var dx = p.x - this.x, dz = p.z - this.z, c = Math.cos(this.a), s = Math.sin(this.a); return out.set(dx * c + dz * s, p.y, -dx * s + dz * c); };
  Dog.prototype.move = function (x, z, a, dt) { if (dt > 0) { var k = ease(10, dt); this.vx = mix(this.vx, (x - this.x) / dt, k); this.vz = mix(this.vz, (z - this.z) / dt, k); } this.x = x; this.z = z; this.a = a; };
  var P = V(0, 0, 0), Q = V(0, 0, 0), S = V(0, 0, 0), J = V(0, 0, 0), UP = V(-0.25, 1, 0);
  Dog.prototype.update = function (dt) {
    var me = this, speed = Math.hypot(this.vx, this.vz), off = 0, half = 0.24;
    this.legs.forEach(function (l) { off = Math.max(off, l.foot.distanceTo(me.plant(l, 0, P))); });
    if (speed > 0.08 || off > 0.1 || this.phase % 0.5 > 0.03) this.phase = (this.phase + dt / (2 * half)) % 1; else this.phase = Math.round(this.phase * 2) / 2 % 1;
    var y = mix(0.8, 0.27, this.rest) + Math.sin(this.phase * TAU * 2) * 0.012 * Math.min(1, speed);
    this.root.position.set(this.x, 0, this.z); this.root.rotation.y = -this.a; this.body.position.y = y;
    this.legs.forEach(function (l) {
      var k = (this.phase * 2 + l.group) % 2, on = k < 1 && (speed > 0.08 || off > 0.06);
      if (on) { if (!l.swing) { l.swing = true; l.from.copy(l.foot); } this.plant(l, half * 0.5, P); l.foot.lerpVectors(l.from, P, k * k * (3 - 2 * k)); l.foot.y = 0.05 + Math.sin(k * Math.PI) * 0.17; }
      else { l.swing = false; l.foot.y = 0.05; if (l.foot.distanceTo(this.plant(l, 0, P)) > 0.75) l.foot.copy(P); }
      this.local(l.foot, Q); S.copy(l.hip); S.y += y; joint(S, Q, 0.42, 0.44, l.bend, J);
      between(l.a, S, J, 0.062); between(l.b, J, Q, 0.04); l.knee.position.copy(J); l.knee.scale.setScalar(0.075); l.toe.position.copy(Q); l.toe.scale.setScalar(0.06);
    }, this);
    var A = this.arm; A.a.visible = A.b.visible = A.j.visible = A.s.visible = A.h.visible = !this.bare; if (this.hold) this.local(this.hold, P); else P.set(0.62, y + 0.42 - this.rest * 0.12, 0);
    A.at.lerp(P, this.hold ? 1 : ease(6, dt)); S.set(0.33, y + 0.2, 0); joint(S, A.at, 0.62, 0.62, UP, J);
    between(A.a, S, J, 0.05); between(A.b, J, A.at, 0.042); A.j.position.copy(J); A.j.scale.setScalar(0.075); A.s.position.copy(S); A.s.scale.setScalar(0.1); A.h.position.copy(A.at);
  };
  Dog.prototype.look = function (n) { this.eyes.forEach(function (e, k) { e.visible = k < n; }); };

  function Drone(i) {
    var root = new T.Group(); this.root = root; this.p = V(0, 3, 0); this.a = 0; this.v = V(0, 0, 0); this.spin = [];
    add(root, rbox(0.42, 0.15, 0.26, 0.06), paint(0xf4f1ea)); add(root, new T.BoxGeometry(0.2, 0.05, 0.16), paint(COL[i]), -0.02, 0.09, 0); add(root, ball, ink, 0.2, -0.05, 0).scale.setScalar(0.065);
    var disc = new T.MeshBasicMaterial({ color: COL[i], transparent: true, opacity: 0.55, side: T.DoubleSide, depthWrite: false });
    [[1, 1], [1, -1], [-1, 1], [-1, -1]].forEach(function (s) {
      var m = add(root, rod, ink); between(m, V(0, 0.02, 0), V(s[0] * 0.33, 0.06, s[1] * 0.33), 0.022); add(root, new T.CylinderGeometry(0.035, 0.04, 0.09, 8), ink, s[0] * 0.33, 0.07, s[1] * 0.33);
      var d = add(root, new T.CircleGeometry(0.2, 20).rotateX(-TAU / 4), disc, s[0] * 0.33, 0.125, s[1] * 0.33); d.castShadow = false;
    });
    this.eye = frustum(COL[i]); this.eye.rotation.z = -0.65; this.eye.position.set(0.2, -0.05, 0); root.add(this.eye); actor(this);
  }
  Drone.prototype.put = function (p, a) { this.p.copy(p); this.a = a; this.v.set(0, 0, 0); };
  Drone.prototype.move = function (p, a, dt) { if (dt > 0) { P.subVectors(p, this.p).divideScalar(dt); this.v.lerp(P, ease(5, dt)); } this.p.copy(p); this.a = a; };
  Drone.prototype.update = function (dt, t) { this.root.position.copy(this.p); this.root.position.y += Math.sin(t * 2.3 + this.p.x) * 0.04; this.root.rotation.set(0, -this.a, -clamp(Math.hypot(this.v.x, this.v.z) * 0.1, 0, 0.25), 'YXZ'); };

  var person = (function () {   // sunglasses, a white shirt and a grey backpack
    var root = new T.Group(), top = new T.Group(), skin = paint(0xf0c3a0), shirt = paint(0xf7f5f0), cloth = paint(0x3a4a5e), hair = paint(0x1d1b1a), pack = paint(0x7b7f86), me = { root: root, x: 0, z: 0, a: 0, v: 0, phase: 0, hand: null, wave: 0, sit: 0 };
    root.add(top);
    add(top, rbox(0.26, 0.62, 0.42, 0.11), shirt, 0, 0.36, 0); add(top, rbox(0.24, 0.5, 0.34, 0.1), pack, -0.22, 0.4, 0); add(top, rod, skin, 0, 0.7, 0).scale.set(0.06, 0.12, 0.06);
    var head = new T.Group(); head.position.set(0.01, 0.9, 0); top.add(head); add(head, ball, skin).scale.set(0.17, 0.2, 0.165);
    var h = add(head, new T.SphereGeometry(1, 18, 10, 0, TAU, 0, TAU * 0.27), hair, -0.02, 0.03, 0); h.scale.set(0.195, 0.2, 0.185); h.rotation.z = 0.35;
    [-1, 1].forEach(function (s) { add(head, rbox(0.03, 0.075, 0.115, 0.012), ink, 0.158, 0.02, s * 0.068); }); add(head, new T.BoxGeometry(0.02, 0.018, 0.3), ink, 0.15, 0.045, 0);
    var legs = [-1, 1].map(function (s) { return { s: s, a: add(root, rod, cloth), b: add(root, rod, cloth), shoe: add(root, rbox(0.26, 0.1, 0.12, 0.04), paint(0xa8462c)) }; });
    var arms = [-1, 1].map(function (s) { return { s: s, a: add(root, rod, shirt), b: add(root, rod, skin), h: add(root, ball, skin), at: V(0, 0.9, s * 0.3) }; });
    me.put = function (x, z, a) { me.x = x; me.z = z; me.a = a; me.v = 0; me.hand = null; me.wave = 0; me.sit = 0; };
    me.move = function (x, z, a, dt) { if (dt > 0) me.v = mix(me.v, Math.hypot(x - me.x, z - me.z) / dt, ease(10, dt)); me.x = x; me.z = z; me.a = a; };
    me.update = function (dt, t) {
      me.phase += me.v * dt * 4.2; var amp = clamp(me.v, 0, 1), hip = mix(0.92, 0.42, me.sit) + Math.abs(Math.sin(me.phase)) * 0.03 * amp;
      root.position.set(me.x, 0, me.z); root.rotation.y = -me.a; top.position.y = hip;
      legs.forEach(function (l) {
        var f = me.phase + (l.s > 0 ? Math.PI : 0); S.set(0, hip, l.s * 0.11); Q.set(Math.sin(f) * 0.3 * amp + me.sit * 0.62, 0.07 + Math.max(0, Math.cos(f)) * 0.13 * amp, l.s * 0.12);
        joint(S, Q, 0.46, 0.46, V(1, me.sit, 0), J); between(l.a, S, J, 0.085); between(l.b, J, Q, 0.065); l.shoe.position.set(Q.x + 0.05, Q.y - 0.02, Q.z);
      });
      arms.forEach(function (m) {
        S.set(0, hip + 0.58, m.s * 0.26);
        if (m.s > 0 && me.hand) { var dx = me.hand.x - me.x, dz = me.hand.z - me.z, c = Math.cos(me.a), s = Math.sin(me.a); P.set(dx * c + dz * s, me.hand.y, -dx * s + dz * c); }
        else if (m.s > 0 && me.wave) P.set(0.12, hip + 1.12, 0.52 + Math.sin(t * 7) * 0.13);
        else P.set(0.06 - Math.sin(me.phase + (m.s > 0 ? Math.PI : 0)) * 0.24 * amp + me.sit * 0.36, hip + 0.02 + me.sit * 0.14, m.s * 0.31);
        m.at.lerp(P, me.hand && m.s > 0 ? 1 : ease(12, dt)); joint(S, m.at, 0.31, 0.33, V(-0.6, -0.8, m.s * 0.5), J);
        between(m.a, S, J, 0.068); between(m.b, J, m.at, 0.045); m.h.position.copy(m.at); m.h.scale.setScalar(0.062);
      });
    };
    return actor(me);
  })();

  /* ---------- the two humanoids of the first scene, modelled in metres and then scaled to the island ---------- */
  function shell(r) {   // a turned limb cover; r lists the radii from the upper end to the lower one
    var n = r.length - 1, g = new T.CylinderGeometry(1, 1, 1, 16, n), p = g.attributes.position; for (var i = 0; i < p.count; i++) { var k = r[Math.round((p.getY(i) + 0.5) * n)]; p.setX(i, p.getX(i) * k); p.setZ(i, p.getZ(i) * k); } return g;
  }
  function plate(pts, depth, b) {   // a front view given as [half width, height] from top to bottom, with round edges; it faces +x
    var s = new T.Shape(); pts.forEach(function (q, i) { if (i) s.lineTo(q[0], q[1]); else s.moveTo(q[0], q[1]); }); pts.slice().reverse().forEach(function (q) { s.lineTo(-q[0], q[1]); }); s.closePath();
    var g = new T.ExtrudeGeometry(s, { depth: depth - 2 * b, bevelEnabled: b > 0, bevelThickness: b, bevelSize: b, bevelOffset: -b, bevelSegments: 4 }); g.translate(0, 0, b - depth / 2); return g.rotateY(TAU / 4);
  }
  function Humanoid(o) {
    var root = new T.Group(), g = new T.Group(), top = new T.Group(), TALL = 1.135, me = { root: root, x: 0, z: 0, a: 0, v: 0, phase: 0, wave: 0, sit: 0, hold: null, back: false }; g.scale.setScalar(TALL); root.add(g); g.add(top);   // hold: where the left and the right hand go
    var legs = [-1, 1].map(function (s) {
      add(g, ball, o.dark, 0, o.hip, s * (o.stance - 0.03)).scale.setScalar(0.062);
      return { s: s, a: add(g, shell(o.thighs), o.skin), b: add(g, shell(o.shins), o.skin), knee: add(g, new T.CylinderGeometry(o.knee, o.knee, 0.115, 18).rotateX(TAU / 4), o.dark), heel: add(g, ball, o.dark), shoe: add(g, rbox(0.2, 0.055, 0.082, 0.026), o.dark) };
    });
    var arms = [-1, 1].map(function (s) {
      add(top, ball, o.skin, 0, o.shoulder, s * o.reach).scale.set(0.062, 0.062, 0.058);
      if (o.cap) add(top, new T.CylinderGeometry(0.04, 0.04, 0.03, 18).rotateZ(TAU / 4), o.dark, 0.052, o.shoulder, s * o.reach);
      return { s: s, a: add(top, shell(o.upper), o.skin), b: add(top, shell(o.lower), o.skin), j: add(top, ball, o.dark), h: add(top, rbox(0.055, 0.095, 0.07, 0.025), o.dark), at: V(0.1, o.shoulder - 0.38, s * 0.25) };
    });
    o.build(g, top);
    me.eye = frustum(COL[3]); me.eye.position.set(0.08, 1.22, 0); top.add(me.eye);
    me.put = function (x, z, a) { me.x = x; me.z = z; me.a = a; me.v = me.wave = me.sit = 0; me.hold = null; me.back = false; };
    me.move = function (x, z, a, dt) { if (dt > 0) me.v = mix(me.v, Math.hypot(x - me.x, z - me.z) / dt, ease(10, dt)); me.x = x; me.z = z; me.a = a; };
    me.update = function (dt, t) {
      me.phase += me.v * dt * (me.back ? -4.6 : 4.6); var amp = clamp(me.v, 0, 1), low = amp * (0.05 - 0.014 * Math.abs(Math.sin(me.phase))) + me.sit * (o.hip - 0.41); g.position.y = -low * TALL;
      legs.forEach(function (l) {
        var f = me.phase + (l.s > 0 ? Math.PI : 0); S.set(0, o.hip, l.s * o.stance); Q.set(-0.01 + Math.sin(f) * 0.2 * amp + me.sit * (o.thigh + 0.03), 0.1 + low + Math.max(0, Math.cos(f)) * 0.07 * amp, l.s * (o.stance + 0.025));
        joint(S, Q, o.thigh, o.shin, V(1, 0, 0), J); between(l.a, S, J, 1); between(l.b, J, Q, 1); l.knee.position.copy(J); l.heel.position.copy(Q); l.heel.scale.setScalar(0.036); l.shoe.position.set(Q.x + 0.035, Q.y - 0.07, Q.z);
      });
      root.position.set(me.x, 0, me.z); root.rotation.y = -me.a; top.rotation.y = o.turn && !me.hold ? o.turn * Math.sin(t * 0.8) : 0; top.position.y = 0.004 * Math.sin(t * 1.7);
      arms.forEach(function (m) {
        S.set(0, o.shoulder, m.s * o.reach);
        if (me.hold) { var q = me.hold[m.s > 0 ? 1 : 0], dx = (q.x - me.x) / TALL, dz = (q.z - me.z) / TALL, c = Math.cos(me.a), n = Math.sin(me.a); P.set(dx * c + dz * n, (q.y - g.position.y) / TALL - top.position.y, dz * c - dx * n); }
        else if (m.s > 0 && me.wave) P.set(0.1, o.shoulder + 0.2, o.reach + 0.16 + Math.sin(t * 6) * 0.07); else if (me.sit) P.set(o.thigh * 0.72, o.hip + 0.1, m.s * o.stance * 1.15); else P.set(0.09 - Math.sin(me.phase + (m.s > 0 ? Math.PI : 0)) * 0.15 * amp, o.shoulder - 0.36 + 0.03 * amp, m.s * (o.reach + 0.07));
        m.at.lerp(P, me.hold ? 1 : ease(12, dt)); joint(S, m.at, 0.2, 0.21, V(-0.8, -0.5, m.s * 0.5), J);
        between(m.a, S, J, 1); between(m.b, J, m.at, 1); m.j.position.copy(J); m.j.scale.setScalar(0.042); m.h.quaternion.copy(m.b.quaternion); m.h.position.copy(m.at).addScaledVector(tmp.subVectors(m.at, J).normalize(), 0.045);
      });
    };
    return actor(me);
  }
  var g1 = (function () {   // Unitree G1, 1.32 m: silver covers, black waist, a dark visor with a ring of blue light
    var white = paint(0xe9ecef), black = paint(0x1f2326), blue = new T.MeshBasicMaterial({ color: 0x4fd2ff });
    return Humanoid({
      skin: white, dark: black, hip: 0.72, stance: 0.085, thigh: 0.33, shin: 0.31, knee: 0.043, shoulder: 1.06, reach: 0.185,
      thighs: [0.062, 0.074, 0.072, 0.062, 0.048], shins: [0.046, 0.054, 0.05, 0.038, 0.028], upper: [0.05, 0.05, 0.044, 0.04], lower: [0.04, 0.042, 0.037, 0.032],
      build: function (g, top) {
        add(g, rbox(0.15, 0.13, 0.16, 0.04), black, 0, 0.745, 0); add(top, new T.CylinderGeometry(0.052, 0.06, 0.08, 18), black, 0, 0.83, 0);
        add(top, plate([[0.1, 1.115], [0.148, 1.085], [0.143, 0.99], [0.1, 0.85]], 0.17, 0.028), white); add(top, plate([[0.018, 1.066], [0.001, 1.048]], 0.01, 0), black, 0.087, 0, 0);
        add(top, new T.CylinderGeometry(0.036, 0.062, 0.09, 18), black, 0, 1.135, 0);
        add(top, ball, black, -0.012, 1.245, 0).scale.set(0.088, 0.082, 0.082); add(top, ball, black, 0.012, 1.215, 0).scale.set(0.07, 0.09, 0.064);
        var ring = new T.CatmullRomCurve3([[0, 0.052], [0.045, 0.044], [0.056, 0.012], [0.042, -0.04], [0, -0.066], [-0.042, -0.04], [-0.056, 0.012], [-0.045, 0.044]].map(function (q) { return V(0.082 - q[0] * q[0] * 9, 1.222 + q[1], q[0]); }), true);
        ring.getPoints(28).forEach(function (q, i, all) { if (!i) return; var m = add(top, rod, blue); m.castShadow = false; between(m, all[i - 1], q, 0.0055); }); add(top, new T.BoxGeometry(0.012, 0.009, 0.07), blue, 0.081, 1.24, 0).castShadow = false;
      }
    });
  })();
  var pm01 = (function () {   // EngineAI PM01, 1.38 m: gunmetal covers, a round lamp and a red panel on the chest, and a waist that turns
    var metal = paint(0x8b949b), black = paint(0x2a3034), pale = paint(0xcdd3d6), alarm = paint(0xe2452b), glow = new T.MeshBasicMaterial({ color: 0xffb3a6 }), core = new T.MeshBasicMaterial({ color: 0xffffff });
    return Humanoid({
      skin: metal, dark: black, cap: true, turn: 0.38, hip: 0.77, stance: 0.1, thigh: 0.34, shin: 0.35, knee: 0.05, shoulder: 1.085, reach: 0.2,
      thighs: [0.058, 0.064, 0.058, 0.056, 0.05], shins: [0.04, 0.054, 0.052, 0.04, 0.032], upper: [0.052, 0.048, 0.046, 0.046], lower: [0.036, 0.043, 0.037, 0.028],
      build: function (g, top) {
        add(g, rbox(0.14, 0.11, 0.15, 0.045), black, 0, 0.76, 0); add(g, plate([[0.085, 0.885], [0.09, 0.85], [0.045, 0.78]], 0.15, 0.022), metal); add(top, new T.CylinderGeometry(0.066, 0.066, 0.07, 18), black, 0, 0.895, 0);
        add(top, plate([[0.095, 1.165], [0.15, 1.13], [0.15, 1.05], [0.112, 0.97]], 0.18, 0.028), metal); add(top, plate([[0.1, 1.04], [0.122, 1.01], [0.105, 0.935], [0.085, 0.915]], 0.192, 0.022), black);
        add(top, plate([[0.034, 1.048], [0.044, 1.03], [0.026, 0.985]], 0.014, 0), alarm, 0.097, 0, 0);
        add(top, new T.CylinderGeometry(0.036, 0.036, 0.022, 24).rotateZ(TAU / 4), black, 0.088, 1.095, 0); add(top, new T.CylinderGeometry(0.027, 0.027, 0.026, 24).rotateZ(TAU / 4), glow, 0.09, 1.095, 0); add(top, new T.CylinderGeometry(0.012, 0.012, 0.03, 16).rotateZ(TAU / 4), core, 0.091, 1.095, 0);
        add(top, new T.CylinderGeometry(0.044, 0.056, 0.09, 18), black, 0, 1.19, 0);
        add(top, ball, metal, 0, 1.3, 0).scale.set(0.084, 0.086, 0.074); add(top, plate([[0.06, 1.3], [0.058, 1.255], [0.03, 1.212]], 0.13, 0.018), metal, 0.008, 0, 0);
        add(top, rbox(0.03, 0.026, 0.1, 0.01), black, 0.074, 1.292, 0); add(top, plate([[0.026, 1.268], [0.016, 1.225]], 0.01, 0), pale, 0.075, 0, 0);
      }
    });
  })();

  function thing(root, update) { return actor({ root: root, update: update || function () {} }); }
  /* a travelling trunk, length along x. Everyone holds it by a handle that stands clear of the trunk, never by the trunk itself */
  var GRIP = { end: 0.99, side: 0.44, along: -0.42, y: 0.14, high: 1.06 };   // handle bars, from the middle of the trunk; `high` is their height above the ground
  var crate = (function () {
    var g = new T.Group(), body = paint(0x2b7a90), cream = paint(0xf3e6cc), strap = paint(0xb8743f), brass = paint(0xe0b04c), m;
    add(g, rbox(1.7, 0.46, 0.6, 0.06), body); add(g, rbox(1.712, 0.03, 0.612, 0.01), cream, 0, 0.07, 0);
    [-1, 1].forEach(function (x) {
      add(g, rbox(0.12, 0.482, 0.622, 0.03), strap, x * 0.42, 0, 0);
      [-1, 1].forEach(function (z) { [-1, 1].forEach(function (y) { add(g, rbox(0.14, 0.12, 0.14, 0.035), brass, x * 0.791, y * 0.181, z * 0.241); }); });
      m = add(g, rod, strap); between(m, V(x * GRIP.end, GRIP.y, -0.17), V(x * GRIP.end, GRIP.y, 0.17), 0.026);
      [-1, 1].forEach(function (z) {
        m = add(g, rod, brass); between(m, V(x * 0.84, GRIP.y, z * 0.16), V(x * GRIP.end, GRIP.y, z * 0.16), 0.02);
        m = add(g, rod, strap); between(m, V(x * 0.42 - 0.17, GRIP.y, z * GRIP.side), V(x * 0.42 + 0.17, GRIP.y, z * GRIP.side), 0.026);
        [-0.16, 0.16].forEach(function (d) { m = add(g, rod, brass); between(m, V(x * 0.42 + d, GRIP.y, z * 0.29), V(x * 0.42 + d, GRIP.y, z * GRIP.side), 0.02); });
      });
    });
    add(g, rbox(0.12, 0.11, 0.63, 0.02), brass, 0, 0.06, 0); return thing(g);
  })();
  var table = (function () {
    var g = new T.Group(), wood = paint(0xc68a52), dark = paint(0x9a6236), seam = paint(0xa8703f);
    add(g, rbox(1.5, 0.07, 0.92, 0.025), wood, 0, 0.035, 0); [-0.23, 0, 0.23].forEach(function (z) { add(g, new T.BoxGeometry(1.46, 0.004, 0.01), seam, 0, 0.0705, z).castShadow = false; });
    [-1, 1].forEach(function (x) {
      add(g, new T.BoxGeometry(0.035, 0.1, 0.66), dark, x * 0.58, -0.05, 0); add(g, new T.BoxGeometry(1.12, 0.1, 0.035), dark, 0, -0.05, x * 0.36);
      [-1, 1].forEach(function (z) { add(g, new T.CylinderGeometry(0.045, 0.03, 0.62, 10), wood, x * 0.58, -0.31, z * 0.36); });
    });
    return thing(g);
  })();
  var pull = (function () {   // the inferred force
    var g = new T.Group(), m = new T.MeshBasicMaterial({ color: 0xffcf24 }), a = add(g, rod, m), b = add(g, new T.ConeGeometry(0.17, 0.36, 14), m); a.castShadow = b.castShadow = false; var o = thing(g);
    o.set = function (at, dx, dz, len) { g.position.copy(at); g.rotation.y = -Math.atan2(dz, dx); var l = Math.max(0.02, len); a.rotation.z = b.rotation.z = -TAU / 4; a.scale.set(0.06, l, 0.06); a.position.x = l / 2; b.position.x = l + 0.17; b.scale.setScalar(clamp(l * 2.5, 0.01, 1)); }; return o;
  })();
  var dogs = [new Dog(1), new Dog(3), new Dog(0)], drones = [new Drone(0), new Drone(2), new Drone(1)];

  /* the cable robot, drawn at the scale SMALL, and the tree stump it has to pass */
  var SMALL = 0.6;
  function small(g) { var o = new T.Group(); g.scale.setScalar(SMALL); o.add(g); return thing(o); }
  var carts = [0, 1, 2, 3].map(function (i) {
    var g = new T.Group(); add(g, rbox(0.8, 0.24, 0.66, 0.08), paint(0xf4f1ea), 0, 0.3, 0); add(g, new T.BoxGeometry(0.3, 0.14, 0.3), red, 0, 0.46, 0); add(g, rod, steel, 0, 1.5, 0).scale.set(0.05, 2.2, 0.05); add(g, ball, ink, 0, 2.6, 0).scale.setScalar(0.09);
    [[1, 1], [1, -1], [-1, 1], [-1, -1]].forEach(function (s) { add(g, new T.CylinderGeometry(0.14, 0.14, 0.1, 14).rotateX(TAU / 4), ink, s[0] * 0.27, 0.14, s[1] * 0.35); });
    var c = small(g); c.sx = i % 3 ? -1 : 1; c.sz = i < 2 ? 1 : -1; return c;
  });
  var plate = (function () { var g = new T.Group(); add(g, rbox(0.95, 0.14, 0.95, 0.06), red); add(g, new T.BoxGeometry(0.44, 0.34, 0.44), paint(0xdba968), 0, 0.24, 0); return small(g); })();
  var cables = [0, 1, 2, 3].map(function () { var g = new T.Group(), m = add(g, rod, ink), c = thing(g); c.m = m; return c; });
  var stump = (function () {
    var g = new T.Group(), bark = earth(0x7a5233), wood = paint(0xe3bd86), ring = paint(0xb98a55), TALL = 0.62, i;
    add(g, new T.CylinderGeometry(0.25, 0.29, TALL, 11), bark, 0, TALL / 2, 0); add(g, new T.CylinderGeometry(0.225, 0.225, 0.02, 24), wood, 0, TALL + 0.005, 0);
    [0.07, 0.13, 0.185].forEach(function (r) { add(g, new T.TorusGeometry(r, 0.006, 4, 28).rotateX(TAU / 4), ring, 0.01, TALL + 0.016, 0).castShadow = false; });
    for (i = 0; i < 5; i++) { var a = i * TAU / 5 + 0.4, m = add(g, rod, bark); between(m, V(Math.cos(a) * 0.2, 0.2, Math.sin(a) * 0.2), V(Math.cos(a) * 0.42, 0, Math.sin(a) * 0.42), 0.075); }   // roots
    return thing(g);
  })();

  var plane = (function () {   // the twin-motor aircraft from the projects section
    var g = new T.Group(), white = paint(0xfbfaf6), o = paint(0xf0672b); add(g, rbox(1.5, 0.22, 0.22, 0.09), white); add(g, rbox(0.42, 0.05, 2.7, 0.02), white, 0.15, 0.12, 0); [-1, 1].forEach(function (s) { add(g, rbox(0.42, 0.055, 0.4, 0.02), o, 0.15, 0.121, s * 1.17); add(g, rbox(0.42, 0.13, 0.13, 0.05), ink, 0.28, 0.1, s * 0.55); var d = add(g, new T.CircleGeometry(0.24, 20).rotateY(TAU / 4), new T.MeshBasicMaterial({ color: 0x23282b, transparent: true, opacity: 0.25, side: T.DoubleSide }), 0.51, 0.1, s * 0.55); d.castShadow = false; });
    add(g, rbox(0.26, 0.04, 0.95, 0.02), o, -0.66, 0.08, 0); add(g, rbox(0.28, 0.4, 0.04, 0.02), o, -0.66, 0.26, 0);
    var me = thing(g); me.p = V(0, 0, 0); me.a = 0; me.eye = frustum(COL[2]); me.eye.rotation.z = -0.65; g.add(me.eye);
    me.put = me.move = function (p, a) { me.p.copy(p); me.a = a; g.position.copy(p); g.rotation.set(-0.3, -a, 0, 'YXZ'); }; return me;
  })();
  var RING = 1.5 * Math.PI - 0.42;   // the five around the fire sit a fifth of a circle apart; this is the direction of the one at the back, seen from the camera
  var fire = (function () {
    var g = new T.Group(), log = paint(0x6b4a30), flames = [0xff8a1f, 0xffc21f, 0xffe98a].map(function (c, i) { var m = add(g, new T.ConeGeometry(0.26 - i * 0.075, 0.75 - i * 0.18, 8), new T.MeshBasicMaterial({ color: c }), 0, 0.42 - i * 0.05, i * 0.1); m.castShadow = false; return m; });
    for (var i = 0; i < 5; i++) { var l = add(g, rod, log); between(l, V(Math.cos(i * 1.257) * 0.42, 0.05, Math.sin(i * 1.257) * 0.42), V(0, 0.3, 0), 0.06); }
    [-1, 0, 1].forEach(function (k) { var a = RING + k * TAU / 5, c = Math.cos(a), n = Math.sin(a); between(add(g, rod, log), V(c * 1.65 - n * 0.6, 0.2, n * 1.65 + c * 0.6), V(c * 1.65 + n * 0.6, 0.2, n * 1.65 - c * 0.6), 0.19); });   // seats
    var glow = new T.PointLight(0xff9a3c, 0, 11, 1.6); glow.position.y = 1.1; g.add(glow);
    return thing(g, function (dt, t) { flames.forEach(function (f, i) { f.scale.y = 1 + 0.2 * Math.sin(t * 9 + i * 2) + 0.1 * Math.sin(t * 17 + i); }); glow.intensity = 26 + 4 * Math.sin(t * 11) + 3 * Math.sin(t * 23); });
  })();
  var stars = (function () { var p = [], i; for (i = 0; i < 420; i++) { var a = rnd() * TAU, u = rnd() * 2 - 1, r = Math.sqrt(1 - u * u); p.push(70 * r * Math.cos(a), 70 * u, 70 * r * Math.sin(a)); } var g = new T.BufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute(p, 3)); var s = new T.Points(g, new T.ShaderMaterial({ transparent: true, depthWrite: false, uniforms: { o: { value: 0 } }, vertexShader: 'void main() { gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); gl_PointSize = 2.0 + 2.0 * fract(position.x * 3.7); }', fragmentShader: 'uniform float o; void main() { if (length(gl_PointCoord - 0.5) > 0.5) discard; gl_FragColor = vec4(1.0, 0.96, 0.85, o); }' })); scene.add(s); return s; })();

  var HOT = 0xe8328f;   // the colour of everything the map is unsure about

  /* ---------- the map: a triangle mesh of the landscape. A triangle is hidden until a robot has seen it ---------- */
  var recon = (function () {
    var tris = [], a = V(0, 0, 0), b = V(0, 0, 0), c = V(0, 0, 0), i, j;
    function put(a, b, c, col, longest) {   // halves long triangles, so that the surface grows in small pieces
      var ab = a.distanceTo(b), bc = b.distanceTo(c), ca = c.distanceTo(a), l = Math.max(ab, bc, ca), m;
      if (l > longest) {
        if (l === ab) { m = a.clone().lerp(b, 0.5); put(a, m, c, col, longest); put(m, b, c, col, longest); }
        else if (l === bc) { m = b.clone().lerp(c, 0.5); put(a, b, m, col, longest); put(a, m, c, col, longest); }
        else { m = c.clone().lerp(a, 0.5); put(a, b, m, col, longest); put(m, b, c, col, longest); }
        return;
      }
      var n = b.clone().sub(a).cross(c.clone().sub(a)), area = n.length() / 2; if (area > 1e-6 && n.y > -area) tris.push([a.clone(), b.clone(), c.clone(), n.normalize(), col, area]);
    }
    /* meadow, mountain, path and pond as one surface */
    var step = 0.36, rows = Math.ceil(R / step / 0.866) + 1, grass = new T.Color(0x8fb35a), water = new T.Color(0x5fb4c9), sand = new T.Color(0xe0c58e), grid = {};
    function corner(i, j) {
      var key = i + ',' + j; if (grid[key]) return grid[key];
      var x = (i + (j & 1) * 0.5 + (rnd() - 0.5) * 0.3) * step, z = (j + (rnd() - 0.5) * 0.3) * step * 0.866, r = Math.hypot(x, z), e = shore((Math.atan2(z, x) / TAU * 72 + 72) % 72), q = Math.hypot((x - 6.5) / 1.6, (z - 2.6) / 1.16), p = V(x, 0, z);
      if (r > e) { p.x *= e / r; p.z *= e / r; p.out = true; } if (q > 0.86 && q < 1.16) { p.x = 6.5 + (x - 6.5) / q; p.z = 2.6 + (z - 2.6) / q; }
      p.y = height(p.x, p.z); if (!p.y && !p.out && q > 1.2) p.y = -rnd() * 0.05; return grid[key] = p;
    }
    function flat(p, q, r) {
      if (p.out && q.out && r.out) return; var x = (p.x + q.x + r.x) / 3, z = (p.z + q.z + r.z) / 3, col = grass;
      if (Math.hypot(x - MX, z - MZ) < MR) { var k = peak.at(x, z); col = new T.Color().setRGB(peak.base[k], peak.base[k + 1], peak.base[k + 2]); }
      else if (Math.hypot((x - 6.5) / 1.6, (z - 2.6) / 1.16) < 1) col = water; else if (land.path.some(function (o) { return Math.hypot(o.x - x, o.z - z) < 0.32; })) col = sand;
      put(p, q, r, col, 1);
    }
    for (j = -rows; j < rows; j++) for (i = -rows; i < rows; i++) {
      var o = j & 1, p00 = corner(i, j), p10 = corner(i + 1, j), p01 = corner(i, j + 1), p11 = corner(i + 1, j + 1);
      if (o) { flat(p00, p11, p10); flat(p00, p01, p11); } else { flat(p00, p01, p10); flat(p10, p01, p11); }
    }
    /* everything that stands on it */
    land.updateMatrixWorld(true);
    land.traverse(function (m) {
      if (!m.isMesh || m.plain) return; var g = m.geometry, p = g.attributes.position, ix = g.index, cl = m.material.vertexColors ? g.attributes.color : null, k = ix ? ix.count : p.count, v = function (j) { return ix ? ix.getX(j) : j; };
      for (i = 0; i < k; i += 3) {
        var ia = v(i); a.fromBufferAttribute(p, ia).applyMatrix4(m.matrixWorld); b.fromBufferAttribute(p, v(i + 1)).applyMatrix4(m.matrixWorld); c.fromBufferAttribute(p, v(i + 2)).applyMatrix4(m.matrixWorld);
        if (a.y + b.y + c.y > -0.1) put(a, b, c, cl ? new T.Color().setRGB(cl.getX(ia), cl.getY(ia), cl.getZ(ia)) : m.material.color, 0.75);
      }
    });
    var N = tris.length, mid = new Float32Array(N * 3), nor = new Float32Array(N * 3), area = new Float32Array(N), who = new Float32Array(N).fill(-1), A = {};
    [['position', 3], ['normal', 3], ['color', 3], ['mid', 3], ['corner', 3], ['who', 1], ['born', 1]].forEach(function (d) { A[d[0]] = new T.BufferAttribute(new Float32Array(N * 3 * d[1]), d[1]); });
    A.who.setUsage(T.DynamicDrawUsage); A.born.setUsage(T.DynamicDrawUsage); A.who.array.fill(-1);
    tris.forEach(function (t, i) {
      var shade = 0.93 + rnd() * 0.14, m = t[0].clone().add(t[1]).add(t[2]).divideScalar(3); m.toArray(mid, i * 3); t[3].toArray(nor, i * 3); area[i] = t[5];
      for (var k = 0; k < 3; k++) { var o = i * 9 + k * 3; t[k].toArray(A.position.array, o); t[3].toArray(A.normal.array, o); m.toArray(A.mid.array, o); A.corner.array[o + k] = 1; A.color.array.set([t[4].r * shade, t[4].g * shade, t[4].b * shade], o); }
    });
    var g = new T.BufferGeometry(); Object.keys(A).forEach(function (k) { g.setAttribute(k, A[k]); });
    var mat = new T.ShaderMaterial({
      side: T.DoubleSide,
      uniforms: { time: { value: 0 }, fade: { value: 0 }, sub: { value: [0, 1, 2, 3].map(function () { return new T.Matrix4(); }) }, joined: { value: [0, 0, 0, 0] }, tint: { value: COL.map(function (c) { return new T.Color(c); }) }, mover: { value: [V(0, 0, 0), V(0, 0, 0)] }, hot: { value: new T.Color(HOT) } },
      vertexShader: 'attribute vec3 color, mid, corner; attribute float who, born; uniform float time, fade; uniform mat4 sub[4]; uniform float joined[4]; uniform vec3 tint[4], mover[2], hot; varying vec3 vC, vE, vB;\n' +
        'void main() { if (who < -0.5) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; } int k = int(who + 0.5); float age = clamp((time - born) * 1.8, 0.0, 1.0), grow = 1.0 - pow(1.0 - age, 3.0);\n' +
        ' float heat = 0.0; for (int m = 0; m < 2; m++) { float d = distance(mid.xz, mover[m].xy); heat = max(heat, mover[m].z * (1.0 - smoothstep(0.5, 1.45, d)) * (0.85 + 0.15 * sin(time * 5.0 - d * 6.0))); }   // how unsure the map is here: something moves\n' +
        ' vec3 p = mid + (position - mid) * grow * fade * (1.0 - 0.3 * heat) + normal * (1.0 - grow) * 0.35; vB = corner;\n' +
        ' float lit = 0.6 + 0.5 * max(0.0, dot(normal, normalize(vec3(0.5, 0.8, 0.4)))); vec3 own = tint[k] * (0.4 + 0.75 * dot(color, vec3(0.3, 0.5, 0.2)));\n' +
        ' vC = mix(own, color, joined[k]) * lit + (1.0 - grow) * 0.35; vE = mix(tint[k], vC * mix(1.5, 0.72, smoothstep(0.3, 0.65, dot(vC, vec3(0.33)))) + 0.03, 0.35 + 0.65 * joined[k]) + (1.0 - age) * 0.5; vC = mix(vC, hot, heat * 0.9); vE = mix(vE, hot * 1.4 + 0.1, heat); gl_Position = projectionMatrix * viewMatrix * sub[k] * vec4(p, 1.0); }',
      fragmentShader: 'varying vec3 vC, vE, vB; void main() { vec3 w = fwidth(vB), e = smoothstep(w * 0.3, w * 1.3, vB); float line = (1.0 - min(min(e.x, e.y), e.z)) * (1.0 - smoothstep(0.1, 0.3, max(max(w.x, w.y), w.z)));\n' +
        ' vec3 c = mix(vC, vE, line * 0.55); gl_FragColor = vec4(gl_FrontFacing ? c : c * 0.45, 1.0);\n#include <colorspace_fragment>\n}'
    });
    var mesh = new T.Mesh(g, mat); mesh.frustumCulled = false; mesh.visible = false; scene.add(mesh);
    return { mesh: mesh, N: N, pos: mid, nor: nor, area: area, all: area.reduce(function (s, x) { return s + x; }, 0), who: who, seen: new Uint8Array(N), u: mat.uniforms, next: 0, total: 0,
      reveal: function (i, k, t) { who[i] = k; this.total++; for (var c = i * 3; c < i * 3 + 3; c++) { A.who.array[c] = k; A.born.array[c] = t; } },
      flush: function () { A.who.needsUpdate = A.born.needsUpdate = true; },
      clear: function () { who.fill(-1); A.who.array.fill(-1); this.seen.fill(0); this.next = this.total = 0; this.flush(); } };
  })();
  /* robot k looks from `eye` along `dirs`; counts the overlap with the maps of the others. What `hidden` turns down is left for later */
  function see(k, eye, dirs, cos, far, from, to, t, pair, hidden) {
    var pos = recon.pos, nor = recon.nor, bit = 1 << k;
    for (var i = from; i < to; i++) {
      if (recon.seen[i] & bit) continue; var j = i * 3, x = pos[j] - eye.x, y = pos[j + 1] - eye.y, z = pos[j + 2] - eye.z, d = Math.sqrt(x * x + y * y + z * z);
      if (d > far || x * nor[j] + y * nor[j + 1] + z * nor[j + 2] > -0.04 * d) continue;
      for (var c = 0; c < dirs.length; c++) if (x * dirs[c].x + y * dirs[c].y + z * dirs[c].z > cos * d) {
        if (hidden && hidden(i, k)) break; recon.seen[i] |= bit; if (recon.who[i] < 0) recon.reveal(i, k, t); else if (pair) pair[k * 4 + recon.who[i]] += recon.area[i]; break;
      }
    }
  }

  /* ---------- the scenes ---------- */
  var opt = { team: 2, agents: 4, rig: 4, drones: 3 }, clock = 0, sceneTime = 0, still = false;
  function text(s) { if (count.textContent !== s) count.textContent = s; }
  function curve(p) { return new T.CatmullRomCurve3(p, true, 'centripetal'); }
  var walkway = curve([V(-3, 0, 2), V(-2.9, 0, 4.6), V(0.2, 0, 6.3), V(3.6, 0, 5.2), V(4.1, 0, 1.2), V(2.6, 0, -1.6), V(1.6, 0, -3.6), V(0.7, 0, -1.6), V(-1.5, 0, 0.5)]);   // keeps clear of the signpost, the rocks and the pond
  var airway = curve([0, 1, 2, 3, 4, 5, 6, 7, 8, 9].map(function (i) { var a = TAU * (0.46 - i / 10), x = Math.cos(a) * 6.1, z = Math.sin(a) * 6.1; return V(x, 3.4 + 3.6 * Math.exp(-(Math.pow(x - MX, 2) + Math.pow(z - MZ, 2)) / 9), z); }));
  var skyway = curve(airway.points.map(function (p) { return V(p.x * 1.12, 4.7 + (p.y - 3.4) * 0.55, p.z * 1.12); }));
  walkway.arcLengthDivisions = airway.arcLengthDivisions = skyway.arcLengthDivisions = 400;

  /* a straight walk across the meadow, from the left of the picture to the right; at the end the team vanishes and starts again on the left */
  function march(view, from, to, all, pose) {
    var x, v, age;
    function begin() { x = from; v = age = 0; pose(x, v, 0); all.forEach(function (o) { o.show = true; }); }
    return {
      view: view, enter: begin,
      update: function (dt) {
        age += dt; v = mix(v, age > 0.6 ? clamp((to - x) * 2, 0, 0.9) : 0, ease(3, dt)); x += v * dt; pose(x, v, dt); text('');
        if (to - x > 0.03) return;
        if (all[0].show && v < 0.03) { age = 0; all.forEach(function (o) { o.show = false; }); } else if (!all[0].show && age > 0.5) begin();
      }
    };
  }
  /* G1 walks forwards and PM01 backwards, with the table between them */
  function haul(view) {
    var a = -view.az, ux = Math.cos(a), uz = Math.sin(a), side = 1.7, HALF = 0.75, GAP = 0.3, HIGH = 0.9;
    function at(along, right, y) { return V(ux * along - uz * (side + right), y || 0, uz * along + ux * (side + right)); }
    return march(view, -2.4, 2.5, [g1, pm01, table], function (x, v, dt) {
      table.root.position.copy(at(x, 0, HIGH)); table.root.rotation.y = -a;
      [g1, pm01].forEach(function (r, i) {
        var k = i ? 1 : -1, q = at(x + k * (HALF + GAP), 0), h = i ? a + Math.PI : a; if (dt) r.move(q.x, q.z, h, dt); else r.put(q.x, q.z, h);
        r.back = i === 1; r.hold = [-1, 1].map(function (s) { return at(x + k * (HALF + 0.01), -k * s * 0.25, HIGH - 0.06); });
      });
    });
  }
  function carry(n, view) {
    var a = -view.az, ux = Math.cos(a), uz = Math.sin(a), side = 1.7, len = 2 * GRIP.end, team = dogs.slice(0, n), all = team.concat([person, crate, pull]);
    function at(along, right, y) { return V(ux * along - uz * (side + right), y || 0, uz * along + ux * (side + right)); }   // `right` is measured from the middle of the trunk
    return march(view, -1.5, 5, all, function (x, v, dt) {
      var F = x - 0.44, B = F - len, p = at(x, -0.22), c = at((F + B) / 2, 0, GRIP.high - GRIP.y);
      if (dt) person.move(p.x, p.z, a, dt); else person.put(p.x, p.z, a);
      person.hand = at(F, 0, GRIP.high); crate.root.position.copy(c); crate.root.rotation.y = -a;
      team.forEach(function (d, i) {   // with one or three robots the first one walks behind; the others take the sides
        var behind = n !== 2 && i === 0, k = (n === 2 ? i : i - 1) ? 1 : -1, q = behind ? at(B - 1.2, 0) : at(B - 0.1, k * 1.42), h = behind ? a : a - k * 0.75;
        if (dt) d.move(q.x, q.z, h, dt); else d.put(q.x, q.z, h);
        d.hold = behind ? at(B - 0.03, 0, GRIP.high) : at(B + GRIP.end + GRIP.along, k * (GRIP.side + 0.03), GRIP.high);
      });
      pull.set(V(c.x, 1.65, c.z), ux * v, uz * v, v * 1.25);
    });
  }

  function follow(r, dt, put) {   // robot r goes on along its way
    r.s = (r.s + dt * r.speed / r.way.getLength()) % 1; var p = r.way.getPointAt(r.s), d = r.way.getTangentAt(r.s), a = Math.atan2(d.z, d.x);
    if (put) r.fly ? r.o.put(p, a) : r.o.put(p.x, p.z, a); else { a = turn(r.o.a, a, ease(5, dt)); r.fly ? r.o.move(p, a, dt) : r.o.move(p.x, p.z, a, dt); }
  }
  function mapping(kind) {
    var n, team, pair, joined, start, rate = 1.25, links = [];
    return {
      gone: 1, view: { t: [0, 0.9, 0], az: 0.45, el: 0.62, fit: kind === 'map' ? 10 : 9.4, drift: 0.05 },
      enter: function () {
        recon.clear(); n = kind === 'map' ? opt.agents : 1; pair = new Float32Array(16); joined = [0, 0, 0, 0].map(function () { return kind === 'map' ? 0 : 1; }); start = sceneTime; links = [];
        team = (kind === 'map' ? [{ o: drones[0], fly: true, way: airway, speed: 1.35, far: 7.5 }, { o: dogs[0], way: walkway, speed: rate, far: 6.5, high: 0.95 }, { o: plane, fly: true, way: skyway, speed: 2, far: 8.5 }, { o: g1, way: walkway, speed: 1.1, far: 6.5, high: 1.38 }] : [{ o: dogs[0], way: walkway, speed: rate, far: 6.5, high: 0.95 }]).slice(0, n);
        team.forEach(function (r, i) { r.s = i / n; r.o.show = true; this.place(r, 0, true); if (r.o.look) { r.o.look(kind === 'map' ? 1 : opt.rig); r.o.bare = true; } else r.o.eye.visible = true; }, this);
        recon.u.sub.value.forEach(function (m, i) { m.identity(); }); recon.u.joined.value = joined.slice();
      },
      place: follow,
      update: function (dt) {
        var age = sceneTime - start, N = recon.N, chunk = Math.ceil(N / 5), from = recon.next, to = Math.min(N, from + chunk), self = this; recon.next = to >= N ? 0 : to;
        team.forEach(function (r, k) {
          self.place(r, dt); var a = r.o.a, dirs, eye;
          if (r.fly) { eye = r.o.p; dirs = [V(Math.cos(a) * 0.78, -0.62, Math.sin(a) * 0.78).normalize()]; } else { eye = V(r.o.x, r.high, r.o.z); dirs = []; for (var c = 0; c < (kind === 'map' ? 1 : opt.rig); c++) dirs.push(V(Math.cos(a + c * TAU / 4), 0.02, Math.sin(a + c * TAU / 4))); }
          see(k, eye, dirs, kind === 'map' ? 0.74 : 0.8, r.far, from, to, clock, n > 1 ? pair : null);
        });
        recon.flush();
        for (var i = 0; i < n; i++) for (var j = 0; j < n; j++) if (i !== j && age > 3 && pair[i * 4 + j] > recon.all * 0.009 && !links[i * 4 + j]) { links[i * 4 + j] = links[j * 4 + i] = true; joined[i] = joined[j] = 1; }
        var J = recon.u.joined.value, sum = 0;
        for (i = 0; i < 4; i++) {
          J[i] = mix(J[i], joined[i], ease(1.6, dt)); if (i < n && joined[i]) sum++;
          if (kind === 'map' && n > 1) {   // a map that is not joined yet lies turned, shifted and at the wrong scale, but never above anyone's feet; its robot moves with it
            var w = i ? 1 - J[i] : 0, m = recon.u.sub.value[i], ang = [0, 0.22, -0.18, 0.2][i] * w, sz = 1 + [0, -0.17, 0.12, -0.12][i] * w, sx = [0, 0.7, -1.2, -0.8][i] * w, sy = -0.06 * i * w, sz2 = [0, 0.6, -0.6, -0.4][i] * w;
            m.makeRotationY(ang); m.scale(V(sz, sz, sz)); m.setPosition(sx, sy, sz2); if (i < n) team[i].o.warp = { m: m, ang: ang, size: sz, y: -sy };
          }
        }
        text(recon.total.toLocaleString('en') + ' triangles' + (kind === 'map' && n > 1 ? ', ' + (sum ? sum + ' of ' + n + ' maps joined' : n + ' separate maps') : ''));
        if (age > (kind === 'map' ? 44 : 40)) go(name, true);
      },
      leave: function () { team.forEach(function (r) { r.o.warp = null; }); drones.concat([plane, g1]).forEach(function (d) { d.eye.visible = false; }); dogs.forEach(function (d) { d.look(0); }); }
    };
  }

  /* three robots with one camera each build one map while a person and PM01 walk about in it. The ground around the two is marked as unsure, the
     ground they hide is filled in as soon as they have moved on, and what the cameras catch of the walkers themselves falls to pieces and is dropped */
  var crowd = (function () {
    var N = 200, LIFE = 1.3, late = new Int8Array(recon.N), team, start, next, due, g = new T.BufferGeometry(), mid = new T.BufferAttribute(new Float32Array(N * 9), 3), off = new T.BufferAttribute(new Float32Array(N * 9), 3), born = new T.BufferAttribute(new Float32Array(N * 3).fill(-99), 1), D = V(0, 0, 0), E = V(0, 0, 0);
    [mid, off, born].forEach(function (b) { b.setUsage(T.DynamicDrawUsage); }); g.setAttribute('position', off); g.setAttribute('mid', mid); g.setAttribute('born', born);
    var bits = new T.Mesh(g, new T.ShaderMaterial({ side: T.DoubleSide, uniforms: { time: { value: 0 }, hot: { value: new T.Color(HOT) } },
      vertexShader: 'attribute vec3 mid; attribute float born; uniform float time; varying float age; void main() { age = clamp((time - born) / ' + LIFE.toFixed(1) + ', 0.0, 1.0); gl_Position = projectionMatrix * viewMatrix * vec4(mid + position * (1.0 - age * age) + vec3(0.0, 0.35 * age * age, 0.0), 1.0); }',
      fragmentShader: 'uniform vec3 hot; varying float age; void main() { gl_FragColor = vec4(mix(hot * 1.25 + 0.12, hot, age), 1.0);\n#include <colorspace_fragment>\n}' }));
    bits.frustumCulled = false; bits.visible = false; scene.add(bits);
    var stroll = curve([0, 1, 2, 3, 4, 5].map(function (i) { var a = -i * TAU / 6; return V(0.7 + 1.75 * Math.cos(a), 0, 2.5 + 1.75 * Math.sin(a)); })), walkers = [{ o: person, way: stroll, speed: 0.75, s: 0.1 }, { o: pm01, way: stroll, speed: 0.75, s: 0.6 }];
    function under(i) { return walkers.some(function (w) { return Math.hypot(recon.pos[i * 3] - w.o.x, recon.pos[i * 3 + 2] - w.o.z) < 0.75; }); }
    function hidden(i, k) { if (recon.who[i] >= 0 || !under(i)) return false; late[i] = k + 1; return true; }
    function shed(o) {   // one piece of the walker, left hanging where the camera saw it
      var i = next, a = rnd() * TAU, r = 0.16 + 0.12 * rnd(), k; next = (next + 1) % N; D.set(o.x + Math.cos(a) * r, 0.25 + 1.45 * rnd(), o.z + Math.sin(a) * r);
      for (k = 0; k < 3; k++) { E.set(rnd() - 0.5, rnd() - 0.5, rnd() - 0.5).normalize().multiplyScalar(0.12); mid.setXYZ(i * 3 + k, D.x, D.y, D.z); off.setXYZ(i * 3 + k, E.x, E.y, E.z); born.setX(i * 3 + k, clock); }
    }
    return {
      gone: 1, view: { t: [0.1, 0.8, 0.5], az: 0.45, el: 0.62, fit: 9.4, drift: 0.05 },
      enter: function () {
        recon.clear(); recon.u.sub.value.forEach(function (m) { m.identity(); }); recon.u.joined.value = [1, 1, 1, 1]; start = sceneTime; next = due = 0; late.fill(0); born.array.fill(-99); bits.visible = true;
        team = [{ o: dogs[0], way: walkway, speed: 1.25, s: 0, far: 6.5 }, { o: dogs[2], way: walkway, speed: 1.25, s: 0.5, far: 6.5 }, { o: drones[1], fly: true, way: airway, speed: 1.35, s: 0.3, far: 7.5 }];
        team.concat(walkers).forEach(function (r) { r.o.show = true; follow(r, 0, true); if (r.o.look) { r.o.look(1); r.o.bare = true; } else if (r.fly) r.o.eye.visible = true; });
      },
      update: function (dt) {
        var to = Math.min(recon.N, recon.next + Math.ceil(recon.N / 5)), from = recon.next; recon.next = to >= recon.N ? 0 : to; walkers.forEach(function (w) { follow(w, dt); });
        team.forEach(function (r, k) { follow(r, dt); var a = r.o.a; see(k, r.fly ? r.o.p : V(r.o.x, 0.95, r.o.z), [r.fly ? V(Math.cos(a) * 0.78, -0.62, Math.sin(a) * 0.78).normalize() : V(Math.cos(a), 0.02, Math.sin(a))], 0.66, r.far, from, to, clock, null, hidden); });
        for (var i = from; i < to; i++) if (late[i] && !under(i)) { if (recon.who[i] < 0) recon.reveal(i, late[i] - 1, clock); late[i] = 0; }
        recon.flush(); walkers.forEach(function (w, i) { recon.u.mover.value[i].set(w.o.x, w.o.z, ease(2, sceneTime - start)); });
        for (due += dt * 45; due > 1; due--) shed(walkers[next % 2].o); mid.needsUpdate = off.needsUpdate = born.needsUpdate = true; bits.material.uniforms.time.value = clock;
        text('2 moving objects masked out'); if (sceneTime - start > 44) go(name, true);
      },
      leave: function () { bits.visible = false; recon.u.mover.value.forEach(function (m) { m.set(0, 0, 0); }); drones[1].eye.visible = false; dogs.forEach(function (d) { d.look(0); }); }
    };
  })();

  var cover = (function () {
    var p = peak.geometry.attributes.position, c = peak.geometry.attributes.color, M = p.count, seen = new Float32Array(M), by = new Uint8Array(M), team, done, left, trails = drones.map(function (d, i) { var g = new T.BufferGeometry(); g.setAttribute('position', new T.BufferAttribute(new Float32Array(1500 * 3), 3).setUsage(T.DynamicDrawUsage)); var l = new T.Line(g, new T.LineBasicMaterial({ color: [0x9a6a00, 0x0b6b68, 0xa52b10][i] })); l.frustumCulled = false; l.visible = false; scene.add(l); return l; }), tint = [0, 2, 1].map(function (i) { return new T.Color(COL[i]); });
    function repaint(k) { for (var i = 0; i < M; i++) { var s = seen[i] * k * 0.88, t = tint[by[i]], j = i * 3; c.array[j] = mix(peak.base[j], t.r, s); c.array[j + 1] = mix(peak.base[j + 1], t.g, s); c.array[j + 2] = mix(peak.base[j + 2], t.b, s); } c.needsUpdate = true; }
    function normal(x, z) { var e = 0.12; return V(height(x - e, z) - height(x + e, z), 2 * e, height(x, z - e) - height(x, z + e)).normalize(); }
    /* The rotors reach 0.67 from the middle of a drone; half a metre more keeps a gap that can be seen on steep rock. `safe` holds, for a grid around the mountain, the lowest height at which that wider circle clears rock and trees */
    var REACH = 1.2, CELL = 0.1, SIDE = 120, safe = (function () {
      var raw = new Float32Array(SIDE * SIDE), out = new Float32Array(SIDE * SIDE), disc = [], i, j, k, w = Math.ceil(REACH / CELL) + 1;
      for (j = 0; j < SIDE; j++) for (i = 0; i < SIDE; i++) {
        var x = MX + (i - SIDE / 2) * CELL, z = MZ + (j - SIDE / 2) * CELL, h = height(x, z);
        land.trees.forEach(function (t) { h = Math.max(h, (2.55 - 1.96 * Math.hypot(x - t[0], z - t[1]) / (0.78 * t[2])) * t[2]); }); raw[j * SIDE + i] = h;
      }
      for (j = -w; j <= w; j++) for (i = -w; i <= w; i++) if (Math.hypot(i, j) * CELL <= REACH + CELL) disc.push([i, j]);
      for (j = 0; j < SIDE; j++) for (i = 0; i < SIDE; i++) { var top = 0; for (k = 0; k < disc.length; k++) { var u = i + disc[k][0], v = j + disc[k][1]; if (u >= 0 && v >= 0 && u < SIDE && v < SIDE) top = Math.max(top, raw[v * SIDE + u]); } out[j * SIDE + i] = top + 0.5; }
      return out;
    })();
    function floorAt(x, z) {
      var u = clamp((x - MX) / CELL + SIDE / 2, 0, SIDE - 1.01), v = clamp((z - MZ) / CELL + SIDE / 2, 0, SIDE - 1.01), i = Math.floor(u), j = Math.floor(v), k = j * SIDE + i; u -= i; v -= j;
      return mix(mix(safe[k], safe[k + 1], u), mix(safe[k + SIDE], safe[k + SIDE + 1], u), v);
    }
    /* where drone r flies: a little downhill of the spot it inspects, so that it hangs beside the slope and not far above it */
    function station(r) { var dx = r.x - MX, dz = r.z - MZ, q = Math.hypot(dx, dz), o = 1.1 * Math.min(1, q) / (q || 1), x = r.x + dx * o, z = r.z + dz * o; return V(x, floorAt(x, z), z); }
    return {
      view: { t: [-2.9, 1.7, -3.2], az: 0.35, el: 0.88, fit: 5.8, drift: 0.16 },
      enter: function () {
        seen.fill(0); done = 0; left = M; repaint(1);
        team = drones.slice(0, opt.drones).map(function (d, i) { var a = [0.4, 1.7, 1][i], x = MX + Math.cos(a) * MR * 0.82, z = MZ + Math.sin(a) * MR * 0.82; d.show = true; trails[i].visible = true; trails[i].n = 0; return { d: d, x: x, z: z, a: a + 1.5, goal: -1, l: trails[i] }; });
        team.forEach(function (r) { r.d.put(station(r), r.a); });
      },
      update: function (dt) {
        if (done) { done += dt; repaint(clamp(1 - (done - 5) / 1.2, 0, 1)); if (done > 6.4) go(name, true); }
        team.forEach(function (r, k) {
          var i, j, best = 1e9, x, z, d;
          if (r.goal < 0 || seen[r.goal] > 0.5) {
            r.goal = -1; for (var hop = 5; hop > 0 && r.goal < 0; hop -= 4) for (i = hop > 1 ? k : 0; i < M; i += hop) if (seen[i] < 0.5) {   // the nearest open spot, but rather one that is far from the others
              x = p.array[i * 3]; z = p.array[i * 3 + 2]; var y = p.array[i * 3 + 1]; d = Math.hypot(x - r.x, (y - height(r.x, r.z)) * 0.8, z - r.z) + 0.35 * Math.abs(turn(0, Math.atan2(z - r.z, x - r.x) - r.a, 1));
              for (j = 0; j < team.length; j++) if (j !== k) d += 1.6 / (0.3 + Math.hypot(x - team[j].x, z - team[j].z)); if (d < best) { best = d; r.goal = i; }
            }
          }
          if (r.goal >= 0) { x = p.array[r.goal * 3] - r.x; z = p.array[r.goal * 3 + 2] - r.z; r.a = turn(r.a, Math.atan2(z, x), ease(Math.hypot(x, z) < 0.8 ? 9 : 4, dt)); }
          var n = normal(r.x, r.z), v = (done ? 0 : 1.75) * (0.45 + 0.55 * n.y); r.x += Math.cos(r.a) * v * dt; r.z += Math.sin(r.a) * v * dt;
          team.forEach(function (o) { if (o === r) return; var ox = r.d.p.x - o.d.p.x, oz = r.d.p.z - o.d.p.z, od = Math.hypot(ox, oz) || 0.01, near = Math.max(0, 2.3 - od); r.x += ox / od * near * 3 * dt; r.z += oz / od * near * 3 * dt; });   // keep apart
          var q = Math.hypot(r.x - MX, r.z - MZ); if (q > MR * 0.97) { r.x = MX + (r.x - MX) / q * MR * 0.97; r.z = MZ + (r.z - MZ) / q * MR * 0.97; }
          var g = lift(r.x, r.z, 0), h = station(r), l = r.l; h.lerp(r.d.p, 1 - ease(8, dt)); h.y = Math.max(h.y, floorAt(h.x, h.z)); r.d.move(h, r.a, dt);
          if (!done) {
            if (l.n < 1500 && (!l.n || h.distanceTo(l.last) > 0.08)) { l.last = h.clone(); h.toArray(l.geometry.attributes.position.array, l.n * 3); l.n++; l.geometry.setDrawRange(0, l.n); l.geometry.attributes.position.needsUpdate = true; }
            for (i = 0; i < M; i++) if (seen[i] < 1) { x = p.array[i * 3] - g.x; z = p.array[i * 3 + 2] - g.z; d = x * x + z * z; if (d < 0.36) { d += Math.pow(p.array[i * 3 + 1] - g.y, 2); if (d < 0.62) { if (seen[i] < 0.5) { by[i] = k; if (seen[i] + dt * 5 >= 0.5) left--; } seen[i] = Math.min(1, seen[i] + dt * 5); } } }
          }
        });
        if (!done) { repaint(1); if (left < M * 0.004) done = 0.01; } text(Math.floor((1 - left / M) * 100) + '% inspected');
      },
      leave: function () { trails.forEach(function (l) { l.visible = false; }); seen.fill(0); repaint(1); }
    };
  })();

  var cable = (function () {
    var C = V(1.2, 0, 2.9), YAW = -0.5, FAR = 2.1, LOW = 0.5, HIGH = 1.02, TOP = 2.6 * SMALL, LEN = 1.36, HALF = 0.44 * SMALL, cs = Math.cos(YAW), sn = Math.sin(YAW), last, lean;
    function at(x, y, z) { return V(C.x + x * cs - z * sn, y, C.z + x * sn + z * cs); }   // x along the way over the stump, z across it
    /* the cables have a fixed length, as in the paper: only the bases move the platform. Driving apart lifts it over the stump, closing up lowers it again */
    function pose(dt) {
      var x = -FAR * Math.cos(sceneTime * TAU / 12), k = clamp((1.7 - Math.abs(x)) / 0.95, 0, 1), y = LOW + (HIGH - LOW) * k * k * (3 - 2 * k), drop = TOP - y - 0.03, reach = HALF + Math.sqrt(LEN * LEN - drop * drop) * Math.SQRT1_2;
      carts.forEach(function (c, i) {
        c.root.position.copy(at(x + c.sx * reach, 0, c.sz * reach)); c.root.rotation.y = -YAW;
        between(cables[i].m, at(x + c.sx * reach, TOP, c.sz * reach), at(x + c.sx * HALF, y + 0.03, c.sz * HALF), 0.013);
      });
      if (dt) lean = mix(lean, clamp((x - last) / dt * 0.05, -0.06, 0.06), ease(4, dt)); last = x;
      plate.root.position.copy(at(x, y, 0)); plate.root.rotation.set(0, -YAW, -lean, 'YXZ');
    }
    return {
      view: { t: [1.2, 0.6, 2.7], az: 0.5, el: 0.42, fit: 4.6 },
      enter: function () { lean = 0; stump.root.position.copy(C); [plate, stump].concat(carts, cables).forEach(function (o) { o.show = true; }); pose(0); },
      update: function (dt) { pose(dt); text(''); }
    };
  })();

  var hello = {
    view: { t: [0, 1.2, 0.85], az: 0.42, el: 0.46, fit: 7.6 },
    enter: function () {   // a group photo: an arc that opens towards the camera, the person in the middle and the low robots at its front ends
      person.put(1.05, 3.58, 1.15); g1.put(-0.16, 4.29, 1.05); pm01.put(2.39, 3.15, 1.25); dogs[0].put(-1.18, 5.45, 0.5); dogs[1].put(3.94, 3.17, 1.8); dogs[1].bare = true; person.wave = g1.wave = 1;
      [person, g1, pm01, dogs[0], dogs[1], drones[0], plane].forEach(function (o) { o.show = true; });
    },
    update: function (dt) {
      var a = sceneTime * 0.4, b = sceneTime * 0.5 + 3.4, r = plane.root; drones[0].move(V(0.8 + 2.8 * Math.cos(a), 3.2, 1.2 + 2 * Math.sin(a)), a + TAU / 4, dt);
      r.position.set(1.8 + 4.4 * Math.cos(b), 4.9 - 0.3 * Math.sin(b), 0.8 + 4 * Math.sin(b)); r.rotation.set(0.45, -(b + TAU / 4), -0.07 * Math.cos(b), 'YXZ'); text('');
    }
  };
  var fly = {
    view: { t: [0, 1.9, 0], az: 0.42, el: 0.42, fit: 10 },
    enter: function () { plane.show = person.show = true; person.put(1.2, 3.4, 1); person.wave = 1; dogs[0].put(-0.6, 3.9, 0.8); dogs[1].put(3, 3, 1.4); dogs[0].show = dogs[1].show = true; },
    update: function () { var a = sceneTime * 0.62, r = plane.root; r.position.set(Math.cos(a) * 6.6, 5.4 + 1.5 * Math.sin(a - 0.6 + Math.PI), Math.sin(a) * 6); r.rotation.set(0.5, -(a + TAU / 4), 0.2 * Math.cos(a - 0.6 + Math.PI), 'YXZ'); person.a = Math.atan2(r.position.z - person.z, r.position.x - person.x); text(''); }
  };
  var rest = {
    night: 1, view: { t: [0.6, 0.9, 1.2], az: 0.42, el: 0.45, fit: 7.2 },
    enter: function () {   // around the fire, evenly: ALMA, the person, G1 (waving), PM01 (warming its hands) and ANYmal (no arm); the open side faces the camera
      var F = V(1.2, 0, 2.6); fire.root.position.copy(F);
      [dogs[0], person, g1, pm01, dogs[1]].forEach(function (o, i) { var a = RING + (i - 2) * TAU / 5, r = i % 4 ? 1.65 : 2.05; o.put(F.x + r * Math.cos(a), F.z + r * Math.sin(a), a + Math.PI); o.show = true; }); fire.show = true;
      person.sit = g1.sit = pm01.sit = g1.wave = 1; dogs[1].bare = true; dogs[0].rest = dogs[1].rest = 1;
      var c = Math.cos(pm01.a), s = Math.sin(pm01.a); pm01.hold = [-1, 1].map(function (k) { return V(pm01.x + c * 0.44 - s * k * 0.15, 0.78, pm01.z + s * 0.44 + c * k * 0.15); });
    },
    update: function () { text(''); }
  };
  var scenes = { hello: hello, carry: null, table: null, map: mapping('map'), cameras: mapping('cameras'), crowd: crowd, cover: cover, cable: cable, stroll: null, fly: fly, rest: rest };
  var name = '', now = null, next = null, swap = 0;

  /* ---------- changing scenes ---------- */
  function build(n) { if (n === 'table') return haul({ t: [0.5, 0.75, 1.8], az: 0.42, el: 0.38, fit: 4.4 }); if (n === 'carry') return carry(opt.team, { t: [0.6, 0.6, 1.9], az: 0.42, el: 0.52, fit: 6.3 }); if (n === 'stroll') return carry(2, { t: [0, 1, 0], az: 0.42, el: 0.5, fit: 9.4 }); return scenes[n]; }
  function go(n, again) { if (!n || (!again && n === (next || name))) return; next = n; swap = now ? 0.28 : 0; actors.forEach(function (a) { a.show = false; }); if (still) { start(); settle(n === 'map' || n === 'cameras' || n === 'crowd' ? 22 : n === 'cover' ? 14 : 3); } }
  function start() {
    if (now && now.leave) now.leave(); var fresh = next !== name; name = next; next = null; now = build(name); actors.forEach(function (a) { a.size = 0; a.show = false; }); sceneTime = 0; if (fresh) { spin = 0; tilt = 0; } now.enter();
  }

  /* ---------- camera ---------- */
  var cam = { t: V(0, 1, 0), az: 0.42, el: 0.5, fit: 11 }, spin = 0, tilt = 0, drift = 0;
  function aim(k) {
    var v = now ? now.view : hello.view; drift = v.drift ? drift + k.dt * v.drift : turn(drift, 0, k.k); cam.t.lerp(P.fromArray(v.t), k.k); cam.az = mix(cam.az, v.az, k.k); cam.el = mix(cam.el, v.el, k.k); cam.fit = mix(cam.fit, v.fit, k.k);
    var az = cam.az + spin + drift, el = clamp(cam.el + tilt, 0.12, 1.3), d = cam.fit / Math.sin(camera.fov * Math.PI / 360) / Math.min(1, camera.aspect);
    camera.position.set(cam.t.x + d * Math.cos(el) * Math.sin(az), cam.t.y + d * Math.sin(el), cam.t.z + d * Math.cos(el) * Math.cos(az)); camera.lookAt(cam.t);
  }
  var W = 0, H = 0, ratio = Math.min(2, devicePixelRatio || 1);
  function resize() { var w = stage.clientWidth, h = stage.clientHeight; if (!w || !h || w === W && h === H) return; W = w; H = h; renderer.setPixelRatio(ratio); renderer.setSize(w, h, false); camera.aspect = w / h; camera.updateProjectionMatrix(); }

  /* ---------- one step ---------- */
  var warm = new T.Color(0xfff0d8), cold = new T.Color(0x9db4ff), light = { sun: 2.6, hemi: 1.6 };
  function step(dt) {
    clock += dt; sceneTime += dt;
    if (next) { swap -= dt; if (swap <= 0) start(); } else if (now) now.update(dt);
    actors.forEach(function (a) { a.size = a.show ? Math.min(1, a.size + dt * 3.2) : Math.max(0, a.size - dt * 5); a.root.visible = a.size > 0.01; if (a.root.visible) { var s = a.size, k = a.show ? 1 + 2.2 * Math.pow(s - 1, 3) + 1.2 * Math.pow(s - 1, 2) : s; a.root.scale.setScalar(Math.max(0.001, k)); a.update(dt, clock); if (a.warp && !next) { a.root.position.applyMatrix4(a.warp.m); a.root.position.y += a.warp.y; a.root.rotation.y += a.warp.ang; a.root.scale.multiplyScalar(a.warp.size); } } });
    post.color.lerp(postTo, ease(4, dt));
    var k = ease(3.2, dt), void_ = now && now.gone || 0, night = now && now.night || 0;
    gone.value = clamp(gone.value + (void_ ? 1 : -1) * dt * 1.5, 0, 1); land.visible = gone.value < 0.999; land.rim.material.opacity = gone.value * 0.35; recon.u.fade.value = clamp(recon.u.fade.value + (void_ ? 1 : -1) * dt * 2, 0, 1); recon.mesh.visible = recon.u.fade.value > 0; recon.u.time.value = clock;
    light.sun = mix(light.sun, night ? 0.5 : void_ ? 1.7 : 2.6, k); light.hemi = mix(light.hemi, night ? 0.7 : void_ ? 1.5 : 1.6, k); sun.intensity = light.sun; hemi.intensity = light.hemi; sun.color.lerp(night ? cold : warm, k); hemi.color.lerp(night ? cold : warm, k);
    land.panes.emissiveIntensity = mix(land.panes.emissiveIntensity, night * 1.6, k); stars.material.uniforms.o.value = mix(stars.material.uniforms.o.value, night * 0.9, k);
    aim({ k: ease(2.6, dt), dt: dt });
  }
  function draw() { resize(); if (!W) return; aim({ k: 0, dt: 0 }); renderer.render(scene, camera); }
  function settle(sec) { for (var i = 0; i < sec / 0.04; i++) step(0.04); draw(); }

  /* ---------- pointer: drag turns the island ---------- */
  var drag = null;
  canvas.addEventListener('pointerdown', function (e) { drag = { x: e.clientX, y: e.clientY, spin: spin, tilt: tilt, far: 0 }; canvas.setPointerCapture(e.pointerId); });
  canvas.addEventListener('pointermove', function (e) {
    if (drag) { var dx = e.clientX - drag.x, dy = e.clientY - drag.y; drag.far = Math.max(drag.far, Math.hypot(dx, dy)); if (drag.far > 6) { spin = drag.spin - dx * 0.007; if (e.pointerType === 'mouse') tilt = clamp(drag.tilt + dy * 0.004, -0.35, 0.6); if (still) draw(); } }
  });
  canvas.addEventListener('pointerup', function () { drag = null; });
  canvas.addEventListener('pointercancel', function () { drag = null; });

  /* ---------- run ---------- */
  var paused = false, last = 0, slow = 0;
  function frame(t) {
    requestAnimationFrame(frame); var dt = Math.min(0.05, (t - last) / 1000 || 0); if (t - last > 45) slow++; else slow = Math.max(0, slow - 0.5); last = t;
    if (slow > 40 && ratio > 1) { ratio = 1; slow = 0; W = 0; } else if (slow > 90) { renderer.shadowMap.enabled = false; scene.traverse(function (o) { if (o.material) o.material.needsUpdate = true; }); slow = -1e9; }
    if (!paused) step(dt); draw();
  }
  window.world = {
    sign: function (css) { postTo.set(css); }, act: function (n) { go(n); }, set: function (key, v) { opt[key] = v; var mine = { team: 'carry', agents: 'map', rig: 'cameras', drones: 'cover' }[key]; if ((next || name) === mine) go(mine, true); else go(mine); if (paused) this.settle(4); },
    time: function (n) { return n === name && !next ? sceneTime : 0; },   // seconds since scene n began
    pause: function () { paused = !paused; return paused; }, settle: function (s) { settle(s); }
  };
  if (calm) { still = true; addEventListener('resize', draw); } else requestAnimationFrame(frame);
})();
