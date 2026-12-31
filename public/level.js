/* The level: a glass-walled team room beside a small lobby, with a plaza outside. Built from
   simple shapes and generated textures (visuals.js), so there is nothing to download.
   Everything about the place is in this file. Another level can replace it as long as it offers
   the same things at the bottom of the file. Units are metres; -z looks out over the plaza. */
(function () {
  'use strict';
  const THREE = AFRAME.THREE;
  const FONT = '/fonts/Roboto-msdf.json';

  // ---------------- plan ----------------
  const H = 3;                                          // ceiling height
  const ROOM = { x0: -3.1, x1: 3.1, z0: -2.8, z1: 2.8 }; // the team room
  const LOBBY = { x0: -10.5, x1: -3.1, z0: -6.2, z1: 6 };
  const HALLWAY = { x0: -3.1, x1: 9, z0: 2.8, z1: 6 };
  const ENTRY = { x0: 3.1, x1: 6.8, z0: -2.8, z1: 2.8 }; // the glass entrance next door (view only)
  const COLUMN = { x0: -3.2, x1: -2.46, z0: 2.06, z1: 2.96 };
  const DOOR = { x0: -2.4, x1: -1.3, h: 2.15 };         // stands open, into the room
  const TABLE = { x0: 0.1, x1: 2.3, z0: -1.18, z1: -0.02, y: 1 };
  const CANOPY = 3.4;                                   // how far the roof reaches outside
  const SUN = { x: 9, y: 12, z: -22 };                  // same direction as the sun in visuals.js

  // Things you can't walk through: { x0, x1, z0, z1 }
  const solids = [];
  const solid = (x0, x1, z0, z1) => solids.push({ x0, x1, z0, z1 });

  function el(tag, attrs, parent) {
    const e = document.createElement(tag);
    for (const k in (attrs || {})) e.setAttribute(k, attrs[k]);
    if (parent) parent.appendChild(e);
    return e;
  }

  let mirror = null, sunPatches = null;
  const polished = [], sunBoost = { value: 1 };

  // root: the empty entity to build in.
  function build(root) {
    const L = window.AppLook;
    // Three groups, each merged into one mesh per material: things that also show in the polished
    // floor, floors and other flat things, and glass.
    const solidsG = new THREE.Group(), flatG = new THREE.Group(), glassG = new THREE.Group();
    root.object3D.add(solidsG, flatG, glassG);

    // ---- materials ----
    const lam = (o) => new THREE.MeshLambertMaterial(o);
    const basic = (o) => new THREE.MeshBasicMaterial(o);
    const M = {
      frame: L.std({ color: '#262c33', roughness: 0.5, metalness: 0.25 }),
      wall: lam({ color: '#e2e1dc', emissive: '#e2e1dc', emissiveIntensity: 0.12 }),
      ceiling: basic({ map: L.tex(L.T.ceiling()), color: '#dcd9d1' }),
      soffit: basic({ color: '#dcc8aa' }),
      dark: lam({ color: '#17181b' }),
      black: basic({ color: '#0c0d0f' }),
      led: basic({ color: '#fff1dd', toneMapped: false }),
      white: lam({ color: '#efeeea' }),
      base: L.std({ map: L.tex(L.T.terrazzo(false)), roughness: 0.5 }),
      carpet: lam({ map: L.tex(L.T.carpet()) }),
      strip: L.std({ color: '#8b8578', roughness: 0.35, metalness: 0.6 }),
      top: L.std({ color: '#e6e6e4', roughness: 0.32 }),
      alu: L.std({ color: '#b3b5b6', roughness: 0.38, metalness: 0.55 }),
      satin: L.std({ color: '#c9c2b4', roughness: 0.3, metalness: 0.85 }),
      shell: L.std({ color: '#c9c8c2', roughness: 0.55 }),
      mesh: lam({ color: '#92918b', side: THREE.DoubleSide }),
      screen: L.std({ color: '#0d1216', roughness: 0.16, metalness: 0.1 }),
      step: lam({ color: '#4a4a4d' }),
      red: lam({ color: '#b3262b' }),
      seat: lam({ color: '#2b2f38' }),
      gold: lam({ color: '#c3a865' }),
      // outside
      concrete: lam({ color: '#d9cbb5' }),
      paving: lam({ map: L.tex(L.T.paving()) }),
      grass: lam({ map: L.tex(L.T.grass()) }),
      asphalt: lam({ color: '#6d6e70' }),
      facade: lam({ map: L.tex(L.T.facade()), emissive: '#8d95a0', emissiveIntensity: 0.25 }),
      metalPanel: lam({ color: '#b9b8b3', emissive: '#8d95a0', emissiveIntensity: 0.25 }),
      pole: lam({ color: '#5b5f63' }),
      lamp: basic({ color: '#f1dfae' }),
      bark: lam({ color: '#6d5f55' }),
      hedge: lam({ color: '#6b5444' }),
      tyre: lam({ color: '#1b1c1e' }),
      carGlass: L.std({ color: '#2a3440', roughness: 0.15 })
    };
    // Glass: nearly clear, a little greener for the thick panes outside and the entrance.
    const glass = (color, opacity) => L.std({ color, roughness: 0.04, metalness: 0, transparent: true, opacity, depthWrite: false, side: THREE.DoubleSide });
    const G = { clear: glass('#c9dcdc', 0.1), green: glass('#a9d6c4', 0.24), teal: glass('#3f8f9c', 0.42) };
    // Polished floor: more mirror-like the flatter you look across it. In Detailed graphics it lets
    // the mirrored copy of the building (below) shine through.
    const polish = (dark) => {
      const m = L.std({ map: L.tex(L.T.terrazzo(dark)), roughness: 0.2, transparent: true });
      m.onBeforeCompile = (sh) => {
        sh.fragmentShader = sh.fragmentShader.replace('#include <opaque_fragment>', `#include <opaque_fragment>
          gl_FragColor.a *= mix(0.94, 0.42, pow(1.0 - clamp(dot(normalize(vViewPosition), normal), 0.0, 1.0), 2.6));`);
      };
      polished.push(m);
      return m;
    };
    // Sunlight falls on the floors at a flat angle and would barely show: strengthen it there.
    const sunny = (m) => {
      const other = m.onBeforeCompile;
      m.onBeforeCompile = (sh, r) => {
        other.call(m, sh, r);
        sh.uniforms.sunBoost = sunBoost;
        sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nuniform float sunBoost;')
          .replace('#include <lights_fragment_end>', '#include <lights_fragment_end>\n  reflectedLight.directDiffuse *= sunBoost;');
      };
      m.customProgramCacheKey = () => 'sunny' + (other === THREE.Material.prototype.onBeforeCompile ? '' : '-polished');
      return m;
    };
    sunny(M.carpet);
    const FL = { terrazzo: sunny(polish(false)), inlay: sunny(polish(true)) };

    // ---- helpers ----
    const cube = new THREE.BoxGeometry(1, 1, 1);
    const put = (g, geo, mat, cast, receive) => { const m = new THREE.Mesh(geo, mat); m.castShadow = !!cast; m.receiveShadow = !!receive; g.add(m); return m; };
    const box = (mat, x0, x1, y0, y1, z0, z1, g) => {
      const m = put(g || solidsG, cube, mat, true, true);
      m.position.set((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2);
      m.scale.set(x1 - x0, y1 - y0, z1 - z0);
      return m;
    };
    // Flat rectangle facing up (or down), its texture repeating every tu x tv metres.
    const flat = (g, mat, x0, x1, z0, z1, y, tu, tv, down, cast) => {
      const geo = new THREE.BufferGeometry();
      const P = [[x0, z1], [x1, z1], [x1, z0], [x0, z0]];
      geo.setAttribute('position', new THREE.Float32BufferAttribute(P.flatMap(([x, z]) => [x, y, z]), 3));
      geo.setAttribute('normal', new THREE.Float32BufferAttribute(P.flatMap(() => [0, down ? -1 : 1, 0]), 3));
      geo.setAttribute('uv', new THREE.Float32BufferAttribute(P.flatMap(([x, z]) => [x / (tu || 1), -z / (tv || 1)]), 2));
      geo.setIndex(down ? [0, 2, 1, 0, 3, 2] : [0, 1, 2, 0, 2, 3]);
      return put(g, geo, mat, !!cast, !down);
    };
    const tube = (g, mat, pts, r, closed, seg) =>
      put(g, new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts.map((p) => new THREE.Vector3(...p)), !!closed, 'catmullrom', 0.35), seg || 16, r, 5, !!closed), mat, true, false);
    const cyl = (g, mat, x, y0, y1, z, r0, r1, seg) => { const m = put(g, new THREE.CylinderGeometry(r1, r0, y1 - y0, seg || 10), mat, true, false); m.position.set(x, (y0 + y1) / 2, z); return m; };
    const text = (pos, rotY, o) => {
      const t = el('a-entity', { position: pos, rotation: `0 ${rotY} 0` }, root);
      t.setAttribute('text', { value: '', align: 'center', color: '#ffffff', font: FONT, ...o });
      return t;
    };

    // A framed glass wall along x (z fixed) or along z (x fixed).
    // posts: where the upright bars stand, rail: height of a cross bar (or none), gap: [a, b] with no
    // glass or bottom bar below the rail (a doorway).
    const glassWall = (axis, at, posts, o) => {
      o = o || {};
      const t = 0.055, a = posts[0], b = posts[posts.length - 1], w = 0.035;
      const B = (p0, p1, y0, y1, mat, g) => (axis === 'x' ? box(mat, p0, p1, y0, y1, at - t, at + t, g) : box(mat, at - t, at + t, y0, y1, p0, p1, g));
      const pane = (p0, p1, y0, y1) => {
        const m = put(glassG, new THREE.PlaneGeometry(p1 - p0, y1 - y0), o.glass || G.clear);
        if (axis === 'x') m.position.set((p0 + p1) / 2, (y0 + y1) / 2, at);
        else { m.position.set(at, (y0 + y1) / 2, (p0 + p1) / 2); m.rotation.y = Math.PI / 2; }
      };
      posts.forEach((p) => B(p - w, p + w, 0, H, M.frame));
      B(a, b, H - 0.09, H, M.frame);
      const parts = o.gap ? [[a, o.gap[0]], [o.gap[1], b]].filter(([p, q]) => q - p > 0.05) : [[a, b]];
      parts.forEach(([p, q]) => {
        B(p, q, 0, 0.1, M.frame);
        pane(p, q, 0.1, H - 0.09);
        if (axis === 'x') solid(p, q, at - t, at + t); else solid(at - t, at + t, p, q);
      });
      if (o.gap) pane(o.gap[0], o.gap[1], o.rail, H - 0.09);
      if (o.rail) { const [p, q] = o.railSpan || [a, b]; B(p, q, o.rail, o.rail + 0.08, M.frame); }
    };
    const drywall = (x0, x1, z0, z1, y0) => {
      box(M.wall, x0, x1, y0 || 0, H, z0, z1);
      if (y0) return;
      box(M.base, x0 - 0.012, x1 + 0.012, 0, 0.14, z0 - 0.012, z1 + 0.012);
      solid(x0, x1, z0, z1);
    };

    // ---- the team room ----
    flat(flatG, M.carpet, ROOM.x0, ROOM.x1, ROOM.z0, ROOM.z1, 0.004, 2, 2);
    glassWall('x', ROOM.z0, [ROOM.x0, -0.9, 1.3, ROOM.x1]);                       // window wall
    glassWall('z', ROOM.x0, [ROOM.z0, -1.2, 0.45, COLUMN.z0]);                    // toward the lobby
    glassWall('x', ROOM.z1, [DOOR.x0 - 0.03, DOOR.x1 + 0.03, -0.75, 1, 2.5],      // toward the hallway, with the door
      { gap: [DOOR.x0, DOOR.x1], rail: DOOR.h, railSpan: [DOOR.x0, -0.75] });
    glassWall('z', ROOM.x1, [ROOM.z0, -0.8, 1.2], { rail: DOOR.h });              // toward the entrance
    drywall(2.5, 3.16, 2.74, 2.86);
    drywall(3.04, 3.16, 1.2, 2.86);
    drywall(COLUMN.x0, COLUMN.x1, COLUMN.z0, COLUMN.z1);

    // the door, standing open against the column
    {
      const x = DOOR.x0 + 0.03, t = 0.023, z1 = 2.72, z0 = z1 - 1.02;
      const D = (a, b, y0, y1) => box(M.frame, x - t, x + t, y0, y1, a, b);
      D(z0, z0 + 0.12, 0.01, DOOR.h - 0.01); D(z1 - 0.12, z1, 0.01, DOOR.h - 0.01);
      D(z0, z1, 0.01, 0.28); D(z0, z1, DOOR.h - 0.14, DOOR.h - 0.01);
      const pane = put(glassG, new THREE.PlaneGeometry(0.8, 1.75), G.clear);
      pane.position.set(x, 1.15, (z0 + z1) / 2); pane.rotation.y = Math.PI / 2;
      for (const s of [-1, 1]) {
        box(M.satin, x + s * t, x + s * (t + 0.006), 0.92, 1.18, z0 + 0.03, z0 + 0.09);
        tube(solidsG, M.satin, [[x + s * t, 1.02, z0 + 0.06], [x + s * 0.07, 1.02, z0 + 0.06], [x + s * 0.075, 1.02, z0 + 0.09], [x + s * 0.075, 1.02, z0 + 0.19]], 0.01, false, 10);
      }
      solid(x - t, x + t, z0, z1);
    }

    // ceiling: panels, a slot diffuser along the window, detectors, two light strips
    flat(solidsG, M.ceiling, ROOM.x0, ROOM.x1, ROOM.z0, ROOM.z1, H, 1.5, 0.75, true, true);
    for (let k = 0; k < 4; k++) flat(flatG, M.black, -1.6, 1.9, -2.28 + k * 0.06, -2.25 + k * 0.06, H - 0.002, 1, 1, true);
    for (const [x, z] of [[0.7, -1.4], [1.7, -0.9]]) cyl(solidsG, M.white, x, H - 0.045, H, z, 0.06, 0.075, 14);
    const strip = (x0, x1, z0, z1) => flat(flatG, M.led, x0, x1, z0, z1, H - 0.003, 1, 1, true);
    strip(-1.9, 2.1, 1.0, 1.1);

    // table: rounded at one end, flat against the display cart
    {
      const r = (TABLE.z1 - TABLE.z0) / 2, zc = (TABLE.z0 + TABLE.z1) / 2;
      const s = new THREE.Shape();
      s.moveTo(TABLE.x1, -r * 0.86); s.lineTo(TABLE.x0 + r * 1.25, -r);
      s.bezierCurveTo(TABLE.x0 + r * 0.3, -r, TABLE.x0, -r * 0.62, TABLE.x0, 0);
      s.bezierCurveTo(TABLE.x0, r * 0.62, TABLE.x0 + r * 0.3, r, TABLE.x0 + r * 1.25, r);
      s.lineTo(TABLE.x1, r * 0.86); s.closePath();
      const top = put(solidsG, new THREE.ExtrudeGeometry(s, { depth: 0.032, bevelEnabled: false, curveSegments: 14 }), M.top, true, true);
      top.rotation.x = -Math.PI / 2; top.position.set(0, TABLE.y - 0.032, zc);
      const apron = put(solidsG, new THREE.CylinderGeometry(0.5, 0.2, 0.16, 4), M.alu, true, false);
      apron.rotation.y = Math.PI / 4; apron.scale.set(1.3, 1, 0.62); apron.position.set(1.25, TABLE.y - 0.112, zc);
      box(M.alu, 1.08, 1.42, 0.04, TABLE.y - 0.19, zc - 0.07, zc + 0.07);
      for (const [dx, dz] of [[-0.62, -0.4], [-0.62, 0.4], [0.75, -0.42], [0.75, 0.42]]) tube(solidsG, M.shell, [[1.25, 0.05, zc], [1.25 + dx, 0.03, zc + dz]], 0.024, false, 2);
      box(M.alu, 1.1, 1.52, TABLE.y, TABLE.y + 0.006, zc - 0.1, zc + 0.1);   // power box
      box(M.dark, 1.12, 1.5, TABLE.y + 0.004, TABLE.y + 0.008, zc + 0.082, zc + 0.092);
      box(M.dark, 1.86, 2.04, TABLE.y, TABLE.y + 0.018, zc + 0.16, zc + 0.2); // remote
      box(M.white, 1.62, 1.84, TABLE.y, TABLE.y + 0.002, zc + 0.2, zc + 0.49); // paper
      solid(TABLE.x0 + 0.1, TABLE.x1, TABLE.z0 + 0.1, TABLE.z1 - 0.1);
    }

    // display cart
    {
      const x = 2.58, zc = -0.6, w = 0.66, h = 1.8;
      box(M.alu, x, x + 0.1, 0.16, h - 0.1, zc - w + 0.05, zc + w - 0.05);
      box(M.dark, x - 0.035, x, 0.98, 1.68, zc - 0.58, zc + 0.58);
      box(M.screen, x - 0.04, x - 0.034, 1, 1.66, zc - 0.565, zc + 0.565);
      for (const dx of [0, 0.1]) {
        tube(solidsG, M.shell, [[x + dx, 0.06, zc - w], [x + dx, 0.5, zc - w], [x + dx, h - 0.14, zc - w], [x + dx, h, zc - w + 0.12], [x + dx, h, zc], [x + dx, h, zc + w - 0.12], [x + dx, h - 0.14, zc + w], [x + dx, 0.5, zc + w], [x + dx, 0.06, zc + w]], 0.014, false, 34);
      }
      for (const s of [-1, 1]) box(M.shell, x - 0.32, x + 0.36, 0.03, 0.07, zc + s * w - 0.025, zc + s * w + 0.025);
      solid(x - 0.04, x + 0.2, zc - w, zc + w);
    }

    // stools
    const stool = (x, z, deg) => {
      const g = new THREE.Group();
      g.position.set(x, 0, z); g.rotation.y = THREE.MathUtils.degToRad(deg);
      solidsG.add(g);
      // seat and back: one bent ribbon (depth, height), its sides held by two rails
      const side = [[-0.25, 0.655], [-0.262, 0.7], [-0.22, 0.732], [-0.08, 0.735], [0.08, 0.708], [0.185, 0.735], [0.228, 0.84], [0.235, 0.98], [0.268, 1.12], [0.315, 1.185]];
      const curve = new THREE.CatmullRomCurve3(side.map(([d, y]) => new THREE.Vector3(0, y, d)));
      const pts = curve.getPoints(20), pos = [], idx = [];
      pts.forEach((p, i) => { pos.push(-0.225, p.y, p.z, 0, p.y - (i < 11 ? 0.012 : 0), p.z + (i < 11 ? 0 : 0.014), 0.225, p.y, p.z); if (i) for (const c of [0, 1]) { const q = (i - 1) * 3 + c; idx.push(q, q + 1, q + 3, q + 1, q + 4, q + 3); } });
      const rib = new THREE.BufferGeometry();
      rib.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); rib.setIndex(idx); rib.computeVertexNormals();
      put(g, rib, M.mesh, true, true);
      for (const s of [-1, 1]) {
        tube(g, M.shell, side.map(([d, y]) => [s * 0.232, y, d]), 0.012, false, 22);
        tube(g, M.shell, [[s * 0.236, 0.9, 0.232], [s * 0.27, 0.935, 0.14], [s * 0.275, 0.94, -0.02], [s * 0.272, 0.9, -0.1], [s * 0.255, 0.8, -0.03], [s * 0.236, 0.72, 0.06]], 0.011, false, 16);
      }
      box(M.shell, -0.09, 0.09, 0.64, 0.675, -0.09, 0.09, g);
      cyl(g, M.dark, 0, 0.36, 0.67, 0, 0.018, 0.018, 8);
      cyl(g, M.shell, 0, 0.1, 0.42, 0, 0.032, 0.028, 10);
      tube(g, M.shell, [[-0.03, 0.34, 0], [-0.17, 0.31, -0.12], [-0.17, 0.3, -0.3], [0.17, 0.3, -0.3], [0.17, 0.31, -0.12], [0.03, 0.34, 0]], 0.012, false, 20);
      for (let k = 0; k < 5; k++) {
        const a = k * 1.2566 + 0.3, c = Math.cos(a), s = Math.sin(a);
        const leg = put(g, new THREE.CylinderGeometry(0.012, 0.024, 0.29, 5), M.shell, true, false);
        leg.position.set(c * 0.16, 0.09, s * 0.16);
        leg.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), new THREE.Vector3(c, -0.13, s).normalize());
        const w = put(g, new THREE.CylinderGeometry(0.03, 0.03, 0.045, 9), M.tyre, true, false);
        w.position.set(c * 0.3, 0.03, s * 0.3); w.rotation.set(Math.PI / 2, 0, a);
      }
      const sh = put(flatG, new THREE.PlaneGeometry(1.05, 1.05), soft);
      sh.rotation.x = -Math.PI / 2; sh.position.set(x, 0.007, z);
    };
    const soft = L.decal(L.T.contact(), 0.7), ao = L.decal(L.T.aoStrip(), 0.55);
    stool(0.72, 0.42, 6); stool(1.72, 0.36, -14);         // near side, facing the table
    stool(0.95, -1.62, 172); stool(1.85, -1.56, 190);     // window side
    stool(-0.35, -0.72, -82);                             // rounded end
    { const sh = put(flatG, new THREE.PlaneGeometry(2.6, 1.7), soft); sh.rotation.x = -Math.PI / 2; sh.position.set(1.25, 0.006, -0.6); }
    // soft shading along the foot of the walls: [x, z, length, turn]
    for (const [x, z, len, turn] of [[0, ROOM.z0 + 0.3, 6.2, 0], [ROOM.x0 + 0.3, 0, 5.6, 1], [ROOM.x1 - 0.3, 0, 5.6, 3], [0.6, ROOM.z1 - 0.3, 5, 2]]) {
      const m = put(flatG, new THREE.PlaneGeometry(len, 0.5), ao);
      m.rotation.set(-Math.PI / 2, 0, turn * Math.PI / 2); m.position.set(x, 0.0065, z);
    }

    // ---- lobby and hallway ----
    flat(flatG, FL.terrazzo, LOBBY.x0, LOBBY.x1, LOBBY.z0, LOBBY.z1, 0, 1.5, 1.5);
    flat(flatG, FL.terrazzo, HALLWAY.x0, HALLWAY.x1, HALLWAY.z0, HALLWAY.z1, 0, 1.5, 1.5);
    {
      // dark inlay with a pointed corner, edged with metal strips
      const P = [[-10.5, -2.6], [-8.4, -2.6], [-5.1, 3.5], [-7.4, 6], [-10.5, 6]];
      const geo = new THREE.ShapeGeometry(new THREE.Shape(P.map(([x, z]) => new THREE.Vector2(x, -z))));
      const uv = geo.attributes.uv; for (let k = 0; k < uv.count; k++) uv.setXY(k, uv.getX(k) / 1.5, uv.getY(k) / 1.5);
      geo.rotateX(-Math.PI / 2); geo.translate(0, 0.003, 0);
      put(flatG, geo, FL.inlay, false, true);
      const line = (a, b) => {
        const m = put(flatG, new THREE.PlaneGeometry(Math.hypot(b[0] - a[0], b[1] - a[1]), 0.012), M.strip);
        m.rotation.set(-Math.PI / 2, 0, -Math.atan2(b[1] - a[1], b[0] - a[0])); m.position.set((a[0] + b[0]) / 2, 0.005, (a[1] + b[1]) / 2);
      };
      line(P[0], P[1]); line(P[1], P[2]); line(P[2], P[3]);
      line([-5.1, 3.5], [9, 3.5]); line([-5.1, 3.5], [-3.2, 1.2]); line([-1, 2.86], [-1, 6]); line([3, 2.86], [3, 6]); line([-8.4, -2.6], [-3.15, -2.6]);
    }
    flat(solidsG, M.ceiling, LOBBY.x0, LOBBY.x1, LOBBY.z0, LOBBY.z1, H, 1.5, 0.75, true, true);
    flat(solidsG, M.ceiling, HALLWAY.x0, HALLWAY.x1, HALLWAY.z0, HALLWAY.z1, H, 1.5, 0.75, true, true);
    strip(-9, -5.4, 3.9, 4); strip(-3.6, 0, 4.35, 4.45); strip(2.2, 5.8, 4.35, 4.45); strip(-9, -5.4, -1.2, -1.1);
    for (const [x, z] of [[-6.6, 2], [0.8, 3.6], [6.4, 5.2]]) cyl(solidsG, M.white, x, H - 0.045, H, z, 0.06, 0.075, 14);
    for (let k = 0; k < 4; k++) flat(flatG, M.black, 6.4, 8.6, 3.2 + k * 0.06, 3.23 + k * 0.06, H - 0.002, 1, 1, true);
    glassWall('x', LOBBY.z0, [LOBBY.x0, -8.65, -6.8, -4.95, LOBBY.x1], { rail: 2.25 });
    glassWall('z', LOBBY.x0, [LOBBY.z0, -3.76, -1.32, 1.12, 3.56, LOBBY.z1], { rail: 2.25 });
    // the lobby reaches further out than the room: frameless glass closes that side
    for (let k = 0; k < 3; k++) {
      const m = put(glassG, new THREE.PlaneGeometry(1.1, H - 0.02), G.green);
      m.rotation.y = Math.PI / 2; m.position.set(LOBBY.x1, H / 2, LOBBY.z0 + 0.6 + k * 1.125);
    }
    box(M.frame, LOBBY.x1 - 0.03, LOBBY.x1 + 0.03, 0, 0.05, LOBBY.z0, ROOM.z0);
    solid(LOBBY.x1 - 0.05, LOBBY.x1 + 0.05, LOBBY.z0, ROOM.z0);
    drywall(LOBBY.x0 - 0.1, HALLWAY.x1 + 0.1, 6, 6.12);
    drywall(3.16, 3.9, 2.74, 2.86); drywall(5.9, 9.1, 2.74, 2.86);
    glassWall('x', ROOM.z1, [3.93, 4.9, 5.87], { rail: DOOR.h });
    for (const x of [4.78, 5.02]) box(M.satin, x - 0.012, x + 0.012, 0.95, 1.25, 2.86, 2.92);
    // stairs at the end of the hallway
    drywall(9, 9.12, 2.8, 3.3); drywall(9, 9.12, 5, 6.1); drywall(9, 9.12, 3.3, 5, 2.35);
    solid(9, 9.2, 3.3, 5);
    for (let k = 0; k < 11; k++) box(M.step, 9.12 + k * 0.28, 9.4 + k * 0.28, 0, 0.165 * (k + 1), 3.3, 5);
    box(M.wall, 9.12, 12.4, 0, 4, 5, 5.06); box(M.wall, 9.12, 12.4, 0, 4, 3.24, 3.3); box(M.wall, 12.3, 12.4, 0, 4, 3.3, 5);
    tube(solidsG, M.alu, [[9.1, 0.95, 4.9], [11.9, 2.6, 4.9]], 0.018, false, 2);
    box(M.red, 5.6, 5.72, 1.15, 1.32, 5.96, 6);
    // lounge chairs
    for (const [x, z, deg] of [[-8.6, 1.6, 65], [-8.9, -0.6, 95]]) {
      const g = new THREE.Group(); g.position.set(x, 0, z); g.rotation.y = THREE.MathUtils.degToRad(deg - 180); solidsG.add(g);
      box(M.seat, -0.36, 0.36, 0.16, 0.44, -0.36, 0.36, g);
      box(M.seat, -0.36, 0.36, 0.44, 0.78, 0.2, 0.38, g);
      box(M.gold, -0.36, 0.36, 0.78, 1.08, 0.2, 0.38, g);
      for (const [a, b] of [[-0.3, -0.3], [0.3, -0.3], [-0.3, 0.3], [0.3, 0.3]]) cyl(g, M.dark, a, 0, 0.16, b, 0.018, 0.028, 6);
      solid(x - 0.34, x + 0.34, z - 0.34, z + 0.34);
    }

    // ---- the glass entrance next door (seen through the wall) ----
    flat(flatG, M.carpet, ENTRY.x0, ENTRY.x1, ENTRY.z0, ENTRY.z1, 0.004, 2, 2);
    flat(solidsG, M.ceiling, ENTRY.x0, ENTRY.x1, ENTRY.z0, ENTRY.z1, H, 1.5, 0.75, true, true);
    glassWall('x', ENTRY.z0, [ENTRY.x0 + 0.05, 4, 4.95, 5.9, ENTRY.x1], { rail: DOOR.h, glass: G.teal });
    drywall(ENTRY.x1, ENTRY.x1 + 0.12, ENTRY.z0, ENTRY.z1);
    cyl(solidsG, M.wall, 6.1, 0, H, -1.9, 0.24, 0.24, 20);

    // ---- outside ----
    // Paving around the building (never under it: the polished floor needs to be see-through).
    const y = -0.015, far = 70;
    flat(flatG, M.paving, -30, 30, -15, LOBBY.z0, y, 1.8, 1.8);
    flat(flatG, M.paving, LOBBY.x1, 30, LOBBY.z0, ROOM.z0, y, 1.8, 1.8);
    flat(flatG, M.paving, -30, LOBBY.x0, LOBBY.z0, 8, y, 1.8, 1.8);
    flat(flatG, M.grass, -far, far, -23, -15, y, 5, 5);
    flat(flatG, M.paving, -far, far, -25.4, -23, y, 1.8, 1.8);
    flat(flatG, M.grass, -far, far, -28, -25.4, y, 5, 5);
    flat(flatG, M.asphalt, -far, far, -46, -28, y);
    flat(flatG, M.grass, -far, far, -far, -46, y, 5, 5);
    flat(flatG, M.grass, -far, -30, -15, far, y, 5, 5); flat(flatG, M.grass, 30, far, -15, far, y, 5, 5);
    flat(flatG, M.grass, -30, LOBBY.x0, 8, far, y, 5, 5); flat(flatG, M.grass, LOBBY.x0, 30, 6.12, far, y, 5, 5);
    flat(flatG, M.grass, 12.4, 30, ROOM.z0, 6.12, y, 5, 5); flat(flatG, M.grass, 6.92, 12.4, ROOM.z0, 2.74, y, 5, 5);
    // canopy and its columns
    flat(solidsG, M.soffit, LOBBY.x1, 13, ROOM.z0 - CANOPY, ROOM.z0, H, 1, 1, true, true);
    flat(solidsG, M.soffit, LOBBY.x0 - CANOPY, LOBBY.x1, LOBBY.z0 - CANOPY, LOBBY.z0, H, 1, 1, true, true);
    flat(solidsG, M.soffit, LOBBY.x0 - CANOPY, LOBBY.x0, LOBBY.z0, 8, H, 1, 1, true, true);
    for (const [x, z] of [[-1.35, -5.1], [5.2, -5.1], [11.4, -5.1], [-6.4, -8.6], [-12.4, -8.6], [-12.9, -1.5], [-12.9, 5]]) box(M.concrete, x - 0.27, x + 0.27, 0, H, z - 0.27, z + 0.27);
    // low walls and handrails where the plaza steps down to the lawn
    box(M.concrete, -14, -3.4, 0, 0.42, -15, -14.5); box(M.concrete, 1.2, 9, 0, 0.42, -15, -14.5);
    for (const x of [-3.1, 0.9]) { tube(solidsG, M.concrete, [[x, 0.95, -13.4], [x, 0.95, -14.4], [x, 0.7, -15.8]], 0.025, false, 4); box(M.concrete, x - 0.03, x + 0.03, 0, 0.95, -13.44, -13.38); box(M.concrete, x - 0.03, x + 0.03, 0, 0.72, -15.8, -15.74); }
    box(M.concrete, 3.4, 3.72, 0, 1.05, -8.3, -8); // bollard

    let seed = 7; const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
    // twin-headed lamp posts
    for (const [x, z] of [[-9, -19], [-4.6, -22], [3.8, -19.5], [11, -22], [18, -19]]) {
      box(M.pole, x - 0.05, x + 0.05, 0, 4.1, z - 0.05, z + 0.05); box(M.pole, x - 0.55, x + 0.55, 4.02, 4.1, z - 0.04, z + 0.04);
      for (const s of [-0.5, 0.5]) { box(M.lamp, x + s - 0.19, x + s + 0.19, 4.14, 4.56, z - 0.19, z + 0.19); box(M.pole, x + s - 0.21, x + s + 0.21, 4.56, 4.62, z - 0.21, z + 0.21); }
    }
    // bare winter trees
    const limb = (p, dir, len, r, depth) => {
      const q = p.clone().addScaledVector(dir, len);
      const m = put(solidsG, new THREE.CylinderGeometry(r * 0.62, r, len, depth > 2 ? 5 : 3, 1, true), M.bark);
      m.position.copy(p).add(q).multiplyScalar(0.5); m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir);
      if (!depth) return;
      const n = depth > 2 ? 4 : 3;
      for (let k = 0; k < n; k++) {
        const d = dir.clone().add(new THREE.Vector3(rnd() - 0.5, rnd() * 0.5 - 0.05, rnd() - 0.5).multiplyScalar(1.55)).normalize();
        limb(p.clone().lerp(q, 0.55 + rnd() * 0.45), d, len * (0.58 + rnd() * 0.2), r * 0.5, depth - 1);
      }
    };
    for (const [x, z, s] of [[-7.2, -17.5, 1], [7.4, -17, 1.05], [13.5, -21, 1.2], [-15, -21, 1.2], [1, -47.5, 1.7], [-12, -48, 1.8], [24, -47, 1.7], [-28, -30, 1.6]]) limb(new THREE.Vector3(x, 0, z), new THREE.Vector3(0.03, 1, 0.02).normalize(), 1.7 * s, 0.085 * s, 4);
    // hedge
    const bush = new THREE.IcosahedronGeometry(0.5, 1);
    { // rough up the ball, keeping shared corners together
      const P = bush.attributes.position;
      for (let k = 0; k < P.count; k++) { const a = P.getX(k), b = P.getY(k), c = P.getZ(k), f = 1 + 0.2 * Math.sin(a * 23 + b * 17 + c * 29); P.setXYZ(k, a * f, b * f, c * f); }
      bush.computeVertexNormals();
    }
    for (let x = -36; x < 36; x += 0.5 + rnd() * 0.25) { const m = put(solidsG, bush, M.hedge); m.position.set(x, 0.36, -27 + rnd() * 0.7); m.scale.set(0.9 + rnd() * 0.5, 0.75 + rnd() * 0.65, 1); m.rotation.y = rnd() * 6; }
    // parked cars, seen from the side
    const outline = (P) => { const s = new THREE.Shape(); P.forEach(([a, b], k) => s[k ? 'lineTo' : 'moveTo'](a, b)); s.closePath(); return s; };
    const slab = (P, w) => { const g = new THREE.ExtrudeGeometry(outline(P), { depth: w, bevelEnabled: false }); g.translate(0, 0, -w / 2); return g; };
    const sedan = [slab([[-2.2, 0.3], [2.2, 0.3], [2.2, 0.72], [1.95, 0.9], [1.1, 0.98], [0.5, 1.42], [-0.9, 1.45], [-1.6, 1.02], [-2.2, 0.95]], 1.75), slab([[0.95, 0.99], [0.46, 1.34], [-0.85, 1.37], [-1.4, 1.02]], 1.77)];
    const suv = [slab([[-2.3, 0.4], [2.3, 0.4], [2.3, 0.98], [1.2, 1.12], [0.7, 1.72], [-2, 1.78], [-2.3, 1.1]], 1.85), slab([[1.05, 1.14], [0.64, 1.62], [-1.9, 1.68], [-2.1, 1.16]], 1.87)];
    const wheel = new THREE.CylinderGeometry(0.34, 0.34, 1.8, 10); wheel.rotateX(Math.PI / 2);
    const paint = ['#e9e9e8', '#8b9097', '#a8272b', '#26282c', '#3d5c85', '#c9ccd0'].map((c) => lam({ color: c }));
    for (const [z, from] of [[-31.5, -31], [-38, -29]]) for (let x = from; x < 32; x += 5.4) {
      if (rnd() < 0.16) continue;
      const [body, win] = rnd() > 0.5 ? sedan : suv, g = new THREE.Group();
      g.position.set(x + rnd() * 0.4, 0, z); if (rnd() > 0.5) g.rotation.y = Math.PI;
      solidsG.add(g);
      put(g, body, paint[Math.floor(rnd() * paint.length)]); put(g, win, M.carGlass);
      for (const wx of [-1.4, 1.4]) put(g, wheel, M.tyre).position.set(wx, 0.34, 0);
    }
    // buildings across the road
    const building = (mat, x0, x1, h, z0, z1) => {
      const m = box(mat, x0, x1, 0, h, z0, z1), geo = cube.clone(), uv = geo.attributes.uv, n = geo.attributes.normal;
      for (let k = 0; k < uv.count; k++) uv.setXY(k, uv.getX(k) * (Math.abs(n.getX(k)) > 0.5 ? z1 - z0 : x1 - x0) / 12, uv.getY(k) * h / 8);
      m.geometry = geo; m.castShadow = m.receiveShadow = false;
    };
    building(M.facade, -20, 7, 7, -66, -52); building(M.metalPanel, 7, 21, 6.4, -66, -51);
    building(M.facade, 26, 48, 15, -70, -54); building(M.facade, -62, -30, 9, -68, -50);
    building(M.metalPanel, -4, 2, 8.6, -62, -56);

    // ---- merge, then the reflection ----
    [solidsG, flatG, glassG].forEach((g) => L.mergeStatic(g));
    // The polished floor shows an upside-down copy of the building below it (same meshes, drawn
    // again), which looks like a reflection. Detailed graphics only.
    mirror = new THREE.Group();
    solidsG.children.forEach((m) => { const c = new THREE.Mesh(m.geometry, m.material); mirror.add(c); });
    mirror.scale.y = -1;
    root.object3D.add(mirror);

    // Fast graphics has no shadows: draw the sunlight that falls through the windows as patches.
    sunPatches = new THREE.Group();
    const warm = basic({ color: '#ffe9c8', transparent: true, opacity: 0.3, depthWrite: false, blending: THREE.AdditiveBlending });
    const topY = H - CANOPY * SUN.y / -SUN.z; // where the canopy's edge cuts the light on the glass
    const patch = (posts, z) => posts.slice(1).forEach((b, k) => {
      const at = (x, h) => [x - h * SUN.x / SUN.y, 0.009, z - h * SUN.z / SUN.y], a = posts[k] + 0.04, c = b - 0.04;
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute([...at(a, topY), ...at(c, topY), ...at(c, 0.1), ...at(a, 0.1)], 3));
      geo.setIndex([0, 1, 2, 0, 2, 3]);
      put(sunPatches, geo, warm);
    });
    patch([ROOM.x0, -0.9, 1.3, ROOM.x1], ROOM.z0); patch([LOBBY.x0, -8.65, -6.8, -4.95, LOBBY.x1], LOBBY.z0);
    root.object3D.add(sunPatches);

    // The room's name: on the display, and on the glass for people in the hallway.
    titles = [text('2.535 1.4 -0.6', -90, { width: 1, wrapCount: 16 }), text(`-0.1 1.62 ${ROOM.z1 + 0.012}`, 0, { width: 0.95, wrapCount: 18, side: 'double', opacity: 0.85 })];
    setQuality(L.quality);
  }
  let titles = [];

  // Called by visuals.js when someone switches between Detailed and Fast graphics.
  function setQuality(q) {
    if (!mirror) return;
    const detailed = q !== 'fast';
    mirror.visible = detailed;
    sunPatches.visible = !detailed;
    sunBoost.value = detailed ? 4 : 1;
    polished.forEach((m) => { m.transparent = detailed; m.needsUpdate = true; });
  }

  // Soft sky: deeper blue overhead fading into the hazy horizon (matches the fog colour).
  function paintSky(sky) {
    const mesh = sky && sky.getObject3D('mesh');
    if (!mesh) return;
    const cv = document.createElement('canvas');
    cv.width = 4; cv.height = 512;
    const g = cv.getContext('2d');
    const grad = g.createLinearGradient(0, 0, 0, 512);
    grad.addColorStop(0, '#79b5e5');
    grad.addColorStop(0.32, '#a9d6f6');
    grad.addColorStop(0.5, '#e3eef6');
    grad.addColorStop(1, '#e3eef6');
    g.fillStyle = grad; g.fillRect(0, 0, 4, 512);
    const tex = new THREE.CanvasTexture(cv);
    tex.colorSpace = THREE.SRGBColorSpace;
    mesh.material.map = tex;
    mesh.material.color.set('#ffffff');
    mesh.material.toneMapped = false;
    mesh.material.needsUpdate = true;
  }

  function setTitle(text) {
    titles.forEach((t) => t.setAttribute('text', 'value', text.toUpperCase().slice(0, 40)));
  }

  // Where people arrive: inside the room by the hallway, facing the table and the window.
  // Slightly random, so people who join together don't stand inside each other.
  function spawn() {
    return { x: +(Math.random() * 2.9 - 1).toFixed(2), z: +(1.5 + Math.random() * 0.8).toFixed(2) };
  }

  // The view behind the start screen: from the lobby toward the room.
  const preview = { x: -8.3, z: 5.1, turn: -47 };

  // Can someone stand at (x, z)? The room, the lobby and the hallway; not outside.
  function canStand(x, z) {
    return [ROOM, LOBBY, HALLWAY].some((r) => x > r.x0 && x < r.x1 && z > r.z0 && z < r.z1);
  }

  window.AppLevel = { build, paintSky, setTitle, setQuality, spawn, preview, canStand, solids };
})();
