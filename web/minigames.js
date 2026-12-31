// STAR CREW - task mini-games (drawn on the 580x340 task canvas).
// Every panel has: title, help, done, update(dt, inp, area), draw(ctx, area), holding(), closeDelay.
// inp = { mx, my, down, clicks: [{x,y}], pressed: Set(keys), keys: Set(keys), typed: string }

export const OUTLINE = '#342C50', GREEN = '#58c47a', GOLD = '#f2c94c', RED = '#e5484d', BLUE = '#a9c4f5', LIGHT = '#f4f1ff';

const rnd = n => Math.floor(Math.random() * n);
const inside = (r, p) => p.x >= r.x && p.y >= r.y && p.x < r.x + r.w && p.y < r.y + r.h;

/** Consumes a click inside r. */
function clicked(inp, r) {
  const i = inp.clicks.findIndex(p => inside(r, p));
  if (i < 0) return false;
  inp.clicks.splice(i, 1);
  return true;
}

function roundRect(ctx, x, y, w, h, r, fill, stroke, lw = 2) {
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, r);
  if (fill) { ctx.fillStyle = fill; ctx.fill(); }
  if (stroke) { ctx.lineWidth = lw; ctx.strokeStyle = stroke; ctx.stroke(); }
}

export function bar(ctx, x, y, w, h, frac, color) {
  roundRect(ctx, x, y, w, h, h / 2, '#3a3560');
  const f = Math.max(0, Math.min(1, frac));
  if (f > 0) roundRect(ctx, x, y, Math.max(h, w * f), h, h / 2, color);
  roundRect(ctx, x, y, w, h, h / 2, null, OUTLINE, 2);
}

function label(ctx, text, cx, y, size, color) {
  ctx.font = `bold ${size}px system-ui, sans-serif`;
  ctx.fillStyle = color;
  ctx.textAlign = 'center';
  ctx.fillText(text, cx, y);
  ctx.textAlign = 'left';
}

function bigButton(ctx, r, text, color) {
  roundRect(ctx, r.x, r.y + 4, r.w, r.h, 14, OUTLINE);
  roundRect(ctx, r.x, r.y, r.w, r.h, 14, color, OUTLINE, 3);
  label(ctx, text, r.x + r.w / 2, r.y + r.h / 2 + 7, 20, OUTLINE);
}

class Panel {
  constructor(title, help) {
    this.title = title; this.help = help; this.done = false; this.closeDelay = 0.6;
  }
  holding() { return false; }
}

// ---------------------------------------------------------------- hold a button
class Hold extends Panel {
  constructor(t, seconds = 3) { super(t, 'Hold the button (or SPACE) until the gauge is full'); this.need = seconds; this.p = 0; }
  update(dt, inp, a) {
    this.btn = { x: a.x + a.w / 2 - 70, y: a.y + 50, w: 140, h: 140 };
    const on = (inp.down && inside(this.btn, { x: inp.mx, y: inp.my })) || inp.keys.has(' ');
    if (on && !this.done) this.p += dt / this.need;
    if (this.p >= 1) this.done = true;
  }
  draw(ctx, a) {
    const b = this.btn; if (!b) return;
    ctx.fillStyle = OUTLINE; ctx.beginPath(); ctx.ellipse(b.x + 70, b.y + 76, 70, 70, 0, 0, 7); ctx.fill();
    ctx.fillStyle = this.done ? GREEN : '#f28b82'; ctx.beginPath(); ctx.ellipse(b.x + 70, b.y + 70, 70, 70, 0, 0, 7); ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,.35)'; ctx.beginPath(); ctx.ellipse(b.x + 50, b.y + 30, 25, 12, 0, 0, 7); ctx.fill();
    label(ctx, this.done ? 'DONE' : 'HOLD', b.x + 70, b.y + 78, 24, OUTLINE);
    bar(ctx, a.x + 60, a.y + a.h - 50, a.w - 120, 24, this.p, GREEN);
  }
}

