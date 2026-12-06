/* HORDE BREAKER 3D — squad shooter on a bridge over the sea.
   Drag your squad, shoot the +1 tiles to recruit, fire through the x2 gate,
   smash weapon crates, and stop the horde (and its bosses) before it reaches you. */
import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';

// ───────────────────────────── constants ─────────────────────────────
const W = 540, H = 960, TAU = Math.PI * 2;
const LANE_X = 5.0;          // horde lane half-width (between tile columns)
const COL_X = 6.9;           // tile column centre
const EDGE_X = 8.7;          // squad limit
const SPAWN_Z = -86;
const TILE_Z0 = -9.6, TILE_DZ = 3.2, TILE_N = 22;
const MAX_Z = 650, MAX_S = 120, MAX_B = 1100, MAX_P = 1400, MAX_BIG = 24, MAX_CROWD = 620;
const SHOOTERS = 34;         // soldiers that physically fire; extra soldiers add damage
const CELL = 2, GX0 = -10, GZ0 = -180, GCX = 10, GCZ = 100;

const $ = s => document.querySelector(s);
const clamp = (v, a, b) => v < a ? a : v > b ? b : v;
const rand = (a, b) => a + Math.random() * (b - a);
const rint = (a, b) => Math.floor(rand(a, b + 1));
function mulberry32(a) { return () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
const PARAMS = new URLSearchParams(location.search);
const BOT = PARAMS.has('bot'), BOT_SPEED = +PARAMS.get('speed') || 1;

// ───────────────────────────── data ─────────────────────────────
const THEMES = [
  { name: 'Harbor Run',      top: '#2f7fd0', bot: '#cfe6f5', fog: '#b9d8ee', sea: '#1b6aa3', seaEm: '#000000', road: '#9ba1a9', sun: 2.4, hemi: 1.0 },
  { name: 'Sunset Pier',     top: '#4b3d8f', bot: '#ffb27a', fog: '#eab08c', sea: '#38508f', seaEm: '#000000', road: '#a3958f', sun: 2.1, hemi: 0.8 },
  { name: 'Midnight Bridge', top: '#04061a', bot: '#26386e', fog: '#1b2752', sea: '#0b1a38', seaEm: '#000000', road: '#6a7084', sun: 1.2, hemi: 0.65 },
  { name: 'Toxic Bay',       top: '#284526', bot: '#bcd98f', fog: '#9fbf7a', sea: '#2b6a3c', seaEm: '#0a2a10', road: '#80856f', sun: 2.0, hemi: 0.9 },
  { name: 'Lava Gulf',       top: '#170404', bot: '#ff7a3a', fog: '#a8452a', sea: '#ff4d00', seaEm: '#ff3000', road: '#5b4c49', sun: 1.6, hemi: 0.7 },
];
const ZDEF = {
  walker:   { hp: 3,   spd: 4.4, r: 0.42, coin: 1, cost: 1, unlock: 1 },
  runner:   { hp: 1.8, spd: 7.6, r: 0.4,  coin: 1, cost: 1, unlock: 2 },
  brute:    { hp: 36,  spd: 2.6, r: 0.95, coin: 8, cost: 9, unlock: 3, scale: 2.3, big: true },
  shielder: { hp: 3,   spd: 3.7, r: 0.45, coin: 2, cost: 2, unlock: 4, shield: 10 },
  spitter:  { hp: 6,   spd: 3.6, r: 0.42, coin: 3, cost: 3, unlock: 6 },
  bloater:  { hp: 16,  spd: 2.7, r: 0.7,  coin: 4, cost: 4, unlock: 8 },
  armored:  { hp: 13,  spd: 3.3, r: 0.48, coin: 3, cost: 4, unlock: 10 },
  boss:     { hp: 300, spd: 1.7, r: 1.9,  coin: 120, cost: 0, unlock: 5, scale: 4.6, big: true },
};
const NEW_ENEMY = {
  runner: 'Fast and fragile. Keep your aim up!', brute: 'A tanky giant. Focus fire!', shielder: 'Its shield soaks bullets. Break it first.',
  spitter: 'Spits acid at your squad from range!', bloater: 'Explodes on contact. Pop it early, its blast hurts the horde too.',
  armored: 'Small guns barely scratch it. Bring heavy weapons.',
};
const BOSSES = [
  { name: 'WARLORD',     desc: 'Summons endless minions',  shirt: '#2a1a3a', scale: 4.6, hpM: 1.0, summon: ['walker', 'runner', 'shielder'] },
  { name: 'ABOMINATION', desc: 'Births bloaters and spitters', shirt: '#3d5a1a', scale: 5.2, hpM: 1.2, summon: ['bloater', 'spitter', 'walker'] },
  { name: 'TITAN',       desc: 'Ground-slams your squad!',  shirt: '#4a4f5e', scale: 5.6, hpM: 1.4, summon: ['armored', 'shielder', 'runner'], slam: true },
];
BOSSES.forEach(b => { b.shirtC = new THREE.Color(b.shirt); });
// 10 weapon tiers: unlocked permanently by clearing levels, evolved in-level by crates
const WEAPONS = {
  pistol:  { tier: 1,  name: 'Pistol',  short: 'PISTOL',  unlock: 1,  col: [0.6, 1.8, 3.0] },
  rifle:   { tier: 2,  name: 'Rifle',   short: 'RIFLE',   unlock: 2,  col: [0.5, 2.4, 3.4] },
  smg:     { tier: 3,  name: 'SMG',     short: 'SMG',     unlock: 3,  col: [0.6, 3.2, 0.8] },
  shotgun: { tier: 4,  name: 'Shotgun', short: 'SHOTGUN', unlock: 5,  col: [3.2, 2.4, 0.4] },
  minigun: { tier: 5,  name: 'Minigun', short: 'MINIGUN', unlock: 7,  col: [3.4, 1.5, 0.4] },
  laser:   { tier: 6,  name: 'Laser',   short: 'LASER',   unlock: 9,  col: [2.6, 0.6, 3.4] },
  plasma:  { tier: 7,  name: 'Plasma',  short: 'PLASMA',  unlock: 11, col: [0.4, 3.4, 2.4] },
  rocket:  { tier: 8,  name: 'Rockets', short: 'ROCKETS', unlock: 13, col: [3.4, 1.2, 0.3] },
  tesla:   { tier: 9,  name: 'Tesla',   short: 'TESLA',   unlock: 16, col: [1.2, 1.9, 4.2] },
  railgun: { tier: 10, name: 'Railgun', short: 'RAILGUN', unlock: 19, col: [3.0, 3.2, 4.2] },
};
const WLIST = Object.keys(WEAPONS);
const tierFor = lvl => WLIST.filter(w => WEAPONS[w].unlock <= lvl).length;
const ARMOR = ['#3a7cf0', '#2f6fe8', '#2a5fd0', '#2350bb', '#1d3f8a', '#26307a', '#3b2a7a', '#22222e', '#3a1e1e', '#e0a81a'].map(c => new THREE.Color(c));
const ICONS = {
  dmg: '<svg viewBox="0 0 24 24"><path d="M12 2l2.4 6.6L21 9l-5 4.3L17.5 21 12 17.3 6.5 21 8 13.3 3 9l6.6-.4z"/></svg>',
  rate: '<svg viewBox="0 0 24 24"><path d="M13 2 4 14h6l-1 8 9-12h-6z"/></svg>',
  army: '<svg viewBox="0 0 24 24"><circle cx="8" cy="8" r="3.5"/><circle cx="16" cy="8" r="3.5"/><path d="M1.5 20c.5-4 3-6 6.5-6s6 2 6.5 6zM14 14.3c.6-.2 1.3-.3 2-.3 3.5 0 6 2 6.5 6h-6.3c-.2-2.3-1-4.3-2.2-5.7z"/></svg>',
  recruit: '<svg viewBox="0 0 24 24"><path d="M3 4h8v8H3zM13 4h8v8h-8zM3 14h8v6H3zM13 14h8v6h-8z" opacity=".5"/><path d="M11 9h2v3h3v2h-3v3h-2v-3H8v-2h3z"/></svg>',
  coin: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/><path fill="#0004" d="M11 6h2v1.6c1.6.3 2.7 1.3 2.8 2.8h-2c-.1-.7-.7-1.1-1.8-1.1-1 0-1.6.4-1.6 1 0 .7.6.9 2.1 1.2 2.2.5 3.4 1.2 3.4 3 0 1.5-1.1 2.6-2.9 2.9V19h-2v-1.6c-1.9-.3-3-1.5-3.1-3h2c.1.8.8 1.3 2.1 1.3 1.1 0 1.8-.4 1.8-1.1 0-.6-.5-.9-2.1-1.2-2-.4-3.3-1.1-3.3-2.9 0-1.4 1-2.5 2.6-2.8z"/></svg>',
  strike: '<svg viewBox="0 0 24 24"><path d="M12 23c2-2 3-5 3-8V9l3-3V4l-4 1.5L13.4 3h-2.8L10 5.5 6 4v2l3 3v6c0 3 1 6 3 8z"/></svg>',
};
const UPS = [
  { id: 'dmg',     name: 'Firepower',     max: 30, base: 40,  g: 1.38, col: '#ff5a4d', desc: l => `+${l * 20}% damage` },
  { id: 'rate',    name: 'Fire Rate',     max: 20, base: 50,  g: 1.42, col: '#f5b318', desc: l => `+${l * 8}% fire rate` },
  { id: 'army',    name: 'Starting Squad', max: 20, base: 45, g: 1.38, col: '#3d8bff', desc: l => `Start with ${6 + l * 2} soldiers` },
  { id: 'recruit', name: 'Recruiter',     max: 10, base: 70,  g: 1.5,  col: '#2ec4c4', desc: l => `Recruit tiles ${l * 8}% weaker` },
  { id: 'coin',    name: 'Loot Bonus',    max: 15, base: 80,  g: 1.5,  col: '#2fc46e', desc: l => `+${l * 10}% coins` },
  { id: 'strike',  name: 'Airstrike',     max: 10, base: 100, g: 1.55, col: '#ff4d6d', desc: l => `${14 + l * 2} missiles, charges faster` },
];
const upCost = (u, l) => Math.round(u.base * Math.pow(u.g, l));

// ───────────────────────────── save ─────────────────────────────
const SAVE_KEY = 'hordebreaker3d.v1';
const save = (() => {
  let s = {};
  try { s = JSON.parse(localStorage.getItem(SAVE_KEY)) || {}; } catch (e) { s = {}; }
  s = Object.assign({ maxLevel: 1, coins: 0, up: {}, stars: {}, sound: true, seen: {}, gfx: 'high', tier: 1 }, s);
  s.up = Object.assign({ dmg: 0, rate: 0, army: 0, recruit: 0, coin: 0, strike: 0 }, s.up);
  return s;
})();
save.tier = Math.max(save.tier || 1, tierFor(save.maxLevel));
function persist() { try { localStorage.setItem(SAVE_KEY, JSON.stringify(save)); } catch (e) { /* storage unavailable */ } }

// ───────────────────────────── audio (synthesised) ─────────────────────────────
const Snd = (() => {
  let ac = null, master, sfx, mus, nbuf, last = {}, musicOn = false, step = 0, nextT = 0, timer = null;
  function init() {
    if (ac) { if (ac.state === 'suspended') ac.resume(); return; }
    try { ac = new (window.AudioContext || window.webkitAudioContext)(); } catch (e) { ac = null; return; }
    master = ac.createGain(); master.gain.value = save.sound ? 0.8 : 0; master.connect(ac.destination);
    const comp = ac.createDynamicsCompressor(); comp.connect(master);
    sfx = ac.createGain(); sfx.gain.value = 0.9; sfx.connect(comp);
    mus = ac.createGain(); mus.gain.value = 0.3; mus.connect(comp);
    const len = ac.sampleRate; nbuf = ac.createBuffer(1, len, ac.sampleRate);
    const d = nbuf.getChannelData(0); for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
  }
  const ok = (n, ms) => { if (!ac || !save.sound || BOT) return false; const t = performance.now(); if (last[n] && t - last[n] < ms) return false; last[n] = t; return true; };
  function tone(f0, f1, dur, type, vol, t, bus) {
    t = t || ac.currentTime; const o = ac.createOscillator(), g = ac.createGain();
    o.type = type; o.frequency.setValueAtTime(f0, t); if (f1 !== f0) o.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur);
    g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g); g.connect(bus || sfx); o.start(t); o.stop(t + dur + 0.02);
  }
  function noise(dur, vol, freq, type, t, bus) {
    t = t || ac.currentTime; const s = ac.createBufferSource(); s.buffer = nbuf;
    const f = ac.createBiquadFilter(); f.type = type || 'lowpass'; f.frequency.setValueAtTime(freq, t);
    if (f.type === 'lowpass') f.frequency.exponentialRampToValueAtTime(Math.max(60, freq * 0.15), t + dur);
    const g = ac.createGain(); g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    s.connect(f); f.connect(g); g.connect(bus || sfx); s.start(t, Math.random() * 0.5); s.stop(t + dur);
  }
  const mtof = m => 440 * Math.pow(2, (m - 69) / 12);
  const PROG = [45, 41, 48, 43], LEAD = [69, 72, 76, 72, 69, 72, 74, 76, 65, 69, 72, 69, 67, 71, 74, 71];
  function musStep(s, t) {
    const bar = (s >> 4) & 3, st = s & 15;
    if (st % 4 === 0) tone(140, 42, 0.18, 'sine', 0.55, t, mus);
    if (st === 4 || st === 12) noise(0.13, 0.18, 2800, 'lowpass', t, mus);
    if (st % 2 === 1) noise(0.035, 0.06, 7000, 'highpass', t, mus);
    if ([0, 3, 6, 8, 10, 11, 14].includes(st)) tone(mtof(PROG[bar] - 12 + (st === 10 ? 12 : 0)), mtof(PROG[bar] - 12), 0.16, 'sawtooth', 0.09, t, mus);
    if ((s >> 6) % 2 === 1 && st % 2 === 0) { const n = LEAD[(bar * 4 + (st >> 2)) & 15]; tone(mtof(n), mtof(n), 0.12, 'square', 0.025, t, mus); }
  }
  function sched() { if (!ac) return; const spb = 60 / 128 / 4; while (nextT < ac.currentTime + 0.15) { musStep(step, nextT); nextT += spb; step = (step + 1) % 256; } }
  return {
    init,
    setSound(on) { save.sound = on; persist(); if (master) master.gain.value = on ? 0.8 : 0; },
    music(on) {
      if (!ac) return;
      if (on && !musicOn) { musicOn = true; nextT = ac.currentTime + 0.05; timer = setInterval(sched, 40); }
      if (!on && musicOn) { musicOn = false; clearInterval(timer); }
    },
    shoot(w) {
      if (!ok('shoot', w === 'smg' || w === 'minigun' ? 50 : 75)) return;
      if (w === 'rocket') noise(0.25, 0.12, 1800);
      else if (w === 'railgun') { tone(2400, 90, 0.3, 'sawtooth', 0.05); noise(0.2, 0.1, 6000); }
      else if (w === 'tesla') { tone(rand(1800, 2600), 400, 0.08, 'square', 0.025); noise(0.06, 0.06, 8000, 'highpass'); }
      else if (w === 'laser' || w === 'plasma') tone(w === 'plasma' ? 900 : 1500, 200, 0.1, 'sawtooth', 0.03);
      else if (w === 'shotgun') noise(0.12, 0.13, 3500);
      else { noise(0.05, 0.08, 4500); tone(700, 200, 0.04, 'square', 0.02); }
    },
    pop() { if (ok('pop', 30)) tone(rand(280, 380), 60, 0.08, 'triangle', 0.09); },
    tile() { if (ok('tile', 40)) tone(rand(1000, 1200), 1600, 0.05, 'sine', 0.05); },
    recruit() { if (ok('recruit', 60)) { tone(660, 660, 0.06, 'square', 0.05); tone(990, 990, 0.1, 'square', 0.05, ac.currentTime + 0.06); } },
    hit() { if (ok('hit', 45)) noise(0.04, 0.05, 5000); },
    clang() { if (ok('clang', 60)) { tone(1800, 1400, 0.06, 'square', 0.03); } },
    splat() { if (ok('splat', 80)) { noise(0.25, 0.25, 1200); tone(180, 60, 0.2, 'sine', 0.2); } },
    spit() { if (ok('spit', 120)) { noise(0.15, 0.08, 2500, 'bandpass'); } },
    gate() { if (ok('gate', 70)) tone(rand(900, 1300), 1800, 0.05, 'sine', 0.03); },
    boom() { if (ok('boom', 70)) { noise(0.5, 0.35, 900); tone(110, 30, 0.35, 'sine', 0.3); } },
    punch() { if (ok('punch', 100)) { noise(0.3, 0.35, 1400); tone(200, 50, 0.25, 'square', 0.15); } },
    crash() { if (ok('crash', 50)) { noise(0.35, 0.3, 6000); tone(600, 150, 0.2, 'triangle', 0.1); } },
    ouch() { if (ok('ouch', 70)) tone(520, 160, 0.1, 'square', 0.06); },
    power() { if (!ok('power', 100)) return; [523, 659, 784, 1047].forEach((f, i) => tone(f, f, 0.12, 'square', 0.06, ac.currentTime + i * 0.06)); },
    alarm() { if (!ok('alarm', 300)) return; [0, 0.25].forEach(d => tone(440, 330, 0.22, 'sawtooth', 0.08, ac.currentTime + d)); },
    win() { if (!ok('win', 500)) return; [523, 659, 784, 1047, 784, 1047].forEach((f, i) => tone(f, f, 0.18, 'square', 0.07, ac.currentTime + i * 0.11)); },
    lose() { if (!ok('lose', 500)) return; [392, 330, 262, 196].forEach((f, i) => tone(f, f * 0.97, 0.3, 'sawtooth', 0.08, ac.currentTime + i * 0.2)); },
    click() { if (ok('click', 30)) tone(700, 500, 0.05, 'square', 0.04); },
  };
})();

