// STAR CREW - browser client. The Java server owns the game; this file draws it and sends what the player does.
import { createPanel, Scan, Stabilize, Waiting } from './minigames.js';
import { initCosmetics, cosmeticsReady, lookCanvas, lookURL, SLOTS, SMOOTH, setSmooth, smoothPicture } from './cosmetics.js';

// ======================================================================= constants
const VERSION = 3, TILE = 24;
let SCALE = 2; // world zoom: 2 on desktop, smaller on phones (set every frame from the window size)
const PROTECT_RANGE = 3 * TILE;
const TOUCH = matchMedia('(pointer: coarse)').matches || 'ontouchstart' in window;
if (TOUCH) document.body.classList.add('touch');
const BASE_SPEED = 3 * TILE, GHOST_SPEED = 1.5, BASE_VISION = 6 * TILE, LIGHTS = 0.25, INTERP = 0.1;
const USE_RANGE = 14, REPORT_RANGE = 2.5 * TILE, VENT_RANGE = 1.2 * TILE, EMERGENCY_RANGE = 1.5 * TILE;
const SCAN_TIME = 8, HOLD_FIX = 3, CORE_FIX = 1, EJECT_TIME = 7, TOAST_TIME = 5, MAX_NAME = 10;
const DOWN = 0, UP = 4, LEFT = 8, RIGHT = 12, BODY = 16, GHOST = 17;
const COLOR_NAMES = ['Cherry', 'Sky', 'Mint', 'Bubblegum', 'Tangerine', 'Lemon', 'Grape', 'Aqua', 'Snow', 'Choco'];
const COLORS = ['#e5484d', '#4f9cf0', '#4cc98a', '#f78fc0', '#f7973a', '#f5d03f', '#9670e0', '#3fcfd8', '#e8e8f2', '#9b6a4b'];
const KILL_DIST = [1, 1.5, 2];
const OUTLINE = '#342C50', GOLD = '#f2c94c', RED = '#e5484d', CYAN = '#5fd4f0', GREEN = '#58c47a', DIM = '#bbbbdd';

// ======================================================================= small helpers
const $ = id => document.getElementById(id);
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const show = (el, on) => el.classList.toggle('hidden', !on);
function setHTML(el, html) { if (el._h !== html) { el._h = html; el.innerHTML = html; } }
/** A character picture (colour + cosmetics) for HTML lists; falls back to the plain sheet until cosmetics load. */
function sprite(color, frame, size, look) {
  const url = lookURL(color, look, frame);
  if (url) return `<img class="spr" src="${url}" style="width:${size}px;height:${size * 40 / 32}px;margin-top:-${size / 4}px" alt="">`;
  return `<span class="sprite" style="width:${size}px;height:${size}px;background-size:${18 * size}px ${10 * size}px;background-position:-${frame * size}px -${color * size}px"></span>`;
}
const validName = n => /^[A-Za-z0-9]{1,10}$/.test(n);

// ======================================================================= preferences (saved in the browser)
// Some browsers block storage (cookies/site data off, VS Code preview, ...): then prefs only live for this visit.
function loadPrefs() {
  try { return JSON.parse(localStorage.getItem('starcrew') || '{}'); } catch { return {}; }
}
const prefs = Object.assign({ name: '', color: 0, look: [0, 0, 0, 0, 0], gfx: 'smooth' }, loadPrefs());
if (!Array.isArray(prefs.look) || prefs.look.length !== 5) prefs.look = [0, 0, 0, 0, 0];
const savePrefs = () => { try { localStorage.setItem('starcrew', JSON.stringify(prefs)); } catch { /* storage blocked */ } };

// ======================================================================= images + map
function img(src) { const i = new Image(); i.src = src; return i; }
const ready = i => i && i.complete && i.naturalWidth > 0;
const sheet = img('/assets/players_sheet.png'), mapImg = img('/map.png'), mapHd = img('/map-hd.png');
/** Graphics mode: 'smooth' (default: HD map, smoothed characters) or 'pixel' (original retro look). */
function applyGraphics() {
  setSmooth(prefs.gfx !== 'pixel');
  document.body.classList.toggle('pixel', prefs.gfx === 'pixel');
  for (const el of document.querySelectorAll('[data-action=toggleGfx]')) el.textContent = 'Graphics: ' + (prefs.gfx === 'pixel' ? 'Pixel' : 'Smooth');
}
/** The map picture to draw: the double-resolution smooth one when available. */
const mapPic = () => (SMOOTH && ready(mapHd)) ? mapHd : mapImg;
let welcomeBg = null, titleLogo = null, pressEnter = null; // optional pictures, loaded only if the server has them
const iconCache = {};
function icon(name) {
  if (!name) return null;
  if (!iconCache[name]) iconCache[name] = img('/icons/' + name + '.png');
  return ready(iconCache[name]) ? smoothPicture(iconCache[name], name) : null;
}

let MAP = null;
fetch('/map.json').then(r => r.json()).then(m => {
  m.taskById = {};
  m.tasks.forEach(t => m.taskById[t.id] = t);
  m.pw = m.w * m.tile; m.ph = m.h * m.tile;
  const has = f => (m.assets || []).includes(f);
  if (has('welcome_no_text.png')) welcomeBg = img('/assets/welcome_no_text.png');
  if (has('title_logo.png')) titleLogo = img('/assets/title_logo.png');
  if (has('press_enter.png')) pressEnter = img('/assets/press_enter.png');
  MAP = m;
});

const distTo = (o, px, py) => Math.hypot(Math.max(o.x - px, 0, px - (o.x + o.w)), Math.max(o.y - py, 0, py - (o.y + o.h)));
const inZone = (o, x, y) => distTo(o, x, y - 6) <= USE_RANGE;
const feet = (x, y) => ({ x: x - 7, y: y - 12, w: 14, h: 11 });
const overlap = (a, b) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
const walkable = (cx, cy) => cx >= 0 && cy >= 0 && cx < MAP.w && cy < MAP.h && MAP.walk[cy * MAP.w + cx] === '1';
function collides(b) {
  const t = MAP.tile;
  for (let cy = Math.floor(b.y / t); cy <= Math.floor((b.y + b.h - 0.001) / t); cy++)
    for (let cx = Math.floor(b.x / t); cx <= Math.floor((b.x + b.w - 0.001) / t); cx++)
      if (!walkable(cx, cy)) return true;
  return MAP.solids.some(s => overlap(s, b));
}
function lineOfSight(ax, ay, bx, by) {
  const steps = Math.max(1, Math.floor(Math.hypot(bx - ax, by - ay) / 6));
  for (let i = 1; i < steps; i++) {
    const t = i / steps;
    if (!walkable(Math.floor((ax + (bx - ax) * t) / TILE), Math.floor((ay + (by - ay) * t) / TILE))) return false;
  }
  return true;
}
const roomObj = (x, y) => MAP.rooms.find(r => x >= r.x && y >= r.y && x < r.x + r.w && y < r.y + r.h) || null;
const roomAt = (x, y) => (roomObj(x, y) || { name: 'Hallway' }).name;
/** The solid object that shows a station (else a small square at the zone centre). */
function stationRect(zone) {
  const s = MAP.solids.find(o => o.name === zone.station && overlap(o, zone));
  return s || { x: zone.x + zone.w / 2 - 12, y: zone.y + zone.h / 2 - 12, w: 24, h: 24 };
}

// ======================================================================= settings rows (lobby)
const onOff = b => b ? 'On' : 'Off', times = v => `${Math.round(v * 100) / 100}x`;
const SETTING_ROWS = [
  ['Impostors', s => s.impostors, (s, d) => s.impostors += d],
  ['Confirm ejects', s => onOff(s.confirmEjects), s => s.confirmEjects = !s.confirmEjects],
  ['Anonymous votes', s => onOff(s.anonymousVotes), s => s.anonymousVotes = !s.anonymousVotes],
  ['Emergency meetings', s => s.emergencyMeetings, (s, d) => s.emergencyMeetings += d],
  ['Emergency cooldown', s => s.emergencyCooldown + 's', (s, d) => s.emergencyCooldown += 5 * d],
  ['Discussion time', s => s.discussionTime + 's', (s, d) => s.discussionTime += 15 * d],
  ['Voting time', s => s.votingTime + 's', (s, d) => s.votingTime += 15 * d],
  ['Player speed', s => times(s.playerSpeed), (s, d) => s.playerSpeed += 0.25 * d],
  ['Crew vision', s => times(s.crewVision), (s, d) => s.crewVision += 0.25 * d],
  ['Impostor vision', s => times(s.impostorVision), (s, d) => s.impostorVision += 0.25 * d],
  ['Kill cooldown', s => s.killCooldown + 's', (s, d) => s.killCooldown += 5 * d],
  ['Kill distance', s => ['Short', 'Normal', 'Long'][s.killDistance] || 'Normal', (s, d) => s.killDistance = Math.max(0, Math.min(2, s.killDistance + d))],
  ['Visual tasks', s => onOff(s.visualTasks), s => s.visualTasks = !s.visualTasks],
  ['Task bar updates', s => ['Always', 'Meetings', 'Never'][s.taskBarUpdates] || 'Always', (s, d) => s.taskBarUpdates = Math.max(0, Math.min(2, s.taskBarUpdates + d))],
  ['Common tasks', s => s.commonTasks, (s, d) => s.commonTasks += d],
  ['Long tasks', s => s.longTasks, (s, d) => s.longTasks += d],
  ['Short tasks', s => s.shortTasks, (s, d) => s.shortTasks += d],
  ['Sabotages', s => onOff(s.sabotages), s => s.sabotages = !s.sabotages],
  ['Sabotage cooldown', s => s.sabotageCooldown + 's', (s, d) => s.sabotageCooldown += 5 * d],
];

// ======================================================================= game state (what the server told us)
let S = freshState();
let clock = 0;
function freshState() {
  return {
    myId: -1, hostId: -1, roomCode: '', links: [], settings: {}, phase: 'LOBBY', pt: 0, lastPhase: '',
    lobby: [], countdown: -1, minPlayers: 4, players: new Map(), roster: [], bodies: [], bar: -1,
    imp: false, alive: true, kc: 0, em: 0, emCd: 0, sabCd: 0, scan: -1, vent: -1, mates: new Set(), tasks: [],
    x: 0, y: 0, dir: DOWN, moving: false, anim: 0, tp: -1, havePos: false, server: null,
    sab: null, sabLeft: 0, sealed: new Set(), held: new Set(), core: 0,
    meeting: null, result: null, over: null, chat: [], toasts: [], pops: [], shields: [], closed: null,
    guardian: false, gaCd: 0, protectedMe: false, chatMode: 'public',
    serverTime: 0, serverAt: 0,
  };
}
const isHost = () => S.myId === S.hostId;
const nameOf = id => (S.roster.find(r => r.id === id) || S.lobby.find(l => l.id === id) || { name: '?' }).name;
const colorOf = id => (S.roster.find(r => r.id === id) || S.lobby.find(l => l.id === id) || { color: 0 }).color;
const lookOf = id => (S.roster.find(r => r.id === id) || S.lobby.find(l => l.id === id) || {}).look || [0, 0, 0, 0, 0];