// ---------------------------------------------------------------- timed transfer
class Progress extends Panel {
  constructor(t, seconds = 7) { super(t, 'Start the transfer and keep the panel open'); this.need = seconds; this.p = -1; }
  update(dt, inp, a) {
    this.btn = { x: a.x + a.w / 2 - 90, y: a.y + 60, w: 180, h: 56 };
    if (this.p < 0 && clicked(inp, this.btn)) this.p = 0;
    if (this.p >= 0 && !this.done) this.p += dt / this.need;
    if (this.p >= 1) this.done = true;
  }
  draw(ctx, a) {
    if (!this.btn) return;
    if (this.p < 0) bigButton(ctx, this.btn, 'START', BLUE);
    else {
      label(ctx, this.done ? 'Transfer complete!' : `Transferring... ${Math.floor(Math.min(1, this.p) * 128)} / 128 files`, a.x + a.w / 2, a.y + 90, 18, OUTLINE);
      for (let i = 0; i < 5; i++) {
        const t = (this.p * 6 + i / 5) % 1, x = a.x + 80 + t * (a.w - 160);
        roundRect(ctx, x, a.y + 140, 16, 20, 2, '#7fa7ea', OUTLINE, 1.5);
      }
    }
    bar(ctx, a.x + 60, a.y + a.h - 50, a.w - 120, 24, Math.max(0, this.p), GREEN);
  }
}

// ---------------------------------------------------------------- click cells from shortest to tallest
class Sort extends Panel {
  constructor(t, n = 5) {
    super(t, 'Click the cells from the shortest to the tallest');
    this.h = [...Array(n).keys()].map(i => i + 1).sort(() => Math.random() - 0.5);
    this.next = 0; this.wrong = 0; this.cells = [];
  }
  update(dt, inp, a) {
    const n = this.h.length, w = (a.w - 80) / n;
    this.cells = this.h.map((hv, i) => { const hh = 30 + hv * (a.h - 110) / n; return { x: a.x + 40 + i * w + 6, y: a.y + a.h - 30 - hh, w: w - 12, h: hh }; });
    this.wrong = Math.max(0, this.wrong - dt);
    if (this.done) return;
    this.cells.forEach((c, i) => {
      if (!clicked(inp, c)) return;
      if (this.h[i] === this.next + 1) { this.next++; if (this.next === n) this.done = true; }
      else if (this.h[i] > this.next) { this.next = 0; this.wrong = 0.5; }
    });
  }
  draw(ctx) {
    this.cells.forEach((c, i) => {
      const lit = this.h[i] <= this.next;
      roundRect(ctx, c.x, c.y, c.w, c.h, 10, this.wrong > 0 ? '#f28b82' : lit ? '#8fe3a8' : '#9fb4f0', OUTLINE, 2);
      ctx.fillStyle = 'rgba(255,255,255,.3)'; ctx.fillRect(c.x + 5, c.y + 5, 5, c.h - 10);
    });
  }
}

// ---------------------------------------------------------------- memory pairs
class Pairs extends Panel {
  constructor(t) {
    super(t, 'Find the matching pairs');
    this.card = [0, 0, 1, 1, 2, 2, 3, 3].sort(() => Math.random() - 0.5);
    this.solved = Array(8).fill(false); this.first = -1; this.second = -1; this.hide = 0; this.r = [];
  }
  update(dt, inp, a) {
    const cw = 90, ch = 100, gap = 18, x0 = a.x + (a.w - (4 * cw + 3 * gap)) / 2, y0 = a.y + 20;
    this.r = this.card.map((_, i) => ({ x: x0 + (i % 4) * (cw + gap), y: y0 + Math.floor(i / 4) * (ch + gap), w: cw, h: ch }));
    if (this.done) return;
    if (this.hide > 0) { this.hide -= dt; if (this.hide <= 0) this.first = this.second = -1; return; }
    for (let i = 0; i < 8; i++) {
      if (this.solved[i] || i === this.first || !clicked(inp, this.r[i])) continue;
      if (this.first < 0) this.first = i;
      else {
        this.second = i;
        if (this.card[this.first] === this.card[i]) {
          this.solved[this.first] = this.solved[i] = true; this.first = this.second = -1;
          this.done = this.solved.every(Boolean);
        } else this.hide = 0.7;
      }
      break;
    }
  }
  draw(ctx) {
    const colors = ['#f28b82', '#7fa7ea', '#8fe3a8', GOLD];
    this.r.forEach((r, i) => {
      const open = this.solved[i] || i === this.first || i === this.second;
      roundRect(ctx, r.x, r.y, r.w, r.h, 12, open ? LIGHT : '#6e66a8', OUTLINE, 3);
      if (!open) { label(ctx, '?', r.x + r.w / 2, r.y + r.h / 2 + 10, 28, LIGHT); return; }
      const cx = r.x + r.w / 2, cy = r.y + r.h / 2; ctx.fillStyle = colors[this.card[i]]; ctx.beginPath();
      switch (this.card[i]) {
        case 0: ctx.ellipse(cx, cy, 22, 22, 0, 0, 7); break;
        case 1: ctx.rect(cx - 20, cy - 20, 40, 40); break;
        case 2: ctx.moveTo(cx, cy - 24); ctx.lineTo(cx + 24, cy + 20); ctx.lineTo(cx - 24, cy + 20); break;
        default: ctx.moveTo(cx, cy - 26); ctx.lineTo(cx + 22, cy); ctx.lineTo(cx, cy + 26); ctx.lineTo(cx - 22, cy);
      }
      ctx.fill();
      if (this.solved[i]) label(ctx, 'OK', r.x + 18, r.y + 20, 14, '#2f8f50');
    });
  }
}

