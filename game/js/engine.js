'use strict';
/* Small engine layer: input, assets, coroutines, animation, sprite drawing. No external libraries. */

const D = window.GAME_DATA;
const VIEW_W = CFG.view.w, VIEW_H = CFG.view.h;
const BASE_PPU = VIEW_H / (2 * CFG.view.ortho);   // screen pixels per world unit at default zoom

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const lerp = (a, b, t) => a + (b - a) * t;
const rand = (a, b) => a + Math.random() * (b - a);
const sign = (v) => (v < 0 ? -1 : 1);
const overlap = (a, b) => a.x0 < b.x1 && a.x1 > b.x0 && a.y0 < b.y1 && a.y1 > b.y0;
const rectAt = (cx, cy, w, h) => ({ x0: cx - w / 2, x1: cx + w / 2, y0: cy - h / 2, y1: cy + h / 2 });

/* ------------------------------------------------------------------ input */
const Input = {
  down: new Set(), pressed: new Set(), wheel: 0,
  init(stage) {
    const gameKeys = new Set(['Space', 'Tab', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight']);
    window.addEventListener('keydown', (e) => {
      const typingInMenu = e.target && e.target.closest && e.target.closest('button');
      if (gameKeys.has(e.code) && !(typingInMenu && e.code === 'Space')) e.preventDefault();
      if (!e.repeat) this.pressed.add(e.code);
      this.down.add(e.code);
    });
    window.addEventListener('keyup', (e) => this.down.delete(e.code));
    window.addEventListener('blur', () => this.down.clear());
    stage.addEventListener('mousedown', (e) => {
      if (e.target.closest('button')) return;          // menu clicks are not attacks
      e.preventDefault();
      this.pressed.add('Mouse' + e.button);
      this.down.add('Mouse' + e.button);
    });
    window.addEventListener('mouseup', (e) => this.down.delete('Mouse' + e.button));
    stage.addEventListener('contextmenu', (e) => e.preventDefault());
    stage.addEventListener('wheel', (e) => { this.wheel += Math.sign(e.deltaY); e.preventDefault(); }, { passive: false });
  },
  isDown(...codes) { return codes.some((c) => this.down.has(c)); },
  wasPressed(...codes) { return codes.some((c) => this.pressed.has(c)); },
  endFrame() { this.pressed.clear(); this.wheel = 0; },
};

/* ------------------------------------------------------------------ assets */
const Assets = {
  images: [],
  load() {
    const url = (p) => p.split('/').map(encodeURIComponent).join('/');
    return Promise.all(D.images.map((p, i) => new Promise((res, rej) => {
      const im = new Image();
      im.onload = () => { this.images[i] = im; res(); };
      im.onerror = () => rej(new Error('Could not load ' + p));
      im.src = url(p);
    })));
  },
  url(p) { return p.split('/').map(encodeURIComponent).join('/'); },
};

/* Frames: [img, x, y, w, h, pivotX, pivotY] -> objects with a feet anchor in pixels.
 * The knight sprites are sliced tightly, so centred pivots would make the body wobble between
 * frames. Every frame is instead anchored to the feet point of its sheet cell. */
const Clips = {};
const Sprites = {};
function prepareFrames() {
  for (const [name, c] of Object.entries(D.clips)) {
    const isPlayer = c.ppu === 32;
    const frames = c.frames.map(([img, x, y, w, h]) => {
      let ax, ay;
      if (isPlayer) {
        ax = Math.floor((x + w / 2) / 128) * 128 + 62.5 - x;
        ay = Math.round((y + h) / 64) * 64 - y;
      } else { ax = w / 2; ay = h; }
      return { img, x, y, w, h, ax, ay };
    });
    Clips[name] = { name, len: c.len, times: c.times, frames, upp: isPlayer ? CFG.player.scale / 32 : 1 / c.ppu };
  }
  for (const [name, [img, x, y, w, h]] of Object.entries(D.sprites)) Sprites[name] = { img, x, y, w, h, ax: w / 2, ay: h };
}

/* ------------------------------------------------------------------ coroutines
 * Generator based coroutines:
 *   yield;        -> continue next frame
 *   yield 0.3;    -> continue after 0.3 seconds of (scaled) game time
 *   yield* sub(); -> run a nested routine
 */
class Routines {
  constructor() { this.list = []; }
  start(gen) {
    const r = { gen, wait: 0, done: false };
    this.list.push(r);
    this._step(r);
    return r;
  }
  _step(r) {
    const res = r.gen.next();
    if (res.done) { r.done = true; return; }
    r.wait = typeof res.value === 'number' ? res.value : 0;
    r.frame = typeof res.value !== 'number';
  }
  update(dt) {
    const list = this.list.slice();
    for (const r of list) {
      if (r.done) continue;
      if (r.frame) { this._step(r); continue; }
      r.wait -= dt;
      if (r.wait <= 0) this._step(r);
    }
    this.list = this.list.filter((r) => !r.done);
  }
  stop(r) { if (r) r.done = true; }
  stopAll() { for (const r of this.list) r.done = true; this.list = []; }
}

/* ------------------------------------------------------------------ animation */
class Anim {
  constructor() { this.clip = null; this.name = ''; this.t = 0; this.speed = 1; this.loop = false; this.done = false; }
  play(name, opts = {}) {
    const { loop = false, restart = true, speed = 1 } = opts;
    if (!restart && this.name === name) { this.loop = loop; this.speed = speed; return; }
    this.clip = Clips[name]; this.name = name; this.t = opts.t || 0; this.loop = loop; this.speed = speed; this.done = false;
  }
  update(dt) {
    if (!this.clip) return;
    this.t += dt * this.speed;
    if (this.t >= this.clip.len) {
      if (this.loop) this.t %= this.clip.len;
      else { this.t = this.clip.len; this.done = true; }
    }
  }
  get frame() {
    const c = this.clip; if (!c) return null;
    let i = c.times.length - 1;
    while (i > 0 && c.times[i] > this.t + 1e-6) i--;
    return c.frames[i];
  }
}

/* ------------------------------------------------------------------ drawing */
const scratch = document.createElement('canvas');
const scratchCtx = scratch.getContext('2d');
const tintCache = new Map();

/* Returns a canvas with the frame tinted. mode 'multiply' = colour multiply, 'flash' = solid overlay. */
function tintedFrame(f, color, mode, amount, cache) {
  const key = cache ? `${f.img}:${f.x}:${f.y}:${color}:${mode}` : null;
  if (key && tintCache.has(key)) return tintCache.get(key);
  const cv = key ? document.createElement('canvas') : scratch;
  const c = key ? cv.getContext('2d') : scratchCtx;
  cv.width = f.w; cv.height = f.h;
  c.globalCompositeOperation = 'source-over'; c.globalAlpha = 1;
  c.clearRect(0, 0, f.w, f.h);
  c.drawImage(Assets.images[f.img], f.x, f.y, f.w, f.h, 0, 0, f.w, f.h);
  if (mode === 'multiply') {
    c.globalCompositeOperation = 'multiply'; c.fillStyle = color; c.fillRect(0, 0, f.w, f.h);
    c.globalCompositeOperation = 'destination-in';
    c.drawImage(Assets.images[f.img], f.x, f.y, f.w, f.h, 0, 0, f.w, f.h);
  } else {
    c.globalCompositeOperation = 'source-atop'; c.globalAlpha = amount; c.fillStyle = color; c.fillRect(0, 0, f.w, f.h);
  }
  c.globalCompositeOperation = 'source-over'; c.globalAlpha = 1;
  if (key) tintCache.set(key, cv);
  return cv;
}

class Camera {
  constructor() { this.x = 0; this.y = 0; this.size = CFG.view.ortho; this.shakeX = 0; this.shakeY = 0; }
  get ppu() { return BASE_PPU * (CFG.view.ortho / this.size); }
  sx(wx) { return (wx - this.x - this.shakeX) * this.ppu + VIEW_W / 2; }
  sy(wy) { return VIEW_H / 2 - (wy - this.y - this.shakeY) * this.ppu; }
}

/* Draw a frame with its feet anchor at world (wx, wy). upp = world units per sprite pixel. */
function drawSprite(ctx, cam, f, wx, wy, upp, facing, opts) {
  if (!f) return;
  const o = opts || {};
  const s = upp * cam.ppu * (o.scale || 1);
  const sx = Math.round(cam.sx(wx)), sy = Math.round(cam.sy(wy));
  let src = Assets.images[f.img], sxr = f.x, syr = f.y;
  if (o.tint) { src = tintedFrame(f, o.tint.color, o.tint.mode, o.tint.amount, o.tint.cache); sxr = 0; syr = 0; }
  ctx.save();
  ctx.globalAlpha = o.alpha == null ? 1 : o.alpha;
  ctx.translate(sx, sy);
  if (facing < 0) ctx.scale(-1, 1);
  ctx.drawImage(src, sxr, syr, f.w, f.h, Math.round(-f.ax * s), Math.round(-f.ay * s), Math.round(f.w * s), Math.round(f.h * s));
  ctx.restore();
}

/* Draw a named sprite stretched into a screen rectangle (used by the HUD). */
function drawSpriteRect(ctx, name, x, y, w, h, tint) {
  const f = Sprites[name];
  if (tint) {
    const cv = tintedFrame(f, tint.color, tint.mode, tint.amount, tint.cache);
    ctx.drawImage(cv, 0, 0, f.w, f.h, x, y, w, h);
  } else ctx.drawImage(Assets.images[f.img], f.x, f.y, f.w, f.h, x, y, w, h);
}

/* A small <canvas> element showing one atlas sprite, for use inside DOM menus. */
function spriteElement(name, w, h, tintColor) {
  const f = Sprites[name];
  const cv = document.createElement('canvas');
  cv.width = f.w; cv.height = f.h;
  cv.style.width = w + 'px'; cv.style.height = h + 'px';
  cv.className = 'pixel';
  const c = cv.getContext('2d');
  c.drawImage(Assets.images[f.img], f.x, f.y, f.w, f.h, 0, 0, f.w, f.h);
  if (tintColor) {
    c.globalCompositeOperation = 'multiply'; c.fillStyle = tintColor; c.fillRect(0, 0, f.w, f.h);
    c.globalCompositeOperation = 'destination-in';
    c.drawImage(Assets.images[f.img], f.x, f.y, f.w, f.h, 0, 0, f.w, f.h);
  }
  return cv;
}