// ───────────────────────────── renderer ─────────────────────────────
const stage = $('#stage'), cv = $('#game');
const renderer = new THREE.WebGLRenderer({ canvas: cv, antialias: true, powerPreference: 'high-performance' });
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.0;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(62, W / H, 0.5, 420);
const composer = new EffectComposer(renderer);
composer.addPass(new RenderPass(scene, camera));
const bloom = new UnrealBloomPass(new THREE.Vector2(W, H), 0.75, 0.45, 0.92);
composer.addPass(bloom);
composer.addPass(new OutputPass());
let scale = 1, high = save.gfx !== 'low';
function resize() {
  const vw = window.innerWidth, vh = window.innerHeight;
  scale = Math.min(vw / W, vh / H);
  stage.style.transform = `translate(${(vw - W * scale) / 2}px,${(vh - H * scale) / 2}px) scale(${scale})`;
  const pr = Math.min(scale * (window.devicePixelRatio || 1), high ? 2 : 1.1);
  renderer.setPixelRatio(pr); renderer.setSize(W, H, false);
  composer.setPixelRatio(pr); composer.setSize(W, H);
}
window.addEventListener('resize', resize); resize();
function setQuality(h) {
  high = h; save.gfx = h ? 'high' : 'low'; persist();
  renderer.shadowMap.enabled = h; sun.castShadow = h;
  scene.traverse(o => { if (o.material) { const m = Array.isArray(o.material) ? o.material : [o.material]; m.forEach(x => { x.needsUpdate = true; }); } });
  resize(); $('#gfxBtn').textContent = 'GRAPHICS: ' + (h ? 'HIGH' : 'LOW');
}

// ───────────────────────────── textures ─────────────────────────────
function canvasTex(w, h, draw, repeat) {
  const c = document.createElement('canvas'); c.width = w; c.height = h; draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
  if (repeat) { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(repeat[0], repeat[1]); }
  return t;
}
const FONT = '"Lilita One", Impact, sans-serif';
function outlined(g, text, x, y, size, fill, stroke, lw) {
  g.font = `${size}px ${FONT}`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.lineJoin = 'round';
  g.lineWidth = lw || size * 0.16; g.strokeStyle = stroke || '#140b26'; g.strokeText(text, x, y); g.fillStyle = fill; g.fillText(text, x, y);
}
function rr(g, x, y, w, h, r) { g.beginPath(); g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r); g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath(); }
function tileFace(text, c1, c2, edge) {
  return canvasTex(256, 168, (g, w, h) => {
    const gr = g.createLinearGradient(0, 0, 0, h); gr.addColorStop(0, c1); gr.addColorStop(1, c2);
    g.fillStyle = edge; g.fillRect(0, 0, w, h);
    g.fillStyle = gr; rr(g, 10, 10, w - 20, h - 20, 18); g.fill();
    g.fillStyle = 'rgba(255,255,255,.3)'; rr(g, 20, 16, w - 40, 22, 11); g.fill();
    outlined(g, text, w / 2, h / 2 + 6, 104, '#fff', edge, 16);
  });
}
const glowTex = canvasTex(128, 128, (g, w) => {
  const gr = g.createRadialGradient(w / 2, w / 2, 0, w / 2, w / 2, w / 2);
  gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.25, 'rgba(255,230,180,.8)'); gr.addColorStop(0.6, 'rgba(255,140,40,.25)'); gr.addColorStop(1, 'rgba(255,100,0,0)');
  g.fillStyle = gr; g.fillRect(0, 0, w, w);
});
const concreteTex = canvasTex(256, 256, (g, w, h) => {
  g.fillStyle = '#d9d9d9'; g.fillRect(0, 0, w, h);
  for (let i = 0; i < 4000; i++) { const v = 170 + Math.random() * 85 | 0; g.fillStyle = `rgba(${v},${v},${v},.35)`; g.fillRect(Math.random() * w, Math.random() * h, 2, 2); }
  g.strokeStyle = 'rgba(0,0,0,.18)'; g.lineWidth = 2; g.strokeRect(0, 0, w, h);
  for (let i = 0; i < 6; i++) { g.strokeStyle = 'rgba(0,0,0,.08)'; g.beginPath(); let x = Math.random() * w, y = Math.random() * h; g.moveTo(x, y); for (let k = 0; k < 5; k++) { x += rand(-20, 20); y += rand(-20, 20); g.lineTo(x, y); } g.stroke(); }
}, [4, 48]);
const seaNormal = (() => {
  const S = 256, c = document.createElement('canvas'); c.width = c.height = S; const g = c.getContext('2d'); const img = g.createImageData(S, S);
  const waves = []; for (let i = 0; i < 9; i++) waves.push([rint(-6, 6) || 1, rint(-6, 6), rand(0, TAU), rand(0.4, 1)]);
  const hgt = (x, y) => { let s = 0; for (const [a, b, p, A] of waves) s += A * Math.sin(TAU * (a * x + b * y) / S + p); return s; };
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const dx = hgt(x + 1, y) - hgt(x - 1, y), dy = hgt(x, y + 1) - hgt(x, y - 1), n = new THREE.Vector3(-dx * 0.6, -dy * 0.6, 1).normalize(), i = (y * S + x) * 4;
    img.data[i] = (n.x * 0.5 + 0.5) * 255; img.data[i + 1] = (n.y * 0.5 + 0.5) * 255; img.data[i + 2] = (n.z * 0.5 + 0.5) * 255; img.data[i + 3] = 255;
  }
  g.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(70, 70); return t;
})();
const stripeTex = canvasTex(64, 64, (g, w, h) => { g.fillStyle = '#ffcc1a'; g.fillRect(0, 0, w, h); g.fillStyle = '#1c1c1c'; for (let i = -2; i < 4; i++) { g.beginPath(); g.moveTo(i * 24, 0); g.lineTo(i * 24 + 12, 0); g.lineTo(i * 24 + 12 + h, h); g.lineTo(i * 24 + h, h); g.fill(); } }, [1, 1]);
const screwTex = canvasTex(64, 128, (g, w, h) => { g.fillStyle = '#b9c0c9'; g.fillRect(0, 0, w, h); for (let y = -h; y < h * 2; y += 16) { g.fillStyle = '#6c737d'; g.beginPath(); g.moveTo(0, y); g.lineTo(w, y + 22); g.lineTo(w, y + 28); g.lineTo(0, y + 6); g.fill(); g.fillStyle = '#e6eaef'; g.fillRect(0, y + 8, w, 1); } }, [1, 14]);
const crateTex = canvasTex(128, 128, (g, w, h) => {
  g.fillStyle = '#b5773a'; g.fillRect(0, 0, w, h);
  for (let i = 0; i < 5; i++) { g.fillStyle = i % 2 ? '#a86c33' : '#bf8244'; g.fillRect(0, i * 26, w, 24); }
  g.strokeStyle = '#5a3415'; g.lineWidth = 10; g.strokeRect(5, 5, w - 10, h - 10);
  g.beginPath(); g.moveTo(8, 8); g.lineTo(w - 8, h - 8); g.stroke();
});

// ───────────────────────────── world ─────────────────────────────
const hemi = new THREE.HemisphereLight(0xdfefff, 0x445566, 1.0); scene.add(hemi);
const sun = new THREE.DirectionalLight(0xffffff, 2.4);
sun.position.set(10, 32, 14); sun.target.position.set(0, 0, -16);
sun.castShadow = high; sun.shadow.mapSize.set(2048, 2048);
Object.assign(sun.shadow.camera, { left: -16, right: 16, top: 34, bottom: -34, near: 1, far: 100 });
sun.shadow.bias = -0.0008; sun.shadow.normalBias = 0.03;
scene.add(sun, sun.target);

const skyMat = new THREE.ShaderMaterial({
  side: THREE.BackSide, depthWrite: false, fog: false,
  uniforms: { top: { value: new THREE.Color() }, bot: { value: new THREE.Color() } },
  vertexShader: 'varying vec3 vP; void main(){ vP=position; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }',
  fragmentShader: 'uniform vec3 top; uniform vec3 bot; varying vec3 vP; void main(){ float h=clamp(normalize(vP).y*2.2+0.05,0.,1.); gl_FragColor=vec4(mix(bot,top,pow(h,0.7)),1.); }',
});
const sky = new THREE.Mesh(new THREE.SphereGeometry(380, 24, 12), skyMat); scene.add(sky);
scene.fog = new THREE.Fog(0xb9d8ee, 95, 250);

const seaMat = new THREE.MeshStandardMaterial({ color: 0x1b6aa3, roughness: 0.22, metalness: 0.15, normalMap: seaNormal, normalScale: new THREE.Vector2(0.7, 0.7) });
const sea = new THREE.Mesh(new THREE.PlaneGeometry(1200, 1200), seaMat); sea.rotation.x = -Math.PI / 2; sea.position.y = -5; scene.add(sea);

const roadMat = new THREE.MeshStandardMaterial({ color: 0x9ba1a9, map: concreteTex, roughness: 0.9 });
const road = new THREE.Mesh(new THREE.BoxGeometry(19, 1.4, 210), roadMat); road.position.set(0, -0.7, -88); road.receiveShadow = true; scene.add(road);
const pillarMat = new THREE.MeshStandardMaterial({ color: 0x6d737c, roughness: 0.8 });
for (let z = 5; z > -190; z -= 22) for (const x of [-6.5, 6.5]) { const p = new THREE.Mesh(new THREE.CylinderGeometry(1.1, 1.3, 12, 12), pillarMat); p.position.set(x, -7, z); scene.add(p); }
const lineMat = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.7 });
for (const x of [-5.55, 5.55]) { const l = new THREE.Mesh(new THREE.PlaneGeometry(0.16, 190), lineMat); l.rotation.x = -Math.PI / 2; l.position.set(x, 0.012, -85); scene.add(l); }
const railL = new THREE.Mesh(new THREE.BoxGeometry(0.7, 0.6, 210), new THREE.MeshStandardMaterial({ color: 0x2f7bff, roughness: 0.5 })); railL.position.set(-9.15, 0.3, -88); railL.castShadow = true; scene.add(railL);
const railR = new THREE.Mesh(new THREE.BoxGeometry(0.7, 0.6, 210), new THREE.MeshStandardMaterial({ color: 0xffc21a, roughness: 0.5 })); railR.position.set(9.15, 0.3, -88); railR.castShadow = true; scene.add(railR);
const screw = new THREE.Mesh(new THREE.CylinderGeometry(0.75, 0.75, 120, 24, 1, true), new THREE.MeshStandardMaterial({ map: screwTex, metalness: 0.25, roughness: 0.4 }));
screw.rotation.x = Math.PI / 2; screw.position.set(10.3, 0.9, -60); screw.castShadow = true; scene.add(screw);
const squadRing = new THREE.Mesh(new THREE.RingGeometry(0.86, 1, 48), new THREE.MeshBasicMaterial({ color: new THREE.Color(0.3, 0.8, 1.6), transparent: true, opacity: 0.35, toneMapped: false, depthWrite: false }));
squadRing.rotation.x = -Math.PI / 2; squadRing.position.y = 0.03; scene.add(squadRing);

function applyTheme(i) {
  const T = THEMES[i];
  skyMat.uniforms.top.value.set(T.top); skyMat.uniforms.bot.value.set(T.bot);
  scene.fog.color.set(T.fog); seaMat.color.set(T.sea); seaMat.emissive.set(T.seaEm); seaMat.emissiveIntensity = T.seaEm === '#000000' ? 0 : 0.9;
  roadMat.color.set(T.road); sun.intensity = T.sun; hemi.intensity = T.hemi;
  hemi.color.set(T.bot); hemi.groundColor.set(T.sea);
}