function apply(m) {
  switch (m.t) {
    case 'STATE': applyState(m); break;
    case 'LOBBY':
      S.lobby = m.players || []; S.settings = m.settings || S.settings; S.hostId = m.hostId ?? S.hostId;
      S.countdown = m.countdown ?? -1; S.minPlayers = m.min || S.minPlayers;
      if (m.roomCode) S.roomCode = m.roomCode; if (m.links) S.links = m.links;
      break;
    case 'CHAT': S.chat.push(m); if (S.chat.length > 200) S.chat.shift(); break;
    case 'TOAST': S.toasts.push({ text: m.text, until: clock + TOAST_TIME, alert: !!m.alert }); break;
    case 'VENT_POP': S.pops.push({ x: m.x, y: m.y, at: clock }); break;
    case 'SHIELD': S.shields.push({ kind: m.kind, x: m.x, y: m.y, at: clock }); break;
    case 'ROLE': S.imp = m.role === 'impostor'; S.mates = new Set(m.impostors || []); break;
    case 'MEETING': S.chat = []; break;
    case 'GAME_OVER': S.over = m; break;
    case 'CLOSED': S.closed = m.reason; break;
  }
}

function applyState(s) {
  S.serverTime = s.time; S.serverAt = clock;
  S.phase = s.phase; S.pt = s.pt;
  if (S.phase !== S.lastPhase) { onPhaseChange(S.lastPhase, S.phase); S.lastPhase = S.phase; }
  S.roster = s.roster || [];
  const seen = new Set();
  for (const p of s.players || []) {
    seen.add(p.id);
    if (p.id === S.myId) {
      if (!S.havePos || p.tp !== S.tp) { S.x = p.x; S.y = p.y; S.havePos = true; }
      S.tp = p.tp; S.server = { x: p.x, y: p.y, m: p.m }; S.protectedMe = !!p.pr;
      if (!S.local) { S.dir = p.d; S.moving = p.m; }
      continue;
    }
    let c = S.players.get(p.id);
    if (!c) { c = { id: p.id, x: p.x, y: p.y, dir: DOWN, moving: false, anim: 0, tp: p.tp, snaps: [] }; S.players.set(p.id, c); }
    if (c.tp !== p.tp) { c.snaps = []; c.x = p.x; c.y = p.y; c.tp = p.tp; }
    c.snaps.push([s.time, p.x, p.y, p.d, p.m]);
    if (c.snaps.length > 12) c.snaps.shift();
    c.ghost = p.g; c.scanning = p.sc; c.pr = !!p.pr;
  }
  for (const id of [...S.players.keys()]) if (!seen.has(id)) S.players.delete(id);
  S.bodies = s.bodies || [];
  S.bar = s.bar ?? -1;
  const me = s.me;
  if (me) {
    S.imp = me.imp; S.alive = me.alive; S.kc = me.kc; S.em = me.em; S.emCd = me.emCd; S.sabCd = me.sabCd;
    S.vent = me.vent; S.scan = me.scan;
    S.guardian = !!me.guardian; S.gaCd = me.gaCd || 0; S.chatMode = me.chat || 'none';
    if (me.mates) S.mates = new Set(me.mates);
    S.tasks = (me.tasks || []).map(t => ({ def: MAP.taskById[t.id], id: t.id, step: t.s, readyIn: t.rd })).filter(t => t.def);
  }
  if (s.sab) {
    S.sab = s.sab.type; S.sabLeft = s.sab.left; S.sealed = new Set(s.sab.sealed); S.held = new Set(s.sab.held); S.core = s.sab.core;
  } else S.sab = null;
  S.meeting = s.meeting || null;
  S.result = s.result || null;
  if (s.over) S.over = s.over;
}

function onPhaseChange(from, to) {
  // short fade between screens (role reveal, meeting, eject, game over)
  if (from) { const f = $('fade'); f.classList.add('on'); requestAnimationFrame(() => requestAnimationFrame(() => f.classList.remove('on'))); }
  camState.x = null;
  closePanel();
  closeBigMap();
  paused = false; settingsOpen = false; selectedVote = null;
  $('chatinput').blur(); $('chatinput').value = '';
  if (to !== 'LOBBY') czOpenInLobby = false;
  if (to === 'LOBBY') { S.over = null; S.result = null; S.imp = false; S.mates = new Set(); S.tasks = []; S.alive = true; }
  if (to === 'ROLE_REVEAL') S.chat = [];
  if (from === 'MEETING' || from === 'VOTE_RESULT') S.chat = S.chat.filter(c => c.ghost && !S.alive);
  if (to === 'MEETING') $('meetchatinput').value = '';
}

// ======================================================================= per-frame simulation (interpolation + prediction)
function simulate(dt, dx, dy) {
  S.toasts = S.toasts.filter(t => t.until > clock);
  S.pops = S.pops.filter(p => clock - p.at < 0.6);
  S.shields = S.shields.filter(p => clock - p.at < 1.2);
  const renderTime = S.serverTime + (clock - S.serverAt) - INTERP;
  for (const c of S.players.values()) {
    let a = null, b = null;
    for (const s of c.snaps) { if (s[0] <= renderTime) a = s; else if (!b) b = s; }
    const use = a || b;
    if (a && b) { const t = (renderTime - a[0]) / Math.max(1e-6, b[0] - a[0]); c.x = a[1] + (b[1] - a[1]) * t; c.y = a[2] + (b[2] - a[2]) * t; }
    else if (use) { c.x = use[1]; c.y = use[2]; }
    if (use) { c.dir = use[3]; c.moving = use[4]; }
    if (c.moving) c.anim += dt;
  }
  const canMove = (S.phase === 'LOBBY' || S.phase === 'PLAYING') && S.vent < 0 && S.havePos;
  S.local = canMove;
  const speed = (S.settings.playerSpeed || 1);
  if (canMove && (dx || dy)) {
    const len = Math.hypot(dx, dy); dx /= len; dy /= len;
    const ghost = !S.alive && S.phase !== 'LOBBY';
    const step = BASE_SPEED * speed * (ghost ? GHOST_SPEED : 1) * dt;
    if (ghost) {
      S.x = Math.max(8, Math.min(MAP.pw - 8, S.x + dx * step));
      S.y = Math.max(16, Math.min(MAP.ph - 2, S.y + dy * step));
    } else {
      const nx = S.x + dx * step; if (!collides(feet(nx, S.y))) S.x = nx;
      const ny = S.y + dy * step; if (!collides(feet(S.x, ny))) S.y = ny;
    }
    S.dir = Math.abs(dx) > Math.abs(dy) ? (dx < 0 ? LEFT : RIGHT) : (dy < 0 ? UP : DOWN);
    S.moving = true; S.anim += dt;
  } else if (canMove) S.moving = false;
  if (S.server && S.havePos) {
    const ex = S.server.x - S.x, ey = S.server.y - S.y, err = Math.hypot(ex, ey);
    if (!canMove || err > 3 * TILE) { S.x = S.server.x; S.y = S.server.y; }
    else if (!S.moving && !S.server.m && err > 0.5) { const k = Math.min(1, dt * 8); S.x += ex * k; S.y += ey * k; }
  }
}

// ======================================================================= queries for the HUD
function visionRadius() {
  if (S.phase === 'LOBBY' || (!S.alive && S.phase !== 'LOBBY')) return 1e5;
  let r = BASE_VISION * (S.imp ? (S.settings.impostorVision || 1.5) : (S.settings.crewVision || 1));
  if (S.sab === 'LIGHTS' && !S.imp) r *= LIGHTS;
  return r;
}
const canSee = (x, y) => visionRadius() > 1e4 || (Math.hypot(x - S.x, y - S.y) <= visionRadius() && lineOfSight(S.x, S.y - 10, x, y - 10));
const currentStep = t => t.step < t.def.steps.length ? t.def.steps[t.step] : null;
const sabStations = type => (MAP.sabotages[type] || []);
const isCritical = type => !!(type && MAP.sabotageTypes[type] && MAP.sabotageTypes[type].critical);

function useTarget() {
  if (S.phase !== 'PLAYING') return null;
  if (S.sab && S.alive) {
    const st = sabStations(S.sab);
    for (let i = 0; i < st.length; i++) if (!S.sealed.has(i) && inZone(st[i], S.x, S.y)) return { sab: S.sab, index: i, station: st[i] };
  }
  for (const t of S.tasks) { const s = currentStep(t); if (s && inZone(s, S.x, S.y)) return { task: t }; }
  if (canEmergency()) return { emergency: true };
  return null;
}
function canEmergency() {
  const em = MAP.emergency;
  return S.phase === 'PLAYING' && S.alive && em && S.em > 0 && S.emCd <= 0 && !isCritical(S.sab) && distTo(em, S.x, S.y - 6) <= EMERGENCY_RANGE;
}
function killTarget() {
  if (S.phase !== 'PLAYING' || !S.imp || !S.alive || S.vent >= 0 || S.kc > 0) return null;
  let best = null, bestD = KILL_DIST[S.settings.killDistance ?? 1] * TILE + TILE / 2;
  for (const c of S.players.values()) {
    if (c.ghost || S.mates.has(c.id)) continue;
    const d = Math.hypot(c.x - S.x, c.y - S.y);
    if (d <= bestD && canSee(c.x, c.y)) { bestD = d; best = c; }
  }
  return best;
}
const reportTarget = () => (S.phase === 'PLAYING' && S.alive) ? S.bodies.find(b => Math.hypot(b.x - S.x, b.y - S.y) <= REPORT_RANGE) || null : null;
function ventTarget() {
  if (S.phase !== 'PLAYING' || !S.imp || !S.alive) return null;
  if (S.vent >= 0) return MAP.vents[S.vent];
  return MAP.vents.find(v => distTo(v, S.x, S.y - 6) <= VENT_RANGE) || null;
}
/** Guardian Spirit: the nearest living player close enough to shield. */
function protectTarget() {
  if (S.phase !== 'PLAYING' || !S.guardian || S.gaCd > 0) return null;
  let best = null, bestD = PROTECT_RANGE;
  for (const c of S.players.values()) {
    if (c.ghost) continue;
    const d = Math.hypot(c.x - S.x, c.y - S.y);
    if (d <= bestD) { bestD = d; best = c; }
  }
  return best;
}
const canSabotage = () => S.phase === 'PLAYING' && S.imp && S.settings.sabotages && !S.sab && S.sabCd <= 0;

// ======================================================================= networking
let ws = null;
const send = o => { if (ws && ws.readyState === 1) ws.send(JSON.stringify(o)); };

