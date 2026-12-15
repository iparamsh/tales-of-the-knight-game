'use strict';
/* Doors, chests, bonfires and the interaction logic. */

class World {
  constructor(game) {
    this.game = game;
    this.particles = [];
    this.doors = CFG.world.doors.map((d) => {
      const block = { x0: d.x + d.blockOffX - d.blockW / 2, x1: d.x + d.blockOffX + d.blockW / 2, y0: d.y - 2.65, y1: d.y + 2.65, active: true };
      Level.dynamic.push(block);
      return { ...d, block, open: false, locked: false, unlocked: false };
    });
    this.chests = CFG.world.chests.map((c) => ({ ...c, open: false }));
    this.bonfires = CFG.world.bonfires.map((b) => ({ ...b, lit: true }));
    this.current = null;
  }
  door(id) { return this.doors.find((d) => d.id === id); }
  bonfire(id) { return this.bonfires.find((b) => b.id === id); }
  setDoor(d, open) { d.open = open; d.block.active = !open; }

  addVictoryBonfire() {
    if (!this.bonfire('arena')) this.bonfires.push({ ...CFG.world.victoryBonfire, lit: true });
  }

  /* ---------------------------------------------------------------- interaction */
  findInteractable() {
    const p = this.game.player, px = p.x, py = p.cy;
    let best = null, bestD = 1e9;
    const consider = (obj, type, x, y, rx, ry, label) => {
      const dx = Math.abs(px - x), dy = Math.abs(py - y);
      if (dx <= rx && dy <= ry && dx < bestD) { best = { obj, type, label }; bestD = dx; }
    };
    for (const d of this.doors) if (!d.open && !d.locked) consider(d, 'door', d.x - 0.64, d.y, 3.2, 3.2, 'to open');
    for (const c of this.chests) if (!c.open) consider(c, 'chest', c.x, c.y + 0.9, 1.6, 2.2, 'to open');
    for (const b of this.bonfires) consider(b, 'bonfire', b.x, b.y + 0.7, 1.9, 2.4, 'to rest');
    return best;
  }

  update(dt) {
    const g = this.game, p = g.player;
    this.current = (!p.dead && !g.inputLocked && !g.transitioning) ? this.findInteractable() : null;
    if (this.current && !g.boss.hurtbox()) g.ui.showHint(this.current.label); else g.ui.hideHint();
    if (this.current && Input.wasPressed('KeyE') && p.grounded && p.combat === 'none' && !p.rolling && !p.healing) {
      const { obj, type } = this.current;
      if (type === 'door') this.interactDoor(obj);
      else if (type === 'chest') this.interactChest(obj);
      else this.interactBonfire(obj);
    }

    // walking through the open boss door moves the player between the dungeon and the arena
    const bd = this.door('boss');
    if (bd.open && !g.transitioning && !p.dead) {
      if (g.room === 'start' && p.x > bd.x - 1.0) g.enterArena();
      else if (g.room === 'arena' && p.x < bd.x + 0.9) g.leaveArena();
    }

    // embers
    for (const b of this.bonfires) {
      if (Math.random() < 9 * dt) this.particles.push({ x: b.x + rand(-0.3, 0.3), y: b.y + 0.35, vx: rand(-0.25, 0.25), vy: rand(0.6, 1.5), life: rand(0.6, 1.2), max: 1.2 });
    }
    for (const pt of this.particles) { pt.x += pt.vx * dt; pt.y += pt.vy * dt; pt.life -= dt; }
    this.particles = this.particles.filter((pt) => pt.life > 0);
  }

