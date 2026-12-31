// STAR CREW - character cosmetics. Draws a player (colour + hat/outfit/mask/accessory/skin) into a cached 32x40
// canvas: the 32x32 sprite stands in the lower part, with 8 pixels of head-room for tall hats.
// Item order must match src/starcrew/shared/Cosmetics.java. A picture assets/cosmetics/<slot>_<id>.png (32x40)
// replaces the drawn version of that item, so new artwork can be added without code.

export const SLOTS = ['hat', 'outfit', 'mask', 'accessory', 'skin'];
export const W = 32, H = 40, TOP = 8;
const HAT = 0, OUTFIT = 1, MASK = 2, ACC = 3, SKIN = 4;

let sheet = null, tops = null;
/** Smooth graphics: characters are upscaled 4x with the Scale2x pixel-art filter (twice) and drawn smoothly. */
export let SMOOTH = true;
export function setSmooth(on) { SMOOTH = on; cache.clear(); urlCache.clear(); iconSmooth.clear(); }
const iconSmooth = new Map();

/** Scale2x (EPX): doubles a pixel-art image, turning stair-step edges into smooth diagonals. */
export function scale2x(src) {
  const w = src.width, h = src.height;
  const sg = src.getContext ? src.getContext('2d') : null;
  let data;
  if (sg) data = sg.getImageData(0, 0, w, h);
  else { const t = document.createElement('canvas'); t.width = w; t.height = h; const tg = t.getContext('2d'); tg.drawImage(src, 0, 0); data = tg.getImageData(0, 0, w, h); }
  const p = new Uint32Array(data.data.buffer);
  const out = document.createElement('canvas'); out.width = w * 2; out.height = h * 2;
  const og = out.getContext('2d'), od = og.createImageData(w * 2, h * 2), q = new Uint32Array(od.data.buffer);
  const W2 = w * 2;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const P = p[y * w + x];
    const A = y > 0 ? p[(y - 1) * w + x] : P, D = y < h - 1 ? p[(y + 1) * w + x] : P;
    const C = x > 0 ? p[y * w + x - 1] : P, B = x < w - 1 ? p[y * w + x + 1] : P;
    const o = (y * 2) * W2 + x * 2;
    q[o] = (C === A && C !== D && A !== B) ? A : P;
    q[o + 1] = (A === B && A !== C && B !== D) ? B : P;
    q[o + W2] = (D === C && D !== B && C !== A) ? C : P;
    q[o + W2 + 1] = (B === D && B !== A && D !== C) ? D : P;
  }
  og.putImageData(od, 0, 0);
  return out;
}

/** A smooth (2x Scale2x) version of a pixel-art picture such as a station icon; the original until loaded. */
export function smoothPicture(img, key) {
  if (!SMOOTH) return img;
  let c = iconSmooth.get(key);
  if (!c) { c = scale2x(img); iconSmooth.set(key, c); }
  return c;
}
const pictures = {};          // 'hat_3' -> Image
const cache = new Map(), urlCache = new Map();

/** Call once the players sheet is loaded; pictureFiles = ["hat_9.png", ...] from map.json. */
export function initCosmetics(sheetImage, pictureFiles = []) {
  sheet = sheetImage;
  const c = document.createElement('canvas'); c.width = sheet.naturalWidth; c.height = 32;
  const g = c.getContext('2d'); g.drawImage(sheet, 0, 0);
  const data = g.getImageData(0, 0, c.width, 32).data;
  tops = [];
  for (let f = 0; f < 18; f++) {          // first opaque row of each frame (walk animation bob)
    let top = 0;
    outer: for (let y = 0; y < 32; y++) for (let x = 0; x < 32; x++) if (data[(y * c.width + f * 32 + x) * 4 + 3] > 10) { top = y; break outer; }
    tops.push(top);
  }
  for (const file of pictureFiles) { const im = new Image(); im.src = '/cosmetics/' + file; pictures[file.replace('.png', '')] = im; }
  cache.clear(); urlCache.clear();
}
export const cosmeticsReady = () => !!tops;

const dirOf = frame => frame >= 16 ? (frame === 16 ? 'body' : 'ghost') : ['down', 'up', 'left', 'right'][Math.floor(frame / 4)];