function connect(name, code) {
  setScreen('connecting');
  const sock = new WebSocket((location.protocol === 'https:' ? 'wss://' : 'ws://') + location.host + '/ws');
  let welcomed = false, failed = false;
  const fail = why => { if (failed) return; failed = true; $('joinmessage').textContent = why; setScreen('join'); };
  sock.onopen = () => sock.send(JSON.stringify({ t: 'HELLO', name, color: prefs.color, look: prefs.look, roomCode: code, version: VERSION }));
  sock.onmessage = ev => {
    let m;
    try { m = JSON.parse(ev.data); } catch { return; }
    if (!welcomed) {
      if (m.t === 'REJECT') { fail(m.reason); sock.close(); }
      else if (m.t === 'WELCOME') { welcomed = true; enterGame(sock, m); }
      return;
    }
    if (m.t === 'PING') { send({ t: 'PONG', time: m.time }); return; }
    try { apply(m); } catch (e) { console.warn('Ignored bad message', e); }
  };
  sock.onclose = () => {
    if (!welcomed) fail('Could not reach the game. Is the host still running STAR CREW?');
    else if (ws === sock) leave(S.closed || 'Lost connection to the host.');
  };
}

function enterGame(sock, w) {
  ws = sock;
  S = freshState();
  S.myId = w.yourId; S.hostId = w.hostId; S.roomCode = w.roomCode; S.settings = w.settings || {}; S.links = w.links || [];
  setScreen('game');
}

function leave(message) {
  closePanel();
  closeBigMap();
  if (ws) { const s = ws; ws = null; s.close(); }
  S = freshState();
  paused = false; settingsOpen = false; czOpenInLobby = false;
  $('menumessage').textContent = message || '';
  setScreen('menu');
}

// ======================================================================= input
const keys = new Set(), pressed = new Set();
let typed = '';
const normKey = e => e.key === ' ' ? ' ' : e.key.toLowerCase();
const typing = () => document.activeElement && document.activeElement.tagName === 'INPUT';
addEventListener('keydown', e => {
  if (typing()) return;
  const k = normKey(e);
  if (!keys.has(k)) pressed.add(k);
  keys.add(k);
  if (e.key.length === 1) typed += e.key;
  if (['tab', ' ', 'arrowup', 'arrowdown', 'arrowleft', 'arrowright', 'backspace'].includes(k)) e.preventDefault();
});
addEventListener('keyup', e => keys.delete(normKey(e)));
addEventListener('blur', () => keys.clear());
const down = (...k) => k.some(x => keys.has(x));
const hit = (...k) => k.some(x => pressed.has(x));

// mouse on the task canvas
const tinp = { mx: -1, my: -1, down: false, clicks: [], pressed, keys, typed: '' };
const tc = $('taskcanvas');
const tcPos = e => { const r = tc.getBoundingClientRect(); return { x: (e.clientX - r.left) * tc.width / r.width, y: (e.clientY - r.top) * tc.height / r.height }; };
// pointer events = mouse, pen and fingers alike
tc.addEventListener('pointermove', e => { const p = tcPos(e); tinp.mx = p.x; tinp.my = p.y; e.preventDefault(); });
tc.addEventListener('pointerdown', e => { tc.setPointerCapture(e.pointerId); const p = tcPos(e); tinp.mx = p.x; tinp.my = p.y; tinp.down = true; tinp.clicks.push(p); e.preventDefault(); });
for (const ev of ['pointerup', 'pointercancel']) tc.addEventListener(ev, () => tinp.down = false);

// ======================================================================= touch joystick (bottom-left)
const joy = { active: false, id: null, x: 0, y: 0 };
const jEl = $('joystick'), knob = $('knob');
function moveJoy(e) {
  const r = jEl.getBoundingClientRect(), R = r.width / 2;
  let dx = (e.clientX - (r.left + R)) / R, dy = (e.clientY - (r.top + R)) / R;
  const l = Math.hypot(dx, dy); if (l > 1) { dx /= l; dy /= l; }
  joy.x = dx; joy.y = dy;
  knob.style.transform = `translate(${dx * R * 0.55}px, ${dy * R * 0.55}px)`;
}
jEl.addEventListener('pointerdown', e => { joy.active = true; joy.id = e.pointerId; jEl.setPointerCapture(e.pointerId); moveJoy(e); e.preventDefault(); });
jEl.addEventListener('pointermove', e => { if (joy.active && e.pointerId === joy.id) { moveJoy(e); e.preventDefault(); } });
for (const ev of ['pointerup', 'pointercancel', 'lostpointercapture']) jEl.addEventListener(ev, e => {
  if (e.pointerId !== joy.id) return; joy.active = false; joy.x = joy.y = 0; knob.style.transform = '';
});
// no pinch-zoom, double-tap zoom or page scrolling while playing
for (const ev of ['gesturestart', 'gesturechange', 'dblclick']) document.addEventListener(ev, e => e.preventDefault(), { passive: false });
document.addEventListener('touchmove', e => { if (!e.target.closest('.scroll')) e.preventDefault(); }, { passive: false });

// text inputs
$('chatinput').addEventListener('keydown', e => {
  e.stopPropagation();
  if (e.key === 'Enter') { const t = e.target.value.trim(); if (t) send({ t: 'CHAT', text: t }); e.target.value = ''; e.target.blur(); }
  else if (e.key === 'Escape') { e.target.value = ''; e.target.blur(); }
});
$('meetchatinput').addEventListener('keydown', e => {
  e.stopPropagation();
  if (e.key === 'Enter') { const t = e.target.value.trim(); if (t) send({ t: 'CHAT', text: t }); e.target.value = ''; }
});
for (const id of ['joinname', 'joincode']) $(id).addEventListener('keydown', e => { if (e.key === 'Enter') action('join', {}); });
$('czinput').addEventListener('keydown', e => { if (e.key === 'Enter') action('czSave', {}); });
$('joincode').addEventListener('input', e => e.target.value = e.target.value.toUpperCase().replace(/[^A-Z]/g, ''));
for (const id of ['joinname', 'czinput']) $(id).addEventListener('input', e => e.target.value = e.target.value.replace(/[^A-Za-z0-9]/g, ''));

document.addEventListener('click', e => {
  const el = e.target.closest('[data-action]');
  if (el && !el.disabled) action(el.dataset.action, el.dataset);
});

// ======================================================================= screens
let screen = 'welcome';
function setScreen(name) {
  screen = name;
  for (const s of ['welcome', 'menu', 'join', 'customize', 'howto', 'connecting']) show($('screen-' + s), s === name);
  if (name === 'menu') updateMenuPreview();
  if (name !== 'game') for (const id of ['corner', 'hud', 'lobbyhud', 'chat', 'meeting', 'gameover', 'countdown', 'settings', 'pause', 'taskmodal', 'bigmap', 'centerhint']) show($(id), false);
}

const params = new URLSearchParams(location.search);
$('joincode').value = (params.get('room') || '').toUpperCase();
// On the host's own computer the server tells us the room code, so the host never has to type it.
if (!$('joincode').value) fetch('/room.json').then(r => r.json()).then(r => { if (r.room && !$('joincode').value) $('joincode').value = r.room; }).catch(() => {});

function updateMenuPreview() {
  $('menuname').textContent = prefs.name || '(no name yet)';
}

// ======================================================================= actions (buttons + keys)
let paused = false, settingsOpen = false, selectedVote = null;
let czOpenInLobby = false, cz = { name: '', color: 0, dir: 0, look: [0, 0, 0, 0, 0], tab: 'color' };

function action(a, d) {
  switch (a) {
    case 'openJoin': $('joinname').value = prefs.name; $('joinmessage').textContent = ''; setScreen('join');
      setTimeout(() => ($('joinname').value ? $('joincode') : $('joinname')).focus(), 0); break;
    case 'openCustomize': openCustomize(false); break;
    case 'openHowTo': setScreen('howto'); break;
    case 'backToMenu': setScreen('menu'); break;
    case 'join': {
      const name = $('joinname').value.trim(), code = $('joincode').value.trim().toUpperCase();
      if (!validName(name)) { $('joinmessage').textContent = 'Pick a name of 1-10 letters or numbers.'; return; }
      if (code.length !== 6) { $('joinmessage').textContent = 'The room code has 6 letters.'; return; }
      prefs.name = name; savePrefs(); connect(name, code); break;
    }
    case 'czLeft': cz.dir = (cz.dir + 3) % 4; break;
    case 'czRight': cz.dir = (cz.dir + 1) % 4; break;
    case 'czColor': if (!takenColors().has(+d.c)) cz.color = +d.c; break;
    case 'czTab': cz.tab = d.tab; break;
    case 'czItem': cz.look = cz.look.slice(); cz.look[+d.slot] = +d.id; break;
    case 'czRandom': if (MAP) { cz.look = SLOTS.map((k, i) => Math.floor(Math.random() * MAP.cosmetics[k].length)); } break;
    case 'czBack': closeCustomize(); break;
    case 'czSave': {
      const name = $('czinput').value.trim();
      if (!validName(name)) { $('czmessage').textContent = 'The name must be 1-10 letters or numbers.'; return; }
      prefs.name = name; prefs.color = cz.color; prefs.look = cz.look.slice(); savePrefs();
      if (czOpenInLobby) send({ t: 'CUSTOMIZE', name, color: cz.color, look: cz.look });
      closeCustomize(); break;
    }
    case 'lobbyCustomize': openCustomize(true); break;
    case 'lobbySettings': settingsOpen = !settingsOpen; break;
    case 'closeSettings': settingsOpen = false; break;
    case 'setting': {
      if (!isHost()) return;
      const s = Object.assign({}, S.settings);
      const row = SETTING_ROWS[+d.i];
      row[2](s, +d.d);
      S.settings = s;
      send({ t: 'SETTINGS', settings: s }); break;
    }
    case 'start': send({ t: 'START' }); break;
    case 'cancelStart': send({ t: 'CANCEL_START' }); break;
    case 'leave': case 'leaveLobby': leave(''); break;
    case 'resume': paused = false; break;
    case 'toggleGfx': prefs.gfx = prefs.gfx === 'pixel' ? 'smooth' : 'pixel'; savePrefs(); applyGraphics(); break;
    case 'copyLink': {
      const ok = () => S.toasts.push({ text: 'Invite link copied!', until: clock + 2 });
      const fallback = () => { // clipboard API is blocked on plain-http pages: use a hidden text box
        const t = document.createElement('textarea'); t.value = d.link; document.body.appendChild(t); t.select();
        try { document.execCommand('copy'); ok(); } catch { S.toasts.push({ text: 'Copy the link by hand: ' + d.link, until: clock + 6 }); }
        t.remove();
      };
      if (navigator.clipboard && window.isSecureContext) navigator.clipboard.writeText(d.link).then(ok, fallback); else fallback();
      break;
    }
    case 'use': doUse(); break;
    case 'report': doReport(); break;
    case 'kill': doKill(); break;
    case 'vent': doVent(); break;
    case 'protect': doProtect(); break;
    case 'emergency': if (canEmergency()) send({ t: 'USE', target: 'emergency' }); break;
    case 'pauseToggle': if (screen === 'game') paused = !paused; break;
    case 'chatSend': { const i = $('chatinput'); const t = i.value.trim(); if (t) send({ t: 'CHAT', text: t }); i.value = ''; i.blur(); break; }
    case 'meetSend': { const i = $('meetchatinput'); const t = i.value.trim(); if (t && !i.disabled) send({ t: 'CHAT', text: t }); i.value = ''; break; }
    case 'sabmap': if (S.imp) openBigMap(true); break;
    case 'map': if (S.phase === 'PLAYING' && !panel) openBigMap(false); break;
    case 'sabotage': send({ t: 'SABOTAGE', type: d.type }); closeBigMap(); break;
    case 'closeTask': closePanel(); break;
    case 'pickVote': selectedVote = +d.id; break;
    case 'pickSkip': selectedVote = -1; break;
    case 'confirmVote': send({ t: 'VOTE', targetId: selectedVote === -1 ? 'skip' : selectedVote }); selectedVote = null; break;
    case 'cancelVote': selectedVote = null; break;
    case 'backToLobby': send({ t: 'BACK_TO_LOBBY' }); break;
  }
}