// ---------------------------------------------------------------- drag plugs to sockets of the same colour
class Plugs extends Panel {
  constructor(t) {
    super(t, 'Drag each plug into the socket of the same colour');
    this.sock = [0, 1, 2, 3].sort(() => Math.random() - 0.5); this.conn = [false, false, false, false]; this.drag = -1;
  }
  update(dt, inp, a) {
    this.plugs = [0, 1, 2, 3].map(i => ({ x: a.x + 90, y: a.y + 50 + i * 70 }));
    this.socks = [0, 1, 2, 3].map(i => ({ x: a.x + a.w - 90, y: a.y + 50 + i * 70 }));
    this.mouse = { x: inp.mx, y: inp.my };
    if (this.done) return;
    if (this.drag < 0 && inp.down) this.plugs.forEach((p, i) => { if (!this.conn[i] && Math.hypot(inp.mx - p.x, inp.my - p.y) < 24) this.drag = i; });
    if (this.drag >= 0 && !inp.down) {
      this.socks.forEach((s, k) => { if (Math.hypot(inp.mx - s.x, inp.my - s.y) < 30 && this.sock[k] === this.drag) this.conn[this.drag] = true; });
      this.drag = -1;
      this.done = this.conn.every(Boolean);
    }
  }
  draw(ctx) {
    if (!this.plugs) return;
    const col = ['#f28b82', '#7fa7ea', GOLD, '#b38cf0'];
    ctx.lineCap = 'round'; ctx.lineWidth = 8;
    for (let i = 0; i < 4; i++) {
      let end = null;
      if (this.conn[i]) end = this.socks[this.sock.indexOf(i)];
      if (i === this.drag) end = this.mouse;
      if (end) { ctx.strokeStyle = col[i]; ctx.beginPath(); ctx.moveTo(this.plugs[i].x, this.plugs[i].y); ctx.lineTo(end.x, end.y); ctx.stroke(); }
    }
    ctx.lineWidth = 1;
    const jack = (p, c, plug) => { roundRect(ctx, p.x - 20, p.y - 16, 40, 32, 10, OUTLINE); roundRect(ctx, p.x - 17, p.y - 13, 34, 26, 8, c); ctx.fillStyle = plug ? '#fff' : OUTLINE; ctx.beginPath(); ctx.ellipse(p.x, p.y, 5, 5, 0, 0, 7); ctx.fill(); };
    for (let i = 0; i < 4; i++) { jack(this.plugs[i], col[i], true); jack(this.socks[i], col[this.sock[i]], false); }
  }
}

