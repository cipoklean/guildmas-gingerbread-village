// village.js — gingerbread houses, decorations and hit-testing.
// Owner: village agent (branch `village`). Export signatures are fixed (see ARCHITECTURE.md).
// Village module: vanilla canvas 2D only, no imports from other game modules.
//
// Three hand-drawn house variants (all from canvas primitives):
//   0 — classic gable cottage, square shutters, chimney on the right
//   1 — tall steep-gabled cottage with a candy finial and a door awning
//   2 — wide gambrel "manor" with a round attic window
// Each house: gingerbread cookie walls + white scalloped icing, snow-capped roof,
// dark shuttered windows, an arched door with a tiny wreath. Lit houses get warm
// amber windows, a radial light pool on the snow, gumdrops, candy canes and
// (sometimes) chimney smoke. Per-house decor is seeded from its position so the
// village feels hand-made but never flickers frame to frame.

// Six houses spread across the 1280x720 scene. y is the top of the house body;
// feet (y + h) sit in the 600-620 band the scene/gameplay modules assume.
export const VILLAGE = [
  { x: 70,   y: 430, w: 165, h: 180, variant: 0 }, // feet 610, frame centre
  { x: 285,  y: 468, w: 145, h: 150, variant: 1 }, // feet 618
  { x: 480,  y: 405, w: 185, h: 205, variant: 2 }, // feet 610
  { x: 720,  y: 452, w: 155, h: 165, variant: 0 }, // feet 617
  { x: 925,  y: 420, w: 175, h: 195, variant: 1 }, // feet 615
  { x: 1128, y: 478, w: 140, h: 140, variant: 2 }, // feet 618, frame edge
];

// ---------------------------------------------------------------------------
// Small helpers
// ---------------------------------------------------------------------------

function mulberry32(a) {
  return function () {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function seedFor(house) {
  const n = ((Math.round(house.x) * 73856093) ^
             (Math.round(house.h) * 19349663) ^
             ((house.variant + 1) * 83492791)) >>> 0;
  return n || 1;
}

function roundRectPath(ctx, x, y, w, h, r) {
  r = Math.max(0, Math.min(r, Math.min(w, h) / 2));
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.arcTo(x + w, y, x + w, y + r, r);
  ctx.lineTo(x + w, y + h - r);
  ctx.arcTo(x + w, y + h, x + w - r, y + h, r);
  ctx.lineTo(x + r, y + h);
  ctx.arcTo(x, y + h, x, y + h - r, r);
  ctx.lineTo(x, y + r);
  ctx.arcTo(x, y, x + r, y, r);
  ctx.closePath();
}

function polyPath(ctx, pts) {
  ctx.beginPath();
  ctx.moveTo(pts[0].x, pts[0].y);
  for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i].x, pts[i].y);
  ctx.closePath();
}

function pointInPoly(px, py, poly) {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const xi = poly[i].x, yi = poly[i].y;
    const xj = poly[j].x, yj = poly[j].y;
    if (((yi > py) !== (yj > py)) &&
        (px < ((xj - xi) * (py - yi)) / (yj - yi) + xi)) {
      inside = !inside;
    }
  }
  return inside;
}

// ---------------------------------------------------------------------------
// Geometry — shared by drawing and hit-testing so what you see is what you hit
// ---------------------------------------------------------------------------

function geom(house) {
  const { x, y, w, h, variant } = house;
  const o = Math.max(10, w * 0.085);      // eave overhang
  const cx = x + w / 2;
  let rh;                                  // roof height above the eaves
  if (variant === 0) rh = Math.min(h * 0.66, w * 0.82);
  else if (variant === 1) rh = Math.min(h * 0.95, w * 1.12);
  else rh = Math.min(h * 0.6, w * 0.66);   // gambrel

  let roof;
  if (variant === 2) {
    const sh = rh * 0.52;
    roof = [
      { x: x - o, y },
      { x: x + w * 0.2, y: y - sh },
      { x: x + w * 0.36, y: y - rh },
      { x: x + w * 0.64, y: y - rh },
      { x: x + w * 0.8, y: y - sh },
      { x: x + w + o, y },
    ];
  } else {
    roof = [
      { x: x - o, y },
      { x: cx, y: y - rh },
      { x: x + w + o, y },
    ];
  }
  return { x, y, w, h, variant, o, rh, cx, roof, peakY: y - rh };
}