function doUse() {
  if (panel) return;
  const t = useTarget();
  if (!t) return;
  if (t.task) openTask(t.task);
  else if (t.sab) openFix(t);
  else if (t.emergency) send({ t: 'USE', target: 'emergency' });
}
function doReport() { const b = reportTarget(); if (b) send({ t: 'REPORT', bodyId: b.id }); }
function doKill() { const c = killTarget(); if (c) send({ t: 'KILL', targetId: c.id }); }
function doProtect() { const c = protectTarget(); if (c) send({ t: 'PROTECT', targetId: c.id }); }
function doVent() {
  if (S.vent >= 0) send({ t: 'VENT', action: 'exit' });
  else if (ventTarget()) send({ t: 'VENT', action: 'enter' });
}

function handleKeys() {
  if (screen === 'welcome') { if (hit('enter', ' ')) setScreen('menu'); return; }
  if (screen !== 'game') { if (hit('escape') && screen !== 'menu') setScreen('menu'); return; }
  const chatAllowed = S.phase === 'LOBBY' || S.phase === 'GAME_OVER' || (S.phase === 'PLAYING' && !S.alive);
  if (czOpenInLobby) { if (hit('escape')) closeCustomize(); return; }
  if (hit('escape')) {
    if (panel) closePanel();
    else if (bigMap) closeBigMap();
    else if (settingsOpen) settingsOpen = false;
    else if (S.phase === 'PLAYING' || S.phase === 'LOBBY') paused = !paused;
    return;
  }
  if (paused) return;
  if (hit('enter') && chatAllowed && !panel) { $('chatinput').focus(); return; }
  if (S.phase !== 'PLAYING' || panel) return;
  if (hit('m')) bigMap ? closeBigMap() : openBigMap(false);
  if (hit('tab') && S.imp) bigMap ? closeBigMap() : openBigMap(true);
  if (bigMap) return;
  if (hit('e')) doUse();
  if (hit('r')) doReport();
  if (hit('q')) doKill();
  if (hit(' ')) doVent();
  if (hit('f')) doProtect();
  if (S.vent >= 0) {
    if (hit('a', 'arrowleft')) send({ t: 'VENT', action: 'move', dir: -1 });
    if (hit('d', 'arrowright')) send({ t: 'VENT', action: 'move', dir: 1 });
  }
}

// ======================================================================= task panels
let panel = null, panelTask = null, panelStep = 0, panelSab = null, panelReported = false, sentHold = false, scanOn = false, panelDoneT = 0;

function openTask(t) {
  const s = currentStep(t);
  if (!s) return;
  const title = t.def.title + (t.def.steps.length > 1 ? ' - ' + s.label : '');
  const id = t.id;
  if (t.readyIn > 0) panel = new Waiting(title, () => (S.tasks.find(x => x.id === id) || { readyIn: 0 }).readyIn);
  else if (s.game === 'SCAN') { panel = new Scan(title, SCAN_TIME); send({ t: 'SCAN', on: true }); scanOn = true; }
  else panel = createPanel(s.game, title, t.def.kind === 'long');
  panelTask = { id, step: t.step, station: s }; panelSab = null;
  showPanel(s.station);
}
function openFix(t) {
  const st = t.station;
  panelTask = null; panelSab = t;
  if (t.sab === 'LIGHTS') panel = createPanel('SWITCHES', st.name, false);
  else if (t.sab === 'COMMS') panel = createPanel('TUNE', st.name, false);
  else if (t.sab === 'CORE') panel = new Stabilize(st.name, () => Math.min(1, S.core / CORE_FIX), () => `Stabilizers held: ${S.held.size} / ${sabStations('CORE').length}`);
  else panel = new Stabilize(st.name, p => S.sealed.has(t.index) ? 1 : p.local, () => S.sealed.has(t.index) ? 'Sealed!' : `Hold to seal the valve (${HOLD_FIX}s)`);
  showPanel(st.station);
}
function showPanel(stationName) {
  panelReported = false; sentHold = false; panelDoneT = 0;
  tinp.clicks.length = 0; tinp.down = false;
  $('tasktitle').textContent = panel.title;
  $('taskhelp').textContent = panel.help;
  const ic = icon(stationName);
  $('taskicon').src = ic ? (ic.src || ic.toDataURL()) : ''; show($('taskicon'), !!ic);
  show($('taskmodal'), true);
}
function closePanel() {
  if (!panel) return;
  if (sentHold && panelSab) send({ t: 'FIX', station: panelSab.index, hold: false });
  if (scanOn) send({ t: 'SCAN', on: false });
  sentHold = scanOn = false;
  panel = panelTask = panelSab = null;
  show($('taskmodal'), false);
}
function updatePanel(dt) {
  let valid;
  if (panelTask) {
    const t = S.tasks.find(x => x.id === panelTask.id);
    valid = !!t && (t.step === panelTask.step || panel.done) && inZone(panelTask.station, S.x, S.y);
  } else {
    valid = (S.sab === panelSab.sab && !S.sealed.has(panelSab.index)) || panel.done;
  }
  if (!valid || S.phase !== 'PLAYING') { closePanel(); return; }
  const ctx = tc.getContext('2d');
  ctx.clearRect(0, 0, tc.width, tc.height);
  tinp.typed = typed;
  const area = { x: 0, y: 0, w: tc.width, h: tc.height };
  panel.update(dt, tinp, area);
  panel.draw(ctx, area);
  tinp.clicks.length = 0;
  const hold = panel.holding();
  if (panelSab && hold !== sentHold) { sentHold = hold; send({ t: 'FIX', station: panelSab.index, hold }); }
  if (panel.done && !panelReported) {
    panelReported = true;
    if (panelTask) send({ t: 'TASK_STEP', taskId: panelTask.id, step: panelTask.step });
    else send({ t: 'FIX', station: panelSab.index, done: true });
  }
  if (panel.done) { panelDoneT += dt; if (panelDoneT >= panel.closeDelay) closePanel(); }
}

// ======================================================================= big map / sabotage map
let bigMap = null; // null | 'map' | 'sab'
function openBigMap(sab) { if (S.phase !== 'PLAYING') return; bigMap = sab ? 'sab' : 'map'; show($('bigmap'), true); }
function closeBigMap() { bigMap = null; show($('bigmap'), false); }
function drawBigMap() {
  const cv = $('bigmapcanvas');
  const w = Math.floor(Math.min(innerWidth * 0.82, (innerHeight * 0.78) * MAP.pw / MAP.ph)), h = Math.floor(w * MAP.ph / MAP.pw);
  if (cv.width !== w) { cv.width = w; cv.height = h; }
  const ctx = cv.getContext('2d'), s = w / MAP.pw;
  ctx.imageSmoothingEnabled = true;
  if (ready(mapImg)) ctx.drawImage(mapPic(), 0, 0, w, h);
  ctx.font = 'bold 13px system-ui'; ctx.textAlign = 'center';
  for (const r of MAP.rooms) outlined(ctx, r.name, (r.x + r.w / 2) * s, (r.y + r.h / 2) * s, '#fff');
  drawMarkers(ctx, s, 7);
  const sab = bigMap === 'sab';
  $('bigmaptitle').innerHTML = `<span class="outlined" style="color:${sab ? RED : CYAN}">${sab ? 'SABOTAGE - click a target' : 'STATION MAP'}</span>`;
  let btns = '';
  if (sab) {
    const ok = canSabotage();
    for (const type of Object.keys(MAP.sabotages)) {
      const st = MAP.sabotages[type][0], info = MAP.sabotageTypes[type];
      btns += `<button class="btn ${info.critical ? 'red' : 'gold'}" style="left:${(st.x + st.w / 2) * s}px;top:${(st.y + st.h / 2) * s}px" data-action="sabotage" data-type="${type}" ${ok ? '' : 'disabled'}>${esc(info.title)}</button>`;
    }
  }
  setHTML($('sabbuttons'), btns);
  const why = !sab ? 'M or ESC to close' : !S.settings.sabotages ? 'Sabotages are off in this game.'
    : S.sab ? 'A sabotage is already running.' : S.sabCd > 0 ? `Ready in ${Math.ceil(S.sabCd)}s` : 'TAB or ESC to close';
  $('bigmapnote').textContent = why;
}

/** Task (yellow), sabotage (red) and "you" markers on a scaled map. */
function drawMarkers(ctx, s, size) {
  const pulse = 0.5 + 0.5 * Math.sin(clock * 6);
  if (!(S.sab === 'COMMS' && !S.imp)) {
    for (const t of S.tasks) {
      const st = currentStep(t); if (!st) continue;
      const r = size * 0.6 + pulse * 1.5;
      ctx.fillStyle = S.imp ? '#b8a86a' : t.readyIn > 0 ? '#8a86a6' : GOLD;
      ctx.beginPath(); ctx.ellipse((st.x + st.w / 2) * s, (st.y + st.h / 2) * s, r, r, 0, 0, 7); ctx.fill();
      ctx.strokeStyle = OUTLINE; ctx.lineWidth = 1.5; ctx.stroke();
    }
  }
  if (S.sab && Math.floor(clock * 3) % 2 === 0) {
    sabStations(S.sab).forEach((st, i) => {
      if (S.sealed.has(i)) return;
      ctx.fillStyle = RED; ctx.beginPath(); ctx.ellipse((st.x + st.w / 2) * s, (st.y + st.h / 2) * s, size, size, 0, 0, 7); ctx.fill();
      ctx.strokeStyle = '#fff'; ctx.lineWidth = 1.5; ctx.stroke();
    });
  }
  const mx = S.x * s, my = (S.y - 8) * s, ring = size + pulse * 5;
  ctx.strokeStyle = `rgba(255,255,255,${0.7 * (1 - pulse)})`; ctx.lineWidth = 1.5;
  ctx.beginPath(); ctx.ellipse(mx, my, ring, ring, 0, 0, 7); ctx.stroke();
  ctx.fillStyle = COLORS[colorOf(S.myId)]; ctx.beginPath(); ctx.ellipse(mx, my, size * 0.85, size * 0.85, 0, 0, 7); ctx.fill();
  ctx.strokeStyle = '#fff'; ctx.lineWidth = 2; ctx.stroke();
}