// ---------------------------------------------------------------- slider into the green zone
class Align extends Panel {
  constructor(t) { super(t, 'Drag the slider into the green zone and let go'); this.v = 0.05; this.zone = 0.45 + Math.random() * 0.4; this.grab = false; this.msg = ''; }
  update(dt, inp, a) {
    this.track = { x: a.x + 60, y: a.y + a.h / 2 - 10, w: a.w - 120, h: 20 };
    if (this.done) return;
    const hx = this.track.x + this.v * this.track.w;
    if (inp.down && !this.grab && Math.abs(inp.mx - hx) < 26 && Math.abs(inp.my - this.track.y - 10) < 40) this.grab = true;
    if (this.grab) this.v = Math.max(0, Math.min(1, (inp.mx - this.track.x) / this.track.w));
    if (this.grab && !inp.down) {
      this.grab = false;
      if (Math.abs(this.v - this.zone) <= 0.05) this.done = true; else this.msg = this.v < this.zone ? 'Not far enough!' : 'Too far!';
    }
  }
  draw(ctx, a) {
    const t = this.track; if (!t) return;
    roundRect(ctx, t.x, t.y, t.w, t.h, 10, '#3a3560');
    ctx.fillStyle = GREEN; ctx.fillRect(t.x + (this.zone - 0.05) * t.w, t.y, 0.1 * t.w, t.h);
    const hx = t.x + this.v * t.w;
    roundRect(ctx, hx - 16, t.y - 26, 32, 72, 12, OUTLINE);
    roundRect(ctx, hx - 13, t.y - 23, 26, 66, 10, this.done ? GREEN : GOLD);
    label(ctx, this.done ? 'Aligned!' : this.msg, a.x + a.w / 2, t.y + 90, 18, this.done ? '#2f8f50' : RED);
  }
}

// ---------------------------------------------------------------- press when the marker is in the zone
class Timing extends Panel {
  constructor(t) { super(t, 'Press SPACE (or PRESS) when the marker is in the green zone - 3 times'); this.pos = 0; this.dir = 1; this.speed = 0.9; this.zone = 0.2 + Math.random() * 0.6; this.hits = 0; this.flash = 0; this.good = false; }
  update(dt, inp, a) {
    this.track = { x: a.x + 60, y: a.y + 80, w: a.w - 120, h: 30 };
    this.btn = { x: a.x + a.w / 2 - 70, y: a.y + 160, w: 140, h: 50 };
    this.flash = Math.max(0, this.flash - dt);
    if (this.done) return;
    this.pos += this.dir * this.speed * dt;
    if (this.pos > 1) { this.pos = 1; this.dir = -1; }
    if (this.pos < 0) { this.pos = 0; this.dir = 1; }
    if (inp.pressed.has(' ') || clicked(inp, this.btn)) {
      this.good = Math.abs(this.pos - this.zone) <= 0.06; this.flash = 0.4;
      if (this.good) { this.hits++; this.zone = 0.15 + Math.random() * 0.7; this.speed += 0.25; if (this.hits >= 3) this.done = true; }
      else this.hits = Math.max(0, this.hits - 1);
    }
  }
  draw(ctx, a) {
    const t = this.track; if (!t) return;
    roundRect(ctx, t.x, t.y, t.w, t.h, 10, '#3a3560');
    ctx.fillStyle = GREEN; ctx.fillRect(t.x + (this.zone - 0.06) * t.w, t.y, 0.12 * t.w, t.h);
    ctx.fillStyle = '#fff'; ctx.fillRect(t.x + this.pos * t.w - 3, t.y - 8, 6, t.h + 16);
    for (let i = 0; i < 3; i++) { ctx.fillStyle = i < this.hits ? GREEN : '#8f8aa8'; ctx.beginPath(); ctx.ellipse(a.x + a.w / 2 - 37 + i * 36, a.y + 40, 13, 13, 0, 0, 7); ctx.fill(); ctx.strokeStyle = OUTLINE; ctx.stroke(); }
    bigButton(ctx, this.btn, 'PRESS', this.flash > 0 ? (this.good ? GREEN : RED) : BLUE);
  }
}

