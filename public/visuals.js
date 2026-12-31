/* Visuals: lighting, reflections, shadows and the generated textures for the level.
   Everything is made in the browser (no image downloads) and tuned to stay smooth on phones
   and standalone headsets:
   - image-based lighting from a small generated environment (reflections on polished surfaces)
   - one sun shadow that is only re-rendered when something changes
   "Fast" graphics turns shadows and reflections off for older phones and headsets. */
(function () {
  'use strict';
  const THREE = AFRAME.THREE;

  // ---------- quality ----------
  const params = new URLSearchParams(location.search);
  const store = {
    get(k) { try { return localStorage.getItem(k); } catch (e) { return null; } },
    set(k, v) { try { localStorage.setItem(k, v); } catch (e) { /* private mode */ } }
  };
  // Standalone headsets (Quest) start in Fast; anyone can switch to Detailed in the room menu.
  let quality = params.get('quality') || store.get('collab.gfx') || (AFRAME.utils.device.isMobileVR() ? 'fast' : 'detailed');
  if (quality !== 'fast') quality = 'detailed';
  const isMobile = AFRAME.utils.device.isMobile() || AFRAME.utils.device.isMobileVR();

  // ---------- small helpers ----------
  function rng(seed) { // mulberry32: same textures for everyone
    return function () {
      seed |= 0; seed = (seed + 0x6D2B79F5) | 0;
      let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  function canvas(w, h) { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; }
  function grain(g, w, h, amount, rand) {
    const d = g.getImageData(0, 0, w, h); const a = d.data;
    for (let i = 0; i < a.length; i += 4) { const n = (rand() - 0.5) * amount; a[i] += n; a[i + 1] += n; a[i + 2] += n; }
    g.putImageData(d, 0, 0);
  }
  // draw a soft blob that wraps around the edges, so textures tile seamlessly
  function blob(g, S, x, y, r, rgb, alpha) {
    for (const dx of [-S, 0, S]) for (const dy of [-S, 0, S]) {
      const cx = x + dx, cy = y + dy;
      if (cx + r < 0 || cx - r > S || cy + r < 0 || cy - r > S) continue;
      const gr = g.createRadialGradient(cx, cy, 0, cx, cy, r);
      gr.addColorStop(0, `rgba(${rgb},${alpha})`); gr.addColorStop(1, `rgba(${rgb},0)`);
      g.fillStyle = gr; g.fillRect(cx - r, cy - r, r * 2, r * 2);
    }
  }
  function tex(c, repeatX, repeatY, srgb) {
    const t = new THREE.CanvasTexture(c);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.repeat.set(repeatX || 1, repeatY || 1);
    if (srgb !== false) t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = isMobile ? 2 : 4;
    return t;
  }

  // ---------- procedural textures (cached) ----------
  const cache = {};
  const T = {
    // Carpet planks: charcoal with fine uneven streaks along the texture's u axis (2 m per tile)
    carpet() {
      if (cache.carpet) return cache.carpet;
      const S = 1024, c = canvas(S, S), g = c.getContext('2d'), r = rng(11);
      g.fillStyle = '#4b4846'; g.fillRect(0, 0, S, S);
      const rows = 8, h = S / rows; // planks 25 cm x 1 m, each row shifted
      for (let k = 0; k < rows; k++) for (let n = -1; n < 2; n++) {
        const x = n * S / 2 + (k % 2) * S / 4, tone = r() * 0.12;
        g.fillStyle = r() > 0.5 ? `rgba(20,18,18,${tone})` : `rgba(150,144,138,${tone})`;
        g.fillRect(x, k * h, S / 2, h);
      }
      for (let k = 0; k < 5200; k++) {
        const y = r() * S, x = r() * S, len = 20 + r() * r() * 420, v = r();
        g.fillStyle = v > 0.52 ? `rgba(168,160,152,${0.05 + r() * 0.17})` : `rgba(14,13,14,${0.08 + r() * 0.24})`;
        for (const dx of [0, -S]) g.fillRect(x + dx, y, len, 1 + r() * 1.6);
      }
      grain(g, S, S, 22, r);
      return (cache.carpet = c);
    },
    // Polished terrazzo: small stone chips in a warm grey or a near-black binder (1.5 m per tile)
    terrazzo(dark) {
      const key = dark ? 'terrazzoDark' : 'terrazzo';
      if (cache[key]) return cache[key];
      const S = 1024, c = canvas(S, S), g = c.getContext('2d'), r = rng(dark ? 71 : 29);
      g.fillStyle = dark ? '#1d1d20' : '#5f594f'; g.fillRect(0, 0, S, S);
      for (let k = 0; k < 40; k++) blob(g, S, r() * S, r() * S, 60 + r() * 160, dark ? '40,40,46' : r() > 0.5 ? '122,112,98' : '70,64,56', 0.1);
      const chips = dark ? ['#3a3a40', '#55555b', '#8d8b88', '#2a2a30', '#c9c5bd'] : ['#8d8373', '#776d5e', '#4a443c', '#37322c', '#b5aa98', '#d8d1c2'];
      for (let k = 0; k < (dark ? 5200 : 9000); k++) {
        const pick = r(); // the lightest chips are the rarest
        const col = chips[Math.min(chips.length - 1, Math.floor(Math.pow(pick, 1.5) * chips.length))];
        const x = r() * S, y = r() * S, q = 1 + r() * r() * 5.5, a = r() * 6.28;
        g.fillStyle = col; g.globalAlpha = 0.45 + r() * 0.5;
        g.beginPath();
        for (let n = 0; n < 5; n++) { const an = a + n * 1.257, d = q * (0.6 + r() * 0.6); g[n ? 'lineTo' : 'moveTo'](x + Math.cos(an) * d, y + Math.sin(an) * d); }
        g.fill();
      }
      g.globalAlpha = 1;
      return (cache[key] = c);
    },
    // Ceiling panels with thin shadow lines between them (one 1.5 m x 0.75 m panel per tile)
    ceiling() {
      if (cache.ceiling) return cache.ceiling;
      const c = canvas(512, 256), g = c.getContext('2d'), r = rng(5);
      g.fillStyle = '#e9e7e1'; g.fillRect(0, 0, 512, 256);
      grain(g, 512, 256, 9, r);
      g.fillStyle = '#8d8b86'; g.fillRect(0, 0, 512, 3); g.fillRect(0, 0, 3, 256);
      g.fillStyle = 'rgba(255,255,255,0.7)'; g.fillRect(0, 3, 512, 2); g.fillRect(3, 0, 2, 256);
      return (cache.ceiling = c);
    },
    // Outdoor concrete paving, one 1.8 m slab per tile
    paving() {
      if (cache.paving) return cache.paving;
      const S = 512, c = canvas(S, S), g = c.getContext('2d'), r = rng(83);
      g.fillStyle = '#d3c6b4'; g.fillRect(0, 0, S, S);
      for (let k = 0; k < 60; k++) blob(g, S, r() * S, r() * S, 30 + r() * 110, r() > 0.5 ? '236,226,210' : '176,162,142', 0.12);
      grain(g, S, S, 16, r);
      g.fillStyle = '#97897a'; g.fillRect(0, 0, S, 4); g.fillRect(0, 0, 4, S);
      return (cache.paving = c);
    },
    grass() {
      if (cache.grass) return cache.grass;
      const S = 512, c = canvas(S, S), g = c.getContext('2d'), r = rng(41);
      g.fillStyle = '#85a04a'; g.fillRect(0, 0, S, S);
      for (let k = 0; k < 90; k++) blob(g, S, r() * S, r() * S, 20 + r() * 80, r() > 0.5 ? '160,178,92' : '96,120,52', 0.16);
      grain(g, S, S, 34, r);
      return (cache.grass = c);
    },
    // A plain office facade: two strips of windows (12 m x 8 m per tile)
    facade() {
      if (cache.facade) return cache.facade;
      const c = canvas(768, 512), g = c.getContext('2d'), r = rng(19);
      g.fillStyle = '#a3a6ab'; g.fillRect(0, 0, 768, 512);
      grain(g, 768, 512, 8, r);
      for (const y of [70, 326]) {
        g.fillStyle = '#7d8187'; g.fillRect(0, y - 8, 768, 122);
        for (let k = 0; k < 8; k++) {
          const gr = g.createLinearGradient(0, y, 0, y + 106);
          gr.addColorStop(0, '#8fb0cf'); gr.addColorStop(1, r() > 0.5 ? '#4d6075' : '#3e4c5c');
          g.fillStyle = gr; g.fillRect(k * 96 + 5, y, 86, 106);
        }
      }
      return (cache.facade = c);
    },
    // soft shading along the foot of a wall
    aoStrip() {
      if (cache.aoStrip) return cache.aoStrip;
      const c = canvas(8, 128), g = c.getContext('2d');
      const gr = g.createLinearGradient(0, 0, 0, 128);
      gr.addColorStop(0, 'rgba(12,13,17,0.5)'); gr.addColorStop(0.35, 'rgba(12,13,17,0.18)'); gr.addColorStop(1, 'rgba(12,13,17,0)');
      g.fillStyle = gr; g.fillRect(0, 0, 8, 128);
      return (cache.aoStrip = c);
    },
    // round soft shadow under furniture
    contact() {
      if (cache.contact) return cache.contact;
      const S = 128, c = canvas(S, S), g = c.getContext('2d');
      const gr = g.createRadialGradient(S / 2, S / 2, 0, S / 2, S / 2, S / 2);
      gr.addColorStop(0, 'rgba(8,8,11,0.6)'); gr.addColorStop(0.5, 'rgba(8,8,11,0.3)'); gr.addColorStop(1, 'rgba(8,8,11,0)');
      g.fillStyle = gr; g.fillRect(0, 0, S, S);
      return (cache.contact = c);
    }
  };

  // ---------- materials ----------
  function std(opts) { return new THREE.MeshStandardMaterial(opts); }
  const decalCache = new Map();
  function decal(canvasEl, opacity) {
    const key = canvasEl.width + 'x' + canvasEl.height + ':' + (canvasEl.__id || (canvasEl.__id = Math.random().toString(36).slice(2))) + ':' + opacity;
    if (decalCache.has(key)) return decalCache.get(key);
    const m = new THREE.MeshBasicMaterial({
      map: tex(canvasEl), transparent: true, depthWrite: false, toneMapped: false, opacity: opacity == null ? 1 : opacity,
      polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2
    });
    decalCache.set(key, m);
    return m;
  }

  // Merge every static mesh under a group into one mesh per material, so the whole level
  // draws in a dozen calls instead of a hundred or more (matters most on standalone headsets).
  function mergeStatic(group) {
    group.updateMatrixWorld(true);
    const inv = new THREE.Matrix4().copy(group.matrixWorld).invert();
    const buckets = new Map();
    const parts = [];
    group.traverse((o) => { if (o.isMesh && !o.isInstancedMesh && o.geometry && o.geometry.attributes.position) parts.push(o); });
    for (const o of parts) {
      const key = o.material.uuid + '|' + (o.castShadow ? 1 : 0) + (o.receiveShadow ? 1 : 0);
      if (!buckets.has(key)) buckets.set(key, { mat: o.material, cast: o.castShadow, receive: o.receiveShadow, list: [] });
      buckets.get(key).list.push({ g: o.geometry, m: new THREE.Matrix4().multiplyMatrices(inv, o.matrixWorld) });
      o.parent.remove(o);
    }
    const v = new THREE.Vector3(), n = new THREE.Vector3(), nm = new THREE.Matrix3();
    for (const b of buckets.values()) {
      let verts = 0, idx = 0;
      for (const p of b.list) { verts += p.g.attributes.position.count; idx += p.g.index ? p.g.index.count : p.g.attributes.position.count; }
      const pos = new Float32Array(verts * 3), nor = new Float32Array(verts * 3), uv = new Float32Array(verts * 2);
      const index = verts > 65535 ? new Uint32Array(idx) : new Uint16Array(idx);
      let vo = 0, io = 0;
      for (const p of b.list) {
        const P = p.g.attributes.position, N = p.g.attributes.normal, U = p.g.attributes.uv;
        nm.getNormalMatrix(p.m);
        for (let i = 0; i < P.count; i++) {
          v.fromBufferAttribute(P, i).applyMatrix4(p.m); pos.set([v.x, v.y, v.z], (vo + i) * 3);
          if (N) { n.fromBufferAttribute(N, i).applyMatrix3(nm).normalize(); nor.set([n.x, n.y, n.z], (vo + i) * 3); }
          if (U) uv.set([U.getX(i), U.getY(i)], (vo + i) * 2);
        }
        if (p.g.index) { const a = p.g.index.array; for (let i = 0; i < a.length; i++) index[io++] = a[i] + vo; }
        else for (let i = 0; i < P.count; i++) index[io++] = vo + i;
        vo += P.count;
      }
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
      geo.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
      geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
      geo.setIndex(new THREE.BufferAttribute(index, 1));
      geo.computeBoundingSphere();
      const mesh = new THREE.Mesh(geo, b.mat);
      mesh.castShadow = b.cast; mesh.receiveShadow = b.receive;
      if (b.mat.transparent) mesh.renderOrder = 1;
      group.add(mesh);
    }
    // drop the now-empty helper groups
    [...group.children].forEach((c) => { if (c.isGroup && c.children.length === 0) group.remove(c); });
    refreshShadows();
  }

  // ---------- environment lighting ----------
  // What shiny surfaces reflect: a room with a bright window wall on one side (-z), a light
  // ceiling with two light strips, pale walls and a dark floor.
  function buildEnvironment(renderer) {
    const env = new THREE.Scene();
    const box = new THREE.BoxGeometry(1, 1, 1);
    const room = new THREE.Mesh(box, new THREE.MeshBasicMaterial({ color: new THREE.Color('#8f8d89'), side: THREE.BackSide }));
    room.scale.set(16, 6, 16); room.position.y = 3; env.add(room);
    const glow = (hex, k) => new THREE.MeshBasicMaterial({ color: new THREE.Color(hex).multiplyScalar(k) });
    const panel = (mat, x, y, z, sx, sy, sz) => { const m = new THREE.Mesh(box, mat); m.position.set(x, y, z); m.scale.set(sx, sy, sz); env.add(m); };
    panel(glow('#cfe2f7', 4.2), 0, 3.9, -7.9, 15, 2.8, 0.1);  // sky through the window wall
    panel(glow('#e9dcc6', 2.4), 0, 1.6, -7.9, 15, 1.6, 0.1);  // sunlit paving
    panel(glow('#d3e2f0', 1.6), -7.9, 3, -2, 0.1, 3.6, 10);   // lobby glass
    panel(glow('#f1efe9', 0.9), 0, 5.95, 0, 15, 0.1, 15);     // ceiling
    panel(glow('#fff3e2', 7), -3, 5.85, 4, 5, 0.05, 0.3);
    panel(glow('#fff3e2', 7), 4, 5.85, 4, 5, 0.05, 0.3);
    panel(glow('#4a4642', 0.8), 0, 0.05, 0, 15, 0.1, 15);     // floor
    const pm = new THREE.PMREMGenerator(renderer);
    const rt = pm.fromScene(env, 0.035);
    pm.dispose();
    env.traverse((o) => { if (o.material) o.material.dispose(); });
    box.dispose();
    return rt.texture;
  }

  // ---------- setup ----------
  // Fast graphics has no shadows, so there the sun only adds a little shape and level.js draws
  // the patches of sunlight on the floor instead.
  const SUN = { detailed: 7.5, fast: 0.9 }, SKY = { detailed: 1.9, fast: 2.7 };
  let sun = null;
  let sceneEl = null;
  let envTex = null;
  function setup(scene) {
    sceneEl = scene;
    const renderer = scene.renderer;
    renderer.toneMapping = THREE.NeutralToneMapping || THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 0.95;
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, isMobile ? 2 : 1.75));
    try {
      envTex = buildEnvironment(renderer);
      scene.object3D.environment = envTex;
      if ('environmentIntensity' in scene.object3D) scene.object3D.environmentIntensity = 0.5;
    } catch (e) { console.warn('environment lighting unavailable', e); }

    // the sun: low and from outside the window wall, so it falls under the canopy onto the
    // floor near the glass. It casts the only real-time shadows.
    sun = new THREE.DirectionalLight(0xfff1dc, SUN.detailed);
    sun.position.set(9, 12, -22);
    sun.target.position.set(0, 0, 0);
    const sm = isMobile ? 1024 : 2048;
    sun.shadow.mapSize.set(sm, sm);
    Object.assign(sun.shadow.camera, { left: -15, right: 15, top: 13, bottom: -13, near: 2, far: 50 });
    sun.shadow.bias = -0.0006;
    sun.shadow.normalBias = 0.015;
    scene.object3D.add(sun);
    scene.object3D.add(sun.target);
    renderer.shadowMap.type = THREE.PCFShadowMap;
    sun.shadow.radius = 3;
    renderer.shadowMap.autoUpdate = false;
    applyQuality();
  }

  function applyQuality() {
    if (!sceneEl || !sun) return;
    const on = quality === 'detailed';
    const r = sceneEl.renderer;
    r.shadowMap.enabled = on;
    sun.castShadow = on;
    sun.intensity = on ? SUN.detailed : SUN.fast;
    // Fast: no reflections either; brighter sky fill makes up for the missing bounce light
    sceneEl.object3D.environment = on ? envTex : null;
    const hemi = document.querySelector('[light]');
    if (hemi && hemi.getAttribute('light').type === 'hemisphere') hemi.setAttribute('light', 'intensity', on ? SKY.detailed : SKY.fast);
    sceneEl.object3D.traverse((o) => {
      const m = o.material;
      if (!m) return;
      (Array.isArray(m) ? m : [m]).forEach((mm) => { mm.needsUpdate = true; });
    });
    if (window.AppLevel && AppLevel.setQuality) AppLevel.setQuality(quality);
    refreshShadows();
  }

  // The shadow map is only redrawn when something changes (cheap on headsets).
  let shadowTimer = null;
  function refreshShadows() {
    if (!sceneEl || !sceneEl.renderer) return;
    sceneEl.renderer.shadowMap.needsUpdate = true;
    clearTimeout(shadowTimer);
    shadowTimer = setTimeout(() => { if (sceneEl.renderer) sceneEl.renderer.shadowMap.needsUpdate = true; }, 400);
  }

  function setQuality(q) {
    quality = q === 'fast' ? 'fast' : 'detailed';
    store.set('collab.gfx', quality);
    applyQuality();
  }

  window.AppLook = {
    THREE, T, tex, std, decal, mergeStatic, setup, setQuality,
    get quality() { return quality; }, isMobile
  };
})();