// ======================================================================= customize
function takenColors() {
  const m = new Map();
  if (czOpenInLobby) for (const l of S.lobby) if (l.id !== S.myId) m.set(l.color, l.name);
  return m;
}
function openCustomize(inLobby) {
  czOpenInLobby = inLobby;
  cz = { name: inLobby ? nameOf(S.myId) : prefs.name, color: inLobby ? colorOf(S.myId) : prefs.color, dir: 0,
    look: (inLobby ? lookOf(S.myId) : prefs.look).slice(), tab: 'color' };
  $('czinput').value = cz.name; $('czmessage').textContent = '';
  $('screen-customize').classList.toggle('overlay', inLobby);
  if (inLobby) show($('screen-customize'), true); else setScreen('customize');
  setTimeout(() => $('czinput').focus(), 0);
}
function closeCustomize() {
  if (czOpenInLobby) { czOpenInLobby = false; show($('screen-customize'), false); $('czinput').blur(); }
  else setScreen('menu');
}
const CZ_TABS = [['color', 'Colour'], ['hat', 'Hats'], ['outfit', 'Outfits'], ['mask', 'Masks'], ['accessory', 'Accessories'], ['skin', 'Skins']];
function drawCustomize() {
  if (!MAP) return;
  setHTML($('cztabs'), CZ_TABS.map(([k, l]) => `<button class="tab ${cz.tab === k ? 'on' : ''}" data-action="czTab" data-tab="${k}">${l}</button>`).join('')
    + '<button class="tab dice" data-action="czRandom" title="Random outfit">&#127922;</button>');
  let html = '';
  if (cz.tab === 'color') {
    const taken = takenColors();
    for (let i = 0; i < 10; i++) {
      const owner = taken.get(i);
      html += `<div class="cz-item ${i === cz.color ? 'sel' : ''} ${owner ? 'taken' : ''}" data-action="czColor" data-c="${i}">${sprite(i, 0, 56, cz.look)}<div>${esc(owner ? 'Taken: ' + owner : COLOR_NAMES[i])}</div></div>`;
    }
  } else {
    const slot = SLOTS.indexOf(cz.tab);
    MAP.cosmetics[cz.tab].forEach((name, id) => {
      const look = cz.look.slice(); look[slot] = id;
      html += `<div class="cz-item ${cz.look[slot] === id ? 'sel' : ''}" data-action="czItem" data-slot="${slot}" data-id="${id}">${sprite(cz.color, slot === 3 && id === 1 ? 4 : 0, 56, look)}<div>${esc(name)}</div></div>`;
    });
  }
  setHTML($('czitems'), html);
  const name = $('czinput').value || '?';
  $('czname').textContent = name;
  if (hit('arrowleft')) cz.dir = (cz.dir + 3) % 4;
  if (hit('arrowright')) cz.dir = (cz.dir + 1) % 4;
  const cv = $('czpreview'), ctx = cv.getContext('2d');
  ctx.imageSmoothingEnabled = false;
  ctx.clearRect(0, 0, cv.width, cv.height);
  const frame = [DOWN, RIGHT, UP, LEFT][cz.dir] + Math.floor(clock * 8) % 4;
  ctx.imageSmoothingEnabled = SMOOTH; ctx.imageSmoothingQuality = 'high';
  if (cosmeticsReady()) ctx.drawImage(lookCanvas(cz.color, cz.look, frame), 0, 0, cv.width, cv.width * 40 / 32);
  const parts = SLOTS.map((k, i) => cz.look[i] ? MAP.cosmetics[k][cz.look[i]] : null).filter(Boolean);
  $('czsummary').textContent = COLOR_NAMES[cz.color] + (parts.length ? ' \u00b7 ' + parts.join(' \u00b7 ') : '');
}

// ======================================================================= canvas drawing helpers
const world = $('world'), wctx = world.getContext('2d');
/** Draws a character; (x, y) is the top-left of the 32x32 sprite area, cosmetics may stick out above it. */
function drawSprite(ctx, color, frame, x, y, size = 32, look = null) {
  if (cosmeticsReady()) {
    const smoothWas = ctx.imageSmoothingEnabled;
    ctx.imageSmoothingEnabled = SMOOTH; ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(lookCanvas(color, look, frame), SMOOTH ? x : Math.round(x), SMOOTH ? y - size / 4 : Math.round(y - size / 4), size, size * 40 / 32);
    ctx.imageSmoothingEnabled = smoothWas;
    return;
  }
  if (ready(sheet)) ctx.drawImage(sheet, frame * 32, color * 32, 32, 32, Math.round(x), Math.round(y), size, size);
}
function outlined(ctx, text, x, y, color) {
  ctx.lineJoin = 'round'; ctx.lineWidth = 4; ctx.strokeStyle = '#15112a';
  ctx.strokeText(text, x, y); ctx.fillStyle = color; ctx.fillText(text, x, y);
}
const STARS = Array.from({ length: 260 }, (_, i) => [(i * 7919) % 4000, (i * 104729) % 4000, i % 3]);
function stars(ctx, w, h, scroll) {
  ctx.fillStyle = '#0d0b1c'; ctx.fillRect(0, 0, w, h);
  for (const [sx, sy, sz] of STARS) {
    ctx.globalAlpha = 0.55 + 0.45 * Math.sin(clock * (1 + sz) + sx);
    ctx.fillStyle = sz === 0 ? '#6a66a0' : sz === 1 ? '#a8a4d8' : '#fff';
    ctx.fillRect(((sx - scroll * (sz + 1)) % w + w) % w, sy % h, sz + 1, sz + 1);
    ctx.globalAlpha = 1;
  }
}
function drawFit(ctx, im, r) {
  const iw = im.naturalWidth || im.width, ih = im.naturalHeight || im.height;
  const s = Math.min(r.w / iw, r.h * 1.3 / ih);
  const w = iw * s, h = ih * s;
  ctx.imageSmoothingQuality = 'high';
  ctx.imageSmoothingEnabled = true;
  ctx.drawImage(im, r.x + (r.w - w) / 2, r.y + r.h - h, w, h);
  ctx.imageSmoothingEnabled = false;
}

// ======================================================================= world view
const camState = { x: null, y: null, dt: 0 };
function drawWorld(ctx, vw, vh) {
  const viewW = vw / SCALE, viewH = vh / SCALE;
  const cam = (want, world, view) => world <= view ? (world - view) / 2 : Math.max(0, Math.min(world - view, want));
  // the camera glides after the player (snaps on teleports, vents, meetings)
  const tx = cam(S.x - viewW / 2, MAP.pw, viewW), ty = cam(S.y - 14 - viewH / 2, MAP.ph, viewH);
  if (camState.x === null || Math.hypot(tx - camState.x, ty - camState.y) > 160) { camState.x = tx; camState.y = ty; }
  else { const k = 1 - Math.exp(-camState.dt * 12); camState.x += (tx - camState.x) * k; camState.y += (ty - camState.y) * k; }
  const camX = Math.round(camState.x * SCALE) / SCALE;
  const camY = Math.round(camState.y * SCALE) / SCALE;
  ctx.fillStyle = '#15132b'; ctx.fillRect(0, 0, vw, vh);
  ctx.save();
  ctx.imageSmoothingEnabled = false;
  ctx.scale(SCALE, SCALE);
  ctx.translate(-camX, -camY);
  if (SMOOTH && ready(mapHd)) { ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = 'high'; ctx.drawImage(mapHd, 0, 0, MAP.pw, MAP.ph); ctx.imageSmoothingEnabled = false; }
  else if (ready(mapImg)) ctx.drawImage(mapImg, 0, 0);

  if (MAP.drawStations) for (const v of MAP.vents) drawVent(ctx, v);
  drawHighlights(ctx);

  const list = [];
  if (MAP.drawStations) {
    for (const s of MAP.solids) list.push([s.y + s.h, () => drawProp(ctx, s)]);
    if (MAP.emergency) list.push([MAP.emergency.y + MAP.emergency.h + 1, () => drawButton(ctx, MAP.emergency)]);
  }
  if (S.phase === 'PLAYING') for (const b of S.bodies) if (canSee(b.x, b.y)) list.push([b.y - 8, () => drawSprite(ctx, b.c, BODY, b.x - 16, b.y - 29)]);
  const labels = [];
  for (const c of S.players.values()) {
    if (!c.ghost && !canSee(c.x, c.y)) continue;
    const frame = c.ghost ? GHOST : c.dir + (c.moving ? Math.floor(c.anim * 8) % 4 : 0);
    list.push([c.y, () => drawPlayer(ctx, colorOf(c.id), frame, c.x, c.y, c.ghost, c.scanning, c.id, c.pr)]);
    labels.push([c.x, c.y, c.id]);
  }
  if (S.vent < 0) {
    const ghost = !S.alive && S.phase !== 'LOBBY';
    const frame = ghost ? GHOST : S.dir + (S.moving ? Math.floor(S.anim * 8) % 4 : 0);
    list.push([S.y, () => drawPlayer(ctx, colorOf(S.myId), frame, S.x, S.y, ghost, S.scan >= 0 && S.settings.visualTasks, S.myId, S.protectedMe)]);
    labels.push([S.x, S.y, S.myId]);
  }
  list.sort((a, b) => a[0] - b[0]).forEach(d => d[1]());
  drawShieldFx(ctx);
  for (const p of S.pops) {
    if (!canSee(p.x, p.y)) continue;
    const t = (clock - p.at) / 0.6;
    ctx.fillStyle = `rgba(200,200,220,${0.7 * (1 - t)})`;
    ctx.beginPath(); ctx.ellipse(p.x, p.y, 8 + 16 * t, 8 + 16 * t, 0, 0, 7); ctx.fill();
  }
  ctx.restore();

  if (S.phase === 'PLAYING' && S.alive) {
    const cx = (S.x - camX) * SCALE, cy = (S.y - 14 - camY) * SCALE, r = Math.max(10, visionRadius() * SCALE);
    const g = ctx.createRadialGradient(cx, cy, 0, cx, cy, r);
    g.addColorStop(0, 'rgba(0,0,0,0)'); g.addColorStop(0.68, 'rgba(0,0,0,0)'); g.addColorStop(0.86, 'rgba(8,6,20,0.45)'); g.addColorStop(1, 'rgba(8,6,20,0.9)');
    ctx.fillStyle = g; ctx.fillRect(0, 0, vw, vh);
    ctx.fillStyle = 'rgba(8,6,20,0.9)';
    ctx.beginPath(); ctx.rect(0, 0, vw, vh); ctx.arc(cx, cy, r, 0, Math.PI * 2, true); ctx.fill();
  }
  ctx.font = 'bold 13px system-ui, sans-serif'; ctx.textAlign = 'center';
  for (const [x, y, id] of labels) {
    const crown = S.phase === 'LOBBY' && id === S.hostId ? '\u265B ' : '';
    outlined(ctx, crown + nameOf(id), (x - camX) * SCALE, (y - 33 - camY) * SCALE, S.imp && S.mates.has(id) ? RED : '#fff');
  }
  ctx.textAlign = 'left';
}

