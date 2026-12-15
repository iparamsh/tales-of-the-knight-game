'use strict';
/* Game loop, rooms, camera, checkpoints and save data. */

const SAVE_KEY = 'tales-of-the-knight-save-v1';

class Game {
  constructor() {
    this.state = 'loading';
    this.camera = new Camera(); this.camera.overridden = false;
    this.routines = new Routines();
    this.time = 0; this.dt = 0; this.realDt = 0; this.timeScale = 1;
    this.room = 'start'; this.transitioning = false; this.inputLocked = false;
    this.hasKey = false; this.respawnId = 'top';
    this.shakeTime = 0; this.shakeMag = 0;
    this.debug = false;
  }

  async init() {
    const stage = $('stage');
    const fit = () => {
      const s = Math.min(window.innerWidth / VIEW_W, window.innerHeight / VIEW_H);
      stage.style.transform = `translate(-50%, -50%) scale(${s})`;
    };
    window.addEventListener('resize', fit); fit();
    Input.init(stage);

    await Assets.load();
    try { await Promise.race([document.fonts.load('48px BoldPixels'), new Promise((r) => setTimeout(r, 3000))]); } catch (e) { /* fall back to the default font */ }
    prepareFrames();
    Level.build();
    this.ctx = $('game').getContext('2d');
    this.player = new Player(this);
    this.boss = new Boss(this);
    this.clone = new ShadowClone(this);
    this.world = new World(this);
    this.ui = new UI(this);
    $('loading').classList.add('hidden');
    this.toMainMenu();
    this.last = performance.now();
    requestAnimationFrame((t) => this.frame(t));
  }

  enemies() { return [this.boss, this.clone]; }

  /* ---------------------------------------------------------------- save data */
  hasSave() { try { return !!localStorage.getItem(SAVE_KEY); } catch (e) { return false; } }
  save() {
    const data = {
      respawn: this.respawnId, hasKey: this.hasKey, shards: this.player.maxFpFlasks,
      chests: this.world.chests.filter((c) => c.open).map((c) => c.id),
      cloneDead: this.clone.defeated, bossDead: this.boss.defeated,
      doors: this.world.doors.filter((d) => d.unlocked).map((d) => d.id),
      topDoorOpen: this.world.door('top').open,
    };
    try { localStorage.setItem(SAVE_KEY, JSON.stringify(data)); } catch (e) { /* storage unavailable: play without saving */ }
  }
  loadSave() { try { return JSON.parse(localStorage.getItem(SAVE_KEY)); } catch (e) { return null; } }

  /* ---------------------------------------------------------------- game flow */
  toMainMenu() {
    this.state = 'menu';
    this.routines.stopAll();
    this.ui.resetHud();
    this.ui.showMainMenu();
  }

  startGame(continueSave) {
    const data = continueSave ? this.loadSave() : null;
    if (!continueSave) { try { localStorage.removeItem(SAVE_KEY); } catch (e) { /* ignore */ } }
    this.routines.stopAll();
    Level.dynamic.length = 0;
    this.world = new World(this);
    this.hasKey = !!(data && data.hasKey);
    this.respawnId = (data && data.respawn) || 'top';
    this.player.maxFpFlasks = (data && data.shards) || 0;
    this.clone.defeated = !!(data && data.cloneDead);
    this.boss.defeated = !!(data && data.bossDead);
    if (data) {
      for (const c of this.world.chests) if (data.chests.includes(c.id)) c.open = true;
      for (const d of this.world.doors) if (data.doors.includes(d.id)) d.unlocked = true;
      if (data.topDoorOpen) this.world.setDoor(this.world.door('top'), true);
    }
    if (this.boss.defeated) {
      this.world.addVictoryBonfire();
      const bd = this.world.door('boss'); bd.unlocked = true; this.world.setDoor(bd, true);
    }
    this.timeScale = 1; this.transitioning = false; this.inputLocked = false;
    this.spawnPlayer(!data);
    this.ui.closeAll();
    this.ui.resetHud();
    this.state = 'play';
    this.player.inputBlock = 0.3;
  }