// ───────────────────────────── character geometry ─────────────────────────────
function buildHumanoid(pal, zombie, extra, fat) {
  const parts = [];
  const P = (w, h, d, x, y, z, col, part, mask) => parts.push({ w, h, d, x, y, z, col: new THREE.Color(col), part, mask: mask || 0 });
  P(.15, .42, .17, -.1, .21, 0, pal.pants, 1); P(.15, .42, .17, .1, .21, 0, pal.pants, 2);
  P(.17, .09, .24, -.1, .045, .03, pal.shoe, 1); P(.17, .09, .24, .1, .045, .03, pal.shoe, 2);
  if (fat) { P(.72, .58, .54, 0, .7, 0, pal.shirt, 0, 1); P(.74, .08, .56, 0, .44, 0, pal.belt, 0); }
  else { P(.44, .42, .26, 0, .63, 0, pal.shirt, 0, 1); P(.46, .08, .28, 0, .45, 0, pal.belt, 0); }
  const ax = fat ? .44 : .29;
  P(.3, .3, .3, 0, .99, 0, pal.skin, 5);
  if (zombie) {
    P(.12, .12, .46, -ax, .78, .2, pal.skin, 3); P(.12, .12, .46, ax, .78, .2, pal.skin, 4);
    P(.07, .05, .02, -.07, 1.01, .155, pal.eye, 5); P(.07, .05, .02, .07, 1.01, .155, pal.eye, 5);
    P(.16, .04, .02, 0, .91, .155, '#2a0a0a', 5);
  } else {
    P(.34, .13, .34, 0, 1.15, 0, pal.helmet, 5, 1); P(.36, .05, .38, 0, 1.08, .02, pal.helmet, 5, 1);
    P(.12, .12, .36, -.22, .72, .16, pal.shirt, 3, 1); P(.12, .12, .36, .22, .72, .16, pal.shirt, 4, 1);
    P(.11, .15, .66, .06, .74, .38, '#ffffff', 3, 2); P(.07, .07, .22, .06, .76, .8, '#222', 3); P(.06, .1, .2, .06, .86, .3, '#222', 3);
    P(.2, .05, .02, 0, 1.0, .155, '#111', 5);
  }
  if (extra) extra(P);
  const pos = [], nor = [], col = [], prt = [], msk = [], idx = []; let off = 0;
  for (const p of parts) {
    const b = new THREE.BoxGeometry(p.w, p.h, p.d); b.translate(p.x, p.y, p.z);
    const pa = b.attributes.position.array, na = b.attributes.normal.array;
    for (let i = 0; i < pa.length; i += 3) { pos.push(pa[i], pa[i + 1], pa[i + 2]); nor.push(na[i], na[i + 1], na[i + 2]); col.push(p.col.r, p.col.g, p.col.b); prt.push(p.part); msk.push(p.mask); }
    for (const i of b.index.array) idx.push(i + off);
    off += pa.length / 3;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setAttribute('aPart', new THREE.Float32BufferAttribute(prt, 1));
  g.setAttribute('aMask', new THREE.Float32BufferAttribute(msk, 1));
  g.setIndex(idx);
  return g;
}
const U = { time: { value: 0 }, gun: { value: new THREE.Color(1, 1, 1) } };
function animMaterial() {
  const m = new THREE.MeshLambertMaterial({ vertexColors: true });
  m.onBeforeCompile = sh => {
    sh.uniforms.uTime = U.time; sh.uniforms.uGun = U.gun;
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', `#include <common>
        uniform float uTime; uniform vec3 uGun; attribute float aPart; attribute float aMask; attribute vec4 aAnim;
        mat3 rx(float a){ float c=cos(a), s=sin(a); return mat3(1.,0.,0., 0.,c,s, 0.,-s,c); }`)
      .replace('#include <begin_vertex>', `vec3 transformed = position;
        float sw = sin(uTime*aAnim.y + aAnim.x) * aAnim.w;
        vec3 hip = vec3(0.,.42,0.), sho = vec3(0.,.78,0.);
        if (aPart > .5 && aPart < 1.5) transformed = rx(sw*.8)*(transformed-hip)+hip;
        else if (aPart > 1.5 && aPart < 2.5) transformed = rx(-sw*.8)*(transformed-hip)+hip;
        else if (aPart > 2.5 && aPart < 3.5) transformed = rx(sw*.3)*(transformed-sho)+sho;
        else if (aPart > 3.5 && aPart < 4.5) transformed = rx(-sw*.3)*(transformed-sho)+sho;
        transformed.y += abs(sw)*.05;
        if (aPart > 4.5) transformed.x += sin(uTime*aAnim.y*.5 + aAnim.x)*.035*aAnim.w;`)
      .replace('#include <color_vertex>', `vColor = color;
        #ifdef USE_INSTANCING_COLOR
          vColor *= mix(vec3(1.), instanceColor.xyz, step(.5, aMask) * step(aMask, 1.5));
        #endif
        if (aMask > 1.5) vColor *= uGun;
        vColor = mix(vColor, vec3(3.), aAnim.z);`);
  };
  return m;
}
function makeInst(geo, max, mat, shadow) {
  const g = geo.clone();
  const anim = new THREE.InstancedBufferAttribute(new Float32Array(max * 4), 4); anim.setUsage(THREE.DynamicDrawUsage);
  g.setAttribute('aAnim', anim);
  const m = new THREE.InstancedMesh(g, mat, max);
  m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  m.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(max * 3).fill(1), 3); m.instanceColor.setUsage(THREE.DynamicDrawUsage);
  m.frustumCulled = false; m.castShadow = !!shadow; m.count = 0; scene.add(m);
  m.userData.anim = anim; return m;
}
const zGeo = buildHumanoid({ pants: '#3b3f52', shoe: '#22232b', shirt: '#ffffff', belt: '#2a2420', skin: '#8fa77e', eye: '#ff3b2e' }, true);
const bGeo = buildHumanoid({ pants: '#3a1f1a', shoe: '#1d120f', shirt: '#ffffff', belt: '#1d120f', skin: '#d0554a', eye: '#ffe000' }, true);
const sGeo = buildHumanoid({ pants: '#1d3f8a', shoe: '#14161f', shirt: '#ffffff', belt: '#14161f', skin: '#f1c9a0', helmet: '#b8bec8', gun: '#2a2f3a' }, false);
const ZPAL = { pants: '#3b3f52', shoe: '#22232b', shirt: '#ffffff', belt: '#2a2420', skin: '#8fa77e', eye: '#ff3b2e' };
const shGeo = buildHumanoid(ZPAL, true, P => { P(.78, 1.0, .09, 0, .68, .5, '#7d8794', 3); P(.8, .1, .1, 0, 1.0, .51, '#ffcc1a', 3); P(.8, .1, .1, 0, .36, .51, '#ffcc1a', 3); P(.1, .5, .04, 0, .68, .56, '#4a525e', 3); });
const arGeo = buildHumanoid({ ...ZPAL, skin: '#7a8a6e', pants: '#2c2f3a' }, true, P => { P(.36, .16, .36, 0, 1.16, 0, '#4b5260', 5); P(.38, .05, .05, 0, 1.03, .17, '#1b1d22', 5); P(.5, .34, .32, 0, .66, 0, '#9aa4b4', 0); P(.2, .1, .26, -.32, .88, 0, '#5b6372', 0); P(.2, .1, .26, .32, .88, 0, '#5b6372', 0); });
const blGeo = buildHumanoid({ ...ZPAL, skin: '#9ccc5a', pants: '#4a5a2a', eye: '#ffe14d' }, true, P => { for (const [x, y] of [[.2, .78], [-.16, .6], [.05, .52], [-.22, .86], [.26, .5]]) P(.14, .14, .08, x, y, .28, '#e4ff6a', 0); }, true);
const spGeo = buildHumanoid({ ...ZPAL, skin: '#64b046', pants: '#2f3a2a', eye: '#d6ff3a' }, true, P => { P(.22, .1, .04, 0, .9, .16, '#d6ff3a', 5); P(.34, .3, .18, 0, .74, -.2, '#a8e84a', 0); P(.18, .16, .1, 0, .98, -.2, '#a8e84a', 0); });
const charMat = animMaterial();
const zMesh = makeInst(zGeo, MAX_Z, charMat, true);
const crowdMesh = makeInst(zGeo, MAX_CROWD, charMat, false);
const bigMesh = makeInst(bGeo, MAX_BIG, charMat, true);
const sMesh = makeInst(sGeo, MAX_S, charMat, true);
const shMesh = makeInst(shGeo, 160, charMat, true), arMesh = makeInst(arGeo, 160, charMat, true), blMesh = makeInst(blGeo, 90, charMat, true), spMesh = makeInst(spGeo, 90, charMat, true);
const ZMESH = { walker: zMesh, runner: zMesh, shielder: shMesh, armored: arMesh, bloater: blMesh, spitter: spMesh };
const ZMESHES = [zMesh, shMesh, arMesh, blMesh, spMesh];
const globMesh = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(0.28, 1), new THREE.MeshBasicMaterial({ color: new THREE.Color(1.4, 3.2, 0.5), toneMapped: false }), 80);
globMesh.frustumCulled = false; globMesh.count = 0; scene.add(globMesh);
const MAX_ARC = 600;
const arcGeo = new THREE.BufferGeometry(); arcGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(MAX_ARC * 6), 3).setUsage(THREE.DynamicDrawUsage));
const arcLines = new THREE.LineSegments(arcGeo, new THREE.LineBasicMaterial({ color: new THREE.Color(1.6, 2.6, 6), toneMapped: false, transparent: true }));
arcLines.frustumCulled = false; scene.add(arcLines);
const SHIRTS = ['#6b7f99', '#8a5a4a', '#5a7a5a', '#7a6a9a', '#9a8a6a', '#4a5a6a', '#a06a6a'].map(c => new THREE.Color(c));
const RUNNER_SHIRT = new THREE.Color('#d8452e'), SOLDIER_SHIRT = new THREE.Color('#2f6fe8'), BRUTE_SHIRT = new THREE.Color('#5a2a2a'), BOSS_SHIRT = new THREE.Color('#2a1a3a');

const bulletMesh = new THREE.InstancedMesh(new THREE.BoxGeometry(0.11, 0.11, 1.0), new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false }), MAX_B);
bulletMesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(MAX_B * 3), 3);
bulletMesh.frustumCulled = false; bulletMesh.count = 0; scene.add(bulletMesh);
const debrisMesh = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshLambertMaterial({ color: 0xffffff }), MAX_P);
debrisMesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(MAX_P * 3), 3);
debrisMesh.frustumCulled = false; debrisMesh.count = 0; scene.add(debrisMesh);
const sparkMesh = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false }), 500);
sparkMesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(500 * 3), 3);
sparkMesh.frustumCulled = false; sparkMesh.count = 0; scene.add(sparkMesh);

const glowPool = [];
for (let i = 0; i < 28; i++) { const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, toneMapped: false })); s.visible = false; scene.add(s); glowPool.push({ s, life: 0, max: 1, size: 1 }); }
const ringPool = [];
for (let i = 0; i < 12; i++) { const m = new THREE.Mesh(new THREE.RingGeometry(0.85, 1, 40), new THREE.MeshBasicMaterial({ color: new THREE.Color(3, 2, 1), transparent: true, toneMapped: false, depthWrite: false, blending: THREE.AdditiveBlending })); m.rotation.x = -Math.PI / 2; m.visible = false; scene.add(m); ringPool.push({ m, life: 0, max: 1, size: 1 }); }
const missileGeo = new THREE.CylinderGeometry(0.18, 0.18, 1.4, 8), missileMat = new THREE.MeshStandardMaterial({ color: 0x3a4256, metalness: 0.5, roughness: 0.4 });

// HP label sprites
function makeLabel(w, h) {
  const c = document.createElement('canvas'); c.width = 256; c.height = 112;
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: t, depthTest: false, transparent: true })); s.scale.set(w, h, 1); s.renderOrder = 10;
  s.userData = { c, t, last: -1 }; scene.add(s); return s;
}
function drawLabel(s, hp, max, col, name) {
  const v = Math.max(0, Math.ceil(hp)); if (s.userData.last === v) return; s.userData.last = v;
  const g = s.userData.c.getContext('2d'); g.clearRect(0, 0, 256, 112);
  if (name) { outlined(g, name, 128, 16, 26, '#ffd23f', '#140b26', 6); outlined(g, String(v), 128, 50, 50, '#fff', '#140b26', 10); }
  else outlined(g, String(v), 128, 40, 64, '#fff', '#140b26', 12);
  g.fillStyle = '#140b26'; rr(g, 28, 78, 200, 28, 12); g.fill();
  g.fillStyle = col || '#ff3b3b'; rr(g, 33, 83, Math.max(12, 190 * clamp(hp / max, 0, 1)), 18, 9); g.fill();
  s.userData.t.needsUpdate = true;
}

// ───────────────────────────── level generation ─────────────────────────────
function genLevel(L) {
  const R = mulberry32(L * 7919 + 13);
  const theme = Math.floor((L - 1) / 5) % THEMES.length;
  const baseMul = 1 + 0.42 * (L - 1) + 0.034 * Math.min(L - 1, 30) ** 2, hpMul = baseMul * (1 + 0.24 * (tierFor(L) - 1)), tileMul = baseMul * (1 + 0.1 * (tierFor(L) - 1));
  const spdMul = 1 + Math.min(L, 40) * 0.02;
  const units = Math.round(110 + L * 48);
  const T = 36 + Math.min(L * 2, 40);
  const boss = L % 5 === 0;
  const types = [['walker', 10]];
  if (L >= 2) types.push(['runner', 2 + L * 0.3]);
  if (L >= 3) types.push(['brute', 0.25 + L * 0.03]);
  if (L >= 4) types.push(['shielder', 1.4 + L * 0.1]);
  if (L >= 6) types.push(['spitter', 0.7 + L * 0.05]);
  if (L >= 8) types.push(['bloater', 0.7 + L * 0.05]);
  if (L >= 10) types.push(['armored', 0.9 + L * 0.07]);
  const tw = types.reduce((s, t) => s + t[1], 0);
  const pick = () => { let r = R() * tw; for (const t of types) if ((r -= t[1]) < 0) return t[0]; return 'walker'; };
  const fill = u => { const m = []; while (u > 0) { const t = pick(); m.push(t); u -= ZDEF[t].cost; } return m; };
  const ev = []; let total = 0;
  const n = Math.round(T / 2.1), mainU = units * (boss ? 0.72 : 0.8);
  const wts = []; for (let i = 0; i < n; i++) wts.push(0.45 + i / n + (R() < 0.15 ? 0.7 : 0));
  const ws = wts.reduce((a, b) => a + b, 0);
  for (let i = 0; i < n; i++) {
    const m = fill(Math.max(1, Math.round(mainU * wts[i] / ws))); total += m.length;
    ev.push({ t: 1.5 + i * (T - 6) / n + R() * 0.8, k: 'cluster', x: (R() - 0.5) * 6, m });
  }
  ev.push({ t: T - 2.2, k: 'banner', text: boss ? 'BOSS INCOMING!' : 'FINAL WAVE!', col: '#ff4a3d', alarm: true });
  const fin = units * (boss ? 0.28 : 0.2);
  [0, 1, 2].forEach(i => { const m = fill(Math.round(fin / 3)); total += m.length; ev.push({ t: T + i * 0.7, k: 'cluster', x: [-3, 0, 3][(i + L) % 3], m }); });
  if (boss) { total += 1; ev.push({ t: T + 1.6, k: 'boss' }); }
  let ct = 5, ci = 0;
  while (ct < T - 3) { ev.push({ t: ct, k: 'crate', x: (R() - 0.5) * 7, i: ci++ }); ct += 11.5 - Math.min(L, 12) * 0.15 + R() * 2.5; }
  ev.sort((a, b) => a.t - b.t);
  return { L, theme, hpMul, tileMul, spdMul, ev, total, T, boss };
}

// ───────────────────────────── level objects (tiles, gates, traps, crates) ─────────────────────────────
const levelGroup = new THREE.Group(); scene.add(levelGroup);
const FACE_CACHE = {};
function faceMat(text, kind) {
  const key = kind + text;
  if (!FACE_CACHE[key]) {
    const c = kind === 'blue' ? ['#5fb0ff', '#1d5fd6', '#0d2f80'] : kind === 'gold' ? ['#ffe36b', '#ffae00', '#7a4a00'] : ['#d79bff', '#8a2be2', '#3d0c6e'];
    FACE_CACHE[key] = new THREE.MeshStandardMaterial({ map: tileFace(text, c[0], c[1], c[2]), roughness: 0.35, metalness: 0.1, emissive: 0xffffff, emissiveIntensity: 0, emissiveMap: null });
  }
  return FACE_CACHE[key];
}
const SIDE_MAT = { blue: new THREE.MeshStandardMaterial({ color: 0x1d5fd6, roughness: 0.4 }), gold: new THREE.MeshStandardMaterial({ color: 0xe09a00, roughness: 0.4 }), purple: new THREE.MeshStandardMaterial({ color: 0x7a22cc, roughness: 0.4 }) };
const tileGeo = new THREE.BoxGeometry(2.3, 1.45, 0.32);

function buildLevelObjects(cfg) {
  while (levelGroup.children.length) levelGroup.remove(levelGroup.children[0]);
  const L = cfg.L, rec = 1 - 0.08 * save.up.recruit, R = mulberry32(L * 31 + 5);
  const cols = { left: [], right: [] };
  for (let i = 0; i < TILE_N; i++) {
    const val = L >= 6 && i % 4 === 3 ? 2 : 1;
    cols.left.push(makeTile(-COL_X, TILE_Z0 - i * TILE_DZ, 'add', val, 'blue', (2.6 + i * 0.12) * Math.pow(cfg.tileMul, 0.75) * rec * val));
  }
  for (let i = 0; i < TILE_N - 2; i++) {
    const isMul = L >= 3 && (i === 4 || i === 13) && R() < 0.85;
    const val = isMul ? 2 : [2, 3, 3, 4, 5][Math.min(4, Math.floor(i / 4))] + Math.floor(L / 6);
    const hp = (isMul ? 60 : 3.2 * val) * Math.pow(cfg.tileMul, 0.8) * rec * (1 + i * 0.03);
    cols.right.push(makeTile(COL_X, TILE_Z0 - 3.2 - i * TILE_DZ, isMul ? 'mul' : 'add', val, isMul ? 'purple' : 'gold', hp));
  }
  let barrier = null;
  if (L >= 2) {
    const grp = new THREE.Group(); grp.position.set(COL_X, 0, TILE_Z0 + 1.2);
    const box = new THREE.Mesh(new THREE.BoxGeometry(2.5, 1.9, 1.3), new THREE.MeshStandardMaterial({ map: stripeTex, roughness: 0.5 })); box.position.y = 0.95; box.castShadow = true; grp.add(box);
    const gear = new THREE.Mesh(new THREE.CylinderGeometry(0.75, 0.75, 0.25, 10), new THREE.MeshStandardMaterial({ color: 0xffd23f, metalness: 0.7, roughness: 0.3 })); gear.rotation.x = Math.PI / 2; gear.position.set(0, 1.0, 0.72); grp.add(gear);
    for (let k = 0; k < 10; k++) { const tooth = new THREE.Mesh(new THREE.BoxGeometry(0.25, 0.3, 0.25), gear.material); const a = k / 10 * TAU; tooth.position.set(Math.cos(a) * 0.85, 1.0 + Math.sin(a) * 0.85, 0.72); tooth.rotation.z = a; grp.add(tooth); }
    levelGroup.add(grp);
    const hp = 26 * cfg.tileMul;
    const lab = makeLabel(2.6, 1.15); levelGroup.add(lab); lab.position.set(COL_X, 2.9, TILE_Z0 + 1.2);
    barrier = { x: COL_X, z: TILE_Z0 + 1.2, hp, maxHp: hp, grp, gear, lab, flash: 0, dead: false };
    drawLabel(lab, hp, hp, '#ffc21a');
  }
  const gates = [];
  gates.push(makeGate(2, -21, 4.2, 2.2 + L * 0.05));
  if (L >= 8) gates.push(makeGate(2, -40, 3.4, -(2.6 + L * 0.05)));
  const traps = [];
  if (L >= 2) traps.push(makeTrap(-1, TILE_Z0 - TILE_DZ * 1.5, 0.5));
  if (L >= 4) traps.push(makeTrap(1, TILE_Z0 - 3.2 - TILE_DZ * 4.5, 3.4));
  return { cols, barrier, gates, traps };
}
function makeTile(x, z, kind, val, color, hp) {
  const text = kind === 'mul' ? 'x' + val : '+' + val, side = SIDE_MAT[color];
  const m = new THREE.Mesh(tileGeo, [side, side, side, side, faceMat(text, color), side]);
  m.position.set(x, 0.8, z); m.rotation.x = -0.32; m.castShadow = true; m.receiveShadow = true; levelGroup.add(m);
  return { x, z, kind, val, hp, maxHp: hp, m, dead: false, fall: 0, pop: 0 };
}
function makeGate(mult, z, w, vx) {
  const g = new THREE.Group(); g.position.set(0, 0, z);
  const postMat = new THREE.MeshStandardMaterial({ color: 0xdfe5ee, roughness: 0.4, metalness: 0.2 });
  for (const s of [-1, 1]) { const p = new THREE.Mesh(new THREE.BoxGeometry(0.4, 2.8, 0.4), postMat); p.position.set(s * w / 2, 1.4, 0); p.castShadow = true; g.add(p); const cap = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.18, 0.42), new THREE.MeshBasicMaterial({ color: new THREE.Color(0.4, 2.4, 3), toneMapped: false })); cap.position.set(s * w / 2, 2.88, 0); g.add(cap); }
  const panel = new THREE.Mesh(new THREE.PlaneGeometry(w, 2.4), new THREE.MeshBasicMaterial({ color: new THREE.Color(0.15, 0.6, 0.85), transparent: true, opacity: 0.45, side: THREE.DoubleSide, depthWrite: false, toneMapped: false, blending: THREE.AdditiveBlending }));
  panel.position.y = 1.4; g.add(panel);
  const lbl = new THREE.Mesh(new THREE.PlaneGeometry(2.6, 1.3), new THREE.MeshBasicMaterial({ map: canvasTex(256, 128, (c) => outlined(c, 'x' + mult, 128, 68, 112, '#ffffff', '#063a63', 18)), transparent: true, depthWrite: false, side: THREE.DoubleSide }));
  lbl.position.set(0, 1.5, 0.03); lbl.rotation.x = -0.35; g.add(lbl);
  levelGroup.add(g);
  return { mult, z, w, vx, x: rand(-2, 2), g, panel, bit: 1 << levelGroupGateBit++, pulse: 0 };
}
let levelGroupGateBit = 0;
const gloveMat = new THREE.MeshStandardMaterial({ color: 0xe0161f, roughness: 0.35, metalness: 0.05 });
function makeTrap(side, z, phase) {
  const g = new THREE.Group(); g.position.set(side * 10.4, 0, z);
  const base = new THREE.Mesh(new THREE.BoxGeometry(1.6, 1.8, 2.0), new THREE.MeshStandardMaterial({ color: 0x3a3f4a, roughness: 0.6, metalness: 0.4 })); base.position.y = 0.9; base.castShadow = true; g.add(base);
  const plate = new THREE.Mesh(new THREE.BoxGeometry(1.7, 0.3, 2.1), new THREE.MeshStandardMaterial({ map: stripeTex })); plate.position.y = 1.9; g.add(plate);
  const arm = new THREE.Group(); arm.position.set(-side * 0.8, 1.0, 0); g.add(arm);
  const pts = []; for (let i = 0; i <= 160; i++) { const t = i / 160; pts.push(new THREE.Vector3(t, Math.cos(t * TAU * 9) * 0.32, Math.sin(t * TAU * 9) * 0.32)); }
  const spring = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 320, 0.07, 6), new THREE.MeshStandardMaterial({ color: 0xc8ced8, metalness: 0.8, roughness: 0.25 }));
  spring.scale.x = -side; arm.add(spring);
  const glove = new THREE.Group(); arm.add(glove);
  const fist = new THREE.Mesh(new THREE.SphereGeometry(0.78, 20, 14), gloveMat); fist.scale.set(1.05, 0.95, 1.1); fist.castShadow = true; glove.add(fist);
  const thumb = new THREE.Mesh(new THREE.SphereGeometry(0.32, 12, 10), gloveMat); thumb.position.set(side * 0.1, 0.25, 0.65); glove.add(thumb);
  const cuff = new THREE.Mesh(new THREE.CylinderGeometry(0.55, 0.6, 0.55, 16), new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.6 })); cuff.rotation.z = Math.PI / 2; cuff.position.x = side * 0.75; glove.add(cuff);
  const warn = new THREE.Mesh(new THREE.PlaneGeometry(19, 2.8), new THREE.MeshBasicMaterial({ color: new THREE.Color(2.5, 0.2, 0.1), transparent: true, opacity: 0, depthWrite: false, toneMapped: false }));
  warn.rotation.x = -Math.PI / 2; warn.position.set(-side * 10.4, 0.02, 0); g.add(warn);
  levelGroup.add(g);
  return { side, z, g, arm, spring, glove, warn, t: phase, ext: 0, hitDone: false };
}

// ───────────────────────────── game state ─────────────────────────────
let G = null, uid = 1;
const grid = Array.from({ length: GCX * GCZ }, () => []);
const dmgMult = () => 1 + 0.2 * save.up.dmg;
const rateMult = () => (1 + 0.08 * save.up.rate) * (G ? G.rateBoost : 1);

function newRun(L, state) {
  const cfg = genLevel(L);
  applyTheme(cfg.theme);
  levelGroupGateBit = 0;
  const objs = buildLevelObjects(cfg);
  for (const b of G ? G.bigs : []) scene.remove(b.lab);
  for (const c of G ? G.crates : []) { levelGroup.remove(c.m); }
  for (const m of G ? G.missiles : []) scene.remove(m.mesh);
  G = {
    L, cfg, state: state || 'play', t: 0, time: G ? G.time : 0, ev: 0, ...objs,
    zombies: [], bigs: [], soldiers: [], bullets: [], parts: [], sparks: [], crates: [], missiles: [], texts: [],
    sq: { x: 0, tx: 0, moving: 0 }, fireT: 0, weapon: WLIST[clamp(save.tier, 1, WLIST.length) - 1], wlvl: 1, rateBoost: 1, globs: [], arcs: [],
    kills: 0, total: cfg.total, spawnLeft: cfg.total, coinsEarned: 0, coinFrac: 0, peak: 0,
    combo: 0, comboT: 0, bestCombo: 0, strike: 0, shake: 0, slow: 1, slowT: 0, endT: 0, paused: false, shown: false, extraDmg: 1,
  };
  const n = 6 + save.up.army * 2;
  for (let i = 0; i < n; i++) addSoldier(0, 0, true);
  G.peak = G.soldiers.length;
  buildCrowd();
  return G;
}

// static horde "reservoir" far down the bridge
const crowdSlots = [];
(() => {
  const R = mulberry32(77);
  for (let z = -91; z > -160; z -= 1.0) for (let x = -5.2; x <= 5.2; x += 0.9) crowdSlots.push({ x: x + (R() - 0.5) * 0.5, z: z + (R() - 0.5) * 0.5, ph: R() * TAU, c: SHIRTS[(R() * SHIRTS.length) | 0], s: 0.9 + R() * 0.25 });
  crowdSlots.sort((a, b) => a.z - b.z);
  crowdSlots.length = Math.min(crowdSlots.length, MAX_CROWD);
})();
function buildCrowd() {
  const a = crowdMesh.userData.anim;
  crowdSlots.forEach((p, i) => {
    setInst(crowdMesh, i, p.x, 0, p.z, 0, rand(-0.3, 0.3), p.s * 1.3);
    p.c.toArray(crowdMesh.instanceColor.array, i * 3);
    a.setXYZW(i, p.ph, 9, 0, 0.5);
  });
  crowdMesh.instanceMatrix.needsUpdate = true; crowdMesh.instanceColor.needsUpdate = true; a.needsUpdate = true;
}
const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _e = new THREE.Euler(), _p = new THREE.Vector3(), _s = new THREE.Vector3();
function setInst(mesh, i, x, y, z, rx, ry, s, sy) {
  _p.set(x, y, z); _e.set(rx, ry, 0); _q.setFromEuler(_e); _s.set(s, sy || s, s); _m.compose(_p, _q, _s); _m.toArray(mesh.instanceMatrix.array, i * 16);
}

// ───────────────────────────── spawning ─────────────────────────────
function addSoldier(x, z, instant) {
  if (G.soldiers.length >= MAX_S) { G.extraDmg = Math.min(4, G.extraDmg + 0.01); return false; }
  G.soldiers.push({ x, z, ph: Math.random() * TAU, joining: !instant, dead: false });
  return true;
}
function spawnZombie(type, x, z) {
  const d = ZDEF[type], cfg = G.cfg;
  if (d.big) return spawnBig(type, x, z);
  if (G.zombies.length >= MAX_Z) return null;
  const hp = d.hp * cfg.hpMul * dyn();
  const e = { id: uid++, type, x: clamp(x, -LANE_X, LANE_X), z, hp, maxHp: hp, spd: d.spd * cfg.spdMul * rand(0.88, 1.12), r: d.r, ph: Math.random() * TAU, flash: 0, kb: 0, dead: false, dying: 0, s: rand(1.2, 1.4), col: type === 'runner' ? RUNNER_SHIRT : SHIRTS[(Math.random() * SHIRTS.length) | 0] };
  if (type === 'shielder') e.shield = e.shieldMax = ZDEF.shielder.shield * cfg.hpMul * dyn();
  if (type === 'spitter') { e.cd = rand(1, 2.5); e.stopZ = rand(-34, -22); }
  if (type === 'bloater') e.s = rand(1.1, 1.25);
  if (type === 'armored') e.s = rand(1.3, 1.4);
  G.zombies.push(e); return e;
}
function spawnBig(type, x, z) {
  if (G.bigs.length >= MAX_BIG) return null;
  const d = ZDEF[type], boss = type === 'boss';
  const bk = boss ? BOSSES[(Math.max(1, Math.floor(G.L / 5)) - 1) % BOSSES.length] : null;
  const hp = d.hp * G.cfg.hpMul * (boss ? (1 + G.L * 0.1) * bk.hpM : 1) * (1 + 0.05 * (G.L - 1));
  const lab = makeLabel(boss ? 4.6 : 2.6, boss ? 2.0 : 1.15);
  const b = { id: uid++, type, bk, x: clamp(x, -LANE_X + 1, LANE_X - 1), z, hp, maxHp: hp, spd: d.spd * G.cfg.spdMul, r: boss ? d.r * bk.scale / 4.6 : d.r, sc: boss ? bk.scale : d.scale, ph: Math.random() * TAU, flash: 0, dead: false, dying: 0, lab, summon: 3, smash: 0, slam: 4 };
  drawLabel(lab, hp, hp, boss ? '#ff2b6a' : '#ff3b3b', bk && bk.name);
  G.bigs.push(b);
  if (boss) { G.shake = 1; Snd.alarm(); banner(bk.name + '!', bk.desc, '#ff4a3d'); }
  return b;
}
// adaptive pressure: a bigger squad faces a tougher horde, so soldiers act as a life buffer
const dyn = () => (1 + G.soldiers.length / 40) * (1 + 0.12 * Math.min(G.L - 1, 30));
function spawnCluster(cx, members) {
  G.spawnLeft -= members.length;
  members.forEach((type, i) => { const a = i * 2.39996, r = Math.sqrt(i) * 0.62; spawnZombie(type, cx + Math.cos(a) * r, SPAWN_Z + Math.sin(a) * r * 1.4 - 1); });
}
function spawnCrate(ev) {
  const grp = new THREE.Group();
  const box = new THREE.Mesh(new THREE.BoxGeometry(1.6, 1.6, 1.6), new THREE.MeshStandardMaterial({ map: crateTex, roughness: 0.8 })); box.position.y = 0.8; box.castShadow = true; grp.add(box);
  if (!crateIcon) crateIcon = canvasTex(256, 128, g => { const gr = g.createLinearGradient(0, 0, 0, 128); gr.addColorStop(0, '#ffe066'); gr.addColorStop(1, '#ff9d00'); g.fillStyle = gr; rr(g, 6, 14, 244, 100, 22); g.fill(); g.fillStyle = '#140b26'; g.beginPath(); g.moveTo(36, 78); g.lineTo(56, 42); g.lineTo(76, 78); g.fill(); outlined(g, 'POWER', 156, 66, 50, '#fff', '#140b26', 10); });
  const icon = new THREE.Mesh(new THREE.PlaneGeometry(1.5, 0.75), new THREE.MeshBasicMaterial({ map: crateIcon, transparent: true }));
  icon.position.set(0, 0.9, 0.82); grp.add(icon);
  grp.position.set(ev.x, 0, SPAWN_Z + 4); levelGroup.add(grp);
  const hp = 22 * G.cfg.hpMul;
  const lab = makeLabel(2.2, 0.95); levelGroup.add(lab); drawLabel(lab, hp, hp, '#ffc21a');
  G.crates.push({ x: ev.x, z: SPAWN_Z + 4, hp, maxHp: hp, m: grp, lab, box, dead: false, flash: 0 });
}
let crateIcon = null;

// ───────────────────────────── effects ─────────────────────────────
function debris(x, y, z, col, n, spd, size, life, up) {
  for (let i = 0; i < n; i++) {
    if (G.parts.length >= MAX_P) return;
    const a = Math.random() * TAU, s = spd * rand(0.3, 1);
    G.parts.push({ x, y, z, vx: Math.cos(a) * s, vy: rand(0.4, 1) * (up || spd) , vz: Math.sin(a) * s, life: life * rand(0.6, 1), max: life, size: size * rand(0.6, 1.3), c: col, rx: rand(0, 6), vr: rand(-12, 12) });
  }
}
function spark(x, y, z, rgb, n, spd, life) {
  for (let i = 0; i < n; i++) {
    if (G.sparks.length >= 500) return;
    const a = Math.random() * TAU, s = spd * rand(0.3, 1);
    G.sparks.push({ x, y, z, vx: Math.cos(a) * s, vy: rand(0, 1) * spd, vz: Math.sin(a) * s, life: life * rand(0.6, 1), max: life, size: rand(0.08, 0.18), c: rgb });
  }
}
function glow(x, y, z, size, life, col) {
  const g = glowPool.find(p => p.life <= 0) || glowPool[0];
  g.life = g.max = life; g.size = size; g.s.position.set(x, y, z); g.s.visible = true; g.s.material.color.setRGB(...(col || [1.5, 1.2, 0.8]));
}
function ringFx(x, z, size, life) { const r = ringPool.find(p => p.life <= 0) || ringPool[0]; r.life = r.max = life; r.size = size; r.m.position.set(x, 0.1, z); r.m.visible = true; }
const fxLayer = $('#fx'), _v = new THREE.Vector3();
function floatText(x, y, z, text, col, size) {
  if (G.texts.length > 24 || BOT) return;
  const el = document.createElement('div'); el.className = 'ft'; el.textContent = text; el.style.color = col || '#fff'; if (size) el.style.fontSize = size + 'px';
  fxLayer.appendChild(el); G.texts.push({ el, x, y, z, life: 1, max: 1 });
}
const bannerEl = $('#banner');
function banner(text, sub, col) {
  if (BOT) return;
  bannerEl.querySelector('b').textContent = text; bannerEl.querySelector('b').style.color = col || '#fff';
  const s = bannerEl.querySelector('span'); s.textContent = sub || ''; s.style.display = sub ? '' : 'none';
  bannerEl.classList.remove('hidden', 'show'); void bannerEl.offsetWidth; bannerEl.classList.add('show');
}

function explode(x, z, r, dmg, big) {
  glow(x, 1, z, r * 3.2, 0.35, [2, 1.3, 0.6]); ringFx(x, z, r * 1.2, 0.4);
  spark(x, 0.8, z, [3, 1.6, 0.4], big ? 26 : 14, r * 4, 0.5);
  debris(x, 0.5, z, new THREE.Color('#4a4a4a'), big ? 10 : 5, r * 2, 0.25, 0.9, 6);
  G.shake = Math.max(G.shake, big ? 0.6 : 0.3); Snd.boom();
  if (!dmg) return;
  forZombiesNear(x, z, r + 0.5, e => { const d = Math.hypot(e.x - x, e.z - z); if (d < r + e.r) hitZombie(e, dmg * (1 - 0.4 * d / (r + e.r)), 'x'); });
  for (const b of G.bigs) if (!b.dead && Math.hypot(b.x - x, b.z - z) < r + b.r) hitBig(b, dmg, 'x');
  for (const c of G.crates) if (!c.dead && Math.hypot(c.x - x, c.z - z) < r + 1) hitCrate(c, dmg * 0.6);
}
function forZombiesNear(x, z, r, fn) {
  const x0 = clamp(Math.floor((x - r - GX0) / CELL), 0, GCX - 1), x1 = clamp(Math.floor((x + r - GX0) / CELL), 0, GCX - 1);
  const z0 = clamp(Math.floor((z - r - GZ0) / CELL), 0, GCZ - 1), z1 = clamp(Math.floor((z + r - GZ0) / CELL), 0, GCZ - 1);
  for (let gz = z0; gz <= z1; gz++) for (let gx = x0; gx <= x1; gx++) for (const e of grid[gz * GCX + gx]) if (!e.dead) fn(e);
}

// ───────────────────────────── combat ─────────────────────────────
const HEAVY = { x: 1, r: 1, g: 1, z: 1, t: 1, l: 1 };
function hitZombie(e, dmg, kind) {
  if (e.dead) return;
  if (e.type === 'armored' && !HEAVY[kind]) { dmg *= 0.4; if (Math.random() < 0.2) { spark(e.x, 1.1, e.z, [3, 3, 3], 1, 2, 0.1); Snd.clang(); } }
  if (e.shield > 0 && kind !== 'x' && kind !== 'g') {
    e.shield -= dmg; e.flash = 0.05; e.kb = Math.min(e.kb + 0.1, 2);
    if (Math.random() < 0.25) { spark(e.x, 0.9, e.z + 0.5, [3, 3, 2.5], 1, 2, 0.1); Snd.clang(); }
    if (e.shield <= 0) { debris(e.x, 0.8, e.z + 0.5, new THREE.Color('#7d8794'), 8, 3, 0.25, 0.9, 4); floatText(e.x, 1.8, e.z, 'SHIELD BROKEN', '#cfd6e0', 18); }
    return;
  }
  e.hp -= dmg; e.flash = 0.08; e.kb = Math.min(e.kb + (kind === 'x' ? 2.5 : kind === 'r' ? 1.2 : 0.35), 4);
  if (e.hp <= 0) killZombie(e, false);
}
function killZombie(e, silent) {
  if (e.dead) return; e.dead = true; e.dying = 0.001;
  debris(e.x, 0.6, e.z, e.col, 3, 3, 0.16, 0.7, 4);
  debris(e.x, 0.6, e.z, new THREE.Color('#7a1010'), 3, 3, 0.12, 0.6, 4);
  if (silent) return;
  if (!e.extra) G.kills++;
  reward(ZDEF[e.type].coin);
  Snd.pop();
  if (e.type === 'bloater') bloaterBoom(e, false);
}
// a bloater bursts: on contact it kills soldiers; when shot it splashes its own horde
function bloaterBoom(e, contact) {
  if (contact) { e.dead = true; e.dying = 0.001; }
  glow(e.x, 0.8, e.z, 7, 0.4, [1.2, 3, 0.5]); ringFx(e.x, e.z, 2.6, 0.45);
  debris(e.x, 0.8, e.z, new THREE.Color('#9ccc5a'), 18, 6, 0.22, 0.9, 6); spark(e.x, 0.8, e.z, [1.2, 3.2, 0.4], 14, 5, 0.5);
  Snd.splat(); G.shake = Math.max(G.shake, 0.35);
  if (contact) { let k = 0; for (const s of G.soldiers) if (!s.dead && !s.joining && k < 7 && Math.hypot(s.x - e.x, s.z - e.z) < 2.1) { s.dead = true; soldierDown(s); k++; } if (k) floatText(e.x, 1.8, e.z, `-${k}`, '#ff6b5a', 30); }
  else forZombiesNear(e.x, e.z, 2.6, o => { if (o !== e && Math.hypot(o.x - e.x, o.z - e.z) < 2.6) hitZombie(o, e.maxHp * 0.7, 'x'); });
}
function spit(e) {
  const S = G.soldiers.filter(s => !s.dead && !s.joining); if (!S.length) return;
  const t = S[(Math.random() * S.length) | 0];
  G.globs.push({ sx: e.x, sz: e.z, tx: t.x + rand(-0.4, 0.4), tz: t.z + rand(-0.4, 0.4), t: 0, dur: 1.15 }); Snd.spit();
}
function tesla(b, first) {
  const pts = [[b.x, 0.8, b.z]]; let cur = first, dmg = b.dmg; const hit = new Set();
  for (let k = 0; k <= b.chain && cur; k++) {
    hit.add(cur); pts.push([cur.x, 0.9, cur.z]);
    if (cur.sc) hitBig(cur, dmg, 't'); else hitZombie(cur, dmg, 't');
    spark(cur.x, 0.9, cur.z, [1.5, 2.5, 5], 2, 2, 0.15);
    dmg *= 0.8; let best = null, bd = 16;
    forZombiesNear(cur.x, cur.z, 4, o => { if (hit.has(o)) return; const d = (o.x - cur.x) ** 2 + (o.z - cur.z) ** 2; if (d < bd) { bd = d; best = o; } });
    cur = best;
  }
  G.arcs.push({ pts, life: 0.12 });
}
function reward(c) {
  G.coinFrac += c * (1 + 0.05 * (G.L - 1)) * (1 + 0.1 * save.up.coin);
  const whole = Math.floor(G.coinFrac); if (whole > 0) { G.coinFrac -= whole; G.coinsEarned += whole; }
  G.combo++; G.comboT = 1.4; G.comboPop = true; if (G.combo > G.bestCombo) G.bestCombo = G.combo;
  if (G.combo % 50 === 0) { const bonus = Math.round(G.combo / 5); G.coinsEarned += bonus; banner(`COMBO ${G.combo}!`, `+${bonus} coins`, '#ffd23f'); }
  G.strike = Math.min(1, G.strike + 1 / (70 - save.up.strike * 3.5));
}
function hitBig(b, dmg, kind) {
  if (b.dead) return;
  b.hp -= dmg; b.flash = 0.06;
  if (b.hp <= 0) {
    b.dead = true; b.dying = 0.001; G.kills++;
    const boss = b.type === 'boss';
    for (let i = 0; i < (boss ? 10 : 3); i++) explode(b.x + rand(-1.5, 1.5) * (boss ? 1.5 : 0.5), b.z + rand(-1, 1), boss ? 2.4 : 1.4, 0, boss);
    debris(b.x, 1.5, b.z, new THREE.Color('#d0554a'), boss ? 40 : 14, 6, 0.35, 1.0, 8);
    for (let i = 0; i < ZDEF[b.type].coin; i++) reward(1);
    if (boss) { G.slow = 0.25; G.slowT = 1.3; banner(`${b.bk.name} DOWN!`, `+${ZDEF.boss.coin} coins`, '#ffd23f'); Snd.win(); }
    else floatText(b.x, 3, b.z, 'BRUTE DOWN!', '#ffd23f', 24);
  }
}
function hitTile(t, dmg) {
  if (t.dead) return;
  t.hp -= dmg / (1 + G.soldiers.length / 10); t.pop = 1; Snd.tile();
  if (t.hp <= 0) {
    t.dead = true; t.fall = 0.001;
    const n = t.kind === 'mul' ? G.soldiers.length * (t.val - 1) : t.val;
    let added = 0; for (let i = 0; i < n; i++) if (addSoldier(t.x + rand(-0.8, 0.8), t.z + rand(-0.5, 0.5), false)) added++;
    floatText(t.x, 2, t.z, t.kind === 'mul' ? `x${t.val} SQUAD!` : `+${t.val}`, t.kind === 'mul' ? '#e7a6ff' : t.x < 0 ? '#8fc4ff' : '#ffe14d', t.kind === 'mul' ? 34 : 30);
    if (t.kind === 'mul') { banner(`SQUAD x${t.val}!`, `+${added} soldiers`, '#e7a6ff'); Snd.power(); }
    spark(t.x, 1.0, t.z, t.x < 0 ? [0.5, 1.6, 3.4] : [3.2, 2.2, 0.3], 10, 4, 0.5);
    Snd.recruit(); G.armyBump = true;
  }
}
function hitCrate(c, dmg) {
  if (c.dead) return;
  c.hp -= dmg; c.flash = 0.06; Snd.hit();
  if (c.hp <= 0) {
    c.dead = true; levelGroup.remove(c.m); levelGroup.remove(c.lab);
    debris(c.x, 0.8, c.z, new THREE.Color('#b5773a'), 22, 6, 0.3, 1.0, 7);
    glow(c.x, 1, c.z, 4, 0.3, [2, 1.6, 0.6]); Snd.crash(); Snd.power();
    if (G.wlvl < 3) { G.wlvl++; banner(`${WEAPONS[G.weapon].short} ${'\u2605'.repeat(G.wlvl)}`, G.wlvl === 3 ? 'MAX POWER! Next crate evolves it' : 'Weapon powered up', '#ffd23f'); }
    else {
      const next = WLIST[WEAPONS[G.weapon].tier];
      if (next && WEAPONS[next].tier <= (save.tier || 1) + 1) { G.weapon = next; G.wlvl = 1; banner(`EVOLVED: ${WEAPONS[next].short}!`, `Tier ${WEAPONS[next].tier} weapon`, '#7fe3ff'); ringFx(G.sq.x, 0, 5, 0.6); }
      else { G.rateBoost = Math.min(2.5, G.rateBoost * 1.15); banner('OVERCHARGE!', '+15% fire rate', '#ffd23f'); }
    }
  }
}
function hitBarrier(dmg) {
  const b = G.barrier; if (!b || b.dead) return;
  b.hp -= dmg; b.flash = 0.06; Snd.hit();
  drawLabel(b.lab, b.hp, b.maxHp, '#ffc21a');
  if (b.hp <= 0) {
    b.dead = true; levelGroup.remove(b.grp); levelGroup.remove(b.lab);
    debris(b.x, 1, b.z, new THREE.Color('#ffcc1a'), 26, 6, 0.3, 1.1, 8); explode(b.x, b.z, 1.6, 0);
    banner('VAULT OPEN!', 'Gold tiles give big squads', '#ffd23f');
  }
}

function addBullet(x, z, ang, spd, dmg, k, extra) {
  if (G.bullets.length >= MAX_B) return null;
  const b = { x, z, pz: z, vx: Math.sin(ang) * spd, vz: -Math.cos(ang) * spd, dmg, k, pierce: 0, gm: 0, life: 2.4, hits: null, dead: false, len: 1 };
  if (extra) Object.assign(b, extra);
  G.bullets.push(b); return b;
}
function fireOnce() {
  const S = G.soldiers.filter(s => !s.joining);
  if (!S.length) return 0.2;
  const s = S[(Math.random() * S.length) | 0];
  const n = S.length, lv = G.wlvl, boost = (1 + Math.max(0, n - SHOOTERS) / SHOOTERS * 0.45) * G.extraDmg;
  const dm = dmgMult() * (1 + 0.3 * (lv - 1)) * boost, x = s.x, z = s.z - 0.6;
  let per = 2.0; const c = WEAPONS[G.weapon].col, sp = 1 + 0.15 * (lv - 1);
  switch (G.weapon) {
    case 'pistol': addBullet(x, z, rand(-0.01, 0.01), 52, dm, 'b', { c, len: 0.7 }); per = 1.6 * sp; break;
    case 'rifle': addBullet(x, z, rand(-0.01, 0.01), 58, dm * 1.1, 'b', { c }); per = 2.2 * sp; break;
    case 'smg': addBullet(x, z, rand(-0.04, 0.04), 60, dm * 0.66, 'm', { c, len: 0.8 }); per = 4 * sp; break;
    case 'shotgun': for (let i = 0; i < 4 + lv - 1; i++) addBullet(x, z, rand(-0.17, 0.17), rand(46, 54), dm * 0.82, 'p', { life: 0.8, c, len: 0.6 }); per = 1.1 * sp; break;
    case 'minigun': addBullet(x + rand(-0.1, 0.1), z, rand(-0.03, 0.03), 72, dm * 0.52, 'n', { c, len: 1.3 }); per = 7 * sp; break;
    case 'laser': addBullet(x, z, 0, 85, dm * 1.9, 'l', { pierce: 2 + lv, hits: [], len: 2.6, c }); per = 1.8 * sp; break;
    case 'plasma': addBullet(x, z, 0, 42, dm * 2.4, 'z', { pierce: 1 + lv, hits: [], aoe: 1.0, c, len: 0.5, sc: 3.2 }); per = 1.4 * sp; break;
    case 'rocket': addBullet(x, z, 0, 36, dm * 3.4, 'r', { aoe: 1.7 + 0.3 * lv, c }); per = 0.7 * sp; break;
    case 'tesla': addBullet(x, z, 0, 95, dm * 2.6, 't', { chain: 3 + lv, c, len: 1.4, sc: 1.4 }); per = 1.7 * sp; break;
    case 'railgun': addBullet(x, z, 0, 140, dm * 5.6, 'g', { pierce: 40, hits: [], len: 5, c, sc: 2.2 }); per = 0.75 * sp; break;
  }
  Snd.shoot(G.weapon);
  if (Math.random() < 0.3) spark(x, 0.8, z - 0.3, WEAPONS[G.weapon].col, 1, 1, 0.08);
  return 1 / (per * Math.min(n, SHOOTERS) * rateMult());
}
function multiply(b, g) {
  const n = g.mult - 1, d = b.dmg; g.pulse = 1; Snd.gate();
  for (let k = 1; k <= n; k++) {
    if (G.bullets.length >= MAX_B) { b.dmg = d * (1 + (n - k + 1)); return; }
    const side = k % 2 ? 1 : -1, mag = Math.ceil(k / 2), a = side * mag * 0.05, ca = Math.cos(a), sa = Math.sin(a);
    G.bullets.push(Object.assign({}, b, { x: b.x + side * mag * 0.25, vx: b.vx * ca - b.vz * sa, vz: b.vx * sa + b.vz * ca, hits: b.hits ? [] : null }));
  }
}
function launchStrike() {
  if (!G || G.state !== 'play' || G.strike < 1 || G.paused) return;
  G.strike = 0; Snd.alarm(); banner('AIRSTRIKE!', null, '#ff4d6d');
  const n = 14 + save.up.strike * 2;
  const targets = G.zombies.filter(e => !e.dead).sort((a, b) => b.z - a.z);
  for (let i = 0; i < n; i++) {
    const e = G.bigs.find(b => !b.dead && i % 3 === 0) || targets[Math.floor(i * targets.length / n)];
    const tx = e ? clamp(e.x + rand(-0.5, 0.5), -8, 8) : rand(-5, 5), tz = e ? Math.min(e.z - 1, -4) : rand(-60, -8);
    const mesh = new THREE.Mesh(missileGeo, missileMat); mesh.visible = false; scene.add(mesh);
    G.missiles.push({ tx, tz, t: -i * 0.06, dur: 0.5, sx: tx + rand(-6, 6), mesh });
  }
}

// ───────────────────────────── update ─────────────────────────────
const keys = {};
function update(rdt) {
  if (!G) return;
  G.time += rdt; U.time.value = G.time;
  sea.material.normalMap.offset.set(G.time * 0.01, G.time * 0.017);
  screw.rotation.y += rdt * 2.2;
  if (G.state === 'menu' || G.paused) { updateFx(rdt); return; }
  if (G.slowT > 0) { G.slowT -= rdt; if (G.slowT <= 0) G.slow = 1; }
  const dt = rdt * G.slow, live = G.state === 'play';
  if (live) G.t += dt;

  // events
  const evs = G.cfg.ev;
  while (live && G.ev < evs.length && evs[G.ev].t <= G.t) {
    const e = evs[G.ev++];
    if (e.k === 'cluster') spawnCluster(e.x, e.m);
    else if (e.k === 'crate') spawnCrate(e);
    else if (e.k === 'boss') { G.spawnLeft--; spawnBig('boss', 0, SPAWN_Z + 2); }
    else if (e.k === 'banner') { banner(e.text, null, e.col); if (e.alarm) Snd.alarm(); }
  }

  // squad movement
  const sq = G.sq;
  if (BOT && live) botThink();
  if (keys.left) sq.tx -= 14 * dt;
  if (keys.right) sq.tx += 14 * dt;
  sq.tx = clamp(sq.tx, -EDGE_X + 1.2, EDGE_X - 1.2);
  const dx = sq.tx - sq.x; sq.x += dx * Math.min(1, dt * 10); sq.moving = Math.min(1, Math.abs(dx) * 0.8);

  // soldiers (sunflower formation)
  let si = 0;
  for (const s of G.soldiers) {
    if (s.dead) continue;
    const a = si * 2.39996, r = 0.56 * Math.sqrt(si + 0.3);
    const tx = clamp(sq.x + Math.cos(a) * r, -EDGE_X, EDGE_X), tz = Math.sin(a) * r * 0.8; si++;
    const k = Math.min(1, dt * (s.joining ? 2.5 : 8));
    if (s.joining) { const d = Math.hypot(tx - s.x, tz - s.z), sp = 14 * dt; if (d < 0.6) s.joining = false; else { s.x += (tx - s.x) / d * Math.min(sp, d); s.z += (tz - s.z) / d * Math.min(sp, d); } }
    else { s.x += (tx - s.x) * k; s.z += (tz - s.z) * k; }
  }
  G.peak = Math.max(G.peak, G.soldiers.length);
  if (live) { G.fireT -= dt; let n = 0; while (G.fireT <= 0 && n++ < 12) G.fireT += fireOnce(); }

  // zombies
  const Z = G.zombies, front = [];
  for (const e of Z) {
    if (e.dead) { e.dying += rdt; continue; }
    e.flash -= dt;
    let vz = e.spd, vx = 0;
    if (e.kb > 0) { vz -= e.kb * (e.type === 'armored' || e.shield > 0 ? 2 : 4); e.kb = Math.max(0, e.kb - dt * 12); }
    e.halt = false;
    if (e.type === 'spitter' && e.z > e.stopZ) { vz = Math.min(vz, 0); e.halt = true; if (live) { e.cd -= dt; if (e.cd <= 0) { e.cd = 2.8; spit(e); } } }
    if (e.z > -16 && !e.halt) vx = clamp(sq.x - e.x, -e.spd * 0.6, e.spd * 0.6);
    if (live || G.state === 'won') { e.x += vx * dt; e.z += vz * dt; }
    // separation
    const gx = Math.floor((e.x - GX0) / CELL), gz = Math.floor((e.z - GZ0) / CELL); let chk = 0;
    for (let yy = gz - 1; yy <= gz + 1 && chk < 16; yy++) {
      if (yy < 0 || yy >= GCZ) continue;
      for (let xx = gx - 1; xx <= gx + 1; xx++) {
        if (xx < 0 || xx >= GCX) continue;
        for (const o of grid[yy * GCX + xx]) {
          if (o === e || o.dead) continue;
          const ox = e.x - o.x, oz = e.z - o.z, rr = e.r + o.r, d2 = ox * ox + oz * oz;
          if (d2 < rr * rr && d2 > 1e-4) { const d = Math.sqrt(d2), p = (rr - d) / d * 0.4; e.x += ox * p; e.z += oz * p * 0.4; }
          if (++chk > 16) break;
        }
      }
    }
    const lim = e.z < TILE_Z0 + 1.5 ? LANE_X : EDGE_X;
    e.x = clamp(e.x, -lim, lim);
    if (live && e.z > -3) front.push(e);
  }
  // contact: zombies vs soldiers
  for (const e of front) {
    if (e.dead) continue;
    for (const s of G.soldiers) {
      if (s.dead || s.joining) continue;
      const ox = s.x - e.x, oz = s.z - e.z;
      if (ox * ox + oz * oz < (e.r + 0.3) ** 2) { if (e.type === 'bloater') { bloaterBoom(e, true); break; } s.dead = true; killZombie(e, true); soldierDown(s); break; }
    }
    if (!e.dead && e.z > 3.5) { e.dead = true; e.dying = 0.001; }
  }
  // bigs
  for (const b of G.bigs) {
    if (b.dead) { b.dying += rdt; continue; }
    b.flash -= dt;
    if (live) {
      if (b.z > -14) b.x += clamp(sq.x - b.x, -b.spd, b.spd) * dt;
      b.z += b.spd * dt;
      const lim = b.z < TILE_Z0 + 1.5 ? LANE_X - b.r * 0.4 : EDGE_X; b.x = clamp(b.x, -lim, lim);
      if (b.type === 'boss') {
        b.summon -= dt;
        if (b.summon <= 0) {
          b.summon = 3.4; const pool = b.bk.summon.filter(t => G.L >= ZDEF[t].unlock); if (!pool.length) pool.push('walker');
          for (let k = 0; k < 5 + Math.min(G.L / 5, 6); k++) { const z = spawnZombie(pool[k % pool.length], b.x + rand(-2, 2), b.z + rand(0.5, 2)); if (z) z.extra = true; }
          ringFx(b.x, b.z, 4, 0.5); Snd.alarm();
        }
        if (b.bk.slam && b.z > -20) {
          b.slam -= dt;
          if (b.slam <= 0) {
            b.slam = 4.5; ringFx(b.x, b.z + 2, 6, 0.6); glow(b.x, 0.5, b.z + 2, 10, 0.3, [2.4, 1.4, 0.6]); G.shake = 1; Snd.boom();
            let k = 0; for (const s of G.soldiers) if (!s.dead && !s.joining && k < 6 && Math.hypot(s.x - b.x, s.z - b.z) < 7) { s.dead = true; soldierDown(s); k++; }
            if (k) floatText(b.x, 3, b.z + 3, `SLAM -${k}`, '#ff6b5a', 32);
          }
        }
      }
      b.smash -= dt;
      for (const s of G.soldiers) {
        if (s.dead || s.joining) continue;
        if (Math.hypot(s.x - b.x, s.z - b.z) < b.r + 0.25) { s.dead = true; soldierDown(s); hitBig(b, 1.5 * G.cfg.hpMul * dmgMult(), 's'); if (b.smash <= 0) { b.smash = 0.4; G.shake = Math.max(G.shake, 0.35); ringFx(b.x, b.z, b.r * 1.6, 0.3); } }
      }
      if (b.z > 3) { for (const s of G.soldiers) if (!s.dead) { s.dead = true; soldierDown(s); } }
    }
    drawLabel(b.lab, b.hp, b.maxHp, b.type === 'boss' ? '#ff2b6a' : '#ff3b3b', b.bk && b.bk.name);
  }
  // grid rebuild
  for (const c of grid) c.length = 0;
  for (const e of Z) {
    if (e.dead) continue;
    const gx = Math.floor((e.x - GX0) / CELL), gz = Math.floor((e.z - GZ0) / CELL);
    if (gx >= 0 && gx < GCX && gz >= 0 && gz < GCZ) grid[gz * GCX + gx].push(e);
  }

  // gates
  for (const g of G.gates) {
    g.x += g.vx * dt;
    if (g.x - g.w / 2 < -LANE_X) { g.x = -LANE_X + g.w / 2; g.vx = Math.abs(g.vx); }
    if (g.x + g.w / 2 > LANE_X) { g.x = LANE_X - g.w / 2; g.vx = -Math.abs(g.vx); }
    g.pulse = Math.max(0, g.pulse - dt * 5);
    g.g.position.x = g.x; g.panel.material.opacity = 0.45 + g.pulse * 0.3;
  }
  // traps (spring punch)
  for (const tp of G.traps) {
    tp.t += dt; const cyc = 6.5, ph = tp.t % cyc;
    let ext = 0;
    if (ph > cyc - 1.0) { ext = -0.08 * Math.sin((ph - (cyc - 1)) * 40); tp.warn.material.opacity = 0.25 + 0.2 * Math.sin(ph * 30); tp.hitDone = false; }
    else if (ph < 0.12) { ext = ph / 0.12; tp.warn.material.opacity = 0.4; }
    else if (ph < 0.35) { ext = 1; tp.warn.material.opacity = 0.15; }
    else if (ph < 1.1) { ext = 1 - (ph - 0.35) / 0.75; tp.warn.material.opacity = 0; }
    else tp.warn.material.opacity = 0;
    tp.ext = ext;
    const reach = Math.max(0, ext) * 17.5;
    tp.spring.scale.x = -tp.side * Math.max(0.6, reach); tp.glove.position.x = -tp.side * Math.max(0.6, reach);
    if (live && ph >= 0.1 && ph < 0.35 && !tp.hitDone) {
      tp.hitDone = true; Snd.punch(); G.shake = Math.max(G.shake, 0.4);
      const gx = tp.g.position.x - tp.side * 9;
      glow(gx, 1, tp.z, 6, 0.25, [2.2, 1.0, 0.8]);
      forZombiesNear(0, tp.z, 10, e => { if (Math.abs(e.z - tp.z) < 1.7) { killZombie(e, false); e.kb = 0; debris(e.x, 0.8, e.z, e.col, 2, 6, 0.15, 0.8, 7); } });
      for (const b of G.bigs) if (!b.dead && Math.abs(b.z - tp.z) < b.r + 1.4) { hitBig(b, b.maxHp * 0.18, 'x'); b.z -= 2; }
    }
  }
  // crates
  for (const c of G.crates) {
    if (c.dead) continue;
    if (live) c.z += 4.2 * dt;
    c.flash -= dt; c.m.position.z = c.z; c.lab.position.set(c.x, 2.4, c.z);
    c.box.scale.setScalar(c.flash > 0 ? 1.06 : 1);
    drawLabel(c.lab, c.hp, c.maxHp, '#ffc21a');
    if (c.z > -2) { c.dead = true; levelGroup.remove(c.m); levelGroup.remove(c.lab); debris(c.x, 0.8, c.z, new THREE.Color('#b5773a'), 10, 4, 0.3, 0.8, 5); floatText(c.x, 2, c.z, 'MISSED', '#ccc', 22); }
  }
  G.crates = G.crates.filter(c => !c.dead);
  // tiles animation
  for (const col of [G.cols.left, G.cols.right]) for (const t of col) {
    if (t.fall > 0) { t.fall += rdt; t.m.rotation.x = -0.32 - t.fall * 4; t.m.position.y = 0.8 - t.fall * t.fall * 12; if (t.fall > 0.7) { t.m.visible = false; t.fall = -1; } }
    else if (t.pop > 0) { t.pop = Math.max(0, t.pop - rdt * 8); t.m.scale.setScalar(1 + t.pop * 0.08); }
  }
  if (G.barrier && !G.barrier.dead) { const b = G.barrier; b.gear.rotation.y += rdt * 2; b.flash -= dt; b.grp.scale.setScalar(b.flash > 0 ? 1.04 : 1); }

  // bullets
  const B = G.bullets;
  for (let i = 0; i < B.length; i++) {
    const b = B[i]; if (b.dead) continue;
    b.pz = b.z; b.x += b.vx * dt; b.z += b.vz * dt; b.life -= dt;
    if (b.z < SPAWN_Z - 6 || Math.abs(b.x) > 9.2 || b.life <= 0) { b.dead = true; continue; }
    if (b.k === 'r' && Math.random() < 0.6) debris(b.x, 0.8, b.z + 0.4, new THREE.Color('#bbbbbb'), 1, 0.4, 0.22, 0.45, 0.6);
    for (const g of G.gates) if (!(b.gm & g.bit) && b.pz > g.z && b.z <= g.z && Math.abs(b.x - g.x) < g.w / 2) { b.gm |= g.bit; multiply(b, g); }
    // crates
    for (const c of G.crates) {
      if (c.dead || b.hb === c) continue;
      if (Math.abs(b.x - c.x) < 0.9 && Math.abs(b.z - c.z) < 0.9) {
        if (b.k === 'r') { explode(b.x, b.z, b.aoe, b.dmg * 0.8); b.dead = true; } else { hitCrate(c, b.dmg); if (b.pierce > 0) { b.pierce--; b.hb = c; } else b.dead = true; }
        break;
      }
    }
    if (b.dead) continue;
    // bigs
    for (const bg of G.bigs) {
      if (bg.dead || (b.hits && b.hits.includes(bg.id))) continue;
      const ox = b.x - bg.x, oz = b.z - bg.z;
      if (ox * ox + oz * oz < bg.r * bg.r) {
        if (b.k === 'r') { explode(b.x, b.z, b.aoe, b.dmg * 0.8); hitBig(bg, b.dmg, 'r'); b.dead = true; break; }
        if (b.k === 't') { b.dead = true; tesla(b, bg); break; }
        if (b.k === 'z') plasmaSplash(b);
        hitBig(bg, b.dmg, b.k); if (Math.random() < 0.4) spark(b.x, 1.4, b.z, [3, 2, 1], 1, 2, 0.15);
        if (b.pierce > 0) { b.pierce--; b.hits.push(bg.id); } else { b.dead = true; break; }
      }
    }
    if (b.dead) continue;
    // zombies via grid
    const gx = Math.floor((b.x - GX0) / CELL), gz = Math.floor((b.z - GZ0) / CELL);
    outer:
    for (let yy = gz - 1; yy <= gz + 1; yy++) {
      if (yy < 0 || yy >= GCZ) continue;
      for (let xx = gx - 1; xx <= gx + 1; xx++) {
        if (xx < 0 || xx >= GCX) continue;
        for (const e of grid[yy * GCX + xx]) {
          if (e.dead) continue;
          const ox = b.x - e.x, oz = b.z - e.z, rr = e.r + 0.1;
          if (ox * ox + oz * oz >= rr * rr) continue;
          if (b.hits && b.hits.includes(e.id)) continue;
          if (b.k === 'r') { b.dead = true; explode(b.x, b.z, b.aoe, b.dmg * 0.8); break outer; }
          if (b.k === 't') { b.dead = true; tesla(b, e); break outer; }
          hitZombie(e, b.dmg, b.k);
          if (b.k === 'z') plasmaSplash(b);
          if (Math.random() < 0.3) spark(b.x, 0.8, b.z, [3, 2.2, 1.2], 1, 2, 0.12);
          if (b.pierce > 0) { b.pierce--; b.hits.push(e.id); } else { b.dead = true; break outer; }
        }
      }
    }
    if (b.dead) continue;
    // tile columns
    if (Math.abs(b.x + COL_X) < 1.2) {
      const t = G.cols.left.find(t => !t.dead);
      if (t && b.z <= t.z + 0.2) { if (b.k === 'r') explode(b.x, b.z, b.aoe, 0); hitTile(t, b.dmg); b.dead = true; }
    } else if (Math.abs(b.x - COL_X) < 1.2) {
      if (G.barrier && !G.barrier.dead) { if (b.z <= G.barrier.z + 0.7) { if (b.k === 'r') explode(b.x, b.z, b.aoe, 0); hitBarrier(b.dmg); b.dead = true; } }
      else { const t = G.cols.right.find(t => !t.dead); if (t && b.z <= t.z + 0.2) { if (b.k === 'r') explode(b.x, b.z, b.aoe, 0); hitTile(t, b.dmg); b.dead = true; } }
    }
  }

  // missiles
  for (const m of G.missiles) {
    m.t += dt;
    if (m.t >= m.dur && !m.done) { m.done = true; scene.remove(m.mesh); explode(m.tx, m.tz, 2.3, 7 * G.cfg.hpMul * (1 + 0.12 * save.up.strike) * (1 + 0.1 * save.up.dmg), true); }
  }
  G.missiles = G.missiles.filter(m => !m.done);
  // acid globs from spitters
  for (const g of G.globs) {
    g.t += dt;
    if (g.t >= g.dur && !g.done) {
      g.done = true; spark(g.tx, 0.3, g.tz, [1.2, 3, 0.4], 8, 3, 0.4); debris(g.tx, 0.3, g.tz, new THREE.Color('#9be04a'), 5, 2, 0.15, 0.6, 3); Snd.splat();
      if (live) { let k = 0; for (const s of G.soldiers) if (!s.dead && !s.joining && k < 2 && Math.hypot(s.x - g.tx, s.z - g.tz) < 0.9) { s.dead = true; soldierDown(s); k++; } }
    }
  }
  G.globs = G.globs.filter(g => !g.done);
  for (const a of G.arcs) a.life -= rdt;
  G.arcs = G.arcs.filter(a => a.life > 0);

  // timers
  G.comboT -= dt; if (G.comboT <= 0) G.combo = 0;
  G.shake *= Math.pow(0.01, rdt);

  // compaction
  G.zombies = Z.filter(e => !e.dead || e.dying < 0.6);
  G.bigs = G.bigs.filter(b => { if (b.dead && b.dying > 1.2) { scene.remove(b.lab); return false; } return true; });
  G.bullets = B.filter(b => !b.dead);
  G.soldiers = G.soldiers.filter(s => !s.dead);
  updateFx(rdt);

  // end conditions
  if (live) {
    if (G.soldiers.length === 0) endLevel(false);
    else if (G.ev >= evs.length && !G.zombies.some(e => !e.dead) && !G.bigs.some(b => !b.dead)) endLevel(true);
  }
  if (G.state === 'won' || G.state === 'dying') {
    G.endT += rdt;
    if (G.state === 'won' && Math.random() < 0.4) spark(rand(-6, 6), 0.5, rand(-30, -5), [[3, 2.4, 0.3], [0.5, 2, 3.4], [3, 0.6, 1.4]][rint(0, 2)], 8, 6, 1.0);
    if (G.endT > 1.7 && !G.shown) { G.shown = true; showResult(G.state === 'won'); }
  }
}
function plasmaSplash(b) {
  glow(b.x, 0.8, b.z, 2.2, 0.15, [0.4, 2.4, 1.8]);
  forZombiesNear(b.x, b.z, b.aoe, o => { if (Math.hypot(o.x - b.x, o.z - b.z) < b.aoe) hitZombie(o, b.dmg * 0.35, 'x'); });
}
function soldierDown(s) {
  debris(s.x, 0.6, s.z, SOLDIER_SHIRT, 5, 3, 0.14, 0.7, 4);
  Snd.ouch(); G.armyBump = true;
}
function updateFx(rdt) {
  for (const p of G.parts) { p.life -= rdt; p.x += p.vx * rdt; p.y += p.vy * rdt; p.z += p.vz * rdt; p.vy -= 22 * rdt; p.rx += p.vr * rdt; if (p.y < p.size / 2) { p.y = p.size / 2; p.vy *= -0.3; p.vx *= 0.7; p.vz *= 0.7; p.vr *= 0.7; } }
  G.parts = G.parts.filter(p => p.life > 0);
  for (const p of G.sparks) { p.life -= rdt; p.x += p.vx * rdt; p.y += p.vy * rdt; p.z += p.vz * rdt; p.vy -= 9 * rdt; }
  G.sparks = G.sparks.filter(p => p.life > 0);
  for (const g of glowPool) if (g.life > 0) { g.life -= rdt; const a = Math.max(0, g.life / g.max); g.s.material.opacity = a; g.s.scale.setScalar(g.size * (1.3 - a * 0.3)); if (g.life <= 0) g.s.visible = false; }
  for (const r of ringPool) if (r.life > 0) { r.life -= rdt; const a = Math.max(0, r.life / r.max); r.m.material.opacity = a; r.m.scale.setScalar(r.size * (1.6 - a)); if (r.life <= 0) r.m.visible = false; }
}

function botThink() {
  const sq = G.sq; let threat = null, tz = -1e9;
  for (const e of G.zombies) if (!e.dead && e.z > tz) { tz = e.z; threat = e; }
  for (const b of G.bigs) if (!b.dead && b.z + 4 > tz) { tz = b.z + 4; threat = b; }
  if (threat && tz > -26) sq.tx = threat.x;
  else if (G.crates.length && G.crates[0].z > -40) sq.tx = G.crates[0].x;
  else if (G.cols.left.some(t => !t.dead) && (G.t % 10 < 6 || !G.barrier || G.barrier.dead === false && false)) sq.tx = -COL_X;
  else if (G.cols.right.some(t => !t.dead)) sq.tx = COL_X;
  else if (threat) sq.tx = threat.x;
  if (G.strike >= 1 && tz > -20) launchStrike();
}

// ───────────────────────────── level end ─────────────────────────────
function endLevel(won) {
  if (G.state !== 'play') return;
  G.state = won ? 'won' : 'dying'; G.endT = 0;
  if (won) { Snd.win(); banner('VICTORY!', null, '#ffd23f'); } else { Snd.lose(); G.shake = 1; G.slow = 0.4; G.slowT = 1.2; }
  Snd.music(false); $('#strikeBtn').classList.add('hidden');
}
function showResult(won) {
  const L = G.L;
  if (won) {
    const kept = G.soldiers.length / Math.max(1, G.peak), stars = kept >= 0.7 ? 3 : kept >= 0.35 ? 2 : 1;
    const bonus = Math.round((25 + L * 10) * (1 + 0.1 * save.up.coin) * (0.6 + stars * 0.2));
    const coins = G.coinsEarned + bonus;
    save.coins += coins; save.stars[L] = Math.max(save.stars[L] || 0, stars); save.maxLevel = Math.max(save.maxLevel, L + 1); persist();
    menuLevel = L + 1;
    const nt = Math.min(WLIST.length, tierFor(L + 1)), un = $('#winUnlock');
    if (nt > (save.tier || 1)) {
      save.tier = nt; persist();
      const w = WEAPONS[WLIST[nt - 1]];
      un.innerHTML = `NEW WEAPON UNLOCKED<b>${w.name}</b><small>Tier ${nt} of ${WLIST.length}</small>`;
      un.classList.remove('hidden'); setTimeout(() => Snd.win && Snd.win(), 500);
    } else un.classList.add('hidden');
    document.querySelectorAll('#winStars i').forEach((s, i) => s.classList.toggle('on', i < stars));
    $('#wKills').textContent = G.kills; $('#wSquad').textContent = G.soldiers.length; $('#wCoins').textContent = '+' + coins;
    show('win');
  } else {
    save.coins += G.coinsEarned; persist();
    $('#loseSub').textContent = `You cleared ${Math.round(100 * Math.min(1, G.kills / Math.max(1, G.total)))}% of the horde.`;
    $('#lKills').textContent = G.kills; $('#lCombo').textContent = G.bestCombo; $('#lCoins').textContent = '+' + G.coinsEarned;
    const cheapest = UPS.filter(u => save.up[u.id] < u.max && u.id !== 'coin').sort((a, b) => upCost(a, save.up[a.id]) - upCost(b, save.up[b.id]))[0];
    $('#loseTip').textContent = cheapest && upCost(cheapest, save.up[cheapest.id]) <= save.coins
      ? `You can afford ${cheapest.name} now. Upgrade and try again!`
      : 'Shoot the +1 tiles early to build a bigger squad before the big waves.';
    show('lose');
  }
}

// ───────────────────────────── render ─────────────────────────────
function render() {
  if (!G) return;
  // camera
  const sx = G.sq.x, sh = G.shake;
  camera.position.set(sx * 0.35 + rand(-sh, sh) * 0.6, 19 + rand(-sh, sh) * 0.4, 18.5);
  camera.lookAt(sx * 0.3, 0, -20);
  sun.position.set(sx * 0.3 + 10, 32, 14); sun.target.position.set(sx * 0.3, 0, -16);
  squadRing.position.x = G.sq.x; const rs = 0.56 * Math.sqrt(G.soldiers.length + 1) + 0.8; squadRing.scale.set(rs, rs, 1);

  // zombies
  for (const m of ZMESHES) m.userData.n = 0;
  for (const e of G.zombies) {
    const m = e.type === 'shielder' && !(e.shield > 0) ? zMesh : ZMESH[e.type], i = m.userData.n;
    if (i >= m.count + 1e9 || i >= m.instanceMatrix.count) continue;
    m.userData.n++;
    let rx = 0, y = 0;
    if (e.dead) { rx = -Math.min(1.5, e.dying * 5); y = -Math.max(0, e.dying - 0.3) * 2; }
    setInst(m, i, e.x, y, e.z, rx, 0, e.s);
    e.col.toArray(m.instanceColor.array, i * 3);
    m.userData.anim.setXYZW(i, e.ph, e.dead || e.halt ? 2 : (e.type === 'runner' ? 16 : e.type === 'bloater' ? 7 : 10), e.flash > 0 ? 0.8 : 0, e.dead ? 0 : e.halt ? 0.25 : 0.85);
  }
  for (const m of ZMESHES) { m.count = m.userData.n; m.instanceMatrix.needsUpdate = true; m.instanceColor.needsUpdate = true; m.userData.anim.needsUpdate = true; }
  let n = 0;
  crowdMesh.count = Math.round(crowdSlots.length * clamp(G.spawnLeft / Math.max(1, G.total), 0, 1));
  // bigs
  const ba = bigMesh.userData.anim; n = 0;
  for (const b of G.bigs) {
    let rx = 0, y = 0;
    if (b.dead) { rx = -Math.min(1.5, b.dying * 2.5); y = -Math.max(0, b.dying - 0.6) * 3; }
    setInst(bigMesh, n, b.x, y, b.z, rx, 0, b.sc);
    (b.bk ? b.bk.shirtC : BRUTE_SHIRT).toArray(bigMesh.instanceColor.array, n * 3);
    ba.setXYZW(n, b.ph, b.dead ? 0 : 6, b.flash > 0 ? 0.6 : 0, b.dead ? 0 : 0.7);
    b.lab.position.set(b.x, b.sc * 1.25 + 0.9 + y, b.z); b.lab.visible = !b.dead;
    n++;
  }
  bigMesh.count = n; bigMesh.instanceMatrix.needsUpdate = true; bigMesh.instanceColor.needsUpdate = true; ba.needsUpdate = true;
  // soldiers
  const tier = WEAPONS[G.weapon].tier, armor = ARMOR[tier - 1], wc = WEAPONS[G.weapon].col;
  U.gun.value.setRGB(wc[0] * 0.3 + 0.15, wc[1] * 0.3 + 0.15, wc[2] * 0.3 + 0.15);
  const sa = sMesh.userData.anim; n = 0;
  for (const s of G.soldiers) {
    setInst(sMesh, n, s.x, 0, s.z, 0, Math.PI, 1.26 + tier * 0.012);
    armor.toArray(sMesh.instanceColor.array, n * 3);
    const walking = s.joining ? 1 : G.sq.moving;
    sa.setXYZW(n, s.ph, 13, 0, 0.12 + walking * 0.75);
    n++;
  }
  sMesh.count = n; sMesh.instanceMatrix.needsUpdate = true; sMesh.instanceColor.needsUpdate = true; sa.needsUpdate = true;
  // bullets
  n = 0;
  for (const b of G.bullets) {
    if (b.dead) continue;
    const c = b.c || WEAPONS.rifle.col;
    const sc = b.sc || (b.k === 'r' ? 2.6 : 1);
    _p.set(b.x, 0.8, b.z); _e.set(0, Math.atan2(-b.vx, -b.vz), 0); _q.setFromEuler(_e); _s.set(sc, sc, b.k === 'r' ? 0.7 : b.len); _m.compose(_p, _q, _s); _m.toArray(bulletMesh.instanceMatrix.array, n * 16);
    bulletMesh.instanceColor.array[n * 3] = c[0]; bulletMesh.instanceColor.array[n * 3 + 1] = c[1]; bulletMesh.instanceColor.array[n * 3 + 2] = c[2];
    n++;
  }
  bulletMesh.count = n; bulletMesh.instanceMatrix.needsUpdate = true; bulletMesh.instanceColor.needsUpdate = true;
  // acid globs
  n = 0;
  for (const g of G.globs) { const p = clamp(g.t / g.dur, 0, 1); _p.set(g.sx + (g.tx - g.sx) * p, 1 + 7 * p * (1 - p), g.sz + (g.tz - g.sz) * p); _q.identity(); _s.set(1, 1, 1); _m.compose(_p, _q, _s); _m.toArray(globMesh.instanceMatrix.array, n * 16); if (++n >= 80) break; }
  globMesh.count = n; globMesh.instanceMatrix.needsUpdate = true;
  // tesla arcs (jagged lightning)
  const ap = arcGeo.attributes.position.array; let seg = 0;
  for (const a of G.arcs) for (let k = 0; k < a.pts.length - 1; k++) {
    const [x0, y0, z0] = a.pts[k], [x1, y1, z1] = a.pts[k + 1]; let px = x0, py = y0, pz = z0;
    for (let j = 1; j <= 4 && seg < MAX_ARC; j++) {
      const t = j / 4, nx = x0 + (x1 - x0) * t + (j < 4 ? rand(-0.35, 0.35) : 0), ny = y0 + (y1 - y0) * t + (j < 4 ? rand(-0.3, 0.3) : 0), nz = z0 + (z1 - z0) * t + (j < 4 ? rand(-0.35, 0.35) : 0);
      ap.set([px, py, pz, nx, ny, nz], seg * 6); seg++; px = nx; py = ny; pz = nz;
    }
  }
  arcGeo.setDrawRange(0, seg * 2); arcGeo.attributes.position.needsUpdate = true;
  // debris
  n = 0;
  for (const p of G.parts) { const s = p.size * Math.min(1, p.life / p.max * 3); _p.set(p.x, p.y, p.z); _e.set(p.rx, p.rx * 0.7, 0); _q.setFromEuler(_e); _s.set(s, s, s); _m.compose(_p, _q, _s); _m.toArray(debrisMesh.instanceMatrix.array, n * 16); p.c.toArray(debrisMesh.instanceColor.array, n * 3); n++; }
  debrisMesh.count = n; debrisMesh.instanceMatrix.needsUpdate = true; debrisMesh.instanceColor.needsUpdate = true;
  n = 0;
  for (const p of G.sparks) { const s = p.size * (p.life / p.max); _p.set(p.x, p.y, p.z); _q.identity(); _s.set(s, s, s); _m.compose(_p, _q, _s); _m.toArray(sparkMesh.instanceMatrix.array, n * 16); sparkMesh.instanceColor.array.set(p.c, n * 3); n++; }
  sparkMesh.count = n; sparkMesh.instanceMatrix.needsUpdate = true; sparkMesh.instanceColor.needsUpdate = true;
  // missiles
  for (const m of G.missiles) {
    if (m.t < 0) { m.mesh.visible = false; continue; }
    const p = m.t / m.dur; m.mesh.visible = true;
    m.mesh.position.set(m.sx + (m.tx - m.sx) * p, 40 * (1 - p * p), m.tz);
    m.mesh.rotation.z = Math.atan2(m.tx - m.sx, -40) * 0.5;
    if (Math.random() < 0.7) spark(m.mesh.position.x, m.mesh.position.y + 0.8, m.tz, [3, 1.5, 0.3], 1, 0.5, 0.25);
  }
  // camera-projected floating texts
  camera.updateMatrixWorld();
  for (const t of G.texts) {
    t.life -= 1 / 60; t.y += 0.03;
    _v.set(t.x, t.y, t.z).project(camera);
    const x = (_v.x + 1) / 2 * W, y = (1 - _v.y) / 2 * H, a = clamp(t.life * 2, 0, 1), s = 1 + Math.max(0, t.life - 0.8) * 2;
    t.el.style.transform = `translate(${x}px,${y}px) translate(-50%,-50%) scale(${s})`; t.el.style.opacity = a;
    if (t.life <= 0) t.el.remove();
  }
  G.texts = G.texts.filter(t => t.life > 0);

  if (high) composer.render(); else renderer.render(scene, camera);
}

// ───────────────────────────── HUD / UI ─────────────────────────────
const hudCache = {};
function setTxt(id, v) { if (hudCache[id] !== v) { hudCache[id] = v; $(id).textContent = v; } }
function setW(id, v) { v = Math.round(v * 1000) / 10; if (hudCache[id] !== v) { hudCache[id] = v; $(id).style.width = v + '%'; } }
function bump(el) { el.classList.remove('bump'); void el.offsetWidth; el.classList.add('bump'); }
function updateHUD() {
  if (!G || G.state === 'menu') return;
  setTxt('#lvlName', `Level ${G.L}`);
  setW('#progFill', clamp(G.kills / Math.max(1, G.total), 0, 1));
  const coins = String(save.coins + G.coinsEarned); if (hudCache.coins !== coins) { setTxt('#coinTxt', coins); hudCache.coins = coins; }
  setTxt('#weapName', `T${WEAPONS[G.weapon].tier} ${WEAPONS[G.weapon].name}`); setTxt('#weapLvl', '★'.repeat(G.wlvl));
  const army = String(G.soldiers.length); if (hudCache.army !== army) { setTxt('#armyTxt', army); hudCache.army = army; bump($('#armyPill')); }
  const p = Math.round(G.strike * 100) / 100;
  if (hudCache.strike !== p) { hudCache.strike = p; const sb = $('#strikeBtn'); sb.style.setProperty('--p', p); sb.classList.toggle('ready', p >= 1); }
  const cb = $('#combo');
  if (G.combo >= 10 && G.state === 'play') {
    cb.classList.remove('hidden');
    if (hudCache.combo !== G.combo) { hudCache.combo = G.combo; const b = cb.querySelector('b'); b.textContent = G.combo; b.style.color = G.combo >= 100 ? '#ff4d6d' : G.combo >= 50 ? '#ffd23f' : '#fff'; cb.classList.remove('pop'); void cb.offsetWidth; cb.classList.add('pop'); }
  } else cb.classList.add('hidden');
}

const SCREENS = ['menu', 'shop', 'win', 'lose', 'pause'];
let current = 'menu', shopReturn = 'menu', menuLevel = save.maxLevel;
function show(id) {
  current = id;
  for (const s of SCREENS) $('#' + s).classList.toggle('hidden', s !== id);
  const inGame = G && G.state !== 'menu';
  $('#hud').classList.toggle('hidden', !inGame);
  $('#strikeBtn').classList.toggle('hidden', !(inGame && G.state === 'play'));
  if (!inGame) $('#combo').classList.add('hidden');
  if (id === 'menu') refreshMenu();
  if (id === 'shop') refreshShop();
  refreshSound();
}
function clearFx() { fxLayer.innerHTML = ''; if (G) G.texts = []; bannerEl.classList.add('hidden'); }
function refreshMenu() {
  menuLevel = clamp(menuLevel, 1, save.maxLevel);
  const th = THEMES[Math.floor((menuLevel - 1) / 5) % THEMES.length];
  $('#worldName').textContent = th.name + (menuLevel % 5 === 0 ? ' · Boss' : '');
  $('#lvNum').textContent = `Level ${menuLevel}`;
  const st = save.stars[menuLevel] || 0;
  $('#lvStars').innerHTML = [0, 1, 2].map(i => `<span class="${i < st ? 'on' : ''}">★</span>`).join('');
  $('#lvPrev').disabled = menuLevel <= 1; $('#lvNext').disabled = menuLevel >= save.maxLevel;
  $('#menuCoins').textContent = save.coins;
  $('#playBtn').textContent = menuLevel === save.maxLevel ? 'PLAY' : 'REPLAY';
  const tw = WEAPONS[WLIST[clamp(save.tier || 1, 1, WLIST.length) - 1]];
  $('#menuWeap').innerHTML = `<small>ARSENAL</small><b>${tw.name}</b><span>Tier ${save.tier || 1}/${WLIST.length}</span>`;
  if (!G || G.state !== 'menu' || G.L !== menuLevel) { clearFx(); newRun(menuLevel, 'menu'); }
}
function refreshShop() {
  $('#shopCoins').textContent = save.coins;
  $('#shopList').innerHTML = UPS.map(u => {
    const l = save.up[u.id], maxed = l >= u.max, cost = upCost(u, l), pipN = Math.min(u.max, 15);
    const pips = Array.from({ length: pipN }, (_, i) => `<i class="${i < Math.ceil(l * pipN / u.max) ? 'on' : ''}"></i>`).join('');
    return `<div class="up${maxed ? ' maxed' : ''}">
      <div class="ico" style="background:${u.col}">${ICONS[u.id]}</div>
      <div class="txt"><b>${u.name} <small>Lv ${l}</small></b><small>${maxed ? u.desc(l) : 'Next: ' + u.desc(l + 1)}</small><div class="lv">${pips}</div></div>
      <button class="btn" data-buy="${u.id}" ${maxed || cost > save.coins ? 'disabled' : ''}>${maxed ? 'MAX' : `<span class="coin-ico"></span>${cost}`}</button>
    </div>`;
  }).join('');
}
function refreshSound() { const s = save.sound ? 'SOUND ON' : 'SOUND OFF'; $('#sndBtn').textContent = s; $('#sndBtn2').textContent = s; }

function startLevel(L) {
  Snd.init(); Snd.click(); clearFx();
  newRun(L, 'play');
  for (const k in hudCache) delete hudCache[k];
  show(null);
  Snd.music(true);
  banner(`LEVEL ${L}`, THEMES[G.cfg.theme].name + (G.cfg.boss ? ' · Boss fight' : ''), '#fff');
  $('#hint').classList.toggle('hidden', L !== 1 || BOT);
  if (L === 1) setTimeout(() => $('#hint').classList.add('hidden'), 7000);
  const fresh = Object.keys(NEW_ENEMY).filter(t => ZDEF[t] && ZDEF[t].unlock === L);
  if (fresh.length && !BOT) {
    const run = G;
    setTimeout(() => { if (G === run && G.state === 'play') banner('NEW ENEMY: ' + fresh[0].toUpperCase(), NEW_ENEMY[fresh[0]], '#ff6b6b'); }, 2300);
  }
}
function pauseGame(p) {
  if (!G || G.state !== 'play') return;
  G.paused = p; show(p ? 'pause' : null); Snd.music(!p);
}

// ───────────────────────────── input ─────────────────────────────
function toStage(e) { const r = cv.getBoundingClientRect(); return { x: (e.clientX - r.left) / r.width * W, y: (e.clientY - r.top) / r.height * H }; }
let drag = null;
cv.addEventListener('pointerdown', e => {
  Snd.init();
  if (!G || G.state !== 'play' || G.paused) return;
  const p = toStage(e); drag = { id: e.pointerId, sx: p.x, cx: G.sq.tx };
  $('#hint').classList.add('hidden');
});
window.addEventListener('pointermove', e => {
  if (!G || G.state !== 'play' || G.paused) return;
  const p = toStage(e);
  if (drag && drag.id === e.pointerId) G.sq.tx = drag.cx + (p.x - drag.sx) * 0.042;
  else if (e.pointerType === 'mouse' && p.y > 0 && p.y < H && p.x > 0 && p.x < W) G.sq.tx = (p.x / W - 0.5) * 2 * 8.2;
});
window.addEventListener('pointerup', e => { if (drag && drag.id === e.pointerId) drag = null; });
window.addEventListener('pointercancel', () => { drag = null; });
window.addEventListener('keydown', e => {
  if (e.key === 'ArrowLeft' || e.key === 'a' || e.key === 'A') keys.left = true;
  if (e.key === 'ArrowRight' || e.key === 'd' || e.key === 'D') keys.right = true;
  if (e.key === ' ') { e.preventDefault(); launchStrike(); }
  if (e.key === 'Escape' || e.key === 'p' || e.key === 'P') { if (G && G.state === 'play') pauseGame(!G.paused); }
});
window.addEventListener('keyup', e => {
  if (e.key === 'ArrowLeft' || e.key === 'a' || e.key === 'A') keys.left = false;
  if (e.key === 'ArrowRight' || e.key === 'd' || e.key === 'D') keys.right = false;
});
document.addEventListener('visibilitychange', () => { if (document.hidden && G && G.state === 'play' && !G.paused && !BOT) pauseGame(true); });

$('#playBtn').addEventListener('click', () => startLevel(menuLevel));
$('#lvPrev').addEventListener('click', () => { Snd.init(); Snd.click(); menuLevel--; refreshMenu(); });
$('#lvNext').addEventListener('click', () => { Snd.init(); Snd.click(); menuLevel++; refreshMenu(); });
$('#shopBtn').addEventListener('click', () => { Snd.init(); Snd.click(); shopReturn = 'menu'; show('shop'); });
$('#shopClose').addEventListener('click', () => { Snd.click(); show(shopReturn); });
$('#shopList').addEventListener('click', e => {
  const btn = e.target.closest('[data-buy]'); if (!btn) return;
  const u = UPS.find(x => x.id === btn.dataset.buy), l = save.up[u.id], cost = upCost(u, l);
  if (l >= u.max || cost > save.coins) return;
  save.coins -= cost; save.up[u.id]++; persist(); Snd.init(); Snd.power(); refreshShop();
});
const toggleSound = () => { Snd.init(); Snd.setSound(!save.sound); refreshSound(); Snd.click(); };
$('#sndBtn').addEventListener('click', toggleSound);
$('#sndBtn2').addEventListener('click', toggleSound);
$('#gfxBtn').addEventListener('click', () => { Snd.click(); setQuality(!high); });
$('#nextBtn').addEventListener('click', () => startLevel(G.L + 1));
$('#retryBtn').addEventListener('click', () => startLevel(G.L));
$('#resumeBtn').addEventListener('click', () => { Snd.click(); pauseGame(false); });
$('#restartBtn').addEventListener('click', () => startLevel(G.L));
$('#pauseBtn').addEventListener('click', () => { Snd.init(); Snd.click(); pauseGame(true); });
$('#strikeBtn').addEventListener('click', () => { Snd.init(); launchStrike(); });
document.querySelectorAll('[data-go]').forEach(b => b.addEventListener('click', () => {
  Snd.click();
  const go = b.dataset.go;
  if (go === 'shop') { shopReturn = current; show('shop'); return; }
  if (go === 'menu') { Snd.music(false); if (G) { G.state = 'menu'; G.L = -1; } show('menu'); }
}));

// ───────────────────────────── main loop ─────────────────────────────
let lastT = performance.now(), slowFrames = 0;
function frame(now) {
  requestAnimationFrame(frame);
  const raw = (now - lastT) / 1000, dt = Math.min(0.05, raw); lastT = now;
  const steps = BOT ? BOT_SPEED : 1;
  for (let i = 0; i < steps; i++) update(BOT ? 1 / 60 : dt);
  render(); updateHUD();
  // adaptive quality: drop to LOW if the device struggles for ~3 seconds
  if (!BOT && high && G && G.state === 'play') { slowFrames = raw > 0.04 ? slowFrames + 1 : Math.max(0, slowFrames - 1); if (slowFrames > 90) { slowFrames = 0; setQuality(false); banner('Graphics set to LOW', 'for smoother play', '#fff'); } }
}
(async () => {
  try { await Promise.race([document.fonts.load(`64px ${FONT}`), new Promise(r => setTimeout(r, 2500))]); } catch (e) { /* fonts optional */ }
  for (const k in FACE_CACHE) delete FACE_CACHE[k];
  setQuality(high);
  show('menu');
  $('#loading').classList.add('hidden');
  requestAnimationFrame(frame);
})();

window.HB = { save, start: startLevel, get G() { return G; }, persist, step: n => { for (let i = 0; i < n; i++) update(1 / 60); } };