function drawPlayer(ctx, color, frame, x, y, ghost, scanning, id, shielded) {
  if (scanning) {
    const t = (clock * 1.5) % 1;
    ctx.strokeStyle = `rgba(88,220,122,${1 - t})`; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.ellipse(x, y, 10 + 10 * t, 4 + 3 * t, 0, 0, 7); ctx.stroke();
    ctx.fillStyle = 'rgba(88,220,122,.3)'; ctx.fillRect(x - 12, y - 30 + (clock * 30) % 28, 24, 2);
  }
  if (ghost) ctx.globalAlpha = 0.5;
  else { ctx.fillStyle = 'rgba(0,0,0,.2)'; ctx.beginPath(); ctx.ellipse(x, y - 2, 8, 2.5, 0, 0, 7); ctx.fill(); }
  const bob = ghost ? Math.round(Math.sin(clock * 3 + id) * 2) : 0;
  drawSprite(ctx, color, frame, x - 16, y - 32 + bob, 32, lookOf(id));
  ctx.globalAlpha = 1;
  if (shielded && !ghost) drawShieldBubble(ctx, x, y);
}

/** Guardian Spirit shield around a protected player (only they and the ghosts see it). */
function drawShieldBubble(ctx, x, y) {
  const t = clock, cy = y - 15, r = 19 + Math.sin(t * 4) * 1.2;
  const g = ctx.createRadialGradient(x, cy, r * 0.55, x, cy, r);
  g.addColorStop(0, 'rgba(120,230,255,0)'); g.addColorStop(0.85, 'rgba(120,230,255,0.28)'); g.addColorStop(1, 'rgba(190,245,255,0.75)');
  ctx.fillStyle = g; ctx.beginPath(); ctx.ellipse(x, cy, r, r * 1.05, 0, 0, 7); ctx.fill();
  ctx.strokeStyle = 'rgba(220,250,255,.85)'; ctx.lineWidth = 1; ctx.beginPath(); ctx.ellipse(x, cy, r, r * 1.05, 0, t * 2, t * 2 + 1.2); ctx.stroke();
  for (let i = 0; i < 3; i++) { const a = t * 1.5 + i * 2.1; ctx.fillStyle = '#e8fbff'; ctx.fillRect(x + Math.cos(a) * r * 0.9 - 0.5, cy + Math.sin(a) * r * 0.9 - 0.5, 1.5, 1.5); }
}

/** Shield cast (sparkle ring) and break (flying shards) animations. */
function drawShieldFx(ctx) {
  for (const f of S.shields) {
    const t = (clock - f.at) / 1.2, cy = f.y - 15;
    if (f.kind === 'cast') {
      ctx.strokeStyle = `rgba(150,240,255,${1 - t})`; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.ellipse(f.x, cy, 8 + 30 * t, 8 + 30 * t, 0, 0, 7); ctx.stroke();
      for (let i = 0; i < 8; i++) { const a = i * Math.PI / 4 + t; ctx.fillStyle = `rgba(255,255,255,${1 - t})`; ctx.fillRect(f.x + Math.cos(a) * 26 * t, cy + Math.sin(a) * 26 * t, 2, 2); }
    } else {
      for (let i = 0; i < 10; i++) { const a = i * Math.PI / 5; ctx.fillStyle = `rgba(190,245,255,${1 - t})`;
        ctx.save(); ctx.translate(f.x + Math.cos(a) * 34 * t, cy + Math.sin(a) * 34 * t); ctx.rotate(a + t * 6); ctx.fillRect(-2, -1, 4, 2); ctx.restore(); }
    }
  }
}
function drawVent(ctx, v) {
  const x = v.x, y = v.y, s = Math.max(v.w, 24);
  ctx.fillStyle = '#8a86b6'; ctx.fillRect(x + 1, y + 3, s - 2, s - 6);
  ctx.strokeStyle = OUTLINE; ctx.lineWidth = 1; ctx.strokeRect(x + 1.5, y + 3.5, s - 3, s - 7);
  ctx.fillStyle = OUTLINE; for (let i = y + 6; i < y + s - 5; i += 3) ctx.fillRect(x + 4, i, s - 8, 1);
}
function drawProp(ctx, o) {
  const isStation = o.name.startsWith('st_') || o.name === 'scanner'; // only stations have icon pictures
  const ic = isStation ? icon(o.name) : null;
  if (ic) { drawFit(ctx, ic, o); return; }
  if (o.name === 'emergency_table' || ['st_', 'scanner'].some(p => o.name.startsWith(p))) return;
  const n = o.name.toLowerCase();
  const c = n.includes('crate') ? '#e7b071' : n.includes('table') ? '#eeeaf8' : n.includes('bed') ? '#9fd0f5' : n.includes('plant') ? GREEN : n.includes('barrel') ? '#dd8471' : '#8a86b6';
  ctx.fillStyle = 'rgba(0,0,0,.2)'; ctx.beginPath(); ctx.roundRect(o.x + 2, o.y + 4, o.w - 2, o.h - 2, 6); ctx.fill();
  ctx.fillStyle = c; ctx.beginPath(); ctx.roundRect(o.x + 1, o.y + 1, o.w - 2, o.h - 2, 6); ctx.fill();
  ctx.strokeStyle = OUTLINE; ctx.lineWidth = 1; ctx.stroke();
  ctx.fillStyle = 'rgba(255,255,255,.25)'; ctx.fillRect(o.x + 3, o.y + 3, o.w - 6, 2);
}
function drawButton(ctx, em) {
  const x = em.x + em.w / 2, y = em.y + em.h / 2;
  ctx.fillStyle = '#8a86b6'; ctx.beginPath(); ctx.roundRect(x - 12, y - 6, 24, 16, 6); ctx.fill();
  ctx.strokeStyle = OUTLINE; ctx.lineWidth = 1; ctx.stroke();
  ctx.fillStyle = RED; ctx.beginPath(); ctx.ellipse(x, y - 5, 7, 5, 0, 0, 7); ctx.fill();
  ctx.fillStyle = 'rgba(255,255,255,.55)'; ctx.beginPath(); ctx.ellipse(x - 2, y - 7, 2.5, 1.5, 0, 0, 7); ctx.fill();
}
function drawHighlights(ctx) {
  if (S.phase !== 'PLAYING') return;
  const pulse = 0.55 + 0.45 * Math.sin(clock * 5);
  ctx.lineWidth = 1.5;
  if (!S.imp && S.sab !== 'COMMS') {
    for (const t of S.tasks) {
      const s = currentStep(t); if (!s) continue;
      const r = stationRect(s);
      ctx.strokeStyle = `rgba(255,217,51,${pulse})`;
      ctx.beginPath(); ctx.roundRect(r.x - 3, r.y - 3, r.w + 6, r.h + 6, 6); ctx.stroke();
    }
  }
  if (S.sab) sabStations(S.sab).forEach((st, i) => {
    if (S.sealed.has(i)) return;
    const r = stationRect(st);
    ctx.strokeStyle = `rgba(230,64,77,${pulse})`;
    ctx.beginPath(); ctx.roundRect(r.x - 4, r.y - 4, r.w + 8, r.h + 8, 6); ctx.stroke();
  });
}

// ======================================================================= full-screen scenes on the canvas
function drawTitle(ctx, w, h, y) {
  if (ready(titleLogo)) { const s = Math.min(w / 1920, h / 1080); ctx.drawImage(titleLogo, w / 2 - titleLogo.naturalWidth * s / 2, y - titleLogo.naturalHeight * s / 2, titleLogo.naturalWidth * s, titleLogo.naturalHeight * s); }
  else { ctx.font = `900 ${Math.max(48, h / 9)}px system-ui`; ctx.textAlign = 'center'; outlined(ctx, 'STAR CREW', w / 2, y + 30, GOLD); ctx.textAlign = 'left'; }
}
function drawMenuBackground(ctx, w, h) {
  if (ready(welcomeBg)) {
    const s = Math.max(w / welcomeBg.naturalWidth, h / welcomeBg.naturalHeight);
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(welcomeBg, (w - welcomeBg.naturalWidth * s) / 2, (h - welcomeBg.naturalHeight * s) / 2, welcomeBg.naturalWidth * s, welcomeBg.naturalHeight * s);
  } else stars(ctx, w, h, clock * 15);
}
function drawWelcome(ctx, w, h) {
  drawMenuBackground(ctx, w, h);
  drawTitle(ctx, w, h, h * 0.25);
  if (Math.floor(clock * 2) % 2 === 0) {
    if (ready(pressEnter)) { const s = Math.min(w / 1920, h / 1080); ctx.drawImage(pressEnter, w / 2 - pressEnter.naturalWidth * s / 2, h * 0.45 - pressEnter.naturalHeight * s / 2, pressEnter.naturalWidth * s, pressEnter.naturalHeight * s); }
    else { ctx.font = '800 28px system-ui'; ctx.textAlign = 'center'; outlined(ctx, 'PRESS ENTER', w / 2, h * 0.45, '#fff'); ctx.textAlign = 'left'; }
  }
  for (let i = 0; i < 10; i++) drawSprite(ctx, i, Math.floor(clock * 6 + i) % 4, w / 2 - 400 + i * 80 + 4, h * 0.62, 72);
}
function drawRoleReveal(ctx, w, h) {
  stars(ctx, w, h, clock * 20);
  ctx.globalAlpha = Math.min(1, S.pt / 0.8);
  ctx.textAlign = 'center';
  ctx.font = '900 72px system-ui'; outlined(ctx, S.imp ? 'IMPOSTOR' : 'CREWMATE', w / 2, h / 2 - 140, S.imp ? RED : CYAN);
  const n = S.settings.impostors || 1;
  ctx.font = '700 20px system-ui';
  outlined(ctx, S.imp ? 'Blend in, sabotage the ship and take out the crew without getting caught.'
    : `${n === 1 ? 'One traitor hides' : n + ' traitors hide'} among the crew... stick together and finish your tasks!`, w / 2, h / 2 - 95, '#fff');
  const ids = S.imp ? [...S.mates] : [S.myId];
  ids.forEach((id, i) => {
    const x = w / 2 - ids.length * 75 + i * 150;
    drawSprite(ctx, colorOf(id), 0, x + 11, h / 2 - 50, 128, lookOf(id));
    ctx.font = '800 16px system-ui'; outlined(ctx, nameOf(id), x + 75, h / 2 + 100, S.imp ? RED : '#fff');
  });
  ctx.globalAlpha = 1; ctx.textAlign = 'left';
}
function drawEject(ctx, w, h) {
  const t = S.pt;
  stars(ctx, w, h, t * 70);
  const r = S.result; if (!r) return;
  let line1, line2 = '';
  if (r.ej >= 0) {
    ctx.save(); ctx.translate(-100 + (w + 200) * (t / EJECT_TIME), h / 2 - 40); ctx.rotate(t * 2);
    drawSprite(ctx, colorOf(r.ej), 0, -64, -64, 128, lookOf(r.ej)); ctx.restore();
    const name = nameOf(r.ej);
    if (r.confirm && r.imp !== null && r.imp !== undefined) {
      line1 = `${name} ${r.imp ? 'was an impostor.' : 'was not an impostor.'}`;
      line2 = `${r.left} impostor${r.left === 1 ? '' : 's'} remain${r.left === 1 ? 's' : ''}.`;
    } else line1 = `${name} was ejected.`;
  } else line1 = r.tie ? 'No one was ejected. (Tie)' : 'No one was ejected. (Skipped)';
  const chars = Math.floor(Math.max(0, t - 0.8) * 16);
  ctx.textAlign = 'center';
  ctx.font = '800 32px system-ui'; outlined(ctx, line1.slice(0, chars), w / 2, h / 2 + 110, '#fff');
  if (chars > line1.length + 8) { ctx.font = '700 20px system-ui'; outlined(ctx, line2, w / 2, h / 2 + 150, DIM); }
  ctx.textAlign = 'left';
}