  /* Put the player at the current checkpoint and reset everything that resets on rest/death. */
  spawnPlayer(atStart) {
    let b = this.world.bonfire(this.respawnId);
    if (!b) { this.respawnId = 'top'; b = this.world.bonfire('top'); }
    if (atStart) this.player.reset(CFG.world.playerStart.x, CFG.world.playerStart.y);
    else this.player.reset(b.x - 1.8, b.y - 0.74);
    this.resetEncounters();
    this.setRoom(b.id === 'arena' && !atStart ? 'arena' : 'start');
  }
  resetEncounters() {
    this.boss.reset(); this.clone.reset();
    this.ui.hideBossHud();
    this.timeScale = 1; this.camera.overridden = false; this.camera.size = CFG.view.ortho;
    const bd = this.world.door('boss');
    bd.locked = false;
    this.world.setDoor(bd, this.boss.defeated);
  }
  setRoom(room) { this.room = room; this.updateCamera(0, true); }

  rest(bonfire) {
    const self = this, p = this.player, P = CFG.player;
    this.routines.start((function* () {
      self.inputLocked = true;
      yield* self.ui.fadeTo(1, 0.8);
      self.respawnId = bonfire.id;
      p.hp = P.maxHealth; p.fp = P.maxFP; p.stamina = P.maxStamina; p.exhausted = false;
      p.heals = P.maxHeals; p.fpFlasks = p.maxFpFlasks; p.healSelected = true;
      self.resetEncounters();
      self.save();
      yield 0.2;
      yield* self.ui.fadeTo(0, 0.8);
      self.inputLocked = false;
    })());
  }

  onPlayerDied() {
    const self = this;
    this.routines.start((function* () {
      yield CFG.player.deathAnimationDuration;
      yield* self.ui.banner('YOU DIED', 'died', 1.6, () => {
        self.ui.resetHud(true);
        self.transitioning = false; self.inputLocked = false;
        self.spawnPlayer(false);
      });
    })());
  }

  onCloneDefeated() { this.save(); }

  onBossDefeated() {
    const self = this, bd = this.world.door('boss');
    bd.locked = false; bd.unlocked = true; this.world.setDoor(bd, true);
    this.world.addVictoryBonfire();
    this.save();
    this.routines.start((function* () { yield* self.ui.banner('Shadow Warrior Defeated', 'victory', 3, null); })());
  }

  *roomTransition(room, spawn, after) {
    this.transitioning = true; this.inputLocked = true;
    yield* this.ui.fadeTo(1, 0.4);
    const p = this.player;
    p.x = spawn.x; p.y = spawn.y; p.vx = 0; p.vy = 0;
    this.setRoom(room);
    if (after) after();
    yield* this.ui.fadeTo(0, 0.4);
    this.transitioning = false; this.inputLocked = false;
  }
  enterArena() {
    this.routines.start(this.roomTransition('arena', CFG.world.arenaSpawn, () => {
      if (!this.boss.defeated) {                    // the door locks behind the player until the boss falls
        const bd = this.world.door('boss'); this.world.setDoor(bd, false); bd.locked = true;
      }
    }));
  }
  leaveArena() { this.routines.start(this.roomTransition('start', CFG.world.arenaExitSpawn, null)); }

  shake(duration, magnitude) { this.shakeTime = Math.max(this.shakeTime, duration); this.shakeMag = Math.max(this.shakeMag, magnitude); }

  /* ---------------------------------------------------------------- camera */
  updateCamera(dt, snap) {
    const cam = this.camera, p = this.player, r = CFG.world.rooms[this.room];
    if (this.shakeTime > 0) {
      this.shakeTime -= this.realDt;
      cam.shakeX = rand(-1, 1) * this.shakeMag; cam.shakeY = rand(-1, 1) * this.shakeMag;
      if (this.shakeTime <= 0) { cam.shakeX = cam.shakeY = 0; this.shakeMag = 0; }
    }
    if (cam.overridden && !snap) return;
    const halfH = cam.size, halfW = halfH * VIEW_W / VIEW_H;
    // min wins when the room is smaller than the view)
    const uclamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
    const tx = uclamp(p.x, r.minX + halfW, r.maxX - halfW);
    const ty = uclamp(p.cy + 2, r.minY + halfH, r.maxY - halfH);
    if (snap) { cam.x = tx; cam.y = ty; return; }
    const k = 1 - Math.exp(-5 * dt);
    cam.x += (tx - cam.x) * k; cam.y += (ty - cam.y) * k;
  }

