'use strict';
/* Tilemap rendering and collision. */

const Level = {
  canvas: null, x0: 0, y1: 0, grid: new Map(), dynamic: [], spikes: [], ladders: [],

  build() {
    const L = D.layers;
    let minX = 1e9, maxX = -1e9, minY = 1e9, maxY = -1e9;
    for (const arr of Object.values(L)) {
      for (let i = 0; i < arr.length; i += 5) {
        if (arr[i] < minX) minX = arr[i]; if (arr[i] > maxX) maxX = arr[i];
        if (arr[i + 1] < minY) minY = arr[i + 1]; if (arr[i + 1] > maxY) maxY = arr[i + 1];
      }
    }
    this.x0 = minX; this.y1 = maxY + 1;
    const cv = document.createElement('canvas');
    cv.width = (maxX - minX + 1) * 16; cv.height = (maxY - minY + 1) * 16;
    const c = cv.getContext('2d');
    c.imageSmoothingEnabled = false;
    c.fillStyle = 'rgb(49,77,121)';              // camera clear colour
    c.fillRect(0, 0, cv.width, cv.height);
    const ts = Assets.images[D.tileset];
    const order = [['Background', 0.82], ['Spikes', 1], ['Ladders', 1], ['Ground/Walls', 1], ['Foreground', 1]];
    for (const [name, alpha] of order) {
      const arr = L[name];
      c.globalAlpha = alpha;
      for (let i = 0; i < arr.length; i += 5) {
        const px = (arr[i] - minX) * 16, py = (maxY - arr[i + 1]) * 16, r = arr[i + 4];
        if (r) {
          c.save(); c.translate(px + 8, py + 8); c.rotate(-r * Math.PI / 2);
          c.drawImage(ts, arr[i + 2] * 16, arr[i + 3] * 16, 16, 16, -8, -8, 16, 16);
          c.restore();
        } else c.drawImage(ts, arr[i + 2] * 16, arr[i + 3] * 16, 16, 16, px, py, 16, 16);
      }
    }
    c.globalAlpha = 1;
    // extra wooden platforms, drawn with the same plank tile the level already uses for its ledges
    const extra = [];
    for (const [px0, py, n] of CFG.world.extraPlatforms) {
      for (let i = 0; i < n; i++) {
        c.drawImage(ts, 7 * 16, 9 * 16, 16, 16, (px0 + i - minX) * 16, (maxY - py) * 16, 16, 16);
      }
      extra.push({ x0: px0, y0: py + 0.375, x1: px0 + n, y1: py + 1 });
    }
    this.canvas = cv;

    const toRects = (a) => { const out = []; for (let i = 0; i < a.length; i += 4) out.push({ x0: a[i], y0: a[i + 1], x1: a[i + 2], y1: a[i + 3] }); return out; };
    this.grid.clear();
    for (const r of extra) {                       // one rectangle per cell, like the tile colliders
      for (let x = r.x0; x < r.x1; x++) {
        const key = x + ',' + Math.floor(r.y0);
        if (!this.grid.has(key)) this.grid.set(key, []);
        this.grid.get(key).push({ x0: x, y0: r.y0, x1: x + 1, y1: r.y1 });
      }
    }
    for (const r of toRects(D.solids)) {
      const key = Math.floor((r.x0 + r.x1) / 2) + ',' + Math.floor((r.y0 + r.y1) / 2);
      if (!this.grid.has(key)) this.grid.set(key, []);
      this.grid.get(key).push(r);
    }
    this.spikes = toRects(D.spikes);
    this.ladders = toRects(D.ladders);
  },

  draw(ctx, cam) {
    const ppu = cam.ppu, s = ppu / 16;
    // visible world rectangle -> source pixels
    const wx0 = cam.x + cam.shakeX - VIEW_W / 2 / ppu, wy1 = cam.y + cam.shakeY + VIEW_H / 2 / ppu;
    const srcX = (wx0 - this.x0) * 16, srcY = (this.y1 - wy1) * 16;
    ctx.imageSmoothingEnabled = false;
    ctx.fillStyle = 'rgb(49,77,121)';
    ctx.fillRect(0, 0, VIEW_W, VIEW_H);
    ctx.drawImage(this.canvas, srcX, srcY, VIEW_W / s, VIEW_H / s, 0, 0, VIEW_W, VIEW_H);
  },

  /* All solid rectangles touching the given box. */
  query(box, out) {
    out.length = 0;
    const cx0 = Math.floor(box.x0), cx1 = Math.floor(box.x1), cy0 = Math.floor(box.y0), cy1 = Math.floor(box.y1);
    for (let cx = cx0; cx <= cx1; cx++) for (let cy = cy0; cy <= cy1; cy++) {
      const cell = this.grid.get(cx + ',' + cy);
      if (cell) for (const r of cell) if (overlap(box, r)) out.push(r);
    }
    for (const r of this.dynamic) if (r.active && overlap(box, r)) out.push(r);
    return out;
  },

  /* Move an entity (x = centre, y = feet, hw = half width, h = height) with axis separated collision. */
  move(ent, dx, dy) {
    const res = { hitX: false, ground: false, ceiling: false };
    const steps = Math.max(1, Math.ceil(Math.max(Math.abs(dx), Math.abs(dy)) / 0.4));
    const sx = dx / steps, sy = dy / steps, hits = [];
    const EPS = 0.001;
    for (let i = 0; i < steps; i++) {
      if (sx) {
        ent.x += sx;
        this.query({ x0: ent.x - ent.hw, x1: ent.x + ent.hw, y0: ent.y + EPS, y1: ent.y + ent.h - EPS }, hits);
        if (hits.length && ent.step) {
          // walk up small bumps (bone piles, plank lips) instead of stopping dead in front of them
          let top = -Infinity; for (const r of hits) top = Math.max(top, r.y1);
          if (top - ent.y <= ent.step) {
            const above = [];
            this.query({ x0: ent.x - ent.hw, x1: ent.x + ent.hw, y0: top + EPS, y1: top + ent.h - EPS }, above);
            if (!above.length) { ent.y = top; hits.length = 0; }
          }
        }
        for (const r of hits) {
          // only resolve shallow contacts, so a body that somehow starts inside a wall is never launched through it
          if (sx > 0) { if (ent.x + ent.hw - r.x0 <= sx + 0.05) { ent.x = Math.min(ent.x, r.x0 - ent.hw); res.hitX = true; } }
          else if (r.x1 - (ent.x - ent.hw) <= -sx + 0.05) { ent.x = Math.max(ent.x, r.x1 + ent.hw); res.hitX = true; }
        }
      }
      if (sy) {
        ent.y += sy;
        this.query({ x0: ent.x - ent.hw + EPS, x1: ent.x + ent.hw - EPS, y0: ent.y, y1: ent.y + ent.h }, hits);
        for (const r of hits) {
          if (sy < 0) { if (r.y1 - ent.y <= -sy + 0.05) { ent.y = Math.max(ent.y, r.y1); res.ground = true; } }
          else if (ent.y + ent.h - r.y0 <= sy + 0.05) { ent.y = Math.min(ent.y, r.y0 - ent.h); res.ceiling = true; }
        }
      }
    }
    return res;
  },

  touches(list, box) { for (const r of list) if (overlap(box, r)) return true; return false; },
};
