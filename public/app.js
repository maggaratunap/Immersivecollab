/* Client: lobby and rooms, who else is here, moving around, and the on-screen interface. */
(function () {
  'use strict';

  const THREE = AFRAME.THREE;
  const $ = (s) => document.querySelector(s);
  const scene = $('#scene');
  const params = new URLSearchParams(location.search);
  const APP_NAME = $('meta[name="application-name"]').content;
  const FONT = '/fonts/Roboto-msdf.json'; // for text in the 3D view

  // ---------------- small utils ----------------
  const store = {
    get(k) { try { return localStorage.getItem('collab.' + k); } catch (e) { return null; } },
    set(k, v) { try { localStorage.setItem('collab.' + k, v); } catch (e) { /* private mode */ } }
  };
  const randHex = (n) => Array.from(crypto.getRandomValues(new Uint8Array(n)), (b) => b.toString(16).padStart(2, '0')).join('');
  const cleanSlug = (r) => String(r || '').toLowerCase().replace(/[^a-z0-9_-]/g, '').slice(0, 40);
  function el(tag, attrs, parent) {
    const e = document.createElement(tag);
    for (const k in (attrs || {})) {
      if (k === 'class') e.className = attrs[k];
      else e.setAttribute(k, attrs[k]);
    }
    if (parent) parent.appendChild(e);
    return e;
  }
  // The 3D font only has Latin letters: replace characters it cannot draw.
  const font3d = (s) => String(s).normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/[^\x20-\x7E]/g, '?');

  // ---------------- state ----------------
  const device = AFRAME.utils.device;
  const DEVICE = device.isMobileVR() ? 'headset' : device.isMobile() ? 'phone' : 'desktop';
  const TOUCH_UI = DEVICE === 'phone' || (DEVICE !== 'headset' && window.matchMedia && matchMedia('(pointer: coarse)').matches);
  let ROOM = cleanSlug(params.get('room'));
  // There are no accounts: this random key is how the server knows which rooms this browser made.
  let KEY = store.get('key');
  if (!KEY) { KEY = randHex(16); store.set('key', KEY); }

  const config = { shirts: ['#2e86ab'] }; // replaced by the server's list at start
  const me = { id: null, name: '', avatar: null };
  let roomInfo = { slug: ROOM, name: ROOM, desc: '', mine: false };
  const peers = new Map(); // id -> { info, el, avatarKey }
  let ws = null;
  let joined = false;
  let reconnectDelay = 1000;
  const mover = () => $('#rig').components['rig-move'];

  // ---------------- messages ----------------
  let toastTimer;
  function toast(msg, ms = 2600) {
    const t = $('#toast');
    t.textContent = msg;
    t.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => t.classList.remove('show'), ms);
    if (scene.is('vr-mode')) vrToast(msg, ms);
  }
  // In VR the page is not visible, so messages are drawn on a small panel in front of you.
  AFRAME.registerComponent('vr-label', {
    schema: { text: { default: '' }, width: { default: 0.62 }, size: { default: 0.021 } },
    init() {
      this.canvas = document.createElement('canvas');
      this.tex = new THREE.CanvasTexture(this.canvas);
      this.tex.colorSpace = THREE.SRGBColorSpace;
      this.mesh = new THREE.Mesh(new THREE.PlaneGeometry(1, 1),
        new THREE.MeshBasicMaterial({ map: this.tex, transparent: true, toneMapped: false, depthTest: false, depthWrite: false }));
      this.mesh.renderOrder = 999;
      this.el.setObject3D('mesh', this.mesh);
    },
    update() {
      const PX = 1400; // image pixels per metre
      const d = this.data, ctx = this.canvas.getContext('2d');
      const font = `500 ${Math.round(d.size * PX)}px "Archivo", system-ui, sans-serif`;
      const W = Math.round(d.width * PX), pad = 0.016 * PX, lh = d.size * 1.32 * PX;
      ctx.font = font;
      const lines = [];
      let line = '';
      for (const word of d.text.split(/\s+/)) {
        const t = line ? `${line} ${word}` : word;
        if (line && ctx.measureText(t).width > W - pad * 2) { lines.push(line); line = word; } else line = t;
      }
      lines.push(line);
      const H = Math.round(lines.length * lh + pad * 2);
      this.canvas.width = W; this.canvas.height = H; // also clears it
      this.tex.dispose();
      ctx.fillStyle = 'rgba(38, 43, 51, 0.92)';
      ctx.beginPath(); ctx.roundRect(0, 0, W, H, pad); ctx.fill();
      ctx.font = font; ctx.fillStyle = '#ffffff'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      lines.forEach((l, i) => ctx.fillText(l, W / 2, pad + lh * (i + 0.5)));
      this.tex.needsUpdate = true;
      this.mesh.scale.set(d.width, H / PX, 1);
    }
  });
  let vrToastTimer;
  function vrToast(msg, ms = 2200) {
    const t = $('#vrToast');
    t.setAttribute('vr-label', 'text', msg);
    t.setAttribute('visible', true);
    clearTimeout(vrToastTimer);
    vrToastTimer = setTimeout(() => t.setAttribute('visible', false), ms);
  }

  // ---------------- lobby and rooms ----------------
  let roomList = [];
  let selectedRoom = null; // { slug, name, desc, unlisted, online }

  function renderRoomList() {
    const box = $('#roomList');
    box.innerHTML = '';
    const list = [...roomList];
    if (selectedRoom && !list.some((r) => r.slug === selectedRoom.slug)) list.unshift(selectedRoom);
    if (!list.length) el('p', { class: 'fine' }, box).textContent = 'No rooms yet. Create one.';
    for (const r of list) {
      const b = el('button', { type: 'button', class: 'room-row', role: 'option', 'aria-selected': String(!!selectedRoom && selectedRoom.slug === r.slug) }, box);
      el('b', {}, b).textContent = r.name;
      if (r.desc) el('span', { class: 'desc' }, b).textContent = r.desc;
      el('span', { class: 'meta' }, b).textContent = (r.online ? `${r.online} here now` : 'nobody here') + (r.unlisted ? ' · unlisted' : '');
      b.addEventListener('click', () => { selectedRoom = r; renderRoomList(); });
    }
    $('#joinBtn').disabled = !selectedRoom;
  }

  async function loadRooms() {
    try {
      const r = await fetch('/api/rooms', { cache: 'no-store' });
      roomList = (await r.json()).rooms || [];
    } catch (e) { roomList = []; }
    if (ROOM && (!selectedRoom || selectedRoom.slug !== ROOM)) {
      selectedRoom = roomList.find((r) => r.slug === ROOM) || null;
      if (!selectedRoom) {
        try {
          const r = await fetch(`/api/rooms/${encodeURIComponent(ROOM)}`, { cache: 'no-store' });
          if (r.ok) selectedRoom = (await r.json()).room;
        } catch (e) { /* ignore */ }
      }
      if (!selectedRoom) selectedRoom = { slug: ROOM, name: ROOM, desc: 'New room (will be created when you join)', unlisted: true, online: 0 };
    }
    if (!selectedRoom) selectedRoom = roomList.find((r) => r.slug === 'main') || roomList[0] || null;
    renderRoomList();
  }

  function initLobby() {
    $('#nameInput').value = store.get('name') || '';
    let saved = null;
    try { saved = JSON.parse(store.get('avatar') || 'null'); } catch (e) { /* ignore */ }
    me.avatar = cleanAvatar(saved);
    AppAvatar.svg($('#lobbyAvatar'), me.avatar);
    $('#customizeBtn').addEventListener('click', openAvatarEditor);

    $('#newRoomBtn').addEventListener('click', () => { $('#createRoom').hidden = false; $('#roomName').focus(); });
    $('#cancelRoom').addEventListener('click', () => { $('#createRoom').hidden = true; });
    $('#createRoom').addEventListener('submit', async (e) => {
      e.preventDefault();
      const btn = $('#createRoom button[type=submit]');
      btn.disabled = true;
      try {
        const r = await fetch('/api/rooms', {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ name: $('#roomName').value, desc: $('#roomDesc').value, unlisted: $('#roomUnlisted').checked, key: KEY })
        });
        const data = await r.json();
        if (!r.ok) throw new Error(data.error || 'Could not create the room.');
        ROOM = data.room.slug; // so the new room stays selected
        selectedRoom = data.room;
        $('#createRoom').hidden = true;
        $('#createRoom').reset();
        $('#lobbyMsg').textContent = `Room "${data.room.name}" created. Its link: ${location.origin}/?room=${data.room.slug}`;
        await loadRooms();
      } catch (err) {
        $('#lobbyMsg').textContent = err.message;
      } finally { btn.disabled = false; }
    });
    $('#joinBtn').addEventListener('click', join);
    loadRooms();
  }

  function join() {
    if (!selectedRoom || joined) return;
    me.name = $('#nameInput').value.trim().slice(0, 24) || 'Guest ' + Math.floor(Math.random() * 90 + 10);
    store.set('name', me.name);
    store.set('avatar', JSON.stringify(me.avatar));
    ROOM = selectedRoom.slug;
    const u = new URL(location.href); u.searchParams.set('room', ROOM); history.replaceState(null, '', u);
    if (TOUCH_UI && gyroOn) requestGyroPermission(); // must come straight from the Join tap on iPhone
    $('#lobby').hidden = true;
    $('#hud').hidden = false;
    $('#roomLabel').textContent = selectedRoom.name;
    joined = true;
    const at = AppLevel.spawn();
    $('#rig').object3D.position.set(at.x, 0, at.z);
    $('#rig').object3D.rotation.set(0, 0, 0);
    setupTouchControls();
    connect();
    startPoseLoop();
  }
  const moveHint = () => (TOUCH_UI ? 'Left stick to move. Right stick or turn your phone to look around.'
    : DEVICE === 'desktop' ? 'Drag to look, WASD to move, Shift to sprint, Space to jump.' : 'Press VR to enter. The left stick walks, the right stick turns.');

  // ---------------- networking ----------------
  function send(msg) { if (ws && ws.readyState === 1) ws.send(JSON.stringify(msg)); }

  function connect() {
    const proto = location.protocol === 'https:' ? 'wss' : 'ws';
    ws = new WebSocket(`${proto}://${location.host}/ws?room=${encodeURIComponent(ROOM)}`);
    ws.onopen = () => {
      reconnectDelay = 1000;
      send({ type: 'hello', name: me.name, avatar: me.avatar, device: DEVICE, key: KEY });
    };
    ws.onmessage = (ev) => {
      let m; try { m = JSON.parse(ev.data); } catch (e) { return; }
      try { handle(m); } catch (e) { console.error('handler error', m.type, e); }
    };
    ws.onclose = () => {
      me.id = null;
      for (const id of [...peers.keys()]) removePeer(id);
      if (!joined) return;
      toast('Connection lost. Reconnecting...');
      setTimeout(connect, reconnectDelay);
      reconnectDelay = Math.min(reconnectDelay * 2, 15000);
    };
  }

  let greeted = false;
  function handle(m) {
    switch (m.type) {
      case 'welcome': {
        me.id = m.id;
        roomInfo = m.room;
        $('#roomLabel').textContent = roomInfo.name;
        AppLevel.setTitle(font3d(roomInfo.name));
        document.title = `${roomInfo.name} - ${APP_NAME}`;
        m.peers.forEach(addPeer);
        const n = m.peers.length;
        toast(`${n ? `${n} other ${n > 1 ? 'people are' : 'person is'} here.` : 'You are the first one here. Use Invite to bring others.'}${greeted ? '' : ' ' + moveHint()}`, greeted ? 2600 : 6000);
        greeted = true;
        break;
      }
      case 'peer-join': addPeer(m.peer); toast(`${m.peer.name} joined`); break;
      case 'peer-leave': {
        const p = peers.get(m.id);
        if (p) toast(`${p.info.name} left`);
        removePeer(m.id);
        break;
      }
      case 'peer-update': updatePeer(m.peer); break;
      case 'pose': {
        const p = peers.get(m.id);
        if (!p) break;
        p.info.p = m.p; p.info.q = m.q; p.info.s = m.s;
        const c = p.el.components && p.el.components['avatar-lerp'];
        if (c) c.setTarget(m.p, m.q, m.s);
        break;
      }
      case 'room-deleted':
        joined = false;
        toast('This room was deleted. Returning to the room list...', 3000);
        setTimeout(() => { location.href = '/'; }, 2500);
        break;
      case 'error': // the room is full, or no more rooms can be made
        joined = false;
        toast(m.message, 4000);
        setTimeout(() => { location.href = '/'; }, 3500);
        break;
      default: break;
    }
  }

  // Tell the others where you are and how you move, up to 10 times a second.
  let poseTimer;
  function startPoseLoop() {
    const cam = $('#cam').object3D;
    const p = new THREE.Vector3(); const q = new THREE.Quaternion();
    let last = ''; let lastSent = 0;
    clearInterval(poseTimer);
    poseTimer = setInterval(() => {
      if (!me.id) return;
      cam.getWorldPosition(p); cam.getWorldQuaternion(q);
      const pose = { p: p.toArray().map((v) => +v.toFixed(3)), q: q.toArray().map((v) => +v.toFixed(3)), s: mover() ? mover().motionState() : 0 };
      const key = JSON.stringify([me.id, pose]);
      const now = Date.now();
      if (key !== last || now - lastSent > 3000) { send({ type: 'pose', ...pose }); last = key; lastSent = now; }
      // hide an avatar you are standing inside, so it doesn't block your view
      for (const o of peers.values()) {
        const at = o.el.object3D.position;
        o.el.object3D.visible = Math.hypot(at.x - p.x, at.z - p.z) > 0.55 || Math.abs(at.y - p.y) > 0.8;
      }
    }, 100);
  }

  // ---------------- avatars ----------------
  // The choices are listed in avatar.js, which also builds the figure. The server checks them too.
  const AV = AppAvatar.OPTIONS;
  function cleanAvatar(a) {
    a = a && typeof a === 'object' ? a : {};
    const pick = (list, v, d) => (list.some((x) => (Array.isArray(x) ? x[0] : x) === v) ? v : d);
    return {
      shirt: pick(config.shirts, a.shirt, config.shirts[Math.floor(Math.random() * config.shirts.length)]),
      skin: pick(AV.skin, a.skin, AV.skin[1]),
      hair: pick(AV.hair, a.hair, 'short'),
      hairColor: pick(AV.hairColor, a.hairColor, AV.hairColor[1]),
      pants: pick(AV.pants, a.pants, AV.pants[0]),
      hat: pick(AV.hat, a.hat, 'none'),
      eyes: pick(AV.eyes, a.eyes, 'none'),
      beard: pick(AV.beard, a.beard, 'none'),
      vest: a.vest === true
    };
  }

  // 3D figure: the rigged avatar (avatar.js) under the body entity, which turns with the person.
  // The models download once; anyone who joins before they arrive is built when they do.
  function buildAvatar(p) {
    if (!AppAvatar.ready) {
      AppAvatar.load().then(() => { if (peers.get(p.info.id) === p) buildAvatar(p); }).catch(() => { /* logged in avatar.js */ });
      return;
    }
    const a = cleanAvatar(p.info.avatar);
    const key = JSON.stringify(a);
    if (p.avatarKey === key) return;
    p.avatarKey = key;
    const body = p.el.querySelector('.av-body').object3D;
    if (p.el.avFig) { body.remove(p.el.avFig.root); AppAvatar.dispose(p.el.avFig); }
    const fig = AppAvatar.build(a);
    body.add(fig.root);
    p.el.avFig = fig;
    p.el.querySelector('.av-tag').object3D.position.y = fig.top + 0.17;
  }

  function addPeer(info) {
    if (peers.has(info.id)) return updatePeer(info);
    const root = el('a-entity', { 'avatar-lerp': '' }, $('#avatars'));
    root.object3D.position.fromArray(info.p);
    el('a-entity', { class: 'av-body' }, root);
    const tag = el('a-entity', { class: 'av-tag', billboard: '', position: '0 0.36 0' }, root);
    const label = font3d(info.name);
    const bg = el('a-plane', { width: Math.max(0.3, label.length * 0.034 + 0.08), height: 0.11 }, tag);
    bg.setAttribute('material', { color: '#1b1f27', shader: 'flat', opacity: 0.8, transparent: true });
    el('a-entity', { position: '0 0 0.002' }, tag)
      .setAttribute('text', { value: label, align: 'center', color: '#ffffff', width: 0.9, wrapCount: 22, font: FONT });
    peers.set(info.id, { info: { ...info }, el: root, avatarKey: null });
    root.addEventListener('loaded', () => {
      const cur = peers.get(info.id);
      if (cur) root.components['avatar-lerp'].setTarget(cur.info.p, cur.info.q, cur.info.s);
    }, { once: true });
    updatePeer(info);
  }

  function updatePeer(info) {
    const p = peers.get(info.id);
    if (!p) return;
    Object.assign(p.info, info);
    buildAvatar(p);
    peopleChanged();
  }

  function removePeer(id) {
    const p = peers.get(id);
    if (!p) return;
    if (p.el.avFig) { AppAvatar.dispose(p.el.avFig); p.el.avFig = null; }
    p.el.remove();
    peers.delete(id);
    peopleChanged();
  }

  function peopleChanged() {
    $('#peopleCount').textContent = String(peers.size + 1);
    refreshPanel('people');
  }

  // Editor (lobby and in the room)
  let avDraft = null;
  function openAvatarEditor() {
    avDraft = { ...me.avatar };
    const preview = () => AppAvatar.svg($('#avatarPreview'), avDraft);
    const colors = (box, list, key) => {
      box.innerHTML = '';
      list.forEach((c) => {
        const b = el('button', { type: 'button', class: 'swatch', 'aria-label': 'Color ' + c, 'aria-pressed': String(c === avDraft[key]) }, box);
        b.style.background = c;
        b.onclick = () => { avDraft[key] = c; colors(box, list, key); preview(); };
      });
    };
    const choices = (box, list, key) => {
      box.innerHTML = '';
      list.forEach(([v, label]) => {
        const b = el('button', { type: 'button', 'aria-pressed': String(avDraft[key] === v) }, box);
        b.textContent = label;
        b.onclick = () => { avDraft[key] = v; choices(box, list, key); preview(); };
      });
    };
    colors($('#avShirt'), config.shirts, 'shirt');
    colors($('#avSkin'), AV.skin, 'skin');
    colors($('#avHairColor'), AV.hairColor, 'hairColor');
    colors($('#avPants'), AV.pants, 'pants');
    choices($('#avHair'), AV.hair, 'hair');
    choices($('#avHat'), AV.hat, 'hat');
    choices($('#avEyes'), AV.eyes, 'eyes');
    choices($('#avBeard'), AV.beard, 'beard');
    $('#avVest').checked = avDraft.vest;
    $('#avVest').onchange = () => { avDraft.vest = $('#avVest').checked; preview(); };
    preview();
    openSheet('#avatarSheet');
  }
  $('#avSave').addEventListener('click', () => {
    me.avatar = cleanAvatar(avDraft);
    store.set('avatar', JSON.stringify(me.avatar));
    AppAvatar.svg($('#lobbyAvatar'), me.avatar);
    closeSheet('#avatarSheet');
    if (joined) { send({ type: 'profile', avatar: me.avatar }); toast('Avatar saved. Everyone here sees the new look.'); refreshPanel('people'); }
  });

  // ---------------- sheets and panels ----------------
  function syncSheetState() { document.body.classList.toggle('sheet-open', !!document.querySelector('.sheet-wrap:not([hidden])')); }
  function openSheet(sel) { $(sel).hidden = false; syncSheetState(); }
  function closeSheet(sel) { $(sel).hidden = true; syncSheetState(); }
  const closeAllSheets = () => ['#panel', '#avatarSheet'].forEach(closeSheet);
  document.querySelectorAll('.sheet-wrap').forEach((w) => {
    w.addEventListener('click', (e) => { if (e.target === w || e.target.closest('[data-close]')) closeSheet('#' + w.id); });
  });
  window.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeAllSheets(); });

  let panel = null; // { kind, build } of the panel shown last
  function openPanel(kind, title, build) {
    panel = { kind, build };
    $('#panelTitle').textContent = title;
    $('#panelBody').className = '';
    $('#panelBody').innerHTML = '';
    build($('#panelBody'));
    openSheet('#panel');
  }
  function refreshPanel(kind) {
    if ($('#panel').hidden || !panel || panel.kind !== kind) return;
    const sheet = $('#panel .sheet'), scroll = sheet.scrollTop;
    $('#panelBody').innerHTML = '';
    panel.build($('#panelBody'));
    sheet.scrollTop = scroll;
  }

  function showPeople() {
    openPanel('people', roomInfo.name, (body) => {
      if (roomInfo.desc) el('p', { class: 'fine' }, body).textContent = roomInfo.desc;
      const ul = el('ul', { class: 'people' }, body);
      const row = (name, color, tag) => {
        const li = el('li', {}, ul);
        el('span', { class: 'av' }, li).style.background = color;
        el('span', {}, li).textContent = name;
        el('span', { class: 'tag' }, li).textContent = tag;
      };
      row(me.name + ' (you)', me.avatar.shirt, DEVICE);
      for (const p of peers.values()) row(p.info.name, p.info.avatar.shirt, p.info.device);

      const gfx = el('div', { class: 'gfx' }, body);
      el('span', { class: 'label' }, gfx).textContent = 'Graphics';
      const seg = el('div', { class: 'seg', role: 'group', 'aria-label': 'Graphics quality' }, gfx);
      [['detailed', 'Detailed'], ['fast', 'Fast']].forEach(([q, label]) => {
        const b = el('button', { type: 'button', 'aria-pressed': String(AppLook.quality === q) }, seg);
        b.textContent = label;
        b.onclick = () => { AppLook.setQuality(q); refreshPanel('people'); };
      });

      const actions = el('div', { class: 'actions' }, body);
      const button = (label, onClick, cls) => { const b = el('button', { class: 'btn' + (cls || ''), type: 'button' }, actions); b.textContent = label; b.onclick = onClick; };
      button('Customize avatar', openAvatarEditor);
      button('Switch room', () => { joined = false; location.href = '/'; });
      if (roomInfo.mine) {
        button('Delete room', async () => {
          if (!confirm(`Delete the room "${roomInfo.name}"? Everyone in it goes back to the room list.`)) return;
          const r = await fetch(`/api/rooms/${encodeURIComponent(ROOM)}`, { method: 'DELETE', headers: { 'X-Client-Key': KEY } });
          if (!r.ok) toast((await r.json().catch(() => ({}))).error || 'Could not delete the room.', 4000);
        }, ' danger');
      }
    });
  }

  function showShare() {
    const link = `${location.origin}/?room=${encodeURIComponent(ROOM)}`;
    openPanel('share', 'Invite people', (body) => {
      el('p', { class: 'fine' }, body).textContent = `Anyone with this link can join "${roomInfo.name}" from a computer, phone, or VR headset browser.`;
      const box = el('div', { class: 'linkbox' }, body);
      const input = el('input', { readonly: '', value: link, 'aria-label': 'Room link' }, box);
      const copy = el('button', { class: 'btn', type: 'button' }, box);
      copy.textContent = 'Copy';
      copy.onclick = async () => {
        try { await navigator.clipboard.writeText(link); } catch (e) { input.select(); document.execCommand && document.execCommand('copy'); }
        copy.textContent = 'Copied';
      };
      if (navigator.share) {
        const s = el('button', { class: 'btn primary', type: 'button' }, body);
        s.textContent = 'Share...';
        s.style.width = '100%';
        s.onclick = () => navigator.share({ title: `Join "${roomInfo.name}" in ${APP_NAME}`, url: link }).catch(() => {});
      }
    });
  }

  function showHelp() {
    openPanel('help', 'Controls', (body) => {
      body.className = 'panel-text';
      body.innerHTML = `
        <h4>Computer</h4><p>Drag to look. WASD or arrow keys to walk, Shift to sprint, Space to jump, Q / E to turn. Click the floor to walk there.</p>
        <h4>Phone and tablet</h4><p>Left stick to move, right stick to look, or turn your phone to look (the phone button at the top switches this off). <b>Run</b> and <b>Jump</b> are above the right stick.</p>
        <h4>VR headset</h4><p>Press <b>VR</b>. Left stick walks (click it to sprint), right stick turns (click it to jump), or point at the floor and pull the trigger.</p>
        <h4>Cardboard</h4><p>Press <b>VR</b>, aim the ring at the floor with your head, and press the Cardboard button to walk there.</p>
        <h4>Fly</h4><p>Press <b>Fly</b> to move freely in the direction you look. Computer: Space rises, Shift sinks, F toggles. Phone: hold the arrow buttons. Headset: right stick up / down, B toggles. Turn it off to land.</p>`;
    });
  }

  // ---------------- walking by pointing ----------------
  // Ignore the click that ends a drag-to-look.
  let downAt = null; let dragged = false;
  window.addEventListener('pointerdown', (e) => { downAt = { x: e.clientX, y: e.clientY }; dragged = false; }, true);
  window.addEventListener('pointermove', (e) => { if (downAt && Math.hypot(e.clientX - downAt.x, e.clientY - downAt.y) > 8) dragged = true; }, true);
  window.addEventListener('pointerup', () => { downAt = null; }, true);
  function fromDrag(e) {
    const c = e && e.detail && e.detail.cursorEl;
    return dragged && (!c || c === scene);
  }
  // Click, or aim at, the floor to walk there.
  function onFloorClick(e) {
    if (!joined || fromDrag(e)) return;
    if (TOUCH_UI && !scene.is('vr-mode')) return; // phones and tablets move with the sticks
    const hit = e.detail && e.detail.intersection;
    if (hit && AppLevel.canStand(hit.point.x, hit.point.z)) mover().glideTo(hit.point.x, hit.point.z, hit.point.y);
  }

  // ---------------- fly mode ----------------
  let flying = false;
  function setFly(on) {
    flying = on;
    $('#rig').setAttribute('rig-move', 'fly', on);
    $('#flyBtn').setAttribute('aria-pressed', String(on));
    $('#flyPad').hidden = !on;
    $('#movePad').hidden = on || !document.body.classList.contains('has-joystick');
    if (!on) {
      mover().setVertical(0);
      // flying goes through walls; landing outside the building brings you back in
      const at = $('#cam').object3D.getWorldPosition(new THREE.Vector3());
      if (!AppLevel.canStand(at.x, at.z)) { const s = AppLevel.spawn(); mover().glideTo(s.x, s.z, 0); }
    }
    let msg;
    if (!on) msg = 'Landing. Fly mode off.';
    else if (scene.is('vr-mode') && gazeMode) msg = 'Flying: aim up or ahead and press the button to fly there. Aim at the floor to land.';
    else if (scene.is('vr-mode') || DEVICE === 'headset') msg = 'Flying: left stick moves where you look, right stick up/down rises and sinks. B to land.';
    else if (TOUCH_UI) msg = 'Flying: the left stick moves you where you look. Hold the arrows to rise or sink.';
    else msg = 'Flying: WASD moves where you look, Space rises, Shift sinks. F to land.';
    toast(msg, on ? 5000 : 1800);
  }
  $('#flyBtn').addEventListener('click', (e) => { setFly(!flying); e.currentTarget.blur(); });
  [['#flyUp', 1], ['#flyDown', -1]].forEach(([sel, dir]) => {
    const b = $(sel);
    const stop = () => { b.classList.remove('held'); mover().setVertical(0); };
    b.addEventListener('pointerdown', (e) => { e.preventDefault(); b.classList.add('held'); mover().setVertical(dir); });
    ['pointerup', 'pointercancel', 'pointerleave'].forEach((t) => b.addEventListener(t, stop));
    b.addEventListener('contextmenu', (e) => e.preventDefault());
  });
  window.addEventListener('keydown', (e) => {
    if (e.code === 'KeyF' && joined && !e.repeat && !e.ctrlKey && !e.metaKey && !/^(INPUT|TEXTAREA)$/.test(e.target.tagName)) setFly(!flying);
  });
  $('#rightHand').addEventListener('bbuttondown', () => { if (joined) setFly(!flying); });

  // ---------------- on-screen sticks (phones and tablets, outside VR) ----------------
  // Left stick moves, right stick looks around; turning the phone (gyroscope) also looks around.
  function makeStick(elStick, onMove) {
    const knob = elStick.querySelector('.joy-knob');
    const R = 40; // how far the knob can travel, in px
    let pid = null, cx = 0, cy = 0;
    const move = (e) => {
      let dx = e.clientX - cx, dy = e.clientY - cy;
      const len = Math.hypot(dx, dy);
      if (len > R) { dx *= R / len; dy *= R / len; }
      knob.style.transform = `translate(${dx}px, ${dy}px)`;
      onMove(dx / R, dy / R);
    };
    const release = () => { pid = null; knob.style.transform = ''; elStick.classList.remove('active'); onMove(0, 0); };
    elStick.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      pid = e.pointerId;
      try { elStick.setPointerCapture(e.pointerId); } catch (err) { /* older browsers */ }
      const r = elStick.getBoundingClientRect();
      cx = r.left + r.width / 2; cy = r.top + r.height / 2;
      elStick.classList.add('active');
      move(e);
    });
    elStick.addEventListener('pointermove', (e) => { if (e.pointerId === pid) move(e); });
    ['pointerup', 'pointercancel', 'lostpointercapture'].forEach((t) => elStick.addEventListener(t, (e) => { if (e.pointerId === pid) release(); }));
    elStick.addEventListener('contextmenu', (e) => e.preventDefault());
    return { release };
  }
  const moveStick = makeStick($('#joystick'), (x, y) => { if (mover()) mover().setJoystick(x, y); });
  const lookStick = makeStick($('#lookStick'), (x, y) => { if (mover()) mover().setLook(x, y); });
  function showJoystick(on) {
    $('#joystick').hidden = !on;
    $('#lookStick').hidden = !on;
    $('#movePad').hidden = !on || flying;
    document.body.classList.toggle('has-joystick', on);
    if (!on) { moveStick.release(); lookStick.release(); }
  }
  $('#jumpBtn').addEventListener('pointerdown', (e) => { e.preventDefault(); mover().jump(); });
  $('#runBtn').addEventListener('click', (e) => { e.preventDefault(); mover().setSprint(!mover().sprintLock); e.currentTarget.blur(); });
  ['#jumpBtn', '#runBtn'].forEach((sel) => $(sel).addEventListener('contextmenu', (e) => e.preventDefault()));
  $('#rig').addEventListener('sprint-changed', (e) => {
    $('#runBtn').setAttribute('aria-pressed', String(e.detail.on));
    if (scene.is('vr-mode')) vrToast(e.detail.on ? 'Sprinting' : 'Walking', 1200);
  });

  // Gyroscope: on by default; iPhones need permission, asked when you press Join.
  let gyroOn = store.get('gyro') !== 'off';
  async function requestGyroPermission() {
    const DOE = window.DeviceOrientationEvent;
    if (!DOE || typeof DOE.requestPermission !== 'function') return; // Android and others
    try {
      if (await DOE.requestPermission() === 'granted') scene.emit('deviceorientationpermissiongranted');
    } catch (e) { /* the user said no, or it was not a tap */ }
  }
  function setGyro(on) {
    gyroOn = on;
    store.set('gyro', on ? 'on' : 'off');
    $('#cam').setAttribute('look-controls', 'magicWindowTrackingEnabled', on);
    $('#gyroBtn').setAttribute('aria-pressed', String(on));
  }
  function setupTouchControls() {
    if (!TOUCH_UI) return;
    $('#cam').setAttribute('look-controls', 'touchEnabled', false); // looking is the right stick and the gyroscope
    $('#gyroBtn').hidden = false;
    setGyro(gyroOn);
    showJoystick(true);
  }
  $('#gyroBtn').addEventListener('click', async () => {
    if (!gyroOn) await requestGyroPermission();
    setGyro(!gyroOn);
    toast(gyroOn ? 'Gyroscope on: turn your phone to look around.' : 'Gyroscope off: use the right stick to look around.');
  });

  // Flying on a computer: click empty sky to fly toward it.
  const skyRay = new THREE.Raycaster();
  function onSkyClick(e) {
    if (!flying || !joined || dragged || scene.is('vr-mode') || TOUCH_UI) return;
    const cur = scene.components.cursor;
    if (cur && cur.intersectedEl) return; // the floor handles its own click
    const rect = scene.canvas.getBoundingClientRect();
    skyRay.setFromCamera({ x: ((e.clientX - rect.left) / rect.width) * 2 - 1, y: -((e.clientY - rect.top) / rect.height) * 2 + 1 }, scene.camera);
    mover().flyToward(skyRay.ray.direction, 4);
  }

  // ---------------- VR ----------------
  function setHandRays(on) { ['#leftHand', '#rightHand'].forEach((s) => $(s).setAttribute('raycaster', 'enabled', on)); }
  ['#leftHand', '#rightHand'].forEach((s) => {
    $(s).addEventListener('controllerconnected', () => { if (scene.is('vr-mode')) $(s).setAttribute('raycaster', 'enabled', true); });
  });

  // Cardboard: the ring in the middle of your view is the pointer. Pressing the Cardboard
  // button (which taps the screen) walks to the floor it points at.
  let gazeMode = false;
  let lastGazeSelect = 0;
  function gazeSelect() {
    if (!gazeMode) return;
    const now = Date.now();
    if (now - lastGazeSelect < 300) return; // one press can arrive as both an XR and a touch event
    lastGazeSelect = now;
    const gaze = $('#gaze');
    gaze.emit('gazeselect', null, false);
    const rc = gaze.components.raycaster;
    if (!rc) return;
    rc.checkIntersections();
    const target = rc.intersectedEls[0];
    if (target) target.emit('click', { intersection: rc.getIntersection(target), cursorEl: gaze });
    else if (flying) mover().flyToward(scene.camera.getWorldDirection(new THREE.Vector3()), 4); // aiming at the sky
  }
  function setGazeMode(on) {
    gazeMode = on;
    $('#gaze').setAttribute('visible', on);
    $('#gaze').setAttribute('raycaster', 'enabled', on);
    const session = scene.xrSession;
    if (!session) return;
    session.removeEventListener('select', gazeSelect);
    if (on) session.addEventListener('select', gazeSelect);
  }

  scene.addEventListener('enter-vr', () => {
    showJoystick(false);
    closeAllSheets();
    const useGaze = DEVICE === 'phone';
    setGazeMode(useGaze);
    setHandRays(!useGaze);
    vrToast(useGaze ? 'Aim the ring at the floor and press the Cardboard button to walk there' : 'Left stick walks, right stick turns', 3500);
  });
  scene.addEventListener('exit-vr', () => {
    if (TOUCH_UI && joined) showJoystick(true);
    setGazeMode(false);
    setHandRays(false);
  });

  // ---------------- start ----------------
  function wireScene() {
    AppLook.setup(scene);
    AppLevel.paintSky($('#sky'));
    AppLevel.build($('#venue'));
    if (!joined) {
      const v = AppLevel.preview;
      $('#rig').object3D.position.set(v.x, 0, v.z);
      $('#rig').object3D.rotation.y = THREE.MathUtils.degToRad(v.turn);
    }
    $('#floor').addEventListener('click', onFloorClick);
    scene.canvas.addEventListener('click', onSkyClick);
    scene.canvas.addEventListener('touchend', gazeSelect);
    // the pointers find new surfaces only when told to look again
    document.querySelectorAll('[raycaster]').forEach((r) => { if (r.components.raycaster) r.components.raycaster.refreshObjects(); });
  }

  $('#shareBtn').addEventListener('click', showShare);
  $('#peopleBtn').addEventListener('click', showPeople);
  $('#helpBtn').addEventListener('click', showHelp);
  window.addEventListener('pagehide', () => { joined = false; if (ws) ws.close(); });
  window.addEventListener('pageshow', (e) => { if (e.persisted) location.reload(); });

  async function boot() {
    AppAvatar.load().catch(() => { /* logged in avatar.js */ }); // download the avatar models while people are in the lobby
    try {
      const r = await fetch('/api/config', { cache: 'no-store' });
      if (r.ok) Object.assign(config, await r.json());
    } catch (e) { /* offline: keep the default */ }
    initLobby();
    if (scene.hasLoaded) wireScene(); else scene.addEventListener('loaded', wireScene, { once: true });
  }
  boot();

  window.app = { me, peers, send, get room() { return ROOM; } }; // for the browser console and tests
})();