/** The composed character as a 32x40 canvas (cached). */
export function lookCanvas(color, look, frame) {
  look = look || [0, 0, 0, 0, 0];
  const key = `${color}|${look.join(',')}|${frame}`;
  let c = cache.get(key);
  if (c) return c;
  c = document.createElement('canvas'); c.width = W; c.height = H;
  if (!sheet || !tops) return c;
  const g = c.getContext('2d'); g.imageSmoothingEnabled = false;
  const dir = dirOf(frame);
  const bob = Math.max(0, tops[frame] - tops[Math.floor(frame / 4) * 4 >= 16 ? frame : Math.floor(frame / 4) * 4]);

  // 1. the character itself, recoloured by skin + outfit (pixel work on a separate 32x32 canvas)
  const body = document.createElement('canvas'); body.width = 32; body.height = 32;
  const bg = body.getContext('2d'); bg.drawImage(sheet, frame * 32, color * 32, 32, 32, 0, 0, 32, 32);
  if (look[SKIN]) applySkin(bg, look[SKIN]);
  if (look[OUTFIT] && dir !== 'body' && dir !== 'ghost') applyOutfit(bg, look[OUTFIT], dir, bob);

  const ctx = { g, dir, bob, y0: TOP + bob, color };
  if (dir !== 'body') { if (look[ACC]) drawItem(ctx, ACC, look[ACC], 'back'); }
  g.drawImage(body, 0, TOP);
  if (dir === 'body') { if (SMOOTH) c = scale2x(scale2x(c)); cache.set(key, c); return c; }
  if (dir !== 'ghost') {
    if (look[ACC]) drawItem(ctx, ACC, look[ACC], 'front');
    if (look[MASK] && dir !== 'up') drawItem(ctx, MASK, look[MASK], 'front');
  }
  if (look[HAT]) drawItem(ctx, HAT, look[HAT], 'front');
  if (SMOOTH) c = scale2x(scale2x(c)); // 128x160, smooth edges
  if (cache.size > 3000) cache.clear();
  cache.set(key, c);
  return c;
}

/** Same picture as a data URL, for <img> tags in lists and menus. */
export function lookURL(color, look, frame) {
  const key = `${color}|${(look || []).join(',')}|${frame}`;
  let u = urlCache.get(key);
  if (!u && tops) { u = lookCanvas(color, look, frame).toDataURL(); urlCache.set(key, u); }
  return u || '';
}

function drawItem(ctx, slot, id, layer) {
  const pic = pictures[`${SLOTS[slot]}_${id}`];
  if (pic && pic.complete && pic.naturalWidth) { if (layer === 'front') ctx.g.drawImage(pic, 0, ctx.bob); return; }
  const drawers = [HATS, null, MASKS, ACCESSORIES][slot];
  const d = drawers && drawers[id];
  if (d) d(ctx, layer);
}

// ------------------------------------------------------------------ pixel helpers
const isOutline = (r, g, b) => r + g + b < 200;
const isSkinPx = (r, g, b) => r > 230 && g > 185 && b > 160 && r > b + 12;
const lum = (r, g, b) => 0.3 * r + 0.59 * g + 0.11 * b;
const mix = (a, b, t) => Math.round(a + (b - a) * t);

function eachPixel(g, fn) {
  const im = g.getImageData(0, 0, 32, 32), d = im.data;
  for (let y = 0; y < 32; y++) for (let x = 0; x < 32; x++) {
    const i = (y * 32 + x) * 4;
    if (d[i + 3] < 10) continue;
    const out = fn(d[i], d[i + 1], d[i + 2], x, y);
    if (out) { d[i] = out[0]; d[i + 1] = out[1]; d[i + 2] = out[2]; }
  }
  g.putImageData(im, 0, 0);
}

// ------------------------------------------------------------------ skins (whole suit)
function applySkin(g, id) {
  eachPixel(g, (r, gr, b, x, y) => {
    const L = lum(r, gr, b);
    if (isOutline(r, gr, b)) {
      if (id === 3) return [Math.min(255, r + 70), Math.min(255, gr + 20), Math.min(255, b + 120)]; // neon edges
      if (id === 5) return [mix(r, 60, 0.5), mix(gr, 20, 0.5), mix(b, 90, 0.5)];
      return null;
    }
    if (isSkinPx(r, gr, b)) return null;
    switch (id) {
      case 1: return [mix(r, L * 0.85 + 45, 0.75), mix(gr, L * 0.9 + 50, 0.75), mix(b, L + 70, 0.75)];          // Metallic
      case 2: { const star = ((x * 73 + y * 151) % 29) === 0;                                                       // Galaxy
        return star ? [255, 255, 255] : [mix(r, 50 + L * 0.2, 0.7), mix(gr, 30 + L * 0.15, 0.7), mix(b, 110 + L * 0.35, 0.7)]; }
      case 3: return [Math.min(255, r * 1.25 + 20), Math.min(255, gr * 1.25 + 20), Math.min(255, b * 1.25 + 20)]; // Neon
      case 4: return [mix(r, 255, 0.45), mix(gr, 255, 0.45), mix(b, 255, 0.45)];                                    // Pastel
      case 5: return [r * 0.45, gr * 0.45, b * 0.5];                                                                  // Shadow
      case 6: return [mix(r, 242 * L / 170, 0.7), mix(gr, 196 * L / 170, 0.7), mix(b, 70 * L / 170, 0.7)];          // Golden
      default: return null;
    }
  });
}