// ---------------------------------------------------------------- click the targets
class Targets extends Panel {
  constructor(t, need = 8) { super(t, 'Click every target before it disappears'); this.need = need; this.cleared = 0; this.live = []; this.spawn = 0; }
  update(dt, inp, a) {
    this.area = { x: a.x + 30, y: a.y + 20, w: a.w - 60, h: a.h - 80 };
    if (this.done) return;
    this.spawn -= dt;
    if (this.spawn <= 0 && this.live.length < 3) { this.live.push({ x: 0.08 + Math.random() * 0.84, y: 0.1 + Math.random() * 0.8, age: 0 }); this.spawn = 0.45; }
    this.live.forEach(t => t.age += dt);
    this.live = this.live.filter(t => t.age < 1.6);
    for (const p of [...inp.clicks]) {
      const hit = this.live.find(t => Math.hypot(p.x - (this.area.x + t.x * this.area.w), p.y - (this.area.y + t.y * this.area.h)) < 24);
      if (hit) { hit.age = 99; this.cleared++; inp.clicks.splice(inp.clicks.indexOf(p), 1); }
    }
    this.live = this.live.filter(t => t.age < 50);
    if (this.cleared >= this.need) this.done = true;
  }
  draw(ctx, a) {
    const r = this.area; if (!r) return;
    roundRect(ctx, r.x, r.y, r.w, r.h, 14, '#10202a');
    ctx.strokeStyle = '#2d6a5a'; ctx.lineWidth = 1;
    for (let i = 1; i < 4; i++) { ctx.beginPath(); ctx.moveTo(r.x, r.y + i * r.h / 4); ctx.lineTo(r.x + r.w, r.y + i * r.h / 4); ctx.stroke(); }
    for (let i = 1; i < 6; i++) { ctx.beginPath(); ctx.moveTo(r.x + i * r.w / 6, r.y); ctx.lineTo(r.x + i * r.w / 6, r.y + r.h); ctx.stroke(); }
    for (const t of this.live) {
      const rad = 16 + 6 * Math.sin(t.age * 10);
      ctx.fillStyle = '#f2994c'; ctx.beginPath(); ctx.ellipse(r.x + t.x * r.w, r.y + t.y * r.h, rad, rad, 0, 0, 7); ctx.fill();
      ctx.lineWidth = 2; ctx.strokeStyle = OUTLINE; ctx.stroke();
    }
    bar(ctx, a.x + 60, a.y + a.h - 44, a.w - 120, 20, this.cleared / this.need, GREEN);
  }
}

// ---------------------------------------------------------------- keypad code
class Code extends Panel {
  constructor(t) { super(t, 'Type the code shown on the note (keyboard or keypad)'); this.code = String(1000 + rnd(9000)); this.typed = ''; this.wrong = 0; this.keys = []; }
  press(d) {
    this.typed += d;
    if (this.typed.length === 4) { if (this.typed === this.code) this.done = true; else { this.typed = ''; this.wrong = 0.6; } }
  }
  update(dt, inp, a) {
    const kw = 64, kh = 50, x0 = a.x + a.w - 3 * (kw + 8) - 30, y0 = a.y + 20;
    this.keys = [...Array(12).keys()].map(i => ({ x: x0 + (i % 3) * (kw + 8), y: y0 + Math.floor(i / 3) * (kh + 8), w: kw, h: kh, l: i < 9 ? String(i + 1) : i === 9 ? 'C' : i === 10 ? '0' : '<' }));
    this.wrong = Math.max(0, this.wrong - dt);
    if (this.done) return;
    for (const ch of inp.typed) if (ch >= '0' && ch <= '9') this.press(ch);
    if (inp.pressed.has('backspace')) this.typed = this.typed.slice(0, -1);
    for (const k of this.keys) if (clicked(inp, k)) { if (k.l === 'C') this.typed = ''; else if (k.l === '<') this.typed = this.typed.slice(0, -1); else this.press(k.l); }
  }
  draw(ctx, a) {
    roundRect(ctx, a.x + 30, a.y + 30, 170, 110, 10, '#fff3b0', OUTLINE, 2);
    label(ctx, "TODAY'S CODE", a.x + 115, a.y + 60, 13, OUTLINE);
    label(ctx, this.code, a.x + 115, a.y + 110, 36, OUTLINE);
    roundRect(ctx, a.x + 30, a.y + 170, 170, 60, 10, this.wrong > 0 ? '#5a1f2a' : '#14302a');
    label(ctx, this.done ? 'OK' : (this.typed + '____').slice(0, 4), a.x + 115, a.y + 212, 32, this.done ? GREEN : this.wrong > 0 ? RED : '#8fe3a8');
    for (const k of this.keys) { roundRect(ctx, k.x, k.y, k.w, k.h, 10, LIGHT, OUTLINE, 2); label(ctx, k.l, k.x + k.w / 2, k.y + 33, 20, OUTLINE); }
  }
}