// Roof surface height at horizontal position px (for chimney / dormer placement).
function roofSurfaceY(g, px) {
  if (g.variant === 2) return g.y - g.rh * 0.5;
  const half = g.w / 2 + g.o;
  const t = Math.min(1, Math.abs(px - g.cx) / half);
  return g.y - (1 - t) * g.rh;
}

// ---------------------------------------------------------------------------
// Colour palette
// ---------------------------------------------------------------------------

const ICING_LIT = '#fff4e0';
const ICING_DARK = '#e6edf7';
const SNOW_LIT = '#f7f2e6';
const SNOW_DARK = '#e9eef7';
const GUMDROPS = ['#e8574b', '#5cb85c', '#f2a33c', '#f0dd5a', '#e77fb0', '#8fd0e8', '#b57bd6'];

// ---------------------------------------------------------------------------
// House pieces
// ---------------------------------------------------------------------------

function drawGroundShadow(ctx, g) {
  const cx = g.cx;
  const cy = g.y + g.h + 4;
  const rg = ctx.createRadialGradient(cx, cy, 2, cx, cy, g.w * 0.78);
  rg.addColorStop(0, 'rgba(8,12,28,0.42)');
  rg.addColorStop(1, 'rgba(8,12,28,0)');
  ctx.fillStyle = rg;
  ctx.beginPath();
  ctx.ellipse(cx, cy, g.w * 0.78, g.h * 0.12, 0, 0, Math.PI * 2);
  ctx.fill();
}