// ======================================================================= HTML parts of the game screen
function updateCorner() {
  const cv = $('cornermap'), ctx = cv.getContext('2d'), s = cv.width / MAP.pw;
  ctx.imageSmoothingEnabled = true;
  ctx.fillStyle = '#15132b'; ctx.fillRect(0, 0, cv.width, cv.height);
  if (ready(mapImg)) ctx.drawImage(mapPic(), 0, 0, cv.width, cv.height);
  const here = roomObj(S.x, S.y - 6);
  if (here) {
    ctx.fillStyle = 'rgba(255,255,255,.22)'; ctx.fillRect(here.x * s, here.y * s, here.w * s, here.h * s);
    ctx.strokeStyle = '#fff'; ctx.lineWidth = 2; ctx.strokeRect(here.x * s, here.y * s, here.w * s, here.h * s);
  }
  if (S.phase === 'PLAYING') drawMarkers(ctx, s, 5);
  else {
    ctx.fillStyle = COLORS[colorOf(S.myId)]; ctx.beginPath(); ctx.ellipse(S.x * s, (S.y - 8) * s, 5, 5, 0, 0, 7); ctx.fill();
    ctx.strokeStyle = '#fff'; ctx.lineWidth = 2; ctx.stroke();
  }
  $('cornerlabel').textContent = (here ? here.name : 'Hallway') + (S.phase === 'PLAYING' ? '   [M] big map' : '');
}
$('corner').addEventListener('click', () => action('map', {}));

function updateLobby() {
  const corner = $('corner'), top = corner.offsetTop + corner.offsetHeight + 8;
  const info = $('lobbyinfo'); info.style.top = top + 'px';
  let html = `<div class="title">LOBBY</div><div>Room code: <span class="code">${esc(S.roomCode)}</span></div>`;
  if (S.links.length) {
    html += `<div class="linkhint" style="margin-top:6px;font-size:13px;color:#bbbbdd">Invite link (click to copy):</div>`;
    for (const l of S.links) html += `<div class="link" data-action="copyLink" data-link="${esc(l)}">${esc(l)}</div>`;
  }
  setHTML(info, html);
  let pl = `<b>Players ${S.lobby.length} / 10</b>`;
  for (const p of S.lobby) {
    pl += `<div class="pl ${p.id === S.myId ? 'me' : ''}">${sprite(p.color, 0, 32, p.look)}<span>${esc(p.name)}${p.host ? ' <span class="crown">&#9819;</span>' : ''}</span><span class="ping">${p.ping} ms</span></div>`;
  }
  setHTML($('playerlist'), pl);
  const enough = S.lobby.length >= S.minPlayers;
  let b = `<div class="two"><button class="btn" data-action="lobbyCustomize">Customize</button><button class="btn" data-action="lobbySettings">Settings</button></div>`;
  if (isHost()) {
    b += S.countdown >= 0 ? `<button class="btn red" data-action="cancelStart">Cancel start</button>`
      : `<button class="btn green" data-action="start" ${enough ? '' : 'disabled'}>${enough ? 'START' : `Need ${S.minPlayers} players`}</button>`;
  } else b += `<div class="waiting">Waiting for the host to start...</div>`;
  b += `<button class="btn" data-action="leaveLobby">Leave</button>`;
  setHTML($('lobbybuttons'), b);
  show($('countdown'), S.countdown >= 0);
  setHTML($('countdown'), `<span class="outlined" style="color:${GOLD}">${Math.ceil(S.countdown)}</span><small class="outlined">Starting...</small>`);
}

function updateSettings() {
  show($('settings'), settingsOpen && S.phase === 'LOBBY');
  if (!settingsOpen) return;
  $('settingstitle').textContent = isHost() ? 'GAME SETTINGS' : 'GAME SETTINGS (host only)';
  let html = '';
  SETTING_ROWS.forEach((r, i) => {
    html += `<div class="setrow"><span class="lbl">${r[0]}</span>`;
    if (isHost()) html += `<button class="btn small" data-action="setting" data-i="${i}" data-d="-1">&lt;</button>`;
    html += `<span class="val">${esc(r[1](S.settings))}</span>`;
    if (isHost()) html += `<button class="btn small" data-action="setting" data-i="${i}" data-d="1">&gt;</button>`;
    html += `</div>`;
  });
  setHTML($('settingsrows'), html);
}

function chatHTML(lines, meeting) {
  if (meeting) return lines.map(l => `<div class="mline ${l.ghost ? 'ghostline' : ''}">${sprite(l.color, l.ghost ? GHOST : 0, 30, l.look)}<div><div class="who" style="color:${COLORS[l.color]}">${esc(l.name)}${l.ghost ? ' (ghost)' : ''}</div><div class="txt">${esc(l.text)}</div></div></div>`).join('');
  return lines.slice(-12).map(l => `<div class="line ${l.ghost ? 'ghostline' : ''}"><b style="color:${COLORS[l.color]}">${l.ghost ? '&#9760; ' : ''}${esc(l.name)}</b>${esc(l.text)}</div>`).join('');
}

function updateHud(w, h) {
  const corner = $('corner');
  let top = corner.offsetTop + corner.offsetHeight + 8;
  const tb = $('taskbar');
  show(tb, S.bar >= 0);
  if (S.bar >= 0) { tb.style.top = top + 'px'; $('taskbarfill').style.width = (S.bar * 100) + '%'; top += 36; }
  let tl = '';
  if (S.imp) tl += `<div class="bad">Sabotage and eliminate the crew.</div><div class="fake">Fake tasks:</div>`;
  if (S.sab === 'COMMS' && !S.imp) tl += `<div class="bad">Comms disrupted - task list unavailable</div>`;
  else for (const t of S.tasks) {
    const total = t.def.steps.length, s = currentStep(t) || t.def.steps[total - 1];
    const cls = S.imp ? 'fake' : t.step >= total ? 'done' : t.step > 0 ? 'started' : '';
    tl += `<div class="${cls}">${esc(s.room)}: ${esc(t.def.title)}${total > 1 ? ` (${Math.min(t.step, total)}/${total})` : ''}${t.readyIn > 0 && t.step < total ? ` [${Math.ceil(t.readyIn)}s]` : ''}</div>`;
  }
  if (!S.alive) tl += `<div class="ghost">${S.imp ? 'You are a ghost. You can still sabotage.' : S.guardian ? 'You are a Guardian Spirit - finish your tasks and shield the living (F / PROTECT)!' : 'You are a ghost - finish your tasks!'}</div>`;
  const list = $('tasklist'); list.style.top = top + 'px';
  setHTML(list, tl);
  setHTML($('role'), `<span class="outlined" style="color:${S.imp ? RED : CYAN}">${S.imp ? 'IMPOSTOR' : 'CREWMATE'}</span>`);
  setHTML($('roomname'), `<span class="outlined">&#128205; ${esc(roomAt(S.x, S.y - 6))}</span>`);

  if (S.sab) {
    const info = MAP.sabotageTypes[S.sab];
    const flash = Math.floor(clock * 2) % 2 === 0;
    setHTML($('sabbanner'), `<span class="outlined" style="color:${flash ? RED : '#ff9a9e'}">${esc(info.title.toUpperCase())}${info.critical ? '  ' + Math.ceil(S.sabLeft) + 's' : ''}</span><small class="outlined">${esc(info.help)}</small>`);
    document.body.style.boxShadow = info.critical && flash ? 'inset 0 0 0 14px rgba(229,72,77,.45)' : 'none';
  } else { setHTML($('sabbanner'), ''); document.body.style.boxShadow = 'none'; }

  // desktop: every button, greyed out when not possible (as before). Touch: only what you can do right now.
  const ut = useTarget(), acts = [];
  if (TOUCH) {
    if (ut && !ut.emergency) acts.push(['USE', 'E', 'use', true, null]);
    if (canEmergency()) acts.push(['EMERGENCY', 'E', 'emergency', true, null]);
    if (reportTarget()) acts.push(['REPORT', 'R', 'report', true, null]);
    if (S.imp && S.alive) {
      if (killTarget()) acts.push(['KILL', 'Q', 'kill', true, null]);
      else if (S.kc > 0) acts.push(['KILL', 'Q', 'kill', false, Math.ceil(S.kc)]);
      if (ventTarget()) acts.push(['VENT', 'SPACE', 'vent', true, null]);
    }
    if (S.imp && S.settings.sabotages) acts.push(['SABOTAGE', 'TAB', 'sabmap', canSabotage(), S.sabCd > 0 && !S.sab ? Math.ceil(S.sabCd) : null]);
    if (S.guardian) acts.push(['PROTECT', 'F', 'protect', !!protectTarget(), S.gaCd > 0 ? Math.ceil(S.gaCd) : null]);
    acts.push(['MAP', 'M', 'map', true, null]);
  } else {
    acts.push(['USE', 'E', 'use', !!ut, null], ['REPORT', 'R', 'report', !!reportTarget(), null]);
    if (S.imp) {
      if (S.alive) {
        acts.push(['KILL', 'Q', 'kill', !!killTarget(), S.kc > 0 ? Math.ceil(S.kc) : null]);
        acts.push(['VENT', 'SPACE', 'vent', !!ventTarget(), null]);
      }
      acts.push(['SABOTAGE', 'TAB', 'sabmap', canSabotage(), S.sabCd > 0 && !S.sab ? Math.ceil(S.sabCd) : null]);
    }
    if (S.guardian) acts.push(['PROTECT', 'F', 'protect', !!protectTarget(), S.gaCd > 0 ? Math.ceil(S.gaCd) : null]);
  }
  setHTML($('actions'), acts.map(([l, k, a, on, cd]) => `<button class="act act-${a}" data-action="${a}" ${on && !panel ? '' : 'disabled'}>${cd !== null ? `<span class="cd">${cd}</span>` : ''}<span class="lbl">${l}</span><small>[${k}]</small></button>`).join(''));

  let hint = '';
  if (S.vent >= 0) hint = 'In a vent: A / D (or arrows) switch vent - SPACE climb out';
  else if (S.em > 0 && S.emCd > 0 && MAP.emergency && distTo(MAP.emergency, S.x, S.y) < EMERGENCY_RANGE * 1.5) hint = `Emergency button ready in ${Math.ceil(S.emCd)}s`;
  show($('centerhint'), !!hint);
  setHTML($('centerhint'), `<span class="outlined" style="color:${GOLD}">${esc(hint)}</span>`);
}

