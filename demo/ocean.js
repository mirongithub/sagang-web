'use strict';

/*
 * SaGang Launcher - fondo submarino animado.
 * Todo se dibuja con código, en pixel art: se pinta a un tercio de la
 * resolución y se agranda sin suavizar, así se ve nítido y cuesta poco.
 *
 * Capas, de atrás hacia adelante: agua con luz desde la superficie, rocas
 * lejanas, una manta que cruza a lo lejos, rayos de luz, arrecife con corales,
 * algas que se mecen, cardúmenes (cian y dorado), luz que ondula en la arena,
 * burbujas y partículas que caen.
 *
 * Es liviano: 30 cuadros por segundo como máximo; se pausa con el juego
 * abierto (clase "game-on" en <body>) y con la ventana minimizada u oculta;
 * con "reducir movimiento" de Windows queda un solo cuadro quieto.
 * Para quitarlo: borra este archivo y su <canvas id="ocean"> y <script> en index.html.
 */
(function (root) {
  // Números al azar con semilla: el arrecife es siempre el mismo.
  function rng(seed) {
    return function () {
      seed |= 0; seed = (seed + 0x6d2b79f5) | 0;
      let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  const lerp = (a, b, t) => a + (b - a) * t;
  function mix(c1, c2, t) {
    return `rgb(${Math.round(lerp(c1[0], c2[0], t))},${Math.round(lerp(c1[1], c2[1], t))},${Math.round(lerp(c1[2], c2[2], t))})`;
  }

  // Crea la escena en un canvas de W x H píxeles "gordos".
  // makeCanvas(w, h) devuelve un canvas auxiliar (en el navegador o en pruebas).
  function create(ctx, W, H, makeCanvas) {
    const R = rng(20261221);
    const seaY = Math.round(H * 0.86); // altura media del fondo de arena
    const sandAt = (x) => seaY + Math.round(Math.sin(x * 0.021) * 3 + Math.sin(x * 0.057 + 1.3) * 2);

    // ---------- Capa fija: agua, rocas, arrecife y arena (se pinta una vez) ----------
    const base = makeCanvas(W, H);
    const b = base.getContext('2d');
    const TOP = [22, 92, 130], MID = [10, 44, 78], DEEP = [4, 12, 28];
    for (let y = 0; y < H; y++) {
      const t = y / H;
      b.fillStyle = t < 0.45 ? mix(TOP, MID, t / 0.45) : mix(MID, DEEP, (t - 0.45) / 0.55);
      b.fillRect(0, y, W, 1);
    }
    // Resplandor de la superficie, arriba a la derecha (por donde entra la luz).
    const sunX = Math.round(W * 0.66);
    const glow = b.createRadialGradient(sunX, -H * 0.1, 0, sunX, -H * 0.1, H * 0.85);
    glow.addColorStop(0, 'rgba(150, 230, 255, 0.32)');
    glow.addColorStop(0.45, 'rgba(90, 200, 245, 0.10)');
    glow.addColorStop(1, 'rgba(60, 170, 230, 0)');
    b.fillStyle = glow;
    b.fillRect(0, 0, W, H);

    // Rocas lejanas (dos cordilleras con niebla azul).
    function ridge(baseY, amp, color, f1, f2, ph) {
      b.fillStyle = color;
      for (let x = 0; x < W; x++) {
        const y = Math.round(baseY - amp * (0.55 + 0.45 * Math.sin(x * f1 + ph)) * (0.6 + 0.4 * Math.sin(x * f2 + ph * 2)));
        b.fillRect(x, y, 1, H - y);
      }
    }
    ridge(H * 0.70, H * 0.22, 'rgb(12, 42, 72)', 0.018, 0.047, 0.8);
    ridge(H * 0.78, H * 0.20, 'rgb(9, 31, 56)', 0.026, 0.071, 2.4);

    // Arco de roca a la derecha (silueta con borde iluminado arriba a la izquierda).
    function rock(cx, by, w, hgt, color, lit) {
      for (let y = 0; y < hgt; y++) {
        const t = y / hgt;
        // Más ancha abajo, redondeada arriba, con el borde irregular.
        const round = t > 0.85 ? Math.sqrt(Math.max(0, 1 - ((t - 0.85) / 0.15) ** 2)) : 1;
        const half = Math.max(1, Math.round(w * (0.55 - 0.18 * t + 0.05 * Math.sin(y * 0.21 + cx)) * round));
        const jag = Math.round(Math.sin(y * 0.13 + cx) * 2 + Math.sin(y * 0.7) * 0.8);
        const yy = by - y;
        b.fillStyle = color;
        b.fillRect(cx - half + jag, yy, half * 2, 1);
        b.fillStyle = lit;
        b.fillRect(cx - half + jag, yy, 2, 1);
        if (R() < 0.12) { b.fillStyle = 'rgba(40, 110, 150, 0.22)'; b.fillRect(cx - half + jag + 2 + Math.floor(R() * half), yy, 2 + Math.floor(R() * 5), 1); }
      }
    }
    rock(Math.round(W * 0.80), seaY + 2, Math.round(W * 0.09), Math.round(H * 0.5), 'rgb(7, 24, 44)', 'rgb(40, 110, 150)');
    rock(Math.round(W * 0.93), seaY + 2, Math.round(W * 0.12), Math.round(H * 0.62), 'rgb(6, 21, 40)', 'rgb(36, 100, 140)');
    rock(Math.round(W * 0.58), seaY + 2, Math.round(W * 0.05), Math.round(H * 0.28), 'rgb(8, 27, 48)', 'rgb(40, 110, 150)');
    // Puente del arco entre las dos rocas grandes.
    b.fillStyle = 'rgb(6, 21, 40)';
    const archY = Math.round(H * 0.42);
    for (let x = Math.round(W * 0.80); x < Math.round(W * 0.93); x++) {
      const sag = Math.round(Math.sin(((x - W * 0.80) / (W * 0.13)) * Math.PI) * 5);
      b.fillRect(x, archY + sag - 4, 1, 7);
    }

    // Arena.
    for (let x = 0; x < W; x++) {
      const y = sandAt(x);
      for (let yy = y; yy < H; yy++) {
        const t = (yy - y) / Math.max(1, H - y);
        b.fillStyle = mix([34, 74, 98], [10, 22, 38], Math.min(1, t * 1.4));
        b.fillRect(x, yy, 1, 1);
      }
      if (R() < 0.08) { b.fillStyle = 'rgb(60, 110, 130)'; b.fillRect(x, y + 1 + Math.floor(R() * 4), 1, 1); }
    }

    // Corales: ramas de píxeles (cian hielo, turquesa y algún dorado).
    const CORAL = [[63, 184, 214], [143, 214, 232], [42, 138, 160], [217, 166, 54]];
    function coral(x0, y0, len, ang, depth, col) {
      let x = x0, y = y0;
      for (let i = 0; i < len; i++) {
        x += Math.cos(ang) * 1.0; y += Math.sin(ang) * 1.0;
        b.fillStyle = `rgb(${col.join(',')})`;
        b.fillRect(Math.round(x), Math.round(y), 1, 1);
        if (i === len - 1) { b.fillRect(Math.round(x) - 1, Math.round(y), 3, 1); }
      }
      if (depth > 0) {
        coral(x, y, Math.max(2, Math.round(len * 0.7)), ang - 0.45 - R() * 0.3, depth - 1, col);
        coral(x, y, Math.max(2, Math.round(len * 0.7)), ang + 0.45 + R() * 0.3, depth - 1, col);
      }
    }
    const coralSpots = [];
    for (let i = 0; i < 40; i++) {
      const x = Math.round(W * (0.4 + Math.sqrt(R()) * 0.6));
      coralSpots.push(x);
      const col = R() < 0.14 ? CORAL[3] : CORAL[Math.floor(R() * 3)];
      coral(x, sandAt(x), 3 + Math.floor(R() * 5) * (H / 240 > 1.2 ? 1.4 : 1), -Math.PI / 2 + (R() - 0.5) * 0.4, 2 + Math.floor(R() * 2), col);
    }
    // Abanicos de mar sobre las rocas.
    for (let i = 0; i < 6; i++) {
      const x = Math.round(W * (0.74 + R() * 0.24));
      const y = Math.round(seaY - H * (0.08 + R() * 0.3));
      coral(x, y, 3 + Math.floor(R() * 3), -Math.PI / 2 + (R() - 0.5) * 0.8, 2, CORAL[1 + Math.floor(R() * 2)]);
    }

    // ---------- Partes animadas ----------
    const rays = Array.from({ length: 7 }, (_, i) => ({
      x: 0.44 + i * 0.065 + (R() - 0.5) * 0.03, w: 0.018 + R() * 0.03,
      speed: 0.07 + R() * 0.08, phase: R() * 6.28, alpha: 0.05 + R() * 0.06,
    }));

    const kelp = [];
    for (let i = 0; i < 11; i++) {
      const x = Math.round(W * (0.36 + R() * 0.62));
      kelp.push({ x, base: sandAt(x), len: Math.round(H * (0.18 + R() * 0.3)), phase: R() * 6.28,
        col: R() < 0.5 ? 'rgb(30, 107, 92)' : 'rgb(42, 138, 115)', leaf: 'rgb(72, 170, 140)' });
    }

    function school(n, color, fin, y, speed, dir) {
      return { n, color, fin, y, speed, dir, x: dir > 0 ? -40 : W + 40,
        fish: Array.from({ length: n }, () => ({ dx: (R() - 0.5) * 26, dy: (R() - 0.5) * 12, ph: R() * 6.28 })) };
    }
    const schools = [
      school(9, 'rgb(120, 220, 245)', 'rgb(70, 160, 200)', H * 0.38, 9, 1),
      school(6, 'rgb(240, 190, 70)', 'rgb(190, 130, 30)', H * 0.56, 6, -1),
    ];
    schools[1].x = W * 0.7;
    schools[0].x = W * 0.45;

    const manta = { x: W + 60, y: H * 0.26, speed: 4, wait: 6 };

    const bubbles = [];
    const vents = [Math.round(W * 0.62), Math.round(W * 0.86), Math.round(W * 0.97)];
    const spawnBubble = (anywhere) => {
      const vx = vents[Math.floor(Math.random() * vents.length)] + Math.round((Math.random() - 0.5) * 6);
      return { x: vx, y: anywhere ? Math.random() * seaY : sandAt(vx), r: Math.random() < 0.25 ? 2 : 1,
        vy: 8 + Math.random() * 10, ph: Math.random() * 6.28 };
    };
    for (let i = 0; i < 16; i++) bubbles.push(spawnBubble(true));

    const snow = Array.from({ length: Math.round((W * H) / 900) }, () => ({
      x: Math.random() * W, y: Math.random() * H, vy: 0.8 + Math.random() * 1.6, ph: Math.random() * 6.28,
      a: 0.25 + Math.random() * 0.45,
    }));

    // Luz ondulante en la arena (cáusticas): se calcula en una franja pequeña.
    const bandTop = seaY - 6;
    const bandH = H - bandTop;
    const caust = makeCanvas(W, bandH);
    const cctx = caust.getContext('2d');
    const img = cctx.createImageData(W, bandH);

    let last = 0;
    let frame = 0;
    function draw(t) {
      const dt = last ? Math.min(0.1, t - last) : 0;
      last = t;
      frame++;
      ctx.imageSmoothingEnabled = false;
      ctx.globalCompositeOperation = 'source-over';
      ctx.drawImage(base, 0, 0);

      // Ondas de la superficie: líneas de luz que se desplazan.
      for (let row = 0; row < 3; row++) {
        const y = 2 + row * 4;
        ctx.fillStyle = `rgba(190, 240, 255, ${0.28 - row * 0.07})`;
        for (let x = 0; x < W; x += 1) {
          if (Math.sin(x * 0.11 + t * (1.2 - row * 0.3) + row * 2) > 0.72) ctx.fillRect(x, y + Math.round(Math.sin(x * 0.05 + t) * 1.2), 1, 1);
        }
      }

      // Manta lejana: cruza muy despacio de vez en cuando.
      if (manta.wait > 0) manta.wait -= dt;
      else {
        manta.x -= manta.speed * dt;
        if (manta.x < -60) { manta.x = W + 60; manta.wait = 25 + Math.random() * 25; manta.y = H * (0.18 + Math.random() * 0.16); }
        const mx = Math.round(manta.x), my = Math.round(manta.y + Math.sin(t * 0.4) * 3);
        const flap = Math.sin(t * 1.6);
        ctx.fillStyle = 'rgba(8, 30, 52, 0.85)';
        for (let i = -14; i <= 14; i++) {
          const wing = Math.abs(i);
          const yy = my + Math.round(flap * wing * 0.18);
          const hh = Math.max(1, 5 - Math.round(wing * 0.3));
          ctx.fillRect(mx + i, yy - Math.floor(hh / 2), 1, hh);
        }
        ctx.fillRect(mx + 14, my, 6, 1); // cola
      }

      // Rayos de luz (suman luz sobre lo que hay detrás).
      ctx.globalCompositeOperation = 'lighter';
      for (const r of rays) {
        const sway = Math.sin(t * r.speed + r.phase);
        const top = W * (r.x + sway * 0.012);
        const half = Math.max(2, W * r.w * (0.8 + 0.2 * Math.sin(t * r.speed * 1.9 + r.phase)));
        const a = r.alpha * (0.6 + 0.4 * Math.sin(t * r.speed * 2.4 + r.phase * 2));
        const len = seaY;
        for (let y = 0; y < len; y += 2) {
          const k = y / len;
          const cx = top - y * (0.32 + sway * 0.03);
          const hw = half * (0.4 + k * 1.2);
          ctx.fillStyle = `rgba(110, 210, 245, ${(a * (1 - k)).toFixed(3)})`;
          ctx.fillRect(Math.round(cx - hw), y, Math.round(hw * 2), 2);
        }
      }

      // Cáusticas en la arena (cada 2 cuadros basta).
      if (frame % 2 === 1 || dt === 0) {
        const d = img.data;
        for (let y = 0; y < bandH; y++) {
          for (let x = 0; x < W; x++) {
            const i = (y * W + x) * 4;
            const gx = x * 0.16, gy = (y + bandTop) * 0.32;
            const v = Math.sin(gx + t * 1.1 + Math.sin(gy * 1.3 + t * 0.7)) + Math.sin(gy * 1.1 - t * 0.9 + Math.sin(gx * 0.9 - t * 0.5));
            const on = v > 1.5 && y + bandTop >= sandAt(x);
            d[i] = 120; d[i + 1] = 220; d[i + 2] = 240; d[i + 3] = on ? 46 : 0;
          }
        }
        cctx.putImageData(img, 0, 0);
      }
      ctx.drawImage(caust, 0, bandTop);
      ctx.globalCompositeOperation = 'source-over';

      // Algas que se mecen (más movimiento arriba que en la base).
      for (const k of kelp) {
        let px = k.x;
        for (let s = 0; s < k.len; s++) {
          const bend = Math.sin(t * 0.9 + k.phase + s * 0.09) * (s / k.len) * 7;
          const x = Math.round(k.x + bend);
          const y = k.base - s;
          ctx.fillStyle = k.col;
          ctx.fillRect(x, y, 2, 1);
          if (s % 7 === 3) { ctx.fillStyle = k.leaf; ctx.fillRect(x + (s % 14 === 3 ? 2 : -2), y, 2, 1); }
          px = x;
        }
        ctx.fillStyle = k.leaf;
        ctx.fillRect(px, k.base - k.len - 1, 2, 1);
      }

      // Cardúmenes: nadan en grupo con un leve vaivén.
      for (const sc of schools) {
        sc.x += sc.speed * sc.dir * dt;
        if (sc.dir > 0 && sc.x > W + 50) { sc.x = -50; sc.y = H * (0.3 + Math.random() * 0.3); }
        if (sc.dir < 0 && sc.x < -50) { sc.x = W + 50; sc.y = H * (0.4 + Math.random() * 0.25); }
        for (const f of sc.fish) {
          const fx = Math.round(sc.x + f.dx + Math.sin(t * 0.8 + f.ph) * 3);
          const fy = Math.round(sc.y + f.dy + Math.sin(t * 1.3 + f.ph) * 2);
          const tail = Math.sin(t * 8 + f.ph) > 0 ? 0 : 1;
          ctx.fillStyle = sc.color;
          ctx.fillRect(fx, fy, 5, 2);
          ctx.fillRect(fx + 1, fy - 1, 3, 1);
          ctx.fillRect(fx + 1, fy + 2, 3, 1);
          ctx.fillStyle = sc.fin;
          ctx.fillRect(sc.dir > 0 ? fx - 1 : fx + 5, fy - tail, 1, 2);
          ctx.fillRect(sc.dir > 0 ? fx - 2 : fx + 6, fy - 1 + tail, 1, 2);
          ctx.fillStyle = 'rgb(10, 20, 35)';
          ctx.fillRect(sc.dir > 0 ? fx + 3 : fx + 1, fy, 1, 1); // ojo
        }
      }

      // Burbujas que suben desde la arena.
      for (let i = 0; i < bubbles.length; i++) {
        const bb = bubbles[i];
        bb.y -= bb.vy * dt;
        if (bb.y < 1) { bubbles[i] = spawnBubble(false); continue; }
        const x = Math.round(bb.x + Math.sin(t * 2 + bb.ph) * 1.5);
        const y = Math.round(bb.y);
        ctx.fillStyle = 'rgba(200, 240, 255, 0.75)';
        if (bb.r === 1) ctx.fillRect(x, y, 1, 1);
        else {
          ctx.fillRect(x, y - 1, 2, 1); ctx.fillRect(x, y + 2, 2, 1);
          ctx.fillRect(x - 1, y, 1, 2); ctx.fillRect(x + 2, y, 1, 2);
          ctx.fillStyle = 'rgba(255, 255, 255, 0.9)';
          ctx.fillRect(x, y, 1, 1);
        }
      }

      // Partículas que caen despacio (nieve marina).
      for (const p of snow) {
        p.y += p.vy * dt;
        if (p.y > H) { p.y = -1; p.x = Math.random() * W; }
        const tw = p.a * (0.6 + 0.4 * Math.sin(t * 1.5 + p.ph));
        ctx.fillStyle = `rgba(170, 230, 250, ${tw.toFixed(2)})`;
        ctx.fillRect(Math.round(p.x + Math.sin(t * 0.5 + p.ph) * 2), Math.round(p.y), 1, 1);
      }
    }
    return { draw };
  }

  root.SaGangOcean = { create };

  // ----- Arranque dentro del launcher (no corre fuera del navegador) -----
  if (typeof document === 'undefined') return;
  const canvas = document.getElementById('ocean');
  if (!canvas || !canvas.getContext) return;
  const ctx = canvas.getContext('2d');
  const PIXEL = 3; // cada píxel del dibujo ocupa 3x3 píxeles de pantalla
  const FRAME = 1000 / 30;
  const makeCanvas = (w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; };
  const reduce = window.matchMedia ? matchMedia('(prefers-reduced-motion: reduce)') : { matches: false };
  let scene = null;
  let raf = 0;
  let lastFrame = 0;

  function resize() {
    canvas.width = Math.max(64, Math.ceil(window.innerWidth / PIXEL));
    canvas.height = Math.max(36, Math.ceil(window.innerHeight / PIXEL));
    scene = create(ctx, canvas.width, canvas.height, makeCanvas);
    scene.draw(performance.now() / 1000);
    document.body.classList.add('ocean-on');
  }
  const paused = () => document.hidden || document.body.classList.contains('game-on') || reduce.matches;
  function loop(now) {
    raf = 0;
    if (paused()) return;
    if (now - lastFrame >= FRAME) {
      lastFrame = now;
      scene.draw(now / 1000);
    }
    raf = requestAnimationFrame(loop);
  }
  function wake() {
    if (!raf && !paused()) raf = requestAnimationFrame(loop);
  }
  let resizeTimer = 0;
  window.addEventListener('resize', () => { clearTimeout(resizeTimer); resizeTimer = setTimeout(resize, 120); });
  document.addEventListener('visibilitychange', wake);
  new MutationObserver(wake).observe(document.body, { attributes: true, attributeFilter: ['class'] });
  if (reduce.addEventListener) reduce.addEventListener('change', wake);
  try {
    resize();
    wake();
  } catch (err) {
    // Si algo falla, queda la imagen de fondo de siempre.
    canvas.remove();
  }
})(typeof window !== 'undefined' ? window : globalThis);