// ------------------------------------------------------------------ outfits (torso rows ~21-28)
function applyOutfit(g, id, dir, bob) {
  const t0 = 21 + bob, t1 = 28 + bob;
  eachPixel(g, (r, gr, b, x, y) => {
    if (y < t0 || y > t1 || isOutline(r, gr, b) || isSkinPx(r, gr, b)) return null;
    const L = lum(r, gr, b) / 200;
    const shade = c => [c[0] * (0.75 + 0.3 * L), c[1] * (0.75 + 0.3 * L), c[2] * (0.75 + 0.3 * L)].map(v => Math.min(255, v));
    switch (id) {
      case 1: { // Space Suit: white suit with a blue chest badge
        if (dir === 'down' && x >= 18 && x <= 20 && y >= t0 + 2 && y <= t0 + 4) return [80, 140, 240];
        return shade([238, 242, 255]); }
      case 2: { // Lab Coat: white coat open in the middle
        if ((dir === 'down') && (x === 15 || x === 16)) return null;
        return shade([245, 245, 250]); }
      case 3: { // Captain: navy jacket, gold buttons and shoulders
        if (y === t0 && (dir !== 'up')) return [242, 201, 76];
        if (dir === 'down' && x === 16 && (y === t0 + 2 || y === t0 + 4)) return [242, 201, 76];
        return shade([45, 60, 130]); }
      case 4: { // Overalls: denim bottom with straps
        if (y >= t0 + 3) return shade([70, 105, 175]);
        if (dir === 'down' || dir === 'up') return (x === 11 || x === 12 || x === 19 || x === 20) ? shade([70, 105, 175]) : null;
        return (x === 15 || x === 16) ? shade([70, 105, 175]) : null; }
      case 5: // Stripes
        return (y - t0) % 2 === 0 ? shade([250, 250, 250]) : null;
      default: return null;
    }
  });
}

// ------------------------------------------------------------------ drawing helpers for items
function px(g, x, y, w, h, color) { g.fillStyle = color; g.fillRect(x, y, w, h); }
function circle(g, x, y, r, color) { g.fillStyle = color; g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fill(); }
const OUT = '#2a2140';