  /* ---------------------------------------------------------------- loop */
  frame(now) {
    this.realDt = Math.min((now - this.last) / 1000, 1 / 20);
    this.last = now;
    if (Input.wasPressed('Escape')) this.ui.onEscape();
    if (Input.wasPressed('F3')) this.debug = !this.debug;
    if (this.state === 'play') {
      const paused = this.ui.isPausing;
      this.dt = paused ? 0 : this.realDt * this.timeScale;
      if (!paused) {
        if (this.debug) this.debugKeys();
        this.time += this.dt;
        this.routines.update(this.dt);
        this.player.update(this.dt);
        this.clone.update(this.dt);
        this.boss.update(this.dt);
        this.world.update(this.dt);
        this.updateCamera(this.dt, false);
        this.ui.update(this.dt);
      }
      this.render();
    }
    this.ui.draw();
    Input.endFrame();
    requestAnimationFrame((t) => this.frame(t));
  }

  render() {
    const ctx = this.ctx, cam = this.camera;
    ctx.imageSmoothingEnabled = false;
    Level.draw(ctx, cam);
    this.world.draw(ctx, cam);
    this.clone.draw(ctx, cam);
    this.boss.draw(ctx, cam);
    this.player.draw(ctx, cam);
    this.world.drawParticles(ctx, cam);
    if (this.debug) this.drawDebug(ctx, cam);
  }

  /* ---------------------------------------------------------------- debug (F3) */
  debugKeys() {
    const p = this.player, b = this.boss;
    if (Input.wasPressed('F4')) {                   // warp to the boss door with the key
      this.hasKey = true; this.setRoom('start'); p.x = -8; p.y = -6; p.vy = 0; this.updateCamera(0, true);
    }
    if (Input.wasPressed('F6') && b.hurtbox()) {    // drop the boss to just above its next threshold
      const pct = b.hp / b.maxHp, next = pct > 0.5 ? 0.52 : pct > 0.3 ? 0.32 : pct > 0.15 ? 0.17 : 0.03;
      b.hp = b.maxHp * next;
    }
    if (Input.wasPressed('F7')) { p.hp = CFG.player.maxHealth; p.heals = CFG.player.maxHeals; }
  }
  drawDebug(ctx, cam) {
    const box = (r, color) => {
      if (!r) return;
      ctx.strokeStyle = color; ctx.lineWidth = 2;
      ctx.strokeRect(cam.sx(r.x0), cam.sy(r.y1), (r.x1 - r.x0) * cam.ppu, (r.y1 - r.y0) * cam.ppu);
    };
    const p = this.player;
    box(p.bodyBox(), '#00ff66'); box(p.hurtbox(), '#ffe14d'); box(p.activeHitbox, '#ff3bd4');
    for (const e of this.enemies()) { box(e.hurtbox(), '#ffe14d'); if (e.debugTimer > 0) box(e.debugBox, '#ff3b3b'); }
    for (const d of this.world.doors) if (d.block.active) box(d.block, '#4dd2ff');
    for (const r of Level.spikes) box(r, '#ff8800');
    for (const r of Level.ladders) box(r, '#996633');
    const vis = [];
    Level.query({ x0: cam.x - 19, x1: cam.x + 19, y0: cam.y - 11, y1: cam.y + 11 }, vis);
    for (const r of vis) box(r, 'rgba(255,255,255,0.25)');
    ctx.fillStyle = '#fff'; ctx.font = '20px monospace'; ctx.textAlign = 'left'; ctx.textBaseline = 'top';
    const b = this.boss;
    ctx.fillText(`player ${p.x.toFixed(2)},${p.y.toFixed(2)} ${p.combat} g=${p.grounded}  boss ${b.state} hp=${b.hp.toFixed(0)} poise=${b.poise.toFixed(0)} beast=${b.isBeast}  [F4 warp, F6 boss hp, F7 heal]`, 500, 8);
  }
}

window.addEventListener('DOMContentLoaded', () => {
  window.game = new Game();
  window.game.init().catch((err) => {
    console.error(err);
    $('loading').textContent = 'Could not start the game: ' + err.message;
  });
});