// ---------------------------------------------------------------- start a machine (it finishes later)
class Start extends Panel {
  constructor(t) { super(t, 'Start the machine, then come back when it is ready'); this.closeDelay = 1.2; }
  update(dt, inp, a) { this.btn = { x: a.x + a.w / 2 - 90, y: a.y + 80, w: 180, h: 60 }; if (!this.done && clicked(inp, this.btn)) this.done = true; }
  draw(ctx, a) {
    if (!this.btn) return;
    bigButton(ctx, this.btn, this.done ? 'RUNNING' : 'START', this.done ? GREEN : BLUE);
    label(ctx, this.done ? "Come back when it's ready." : 'The machine needs time to work.', a.x + a.w / 2, a.y + 200, 16, OUTLINE);
  }
}

export class Waiting extends Panel {
  constructor(t, readyIn) { super(t, 'Still working... come back later.'); this.readyIn = readyIn; }
  update() { }
  draw(ctx, a) { label(ctx, `Ready in ${Math.ceil(this.readyIn())}s`, a.x + a.w / 2, a.y + a.h / 2, 30, OUTLINE); }
}

// ---------------------------------------------------------------- breaker switches (lights sabotage)
class Switches extends Panel {
  constructor(t) { super(t, 'Flip every breaker to ON'); this.on = [0, 1, 2, 3, 4].map(() => rnd(3) === 0); this.on[rnd(5)] = false; }
  update(dt, inp, a) {
    const w = 70, x0 = a.x + (a.w - 5 * w - 4 * 20) / 2;
    this.r = this.on.map((_, i) => ({ x: x0 + i * (w + 20), y: a.y + 40, w, h: 150 }));
    if (this.done) return;
    this.r.forEach((r, i) => { if (clicked(inp, r)) this.on[i] = !this.on[i]; });
    this.done = this.on.every(Boolean);
  }
  draw(ctx) {
    if (!this.r) return;
    this.r.forEach((r, i) => {
      roundRect(ctx, r.x, r.y, r.w, r.h, 12, '#3a3560');
      const ky = this.on[i] ? r.y + 10 : r.y + r.h - 70;
      roundRect(ctx, r.x + 8, ky, r.w - 16, 60, 10, this.on[i] ? GREEN : '#8f8aa8', OUTLINE, 2);
      label(ctx, this.on[i] ? 'ON' : 'OFF', r.x + r.w / 2, r.y + r.h + 24, 14, OUTLINE);
    });
  }
}

// ---------------------------------------------------------------- match the radio wave (comms sabotage)
class Tune extends Panel {
  constructor(t) { super(t, 'Drag the dial until the two waves match'); this.target = 0.2 + Math.random() * 0.6; this.v = this.target > 0.5 ? 0.05 : 0.95; this.matched = 0; this.grab = false; }
  update(dt, inp, a) {
    this.track = { x: a.x + 60, y: a.y + a.h - 60, w: a.w - 120, h: 16 };
    if (this.done) return;
    const hx = this.track.x + this.v * this.track.w;
    if (inp.down && !this.grab && Math.abs(inp.mx - hx) < 24 && Math.abs(inp.my - this.track.y - 8) < 30) this.grab = true;
    if (!inp.down) this.grab = false;
    if (this.grab) this.v = Math.max(0, Math.min(1, (inp.mx - this.track.x) / this.track.w));
    if (Math.abs(this.v - this.target) < 0.025) this.matched += dt; else this.matched = 0;
    if (this.matched > 1) this.done = true;
  }
  draw(ctx, a) {
    const t = this.track; if (!t) return;
    const s = { x: a.x + 40, y: a.y + 20, w: a.w - 80, h: 150 };
    roundRect(ctx, s.x, s.y, s.w, s.h, 12, '#10202a');
    const wave = (f, c) => {
      ctx.strokeStyle = c; ctx.lineWidth = 2; ctx.beginPath();
      const freq = 2 + f * 10;
      for (let x = 0; x <= s.w; x += 4) { const y = s.y + s.h / 2 + Math.sin(x / s.w * Math.PI * 2 * freq) * (s.h / 2 - 12); x ? ctx.lineTo(s.x + x, y) : ctx.moveTo(s.x, y); }
      ctx.stroke();
    };
    wave(this.target, '#8fe3a8');
    wave(this.v, Math.abs(this.v - this.target) < 0.025 ? GREEN : '#f2994c');
    roundRect(ctx, t.x, t.y, t.w, t.h, 8, '#3a3560');
    ctx.fillStyle = GOLD; ctx.beginPath(); ctx.ellipse(t.x + this.v * t.w, t.y + 8, 16, 16, 0, 0, 7); ctx.fill(); ctx.strokeStyle = OUTLINE; ctx.stroke();
  }
}