// hats: (ctx.y0 + 5) is the top of the hood
const HATS = [
  null,
  ({ g, dir, y0 }) => { // Cap
    const t = y0 + 4;
    px(g, 10, t - 1, 12, 4, '#3b6fd8'); px(g, 11, t - 2, 10, 1, '#3b6fd8'); px(g, 12, t - 2, 3, 1, '#6d97ec');
    px(g, 10, t + 3, 12, 1, OUT);
    if (dir === 'down') px(g, 9, t + 3, 14, 2, '#2c55ad');
    if (dir === 'left') px(g, 5, t + 3, 7, 2, '#2c55ad');
    if (dir === 'right') px(g, 20, t + 3, 7, 2, '#2c55ad');
  },
  ({ g, y0 }) => { // Crown
    const t = y0 + 3;
    g.fillStyle = '#f2c94c';
    g.beginPath(); g.moveTo(10, t + 3); g.lineTo(10, t - 3); g.lineTo(13, t); g.lineTo(16, t - 5); g.lineTo(19, t); g.lineTo(22, t - 3); g.lineTo(22, t + 3); g.closePath(); g.fill();
    g.strokeStyle = '#9a6b12'; g.lineWidth = 1; g.stroke();
    px(g, 15, t - 1, 2, 2, '#e5484d'); px(g, 11, t + 1, 1, 1, '#4f9cf0'); px(g, 20, t + 1, 1, 1, '#4cc98a');
  },
  ({ g, y0 }) => { // Top Hat
    const t = y0 + 4;
    px(g, 11, t - 9, 10, 10, '#1d1a2b'); px(g, 12, t - 8, 2, 8, '#3b3652');
    px(g, 11, t - 2, 10, 2, '#e5484d');
    px(g, 8, t + 1, 16, 2, '#1d1a2b');
  },
  ({ g, y0 }) => { // Beanie
    const t = y0 + 4;
    px(g, 10, t - 3, 12, 6, '#9670e0'); px(g, 11, t - 4, 10, 1, '#9670e0');
    for (let x = 10; x < 22; x += 2) px(g, x, t + 1, 1, 2, '#b89cf0');
    px(g, 9, t + 1, 14, 2, '#7b57c4');
    circle(g, 16, t - 5, 2, '#f5d03f');
  },
  ({ g, y0 }) => { // Party Hat
    const t = y0 + 4;
    g.fillStyle = '#f78fc0'; g.beginPath(); g.moveTo(16, t - 11); g.lineTo(22, t + 2); g.lineTo(10, t + 2); g.closePath(); g.fill();
    px(g, 13, t - 3, 6, 1, '#f5d03f'); px(g, 12, t - 1, 8, 1, '#4fd4f0');
    g.strokeStyle = OUT; g.lineWidth = 0.8; g.beginPath(); g.moveTo(16, t - 11); g.lineTo(22, t + 2); g.lineTo(10, t + 2); g.closePath(); g.stroke();
    circle(g, 16, t - 11, 1.8, '#f5d03f');
  },
  ({ g, dir, y0 }) => { // Headphones
    const t = y0 + 5;
    g.strokeStyle = '#2b2b38'; g.lineWidth = 2;
    g.beginPath(); g.arc(16, t + 8, 10, Math.PI * 1.08, Math.PI * 1.92); g.stroke();
    const cup = (x) => { px(g, x, t + 6, 4, 6, '#2b2b38'); px(g, x + 1, t + 7, 2, 4, '#e5484d'); };
    if (dir === 'down' || dir === 'up') { cup(5); cup(23); }
    else cup(dir === 'left' ? 17 : 11);
  },
  ({ g, dir, y0 }) => { // Flower
    const t = y0 + 5, x = dir === 'left' ? 19 : dir === 'right' ? 12 : 21;
    for (const [dx, dy] of [[-2, 0], [2, 0], [0, -2], [0, 2]]) circle(g, x + dx, t + 1 + dy, 1.7, '#f78fc0');
    circle(g, x, t + 1, 1.3, '#f5d03f');
  },
  ({ g, y0 }) => { // Chef Hat
    const t = y0 + 4;
    circle(g, 12, t - 4, 3.5, '#fff'); circle(g, 16, t - 6, 4, '#fff'); circle(g, 20, t - 4, 3.5, '#fff');
    px(g, 10, t - 3, 12, 5, '#fff'); px(g, 10, t + 1, 12, 2, '#d9d6ef');
    g.strokeStyle = '#b9b4da'; g.lineWidth = 0.6; g.strokeRect(10, t - 3, 12, 6);
  },
];

// masks: eyes on rows 13-16 (+bob); down = both eyes, left/right = side view
const eyeX = dir => dir === 'left' ? [12] : dir === 'right' ? [20] : [13, 18];
const faceSpan = dir => dir === 'left' ? [8, 18] : dir === 'right' ? [14, 24] : [10, 22];
const MASKS = [
  null,
  ({ g, dir, y0 }) => { // Goggles
    const y = y0 + 15, [a, b] = faceSpan(dir);
    px(g, a, y - 1, b - a, 2, '#5a4a2a');
    for (const x of eyeX(dir)) { circle(g, x + 0.5, y, 3, '#5a4a2a'); circle(g, x + 0.5, y, 2, '#8fd3ff'); px(g, x - 1, y - 2, 1, 1, '#fff'); }
  },
  ({ g, dir, y0 }) => { // Visor
    const y = y0 + 13, [a, b] = faceSpan(dir);
    g.fillStyle = 'rgba(80,220,255,.75)'; g.fillRect(a, y, b - a, 4);
    px(g, a, y, b - a, 1, 'rgba(255,255,255,.8)'); px(g, a, y + 4, b - a, 1, OUT);
  },
  ({ g, dir, y0 }) => { // Bandana
    const y = y0 + 17, [a, b] = faceSpan(dir);
    px(g, a, y, b - a, 3, '#c0392b');
    for (let x = a + 1; x < b; x += 3) px(g, x, y + 1, 1, 1, '#fff');
    if (dir === 'down') { g.fillStyle = '#c0392b'; g.beginPath(); g.moveTo(13, y + 3); g.lineTo(19, y + 3); g.lineTo(16, y + 6); g.fill(); }
  },
  ({ g, dir, y0 }) => { // Star Glasses
    const y = y0 + 15;
    const star = (cx) => { g.fillStyle = '#f78fc0'; g.beginPath();
      for (let i = 0; i < 10; i++) { const r = i % 2 ? 1.4 : 3.2, ang = -Math.PI / 2 + i * Math.PI / 5; g.lineTo(cx + r * Math.cos(ang), y + r * Math.sin(ang)); }
      g.closePath(); g.fill(); g.strokeStyle = '#a8326a'; g.lineWidth = 0.6; g.stroke(); };
    for (const x of eyeX(dir)) star(x + 0.5);
    if (dir === 'down') px(g, 14, y - 1, 4, 1, '#a8326a');
  },
  ({ g, dir, y0 }) => { // Mustache
    const y = y0 + 18, cx = dir === 'left' ? 11 : dir === 'right' ? 21 : 16;
    g.fillStyle = '#5a3418';
    g.beginPath(); g.ellipse(cx - 2, y, 2.6, 1.3, -0.2, 0, Math.PI * 2); g.ellipse(cx + 2, y, 2.6, 1.3, 0.2, 0, Math.PI * 2); g.fill();
  },
];

