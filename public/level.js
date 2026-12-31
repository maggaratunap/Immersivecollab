/* The level: a 48 x 48 m hall with 15 empty booths, built from simple shapes and generated
   textures (visuals.js). Everything about the place is in this file, so another level can
   replace it as long as it offers the same functions at the bottom of the file. */
(function () {
  'use strict';
  const THREE = AFRAME.THREE;
  const FONT = '/fonts/Roboto-msdf.json';

  function el(tag, attrs, parent) {
    const e = document.createElement(tag);
    for (const k in (attrs || {})) {
      if (k === 'class') e.className = attrs[k];
      else e.setAttribute(k, attrs[k]);
    }
    if (parent) parent.appendChild(e);
    return e;
  }

  // Sealed concrete floor, translucent wall panels on the left, concrete block walls, a maroon
  // steel frame and roof, blue ducts, a long window on the back wall and a garage door on the front.
  // Booths: 5 along the left wall (1-5, front to back), 5 along the back wall (6-10, left to right)
  // and 5 along the right wall (11-15, back to front), in the bays between the wall columns (8 m
  // apart). The middle of the hall is left open.
  const HALL = { half: 24, wallH: 12 };
  const C3D = { graphite: '#262b33', blueprint: '#2f6fc4' };
  const BOOTH_W = 7.2, BOOTH_D = 4.25, BOOTH_H = 3.4, SIDE_H = 2.8, PLINTH = { r: 1.2, h: 0.45, x: 2.15, z: 2.75 };
  const BOOTHS = [];
  [16, 8, 0, -8, -16].forEach((z) => BOOTHS.push({ n: BOOTHS.length + 1, x: -HALL.half + 0.12, z, ry: 90 }));
  [-16, -8, 0, 8, 16].forEach((x) => BOOTHS.push({ n: BOOTHS.length + 1, x, z: -HALL.half + 0.12, ry: 0 }));
  [-16, -8, 0, 8, 16].forEach((z) => BOOTHS.push({ n: BOOTHS.length + 1, x: HALL.half - 0.12, z, ry: -90 }));

  // root: the empty entity to build in. onWalk: called when someone clicks a surface you can walk on.
  function build(root, onWalk) {
    const L = window.AppLook;
    const H = HALL.half, WH = HALL.wallH;
    // Decoration is plain three.js (fast); only surfaces you can click are A-Frame entities.
    const deco = new THREE.Group();
    root.object3D.add(deco);
    const boxGeo = new THREE.BoxGeometry(1, 1, 1);
    const planeGeo = new THREE.PlaneGeometry(1, 1);
    const add = (geo, mat, pos, scale, rot, cast, receive, parent) => {
      const m = new THREE.Mesh(geo, mat);
      m.position.set(pos[0], pos[1], pos[2]);
      if (scale) m.scale.set(scale[0], scale[1], scale[2]);
      if (rot) m.rotation.set(rot[0], rot[1], rot[2]);
      m.castShadow = !!cast; m.receiveShadow = !!receive;
      (parent || deco).add(m);
      return m;
    };
    const floorDecal = (canvasEl, x, z, w, d, rotY, opacity, y, parent) =>
      add(planeGeo, L.decal(canvasEl, opacity), [x, y || 0.012, z], [w, d, 1], [-Math.PI / 2, 0, rotY || 0], false, false, parent);
    // A surface the pointer can hit: an A-Frame entity holding our own textured mesh.
    // Using a plain entity keeps A-Frame from replacing the material.
    const surface = (parent, pos, w, h, d, mat, cls, cast, geo, rotY) => {
      const e = el('a-entity', { position: pos }, parent);
      if (rotY) e.setAttribute('rotation', `0 ${rotY} 0`);
      if (cls) e.className = cls;
      const mesh = new THREE.Mesh(geo || boxGeo, mat);
      if (!geo) mesh.scale.set(w, h, d);
      mesh.castShadow = !!cast; mesh.receiveShadow = true;
      e.setObject3D('mesh', mesh);
      return e;
    };
    const txt = (parent, pos, value, width, color, wrap, rotY) => {
      const t = el('a-entity', { position: pos }, parent);
      if (rotY) t.setAttribute('rotation', `0 ${rotY} 0`);
      t.setAttribute('text', { value, align: 'center', color: color || '#ffffff', width, wrapCount: wrap || 24, font: FONT });
      return t;
    };

    // materials
    const M = {
      graphite: L.std({ color: C3D.graphite, roughness: 0.45, metalness: 0.1 }),
      steel: L.std({ color: '#9aa2ab', roughness: 0.32, metalness: 0.85 }),
      oak: L.std({ map: L.tex(L.T.oak(), BOOTH_W / 2.2, BOOTH_D / 2.2), roughness: 0.48 }),
      boothWall: L.std({ map: L.tex(L.T.boothWall()), emissiveMap: L.tex(L.T.boothGlow()), emissive: new THREE.Color('#fff6e8'), emissiveIntensity: 0.62, roughness: 0.9 }),
      side: L.std({ color: '#f1f2f1', roughness: 0.85, emissive: new THREE.Color('#eceeed'), emissiveIntensity: 0.3 }),
      blue: new THREE.MeshBasicMaterial({ color: C3D.blueprint, toneMapped: false }),
      led: new THREE.MeshBasicMaterial({ color: '#ffffff', toneMapped: false }),
      white: L.std({ color: '#f7f7f6', roughness: 0.22, metalness: 0 })
    };

    // ---- the hall ----
    // Kept deliberately light for standalone headsets: about a dozen materials, a few hundred
    // simple boxes, no see-through (alpha-tested) surfaces and no thin lattice members.
    // Plane whose texture tiles every tw x th metres (so one material serves every wall).
    const tiledGeo = (w, h, tw, th, u0, v0) => {
      const g = new THREE.PlaneGeometry(w, h);
      const uv = g.attributes.uv;
      for (let i = 0; i < uv.count; i++) uv.setXY(i, (u0 || 0) + uv.getX(i) * w / tw, (v0 || 0) + uv.getY(i) * h / th);
      return g;
    };
    // A straight member from point a to point b (square section t, no end faces).
    const X_AXIS = new THREE.Vector3(1, 0, 0);
    const barGeo = new THREE.BufferGeometry();
    for (const k of ['position', 'normal', 'uv']) barGeo.setAttribute(k, boxGeo.attributes[k]);
    barGeo.setIndex(new THREE.BufferAttribute(boxGeo.index.array.slice(12), 1));
    const bar = (mat, a, b, t, parent) => {
      const A = new THREE.Vector3(a[0], a[1], a[2]), B = new THREE.Vector3(b[0], b[1], b[2]);
      const d = B.clone().sub(A);
      const m = new THREE.Mesh(barGeo, mat);
      m.position.copy(A).add(B).multiplyScalar(0.5);
      m.scale.set(d.length(), t, t);
      m.quaternion.setFromUnitVectors(X_AXIS, d.normalize());
      (parent || deco).add(m);
      return m;
    };
    const K = {
      floor: L.std({ map: L.tex(L.T.shopConcrete()), roughness: 0.38, metalness: 0 }),
      // matte block walls: diffuse-only lighting is cheaper and looks the same
      cmu: new THREE.MeshLambertMaterial({ map: L.tex(L.T.cmu()), emissive: new THREE.Color('#e9e8e3'), emissiveIntensity: 0.24, side: THREE.DoubleSide }),
      // daylight glowing through the panels, and the roof deck high overhead: flat-lit
      poly: new THREE.MeshBasicMaterial({ map: L.tex(L.T.polycarb()), color: '#f4f6f7', side: THREE.DoubleSide }),
      deck: new THREE.MeshBasicMaterial({ map: L.tex(L.T.deck()), color: '#c9cdd1', side: THREE.DoubleSide }),
      frame: new THREE.MeshLambertMaterial({ color: '#7f2f28' }),
      duct: new THREE.MeshLambertMaterial({ map: L.tex(L.T.duct()) }),
      navy: new THREE.MeshLambertMaterial({ color: '#2a3245' }),
      lab: new THREE.MeshBasicMaterial({ map: L.tex(L.T.labWindow()), color: '#e4e4e4', toneMapped: false }),
      door: new THREE.MeshLambertMaterial({ map: L.tex(L.T.garageDoor()), emissive: new THREE.Color('#ffffff'), emissiveIntensity: 0.12, side: THREE.DoubleSide })
    };

    // sealed concrete floor (6 m pours)
    add(tiledGeo(2 * H, 2 * H, 6, 6), K.floor, [0, 0.004, 0], null, [-Math.PI / 2, 0, 0], false, true);

    // Each wall is built in its own frame: local x runs along the wall, local +z points into the hall.
    const wallFrame = (x, z, rotY) => { const g = new THREE.Group(); g.position.set(x, 0, z); g.rotation.y = rotY; deco.add(g); return g; };
    const WL = wallFrame(-H, 0, Math.PI / 2), WR = wallFrame(H, 0, -Math.PI / 2), WB = wallFrame(0, -H, 0), WF = wallFrame(0, H, Math.PI);
    const skin = (g, mat, x0, x1, y0, y1, tw, th) =>
      add(tiledGeo(x1 - x0, y1 - y0, tw, th, x0 / tw, y0 / th), mat, [(x0 + x1) / 2, (y0 + y1) / 2, 0], null, null, false, true, g);
    const DW = 10, DH = 7.6; // garage door
    skin(WL, K.cmu, -H, H, 0, 1.2, 3.2, 3.2);            // block base, translucent panels above
    skin(WL, K.poly, -H, H, 1.2, WH, 2.4, 2.4);
    skin(WR, K.cmu, -H, H, 0, WH, 3.2, 3.2);             // block wall
    skin(WB, K.cmu, -H, H, 0, 8.4, 3.2, 3.2);            // block wall with a translucent clerestory
    skin(WB, K.poly, -H, H, 8.4, WH, 2.4, 2.4);
    skin(WF, K.cmu, -H, -DW / 2, 0, 9, 3.2, 3.2);        // garage door wall
    skin(WF, K.cmu, DW / 2, H, 0, 9, 3.2, 3.2);
    skin(WF, K.cmu, -DW / 2, DW / 2, DH, 9, 3.2, 3.2);
    skin(WF, K.poly, -H, H, 9, WH, 2.4, 2.4);
    const ao = L.T.aoStrip();
    floorDecal(ao, 0, -H + 0.65, 2 * H, 1.2, 0);
    floorDecal(ao, -H + 0.65, 0, 2 * H, 1.2, Math.PI / 2);
    floorDecal(ao, H - 0.65, 0, 2 * H, 1.2, -Math.PI / 2);
    floorDecal(ao, 0, H - 0.65, 2 * H, 1.2, Math.PI);

    // roof: corrugated deck, deep girders on the column lines and slim joists between them
    // (solid members, not lattices)
    add(tiledGeo(2 * H, 2 * H, 0.3, 4), K.deck, [0, WH, 0], null, [Math.PI / 2, 0, 0]);
    const GIRDERS = [-20, -12, -4, 4, 12, 20];
    for (const z of GIRDERS) add(boxGeo, K.frame, [0, WH - 0.5, z], [2 * H, 0.9, 0.22]);
    for (let z = -22; z <= 22; z += 2) if (!GIRDERS.includes(z)) add(boxGeo, K.frame, [0, WH - 0.2, z], [2 * H, 0.35, 0.07]);

    // maroon steel frame on the walls: columns, a girt and diagonal bracing
    const COLS = [-20, -12, -4, 4, 12, 20];
    const column = (g, x) => add(boxGeo, K.frame, [x, WH / 2, 0.2], [0.32, WH, 0.32], null, false, false, g);
    for (const g of [WL, WR, WB]) COLS.forEach((x) => column(g, x));
    [-20, -12, 12, 20, -(DW / 2 + 0.2), DW / 2 + 0.2].forEach((x) => column(WF, x));
    const BR0 = 4.4, BR1 = WH - 1.0;
    for (const g of [WL, WR, WB]) add(boxGeo, K.frame, [0, BR0, 0.24], [2 * H, 0.2, 0.14], null, false, false, g);
    const xBay = (g, x0, x1, y0, y1) => { bar(K.frame, [x0, y0, 0.24], [x1, y1, 0.24], 0.13, g); bar(K.frame, [x0, y1, 0.24], [x1, y0, 0.24], 0.13, g); };
    for (const [a, b] of [[-20, -12], [-4, 4], [12, 20]]) xBay(WL, a, b, BR0, BR1);
    [[-20, -12], [-4, 4], [12, 20]].forEach(([a, b], i) => bar(K.frame, [a, i % 2 ? BR1 : BR0, 0.24], [b, i % 2 ? BR0 : BR1, 0.24], 0.13, WR));
    xBay(WF, -20, -12, 3.2, 8.9); xBay(WF, 12, 20, 3.2, 8.9);

    // blue spiral ducts along both sides
    const ductGeo = (len) => {
      const g = new THREE.CylinderGeometry(0.5, 0.5, len, 12, 1, true);
      const uv = g.attributes.uv;
      for (let i = 0; i < uv.count; i++) uv.setY(i, uv.getY(i) * len / 1.2);
      return g;
    };
    for (const x of [-17.5, 17.5]) add(ductGeo(47.6), K.duct, [x, 9.5, 0], null, [Math.PI / 2, 0, 0]);

    // high-bay lights, one every 8 m
    const lampDome = new THREE.CylinderGeometry(0.16, 0.3, 0.24, 12, 1, true);
    const lampFace = new THREE.CircleGeometry(0.29, 12);
    for (let x = -16; x <= 16; x += 8) for (let z = -16; z <= 16; z += 8) {
      add(lampDome, M.steel, [x, 9.3, z]);
      add(lampFace, M.led, [x, 9.19, z], null, [Math.PI / 2, 0, 0]);
      add(boxGeo, M.graphite, [x, (9.42 + WH - 0.4) / 2, z], [0.015, WH - 0.4 - 9.42, 0.015]);
    }

    // back wall: a mezzanine room looks out over the hall through a long window
    // (layers sit several centimetres apart so they never flicker against each other at a distance)
    add(boxGeo, K.navy, [5, 7.3, 0.35], [12.4, 4.6, 0.7], null, false, true, WB);
    add(planeGeo, K.lab, [5, 7.35, 0.76], [10.4, 2.6, 1], null, false, false, WB);
    for (let k = 0; k <= 4; k++) add(boxGeo, M.graphite, [-0.2 + k * 2.6, 7.35, 0.8], [0.06, 2.66, 0.05], null, false, false, WB);
    add(boxGeo, M.graphite, [5, 8.68, 0.8], [10.5, 0.06, 0.05], null, false, false, WB);
    add(boxGeo, M.graphite, [5, 6.02, 0.8], [10.5, 0.06, 0.05], null, false, false, WB);
    // room name on the panel under the window
    const title = el('a-entity', { id: 'roomTitle3d', position: `5 5.45 ${-H + 0.72}` }, root);
    title.setAttribute('text', { value: '', align: 'center', color: '#ffffff', width: 9, wrapCount: 34, font: FONT });

    // front wall: large sectional garage door under a steel header
    add(planeGeo, K.door, [0, DH / 2, 0.05], [DW, DH, 1], null, false, true, WF);
    add(boxGeo, K.frame, [0, DH + 0.2, 0.22], [DW + 0.7, 0.4, 0.32], null, false, false, WF);

    // booths: oak floor, lit back wall, side panels, sign, three track lights and a plinth
    const trackHeads = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.05, 0.065, 0.16, 12), M.graphite, BOOTHS.length * 3);
    const tmp = new THREE.Object3D();
    const plinthGeo = new THREE.CylinderGeometry(PLINTH.r, PLINTH.r, PLINTH.h, 40);
    const ringGeo = new THREE.TorusGeometry(PLINTH.r, 0.016, 4, 48);
    const aoM = L.decal(ao, 0.9);
    // Side walls of every booth: one merged mesh (one draw call).
    const sideGroup = new THREE.Group();
    BOOTHS.forEach((b, i) => {
      const g = el('a-entity', { position: `${b.x} 0 ${b.z}`, rotation: `0 ${b.ry} 0`, class: 'booth' }, root);
      const gd = new THREE.Group();
      gd.position.set(b.x, 0, b.z); gd.rotation.y = THREE.MathUtils.degToRad(b.ry);
      deco.add(gd);
      const put = (geo, mat, pos, scale, rot, cast, receive) => add(geo, mat, pos, scale, rot, cast, receive, gd);
      surface(g, `0 ${BOOTH_H / 2} 0.05`, BOOTH_W, BOOTH_H, 0.1, M.boothWall, 'clickable', true);
      put(boxGeo, M.graphite, [0, BOOTH_H + 0.32, 0.1], [BOOTH_W + 0.2, 0.5, 0.18], null, true);
      put(boxGeo, M.blue, [0, BOOTH_H + 0.06, 0.2], [BOOTH_W + 0.2, 0.035, 0.012]);
      txt(g, `0 ${BOOTH_H + 0.32} 0.2`, `BOOTH ${b.n}`, BOOTH_W - 0.6, '#ffffff', 30);
      const gs = new THREE.Group();
      gs.position.copy(gd.position); gs.rotation.copy(gd.rotation);
      sideGroup.add(gs);
      for (const sx of [-BOOTH_W / 2, BOOTH_W / 2]) add(boxGeo, M.side, [sx, SIDE_H / 2, BOOTH_D / 2], [0.06, SIDE_H, BOOTH_D], null, true, true, gs);
      put(planeGeo, M.oak, [0, 0.01, BOOTH_D / 2], [BOOTH_W - 0.05, BOOTH_D, 1], [-Math.PI / 2, 0, 0], false, true);
      put(planeGeo, aoM, [0, 0.014, 0.4], [BOOTH_W - 0.1, 0.6, 1], [-Math.PI / 2, 0, 0]);
      // plinth (you can step onto it)
      const pl = surface(g, `${PLINTH.x} ${PLINTH.h / 2} ${PLINTH.z}`, 0, 0, 0, M.white, 'clickable floor', true, plinthGeo);
      pl.addEventListener('click', onWalk);
      put(ringGeo, M.blue, [PLINTH.x, PLINTH.h, PLINTH.z], null, [Math.PI / 2, 0, 0]);
      floorDecal(L.T.contact(), PLINTH.x, PLINTH.z, 3.4, 3.4, 0, 0.6, 0.013, gd);
      [-2.4, 0, 2.4].forEach((tx, k) => {
        tmp.position.set(tx, BOOTH_H, 0.38); tmp.rotation.set(-0.5, 0, 0); tmp.updateMatrix();
        const m4 = new THREE.Matrix4().multiplyMatrices(new THREE.Matrix4().compose(gd.position, gd.quaternion, new THREE.Vector3(1, 1, 1)), tmp.matrix);
        trackHeads.setMatrixAt(i * 3 + k, m4);
      });
    });
    trackHeads.instanceMatrix.needsUpdate = true;
    deco.add(trackHeads);
    L.mergeStatic(deco);
    L.mergeStatic(sideGroup);
    const sides = el('a-entity', { class: 'clickable' }, root);
    sides.setObject3D('mesh', sideGroup); // after merging, so every mesh knows its entity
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

  // The room's name, on the panel under the back window.
  function setTitle(text) {
    const t = document.querySelector('#roomTitle3d');
    if (t) t.setAttribute('text', 'value', text.toUpperCase().slice(0, 34));
  }

  // Where people arrive: by the garage door, facing in. Slightly random, so people who join
  // together don't stand inside each other.
  function spawn() {
    return { x: +(Math.random() * 2.4 - 1.2).toFixed(2), z: +(20.4 + Math.random() * 1.4).toFixed(2) };
  }

  window.AppLevel = { build, paintSky, setTitle, spawn };
})();
