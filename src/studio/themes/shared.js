// Shared canvas-texture and deterministic helpers for 3D world theme packs.
// Zero top-level DOM or window access so theme packs remain importable in Node tests.
import * as THREE from 'three';

function createRng(seed) {
  let s = seed | 0;
  return () => {
    s = (s + 0x6D2B79F5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function resolveCanvasTex(canvasTexFn) {
  if (typeof canvasTexFn === 'function') return canvasTexFn;
  return (w, h, draw) => {
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    draw(c.getContext('2d'), w, h);
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 4;
    return tex;
  };
}

/**
 * Create a smooth vertical sky gradient texture (top -> mid -> bottom).
 */
export function makeSkyTex(top, mid, bottom, canvasTexFn) {
  const makeTex = resolveCanvasTex(canvasTexFn);
  return makeTex(8, 256, (g, w, h) => {
    const gr = g.createLinearGradient(0, 0, 0, h);
    gr.addColorStop(0, top);
    gr.addColorStop(0.58, mid);
    gr.addColorStop(1, bottom);
    g.fillStyle = gr;
    g.fillRect(0, 0, w, h);
  });
}

function drawSkyBase(g, w, h, nightMode, rng, dayStops, nightStops) {
  const stops = nightMode ? nightStops : dayStops;
  const sky = g.createLinearGradient(0, 0, 0, h);
  sky.addColorStop(0, stops[0]);
  sky.addColorStop(0.65, stops[1]);
  sky.addColorStop(1, stops[2]);
  g.fillStyle = sky;
  g.fillRect(0, 0, w, h);

  if (nightMode) {
    g.fillStyle = '#FFF3C8';
    g.beginPath();
    g.arc(w * 0.78, h * 0.2, 24, 0, Math.PI * 2);
    g.fill();
    for (let i = 0; i < 85; i++) {
      g.fillStyle = `rgba(255,255,255,${0.25 + rng() * 0.65})`;
      g.fillRect(rng() * w, rng() * h * 0.5, 2, 2);
    }
  } else {
    g.fillStyle = 'rgba(255,255,255,0.82)';
    const clouds = [
      [180, 92, 34],
      [226, 82, 46],
      [272, 96, 32],
      [690, 122, 32],
      [738, 112, 44],
      [786, 126, 28],
    ];
    for (const [cx, cy, r] of clouds) {
      g.beginPath();
      g.arc(cx, cy, r, 0, Math.PI * 2);
      g.fill();
    }
  }
}

/**
 * Draw crisp panoramic window backdrops for garden, mountain, city (and office fallback).
 */
export function makeThemeWindowTex(themeId, nightMode = false, canvasTexFn) {
  const makeTex = resolveCanvasTex(canvasTexFn);
  const rng = createRng(themeId === 'garden' ? 3101 : themeId === 'mountain' ? 4202 : 5303);

  return makeTex(1024, 512, (g, w, h) => {
    if (themeId === 'garden') {
      drawSkyBase(
        g, w, h, nightMode, rng,
        ['#A6D9CE', '#D8ECDC', '#F5F0E1'],
        ['#0A151B', '#14252C', '#243C42']
      );
      // Distant soft hills
      g.fillStyle = nightMode ? '#182A2A' : '#8EB59B';
      g.beginPath();
      g.moveTo(0, h);
      for (let x = 0; x <= w; x += 16) {
        g.lineTo(x, h * 0.62 - Math.sin(x * 0.008) * 34 - Math.cos(x * 0.019) * 18);
      }
      g.lineTo(w, h);
      g.fill();

      // Bamboo silhouettes
      g.fillStyle = nightMode ? '#162820' : '#4E7C4E';
      for (let i = 0; i < 16; i++) {
        const bx = 24 + rng() * (w - 48);
        const bw = 5 + rng() * 5;
        g.fillRect(bx, h * 0.36 + rng() * 40, bw, h * 0.64);
      }

      // Mossy garden lawn and sakura canopies
      g.fillStyle = nightMode ? '#1A2D22' : '#7CA362';
      g.fillRect(0, h * 0.74, w, h * 0.26);
      for (const [cx, cy, r] of [[150, 320, 62], [230, 300, 48], [800, 315, 68], [885, 336, 48]]) {
        g.fillStyle = nightMode ? '#523A4A' : '#F4B5C8';
        g.beginPath();
        g.arc(cx, cy, r, 0, Math.PI * 2);
        g.fill();
      }
      // Subtle glowing lantern dots at night
      if (nightMode) {
        for (const [lx, ly] of [[280, 392], [540, 405], [740, 388]]) {
          g.fillStyle = 'rgba(255,196,104,0.85)';
          g.fillRect(lx - 4, ly - 5, 8, 10);
        }
      }
      return;
    }

    if (themeId === 'mountain') {
      drawSkyBase(
        g, w, h, nightMode, rng,
        ['#7DB2DC', '#C7DFF0', '#EAF2F7'],
        ['#070D1C', '#101A2B', '#283C5A']
      );
      // Far snow-capped mountain range
      const drawRange = (baseY, peaks, bodyCol, snowCol) => {
        g.fillStyle = bodyCol;
        g.beginPath();
        g.moveTo(0, h);
        for (const [px, py] of peaks) g.lineTo(px, py);
        g.lineTo(w, h);
        g.fill();
        if (snowCol) {
          g.fillStyle = snowCol;
          for (let i = 1; i < peaks.length - 1; i++) {
            const [px, py] = peaks[i];
            if (py < peaks[i - 1][1] && py < peaks[i + 1][1] && py < baseY - 40) {
              g.beginPath();
              g.moveTo(px, py);
              g.lineTo(px - 34, py + 48);
              g.lineTo(px - 10, py + 38);
              g.lineTo(px + 8, py + 50);
              g.lineTo(px + 34, py + 44);
              g.closePath();
              g.fill();
            }
          }
        }
      };
      drawRange(
        h * 0.72,
        [[0, 315], [140, 210], [290, 290], [430, 175], [580, 280], [720, 190], [870, 275], [1024, 215]],
        nightMode ? '#213148' : '#738CA6',
        nightMode ? '#9BB2CC' : '#EEF5FC'
      );
      drawRange(
        h * 0.8,
        [[0, 355], [190, 280], [380, 350], [560, 270], [760, 342], [930, 290], [1024, 345]],
        nightMode ? '#162436' : '#4C6B5E',
        null
      );
      // Pine silhouettes
      g.fillStyle = nightMode ? '#101D24' : '#2D5240';
      for (let x = 16; x < w; x += 32) {
        const th = 42 + rng() * 38;
        g.beginPath();
        g.moveTo(x, h - 18 - th);
        g.lineTo(x - 16, h - 18);
        g.lineTo(x + 16, h - 18);
        g.closePath();
        g.fill();
      }
      g.fillStyle = nightMode ? '#131D22' : '#4E6B47';
      g.fillRect(0, h * 0.86, w, h * 0.14);
      return;
    }

    // 'city' (Penthouse Skyline) and default fallback
    drawSkyBase(
      g, w, h, nightMode, rng,
      ['#89ABCC', '#B8CBE0', '#DCE4ED'],
      ['#040812', '#090E1A', '#1E2D4C']
    );
    for (const layer of [0, 1]) {
      let x = -12;
      while (x < w) {
        const bw = 48 + rng() * 78;
        const bh = h * (layer ? 0.28 + rng() * 0.34 : 0.48 + rng() * 0.36);
        g.fillStyle = nightMode ? (layer ? '#0F1829' : '#18243B') : (layer ? '#6D829B' : '#96A9BF');
        g.fillRect(x, h - bh, bw, bh);
        for (let wy = h - bh + 12; wy < h - 10; wy += 16) {
          for (let wx = x + 7; wx < x + bw - 10; wx += 13) {
            const lit = rng() < (nightMode ? 0.46 : 0.14);
            if (!lit) continue;
            g.fillStyle = nightMode
              ? (rng() < 0.72 ? '#FFD27A' : '#4FD1FF')
              : 'rgba(255,255,255,0.68)';
            g.fillRect(wx, wy, 7, 8);
          }
        }
        x += bw + 6 + rng() * 16;
      }
    }
  });
}

/**
 * Fallback helper to build a translucent radial dot texture when dotTex is not provided in ctx.
 */
export function makeDotTex(canvasTexFn) {
  const makeTex = resolveCanvasTex(canvasTexFn);
  return makeTex(32, 32, (g) => {
    const r = g.createRadialGradient(16, 16, 0, 16, 16, 16);
    r.addColorStop(0, 'rgba(255,255,255,1)');
    r.addColorStop(0.4, 'rgba(255,255,255,0.7)');
    r.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = r;
    g.fillRect(0, 0, 32, 32);
  });
}

/**
 * Ensure theme builders work cleanly with the full context injected by world/backdrops/index.js.
 */
export function buildSoftMistTex(rgbaCenter, canvasTexFn) {
  const makeTex = resolveCanvasTex(canvasTexFn);
  return makeTex(256, 128, (g, w, h) => {
    const gr = g.createRadialGradient(w / 2, h / 2, 12, w / 2, h / 2, w / 2);
    gr.addColorStop(0, rgbaCenter);
    gr.addColorStop(0.55, rgbaCenter.replace(/[\d.]+\)$/, '0.16)'));
    gr.addColorStop(1, rgbaCenter.replace(/[\d.]+\)$/, '0)'));
    g.fillStyle = gr;
    g.fillRect(0, 0, w, h);
  });
}