// accessories: some go behind the body ('back' layer), some in front
const ACCESSORIES = [
  null,
  ({ g, dir, y0 }, layer) => { // Backpack
    const y = y0 + 20;
    if (dir === 'up' && layer === 'front') { px(g, 10, y, 12, 8, '#8a5a2b'); px(g, 11, y + 1, 10, 2, '#a8743e'); px(g, 10, y + 4, 12, 1, OUT); }
    if (dir === 'down' && layer === 'front') { px(g, 10, y + 1, 1, 6, '#5a3418'); px(g, 21, y + 1, 1, 6, '#5a3418'); }
    if (dir === 'left' && layer === 'front') px(g, 22, y, 4, 8, '#8a5a2b');
    if (dir === 'right' && layer === 'front') px(g, 6, y, 4, 8, '#8a5a2b');
  },
  ({ g, dir, y0 }, layer) => { // Scarf
    if (layer !== 'front') return;
    const y = y0 + 20;
    if (dir === 'left') px(g, 8, y, 13, 2, '#e5484d');
    else if (dir === 'right') px(g, 11, y, 13, 2, '#e5484d');
    else px(g, 9, y, 14, 2, '#e5484d');
    if (dir === 'down') { px(g, 18, y + 2, 2, 4, '#e5484d'); px(g, 18, y + 5, 2, 1, '#fff'); }
  },
  ({ g, dir, y0 }, layer) => { // Wings
    if ((dir === 'up') !== (layer === 'front')) return;
    const y = y0 + 15;
    const wing = (x, flip) => { g.fillStyle = 'rgba(235,245,255,.95)'; g.beginPath(); g.moveTo(x, y + 2); g.lineTo(x + flip * 7, y - 3); g.lineTo(x + flip * 8, y + 4); g.lineTo(x + flip * 5, y + 9); g.closePath(); g.fill();
      g.strokeStyle = '#8fb3e0'; g.lineWidth = 0.7; g.stroke(); };
    wing(8, -1); wing(24, 1);
  },
  ({ g, dir, y0 }, layer) => { // Jetpack
    const y = y0 + 18;
    const tank = x => { px(g, x, y, 4, 9, '#8f96a8'); px(g, x + 1, y + 1, 1, 7, '#c9cfdc'); px(g, x, y + 9, 4, 2, '#f2994c'); };
    if (dir === 'up' && layer === 'front') { tank(10); tank(18); }
    if (dir !== 'up' && layer === 'back') { if (dir !== 'right') tank(23); if (dir !== 'left') tank(5); }
  },
  ({ g, dir, y0 }, layer) => { // Bow Tie
    if (layer !== 'front' || dir !== 'down') return;
    const y = y0 + 21;
    g.fillStyle = '#e5484d'; g.beginPath(); g.moveTo(16, y); g.lineTo(12, y - 2); g.lineTo(12, y + 2); g.closePath(); g.fill();
    g.beginPath(); g.moveTo(16, y); g.lineTo(20, y - 2); g.lineTo(20, y + 2); g.closePath(); g.fill();
    px(g, 15, y - 1, 2, 2, '#a52a30');
  },
  ({ g, dir, y0 }, layer) => { // Star Pin
    if (layer !== 'front' || dir === 'up') return;
    const cx = dir === 'left' ? 11 : dir === 'right' ? 21 : 19, cy = y0 + 23;
    g.fillStyle = '#f2c94c'; g.beginPath();
    for (let i = 0; i < 10; i++) { const r = i % 2 ? 1 : 2.4, a = -Math.PI / 2 + i * Math.PI / 5; g.lineTo(cx + r * Math.cos(a), cy + r * Math.sin(a)); }
    g.closePath(); g.fill();
  },
];