function updateMeeting() {
  const m = S.meeting; if (!m) return;
  const report = m.reason === 'report';
  setHTML($('meetwhy'), `${esc(nameOf(m.caller))} ${report ? 'reported a body' : 'called an emergency meeting'}${report && m.body >= 0 ? sprite(m.body, BODY, 40) : ''}`);
  const voting = m.elapsed >= m.disc, left = m.disc + m.vote - m.elapsed;
  $('meettimerfill').style.width = (voting ? Math.max(0, left) / Math.max(1, m.vote) * 100 : Math.max(0, m.disc - m.elapsed) / Math.max(1, m.disc) * 100) + '%';
  $('meettimerfill').style.background = voting ? RED : CYAN;
  setHTML($('meetlabel'), m.revealed ? '<span class="phase reveal">VOTES ARE IN!</span>'
    : voting ? `<span class="phase vote">VOTING</span><span class="clock">${Math.max(0, Math.ceil(left))}s</span>`
    : `<span class="phase talk">DISCUSSION</span><span class="clock">${Math.max(0, Math.ceil(m.disc - m.elapsed))}s</span><span class="sub">then voting</span>`);
  const meEntry = S.roster.find(r => r.id === S.myId);
  const iAlive = meEntry && !meEntry.dead;
  const voted = new Set(m.voted || []);
  const canVote = voting && !m.revealed && iAlive && !voted.has(S.myId);
  if (!canVote) selectedVote = null;
  const dots = target => (m.votes || []).filter(v => v[1] === target).map(v => `<span class="dot" style="background:${v[0] < 0 ? '#8a86a6' : COLORS[colorOf(v[0])]}"></span>`).join('');
  const confirm = `<span class="confirm"><button class="btn green" data-action="confirmVote">&#10004;</button><button class="btn red" data-action="cancelVote">&#10006;</button></span>`;
  let cards = '';
  for (const p of S.roster) {
    const selectable = canVote && !p.dead && p.id !== S.myId;
    const sel = selectedVote === p.id;
    cards += `<div class="card ${p.dead ? 'dead' : ''} ${sel ? 'sel' : ''} ${selectable && !sel ? 'click' : ''}" ${selectable && !sel ? `data-action="pickVote" data-id="${p.id}"` : ''}>`
      + sprite(p.color, p.dead ? GHOST : 0, 56, p.look) + (p.dead ? '<span class="x">&#10006;</span>' : '')
      + `<div><span style="color:${S.imp && S.mates.has(p.id) ? RED : OUTLINE}">${esc(p.name)}${p.id === S.myId ? ' (you)' : ''}</span>`
      + `<span class="tags">${voted.has(p.id) ? '<span class="voted">I VOTED</span>' : ''}${p.id === m.caller ? `<span class="caller">${report ? 'REPORTER' : 'CALLER'}</span>` : ''}</span></div>`
      + (m.revealed ? `<span class="dots">${dots(p.id)}</span>` : sel && canVote ? confirm : '') + `</div>`;
  }
  setHTML($('meetcards'), cards);
  const skipSel = selectedVote === -1;
  setHTML($('meetskip'), `<button class="btn ${skipSel ? 'gold' : ''}" data-action="pickSkip" ${canVote ? '' : 'disabled'}>SKIP VOTE</button>`
    + (skipSel && canVote ? confirm : '') + (m.revealed ? `<span class="dots">${dots(-1)}</span>` : ''));
  $('meetstatus').textContent = !iAlive ? 'You are dead - only ghosts can see your messages.'
    : !voting ? 'Discuss in the chat. Voting opens soon.'
      : voted.has(S.myId) ? 'Vote locked in. Waiting for the others...' : 'Pick a player (or skip), then confirm with the check mark.';
  // discussion chat: open while the server allows it (discussion phase for the living, private ghost chat for ghosts)
  const mi = $('meetchatinput'), mode = S.chatMode;
  mi.disabled = mode === 'none';
  mi.placeholder = mode === 'ghost' ? 'Ghost chat - only ghosts can read this' : mode === 'public' ? 'Discuss! Type a message and press ENTER' : 'Discussion is over - time to vote!';
  $('meetsend').disabled = mode === 'none';
  $('meetchat').classList.toggle('closed', mode === 'none');
  const log = $('meetchatlog'), atBottom = log.scrollHeight - log.scrollTop - log.clientHeight < 30;
  setHTML(log, chatHTML(S.chat, true));
  if (atBottom) log.scrollTop = log.scrollHeight;
  if (!typing() && !TOUCH && !mi.disabled) mi.focus();
}

function updateGameOver() {
  const o = S.over; if (!o) return;
  const meRole = (o.roles || []).find(r => r.id === S.myId);
  const won = o.crewWon !== !!(meRole && meRole.impostor);
  let html = `<div class="result outlined" style="color:${won ? CYAN : RED}">${won ? 'VICTORY' : 'DEFEAT'}</div>`
    + `<div class="reason outlined">${o.crewWon ? 'The crew wins! ' : 'The impostors win! '}${esc(o.reason)}</div><div class="roles">`;
  for (const r of o.roles || []) {
    html += `<div class="role">${sprite(r.color, r.alive ? 0 : GHOST, 96, r.look)}<div class="outlined">${esc(r.name)}</div>`
      + `<div class="${r.impostor ? 'imp' : 'crew'} outlined">${r.impostor ? 'IMPOSTOR' : 'Crewmate'}</div>${r.left ? '<div class="small">(left)</div>' : ''}</div>`;
  }
  html += `</div><div class="row">${isHost() ? '<button class="btn green big" data-action="backToLobby">Back to lobby</button>' : ''}<button class="btn red big" data-action="leave">Leave</button></div>`;
  if (!isHost()) html += `<div class="wait">Waiting for the host to go back to the lobby...</div>`;
  setHTML($('gameover'), html);
}

// ======================================================================= main loop
let last = performance.now(), inputTimer = 0, lastInput = '';
function frame(now) {
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now; clock += dt;
  const w = innerWidth, h = innerHeight, dpr = Math.min(2, devicePixelRatio || 1);
  if (world.width !== Math.round(w * dpr) || world.height !== Math.round(h * dpr)) { world.width = Math.round(w * dpr); world.height = Math.round(h * dpr); }
  wctx.setTransform(dpr, 0, 0, dpr, 0, 0); // draw in CSS pixels, sharp on high-density screens
  wctx.imageSmoothingEnabled = false;
  SCALE = Math.max(1, Math.min(2, Math.min(w, h) / 360)); // phones see more of the ship
  if (!cosmeticsReady() && MAP && ready(sheet)) initCosmetics(sheet, MAP.cosmeticPictures || []);
  try {
    handleKeys();
    if (screen === 'game' && MAP) gameFrame(dt, w, h);
    else if (screen === 'welcome') drawWelcome(wctx, w, h);
    else {
      drawMenuBackground(wctx, w, h);
      if (screen === 'menu') {
        drawTitle(wctx, w, h, h * 0.18);
        const pc = $('menupreview').getContext('2d'); pc.imageSmoothingEnabled = false; pc.clearRect(0, 0, 96, 96);
        drawSprite(pc, prefs.color, Math.floor(clock * 6) % 4, 12, 24, 72, prefs.look);
      }
      if (screen === 'customize') drawCustomize();
    }
  } catch (e) { console.error(e); }
  pressed.clear(); typed = '';
  requestAnimationFrame(frame);
}

function gameFrame(dt, w, h) {
  camState.dt = dt;
  const overlay = typing() || panel || paused || czOpenInLobby || settingsOpen || bigMap;
  const canMove = (S.phase === 'LOBBY' || S.phase === 'PLAYING') && !overlay && S.vent < 0;
  const up = canMove && down('w', 'arrowup'), dn = canMove && down('s', 'arrowdown');
  const lf = canMove && down('a', 'arrowleft'), rt = canMove && down('d', 'arrowright');
  if (panel && hit('w', 'a', 's', 'd', 'arrowup', 'arrowdown', 'arrowleft', 'arrowright')) closePanel(); // walking away closes the task
  // touch joystick: analog direction (any angle); keyboard keeps working as before
  const useJoy = canMove && joy.active && Math.hypot(joy.x, joy.y) > 0.2;
  const jx = useJoy ? Math.round(joy.x * 100) / 100 : 0, jy = useJoy ? Math.round(joy.y * 100) / 100 : 0;
  simulate(dt, useJoy ? jx : (rt ? 1 : 0) - (lf ? 1 : 0), useJoy ? jy : (dn ? 1 : 0) - (up ? 1 : 0));
  inputTimer -= dt;
  const key = `${up}${dn}${lf}${rt}${jx}${jy}`;
  if (key !== lastInput || inputTimer <= 0) { lastInput = key; inputTimer = 0.1; send({ t: 'INPUT', up, down: dn, left: lf, right: rt, dx: jx, dy: jy }); }
  show(jEl, TOUCH && (S.phase === 'LOBBY' || S.phase === 'PLAYING') && !panel && !paused && !czOpenInLobby && !settingsOpen && !bigMap);
  show($('menubtn'), TOUCH && S.phase === 'PLAYING');

  const ph = S.phase, world2 = ph === 'LOBBY' || ph === 'PLAYING';
  if (world2) drawWorld(wctx, w, h);
  else if (ph === 'ROLE_REVEAL') drawRoleReveal(wctx, w, h);
  else if (ph === 'VOTE_RESULT') drawEject(wctx, w, h);
  else stars(wctx, w, h, clock * 10);

  show($('corner'), world2);
  if (world2) updateCorner();
  show($('lobbyhud'), ph === 'LOBBY');
  if (ph === 'LOBBY') updateLobby(); else show($('countdown'), false);
  updateSettings();
  show($('hud'), ph === 'PLAYING');
  if (ph === 'PLAYING') updateHud(w, h); else { show($('centerhint'), false); document.body.style.boxShadow = 'none'; }
  const chatOn = ph === 'LOBBY' || ph === 'GAME_OVER' || (ph === 'PLAYING' && !S.alive);
  show($('chat'), chatOn);
  show($('hint'), !chatOn); // the controls hint would sit under the ghost chat
  if (chatOn) {
    setHTML($('chatlog'), chatHTML(S.chat, false));
    $('chathint').textContent = typing() ? '' : ph === 'PLAYING' ? 'Ghost chat: press ENTER' : 'Press ENTER to chat';
  }
  show($('meeting'), ph === 'MEETING');
  if (ph === 'MEETING') updateMeeting();
  show($('gameover'), ph === 'GAME_OVER');
  if (ph === 'GAME_OVER') updateGameOver();
  if (czOpenInLobby) drawCustomize();
  show($('pause'), paused);
  if (bigMap) drawBigMap();
  if (panel) updatePanel(dt);
  setHTML($('toasts'), ph === 'MEETING' ? '' : S.toasts.map(t => `<div class="outlined ${t.alert ? 'alert' : ''}">${esc(t.text)}</div>`).join(''));
}

$('screen-welcome').addEventListener('click', () => setScreen('menu'));
applyGraphics();
setScreen('welcome');
// ?room=ABCDEF&name=Sam joins straight away (handy for invite links and testing)
if (params.get('room') && validName(params.get('name') || '')) {
  prefs.name = params.get('name'); savePrefs();
  const join = () => MAP ? connect(prefs.name, params.get('room').toUpperCase()) : setTimeout(join, 100);
  join();
}
requestAnimationFrame(frame);
