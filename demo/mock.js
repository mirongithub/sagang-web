'use strict';
/*
 * Vista de muestra del launcher para la web.
 * Sustituye a la parte de Electron (window.sagang) por datos de ejemplo en memoria,
 * así la interfaz de siempre funciona dentro de un <iframe> sin tocar nada del equipo.
 * Se carga antes que ocean.js y app.js. Lo único real que consulta es la búsqueda de
 * Modrinth y el número de jugadores conectados al servidor.
 */
(() => {
  const MC = '1.21.11';
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const copy = (v) => JSON.parse(JSON.stringify(v));
  const ago = (min) => Date.now() - min * 60000;
  const only = (msg) => async () => { throw new Error(msg || 'Esto solo funciona en el launcher instalado.'); };
  let seq = 100;
  const uid = (p) => `${p}-${++seq}`;

  // ---------- Caras de ejemplo: se dibujan aquí, no se piden a ningún servicio ----------
  const SKINS = [['#f0c39a', '#5a3521', '#2f6fd0'], ['#d99b6c', '#1d1b26', '#3aa86b'], ['#f3d3b3', '#c9772b', '#7a4fc4'], ['#8a5a3c', '#23130d', '#d0a12f'], ['#eec7a5', '#7d1f2b', '#38b6d8']];
  const hash = (s) => [...s].reduce((n, c) => (n * 31 + c.charCodeAt(0)) >>> 0, 7);
  const look = (name) => SKINS[hash(name) % SKINS.length];
  function paintFace(g, x, y, [skin, hair, eye]) {
    const px = (c, a, b, w, h) => { g.fillStyle = c; g.fillRect(x + a, y + b, w, h); };
    px(skin, 0, 0, 8, 8); px(hair, 0, 0, 8, 2); px(hair, 0, 2, 1, 2); px(hair, 7, 2, 1, 1);
    px('#fff', 1, 4, 1, 1); px(eye, 2, 4, 1, 1); px(eye, 5, 4, 1, 1); px('#fff', 6, 4, 1, 1);
    px('rgba(80,30,20,.45)', 3, 6, 2, 1);
  }
  const canvas = (w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; };
  function faceUrl(name) {
    const small = canvas(8, 8); paintFace(small.getContext('2d'), 0, 0, look(name));
    const big = canvas(72, 72); const g = big.getContext('2d');
    g.imageSmoothingEnabled = false; g.drawImage(small, 0, 0, 72, 72);
    return big.toDataURL();
  }
  function skinUrl(name) {
    const c = canvas(64, 64); const g = c.getContext('2d'); const l = look(name);
    g.fillStyle = l[1]; g.fillRect(0, 0, 32, 16); g.fillStyle = l[2]; g.fillRect(0, 16, 64, 16);
    paintFace(g, 8, 8, l);
    return c.toDataURL();
  }
  function capeUrl(a, b) {
    const c = canvas(64, 32); const g = c.getContext('2d');
    g.fillStyle = a; g.fillRect(0, 0, 22, 17); g.fillStyle = b; g.fillRect(4, 4, 4, 9); g.fillRect(3, 6, 6, 3);
    return c.toDataURL();
  }
  const src = Object.getOwnPropertyDescriptor(HTMLImageElement.prototype, 'src');
  Object.defineProperty(HTMLImageElement.prototype, 'src', {
    ...src,
    set(v) {
      const m = /^https:\/\/mc-heads\.net\/[a-z]+\/([^/]+)/.exec(String(v));
      src.set.call(this, m ? faceUrl(decodeURIComponent(m[1])) : v);
    },
  });

  // ---------- Datos de ejemplo ----------
  const settings = { accounts: [{ uuid: 'demo-0', name: 'Tu_cuenta' }], lastAccount: 'demo-0', ramMb: 4096, jvmArgs: '', closeOnPlay: false };
  const inst = (id, name, mcVersion, loader, icon, min) => ({ id, name, mcVersion, loader, loaderVersion: loader === 'vanilla' ? null : loader === 'neoforge' ? '21.1.209' : '0.17.3', ramMb: null, jvmArgs: '', lastPlayed: min ? ago(min) : null, running: false, icon: `preset:${icon}` });
  let instances = [
    inst('i1', 'SaGang', MC, 'fabric', 'diamond', 34),
    inst('i2', 'Survival con shaders', MC, 'fabric', 'tree', 60 * 27),
    inst('i3', 'Modpack de magia', '1.21.1', 'neoforge', 'potion', 60 * 24 * 5),
    inst('i4', 'Vanilla', MC, 'vanilla', 'grass', 60 * 24 * 12),
  ];
  const mod = (name, kb, enabled = true, locked = false) => ({ file: `${name}.jar${enabled ? '' : '.disabled'}`, name, enabled, size: kb * 1024, locked });
  const base = () => [
    mod('sagang-client-1.4.0', 212, true, true), mod('fabric-api-0.140.0+1.21.11', 2310), mod('sodium-fabric-0.8.0+mc1.21.11', 1460),
    mod('lithium-fabric-0.21.0+mc1.21.11', 760), mod('iris-fabric-1.10.0+mc1.21.11', 2890), mod('modmenu-17.0.0', 940, false),
  ];
  const mods = { i1: base(), i2: base().slice(0, 5), i3: [mod('jei-1.21.1-neoforge-19.21.0', 1320), mod('create-1.21.1-6.0.6', 17400)], i4: [] };
  const packs = {};
  const packList = (id, kind) => ((packs[id] ||= {
    resourcepack: [{ name: 'Faithful 32x', file: 'faithful-32x.zip', size: 11 * 1048576 }],
    shader: [{ name: 'Complementary Reimagined', file: 'complementary.zip', size: 560 * 1024 }],
  })[kind] ||= []);
  const worlds = { i1: [{ name: 'Mundo de pruebas' }], i2: [{ name: 'Casa del lago' }, { name: 'Hardcore' }], i3: [{ name: 'Torre arcana' }], i4: [{ name: 'Mundo nuevo' }] };
  const stamp = (d) => new Date(d - new Date(d).getTimezoneOffset() * 60000).toISOString().slice(0, 19).replace('T', '_').replace(/:/g, '-');
  const backups = {};
  const backupList = (id) => (backups[id] ||= (worlds[id] || []).slice(0, 1).flatMap((w) => [
    { id: uid('b'), when: stamp(ago(60 * 20)), world: w.name, size: 48 * 1048576 },
    { id: uid('b'), when: stamp(ago(60 * 24 * 4)), world: w.name, size: 41 * 1048576 },
  ]));
  const servers = [{ id: 'sagang', name: 'SaGang', host: 'sagang.club', port: 25565, description: 'Servidor oficial de SaGang.' }];
  const profile = {
    name: 'Tu_cuenta', skin: { url: skinUrl('Tu_cuenta'), variant: 'classic' },
    capes: [{ id: 'c1', name: 'Azul (ejemplo)', url: capeUrl('#163088', '#6be4ff'), active: true }, { id: 'c2', name: 'Dorada (ejemplo)', url: capeUrl('#a87a0c', '#ffe08a'), active: false }],
  };
  const versions = [MC, '1.21.10', '1.21.8', '1.21.4', '1.21.1', '1.20.6', '1.20.4', '1.20.1', '1.19.4', '1.18.2', '1.16.5', '1.12.2', '1.8.9'];

  const perfil = {
    nombre: 'Tu_cuenta',
    privacidad: { recibirSolicitudes: true, mostrarConectado: true, mostrarServidor: false, mostrarRedes: true, chatActivo: true, disponibilidad: 'activo' },
    redesDisponibles: ['twitch', 'kick', 'discord'], redes: [{ red: 'twitch', nombre: 'tu_canal', enVivo: false }],
  };
  const friend = (n, estado, extra = {}) => ({ uuid: `demo-${n}`, nombre: n, estado: { estado, disponibilidad: 'activo', ...extra.estado }, redes: extra.redes || [], chat: { activo: true, noLeidos: extra.noLeidos || 0 } });
  const social = {
    recibidas: [{ id: 's1', nombre: 'Lince_demo', uuid: 'demo-Lince_demo' }], enviadas: [],
    amigos: [
      friend('Vega_demo', 'jugando', { noLeidos: 2, estado: { servidor: 'sagang.club', version: MC } }),
      friend('Tito_demo', 'jugando', { redes: [{ red: 'twitch', enVivo: true, titulo: 'Construyendo la base', url: 'https://www.twitch.tv/' }], estado: { version: MC } }),
      friend('Coral_demo', 'launcher'),
      friend('Bruma_demo', 'desconectado', { estado: { visto: ago(60 * 5) } }),
    ],
  };
  let msgId = 10;
  const chats = { 'demo-Vega_demo': [
    { id: 1, texto: '¿Entras un rato?', mio: false, creado: ago(9) },
    { id: 2, texto: 'Estoy en el server, dale a Unirse', mio: false, creado: ago(8) },
  ] };
  const bloqueos = [];

  // ---------- Juego simulado ----------
  const playCbs = new Set();
  const emit = (ev) => playCbs.forEach((cb) => cb(ev));
  const running = new Map();
  async function play(id) {
    if (running.has(id)) return true;
    const run = { alive: true }; running.set(id, run);
    const steps = [['java', 1], ['client', 26], ['libraries', 64], ['assets', 120], ['loader', 8]];
    (async () => {
      for (const [stage, total] of steps) {
        for (let k = 0; k <= 8; k++) {
          if (!run.alive) return;
          emit({ id, type: 'progress', stage, current: Math.round((total * k) / 8), total });
          await wait(65);
        }
      }
      const i = instances.find((x) => x.id === id); if (!i) return;
      i.running = true; i.lastPlayed = Date.now();
      emit({ id, type: 'started' });
      for (const text of [`[main/INFO]: Loading Minecraft ${i.mcVersion}`, `[main/INFO]: ${(mods[id] || []).filter((m) => m.enabled).length} mods activos`, '[web/INFO]: Vista de muestra: en tu PC aquí se abre Minecraft.']) {
        await wait(260); if (run.alive) emit({ id, type: 'log', text: `${text}\n` });
      }
    })();
    return true;
  }
  async function stop(id) {
    const run = running.get(id); if (run) run.alive = false;
    running.delete(id);
    const i = instances.find((x) => x.id === id); if (i) i.running = false;
    emit({ id, type: 'exit', code: 0 });
    return true;
  }

  // ---------- Modrinth: búsqueda real, con lista fija si no hay conexión ----------
  const FALLBACK = {
    mod: [['Sodium', 'jellysquid3', 'Motor de render más rápido para Minecraft.'], ['Iris Shaders', 'coderbot', 'Shaders compatibles con Sodium.'], ['Lithium', 'jellysquid3', 'Optimiza la lógica del juego sin cambiarla.']],
    resourcepack: [['Faithful 32x', 'Faithful', 'Las texturas de siempre al doble de resolución.']],
    shader: [['Complementary Reimagined', 'EminGT', 'Shader que respeta el estilo de Minecraft.']],
    modpack: [['Fabulously Optimized', 'robotkoer', 'Modpack centrado en el rendimiento.']],
  };
  async function search({ query = '', projectType = 'mod', instanceId } = {}) {
    const i = instances.find((x) => x.id === instanceId);
    const facets = [[`project_type:${projectType}`]];
    if (i && projectType !== 'modpack') facets.push([`versions:${i.mcVersion}`]);
    if (i && projectType === 'mod' && i.loader !== 'vanilla') facets.push([`categories:${i.loader}`]);
    try {
      const q = new URLSearchParams({ query, facets: JSON.stringify(facets), limit: '20', index: query ? 'relevance' : 'downloads' });
      const ctl = new AbortController(); const t = setTimeout(() => ctl.abort(), 6000);
      const r = await fetch(`https://api.modrinth.com/v2/search?${q}`, { signal: ctl.signal });
      clearTimeout(t);
      if (!r.ok) throw new Error(String(r.status));
      const d = await r.json();
      return { hits: d.hits.map((x) => ({ id: x.project_id, title: x.title, author: x.author, downloads: x.downloads, description: x.description, icon: /^https:\/\/cdn\.modrinth\.com\//.test(x.icon_url || '') ? x.icon_url : '' })) };
    } catch {
      const q = query.toLowerCase();
      return { hits: (FALLBACK[projectType] || []).filter((x) => x[0].toLowerCase().includes(q)).map(([title, author, description]) => ({ id: title, title, author, description, downloads: 0, icon: '' })) };
    }
  }
  const titles = new Map();

  const taskCbs = new Set();
  async function fakeTask(label) {
    for (let k = 0; k <= 12; k++) { taskCbs.forEach((cb) => cb({ label, current: k, total: 12 })); await wait(90); }
  }
  const sub = (set) => (cb) => { set.add(cb); return () => set.delete(cb); };
  const noopSub = () => () => {};
  const find = (id) => instances.find((x) => x.id === id);

  const api = {
    pathForFile: (f) => f.name,
    settings: { get: async () => copy(settings), set: async (p) => copy(Object.assign(settings, p)) },
    versions: {
      list: async () => versions.map((id) => ({ id, type: 'release' })),
      fabric: async () => [{ version: '0.17.3', label: '0.17.3' }],
      loader: async (loader) => (loader === 'fabric' ? [{ version: '0.17.3', label: '0.17.3' }] : [{ version: 'ejemplo', label: 'Última', note: 'recomendada' }]),
    },
    instances: {
      list: async () => copy(instances),
      create: async (d) => {
        await fakeTask('Creando la instancia');
        const n = { ...inst(uid('i'), d.name || 'Mi instancia', d.mcVersion || MC, d.loader || 'vanilla', 'star', 0), ramMb: d.ramMb || null };
        instances.unshift(n); mods[n.id] = n.loader === 'fabric' ? base().slice(0, 2) : []; worlds[n.id] = [];
        return copy(n);
      },
      update: async (id, p) => copy(Object.assign(find(id), p)),
      delete: async (id) => { instances = instances.filter((x) => x.id !== id); return true; },
      duplicate: async (id) => { const n = { ...copy(find(id)), id: uid('i'), running: false }; n.name += ' (copia)'; instances.unshift(n); mods[n.id] = copy(mods[id] || []); worlds[n.id] = copy(worlds[id] || []); return copy(n); },
      setIcon: async (id, icon) => copy(Object.assign(find(id), { icon })),
      openFolder: only(), pickIcon: only(),
    },
    play: { start: play, stop, onEvent: sub(playCbs) },
    tasks: { onProgress: sub(taskCbs) },
    mods: {
      list: async (id) => copy(mods[id] || []),
      toggle: async (id, file) => { const m = mods[id].find((x) => x.file === file); m.enabled = !m.enabled; m.file = `${m.name}.jar${m.enabled ? '' : '.disabled'}`; return m.file; },
      remove: async (id, file) => { mods[id] = mods[id].filter((x) => x.file !== file); return true; },
      add: only(), addPaths: only(), openFolder: only(),
    },
    app: {
      version: async () => '1.9.8', checkUpdate: async () => { await wait(500); return { status: 'none' }; },
      updateStatus: async () => ({ state: 'idle' }), installUpdate: only(), onUpdate: noopSub,
    },
    packs: {
      list: async (id, kind) => copy(packList(id, kind)), add: only(),
      remove: async (id, kind, file) => { packs[id][kind] = packList(id, kind).filter((x) => x.file !== file); return true; },
    },
    modrinth: {
      search: async (a) => { const r = await search(a); r.hits.forEach((x) => titles.set(x.id, x.title)); return r; },
      install: async (id, pid, kind) => {
        await wait(700);
        const title = titles.get(pid) || pid; const file = title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
        if (kind === 'mod') { if (!(mods[id] ||= []).some((m) => m.name === file)) mods[id].push(mod(file, 800)); } else packList(id, kind).push({ name: title, file: `${file}.zip`, size: 4 * 1048576 });
        return [`${file}.${kind === 'mod' ? 'jar' : 'zip'}`];
      },
      installModpack: async (pid, title) => { await fakeTask('Descargando modpack'); const n = inst(uid('i'), title, MC, 'fabric', 'rocket', 0); instances.unshift(n); mods[n.id] = base(); worlds[n.id] = []; return copy(n); },
    },
    import: { mrpack: only(), bedrock: only() },
    servers: {
      list: async () => copy(servers),
      ping: async (id) => {
        const s = servers.find((x) => x.id === id);
        if (!s || s.id !== 'sagang') return { online: false };
        const r = await fetch('https://api.mcsrvstat.us/3/sagang.club').then((x) => x.json());
        if (!r.online) return { online: false };
        return { online: true, players: { online: r.players.online, max: r.players.max }, latencyMs: 40, motd: '', version: r.version };
      },
      copy: async (id) => { const s = servers.find((x) => x.id === id); if (navigator.clipboard) await navigator.clipboard.writeText(s.host).catch(() => {}); return s.host; },
      add: async (d) => { const s = { ...d, id: uid('s'), custom: true }; servers.push(s); return copy(s); },
      update: async (id, d) => copy(Object.assign(servers.find((x) => x.id === id), d)),
      remove: async (id) => { servers.splice(servers.findIndex((x) => x.id === id), 1); return true; },
    },
    backups: {
      worlds: async (id) => copy(worlds[id] || []), list: async (id) => copy(backupList(id)),
      create: async (id, world) => { await wait(600); const b = { id: uid('b'), when: stamp(Date.now()), world, size: 49 * 1048576 }; backupList(id).unshift(b); return copy(b); },
      restore: async (id, bid) => { await wait(600); const b = backupList(id).find((x) => x.id === bid); const previous = `${b.world} (antes de restaurar)`; worlds[id].push({ name: previous }); return { previous }; },
      remove: async (id, bid) => { backups[id] = backupList(id).filter((x) => x.id !== bid); return true; },
      openFolder: only(),
    },
    clipboard: { write: async (t) => { if (navigator.clipboard) await navigator.clipboard.writeText(t).catch(() => {}); return true; } },
    skins: {
      profile: async () => copy(profile), upload: only('Para subir una skin necesitas el launcher instalado y tu cuenta.'),
      reset: async () => copy(profile),
      setCape: async (_u, id) => { profile.capes.forEach((c) => { c.active = c.id === id; }); return copy(profile); },
    },
    accounts: { loginMicrosoft: only('En esta muestra no se inicia sesión. Descarga el launcher para usar tu cuenta.'), cancelMicrosoft: async () => true, onAuthCode: noopSub, remove: only() },
    social: {
      disponible: async () => true, estado: async () => ({ activo: true, nuevo: false, perfil: copy(perfil) }),
      activar: async () => ({ activo: true, nuevo: false, perfil: copy(perfil) }),
      privacidad: async (_u, p) => { Object.assign(perfil.privacidad, p); return copy(perfil); },
      amigos: async () => copy(social),
      solicitar: async (_u, nombre) => { social.enviadas.push({ id: uid('s'), nombre }); return { ok: true }; },
      aceptar: async (_u, id) => { const s = social.recibidas.find((x) => x.id === id); social.recibidas = social.recibidas.filter((x) => x.id !== id); if (s) social.amigos.push(friend(s.nombre, 'launcher')); return { ok: true }; },
      rechazar: async (_u, id) => { social.recibidas = social.recibidas.filter((x) => x.id !== id); return { ok: true }; },
      cancelar: async (_u, id) => { social.enviadas = social.enviadas.filter((x) => x.id !== id); return { ok: true }; },
      quitar: async (_u, u) => { social.amigos = social.amigos.filter((x) => x.uuid !== u); return { ok: true }; },
      bloquear: async (_u, u) => { const f = social.amigos.find((x) => x.uuid === u); social.amigos = social.amigos.filter((x) => x.uuid !== u); if (f) bloqueos.push({ uuid: u, nombre: f.nombre }); return { ok: true }; },
      desbloquear: async (_u, u) => { bloqueos.splice(bloqueos.findIndex((x) => x.uuid === u), 1); return { ok: true }; },
      bloqueos: async () => ({ bloqueos: copy(bloqueos) }),
      reportar: async () => ({ ok: true }), reportarMensaje: async () => ({ ok: true }),
      onCambio: noopSub, unirse: play,
      chatResumen: async () => ({ noLeidos: social.amigos.reduce((n, f) => n + f.chat.noLeidos, 0) }),
      chat: async (_u, u, desde) => { const f = social.amigos.find((x) => x.uuid === u); if (f) f.chat.noLeidos = 0; return { amigo: { chatActivo: true }, mensajes: copy((chats[u] || []).filter((m) => m.id > (desde || 0))) }; },
      enviarMensaje: async (_u, u, texto) => { const m = { id: ++msgId, texto, mio: true, creado: Date.now() }; (chats[u] ||= []).push(m); return { mensaje: copy(m) }; },
      conectarRed: only('Las redes se conectan desde el launcher instalado.'),
      quitarRed: async (_u, red) => { perfil.redes = perfil.redes.filter((r) => r.red !== red); return copy(perfil); },
      abrirRed: only('En el launcher esto abre su directo.'), verPrivacidad: only(), borrar: only(), salir: only(),
    },
    window: { minimize: async () => {}, maximize: async () => {}, close: async () => {} },
  };
  window.sagang = api;

  // ---------- Órdenes de la página que contiene la muestra ----------
  const $ = (s) => document.querySelector(s);
  const click = (s) => { const el = $(s); if (el) el.click(); return !!el; };
  const tab = async (name) => {
    const first = document.querySelector('#instanceList > *'); if (first) (first.matches('button') ? first : first.querySelector('button') || first).click();
    await wait(60);
    const el = [...document.querySelectorAll('.tab')].find((t) => t.textContent.trim().toLowerCase().startsWith(name)); if (el) el.click();
  };
  const GO = {
    mods: () => tab('mods'), explorar: () => tab('explorar'), mundos: () => tab('mundos'),
    nueva: () => click('#btnNew'), amigos: () => click('#btnFriends'), servidores: () => click('#btnServers'), cuentas: () => click('#btnAccounts'),
    jugar: async () => { await tab('mods'); click('#btnPlay'); },
  };
  window.addEventListener('message', async (e) => {
    if (e.source !== window.parent || !e.data || !Object.hasOwn(GO, e.data.go)) return;
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    await wait(30);
    GO[e.data.go]();
  });
})();