  interactDoor(d) {
    const g = this.game, ui = g.ui, cancel = { label: 'Cancel' };
    if (d.unlocked || !d.requiresKey) { ui.prompt('Door', [{ label: 'Open', fn: () => this.openDoor(d) }, cancel]); return; }
    const correctSide = d.isBoss ? true : g.player.x < d.x;      // the shortcut door only opens from its far side
    if (!correctSide) { ui.prompt('This door is locked', [cancel]); return; }
    if (!g.hasKey) {
      ui.prompt("Requires Dungeon Master's Key", [cancel], g.clone.defeated ? 'It lies in the chest the shadow was guarding.' : 'A shadow guards it in a chest, in the hall above the spikes.');
      return;
    }
    ui.prompt('Unlock Door', [{ label: 'Unlock', fn: () => { d.unlocked = true; this.openDoor(d); } }, cancel]);
  }
  openDoor(d) { if (d.locked) return; this.setDoor(d, true); this.game.save(); }

  interactChest(c) {
    const g = this.game;
    if (c.guarded && !g.clone.defeated) { g.clone.aggro(); g.ui.prompt('Something guards this chest...', [{ label: 'Ok' }], 'Defeat the shadow to open it.'); return; }
    c.open = true;
    if (c.givesKey) { g.hasKey = true; g.ui.showPickup("1x Dungeon Master's Key", 'key'); }
    if (c.shards) {
      g.player.maxFpFlasks += c.shards; g.player.fpFlasks += c.shards;
      g.ui.showPickup(c.shards + 'x Ether Shard (restores FP)', 'etherShard');
    }
    g.save();
  }

  interactBonfire(b) {
    const g = this.game;
    g.ui.bonfireMenu({
      rest: () => g.rest(b),
      more: () => g.ui.openPause(),
      exit: () => g.toMainMenu(),
    });
  }

  /* ---------------------------------------------------------------- drawing */
  draw(ctx, cam) {
    const t = this.game.time;
    for (const d of this.doors) {
      const f = Sprites[d.open ? 'doorOpen' : 'doorClosed'];
      const x = cam.sx(d.x - 1.6), y = cam.sy(d.y + 2.65);
      ctx.drawImage(Assets.images[f.img], f.x, f.y, f.w, f.h, Math.round(x), Math.round(y), Math.round(3.2 * cam.ppu), Math.round(5.3 * cam.ppu));
    }
    for (const c of this.chests) {
      const f = Sprites[c.open ? 'chestOpen' : 'chestClosed'];
      ctx.drawImage(Assets.images[f.img], f.x, f.y, f.w, f.h, Math.round(cam.sx(c.x - 0.5)), Math.round(cam.sy(c.y + 0.5)), Math.round(cam.ppu), Math.round(cam.ppu));
    }
    for (const b of this.bonfires) {
      const f = Sprites.bonfire, w = 1.25 * cam.ppu, h = 1.5 * cam.ppu;
      const gx = cam.sx(b.x), gy = cam.sy(b.y), r = (3.4 + 0.25 * Math.sin(t * 9) + 0.15 * Math.sin(t * 23)) * cam.ppu;
      const grd = ctx.createRadialGradient(gx, gy, 0, gx, gy, r);
      grd.addColorStop(0, 'rgba(255,150,50,0.28)'); grd.addColorStop(0.4, 'rgba(255,110,30,0.10)'); grd.addColorStop(1, 'rgba(255,90,20,0)');
      ctx.save(); ctx.globalCompositeOperation = 'lighter'; ctx.fillStyle = grd; ctx.fillRect(gx - r, gy - r, r * 2, r * 2); ctx.restore();
      ctx.drawImage(Assets.images[f.img], f.x, f.y, f.w, f.h, Math.round(gx - w / 2), Math.round(cam.sy(b.y + 0.75)), Math.round(w), Math.round(h));
    }
  }
  drawParticles(ctx, cam) {
    for (const pt of this.particles) {
      const k = clamp(pt.life / pt.max, 0, 1), s = Math.max(2, 0.1 * cam.ppu);
      ctx.fillStyle = `rgba(255,${Math.round(150 + 105 * k)},${Math.round(40 + 160 * k * k)},${k})`;
      ctx.fillRect(Math.round(cam.sx(pt.x) - s / 2), Math.round(cam.sy(pt.y) - s / 2), s, s);
    }
  }
}