function drawLightPool(ctx, g) {
  const cx = g.cx;
  const cy = g.y + g.h + 2;
  const r = g.w * 1.55;
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  const rg = ctx.createRadialGradient(cx, cy, 3, cx, cy, r);
  rg.addColorStop(0, 'rgba(255,198,112,0.55)');
  rg.addColorStop(0.4, 'rgba(255,164,74,0.24)');
  rg.addColorStop(1, 'rgba(255,140,60,0)');
  ctx.fillStyle = rg;
  ctx.beginPath();
  ctx.ellipse(cx, cy, r, r * 0.5, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

function drawBody(ctx, g, lit, rng) {
  const { x, y, w, h } = g;
  const r = Math.min(w, h) * 0.05;
  const grad = ctx.createLinearGradient(0, y, 0, y + h);
  if (lit) {
    grad.addColorStop(0, '#cd8049');
    grad.addColorStop(1, '#93502b');
  } else {
    grad.addColorStop(0, '#9c6240');
    grad.addColorStop(1, '#714227');
  }
  roundRectPath(ctx, x, y, w, h, r);
  ctx.fillStyle = grad;
  ctx.fill();
  ctx.lineWidth = 2;
  ctx.strokeStyle = lit ? '#713c22' : '#50301f';
  ctx.stroke();

  // gingerbread crumb speckles
  ctx.save();
  roundRectPath(ctx, x + 2, y + 2, w - 4, h - 4, r);
  ctx.clip();
  const dots = Math.floor((w * h) / 950);
  for (let i = 0; i < dots; i++) {
    const dx = x + rng() * w;
    const dy = y + rng() * h;
    const s = 1 + rng() * 2;
    ctx.globalAlpha = 0.1 + rng() * 0.12;
    ctx.fillStyle = rng() < 0.55 ? '#4e2c17' : '#e7bf95';
    ctx.fillRect(dx, dy, s, s);
  }
  ctx.restore();
  ctx.globalAlpha = 1;
}

function drawChimneyBase(ctx, g, lit) {
  let cxp;
  if (g.variant === 0) cxp = g.x + g.w * 0.24;
  else if (g.variant === 1) cxp = g.x + g.w * 0.72;
  else cxp = g.x + g.w * 0.52;
  const cw = Math.max(13, g.w * 0.11);
  const surfaceY = roofSurfaceY(g, cxp);
  const topY = surfaceY - cw * 1.5;

  ctx.fillStyle = lit ? '#5c2f1d' : '#43241a';
  roundRectPath(ctx, cxp - cw / 2, topY, cw, g.y - topY + 4, 2);
  ctx.fill();
  // brick hint
  ctx.strokeStyle = lit ? 'rgba(150,90,55,0.5)' : 'rgba(110,70,50,0.45)';
  ctx.lineWidth = 1;
  for (let by = topY + 5; by < g.y; by += 7) {
    ctx.beginPath();
    ctx.moveTo(cxp - cw / 2, by);
    ctx.lineTo(cxp + cw / 2, by);
    ctx.stroke();
  }
  // snow cap
  ctx.fillStyle = lit ? SNOW_LIT : SNOW_DARK;
  roundRectPath(ctx, cxp - cw / 2 - 2, topY - 5, cw + 4, 8, 4);
  ctx.fill();
  return { x: cxp, topY: topY - 5, w: cw };
}

function drawRoof(ctx, g, lit, rng) {
  const p = g.roof;
  polyPath(ctx, p);
  const grad = ctx.createLinearGradient(0, g.peakY, 0, g.y);
  if (lit) {
    grad.addColorStop(0, '#a24d34');
    grad.addColorStop(1, '#73301f');
  } else {
    grad.addColorStop(0, '#603327');
    grad.addColorStop(1, '#43241b');
  }
  ctx.fillStyle = grad;
  ctx.fill();
  ctx.lineWidth = 2;
  ctx.strokeStyle = lit ? '#492012' : '#2f150e';
  ctx.stroke();

  // Snow crust along the upper roof slopes (clipped so it hugs the roof).
  ctx.save();
  polyPath(ctx, p);
  ctx.clip();
  const sw = Math.max(5, g.rh * 0.15);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  const traceUpper = () => {
    ctx.beginPath();
    ctx.moveTo(p[0].x, p[0].y);
    for (let i = 1; i < p.length; i++) ctx.lineTo(p[i].x, p[i].y);
  };
  ctx.strokeStyle = lit ? SNOW_LIT : SNOW_DARK;
  ctx.lineWidth = sw * 2;
  traceUpper();
  ctx.stroke();
  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = sw;
  traceUpper();
  ctx.stroke();
  // a few brighter lumps along the snow line
  for (let i = 0; i < 5; i++) {
    const t = 0.12 + rng() * 0.76;
    const seg = Math.floor(t * (p.length - 1));
    const a = p[seg], b = p[Math.min(seg + 1, p.length - 1)];
    const f = t * (p.length - 1) - seg;
    const bx = a.x + (b.x - a.x) * f;
    const by = a.y + (b.y - a.y) * f;
    ctx.beginPath();
    ctx.arc(bx, by + sw * 0.4, sw * (0.5 + rng() * 0.5), 0, Math.PI * 2);
    ctx.fillStyle = '#ffffff';
    ctx.fill();
  }
  ctx.restore();

  // Snow lumps hanging off the eaves
  const el = { x: p[0].x, y: p[0].y };
  const er = { x: p[p.length - 1].x, y: p[p.length - 1].y };
  ctx.fillStyle = lit ? SNOW_LIT : SNOW_DARK;
  for (let x = el.x + 4; x < er.x - 2; x += 7) {
    const rr = 2 + rng() * 2.5;
    ctx.beginPath();
    ctx.arc(x, g.y + 1, rr, 0, Math.PI);
    ctx.fill();
  }
}

function drawAtticWindow(ctx, g, lit, tint) {
  const cy = g.y - g.rh * 0.32;
  const r = Math.max(5, Math.min(g.w * 0.06, g.rh * 0.14));
  // icing ring
  ctx.beginPath();
  ctx.arc(g.cx, cy, r + 2.5, 0, Math.PI * 2);
  ctx.fillStyle = lit ? '#ffe9c2' : '#dfe7f2';
  ctx.fill();
  if (lit) {
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    const bg = ctx.createRadialGradient(g.cx, cy, 1, g.cx, cy, r * 4);
    bg.addColorStop(0, tint.glow);
    bg.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = bg;
    ctx.beginPath();
    ctx.arc(g.cx, cy, r * 4, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
    const gg = ctx.createRadialGradient(g.cx, cy - r * 0.3, 1, g.cx, cy, r);
    gg.addColorStop(0, '#fff4c8');
    gg.addColorStop(1, tint.amber2);
    ctx.fillStyle = gg;
  } else {
    ctx.fillStyle = '#1a1630';
  }
  ctx.beginPath();
  ctx.arc(g.cx, cy, r, 0, Math.PI * 2);
  ctx.fill();
  // cross mullion
  ctx.strokeStyle = lit ? 'rgba(120,60,20,0.55)' : 'rgba(160,180,210,0.25)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(g.cx - r, cy); ctx.lineTo(g.cx + r, cy);
  ctx.moveTo(g.cx, cy - r); ctx.lineTo(g.cx, cy + r);
  ctx.stroke();
}

function drawFinial(ctx, g, lit) {
  const px = g.cx;
  const py = g.peakY;
  ctx.strokeStyle = lit ? '#8a6a3a' : '#5a5040';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(px, py);
  ctx.lineTo(px, py - 14);
  ctx.stroke();
  // little star
  const sr = 5;
  ctx.beginPath();
  for (let i = 0; i < 10; i++) {
    const a = -Math.PI / 2 + (i * Math.PI) / 5;
    const rr = i % 2 === 0 ? sr : sr * 0.45;
    const x = px + Math.cos(a) * rr;
    const y = py - 14 + Math.sin(a) * rr;
    if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
  }
  ctx.closePath();
  ctx.fillStyle = lit ? '#ffdd6e' : '#c9b778';
  ctx.fill();
  if (lit) {
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    const bg = ctx.createRadialGradient(px, py - 14, 1, px, py - 14, 18);
    bg.addColorStop(0, 'rgba(255,220,120,0.7)');
    bg.addColorStop(1, 'rgba(255,220,120,0)');
    ctx.fillStyle = bg;
    ctx.beginPath();
    ctx.arc(px, py - 14, 18, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }
}

function drawWindow(ctx, cx, cy, ww, wh, lit, tint, shape) {
  const half = wh / 2;
  const path = (px, py, pw, ph, pad) => {
    if (shape === 'arch') {
      const left = px - pad, right = px + pw + pad;
      const top = py - pad, bot = py + ph + pad;
      const rad = (right - left) / 2;
      ctx.beginPath();
      ctx.moveTo(left, bot);
      ctx.lineTo(left, top + rad);
      ctx.arc(left + rad, top + rad, rad, Math.PI, 0);
      ctx.lineTo(right, bot);
      ctx.closePath();
    } else {
      roundRectPath(ctx, px - pad, py - pad, pw + pad * 2, ph + pad * 2, 3);
    }
  };

  // shutters (dark wooden boards flanking the glass)
  if (shape !== 'arch') {
    ctx.fillStyle = lit ? '#54301b' : '#37220f';
    roundRectPath(ctx, cx - ww / 2 - ww * 0.46, cy - half, ww * 0.38, wh, 2);
    ctx.fill();
    roundRectPath(ctx, cx + ww / 2 + ww * 0.08, cy - half, ww * 0.38, wh, 2);
    ctx.fill();
    ctx.strokeStyle = lit ? 'rgba(140,95,60,0.5)' : 'rgba(70,50,32,0.6)';
    ctx.lineWidth = 1;
    for (let i = 1; i < 4; i++) {
      const yy = cy - half + (wh * i) / 4;
      ctx.beginPath();
      ctx.moveTo(cx - ww / 2 - ww * 0.44, yy);
      ctx.lineTo(cx - ww / 2 - ww * 0.1, yy);
      ctx.moveTo(cx + ww / 2 + ww * 0.1, yy);
      ctx.lineTo(cx + ww / 2 + ww * 0.44, yy);
      ctx.stroke();
    }
  }

  // icing frame
  path(cx - ww / 2, cy - half, ww, wh, 3.5);
  ctx.fillStyle = lit ? ICING_LIT : ICING_DARK;
  ctx.fill();

  if (lit) {
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    const bg = ctx.createRadialGradient(cx, cy, 1, cx, cy, ww * 2.4);
    bg.addColorStop(0, tint.glow);
    bg.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = bg;
    ctx.beginPath();
    ctx.arc(cx, cy, ww * 2.4, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  // glass
  path(cx - ww / 2, cy - half, ww, wh, 0);
  const gg = ctx.createLinearGradient(0, cy - half, 0, cy + half);
  if (lit) {
    gg.addColorStop(0, '#fff5cc');
    gg.addColorStop(0.55, tint.amber);
    gg.addColorStop(1, tint.amber2);
  } else {
    gg.addColorStop(0, '#2a2548');
    gg.addColorStop(1, '#121026');
  }
  ctx.fillStyle = gg;
  ctx.fill();

  // mullions
  ctx.strokeStyle = lit ? 'rgba(120,60,20,0.5)' : 'rgba(150,170,205,0.22)';
  ctx.lineWidth = 1.4;
  ctx.beginPath();
  ctx.moveTo(cx, cy - half); ctx.lineTo(cx, cy + half);
  ctx.moveTo(cx - ww / 2, cy); ctx.lineTo(cx + ww / 2, cy);
  ctx.stroke();

  // glassy sheen when dark
  if (!lit) {
    ctx.strokeStyle = 'rgba(190,210,240,0.18)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(cx - ww * 0.3, cy + half * 0.7);
    ctx.lineTo(cx + ww * 0.1, cy - half * 0.7);
    ctx.stroke();
  }

  // snow on the sill
  ctx.fillStyle = lit ? 'rgba(255,244,214,0.95)' : 'rgba(233,240,252,0.95)';
  ctx.fillRect(cx - ww / 2 - 3, cy + half + 2.5, ww + 6, 3);
}

function drawWreath(ctx, cx, cy, r, lit, bowColor) {
  const n = 9;
  const greensLit = ['#4f9b57', '#3f8a4a', '#63ad69'];
  const greensDark = ['#3f6b46', '#345c39', '#477a50'];
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2;
    const px = cx + Math.cos(a) * r * 0.8;
    const py = cy + Math.sin(a) * r * 0.8;
    ctx.fillStyle = lit ? greensLit[i % 3] : greensDark[i % 3];
    ctx.beginPath();
    ctx.arc(px, py, r * 0.42, 0, Math.PI * 2);
    ctx.fill();
  }
  // berries
  ctx.fillStyle = lit ? '#ff5a5a' : '#9c4040';
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2 + 0.6;
    ctx.beginPath();
    ctx.arc(cx + Math.cos(a) * r * 0.55, cy + Math.sin(a) * r * 0.55, r * 0.13, 0, Math.PI * 2);
    ctx.fill();
  }
  // bow
  ctx.fillStyle = lit ? bowColor : '#8d3a3a';
  ctx.beginPath();
  ctx.arc(cx, cy + r * 0.35, r * 0.32, 0, Math.PI * 2);
  ctx.fill();
  if (lit) {
    ctx.fillStyle = '#ffe066';
    ctx.beginPath();
    ctx.arc(cx, cy + r * 0.35, r * 0.1, 0, Math.PI * 2);
    ctx.fill();
  }
}

function doorPath(ctx, x, y, w, h) {
  const rad = w * 0.5;
  ctx.beginPath();
  ctx.moveTo(x, y + h);
  ctx.lineTo(x, y + rad);
  ctx.arc(x + w / 2, y + rad, rad, Math.PI, 0);
  ctx.lineTo(x + w, y + h);
  ctx.closePath();
}

function drawDoor(ctx, g, lit, v) {
  const dw = Math.min(g.w * 0.3, 46);
  const dh = Math.min(g.h * 0.42, dw * 1.8);
  const dx = g.cx - dw / 2;
  const dy = g.y + g.h - dh;

  // icing frame
  doorPath(ctx, dx - 4, dy - 4, dw + 8, dh + 4);
  ctx.fillStyle = lit ? ICING_LIT : ICING_DARK;
  ctx.fill();

  // door leaf
  doorPath(ctx, dx, dy, dw, dh);
  const dg = ctx.createLinearGradient(0, dy, 0, dy + dh);
  if (lit) {
    dg.addColorStop(0, '#7d4728');
    dg.addColorStop(1, '#5a301a');
  } else {
    dg.addColorStop(0, '#5c3924');
    dg.addColorStop(1, '#40281a');
  }
  ctx.fillStyle = dg;
  ctx.fill();
  ctx.strokeStyle = lit ? '#3f2011' : '#2c1a10';
  ctx.lineWidth = 1.5;
  ctx.stroke();

  // plank lines
  ctx.strokeStyle = lit ? 'rgba(40,22,12,0.4)' : 'rgba(28,18,12,0.4)';
  ctx.lineWidth = 1;
  for (let i = 1; i < 3; i++) {
    const px = dx + (dw * i) / 3;
    ctx.beginPath();
    ctx.moveTo(px, dy + dw * 0.5);
    ctx.lineTo(px, dy + dh);
    ctx.stroke();
  }

  // knob
  ctx.fillStyle = lit ? 'rgba(255,220,150,0.9)' : 'rgba(200,212,230,0.55)';
  ctx.beginPath();
  ctx.arc(dx + dw * 0.76, dy + dh * 0.6, 2.4, 0, Math.PI * 2);
  ctx.fill();

  // wreath
  drawWreath(ctx, dx + dw / 2, dy + dh * 0.36, dw * 0.4, lit, v.bowColor);

  // variant 1: little candy-stripe awning over the door
  if (g.variant === 1) {
    const aw = dw + 18;
    const ax = g.cx - aw / 2;
    const ay = dy - 10;
    ctx.beginPath();
    ctx.moveTo(ax, ay);
    ctx.lineTo(ax + aw, ay);
    ctx.lineTo(ax + aw - 6, ay + 9);
    ctx.lineTo(ax + 6, ay + 9);
    ctx.closePath();
    const stripeColors = ['#d84a45', '#f3efe6'];
    const stripes = 7;
    for (let i = 0; i < stripes; i++) {
      const sx0 = ax + (aw * i) / stripes;
      const sx1 = ax + (aw * (i + 1)) / stripes;
      ctx.beginPath();
      ctx.moveTo(sx0, ay);
      ctx.lineTo(sx1, ay);
      ctx.lineTo(sx1 - 6 / stripes, ay + 9);
      ctx.lineTo(sx0 - 6 / stripes, ay + 9);
      ctx.closePath();
      ctx.fillStyle = lit ? stripeColors[i % 2] : (i % 2 ? '#7d7870' : '#6d4a44');
      ctx.fill();
    }
  }
}

function icingEaves(ctx, g, lit, rng) {
  const y = g.y;
  const x1 = g.x - g.o;
  const x2 = g.x + g.w + g.o;
  const r = Math.max(4, g.w * 0.035);
  ctx.fillStyle = lit ? ICING_LIT : ICING_DARK;
  ctx.fillRect(x1, y - 1, x2 - x1, 3);
  for (let cx = x1 + r; cx + r <= x2 + 0.1; cx += r * 2) {
    ctx.beginPath();
    ctx.arc(cx, y + 1, r, 0, Math.PI);   // hangs below the eave line
    ctx.fill();
  }
  // occasional longer icing drips
  ctx.fillStyle = lit ? 'rgba(255,244,224,0.9)' : 'rgba(230,237,247,0.9)';
  const drips = 2 + Math.floor(rng() * 3);
  for (let i = 0; i < drips; i++) {
    const dx = x1 + r + rng() * (x2 - x1 - 2 * r);
    const dh = r * (1.2 + rng() * 1.4);
    ctx.beginPath();
    ctx.moveTo(dx - 2, y + 1);
    ctx.quadraticCurveTo(dx, y + dh, dx + 2, y + 1);
    ctx.fill();
  }
}

function drawGumdrop(ctx, x, y, r, color) {
  const g = ctx.createLinearGradient(0, y - r, 0, y + r);
  g.addColorStop(0, color);
  g.addColorStop(1, 'rgba(0,0,0,0.25)');
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.arc(x, y, r, Math.PI, 0);          // dome
  ctx.lineTo(x + r, y);
  ctx.lineTo(x - r, y);
  ctx.closePath();
  ctx.fill();
  // sugar highlight
  ctx.fillStyle = 'rgba(255,255,255,0.65)';
  ctx.beginPath();
  ctx.arc(x - r * 0.35, y - r * 0.4, r * 0.22, 0, Math.PI * 2);
  ctx.fill();
}

function drawGumdropRow(ctx, g, v) {
  const y = g.y + 1;
  const x1 = g.x - g.o + 4;
  const x2 = g.x + g.w + g.o - 4;
  const n = v.gumN;
  const step = (x2 - x1) / (n - 1 || 1);
  for (let i = 0; i < n; i++) {
    const x = x1 + step * i + (v.gumOff - 3);
    const r = Math.max(3.5, g.w * 0.032);
    const col = GUMDROPS[(i + v.gumShift) % GUMDROPS.length];
    drawGumdrop(ctx, x, y, r, col);
  }
}

// Candy cane built from a polyline of alternating red/white segments.
function drawCandyCane(ctx, x, y, scale) {
  const h = 34 * scale;
  const rr = 9 * scale;
  const pts = [];
  const shaftSteps = 7;
  for (let i = 0; i <= shaftSteps; i++) {
    const t = i / shaftSteps;
    pts.push({ x, y: y - h * t });
  }
  const cy = y - h;
  const hookSteps = 9;
  for (let i = 1; i <= hookSteps; i++) {
    const a = Math.PI + (Math.PI * 1.15 * i) / hookSteps; // over the top
    pts.push({ x: x + rr + Math.cos(a) * rr, y: cy + Math.sin(a) * rr });
  }
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  for (let i = 0; i < pts.length - 1; i++) {
    // red every other segment, white otherwise
    ctx.strokeStyle = i % 2 === 0 ? '#e85050' : '#fbf7f0';
    ctx.lineWidth = 5.2 * scale;
    ctx.beginPath();
    ctx.moveTo(pts[i].x, pts[i].y);
    ctx.lineTo(pts[i + 1].x, pts[i + 1].y);
    ctx.stroke();
  }
}

function drawSnowBank(ctx, g, lit) {
  const by = g.y + g.h;
  const x1 = g.x - g.o - 6;
  const x2 = g.x + g.w + g.o + 6;
  const base = lit ? SNOW_LIT : SNOW_DARK;
  ctx.fillStyle = base;
  ctx.beginPath();
  ctx.moveTo(x1, by + 8);
  const bumps = 5;
  for (let i = 0; i < bumps; i++) {
    const xa = x1 + ((x2 - x1) * i) / bumps;
    const xb = x1 + ((x2 - x1) * (i + 1)) / bumps;
    const mid = (xa + xb) / 2;
    const hgt = 4 + (i % 2 === 0 ? 4 : 2);
    ctx.quadraticCurveTo(mid, by - hgt, xb, by + 1);
  }
  ctx.lineTo(x2, by + 8);
  ctx.closePath();
  ctx.fill();
  // cool shadow line
  ctx.fillStyle = lit ? 'rgba(200,190,180,0.35)' : 'rgba(150,170,200,0.35)';
  ctx.fillRect(x1 + 4, by + 5, x2 - x1 - 8, 2);
}

function drawSnowCandies(ctx, g, v) {
  const by = g.y + g.h + 2;
  const rng2 = mulberry32(seedFor(g) ^ 0x5bd1e995);
  for (let i = 0; i < v.snowCandy; i++) {
    const x = g.x + g.w * (0.15 + 0.7 * ((i + 0.5) / v.snowCandy)) + (rng2() - 0.5) * 14;
    const r = Math.max(3.5, g.w * 0.03);
    drawGumdrop(ctx, x, by + 4, r, GUMDROPS[(i + v.gumShift + 3) % GUMDROPS.length]);
  }
}

function drawSmoke(ctx, g, v, chimney, time) {
  const baseX = chimney.x;
  const baseY = chimney.topY;
  for (let i = 0; i < 3; i++) {
    const tt = (time * 0.35 + v.phase + i * 0.34) % 1;
    const sy = baseY - 4 - tt * g.h * 0.55;
    const sx = baseX + Math.sin(tt * 3 + v.phase + i) * (6 + tt * 10);
    const rr = 5 + tt * 14;
    ctx.globalAlpha = (1 - tt) * 0.22;
    ctx.fillStyle = '#dfe6ef';
    ctx.beginPath();
    ctx.arc(sx, sy, rr, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalAlpha = 1;
}

// ---------------------------------------------------------------------------
// One house
// ---------------------------------------------------------------------------

function drawHouse(ctx, house, state) {
  const g = geom(house);
  const lit = !!house.lit;

  // Deterministic variation, seeded from the house so it never flickers.
  const vr = mulberry32(seedFor(house) ^ 0x9e3779b9);
  const tints = [
    { amber: '#ffce73', amber2: '#ff9d3c', glow: 'rgba(255,190,90,0.5)' },
    { amber: '#ffd27f', amber2: '#ffab52', glow: 'rgba(255,200,100,0.5)' },
    { amber: '#ffc45e', amber2: '#ff8f2e', glow: 'rgba(255,170,70,0.5)' },
  ];
  const v = {
    gumN: 4 + Math.floor(vr() * 4),
    gumOff: vr() * 6,
    gumShift: Math.floor(vr() * GUMDROPS.length),
    cane: vr() < 0.85,
    smoke: vr() < 0.8,
    bowColor: ['#d63b3b', '#e8574a', '#c9302c'][Math.floor(vr() * 3)],
    tint: tints[Math.floor(vr() * tints.length)],
    snowCandy: 1 + Math.floor(vr() * 3),
    phase: vr() * Math.PI * 2,
  };

  const rng = mulberry32(seedFor(house)); // structural speckles, stable per house

  drawGroundShadow(ctx, g);
  drawBody(ctx, g, lit, rng);
  drawDoor(ctx, g, lit, v);

  // windows per variant
  if (g.variant === 0) {
    const ww = g.w * 0.17, wh = g.h * 0.2;
    const wy = g.y + g.h * 0.44;
    drawWindow(ctx, g.x + g.w * 0.28, wy, ww, wh, lit, v.tint, 'square');
    drawWindow(ctx, g.x + g.w * 0.72, wy, ww, wh, lit, v.tint, 'square');
  } else if (g.variant === 1) {
    const ww = g.w * 0.22, wh = g.h * 0.22;
    const wy = g.y + g.h * 0.32;
    drawWindow(ctx, g.x + g.w * 0.5, wy, ww, wh, lit, v.tint, 'arch');
    const ww2 = g.w * 0.17, wh2 = g.h * 0.15;
    drawWindow(ctx, g.x + g.w * 0.26, g.y + g.h * 0.64, ww2, wh2, lit, v.tint, 'square');
    drawWindow(ctx, g.x + g.w * 0.74, g.y + g.h * 0.64, ww2, wh2, lit, v.tint, 'square');
  } else {
    const ww = g.w * 0.15, wh = g.h * 0.26;
    const wy = g.y + g.h * 0.42;
    drawWindow(ctx, g.x + g.w * 0.26, wy, ww, wh, lit, v.tint, 'arch');
    drawWindow(ctx, g.x + g.w * 0.74, wy, ww, wh, lit, v.tint, 'arch');
  }

  const chimney = drawChimneyBase(ctx, g, lit);
  drawRoof(ctx, g, lit, rng);
  drawAtticWindow(ctx, g, lit, v.tint);
  if (g.variant === 1) drawFinial(ctx, g, lit);
  icingEaves(ctx, g, lit, rng);

  if (lit) {
    drawGumdropRow(ctx, g, v);
    if (v.cane) {
      const s = Math.min(1.15, g.w / 160);
      const cy = g.y + g.h;
      drawCandyCane(ctx, g.x + g.w * 0.2, cy - 2, s);
      drawCandyCane(ctx, g.x + g.w * 0.8, cy - 2, s);
    }
  }

  drawSnowBank(ctx, g, lit);

  if (lit) {
    drawSnowCandies(ctx, g, v);
    if (v.smoke) drawSmoke(ctx, g, v, chimney, state.time || 0);
  }

  // subtle warm rim on the walls when lit
  if (lit) {
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    const rg = ctx.createLinearGradient(0, g.y, 0, g.y + g.h);
    rg.addColorStop(0, 'rgba(255,180,90,0.07)');
    rg.addColorStop(1, 'rgba(255,150,60,0.0)');
    ctx.fillStyle = rg;
    roundRectPath(ctx, g.x, g.y, g.w, g.h, Math.min(g.w, g.h) * 0.05);
    ctx.fill();
    ctx.restore();
  }
}

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

export function renderVillage(ctx, state) {
  const houses = state.houses || [];
  // Light pools and shadows first so houses can sit in front of them.
  for (const house of houses) {
    const g = geom(house);
    if (house.lit) drawLightPool(ctx, g);
  }
  for (const house of houses) {
    drawHouse(ctx, house, state);
  }
}

export function houseAt(px, py, state) {
  const houses = state.houses || [];
  for (const house of houses) {
    const g = geom(house);
    // Body rectangle (with icing margin) ...
    if (px >= g.x - g.o && px <= g.x + g.w + g.o &&
        py >= g.y - 1 && py <= g.y + g.h + 7) {
      return house;
    }
    // ... plus the full roof silhouette (triangle or gambrel).
    if (pointInPoly(px, py, g.roof)) return house;
  }
  return null;
}
