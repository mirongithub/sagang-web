'use strict';
(() => {
  const $ = (s) => document.querySelector(s);
  const all = (s) => [...document.querySelectorAll(s)];

  // ---------- Launcher en vivo (solo en pantallas anchas) ----------
  const W = 1180;
  const frame = $('#frame');
  const wake = $('#wake');
  const wide = matchMedia('(min-width: 760px)');
  let iframe = null;
  let ready = false;
  let pending = null;

  const fit = () => { if (iframe) iframe.style.transform = `scale(${frame.clientWidth / W})`; };
  const go = (view) => { if (ready) iframe.contentWindow.postMessage({ go: view }, '*'); else pending = view; };
  // Hasta el primer clic, la rueda del ratón mueve la página y no la lista del launcher.
  const activate = () => { wake.hidden = true; if (iframe) iframe.inert = false; };

  function mount() {
    if (iframe || !wide.matches) return;
    iframe = document.createElement('iframe');
    iframe.title = 'SaGang Launcher, muestra interactiva';
    iframe.inert = true;
    iframe.src = 'demo/index.html';
    iframe.addEventListener('load', () => {
      // La interfaz termina de pintarse poco después de cargar.
      setTimeout(() => {
        ready = true;
        frame.classList.add('ready');
        wake.hidden = !iframe.inert;
        if (pending) { go(pending); pending = null; }
      }, 700);
    });
    frame.append(iframe);
    fit();
  }
  new ResizeObserver(fit).observe(frame);
  wide.addEventListener('change', mount);
  mount();
  wake.addEventListener('click', activate);
  all('[data-go]').forEach((b) => b.addEventListener('click', () => {
    all('[data-go]').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
    activate();
    go(b.dataset.go);
  }));

  // El mar se detiene cuando ya no se ve (ocean.js respeta la clase game-on).
  const seaOn = new Set();
  const seaWatch = new IntersectionObserver((es) => {
    es.forEach((e) => seaOn[e.isIntersecting ? 'add' : 'delete'](e.target));
    document.body.classList.toggle('game-on', !seaOn.size);
  });
  seaWatch.observe($('#inicio'));
  seaWatch.observe($('#descargar'));

  // ---------- Copiar IP ----------
  const ip = $('#ip');
  let timer;
  ip.addEventListener('click', async () => {
    const label = ip.querySelector('span');
    try { await navigator.clipboard.writeText('sagang.club'); label.textContent = 'Copiada'; }
    catch { getSelection().selectAllChildren(ip.querySelector('code')); label.textContent = 'Usa Ctrl+C'; }
    clearTimeout(timer);
    timer = setTimeout(() => { label.textContent = 'Copiar IP'; }, 2500);
  });

  // ---------- Datos en directo; si fallan, queda lo escrito en el HTML ----------
  const json = async (url) => {
    const r = await fetch(url, { signal: AbortSignal.timeout(8000) });
    if (!r.ok) throw new Error(String(r.status));
    return r.json();
  };

  json('https://api.github.com/repos/mirongithub/saganglauncher/releases/latest').then((rel) => {
    const exe = rel.assets.find((a) => a.name.endsWith('.exe'));
    if (!exe || !exe.browser_download_url.startsWith('https://github.com/mirongithub/saganglauncher/')) return;
    all('[data-download]').forEach((a) => { a.href = exe.browser_download_url; });
    all('[data-version]').forEach((s) => { s.textContent = rel.tag_name.replace(/^v/, ''); });
    all('[data-size]').forEach((s) => { s.textContent = `${Math.round(exe.size / 1e6)} MB`; });
  }).catch(() => {});

  json('https://api.mcsrvstat.us/3/sagang.club').then((s) => {
    const n = s.online && s.players ? s.players.online : 0;
    if (n > 0) $('#online').textContent = n === 1 ? 'Ahora hay 1 jugador dentro.' : `Ahora hay ${n} jugadores dentro.`;
  }).catch(() => {});
})();