// ---------------------------------------------------------------- scanner (visual task)
export class Scan extends Panel {
  constructor(t, seconds) { super(t, 'Stand still while the scanner works'); this.t = 0; this.need = seconds; }
  update(dt) { if (!this.done) this.t += dt; if (this.t >= this.need) this.done = true; }
  draw(ctx, a) {
    const cx = a.x + a.w / 2, cy = a.y + 100;
    ctx.lineWidth = 3;
    for (let i = 0; i < 3; i++) {
      const p = (this.t * 0.8 + i / 3) % 1;
      ctx.strokeStyle = `rgba(88,196,122,${1 - p})`; ctx.beginPath(); ctx.ellipse(cx, cy, 30 + 60 * p, 12 + 24 * p, 0, 0, 7); ctx.stroke();
    }
    label(ctx, this.done ? 'Scan complete' : 'Scanning... stay still', cx, a.y + 190, 18, OUTLINE);
    bar(ctx, a.x + 60, a.y + a.h - 50, a.w - 120, 24, this.t / this.need, GREEN);
  }
}

// ---------------------------------------------------------------- hold a stabilizer (critical sabotages)
export class Stabilize extends Panel {
  constructor(t, status, info) { super(t, 'Hold the stabilizer (mouse or SPACE)'); this.status = status; this.info = info; this.hold = false; this.local = 0; }
  update(dt, inp, a) {
    this.btn = { x: a.x + a.w / 2 - 75, y: a.y + 30, w: 150, h: 150 };
    this.hold = (inp.down && inside(this.btn, { x: inp.mx, y: inp.my })) || inp.keys.has(' ');
    this.local = this.hold ? Math.min(1, this.local + dt / 3) : 0;
  }
  holding() { return this.hold; }
  draw(ctx, a) {
    const b = this.btn; if (!b) return;
    roundRect(ctx, b.x, b.y + 6, b.w, b.h, 30, OUTLINE);
    roundRect(ctx, b.x, b.y, b.w, b.h, 30, this.hold ? '#8fe3a8' : '#c9d4ec', OUTLINE, 3);
    ctx.fillStyle = OUTLINE; ctx.beginPath(); ctx.ellipse(b.x + 75, b.y + 88, 25, 28, 0, 0, 7); ctx.fill();
    for (let i = 0; i < 4; i++) roundRect(ctx, b.x + 44 + i * 16, b.y + 22, 12, 44, 6, OUTLINE);
    label(ctx, this.info(), a.x + a.w / 2, a.y + 216, 15, OUTLINE);
    bar(ctx, a.x + 60, a.y + a.h - 40, a.w - 120, 20, this.status(this), GREEN);
  }
}

/** Panel for a mini-game name from the map ("HOLD", "SORT", ...). */
export function createPanel(game, title, big) {
  switch (game) {
    case 'HOLD': return new Hold(title, 3);
    case 'PROGRESS': return new Progress(title, 7);
    case 'SORT': return new Sort(title, big ? 7 : 5);
    case 'PAIRS': return new Pairs(title);
    case 'PLUGS': return new Plugs(title);
    case 'ALIGN': return new Align(title);
    case 'TIMING': return new Timing(title);
    case 'TARGETS': return new Targets(title, big ? 14 : 8);
    case 'CODE': return new Code(title);
    case 'START': return new Start(title);
    case 'SWITCHES': return new Switches(title);
    case 'TUNE': return new Tune(title);
    default: return new Hold(title, 3);
  }
}
