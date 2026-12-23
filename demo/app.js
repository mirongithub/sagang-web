'use strict';

(() => {
  const api = window.sagang;

  const S = {
    settings: null,
    instances: [],
    selectedId: null,
    tab: 'mods',
    view: 'instance', // 'instance' | 'servers'
    mods: [],
    logs: new Map(),
    playing: new Set(),
    busy: null, // { id, label, current, total }
    failedId: null, // instancia cuyo último intento falló (botón REINTENTAR)
    mainServer: null, // servidor oficial para el acceso directo de la portada
    mainStatus: null, // resultado del último ping a ese servidor
    authCode: null,
    modalKind: null,
    versions: null,
  };

  const $ = (sel, el = document) => el.querySelector(sel);
  const stage = $('#stage');
  const list = $('#instanceList');
  const modal = $('#modal');
  const modalCard = $('#modalCard');

  // ---------- Utilidades ----------

  function h(tag, attrs = {}, ...children) {
    const el = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs)) {
      if (v === null || v === undefined || v === false) continue;
      if (k === 'class') el.className = v;
      else if (k === 'text') el.textContent = v;
      else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
      else el.setAttribute(k, v === true ? '' : v);
    }
    for (const c of children.flat()) {
      if (c === null || c === undefined || c === false) continue;
      el.append(c instanceof Node ? c : document.createTextNode(String(c)));
    }
    return el;
  }

  const SVG_TRASH = '<svg viewBox="0 0 24 24"><path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13"/></svg>';
  const SVG_CHAT = '<svg viewBox="0 0 24 24"><path d="M5 5h14a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2h-8l-5 4v-4H5a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2z"/></svg>';
  // Filas grises animadas mientras algo carga (en vez de solo el texto "Cargando...").
  function skeleton(rows = 4, label = 'Cargando...') {
    const wrap = h('div', { class: 'skeleton', role: 'status', 'aria-label': label });
    for (let i = 0; i < rows; i++) wrap.append(h('div', { class: 'skel-row' }, h('i', { class: 'skel-icon' }), h('i', { class: 'skel-line' })));
    return wrap;
  }

  function svgIcon(markup, cls = '') {
    const wrap = h('span', { class: cls });
    wrap.innerHTML = markup;
    return wrap;
  }

  function toast(message, type = 'info', ms = 4800) {
    const el = h('div', { class: `toast ${type}` }, message);
    $('#toasts').append(el);
    setTimeout(() => el.remove(), ms);
  }

  function openModal(build) {
    modalCard.replaceChildren();
    modalCard.classList.remove('wide');
    build(modalCard);
    modal.classList.remove('hidden');
  }
  let pendingConfirm = null;
  function closeModal() {
    if (pendingConfirm) { const r = pendingConfirm; pendingConfirm = null; r(false); }
    S.modalKind = null;
    modal.classList.add('hidden');
    modalCard.replaceChildren();
  }
  modal.addEventListener('mousedown', (e) => {
    if (e.target === modal && !modal.dataset.locked) closeModal();
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !modal.classList.contains('hidden') && !modal.dataset.locked) closeModal();
  });

  function confirmBox(title, text, okText = 'Aceptar', danger = false) {
    return new Promise((resolve) => {
      openModal((card) => {
        card.append(
          h('h3', { text: title }),
          h('p', { class: 'sub', text }),
          h('div', { class: 'form-actions' },
            h('button', { class: 'btn btn-ghost', onclick: () => closeModal() }, 'Cancelar'),
            h('button', {
              class: `btn ${danger ? 'btn-danger' : 'btn-primary btn-accent'}`,
              onclick: () => { pendingConfirm = null; closeModal(); resolve(true); },
            }, okText),
          ),
        );
      });
      pendingConfirm = resolve; // si se cierra con Esc o clic fuera, resuelve false
    });
  }

  function tileInitials(name) {
    const words = name.trim().split(/\s+/).filter(Boolean);
    const letters = words.length > 1 ? words.slice(0, 2).map((w) => w[0]) : [...name.trim().slice(0, 2)];
    return letters.join('').toUpperCase() || '??';
  }
  function tileClass(id) {
    let n = 0;
    for (const ch of id) n = (n * 31 + ch.charCodeAt(0)) >>> 0;
    return `t${n % 4}`;
  }
  const LOADER_NAMES = { vanilla: 'Vanilla', fabric: 'Fabric', forge: 'Forge', neoforge: 'NeoForge' };
  const loaderLabel = (inst) => {
    const name = LOADER_NAMES[inst.loader] || 'Vanilla';
    if (inst.loader === 'vanilla' || !inst.loaderVersion) return name;
    const v = inst.loader === 'forge' ? String(inst.loaderVersion).replace(/^[^-]+-/, '') : inst.loaderVersion;
    return `${name} ${v}`;
  };
  const PRESETS = {
    grass: '🌿', sword: '⚔️', pickaxe: '⛏️', diamond: '💎', tnt: '🧨', fire: '🔥',
    snow: '❄️', star: '⭐', heart: '❤️', skull: '💀', rocket: '🚀', potion: '🧪',
    tree: '🌳', cat: '🐱', ghost: '👻', crown: '👑',
  };
  function iconTile(inst, big = false) {
    const icon = inst.icon || '';
    const cls = `tile ${tileClass(inst.id)}${big ? ' big' : ''}`;
    if (icon.startsWith('data:image/')) return h('span', { class: cls }, h('img', { src: icon, alt: '' }));
    const preset = icon.startsWith('preset:') ? PRESETS[icon.slice(7)] : null;
    if (preset) return h('span', { class: `${cls} emoji`, text: preset });
    return h('span', { class: cls, text: tileInitials(inst.name) });
  }
  function replaceInstance(saved) {
    const idx = S.instances.findIndex((i) => i.id === saved.id);
    if (idx >= 0) S.instances[idx] = { ...S.instances[idx], ...saved };
  }
  const selected = () => S.instances.find((i) => i.id === S.selectedId) || null;
  const currentAccount = () => {
    const list = (S.settings && S.settings.accounts) || [];
    return list.find((a) => a.uuid === (S.settings && S.settings.lastAccount)) || list[0] || null;
  };
  function fmtDate(ts) {
    if (!ts) return 'Nunca';
    return new Date(ts).toLocaleDateString('es-ES', { day: '2-digit', month: 'short', year: 'numeric' });
  }
  function fmtRam(mb) {
    const gb = mb / 1024;
    return Number.isInteger(gb) ? `${gb} GB` : `${gb.toFixed(1).replace('.', ',')} GB`;
  }
  function fmtAgo(ts) {
    if (!ts) return '';
    const min = Math.floor((Date.now() - ts) / 60000);
    if (min < 1) return 'hace un momento';
    if (min < 60) return `hace ${min} min`;
    const hrs = Math.floor(min / 60);
    if (hrs < 24) return `hace ${hrs} h`;
    const days = Math.floor(hrs / 24);
    if (days === 1) return 'ayer';
    if (days < 30) return `hace ${days} días`;
    return `el ${fmtDate(ts)}`;
  }
  function fmtSize(bytes) {
    if (bytes > 1024 * 1024) return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
    return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  }
  function avatarEl(name) {
    const span = h('span', { class: 'avatar' });
    const img = new Image();
    img.alt = '';
    img.src = `https://mc-heads.net/avatar/${encodeURIComponent(name)}/72`;
    img.onerror = () => {
      img.remove();
      span.textContent = (name || '?')[0].toUpperCase();
    };
    span.append(img);
    return span;
  }

  async function run(fn) {
    try {
      return await fn();
    } catch (err) {
      toast(err.message || String(err), 'error', 7000);
      return undefined;
    }
  }

  /** Como run(), pero devuelve true/false. Sirve para acciones que no devuelven nada (borrar...). */
  async function runOk(fn) {
    try {
      await fn();
      return true;
    } catch (err) {
      toast(err.message || String(err), 'error', 7000);
      return false;
    }
  }

  // ---------- Render: barra lateral ----------

  function renderAccount() {
    const box = $('#btnAccounts');
    box.replaceChildren();
    const acc = currentAccount();
    if (acc) {
      box.append(avatarEl(acc.name), h('span', { class: 'acc-text' },
        h('span', { class: 'acc-name', text: acc.name }),
        h('span', { class: 'acc-type', text: accountLabel(acc) }),
      ));
    } else {
      box.append(h('span', { class: 'avatar', text: '?' }), h('span', { class: 'acc-text' },
        h('span', { class: 'acc-name', text: 'Sin cuenta' }),
        h('span', { class: 'acc-type', text: 'Pulsa para añadir una' }),
      ));
    }
  }

  function renderList() {
    // Con el juego abierto se pausa el fondo animado (ocean.js mira esta clase).
    document.body.classList.toggle('game-on', S.playing.size > 0);
    list.replaceChildren();
    if (!S.instances.length) {
      list.append(h('p', { class: 'empty-side', text: 'Aún no tienes instancias. Crea una para empezar a jugar.' }));
      return;
    }
    for (const inst of S.instances) {
      const running = S.playing.has(inst.id);
      list.append(h('button', {
        class: `inst-card${S.view === 'instance' && inst.id === S.selectedId ? ' active' : ''}`,
        onclick: () => selectInstance(inst.id),
        oncontextmenu: (e) => {
          e.preventDefault();
          showInstanceMenu(e.clientX, e.clientY, inst);
        },
      },
        iconTile(inst),
        h('span', { class: 'inst-meta' },
          h('span', { class: 'inst-name', text: inst.name }),
          h('span', { class: 'inst-sub', text: `${inst.mcVersion} · ${loaderLabel(inst)}` }),
        ),
        running ? h('span', { class: 'badge-run', title: 'En marcha' }) : null,
      ));
    }
  }

  // ---------- Acciones de instancia (menu de clic derecho y ajustes) ----------

  async function deleteInstanceFlow(inst) {
    const ok = await confirmBox('Borrar instancia', `Se borrarán "${inst.name}" con todos sus mundos y mods. ¿Seguro?`, 'Borrar', true);
    if (!ok) return;
    if (await runOk(() => api.instances.delete(inst.id))) {
      S.instances = S.instances.filter((i) => i.id !== inst.id);
      if (S.selectedId === inst.id) S.selectedId = S.instances[0] ? S.instances[0].id : null;
      toast('Instancia borrada', 'info');
      renderAll();
    }
  }

  async function duplicateInstanceFlow(inst) {
    const copy = await run(() => api.instances.duplicate(inst.id));
    if (copy) {
      S.instances = await api.instances.list();
      S.selectedId = copy.id;
      S.view = 'instance';
      toast(`Instancia duplicada: ${copy.name}`, 'success');
      renderAll();
    }
  }

  function openRename(inst) {
    openModal((card) => {
      const input = h('input', { class: 'input', value: inst.name, maxlength: 40 });
      const save = async () => {
        const name = input.value.trim();
        if (!name || name === inst.name) { closeModal(); return; }
        const saved = await run(() => api.instances.update(inst.id, { name }));
        if (saved) {
          replaceInstance(saved);
          closeModal();
          renderList();
          renderStage();
        }
      };
      input.addEventListener('keydown', (e) => { if (e.key === 'Enter') save(); });
      card.append(
        h('h3', { text: 'Cambiar nombre' }),
        h('div', { class: 'field' }, h('label', { text: 'Nombre de la instancia' }), input),
        h('div', { class: 'form-actions' },
          h('button', { class: 'btn btn-ghost', onclick: closeModal }, 'Cancelar'),
          h('button', { class: 'btn btn-primary btn-accent', onclick: save }, 'Guardar'),
        ),
      );
      setTimeout(() => { input.focus(); input.select(); }, 0);
    });
  }

  let ctxMenu = null;

  function closeCtxMenu() {
    if (ctxMenu) {
      ctxMenu.remove();
      ctxMenu = null;
    }
  }

  function showInstanceMenu(x, y, inst) {
    closeCtxMenu();
    const item = (label, fn, danger = false) => h('button', {
      class: `ctx-item${danger ? ' danger' : ''}`,
      onclick: () => { closeCtxMenu(); fn(); },
    }, label);
    ctxMenu = h('div', { class: 'ctx-menu', role: 'menu' },
      item('Ajustes', () => {
        S.view = 'instance';
        S.selectedId = inst.id;
        S.tab = 'ajustes';
        renderList();
        renderStage();
      }),
      item('Cambiar nombre', () => openRename(inst)),
      item('Cambiar icono', () => openIconPicker(inst)),
      item('Duplicar', () => duplicateInstanceFlow(inst)),
      h('div', { class: 'ctx-sep' }),
      item('Abrir carpeta', () => api.instances.openFolder(inst.id).catch((e) => toast(e.message, 'error'))),
      item('Abrir carpeta de mods', () => api.mods.openFolder(inst.id).catch((e) => toast(e.message, 'error'))),
      h('div', { class: 'ctx-sep' }),
      item('Eliminar', () => deleteInstanceFlow(inst), true),
    );
    document.body.append(ctxMenu);
    // Dentro de la ventana, aunque se haga clic cerca del borde.
    const { width, height } = ctxMenu.getBoundingClientRect();
    ctxMenu.style.left = `${Math.max(4, Math.min(x, window.innerWidth - width - 4))}px`;
    ctxMenu.style.top = `${Math.max(4, Math.min(y, window.innerHeight - height - 4))}px`;
  }

  document.addEventListener('mousedown', (e) => {
    if (ctxMenu && !ctxMenu.contains(e.target)) closeCtxMenu();
  }, true);
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') closeCtxMenu();
  });
  window.addEventListener('blur', closeCtxMenu);
  window.addEventListener('resize', closeCtxMenu);
  list.addEventListener('scroll', closeCtxMenu);

  // ---------- Render: escenario ----------

  let lastStageKey = '';

  function renderStage() {
    // Si se redibuja la misma pestana de la misma instancia, se conserva el scroll.
    const key = `${S.view}:${S.selectedId}:${S.tab}`;
    S.keepTop = key === lastStageKey ? stage.scrollTop : 0;
    lastStageKey = key;
    stage.replaceChildren();
    $('#btnServers').classList.toggle('active', S.view === 'servers');
    $('#btnFriends').classList.toggle('active', S.view === 'amigos');
    if (S.view === 'servers') return renderServers();
    if (S.view === 'amigos') return renderAmigos();
    const inst = selected();
    if (!inst) {
      stage.append(h('section', { class: 'welcome' },
        h('img', { src: 'assets/logo-512.png', alt: 'SaGang' }),
        h('div', { class: 'hero-kicker', text: 'SAGANG LAUNCHER' }),
        h('h1', { text: 'Bienvenido a SaGang' }),
        h('p', { text: 'Crea una instancia con la versión de Minecraft que quieras, con o sin mods. Cada instancia tiene sus propios mods, mundos y ajustes.' }),
        h('div', { class: 'welcome-actions' },
          h('button', { class: 'btn btn-primary', onclick: openCreate }, 'CREAR INSTANCIA'),
          h('button', { class: 'btn btn-ghost', onclick: openImport }, 'Importar modpack'),
        ),
      ));
      return;
    }

    const running = S.playing.has(inst.id);
    const ram = inst.ramMb || (S.settings && S.settings.ramMb) || 4096;
    const playBtn = h('button', { class: `btn btn-primary play-btn${running ? ' stop' : ''}`, id: 'btnPlay', onclick: onPlayToggle },
      h('span', { class: 'play-fill' }),
      h('span', { class: 'play-main', id: 'playMain', text: running ? 'DETENER' : 'JUGAR' }),
      h('span', { class: 'play-sub', id: 'playSub' }),
    );
    const meta = [inst.mcVersion, loaderLabel(inst), `${fmtRam(ram)} de RAM`, inst.lastPlayed ? `jugaste ${fmtAgo(inst.lastPlayed)}` : 'sin jugar todavía'];

    stage.append(h('section', { class: 'hero' },
      h('img', { class: 'hero-logo', src: 'assets/logo-512.png', alt: '' }),
      h('div', { class: 'hero-head' },
        iconTile(inst, true),
        h('div', {},
          h('div', { class: 'hero-kicker', text: 'INSTANCIA' }),
          h('h1', { class: 'hero-title', text: inst.name }),
          h('div', { class: 'hero-meta', title: `Última vez: ${fmtDate(inst.lastPlayed)}`, text: meta.join(' · ') }),
        ),
      ),
      h('div', { class: 'play-row' },
        quickJoinEl(),
        playBtn,
      ),
    ));

    stage.append(h('nav', { class: 'tabs' },
      ...[['mods', 'Mods'], ['explorar', 'Explorar'], ['packs', 'Packs'], ['mundos', 'Mundos'], ['ajustes', 'Ajustes'], ['registro', 'Registro']].map(([key, label]) =>
        h('button', {
          class: `tab${S.tab === key ? ' active' : ''}`,
          onclick: () => { S.tab = key; renderStage(); },
        }, label)),
    ));

    const content = h('div', { id: 'tabContent' });
    stage.append(content);
    updatePlayUI();
    renderTab(content, inst);
    paintMainServer();
    stage.scrollTop = S.keepTop;
  }

  function renderTab(container, inst) {
    if (S.tab === 'mods') return renderMods(container, inst);
    if (S.tab === 'explorar') return renderExplore(container, inst);
    if (S.tab === 'packs') return renderPacks(container, inst);
    if (S.tab === 'mundos') return renderWorlds(container, inst);
    if (S.tab === 'ajustes') return renderSettingsTab(container, inst);
    return renderLog(container, inst);
  }

  function updatePlayUI() {
    const btn = $('#btnPlay');
    const inst = selected();
    if (!btn || !inst) return;
    const running = S.playing.has(inst.id);
    const busy = S.busy && S.busy.id === inst.id ? S.busy : null;
    const failed = !running && !busy && S.failedId === inst.id;
    btn.disabled = !!(S.busy && !busy);
    btn.classList.toggle('stop', running);
    btn.classList.toggle('busy', !!busy);
    btn.classList.toggle('failed', failed);
    const main = $('#playMain');
    const sub = $('#playSub');
    const fill = btn.querySelector('.play-fill');
    if (busy) {
      // El progreso vive dentro del botón: se rellena de izquierda a derecha.
      const pct = busy.total > 0 ? Math.min(100, (busy.current / busy.total) * 100) : null;
      main.textContent = pct === null ? 'PREPARANDO' : `${Math.floor(pct)} %`;
      sub.textContent = busy.total > 0 ? `${busy.label} · ${busy.current} de ${busy.total}` : busy.label;
      fill.classList.toggle('indeterminate', pct === null);
      fill.style.width = pct === null ? '' : `${pct.toFixed(1)}%`;
    } else {
      fill.classList.remove('indeterminate');
      fill.style.width = '0%';
      main.textContent = running ? 'DETENER' : failed ? 'REINTENTAR' : 'JUGAR';
      sub.textContent = running ? `En juego · ${inst.name}` : failed ? 'Algo falló · revisa el registro' : `${inst.name} · ${inst.mcVersion}`;
    }
    const qj = $('#quickJoin');
    if (qj) qj.disabled = running || !!S.busy;
  }

  // ---------- Acceso directo al servidor oficial (portada) ----------

  function quickJoinEl() {
    const srv = S.mainServer;
    if (!srv) return null;
    const host = srv.port === 25565 ? srv.host : `${srv.host}:${srv.port}`;
    return h('button', {
      class: 'quick-join', id: 'quickJoin', title: `Abrir esta instancia y entrar a ${srv.name}`,
      onclick: () => startOrStop(srv.id),
    },
      h('span', { class: 'qj-dot', 'data-main-dot': '' }),
      h('span', { class: 'qj-text' }, 'Entrar directo a ', h('b', { text: host })),
      h('span', { class: 'qj-status', 'data-main-status': '' }),
    );
  }

  function paintMainServer() {
    const st = S.mainStatus;
    const online = !!(st && st.online);
    const text = !st ? '' : online ? `${st.players.online} en línea` : 'sin conexión';
    document.querySelectorAll('[data-main-status]').forEach((el) => { el.textContent = text; el.classList.toggle('off', !!st && !online); });
    document.querySelectorAll('[data-main-dot]').forEach((el) => { el.classList.toggle('on', online); el.classList.toggle('off', !!st && !online); });
  }

  async function loadMainServer() {
    const servers = await api.servers.list().catch(() => null);
    S.mainServer = (servers || []).find((x) => !x.custom) || null;
    if (!S.mainServer) return;
    if (S.view === 'instance') renderStage();
    const r = await api.servers.ping(S.mainServer.id).catch(() => null);
    S.mainStatus = r && r.online ? r : { online: false };
    paintMainServer();
  }

  // ---------- Pestaña: mods ----------

  // Separa "sodium-fabric-0.7.3+mc1.21.11" en nombre ("Sodium Fabric") y versión ("0.7.3+mc1.21.11").
  function splitModName(raw) {
    const m = /^(.+?)[-_ ]v?(\d[\w.+-]*)$/.exec(raw);
    const words = (m ? m[1] : raw).split(/[-_ ]+/).filter(Boolean);
    // Fuera las palabras del loader y de la versión de Minecraft ("fabric", "mc1.21.11").
    const kept = words.filter((w, i) => i === 0 || !/^(fabric|forge|neoforge|quilt|mc\d.*|\d+(\.\d+)+)$/i.test(w));
    const name = (kept.length ? kept : words)
      .map((w) => (/^api$/i.test(w) ? 'API' : w[0].toUpperCase() + w.slice(1)))
      .join(' ')
      .replace(/^Sagang\b/, 'SaGang') || raw;
    return { name, version: m ? m[2].split(/[+_]|-mc\d/i)[0] : '' };
  }
  const MOD_COLORS = ['#3a6b4f', '#6a4a9e', '#2f6c8f', '#8f4b3a', '#7a6a2a', '#3d5a9e', '#8a3f6b', '#2f7a74'];
  function modMono(name) {
    let n = 0;
    for (const ch of name) n = (n * 31 + ch.charCodeAt(0)) >>> 0;
    const el = h('span', { class: 'mod-icon mod-mono', text: (name.trim()[0] || '?').toUpperCase() });
    el.style.background = MOD_COLORS[n % MOD_COLORS.length];
    return el;
  }

  async function renderMods(container, inst) {
    const addBtn = h('button', { class: 'btn btn-ghost btn-sm', onclick: onAddMods }, '+ Añadir .jar');
    const folderBtn = h('button', { class: 'btn btn-ghost btn-sm', onclick: () => api.mods.openFolder(inst.id).catch((e) => toast(e.message, 'error')) }, 'Abrir carpeta de mods');
    const modList = h('div', { class: 'mod-list', id: 'modList' }, skeleton(5, 'Cargando mods...'));
    const countEl = h('span', { class: 'mod-count' });
    const search = h('input', { class: 'input mod-search', type: 'search', placeholder: 'Buscar mod', 'aria-label': 'Buscar mod' });
    const panel = h('div', { class: 'panel' },
      h('div', { class: 'panel-head' },
        h('div', {},
          h('h3', {}, 'Mods', countEl),
          h('div', { class: 'hint', text: inst.loader === 'vanilla'
            ? 'Esta instancia es Vanilla: los mods no cargarán. Crea una instancia con Fabric, Forge o NeoForge.'
            : 'Desactiva un mod con el interruptor, sin borrarlo. Arrastra archivos .jar aquí para añadirlos.' }),
        ),
        h('div', { class: 'row-actions' }, search, addBtn, folderBtn),
      ),
      modList,
    );
    container.append(panel);
    enableModDrop(panel, inst.id);
    const updateCount = () => {
      const rows = [...modList.querySelectorAll('.mod')];
      countEl.textContent = rows.length ? `${rows.length} instalados · ${rows.filter((r) => !r.classList.contains('off')).length} activos` : '';
    };
    search.addEventListener('input', () => {
      const q = search.value.trim().toLowerCase();
      let shown = 0;
      for (const row of modList.querySelectorAll('.mod')) {
        const hit = !q || row.dataset.search.includes(q);
        row.classList.toggle('hidden', !hit);
        if (hit) shown++;
      }
      let none = modList.querySelector('.mod-none');
      if (!shown && q) {
        if (!none) modList.append(none = h('p', { class: 'hint mod-none' }));
        none.textContent = `Ningún mod coincide con "${search.value.trim()}".`;
      } else if (none) none.remove();
    });

    const mods = await run(() => api.mods.list(inst.id));
    if (S.selectedId !== inst.id || S.tab !== 'mods') return;
    modList.replaceChildren();
    if (!mods || mods.length === 0) {
      modList.append(h('p', { class: 'hint', text: 'No hay mods todavía. Añade archivos .jar con el botón de arriba.' }));
      return;
    }
    for (const mod of mods) {
      let file = mod.file;
      const toggle = h('input', { type: 'checkbox', checked: mod.enabled });
      const parts = splitModName(mod.name);
      const isSagang = mod.locked || /^sagang-client/i.test(mod.file);
      const nameEl = h('span', { class: 'mod-name', title: file },
        h('b', { text: parts.name }),
        parts.version ? h('span', { class: 'mod-ver', text: parts.version }) : null,
        isSagang ? h('span', { class: 'mod-tag gold', text: 'Incluido', title: 'Viene con el launcher y siempre está activo' }) : null,
        h('span', { class: 'mod-tag off-tag', text: 'Apagado' }),
      );
      const row = h('div', { class: `mod${mod.enabled ? '' : ' off'}` });
      row.dataset.search = `${mod.name} ${parts.name}`.toLowerCase();
      // Se actualiza la fila en el sitio (sin redibujar todo) para no perder la posicion del scroll.
      toggle.addEventListener('change', async () => {
        const wanted = toggle.checked;
        const top = stage.scrollTop;
        const newFile = await run(() => api.mods.toggle(inst.id, file, wanted));
        if (newFile === undefined) {
          toggle.checked = !wanted;
          return;
        }
        file = newFile;
        nameEl.title = file;
        row.classList.toggle('off', !wanted);
        updateCount();
        stage.scrollTop = top;
        requestAnimationFrame(() => { stage.scrollTop = top; });
      });
      row.append(...[
        isSagang ? h('span', { class: 'mod-icon mod-mono sagang' }, h('img', { src: 'assets/logo-512.png', alt: '' })) : modMono(parts.name),
        nameEl,
        h('span', { class: 'mod-size', text: fmtSize(mod.size) }),
        mod.locked ? null : h('label', { class: 'switch' }, toggle, h('span')),
        mod.locked ? h('span', { class: 'mod-lock', title: 'SaGang Client siempre está activo', 'aria-label': 'Siempre activo' },
          svgIcon('<svg viewBox="0 0 24 24"><rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/></svg>')) : h('button', {
          class: 'mini-btn', title: 'Eliminar mod', 'aria-label': 'Eliminar mod',
          onclick: async () => {
            const ok = await confirmBox('Eliminar mod', `¿Borrar ${mod.name}? Esta acción no se puede deshacer.`, 'Eliminar', true);
            if (!ok) return;
            if (!(await runOk(() => api.mods.remove(inst.id, file)))) return;
            row.remove();
            updateCount();
            if (!modList.querySelector('.mod')) {
              modList.append(h('p', { class: 'hint', text: 'No hay mods todavía. Añade archivos .jar con el botón de arriba.' }));
            }
          },
        }, svgIcon(SVG_TRASH)),
      ].filter(Boolean));
      modList.append(row);
    }
    updateCount();
    stage.scrollTop = S.keepTop || 0;
  }

  // Arrastrar archivos .jar desde el explorador hasta la pestaña de mods.
  function enableModDrop(panel, instanceId) {
    let depth = 0;
    const hasFiles = (e) => e.dataTransfer && Array.from(e.dataTransfer.types || []).includes('Files');
    panel.addEventListener('dragenter', (e) => {
      if (!hasFiles(e)) return;
      depth++;
      panel.classList.add('drop-active');
    });
    panel.addEventListener('dragover', (e) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      e.dataTransfer.dropEffect = 'copy';
    });
    panel.addEventListener('dragleave', () => {
      depth = Math.max(0, depth - 1);
      if (depth === 0) panel.classList.remove('drop-active');
    });
    panel.addEventListener('drop', async (e) => {
      e.preventDefault();
      depth = 0;
      panel.classList.remove('drop-active');
      const paths = Array.from(e.dataTransfer.files || []).map((f) => api.pathForFile(f)).filter(Boolean);
      const jars = paths.filter((p) => p.toLowerCase().endsWith('.jar'));
      if (jars.length === 0) {
        toast('Suelta archivos .jar para añadirlos como mods.', 'error');
        return;
      }
      const added = await run(() => api.mods.addPaths(instanceId, jars));
      if (added > 0) {
        toast(`${added} mod(s) añadido(s)`, 'success');
        if (S.selectedId === instanceId) renderStage();
      }
    });
  }

  // Evita que soltar un archivo fuera de la zona de mods haga que la ventana navegue hacia el.
  document.addEventListener('dragover', (e) => e.preventDefault());
  document.addEventListener('drop', (e) => e.preventDefault());

  async function onAddMods() {
    const inst = selected();
    if (!inst) return;
    const added = await run(() => api.mods.add(inst.id));
    if (added > 0) {
      toast(`${added} mod(s) añadido(s)`, 'success');
      renderStage();
    }
  }

  // ---------- Pestaña: explorar Modrinth ----------

  const EXPLORE_TYPES = [['mod', 'Mods'], ['resourcepack', 'Resource packs'], ['shader', 'Shaders'], ['modpack', 'Modpacks']];
  const fmtNum = (n) => (n >= 1e6 ? `${(n / 1e6).toFixed(1)} M` : n >= 1e3 ? `${(n / 1e3).toFixed(1)} k` : String(n || 0));

  function renderExplore(container, inst) {
    const type = h('select', { class: 'input' }, ...EXPLORE_TYPES.map(([v, l]) => h('option', { value: v }, l)));
    type.value = S.exploreType || 'mod';
    const query = h('input', { class: 'input grow', placeholder: 'Buscar en Modrinth...', value: S.exploreQuery || '' });
    const go = h('button', { class: 'btn btn-primary btn-accent btn-sm' }, 'Buscar');
    const results = h('div', { class: 'mod-list' });
    const hint = h('div', { class: 'hint' });
    container.append(h('div', { class: 'panel' },
      h('div', { class: 'panel-head' }, h('div', {},
        h('h3', { text: 'Explorar Modrinth' }),
        h('div', { class: 'hint', text: `Los resultados se filtran para Minecraft ${inst.mcVersion}${inst.loader === 'vanilla' ? '' : ` y ${LOADER_NAMES[inst.loader]}`}.` }),
      )),
      h('div', { class: 'explore-bar' }, type, query, go),
      hint, results,
    ));

    let reqId = 0;
    async function doSearch() {
      const my = ++reqId;
      S.exploreType = type.value;
      S.exploreQuery = query.value;
      results.replaceChildren(h('p', { class: 'hint', text: 'Buscando...' }));
      const data = await run(() => api.modrinth.search({ query: query.value.trim(), projectType: type.value, instanceId: inst.id }));
      if (my !== reqId || S.tab !== 'explorar' || S.selectedId !== inst.id) return;
      results.replaceChildren();
      if (!data) return;
      hint.textContent = type.value === 'mod' && inst.loader === 'vanilla'
        ? 'Esta instancia es Vanilla: para instalar mods necesitas una con Fabric, Forge o NeoForge.' : '';
      if (!data.hits.length) {
        results.append(h('p', { class: 'hint', text: 'Sin resultados.' }));
        return;
      }
      for (const hit of data.hits) results.append(resultRow(hit, inst, type.value));
    }
    go.addEventListener('click', doSearch);
    query.addEventListener('keydown', (e) => { if (e.key === 'Enter') doSearch(); });
    type.addEventListener('change', doSearch);
    doSearch();
  }

  function resultRow(hit, inst, projectType) {
    const icon = h('span', { class: 'result-icon' });
    if (hit.icon && hit.icon.startsWith('https://cdn.modrinth.com/')) {
      const img = new Image();
      img.alt = '';
      img.src = hit.icon;
      img.onerror = () => { img.remove(); icon.textContent = 'MR'; };
      icon.append(img);
    } else {
      icon.textContent = 'MR';
    }
    const btn = h('button', { class: 'btn btn-ghost btn-sm' }, projectType === 'modpack' ? 'Crear instancia' : 'Instalar');
    btn.addEventListener('click', async () => {
      if (projectType === 'modpack') return installModpack(hit);
      btn.disabled = true;
      btn.textContent = 'Instalando...';
      const done = await run(() => api.modrinth.install(inst.id, hit.id, projectType));
      btn.disabled = false;
      btn.textContent = done ? 'Instalado ✓' : 'Instalar';
      if (done) toast(`${hit.title} instalado (${done.length} archivo${done.length === 1 ? '' : 's'})`, 'success');
    });
    return h('div', { class: 'result' }, icon,
      h('div', { class: 'result-body' },
        h('div', { class: 'result-title', text: hit.title }),
        h('div', { class: 'result-meta', text: `${hit.author || ''} · ${fmtNum(hit.downloads)} descargas` }),
        h('div', { class: 'result-desc', text: hit.description || '' }),
      ),
      btn,
    );
  }

  async function installModpack(hit) {
    const ok = await confirmBox('Crear instancia desde modpack',
      `Se creará una instancia nueva con "${hit.title}" (descarga el juego, el loader y todos sus mods; puede tardar varios minutos).`, 'Instalar');
    if (!ok) return;
    runWithProgress(`Instalando ${hit.title}`, () => api.modrinth.installModpack(hit.id, hit.title));
  }

  /** Modal bloqueado con barra de progreso para tareas largas que terminan creando una instancia. */
  function runWithProgress(title, task) {
    openModal((card) => {
      modal.dataset.locked = '1';
      card.append(
        h('h3', { text: title }),
        h('p', { class: 'sub', text: 'No cierres el launcher mientras se instala.' }),
        h('div', { class: 'progress', id: 'createProgress' },
          h('div', { class: 'progress-label' }, h('span', { id: 'createLabel' }, 'Preparando...')),
          h('div', { class: 'bar indeterminate', id: 'createBar' }, h('i'))),
      );
    });
    (async () => {
      try {
        const inst = await task();
        delete modal.dataset.locked;
        closeModal();
        if (inst && inst.id) {
          S.instances = await api.instances.list();
          S.selectedId = inst.id;
          S.tab = 'mods';
          S.view = 'instance';
          toast(`Instancia "${inst.name}" lista`, 'success');
          renderAll();
        }
      } catch (err) {
        delete modal.dataset.locked;
        closeModal();
        toast(err.message || String(err), 'error', 9000);
        S.instances = (await run(() => api.instances.list())) || S.instances;
        renderAll();
      }
    })();
  }

  // ---------- Pestaña: resource packs y shaders ----------

  async function renderPacks(container, inst) {
    const wrap = h('div', { class: 'panel' },
      h('div', { class: 'panel-head' }, h('div', {},
        h('h3', { text: 'Resource packs y shaders' }),
        h('div', { class: 'hint', text: 'Archivos .zip. Los shaders necesitan Iris (Fabric/NeoForge) u OptiFine/Oculus (Forge).' }),
      )),
    );
    container.append(wrap);
    for (const [kind, title, addLabel] of [['resourcepacks', 'Resource packs', '+ Añadir .zip'], ['shaderpacks', 'Shaders', '+ Añadir .zip']]) {
      const body = h('div', { class: 'mod-list' }, skeleton(3));
      const add = h('button', { class: 'btn btn-ghost btn-sm', onclick: async () => {
        const n = await run(() => api.packs.add(inst.id, kind));
        if (n > 0) { toast(`${n} archivo(s) añadido(s)`, 'success'); renderStage(); }
      } }, addLabel);
      wrap.append(h('div', { class: 'pack-section' },
        h('div', { class: 'panel-head' }, h('h4', { text: title }), add), body));
      const items = await run(() => api.packs.list(inst.id, kind));
      if (S.selectedId !== inst.id || S.tab !== 'packs') return;
      body.replaceChildren();
      if (!items || !items.length) { body.append(h('p', { class: 'hint', text: 'Nada instalado todavía.' })); continue; }
      for (const it of items) {
        body.append(h('div', { class: 'mod' },
          h('span', { class: 'mod-icon', text: 'ZIP' }),
          h('span', { class: 'mod-name', text: it.name, title: it.file }),
          h('span', { class: 'mod-size', text: fmtSize(it.size) }),
          h('button', { class: 'mini-btn', title: 'Eliminar', 'aria-label': 'Eliminar', onclick: async () => {
            const ok = await confirmBox('Eliminar', `¿Borrar ${it.name}?`, 'Eliminar', true);
            if (ok && await runOk(() => api.packs.remove(inst.id, kind, it.file))) renderStage();
          } }, svgIcon(SVG_TRASH)),
        ));
      }
    }
  }

  // ---------- Modal: icono de la instancia ----------

  function openIconPicker(inst) {
    openModal((card) => {
      const apply = async (value) => {
        const saved = await run(() => api.instances.setIcon(inst.id, value));
        if (saved) { replaceInstance(saved); closeModal(); renderList(); renderStage(); }
      };
      const grid = h('div', { class: 'icon-grid' },
        ...Object.entries(PRESETS).map(([key, emoji]) => h('button', {
          class: `icon-opt${inst.icon === `preset:${key}` ? ' active' : ''}`, title: key, onclick: () => apply(`preset:${key}`),
        }, emoji)));
      card.append(
        h('h3', { text: 'Icono de la instancia' }),
        h('p', { class: 'sub', text: 'Elige un icono o usa una imagen tuya (se recorta a cuadrado).' }),
        grid,
        h('div', { class: 'form-actions' },
          h('button', { class: 'btn btn-ghost', onclick: () => apply(null) }, 'Quitar icono'),
          h('button', { class: 'btn btn-ghost', onclick: async () => {
            const saved = await run(() => api.instances.pickIcon(inst.id));
            if (saved) { replaceInstance(saved); closeModal(); renderList(); renderStage(); }
          } }, 'Elegir imagen...'),
          h('button', { class: 'btn btn-primary btn-accent', onclick: closeModal }, 'Cerrar'),
        ),
      );
    });
  }

  // ---------- Modal: importar ----------

  function openImport() {
    openModal((card) => {
      const opt = (title, desc, fn) => h('button', { class: 'import-opt', onclick: fn }, h('b', { text: title }), h('small', { text: desc }));
      card.append(
        h('h3', { text: 'Importar' }),
        h('p', { class: 'sub', text: '¿Qué quieres importar?' }),
        opt('Modpack de Modrinth (.mrpack)', 'Crea una instancia nueva con su versión, loader, mods y configuración.', () => {
          closeModal();
          runWithProgress('Importando modpack', () => api.import.mrpack());
        }),
        opt('Pack de Bedrock (.mcpack / .mcaddon)', 'Son de Minecraft Bedrock (Windows 10/11), no de Java: este launcher no puede cargarlos. Se abrirán con Minecraft Bedrock si lo tienes instalado.', async () => {
          closeModal();
          const opened = await run(() => api.import.bedrock());
          if (opened) toast('Archivo entregado a Windows', 'success');
        }),
        h('div', { class: 'form-actions' }, h('button', { class: 'btn btn-ghost', onclick: closeModal }, 'Cancelar')),
      );
    });
  }

  // ---------- Pestaña: ajustes de la instancia ----------

  function renderSettingsTab(container, inst) {
    const globalRam = (S.settings && S.settings.ramMb) || 4096;
    const hasOverride = !!inst.ramMb;
    const ramValue = inst.ramMb || globalRam;
    const ramLabel = h('span', { class: 'range-val', text: `${ramValue} MB` });
    const ram = h('input', { type: 'range', min: 1024, max: 16384, step: 256, value: ramValue });
    ram.addEventListener('input', () => { ramLabel.textContent = `${ram.value} MB`; });
    const override = h('input', { type: 'checkbox', checked: hasOverride });
    override.addEventListener('change', () => { ram.disabled = !override.checked; });
    ram.disabled = !hasOverride;

    const name = h('input', { class: 'input', value: inst.name, maxlength: 40 });
    const jvm = h('textarea', { class: 'input', placeholder: 'Vacío = usar los argumentos globales' }, inst.jvmArgs || '');

    const save = h('button', { class: 'btn btn-primary btn-accent btn-sm', onclick: async () => {
      const saved = await run(() => api.instances.update(inst.id, {
        name: name.value,
        ramMb: override.checked ? Number(ram.value) : null,
        jvmArgs: jvm.value.trim() || null,
      }));
      if (saved) {
        const idx = S.instances.findIndex((i) => i.id === inst.id);
        S.instances[idx] = { ...S.instances[idx], ...saved };
        toast('Ajustes guardados', 'success');
        renderList();
        renderStage();
      }
    } }, 'Guardar cambios');

    const del = h('button', { class: 'btn btn-danger btn-sm', onclick: () => deleteInstanceFlow(inst) }, 'Borrar instancia');

    const iconBtn = h('button', { class: 'btn btn-ghost btn-sm', onclick: () => openIconPicker(inst) }, 'Cambiar icono');
    const dup = h('button', { class: 'btn btn-ghost btn-sm', onclick: () => duplicateInstanceFlow(inst) }, 'Duplicar');
    container.append(h('div', { class: 'panel' },
      h('div', { class: 'panel-head' }, h('div', {}, h('h3', { text: 'Ajustes de la instancia' })), h('div', { class: 'row-actions' }, iconBtn, dup)),
      h('div', { class: 'form-grid' },
        h('div', { class: 'field' }, h('label', { text: 'Nombre' }), name),
        h('div', { class: 'field' }, h('label', { text: 'Versión' }),
          h('input', { class: 'input', value: `${inst.mcVersion} · ${loaderLabel(inst)}`, disabled: true })),
        h('div', { class: 'field full' },
          h('label', { class: 'check' }, override, 'Usar RAM propia para esta instancia'),
          h('div', { class: 'range-row' }, ram, ramLabel),
          h('span', { class: 'hint', text: `Si está desactivado, se usan los ajustes globales (${globalRam} MB).` }),
        ),
        h('div', { class: 'field full' }, h('label', { text: 'Argumentos extra de Java' }), jvm),
      ),
      h('div', { class: 'form-actions' }, del, save),
    ));
  }

  // ---------- Pestaña: registro ----------

  function renderLog(container, inst) {
    const text = S.logs.get(inst.id) || 'Aquí aparecerá la salida del juego cuando lo lances.';
    const pre = h('pre', { class: 'console', id: 'consoleBox' }, text);
    const clear = h('button', { class: 'btn btn-ghost btn-sm', onclick: () => { S.logs.delete(inst.id); renderStage(); } }, 'Limpiar');
    container.append(h('div', { class: 'panel' },
      h('div', { class: 'panel-head' }, h('h3', { text: 'Registro del juego' }), clear),
      pre,
    ));
    pre.scrollTop = pre.scrollHeight;
  }

  function appendLog(id, text) {
    const prev = S.logs.get(id) || '';
    let next = prev + text;
    if (next.length > 300000) next = next.slice(next.length - 300000);
    S.logs.set(id, next);
    const box = $('#consoleBox');
    if (box && selected() && selected().id === id && S.tab === 'registro') {
      box.textContent = next;
      box.scrollTop = box.scrollHeight;
    }
  }

  // ---------- Acciones ----------

  function selectInstance(id) {
    S.view = 'instance';
    S.selectedId = id;
    renderList();
    renderStage();
  }

  const onPlayToggle = () => startOrStop(null);

  async function startOrStop(serverId = null, friendAddress = null) {
    const inst = selected();
    if (!inst) return;
    if (S.playing.has(inst.id)) {
      if (serverId || friendAddress) return toast('Esa instancia ya está abierta. Ciérrala antes de unirte a un servidor.', 'warn');
      await run(() => api.play.stop(inst.id));
      return;
    }
    const acc = currentAccount();
    if (!acc) {
      toast('Añade una cuenta para jugar', 'warn');
      return openAccounts();
    }
    if (S.busy) return toast('Ya hay una instancia preparándose', 'warn');

    S.failedId = null;
    S.busy = { id: inst.id, label: 'Preparando...', current: 0, total: 0 };
    updatePlayUI();
    const result = await run(() => (friendAddress
      ? api.social.unirse(inst.id, acc.uuid, friendAddress)
      : api.play.start(inst.id, acc.uuid, serverId)));
    if (result === undefined) {
      S.busy = null;
      updatePlayUI();
    }
  }

  const STAGE_LABEL = {
    java: 'Preparando Java',
    client: 'Descargando cliente',
    libraries: 'Descargando librerías',
    assets: 'Descargando assets',
    loader: 'Instalando loader',
    modpack: 'Descargando modpack',
  };

  api.play.onEvent((ev) => {
    const id = ev.id;
    if (ev.type === 'progress') {
      if (S.busy && S.busy.id === id) {
        S.busy = {
          ...S.busy,
          label: ev.label || STAGE_LABEL[ev.stage] || 'Preparando...',
          current: ev.current ?? 0,
          total: ev.total ?? 0,
        };
        updatePlayUI();
      }
    } else if (ev.type === 'started') {
      S.busy = null;
      S.playing.add(id);
      appendLog(id, '— Minecraft iniciado —\n');
      toast('Minecraft en marcha. ¡A jugar!', 'success');
      renderList();
      renderStage();
    } else if (ev.type === 'log') {
      appendLog(id, ev.text);
    } else if (ev.type === 'exit') {
      S.playing.delete(id);
      appendLog(id, `\n— El juego se cerró (código ${ev.code}) —\n`);
      if (ev.code !== 0) S.failedId = id;
      if (ev.code !== 0) toast(`El juego se cerró con código ${ev.code}. Revisa el registro.`, 'error', 7000);
      else toast('Juego cerrado', 'info');
      renderList();
      renderStage();
    } else if (ev.type === 'error') {
      S.busy = null;
      S.failedId = id;
      S.playing.delete(id);
      toast(ev.message, 'error', 7000);
      renderList();
      renderStage();
    }
  });

  // ---------- Actualizacion del launcher (barra de progreso) ----------

  const updateBox = h('div', { class: 'update-box hidden', id: 'updateBox' });
  $('#accountBox').before(updateBox);

  function renderUpdate(st) {
    updateBox.replaceChildren();
    if (!st || (st.state !== 'downloading' && st.state !== 'ready')) {
      updateBox.classList.add('hidden');
      return;
    }
    updateBox.classList.remove('hidden');
    if (st.state === 'downloading') {
      const pct = Math.max(0, Math.min(100, st.percent || 0));
      updateBox.append(
        h('div', { class: 'update-title', text: st.version ? `Descargando la versión ${st.version}` : 'Descargando actualización' }),
        h('div', { class: 'progress-label' }, h('span', { text: 'Solo se baja lo que cambió' }), h('span', { text: `${Math.round(pct)}%` })),
        h('div', { class: 'bar' }, h('i', { style: `width:${pct.toFixed(1)}%` })),
      );
    } else {
      updateBox.append(
        h('div', { class: 'update-title', text: `Versión ${st.version} lista` }),
        h('button', {
          class: 'btn btn-primary btn-accent btn-sm',
          onclick: async () => {
            if (S.playing.size > 0 && !(await confirmBox('Hay un juego abierto', 'Si actualizas ahora, el launcher se reiniciará con Minecraft abierto. Mejor cierra el juego primero.', 'Actualizar igual', true))) return;
            api.app.installUpdate().catch((e) => toast(e.message, 'error'));
          },
        }, 'Reiniciar y actualizar'),
        h('div', { class: 'hint', text: 'Se instala en segundos y el launcher se vuelve a abrir. Si no, se instala al cerrarlo.' }),
        st.notes ? h('button', { class: 'btn btn-ghost btn-sm', onclick: () => openModal((card) => card.append(
          h('h3', { text: `Novedades de la versión ${st.version}` }),
          h('p', { class: 'sub', style: 'white-space:pre-wrap;max-height:50vh;overflow:auto', text: st.notes }),
          h('div', { class: 'form-actions' }, h('button', { class: 'btn btn-ghost', onclick: closeModal }, 'Cerrar')),
        )) }, 'Ver novedades') : null,
      );
    }
  }
  // Alerta de actualizacion: una ventana visible (una vez por version y estado, en cada sesion).
  const alertedUpdates = new Set();

  function alertUpdate(st) {
    if (!st || !st.version) return;
    const key = `${st.state}:${st.version}`;
    if (alertedUpdates.has(key)) return;
    // No interrumpe otra ventana abierta ni una partida en curso: se avisa en el siguiente cambio de estado.
    if (!modal.classList.contains('hidden') || S.playing.size > 0) return;
    if (st.state === 'downloading') {
      alertedUpdates.add(key);
      openModal((card) => card.append(
        h('h3', { text: 'Hay una actualización nueva' }),
        h('p', { class: 'sub', text: `La versión ${st.version} del launcher está disponible. Se está descargando en segundo plano; te avisaremos cuando esté lista para instalar.` }),
        h('div', { class: 'form-actions' }, h('button', { class: 'btn btn-primary btn-accent', onclick: closeModal }, 'Entendido')),
      ));
    } else if (st.state === 'ready') {
      alertedUpdates.add(key);
      openModal((card) => card.append(
        h('h3', { text: `La versión ${st.version} está lista` }),
        h('p', { class: 'sub', text: 'Reinicia el launcher para actualizar. Tarda unos segundos y se vuelve a abrir solo. Si eliges "Más tarde", se instalará al cerrarlo.' }),
        st.notes ? h('p', { class: 'sub', style: 'white-space:pre-wrap;max-height:30vh;overflow:auto', text: st.notes }) : null,
        h('div', { class: 'form-actions' },
          h('button', { class: 'btn btn-ghost', onclick: closeModal }, 'Más tarde'),
          h('button', {
            class: 'btn btn-primary btn-accent',
            onclick: () => { closeModal(); api.app.installUpdate().catch((e) => toast(e.message, 'error')); },
          }, 'Actualizar ahora')),
      ));
    }
  }

  function onUpdateStatus(st) {
    renderUpdate(st);
    alertUpdate(st);
  }
  api.app.onUpdate(onUpdateStatus);
  api.app.updateStatus().then(onUpdateStatus).catch(() => {});

  api.tasks.onProgress((p) => {
    const bar = $('#createBar');
    if (!bar) return;
    const label = $('#createLabel');
    label.textContent = p.label || STAGE_LABEL[p.stage] || 'Preparando...';
    if (p.total > 0) {
      bar.classList.remove('indeterminate');
      bar.firstChild.style.width = `${Math.min(100, (p.current / p.total) * 100).toFixed(1)}%`;
    } else {
      bar.classList.add('indeterminate');
    }
  });

  // ---------- Modal: crear instancia ----------

  async function openCreate() {
    if (!S.versions) {
      S.versions = await run(() => api.versions.list({ includeSnapshots: true }));
      if (!S.versions) return;
    }
    const seg = (name, value, label, desc, mark, cls) => h('label', { class: 'seg-opt' },
      h('input', { type: 'radio', name, value, checked: value === 'vanilla' }),
      h('div', {},
        h('span', { class: `dot ${cls}`, text: mark }),
        h('span', {}, h('b', { text: label }), h('small', { text: desc })),
      ),
    );

    openModal((card) => {
      const nameInput = h('input', { class: 'input', value: 'Mi instancia', maxlength: 40 });
      const snap = h('input', { type: 'checkbox' });
      const mcSelect = h('select', { class: 'input' });
      const fabricSelect = h('select', { class: 'input' });
      const loaderLabelEl = h('label', { text: 'Versión del loader' });
      const fabricField = h('div', { class: 'field hidden' }, loaderLabelEl, fabricSelect);
      const ramCheck = h('input', { type: 'checkbox' });
      const ram = h('input', { type: 'range', min: 1024, max: 16384, step: 256, value: S.settings.ramMb, disabled: true });
      const ramLabel = h('span', { class: 'range-val', text: `${S.settings.ramMb} MB` });
      ram.addEventListener('input', () => { ramLabel.textContent = `${ram.value} MB`; });
      ramCheck.addEventListener('change', () => { ram.disabled = !ramCheck.checked; });

      const bar = h('div', { class: 'bar indeterminate', id: 'createBar' }, h('i'));
      const createLabel = h('span', { id: 'createLabel' }, 'Preparando...');
      const progressBox = h('div', { class: 'progress hidden', id: 'createProgress' },
        h('div', { class: 'progress-label' }, createLabel), bar);
      const cancel = h('button', { class: 'btn btn-ghost', onclick: closeModal }, 'Cancelar');
      const create = h('button', { class: 'btn btn-primary btn-accent' }, 'Crear');

      const fillMc = () => {
        mcSelect.replaceChildren();
        for (const v of S.versions) {
          if (!snap.checked && v.type !== 'release') continue;
          mcSelect.append(h('option', { value: v.id }, `${v.id}${v.type === 'release' ? '' : ' (snapshot)'}`));
        }
      };
      let fabricReq = 0;
      const chosenLoader = () => loaderInputs.find((i) => i.checked).value;
      const fillFabric = async () => {
        const req = ++fabricReq;
        const loader = chosenLoader();
        loaderLabelEl.textContent = `Versión de ${LOADER_NAMES[loader]}`;
        fabricSelect.replaceChildren(h('option', {}, 'Cargando...'));
        const list = await run(() => api.versions.loader(loader, mcSelect.value));
        if (req !== fabricReq) return;
        fabricSelect.replaceChildren();
        if (!list || list.length === 0) {
          fabricSelect.append(h('option', { value: '' }, `Sin versiones de ${LOADER_NAMES[loader]} para esta versión`));
          return;
        }
        for (const l of list) {
          fabricSelect.append(h('option', { value: l.version }, `${l.label}${l.note ? ` (${l.note})` : ''}`));
        }
        const pick = list.find((l) => l.note === 'recomendada') || list.find((l) => !l.note) || list[0];
        fabricSelect.value = pick.version;
      };

      const loaderInputs = [];
      const loaderGroup = h('div', { class: 'seg four' },
        seg('loader', 'vanilla', 'Vanilla', 'Juego oficial, sin mods', 'VN', ''),
        seg('loader', 'fabric', 'Fabric', 'Ligero, muchos mods', 'FB', ''),
        seg('loader', 'forge', 'Forge', 'Mods clásicos y modpacks', 'FG', ''),
        seg('loader', 'neoforge', 'NeoForge', 'Sucesor moderno de Forge', 'NF', ''),
      );
      loaderGroup.querySelectorAll('input').forEach((i) => loaderInputs.push(i));
      loaderGroup.addEventListener('change', () => {
        const needs = chosenLoader() !== 'vanilla';
        fabricField.classList.toggle('hidden', !needs);
        if (needs) fillFabric();
      });
      mcSelect.addEventListener('change', () => {
        if (chosenLoader() !== 'vanilla') fillFabric();
      });
      snap.addEventListener('change', () => { fillMc(); });
      fillMc();

      create.addEventListener('click', async () => {
        const loader = chosenLoader();
        const data = {
          name: nameInput.value,
          mcVersion: mcSelect.value,
          loader,
          loaderVersion: loader === 'vanilla' ? null : fabricSelect.value,
          ramMb: ramCheck.checked ? Number(ram.value) : null,
        };
        if (loader !== 'vanilla' && !data.loaderVersion) return toast(`Elige una versión de ${LOADER_NAMES[loader]}`, 'warn');
        modal.dataset.locked = '1';
        create.disabled = true;
        cancel.disabled = true;
        progressBox.classList.remove('hidden');
        createLabel.textContent = 'Preparando...';
        try {
          const inst = await api.instances.create(data);
          S.instances = await api.instances.list();
          S.selectedId = inst.id;
          S.tab = 'mods';
          S.view = 'instance';
          closeModal();
          toast(`Instancia "${inst.name}" lista`, 'success');
          renderAll();
        } catch (err) {
          toast(err.message, 'error', 8000);
          S.instances = await run(() => api.instances.list()) || S.instances;
          renderAll();
          create.disabled = false;
          cancel.disabled = false;
        } finally {
          delete modal.dataset.locked;
        }
      });

      card.append(
        h('h3', { text: 'Nueva instancia' }),
        h('p', { class: 'sub', text: 'Elige versión y loader. Forge y NeoForge tardan un poco más en instalarse la primera vez.' }),
        h('div', { class: 'form-grid' },
          h('div', { class: 'field full' }, h('label', { text: 'Nombre' }), nameInput),
          h('div', { class: 'field' }, h('label', { text: 'Versión de Minecraft' }), mcSelect),
          h('div', { class: 'field' }, h('label', { text: 'Mostrar snapshots' }),
            h('label', { class: 'check', style: 'height:42px' }, snap, 'Incluir versiones de prueba')),
          h('div', { class: 'field full' }, h('label', { text: 'Loader' }), loaderGroup),
          fabricField,
          h('div', { class: 'field full' },
            h('label', { class: 'check' }, ramCheck, 'RAM propia para esta instancia'),
            h('div', { class: 'range-row' }, ram, ramLabel)),
        ),
        h('div', { class: 'form-actions' }, progressBox, cancel, create),
      );
    });
  }

  // ---------- Modal: ajustes globales ----------

  function openGlobalSettings() {
    openModal((card) => {
      const ram = h('input', { type: 'range', min: 1024, max: 16384, step: 256, value: S.settings.ramMb });
      const ramLabel = h('span', { class: 'range-val', text: `${S.settings.ramMb} MB` });
      ram.addEventListener('input', () => { ramLabel.textContent = `${ram.value} MB`; });
      const javaPath = h('input', { class: 'input', value: S.settings.javaPath || '', placeholder: 'Automático (se descarga Java si hace falta)' });
      const jvm = h('textarea', { class: 'input' }, S.settings.jvmArgs || '');
      const socialApi = h('input', { class: 'input', value: S.settings.socialApi || '', placeholder: 'Vacío = la dirección que trae el launcher' });
      const save = h('button', { class: 'btn btn-primary btn-accent', onclick: async () => {
        const next = await run(() => api.settings.set({
          ramMb: Number(ram.value),
          javaPath: javaPath.value.trim(),
          jvmArgs: jvm.value.trim(),
          socialApi: socialApi.value.trim(),
        }));
        if (next) {
          S.settings = next;
          toast('Ajustes globales guardados', 'success');
          closeModal();
          await socialInit().catch(() => {});
          renderStage();
        }
      } }, 'Guardar');
      const versionLabel = h('span', { class: 'hint', text: 'Versión actual: ...' });
      api.app.version().then((v) => { versionLabel.textContent = `Versión actual: ${v}`; }).catch(() => {});
      const updateBtn = h('button', { class: 'btn btn-ghost btn-sm' }, 'Buscar actualizaciones');
      updateBtn.addEventListener('click', async () => {
        updateBtn.disabled = true;
        updateBtn.textContent = 'Buscando...';
        const res = await run(() => api.app.checkUpdate());
        updateBtn.disabled = false;
        updateBtn.textContent = 'Buscar actualizaciones';
        if (!res) return;
        if (res.status === 'available') toast(`Hay una versión nueva (${res.version}). Se descarga en segundo plano; verás el avance abajo a la izquierda.`, 'success', 8000);
        else if (res.status === 'none') toast('Ya tienes la última versión', 'info');
        else if (res.status === 'dev') toast(res.message, 'warn', 7000);
        else toast(`No se pudo comprobar: ${res.message}`, 'error', 8000);
      });
      const updateRow = h('div', { style: 'display:flex;align-items:center;gap:14px;flex-wrap:wrap' }, updateBtn, versionLabel);
      card.append(
        h('h3', { text: 'Ajustes globales' }),
        h('p', { class: 'sub', text: 'Valores por defecto para todas las instancias.' }),
        h('div', { class: 'form-grid' },
          h('div', { class: 'field full' }, h('label', { text: 'Memoria RAM' }), h('div', { class: 'range-row' }, ram, ramLabel)),
          h('div', { class: 'field full' }, h('label', { text: 'Ruta de Java (opcional)' }), javaPath),
          h('div', { class: 'field full' }, h('label', { text: 'Argumentos de Java' }), jvm),
          h('div', { class: 'field full' }, h('label', { text: 'Servidor de amigos (avanzado)' }), socialApi,
            h('span', { class: 'hint', text: 'Solo para probar tu propio servidor de amigos. Debe empezar con https://' })),
        ),
        h('div', { class: 'field full' }, h('label', { text: 'Actualizaciones' }), updateRow),
        h('div', { class: 'form-actions' }, h('button', { class: 'btn btn-ghost', onclick: closeModal }, 'Cancelar'), save),
      );
    });
  }


  // ---------- Portapapeles ----------

  async function copyText(text) {
    try {
      await api.clipboard.write(text);
      toast('Copiado al portapapeles', 'success', 2500);
    } catch (err) {
      toast(err.message || 'No se pudo copiar', 'error');
    }
  }


  // ---------- Pestaña: mundos y copias de seguridad ----------

  async function renderWorlds(container, inst) {
    const wrap = h('div', { class: 'panel' },
      h('div', { class: 'panel-head' }, h('h3', { text: 'Mundos y copias de seguridad' }),
        h('div', { class: 'row-actions' },
          h('button', { class: 'btn btn-ghost btn-sm', onclick: () => run(() => api.backups.openFolder(inst.id)) }, 'Abrir carpeta de copias'))),
      h('div', { class: 'hint', text: 'Copia un mundo cuando quieras y vuelve a ese punto con un clic. Al restaurar, el mundo actual no se borra: se guarda aparte. Cierra el juego antes de copiar o restaurar.' }),
    );
    container.append(wrap);
    const worldsBox = h('div', { class: 'mod-list', style: 'margin-top:14px' }, skeleton(3, 'Cargando mundos...'));
    const backupsBox = h('div', { class: 'mod-list', style: 'margin-top:8px' });
    wrap.append(h('h4', { text: 'Mundos', style: 'margin:16px 0 0' }), worldsBox, h('h4', { text: 'Copias guardadas', style: 'margin:16px 0 0' }), backupsBox);

    const load = async () => {
      const worlds = await run(() => api.backups.worlds(inst.id));
      const list = await run(() => api.backups.list(inst.id));
      if (S.selectedId !== inst.id || S.tab !== 'mundos') return;
      worldsBox.replaceChildren();
      if (!worlds || !worlds.length) worldsBox.append(h('p', { class: 'hint', text: 'Esta instancia todavía no tiene mundos de un solo jugador.' }));
      for (const w of worlds || []) {
        worldsBox.append(h('div', { class: 'mod' },
          h('span', { class: 'mod-icon', text: 'MUN' }),
          h('span', { class: 'mod-name', text: w.name }),
          h('button', { class: 'btn btn-ghost btn-sm', onclick: async () => {
            if (await runOk(() => api.backups.create(inst.id, w.name))) { toast(`Copia de "${w.name}" creada`, 'success'); load(); }
          } }, 'Copiar ahora'),
        ));
      }
      backupsBox.replaceChildren();
      if (!list || !list.length) backupsBox.append(h('p', { class: 'hint', text: 'Todavía no hay copias.' }));
      for (const b of list || []) {
        backupsBox.append(h('div', { class: 'mod' },
          h('span', { class: 'mod-icon', text: 'BAK' }),
          h('span', { class: 'mod-name', text: `${b.world} · ${b.when.replace('_', ' ').replace(/-(\d\d)-(\d\d)$/, ':$1:$2')}`, title: b.id }),
          h('span', { class: 'mod-size', text: fmtSize(b.size) }),
          h('button', { class: 'btn btn-ghost btn-sm', onclick: async () => {
            const ok = await confirmBox('Restaurar copia', `Se volverá al estado de "${b.world}" de ${b.when}. El mundo actual se guarda aparte, no se borra.`, 'Restaurar');
            if (!ok) return;
            const r = await run(() => api.backups.restore(inst.id, b.id));
            if (r) { toast(r.previous ? `Restaurado. El anterior quedó como "${r.previous}"` : 'Restaurado', 'success', 7000); load(); }
          } }, 'Restaurar'),
          h('button', { class: 'mini-btn', title: 'Eliminar copia', 'aria-label': 'Eliminar copia', onclick: async () => {
            const ok = await confirmBox('Eliminar copia', 'Esta copia se borrará y no se puede recuperar. ¿Seguro?', 'Eliminar', true);
            if (ok && await runOk(() => api.backups.remove(inst.id, b.id))) load();
          } }, svgIcon(SVG_TRASH)),
        ));
      }
    };
    load();
  }

  // ---------- Modal: añadir o editar un servidor ----------

  function openServerForm(server) {
    openModal((card) => {
      const name = h('input', { class: 'input', placeholder: 'Nombre (ej. Mi servidor)', value: server ? server.name : '' });
      const address = h('input', { class: 'input', placeholder: 'Dirección (ej. play.ejemplo.com o play.ejemplo.com:25565)', value: server ? (server.port === 25565 ? server.host : `${server.host}:${server.port}`) : '' });
      const desc = h('input', { class: 'input', placeholder: 'Descripción (opcional)', value: server ? (server.description || '') : '' });
      card.append(
        h('h3', { text: server ? 'Editar servidor' : 'Añadir servidor' }),
        h('div', { style: 'display:grid;gap:10px;margin:12px 0' }, name, address, desc),
        h('div', { class: 'form-actions' },
          h('button', { class: 'btn btn-ghost', onclick: closeModal }, 'Cancelar'),
          h('button', { class: 'btn btn-primary btn-accent', onclick: async () => {
            const data = { name: name.value, address: address.value, description: desc.value };
            const ok = await runOk(() => (server ? api.servers.update(server.id, data) : api.servers.add(data)));
            if (ok) { closeModal(); renderStage(); }
          } }, 'Guardar'),
        ),
      );
    });
  }

  // ---------- Vista: servidores ----------

  async function renderServers() {
    const refresh = h('button', { class: 'btn btn-ghost btn-sm' }, 'Actualizar estado');
    const listEl = h('div', { class: 'server-list' });
    stage.append(
      h('section', { class: 'hero' },
        h('img', { class: 'hero-logo', src: 'assets/logo-512.png', alt: '' }),
        h('div', { class: 'hero-kicker', text: 'SERVIDORES' }),
        h('h1', { class: 'hero-title', text: 'Servidores de SaGang' }),
        h('p', { class: 'hint', style: 'max-width:520px', text: 'Elige una instancia y entra directo al servidor, sin escribir la IP. En Minecraft 1.20 o superior se conecta solo; en versiones antiguas también.' }),
        h('div', { class: 'row-actions', style: 'margin-top:14px' }, refresh,
          h('button', { class: 'btn btn-ghost btn-sm', onclick: () => openServerForm(null) }, '+ Añadir servidor')),
      ),
      listEl,
    );
    const servers = await run(() => api.servers.list());
    if (S.view !== 'servers' || !servers) return;
    const statusEls = new Map();
    for (const s of servers) {
      const status = h('span', { class: 'status', text: 'Consultando...' });
      const motd = h('div', { class: 'server-motd' });
      const signal = h('span', { class: 'ping-bars', title: 'Calidad de la conexión', 'aria-hidden': 'true' }, h('i'), h('i'), h('i'), h('i'));
      const fill = h('i');
      const players = h('div', { class: 'players-bar hidden' }, fill);
      statusEls.set(s.id, { status, motd, signal, players, fill });
      const select = h('select', { class: 'input' }, ...S.instances.map((i) => h('option', { value: i.id }, `${i.name} · ${i.mcVersion} · ${loaderLabel(i)}`)));
      if (S.selectedId) select.value = S.selectedId;
      const join = h('button', { class: 'btn btn-primary btn-accent btn-sm', disabled: !S.instances.length, onclick: () => {
        if (!select.value) return toast('Crea una instancia primero', 'warn');
        if (S.playing.has(select.value)) return toast('Esa instancia ya está abierta. Ciérrala antes de unirte a un servidor.', 'warn');
        S.selectedId = select.value;
        S.view = 'instance';
        renderList();
        renderStage();
        startOrStop(s.id);
      } }, 'Unirse');
      listEl.append(h('div', { class: 'server-card' },
        h('div', { class: 'server-top' },
          h('div', { style: 'flex:1;min-width:180px' },
            h('div', { class: 'server-name', text: s.name }),
            h('div', { class: 'server-host', text: s.port === 25565 ? s.host : `${s.host}:${s.port}` })),
          signal,
          status),
        players,
        s.description ? h('div', { class: 'server-motd', text: s.description }) : null,
        motd,
        S.instances.length
          ? h('div', { class: 'server-actions' }, select, join,
              h('button', { class: 'btn btn-ghost btn-sm', onclick: () => copyText(s.port === 25565 ? s.host : `${s.host}:${s.port}`) }, 'Copiar IP'))
          : h('div', { class: 'hint', text: 'Crea una instancia para poder unirte al servidor.' }),
        s.custom ? h('div', { class: 'server-actions' },
          h('button', { class: 'btn btn-ghost btn-sm', onclick: () => openServerForm(s) }, 'Editar'),
          h('button', { class: 'btn btn-ghost btn-sm', onclick: async () => {
            const ok = await confirmBox('Quitar servidor', `¿Quitar "${s.name}" de tu lista?`, 'Quitar', true);
            if (ok && await runOk(() => api.servers.remove(s.id))) renderStage();
          } }, 'Quitar')) : null,
      ));
    }
    const pingAll = () => {
      for (const s of servers) {
        const els = statusEls.get(s.id);
        els.status.className = 'status';
        els.status.textContent = 'Consultando...';
        api.servers.ping(s.id).then((r) => {
          if (S.mainServer && s.id === S.mainServer.id) { S.mainStatus = r && r.online ? r : { online: false }; paintMainServer(); }
          if (S.view !== 'servers') return;
          const ms = r && r.online ? r.latencyMs : null;
          els.signal.dataset.level = ms === null ? '0' : ms < 80 ? '4' : ms < 150 ? '3' : ms < 250 ? '2' : '1';
          els.players.classList.toggle('hidden', !(r && r.online && r.players && r.players.max > 0));
          if (r && r.online && r.players && r.players.max > 0) els.fill.style.width = `${Math.min(100, (r.players.online / r.players.max) * 100).toFixed(1)}%`;
          if (r && r.online) {
            els.status.className = 'status on';
            els.status.textContent = `En línea · ${r.players.online}/${r.players.max} · ${r.latencyMs} ms`;
            els.motd.textContent = r.motd ? `${r.motd}${r.version ? ` — ${r.version}` : ''}` : '';
          } else {
            els.status.className = 'status off';
            els.status.textContent = 'Sin conexión';
            els.motd.textContent = '';
          }
        }).catch(() => { els.status.className = 'status off'; els.status.textContent = 'Sin conexión'; });
      }
    };
    refresh.addEventListener('click', pingAll);
    pingAll();
  }

  // ---------- Modal: skin y capa ----------

  function textureCanvas(url, parts, w, h2, scale) {
    const canvas = document.createElement('canvas');
    canvas.width = w * scale;
    canvas.height = h2 * scale;
    const ctx = canvas.getContext('2d');
    const img = new Image();
    img.onload = () => {
      ctx.imageSmoothingEnabled = false;
      for (const p of parts) ctx.drawImage(img, p[0], p[1], p[2], p[3], 0, 0, canvas.width, canvas.height);
    };
    img.src = url;
    return canvas;
  }
  const headCanvas = (url, scale) => textureCanvas(url, [[8, 8, 8, 8], [40, 8, 8, 8]], 8, 8, scale);
  const capeCanvas = (url) => textureCanvas(url, [[1, 1, 10, 16]], 10, 16, 5);

  async function openSkins(acc) {
    S.modalKind = 'skins';
    openModal((card) => {
      card.classList.add('wide');
      card.append(h('h3', { text: `Skin y capa de ${acc.name}` }), h('p', { class: 'hint', text: 'Cargando perfil...' }));
    });
    const profile = await run(() => api.skins.profile(acc.uuid));
    if (S.modalKind !== 'skins') return;
    if (!profile) return closeModal();
    drawSkins(acc, profile);
  }

  function drawSkins(acc, profile) {
    modalCard.replaceChildren();
    const applyProfile = (next) => { if (next) { toast('Listo', 'success', 2500); drawSkins(acc, next); } };
    const variant = h('select', { class: 'input' },
      h('option', { value: 'classic' }, 'Clásico (brazos anchos)'),
      h('option', { value: 'slim' }, 'Slim (brazos finos)'));
    variant.value = profile.skin && /slim/i.test(profile.skin.variant || '') ? 'slim' : 'classic';

    const upload = h('button', { class: 'btn btn-primary btn-accent btn-sm' }, 'Subir skin (PNG)...');
    upload.addEventListener('click', async () => {
      upload.disabled = true;
      const next = await run(() => api.skins.upload(acc.uuid, variant.value));
      upload.disabled = false;
      if (next) { toast('Skin actualizada. Puede tardar un momento en verse en el juego.', 'success', 6000); drawSkins(acc, next); }
    });
    const reset = h('button', { class: 'btn btn-ghost btn-sm', onclick: async () => {
      const ok = await confirmBox('Restablecer skin', 'Se volverá a la skin por defecto de Minecraft.', 'Restablecer', true);
      if (ok) { const next = await run(() => api.skins.reset(acc.uuid)); if (next) { toast('Skin restablecida', 'success'); S.modalKind = 'skins'; openModal((c) => c.classList.add('wide')); drawSkins(acc, next); } }
    } }, 'Restablecer skin');

    const capeBtn = (cape) => {
      const active = cape ? cape.active : !profile.capes.some((c) => c.active);
      const thumb = cape && cape.url ? capeCanvas(cape.url) : h('div', { class: 'none', text: '🚫' });
      return h('button', { class: `cape-opt${active ? ' active' : ''}`, onclick: async () => {
        if (active) return;
        applyProfile(await run(() => api.skins.setCape(acc.uuid, cape ? cape.id : null)));
      } }, thumb, h('span', { text: cape ? cape.name : 'Sin capa' }));
    };

    const preview = h('div', { class: 'skin-preview' },
      profile.skin && profile.skin.url ? headCanvas(profile.skin.url, 12) : h('div', { class: 'hint', text: 'Sin skin' }),
      h('div', { class: 'acc-name', text: profile.name }));

    modalCard.append(
      h('h3', { text: `Skin y capa de ${profile.name}` }),
      h('p', { class: 'sub', text: 'Los cambios se aplican a tu cuenta de Minecraft y se ven en todos los servidores.' }),
      h('div', { class: 'skin-layout' }, preview,
        h('div', { class: 'skin-side' },
          h('div', { class: 'field' }, h('label', { text: 'Subir una skin nueva' }), variant,
            h('span', { class: 'hint', text: 'PNG de 64x64 píxeles (o 64x32), máximo 1 MB.' })),
          h('div', { class: 'row-actions' }, upload, reset),
          h('div', { class: 'field' }, h('label', { text: 'Capa' }),
            profile.capes.length
              ? h('div', { class: 'cape-grid' }, capeBtn(null), ...profile.capes.map(capeBtn))
              : h('span', { class: 'hint', text: 'Esta cuenta no tiene capas. Se desbloquean con eventos oficiales de Minecraft (por ejemplo las de Minecon o las de Migrator).' })),
        )),
      h('div', { class: 'form-actions' }, h('button', { class: 'btn btn-ghost', onclick: () => { S.modalKind = null; closeModal(); openAccounts(); } }, 'Volver')),
    );
  }
  const openSkinsAgain = (acc, profile) => drawSkins(acc, profile);

  // ---------- Modal: cuentas ----------

  const accountLabel = () => 'Cuenta Microsoft';

  function openAccounts() {
    S.modalKind = 'accounts';
    openModal((card) => {
      const accounts = S.settings.accounts || [];
      const active = currentAccount();
      const rows = accounts.length
        ? accounts.map((acc) => h('div', { class: `acc-row${active && acc.uuid === active.uuid ? ' active' : ''}` },
            avatarEl(acc.name),
            h('span', { class: 'acc-text' },
              h('span', { class: 'acc-name', text: acc.name }),
              h('span', { class: 'acc-type', text: accountLabel(acc) })),
            h('button', { class: 'btn btn-ghost btn-sm', onclick: () => openSkins(acc) }, 'Skin y capa'),
            h('button', { class: 'btn btn-ghost btn-sm', onclick: async () => {
              const next = await run(() => api.settings.set({ lastAccount: acc.uuid }));
              if (next) { S.settings = next; renderAccount(); openAccounts(); }
            } }, active && acc.uuid === active.uuid ? 'Activa' : 'Usar'),
            h('button', { class: 'mini-btn', title: 'Quitar', 'aria-label': 'Quitar cuenta', onclick: async () => {
              const next = await run(() => api.accounts.remove(acc.uuid));
              if (next) { S.settings = next; renderAccount(); openAccounts(); }
            } }, svgIcon(SVG_TRASH)),
          ))
        : [h('p', { class: 'hint', text: 'Todavía no hay cuentas.' })];

      // Bloque del código de Microsoft (aparece mientras se espera la aprobación en el navegador).
      const authBlock = S.authCode
        ? h('div', { class: 'panel', style: 'margin-bottom:16px;text-align:center' },
            h('div', { class: 'hint', text: 'Se abrió Microsoft en tu navegador. Cuando te pida el código, pégalo con Ctrl+V: ya está copiado.' }),
            h('button', { class: 'code-box', title: 'Clic para copiar', onclick: () => copyText(S.authCode.userCode) }, S.authCode.userCode),
            h('div', { class: 'row-actions', style: 'justify-content:center' },
              h('button', { class: 'btn btn-primary btn-accent btn-sm', onclick: () => copyText(S.authCode.userCode) }, 'Copiar código'),
              h('button', { class: 'btn btn-ghost btn-sm', onclick: () => api.accounts.cancelMicrosoft().catch(() => {}) }, 'Cancelar')),
          )
        : null;

      const msBtn = h('button', { class: 'btn btn-primary btn-accent', disabled: !!S.authCode, onclick: async () => {
        S.authCode = null;
        const next = await run(() => api.accounts.loginMicrosoft());
        S.authCode = null;
        if (next) {
          S.settings = next;
          toast('Cuenta Microsoft añadida', 'success');
          renderAccount();
        }
        if (S.modalKind === 'accounts') openAccounts();
      } }, 'Iniciar sesión con Microsoft');

      card.append(
        h('h3', { text: 'Cuentas' }),
        h('p', { class: 'sub', text: 'SaGang Launcher es solo para cuentas premium: inicia sesión con la cuenta Microsoft que tiene Minecraft Java.' }),
        authBlock || '',
        h('div', { class: 'acc-list' }, ...rows),
        h('div', { class: 'row-actions', style: 'margin-bottom:18px' }, msBtn),
        h('div', { class: 'form-actions' }, h('button', { class: 'btn btn-ghost', onclick: () => { S.modalKind = null; closeModal(); } }, 'Cerrar')),
      );
    });
  }

  api.accounts.onAuthCode((info) => {
    S.authCode = info;
    if (S.modalKind === 'accounts') openAccounts();
  });

  // ---------- Render general ----------

  function renderAll() {
    renderAccount();
    renderList();
    renderStage();
  }

  async function init() {
    S.settings = await api.settings.get();
    S.instances = await api.instances.list();
    S.playing = new Set(S.instances.filter((i) => i.running).map((i) => i.id));
    if (!S.selectedId && S.instances[0]) S.selectedId = S.instances[0].id;
    renderAll();
    loadMainServer();
    socialInit().catch(() => {});
    api.app.version().then((v) => { if (v) $('#appVersion').textContent = `v${v}`; }).catch(() => {});
  }

  // ---------- Amigos y perfil SaGang ----------
  // Todo está apagado hasta que haya servidor de amigos y el jugador active su perfil a mano.

  S.social = { disponible: false, uuid: null, activo: false, perfil: null };

  // Ajustes de privacidad que muestra el perfil (cada fase agrega los suyos).
  const PRIV_UI = [
    { key: 'recibirSolicitudes', label: 'Recibir solicitudes de amistad', isOn: (v) => v === true, toValue: (on) => on,
      sub: (v) => (v ? 'De cualquier jugador con perfil SaGang' : 'Apagado: nadie puede mandarte solicitudes') },
    { key: 'mostrarConectado', label: 'Mostrar que estoy conectado', isOn: (v) => v === true, toValue: (on) => on,
      sub: (v) => (v ? 'Solo tus amigos lo ven' : 'Apagado: tus amigos te ven desconectado') },
    { key: 'mostrarServidor', label: 'Mostrar en qué servidor juego', isOn: (v) => v === true, toValue: (on) => on,
      sub: (v) => (v ? 'Tus amigos ven el servidor y pueden unirse. Nunca se muestran IP ni partidas LAN.' : 'Apagado: tus amigos ven solo «Jugando»') },
    { key: 'mostrarRedes', label: 'Mostrar mis cuentas conectadas', isOn: (v) => v === true, toValue: (on) => on,
      sub: (v) => (v ? 'Solo tus amigos las ven' : 'Apagado: nadie ve tus cuentas conectadas') },
    { key: 'chatActivo', label: 'Chat con amigos', isOn: (v) => v === true, toValue: (on) => on,
      sub: (v) => (v ? 'Solo con amigos que también lo activaron. Los mensajes se borran a los 7 días.' : 'Apagado: nadie puede escribirte') },
  ];

  // Estados que elige el jugador (fase 6).
  const ESTADOS_UI = [
    ['activo', 'Activo', 'Tus amigos te ven conectado'],
    ['ausente', 'Ausente', 'Te ven conectado, pero ausente'],
    ['ocupado', 'Ocupado', 'Te ven conectado y ocupado'],
    ['invisible', 'Invisible', 'Te ven desconectado'],
  ];

  function statusPicker(acc) {
    const perfil = S.social.perfil;
    if (!perfil || !perfil.privacidad || !('disponibilidad' in perfil.privacidad)) return null;
    const actual = perfil.privacidad.disponibilidad || 'activo';
    const row = h('div', { class: 'status-picker', role: 'radiogroup', 'aria-label': 'Tu estado' });
    // Marca la opción elegida en su lugar, sin volver a dibujar la página.
    const marcar = (valor) => {
      for (const b of row.children) {
        const on = b.dataset.estado === valor;
        b.classList.toggle('on', on);
        b.setAttribute('aria-checked', String(on));
      }
    };
    let cambiando = false;
    for (const [key, label, sub] of ESTADOS_UI) {
      const b = h('button', { class: `status-opt${key === actual ? ' on' : ''}`, role: 'radio', 'aria-checked': String(key === actual), 'data-estado': key, title: sub, onclick: async () => {
        const antes = S.social.perfil.privacidad.disponibilidad || 'activo';
        if (key === antes || cambiando) return;
        cambiando = true;
        marcar(key); // se ve al tiro; si falla, vuelve atrás
        const next = await run(() => api.social.privacidad(acc.uuid, { disponibilidad: key }));
        cambiando = false;
        if (next) S.social.perfil = next;
        else marcar(antes);
      } }, h('i', { class: `dot-status ${key}` }), label);
      row.append(b);
    }
    return h('div', { class: 'social-card' }, h('div', { class: 'social-section-title', text: 'Tu estado' }), row);
  }

  const REDES_UI = {
    twitch: { nombre: 'Twitch', letra: 'T', clase: 'red-twitch', sub: 'Tus amigos ven cuando estás en vivo' },
    kick: { nombre: 'Kick', letra: 'K', clase: 'red-kick', sub: 'Tus amigos ven cuando estás en vivo' },
    discord: { nombre: 'Discord', letra: 'D', clase: 'red-discord', sub: 'Muestra tu usuario' },
  };
  // Logo oficial de cada red (ver assets/redes/FUENTES.md). Si la red no tiene logo, queda la letra.
  function redBadge(red, mini = false, extra = {}) {
    const ui = REDES_UI[red];
    if (!ui) return h('span', { class: `red-badge${mini ? ' mini' : ''}`, text: '?', ...extra });
    return h('span', { class: `red-badge${mini ? ' mini' : ''} ${ui.clase}`, ...extra },
      h('img', { class: 'red-logo', src: `assets/redes/${red}.svg`, alt: ui.nombre, draggable: 'false' }));
  }
  let redPoll = null;

  async function socialInit() {
    S.social.disponible = !!(await api.social.disponible().catch(() => false));
    $('#btnFriends').classList.toggle('hidden', !S.social.disponible);
    if (!S.social.disponible && S.view === 'amigos') { S.view = 'instance'; renderStage(); }
    if (S.social.disponible && currentAccount()) {
      await loadSocial().catch(() => {});
      refreshBadge();
      startBadgeTimer();
    }
  }

  async function loadSocial() {
    const acc = currentAccount();
    if (!acc) return null;
    const st = await api.social.estado(acc.uuid);
    S.social = { ...S.social, uuid: acc.uuid, activo: st.activo, perfil: st.perfil };
    if (st.activo && st.nuevo) showProfileNotice(acc);
    return st;
  }

  // Aviso de la primera vez: el perfil SaGang se activó solo. Dice qué se guarda y deja borrarlo.
  function showProfileNotice(acc) {
    const key = `sagang.avisoPerfil.${acc.uuid}`;
    try { if (localStorage.getItem(key)) return; localStorage.setItem(key, String(Date.now())); } catch { /* sin almacenamiento */ }
    openModal((card) => {
      card.append(
        h('h3', { text: 'Tu perfil SaGang está activo' }),
        h('p', { class: 'sub', text: 'Con él tienes amigos, chat y tu estado en el launcher y dentro del juego.' }),
        h('div', { class: 'social-legal' },
          h('ul', {},
            h('li', { text: 'SaGang guarda tu nombre y UUID de Minecraft, tus amigos y, si los usas, tus mensajes (7 días).' }),
            h('li', { text: 'El chat viene encendido y solo tus amigos pueden escribirte. Mostrar en qué servidor juegas viene apagado.' }),
            h('li', { text: 'Tu contraseña y tu sesión de Minecraft nunca llegan a SaGang.' }))),
        h('p', { class: 'social-legal', text: 'Si tienes menos de 14 años, pídele a tu mamá, papá o a quien te cuide que lea esto contigo.' }),
        h('div', {}, h('button', { class: 'link-btn', onclick: () => run(() => api.social.verPrivacidad()) }, 'Leer el texto de privacidad')),
        h('div', { class: 'form-actions' },
          h('button', { class: 'btn btn-ghost', onclick: () => { closeModal(); openAmigos(); } }, 'Ajustes o borrar perfil'),
          h('button', { class: 'btn btn-primary btn-accent', onclick: closeModal }, 'Entendido')),
      );
    });
  }

  function openAmigos() {
    S.view = 'amigos';
    renderList();
    renderStage();
  }

  async function renderAmigos() {
    const hero = h('section', { class: 'hero' },
      h('img', { class: 'hero-logo', src: 'assets/logo-512.png', alt: '' }),
      h('div', { class: 'hero-kicker', text: 'AMIGOS' }),
      h('h1', { class: 'hero-title', text: 'Perfil SaGang' }),
      h('p', { class: 'hint', style: 'max-width:560px', text: 'Tu perfil va amarrado a tu cuenta de Minecraft y se activa solo. Puedes borrarlo cuando quieras.' }),
    );
    const grid = h('div', { class: 'social-grid solo' }, skeleton(3, 'Cargando tu perfil...'));
    stage.append(hero, grid);

    const acc = currentAccount();
    if (!acc) {
      grid.replaceChildren(h('div', { class: 'panel social-card' },
        h('h3', { text: 'Inicia sesión primero' }),
        h('p', { class: 'hint', text: 'Para usar Amigos necesitas tu cuenta de Minecraft en el launcher.' }),
        h('div', {}, h('button', { class: 'btn btn-primary btn-accent', onclick: openAccounts }, 'Agregar cuenta'))));
      return;
    }
    let st;
    try {
      st = await loadSocial();
    } catch (err) {
      if (S.view !== 'amigos') return;
      grid.replaceChildren(h('div', { class: 'panel social-card' },
        h('h3', { text: 'No se pudo cargar tu perfil' }),
        h('p', { class: 'hint', text: err.message || String(err) }),
        h('div', {}, h('button', { class: 'btn btn-ghost', onclick: () => renderStage() }, 'Reintentar'))));
      return;
    }
    if (S.view !== 'amigos') return;
    if (!st.activo) {
      grid.replaceChildren(activationCard(acc));
      return;
    }
    renderSocialActive(grid, acc);
  }

  function activationCard(acc) {
    const check = h('input', { type: 'checkbox' });
    const go = h('button', { class: 'btn btn-primary btn-accent', disabled: true }, 'Activar perfil SaGang');
    check.addEventListener('change', () => { go.disabled = !check.checked; });
    go.addEventListener('click', async () => {
      go.disabled = true;
      go.textContent = 'Comprobando con Mojang...';
      const st = await run(() => api.social.activar(acc.uuid, 'v1'));
      if (st) {
        toast('Listo, tu perfil SaGang está activo', 'success');
        renderStage();
      } else {
        go.disabled = !check.checked;
        go.textContent = 'Activar perfil SaGang';
      }
    });
    return h('div', { class: 'panel social-card' },
      h('div', { class: 'social-me' }, avatarEl(acc.name),
        h('div', {}, h('div', { class: 'social-name', text: acc.name }), h('div', { class: 'hint', text: 'Tu perfil SaGang está desactivado en esta cuenta' }))),
      h('div', { class: 'social-legal' },
        h('b', { text: 'Qué se guarda si lo activas' }),
        h('ul', {},
          h('li', { text: 'Tu nombre y UUID de Minecraft, que Mojang confirma. Tu contraseña y tu sesión de Minecraft nunca llegan a SaGang.' }),
          h('li', { text: 'Tus amigos y, si usas el chat, tus mensajes (se borran a los 7 días). Nada de correo, edad ni dirección.' }),
          h('li', { text: 'Puedes borrar tu perfil y todos sus datos cuando quieras, desde aquí mismo.' }))),
      h('p', { class: 'social-legal', text: 'Si tienes menos de 14 años, pídele a tu mamá, papá o a quien te cuide que lea esto contigo antes de activarlo.' }),
      h('div', {}, h('button', { class: 'link-btn', onclick: () => run(() => api.social.verPrivacidad()) }, 'Leer el texto de privacidad completo')),
      h('label', { class: 'social-accept' }, check, h('span', { text: 'Leí el texto de privacidad y estoy de acuerdo' })),
      h('div', {}, go),
    );
  }

  function privacyPrefs(acc) {
    const perfil = S.social.perfil;
    const items = PRIV_UI.filter((p) => perfil && perfil.privacidad && p.key in perfil.privacidad);
    if (!items.length) return null;
    const box = h('div', { class: 'social-list' });
    for (const item of items) {
      const value = perfil.privacidad[item.key];
      const input = h('input', { type: 'checkbox', checked: item.isOn(value) });
      const sub = h('small', { text: item.sub(value) });
      input.addEventListener('change', async () => {
        input.disabled = true;
        const next = await run(() => api.social.privacidad(acc.uuid, { [item.key]: item.toValue(input.checked) }));
        input.disabled = false;
        if (next) {
          S.social.perfil = next;
          sub.textContent = item.sub(next.privacidad[item.key]);
          if (item.onChange) item.onChange(next.privacidad[item.key]);
        } else {
          input.checked = !input.checked;
        }
      });
      box.append(h('div', { class: 'social-pref' },
        h('div', {}, h('b', { text: item.label }), sub),
        h('label', { class: 'switch' }, input, h('span'))));
    }
    return h('div', { class: 'social-card' }, h('div', { class: 'social-section-title', text: 'Privacidad' }), box);
  }

  function profileCard(acc) {
    const perfil = S.social.perfil;
    const borrar = h('button', { class: 'link-danger', onclick: async () => {
      const ok = await confirmBox('Borrar tu perfil SaGang',
        'Se borran tu perfil, tus amigos, tus cuentas conectadas y todo lo que SaGang guarda de ti. No se puede deshacer.', 'Borrar todo', true);
      if (!ok) return;
      if (await runOk(() => api.social.borrar(acc.uuid))) {
        toast('Tu perfil SaGang y sus datos se borraron', 'success');
        S.social = { ...S.social, activo: false, perfil: null };
        renderStage();
      }
    } }, 'Borrar mi perfil y mis datos');
    const salir = h('button', { class: 'btn btn-ghost btn-sm', onclick: async () => {
      if (await runOk(() => api.social.salir(acc.uuid))) {
        toast('Cerraste sesión en tu perfil SaGang', 'info');
        renderStage();
      }
    } }, 'Cerrar sesión del perfil');
    return h('div', { class: 'panel social-card' },
      h('div', { class: 'social-me' }, avatarEl(perfil.nombre),
        h('div', {}, h('div', { class: 'social-name', text: perfil.nombre }), h('div', { class: 'social-verified', text: 'Cuenta de Minecraft verificada' }))),
      statusPicker(acc),
      ...socialProfileExtras(acc),
      privacyPrefs(acc),
      h('div', {}, h('button', { class: 'link-btn', onclick: () => run(() => api.social.verPrivacidad()) }, 'Texto de privacidad')),
      h('div', { class: 'social-actions' }, borrar, salir),
    );
  }

  // Cuentas conectadas (Twitch, Kick y Discord), iniciando sesión en cada una.
  function socialProfileExtras(acc) {
    const perfil = S.social.perfil || {};
    const disponibles = (perfil.redesDisponibles || []).filter((r) => REDES_UI[r]);
    if (!disponibles.length) return [];
    const conectadas = new Map((perfil.redes || []).map((r) => [r.red, r]));
    const rows = disponibles.map((red) => {
      const ui = REDES_UI[red];
      const c = conectadas.get(red);
      const badge = redBadge(red);
      const main = h('div', { class: 'social-row-main' },
        h('div', { class: 'social-row-name' }, ui.nombre, c && c.enVivo ? h('span', { class: 'pill live', style: 'margin-left:8px', text: 'EN VIVO' }) : null),
        h('div', { class: `social-row-sub${c ? ' on' : ''}`, text: c ? c.nombre : ui.sub }));
      const actions = c
        ? h('div', { class: 'row-actions' },
            h('span', { class: 'hint', style: 'color:#9fe8bf', text: 'Conectada' }),
            h('button', { class: 'btn btn-ghost btn-sm', onclick: async () => {
              const next = await run(() => api.social.quitarRed(acc.uuid, red));
              if (next) { S.social.perfil = next; toast(`Quitaste ${ui.nombre} de tu perfil`, 'info'); renderStage(); }
            } }, 'Quitar'))
        : h('div', { class: 'row-actions' }, h('button', { class: `btn btn-sm btn-red ${ui.clase}`, onclick: () => connectRed(acc, red) },
            h('img', { class: 'red-logo', src: `assets/redes/${red}.svg`, alt: '', draggable: 'false' }), `Conectar ${ui.nombre}`));
      return h('div', { class: 'social-row' }, badge, main, actions);
    });
    return [h('div', { class: 'social-card' },
      h('div', { class: 'social-section-title', text: 'Cuentas conectadas' }),
      h('div', { class: 'social-list' }, ...rows),
      h('p', { class: 'social-legal', text: 'Se abre la página oficial de cada red para que inicies sesión ahí. SaGang guarda solo tu nombre en esa red, nunca tu contraseña.' }))];
  }

  async function connectRed(acc, red) {
    const ui = REDES_UI[red];
    const ok = await run(() => api.social.conectarRed(acc.uuid, red));
    if (!ok) return;
    toast(`Se abrió ${ui.nombre} en tu navegador. Acepta ahí y vuelve al launcher.`, 'info', 8000);
    // Revisa cada 3 s durante 3 minutos si la cuenta ya quedó conectada.
    if (redPoll) clearInterval(redPoll);
    const until = Date.now() + 3 * 60 * 1000;
    redPoll = setInterval(async () => {
      if (Date.now() > until || S.view !== 'amigos') { clearInterval(redPoll); redPoll = null; return; }
      const st = await api.social.estado(acc.uuid).catch(() => null);
      if (st && st.perfil && (st.perfil.redes || []).some((r) => r.red === red)) {
        clearInterval(redPoll);
        redPoll = null;
        S.social.perfil = st.perfil;
        toast(`Listo, conectaste ${ui.nombre}`, 'success');
        renderStage();
      }
    }, 3000);
  }

  function renderSocialActive(grid, acc) {
    grid.classList.remove('solo');
    grid.replaceChildren(profileCard(acc), friendsPanel(acc));
  }

  // ----- Fase 2: amigos -----

  const MOTIVOS_UI = [
    ['acoso', 'Acoso o insultos'],
    ['nombre', 'Nombre ofensivo'],
    ['trampas', 'Usa trampas'],
    ['spam', 'Spam o publicidad'],
    ['otro', 'Otro motivo'],
  ];
  let friendsTimer = null;
  let badgeTimer = null;

  function setFriendsBadge(n) {
    const badge = $('#friendsBadge');
    badge.textContent = n > 9 ? '9+' : String(n);
    badge.classList.toggle('hidden', !n);
  }

  // El contador suma solicitudes y mensajes sin leer.
  function pendientes(data) {
    return data.recibidas.length + (data.amigos || []).reduce((n, f) => n + ((f.chat && f.chat.noLeidos) || 0), 0);
  }

  async function refreshBadge() {
    const acc = currentAccount();
    if (!S.social.disponible || !S.social.activo || !acc || S.social.uuid !== acc.uuid) return setFriendsBadge(0);
    const data = await api.social.amigos(acc.uuid).catch(() => null);
    if (data) setFriendsBadge(pendientes(data));
  }

  // El contador se actualiza con la señal de cada minuto que manda el launcher.
  function startBadgeTimer() {
    if (badgeTimer) return;
    badgeTimer = api.social.onCambio((c) => { if (c && typeof c.recibidas === 'number') setFriendsBadge(c.recibidas + (c.mensajesSinLeer || 0)); });
  }

  // Lo que se muestra debajo del nombre de cada amigo.
  function friendSub(f) {
    const vivo = (f.redes || []).find((r) => r.enVivo);
    const sub = friendStateSub(f);
    if (vivo) {
      const ui = REDES_UI[vivo.red] || { nombre: vivo.red };
      sub.prepend(h('span', { class: 'pill live', text: 'EN VIVO' }), redBadge(vivo.red, true, { title: `En vivo en ${ui.nombre}${vivo.titulo ? `: ${vivo.titulo}` : ''}` }));
    }
    return sub;
  }

  function friendStateSub(f) {
    const st = f.estado || { estado: 'desconectado' };
    const disp = st.disponibilidad === 'ausente' ? 'Ausente · ' : st.disponibilidad === 'ocupado' ? 'Ocupado · ' : '';
    if (st.estado === 'jugando') {
      const parts = [st.servidor, st.version].filter(Boolean);
      return h('div', { class: 'social-row-sub on', text: disp + (parts.length ? (st.servidor ? parts.join(' · ') : `Jugando · ${parts.join(' · ')}`) : 'Jugando') });
    }
    if (st.estado === 'launcher') return h('div', { class: 'social-row-sub', text: `${disp}En el launcher` });
    return h('div', { class: 'social-row-sub', text: st.visto ? `Desconectado · ${fmtAgo(st.visto)}` : 'Desconectado' });
  }
  // Botón Unirse cuando el amigo comparte su servidor.
  function friendExtraActions(acc, f) {
    const out = [];
    const vivo = (f.redes || []).find((r) => r.enVivo && r.url);
    if (vivo) out.push(h('button', { class: 'btn btn-ghost btn-sm', title: `Ver en ${(REDES_UI[vivo.red] || {}).nombre || vivo.red}`, onclick: () => run(() => api.social.abrirRed(vivo.url)) }, 'Ver'));
    if (f.chat && f.chat.activo) {
      const n = f.chat.noLeidos || 0;
      out.push(h('button', { class: `btn btn-ghost btn-sm btn-chat${n ? ' unread' : ''}`, title: n ? `${n} mensaje${n === 1 ? '' : 's'} sin leer de ${f.nombre}` : `Mandar mensaje a ${f.nombre}`, 'aria-label': `Mensajes con ${f.nombre}`, onclick: () => openChat(acc, f) },
        svgIcon(SVG_CHAT), n ? h('span', { class: 'chat-count', text: n > 9 ? '9+' : String(n) }) : null));
    }
    const servidor = f.estado && f.estado.estado === 'jugando' && f.estado.servidor;
    if (servidor) out.push(h('button', { class: 'btn btn-primary btn-accent btn-sm', onclick: () => openJoinFriend(f) }, 'Unirse'));
    return out;
  }

  // ----- Chat con amigos (fase 6) -----
  // Solo texto, sin enlaces activos: todo se pinta con textContent.
  let chatTimer = null;
  function fmtHora(ms) {
    const d = new Date(ms);
    const hoy = new Date();
    const hora = d.toLocaleTimeString('es-CL', { hour: '2-digit', minute: '2-digit' });
    return d.toDateString() === hoy.toDateString() ? hora : `${d.toLocaleDateString('es-CL', { day: 'numeric', month: 'short' })} ${hora}`;
  }

  function openChat(acc, f) {
    let ultimo = 0;
    let enviando = false;
    const vistos = new Set();
    const list = h('div', { class: 'chat-list', role: 'log', 'aria-live': 'polite' }, h('p', { class: 'hint chat-empty', text: 'Cargando mensajes...' }));
    const input = h('input', { class: 'input', placeholder: `Escribe a ${f.nombre}`, maxlength: 300, spellcheck: 'true' });
    const counter = h('span', { class: 'hint chat-counter', text: '0/300' });
    const send = h('button', { class: 'btn btn-primary btn-accent', disabled: true }, 'Enviar');
    const stop = () => { if (chatTimer) { clearInterval(chatTimer); chatTimer = null; } };

    const pintar = (mensajes) => {
      const nuevos = mensajes.filter((m) => !vistos.has(m.id));
      if (!nuevos.length) return;
      const abajo = list.scrollHeight - list.scrollTop - list.clientHeight < 40;
      const vacio = list.querySelector('.chat-empty');
      if (vacio) vacio.remove();
      for (const m of nuevos) {
        vistos.add(m.id);
        ultimo = Math.max(ultimo, m.id);
        const fila = h('div', { class: `chat-msg${m.mio ? ' mio' : ''}` },
          h('div', { class: 'chat-bubble', text: m.texto }),
          h('div', { class: 'chat-meta' }, h('span', { text: fmtHora(m.creado) }),
            m.mio ? null : h('button', { class: 'link-btn chat-report', title: 'Reportar este mensaje', onclick: () => reportMessage(acc, f, m) }, 'Reportar')));
        list.append(fila);
      }
      if (abajo || nuevos.some((m) => m.mio)) list.scrollTop = list.scrollHeight;
    };

    const cargar = async () => {
      try {
        const data = await api.social.chat(acc.uuid, f.uuid, ultimo);
        if (!data.amigo.chatActivo) input.placeholder = `${f.nombre} apagó el chat`;
        if (!ultimo && !data.mensajes.length) list.replaceChildren(h('p', { class: 'hint chat-empty', text: 'Todavía no hay mensajes. Los mensajes se borran solos a los 7 días.' }));
        pintar(data.mensajes);
      } catch (err) {
        stop();
        list.replaceChildren(h('p', { class: 'hint chat-empty', text: err.message || String(err) }));
      }
    };

    const enviar = async () => {
      const texto = input.value.trim();
      if (!texto || enviando) return;
      enviando = true;
      send.disabled = true;
      const r = await run(() => api.social.enviarMensaje(acc.uuid, f.uuid, texto));
      enviando = false;
      if (r && r.mensaje) {
        input.value = '';
        counter.textContent = '0/300';
        pintar([r.mensaje]);
      }
      send.disabled = !input.value.trim();
      input.focus();
    };
    input.addEventListener('input', () => {
      counter.textContent = `${[...input.value].length}/300`;
      send.disabled = !input.value.trim() || enviando;
    });
    input.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); enviar(); } });
    send.addEventListener('click', enviar);

    openModal((card) => {
      card.classList.add('wide');
      card.append(
        h('div', { class: 'chat-head' },
          friendAvatar(f),
          h('div', { class: 'social-row-main' }, h('h3', { text: f.nombre }), friendStateSub(f)),
          h('button', { class: 'btn btn-ghost btn-sm', onclick: () => { stop(); closeModal(); openFriendMenu(acc, f, () => renderStage()); } }, '⋯')),
        list,
        h('div', { class: 'chat-compose' }, input, send),
        h('div', { class: 'chat-foot' }, h('span', { class: 'hint', text: 'Solo texto. No compartas contraseñas, tu dirección ni datos personales.' }), counter),
      );
    });
    const obs = new MutationObserver(() => { if (modal.classList.contains('hidden') || !document.body.contains(list)) { stop(); obs.disconnect(); } });
    obs.observe(modal, { attributes: true, attributeFilter: ['class'] });
    stop();
    cargar();
    chatTimer = setInterval(cargar, 4000);
    setTimeout(() => input.focus(), 50);
  }

  function reportMessage(acc, f, m) {
    openModal((card) => {
      let motivo = null;
      const send = h('button', { class: 'btn btn-danger', disabled: true }, 'Enviar reporte');
      const block = h('input', { type: 'checkbox', checked: true });
      const opts = MOTIVOS_UI.filter(([k]) => k !== 'nombre' && k !== 'trampas').map(([key, label]) => {
        const radio = h('input', { type: 'radio', name: 'motivo', value: key });
        radio.addEventListener('change', () => { motivo = key; send.disabled = false; });
        return h('label', { class: 'social-accept' }, radio, h('span', { text: label }));
      });
      send.addEventListener('click', async () => {
        send.disabled = true;
        if (!(await runOk(() => api.social.reportarMensaje(acc.uuid, m.id, motivo)))) { send.disabled = false; return; }
        if (block.checked) await runOk(() => api.social.bloquear(acc.uuid, f.uuid));
        closeModal();
        toast('Gracias, el equipo de SaGang revisará el mensaje', 'success');
        renderStage();
      });
      card.append(
        h('h3', { text: `Reportar mensaje de ${f.nombre}` }),
        h('div', { class: 'chat-bubble chat-quote', text: m.texto }),
        h('p', { class: 'sub', text: 'Se guarda una copia de este mensaje para que el equipo de SaGang lo revise.' }),
        h('div', { class: 'social-list' }, ...opts),
        h('label', { class: 'social-accept', style: 'margin-top:12px' }, block, h('span', { text: `Bloquear también a ${f.nombre} (borra la conversación)` })),
        h('div', { class: 'form-actions' }, h('button', { class: 'btn btn-ghost', onclick: closeModal }, 'Cancelar'), send),
      );
    });
  }

  function openJoinFriend(f) {
    const servidor = f.estado.servidor;
    if (!S.instances.length) return toast('Crea una instancia primero', 'warn');
    openModal((card) => {
      const select = h('select', { class: 'input' }, ...S.instances.map((i) => h('option', { value: i.id }, `${i.name} · ${i.mcVersion} · ${loaderLabel(i)}`)));
      // Se elige primero una instancia de la misma versión que usa el amigo.
      const same = f.estado.version && S.instances.find((i) => i.mcVersion === f.estado.version);
      select.value = same ? same.id : (S.selectedId || S.instances[0].id);
      const go = h('button', { class: 'btn btn-primary btn-accent', onclick: () => {
        if (S.playing.has(select.value)) return toast('Esa instancia ya está abierta. Ciérrala antes de unirte.', 'warn');
        closeModal();
        S.selectedId = select.value;
        S.view = 'instance';
        renderList();
        renderStage();
        startOrStop(null, servidor);
      } }, 'Entrar');
      card.append(
        h('h3', { text: `Unirte a ${f.nombre}` }),
        h('p', { class: 'sub', text: `Vas a entrar a ${servidor}${f.estado.version ? `, donde juega con la ${f.estado.version}` : ''}.` }),
        h('div', { class: 'field full' }, h('label', { text: 'Con qué instancia' }), select),
        h('div', { class: 'form-actions' }, h('button', { class: 'btn btn-ghost', onclick: closeModal }, 'Cancelar'), go),
      );
    });
  }
  // Grupos de la lista: jugando, en el launcher y desconectados.
  function groupFriends(amigos) {
    const est = (f) => (f.estado && f.estado.estado) || 'desconectado';
    const jugando = amigos.filter((f) => est(f) === 'jugando');
    const launcher = amigos.filter((f) => est(f) === 'launcher');
    const off = amigos.filter((f) => est(f) === 'desconectado');
    return [
      { titulo: `Jugando · ${jugando.length}`, items: jugando },
      { titulo: `En el launcher · ${launcher.length}`, items: launcher },
      { titulo: `Desconectados · ${off.length}`, items: off, apagado: true },
    ];
  }

  function friendAvatar(f) {
    const a = avatarEl(f.nombre);
    const dot = friendDot(f);
    if (dot) a.append(dot);
    return a;
  }
  function friendDot(f) {
    const st = (f.estado && f.estado.estado) || 'desconectado';
    const disp = f.estado && f.estado.disponibilidad;
    const cls = st === 'desconectado' ? '' : disp === 'ausente' ? ' ausente' : disp === 'ocupado' ? ' ocupado' : st === 'jugando' ? ' on' : ' launcher';
    return h('i', { class: `dot-state${cls}` });
  }

  function openFriendMenu(acc, f, reload) {
    openModal((card) => {
      card.append(
        h('h3', { text: f.nombre }),
        h('p', { class: 'sub', text: '¿Qué quieres hacer?' }),
        f.chat && f.chat.activo ? h('div', { class: 'social-list', style: 'margin-bottom:12px' },
          h('button', { class: 'btn btn-primary btn-accent', onclick: () => { closeModal(); openChat(acc, f); } }, `Mandar mensaje a ${f.nombre}`)) : null,
        (f.redes || []).length ? h('div', { class: 'social-list', style: 'margin-bottom:12px' }, ...(f.redes || []).filter((r) => REDES_UI[r.red] && r.url).map((r) => h('button', {
          class: 'btn btn-ghost btn-red-open', onclick: () => { closeModal(); run(() => api.social.abrirRed(r.url)); },
        }, redBadge(r.red, true), `Abrir su ${REDES_UI[r.red].nombre} (${r.nombre})${r.enVivo ? ' · EN VIVO' : ''}`))) : null,
        h('div', { class: 'social-list' },
          h('button', { class: 'btn btn-ghost', onclick: async () => {
            closeModal();
            const ok = await confirmBox('Quitar de amigos', `¿Quitar a ${f.nombre} de tus amigos? Podrás volver a agregarlo.`, 'Quitar', true);
            if (ok && await runOk(() => api.social.quitar(acc.uuid, f.uuid))) { toast(`${f.nombre} ya no está en tus amigos`, 'info'); reload(); }
          } }, 'Quitar de amigos'),
          h('button', { class: 'btn btn-ghost', onclick: async () => {
            closeModal();
            const ok = await confirmBox('Bloquear', `${f.nombre} dejará de ser tu amigo, no podrá mandarte solicitudes, ni escribirte, ni ver tu estado. Su conversación se borra.`, 'Bloquear', true);
            if (ok && await runOk(() => api.social.bloquear(acc.uuid, f.uuid))) { toast(`Bloqueaste a ${f.nombre}`, 'info'); reload(); }
          } }, 'Bloquear'),
          h('button', { class: 'btn btn-ghost', onclick: () => { closeModal(); openReport(acc, f, reload); } }, 'Reportar'),
        ),
        h('div', { class: 'form-actions' }, h('button', { class: 'btn btn-ghost', onclick: closeModal }, 'Cerrar')),
      );
    });
  }

  function openReport(acc, f, reload) {
    openModal((card) => {
      let motivo = null;
      const send = h('button', { class: 'btn btn-danger', disabled: true }, 'Enviar reporte');
      const block = h('input', { type: 'checkbox', checked: true });
      const opts = MOTIVOS_UI.map(([key, label]) => {
        const radio = h('input', { type: 'radio', name: 'motivo', value: key });
        radio.addEventListener('change', () => { motivo = key; send.disabled = false; });
        return h('label', { class: 'social-accept' }, radio, h('span', { text: label }));
      });
      send.addEventListener('click', async () => {
        send.disabled = true;
        if (!(await runOk(() => api.social.reportar(acc.uuid, f.uuid, motivo)))) { send.disabled = false; return; }
        if (block.checked) await runOk(() => api.social.bloquear(acc.uuid, f.uuid));
        closeModal();
        toast('Gracias, el equipo de SaGang revisará el reporte', 'success');
        reload();
      });
      card.append(
        h('h3', { text: `Reportar a ${f.nombre}` }),
        h('p', { class: 'sub', text: 'El reporte le llega al equipo de SaGang. Solo se guarda el motivo.' }),
        h('div', { class: 'social-list' }, ...opts),
        h('label', { class: 'social-accept', style: 'margin-top:12px' }, block, h('span', { text: `Bloquear también a ${f.nombre}` })),
        h('div', { class: 'form-actions' }, h('button', { class: 'btn btn-ghost', onclick: closeModal }, 'Cancelar'), send),
      );
    });
  }

  function friendsPanel(acc) {
    const count = h('span', { class: 'hint' });
    const input = h('input', { class: 'input', placeholder: 'Agregar por nombre de Minecraft', maxlength: 16, spellcheck: 'false' });
    const add = h('button', { class: 'btn btn-primary btn-accent btn-sm' }, 'Agregar');
    const body = h('div', { class: 'social-card' }, skeleton(3, 'Cargando amigos...'));
    const panel = h('div', { class: 'panel social-card' },
      h('div', { class: 'panel-head' }, h('h3', { text: 'Amigos' }), count),
      h('div', { style: 'display:flex;gap:8px' }, input, add),
      body);

    let busy = false;
    const reload = async () => {
      const data = await api.social.amigos(acc.uuid).catch((err) => {
        body.replaceChildren(h('p', { class: 'hint', text: err.message || String(err) }));
        return null;
      });
      if (!data || S.view !== 'amigos') return;
      setFriendsBadge(pendientes(data));
      count.textContent = `${data.amigos.length} de ${data.maxAmigos || 300}`;
      drawFriends(body, acc, data, reload);
    };
    const doAdd = async () => {
      if (busy) return;
      const nombre = input.value.trim();
      if (!nombre) return input.focus();
      busy = true;
      add.disabled = true;
      const r = await run(() => api.social.solicitar(acc.uuid, nombre));
      busy = false;
      add.disabled = false;
      if (!r) return;
      input.value = '';
      const quien = (r.amigo && r.amigo.nombre) || (r.para && r.para.nombre) || nombre;
      toast(r.estado === 'aceptada' ? `Ahora eres amigo de ${quien}` : `Solicitud enviada a ${quien}`, 'success');
      reload();
    };
    add.addEventListener('click', doAdd);
    input.addEventListener('keydown', (e) => { if (e.key === 'Enter') doAdd(); });
    reload();
    if (friendsTimer) clearInterval(friendsTimer);
    friendsTimer = setInterval(() => {
      if (S.view !== 'amigos') { clearInterval(friendsTimer); friendsTimer = null; return; }
      reload();
    }, 60 * 1000);
    return panel;
  }

  function drawFriends(body, acc, data, reload) {
    const parts = [];
    if (data.recibidas.length) {
      parts.push(h('div', { class: 'social-section-title', text: `Solicitudes · ${data.recibidas.length}` }));
      parts.push(h('div', { class: 'social-list' }, ...data.recibidas.map((r) => h('div', { class: 'social-row' },
        avatarEl(r.nombre),
        h('div', { class: 'social-row-main' }, h('div', { class: 'social-row-name', text: r.nombre }), h('div', { class: 'social-row-sub', text: 'quiere ser tu amigo' })),
        h('div', { class: 'row-actions' },
          h('button', { class: 'btn btn-primary btn-accent btn-sm', title: 'Aceptar', onclick: async () => {
            if (await runOk(() => api.social.aceptar(acc.uuid, r.id))) { toast(`Ahora eres amigo de ${r.nombre}`, 'success'); reload(); }
          } }, '✓'),
          h('button', { class: 'btn btn-ghost btn-sm', title: 'Rechazar', onclick: async () => {
            if (await runOk(() => api.social.rechazar(acc.uuid, r.id))) reload();
          } }, '✕'),
          h('button', { class: 'btn btn-ghost btn-sm', title: 'Más opciones', onclick: () => openFriendMenu(acc, r, reload) }, '⋯'))))));
    }
    if (!data.amigos.length) {
      parts.push(h('p', { class: 'hint', text: 'Todavía no tienes amigos en SaGang. Agrégalos con su nombre de Minecraft; tienen que haber activado su perfil.' }));
    }
    for (const g of groupFriends(data.amigos)) {
      if (!g.items.length) continue;
      parts.push(h('div', { class: 'social-section-title', text: g.titulo }));
      parts.push(h('div', { class: 'social-list' }, ...g.items.map((f) => h('div', { class: `social-row${g.apagado ? ' off' : ''}` },
        friendAvatar(f),
        h('div', { class: 'social-row-main' }, h('div', { class: 'social-row-name', text: f.nombre }), friendSub(f)),
        h('div', { class: 'row-actions' }, ...friendExtraActions(acc, f),
          h('button', { class: 'btn btn-ghost btn-sm', title: 'Más opciones', onclick: () => openFriendMenu(acc, f, reload) }, '⋯'))))));
    }
    if (data.enviadas.length) {
      parts.push(h('div', { class: 'social-section-title', text: `Enviadas · ${data.enviadas.length}` }));
      parts.push(h('div', { class: 'social-list' }, ...data.enviadas.map((r) => h('div', { class: 'social-row off' },
        avatarEl(r.nombre),
        h('div', { class: 'social-row-main' }, h('div', { class: 'social-row-name', text: r.nombre }), h('div', { class: 'social-row-sub', text: 'esperando respuesta' })),
        h('div', { class: 'row-actions' }, h('button', { class: 'btn btn-ghost btn-sm', onclick: async () => {
          if (await runOk(() => api.social.cancelar(acc.uuid, r.id))) reload();
        } }, 'Cancelar'))))));
    }
    const blocked = h('button', { class: 'link-btn', onclick: () => openBlocked(acc, reload) }, 'Ver jugadores bloqueados');
    parts.push(h('div', {}, blocked));
    body.replaceChildren(...parts);
  }

  async function openBlocked(acc, reload) {
    const data = await run(() => api.social.bloqueos(acc.uuid));
    if (!data) return;
    openModal((card) => {
      const list = h('div', { class: 'social-list' });
      const draw = (items) => {
        list.replaceChildren(...(items.length ? items.map((b) => h('div', { class: 'social-row' },
          avatarEl(b.nombre),
          h('div', { class: 'social-row-main' }, h('div', { class: 'social-row-name', text: b.nombre })),
          h('button', { class: 'btn btn-ghost btn-sm', onclick: async () => {
            if (await runOk(() => api.social.desbloquear(acc.uuid, b.uuid))) {
              items = items.filter((x) => x.uuid !== b.uuid);
              draw(items);
              reload();
            }
          } }, 'Desbloquear'))) : [h('p', { class: 'hint', text: 'No has bloqueado a nadie.' })]));
      };
      draw(data.bloqueos);
      card.append(h('h3', { text: 'Jugadores bloqueados' }), list,
        h('div', { class: 'form-actions' }, h('button', { class: 'btn btn-ghost', onclick: closeModal }, 'Cerrar')));
    });
  }


  // ---------- Eventos de la interfaz fija ----------

  $('#btnServers').addEventListener('click', () => { S.view = 'servers'; renderList(); renderStage(); });
  $('#btnFriends').addEventListener('click', openAmigos);
  $('#btnNew').addEventListener('click', openCreate);
  $('#btnImport').addEventListener('click', openImport);
  $('#btnAccounts').addEventListener('click', openAccounts);
  $('#btnSettings').addEventListener('click', openGlobalSettings);
  document.querySelectorAll('[data-win]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const action = btn.dataset.win;
      if (action === 'min') api.window.minimize();
      else if (action === 'max') api.window.maximize();
      else api.window.close();
    });
  });

  // ---------- Fondo de chispas pixeladas ----------

  (function sparks() {
    const canvas = $('#sparks');
    // El tema actual oculta las chispas: si no se ven, no se dibujan (ahorra CPU y GPU).
    if (getComputedStyle(canvas).display === 'none' || (window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches)) return;
    const ctx = canvas.getContext('2d');
    const SCALE = 3;
    const colors = ['#6BE4FF', '#6BE4FF', '#2CB6F0', '#EEF2FF', '#FFC63A'];
    let w = 0;
    let hgt = 0;
    let particles = [];

    function resize() {
      w = Math.ceil(window.innerWidth / SCALE);
      hgt = Math.ceil(window.innerHeight / SCALE);
      canvas.width = w;
      canvas.height = hgt;
      const count = Math.round((w * hgt) / 700);
      particles = Array.from({ length: count }, () => spawn(true));
    }
    function spawn(anywhere) {
      return {
        x: Math.random() * w,
        y: anywhere ? Math.random() * hgt : hgt + 4,
        s: Math.random() < 0.2 ? 2 : 1,
        v: 0.05 + Math.random() * 0.18,
        phase: Math.random() * Math.PI * 2,
        color: colors[(Math.random() * colors.length) | 0],
      };
    }
    let t = 0;
    function frame() {
      t += 0.03;
      ctx.clearRect(0, 0, w, hgt);
      for (let i = 0; i < particles.length; i++) {
        const p = particles[i];
        p.y -= p.v;
        p.x += Math.sin(t + p.phase) * 0.05;
        if (p.y < -4) particles[i] = spawn(false);
        const alpha = 0.25 + 0.45 * (0.5 + 0.5 * Math.sin(t * 2 + p.phase));
        ctx.globalAlpha = alpha;
        ctx.fillStyle = p.color;
        ctx.fillRect(Math.round(p.x), Math.round(p.y), p.s, p.s);
      }
      ctx.globalAlpha = 1;
      requestAnimationFrame(frame);
    }
    window.addEventListener('resize', resize);
    resize();
    requestAnimationFrame(frame);
  })();

  init().catch((err) => toast(`No se pudo iniciar: ${err.message}`, 'error', 9000));
})();
