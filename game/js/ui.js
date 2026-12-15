'use strict';
/* HUD (canvas, fixed 1920x1080 layout) and menus/overlays (DOM inside the same scaled stage).
 * Everything lives in one 16:9 stage that is scaled as a whole, so UI elements keep their exact
 * positions relative to each other and to the game view at any window size. */

const $ = (id) => document.getElementById(id);

const HUD = {
  heart: { x: 44, y: 34, s: 112 },
  health: { x: 150, y: 62, w: 3.6, h: 20 },      // w = pixels per stat point (360px per 100)
  fp: { x: 139, y: 84, w: 3.5, h: 20 },
  stamina: { x: 135, y: 104, w: 3.5, h: 20 },
  healRow: { x: 45, y: 976 }, fpRow: { x: 45, y: 896 }, keyIcon: { x: 51, y: 826 },
  boss: { cx: 960, barY: 965, barW: 800, barH: 30 },
  controls: { right: 1896, bottom: 1062, line: 22 },
};

class UI {
  constructor(game) {
    this.game = game;
    this.ctx = $('hud').getContext('2d');
    this.routines = new Routines();
    this.hudAlpha = 1; this.bossAlpha = 0; this.bossShown = false; this.bossName = CFG.boss.name;
    this.fill = { hp: 1, fp: 1, st: 1, boss: 1 };
    this.flash = { hp: 0, hpColor: '', fp: 0, fpColor: '', st: 0 };
    this.modal = null;             // 'prompt' | 'bonfire' | 'pause' | 'main' | null
    this.pauseOpenedFromBonfire = false;
    this.pickupQueue = []; this.pickupBusy = false;
    this.hintVisible = false; this.hintText = '';
    this.panelImg = new Image(); this.panelImg.src = Assets.url(D.files.panel);
    this.buildDom();
  }

  /* ================================================================ DOM construction */
  buildDom() {
    const f = D.files, u = Assets.url;
    $('hintKey').src = u(f.keyE);
    document.querySelectorAll('img.divider').forEach((im) => { im.src = u(f.divider); });
    $('pickupFrame').src = u(f.pickupPanel);

    const key = (name, size) => `<img class="key" src="${u(f['key' + name])}" style="width:${size}px;height:${size}px" alt="${name}">`;
    const K = { W: key('W', 44), A: key('A', 44), S: key('S', 44), D: key('D', 44), E: key('E', 44), Q: key('Q', 44),
      Space: key('Space', 76), Shift: key('Shift', 66), Esc: key('Esc', 52),
      LMB: key('MouseLeft', 46), RMB: key('MouseRight', 46), Up: key('MouseScrollUp', 46), Down: key('MouseScrollDown', 46) };
    const row = (label, keys) => `<div class="ctl-row"><span>${label}</span><span class="ctl-keys">${keys}</span></div>`;
    const plus = '<span class="ctl-plus">+</span>';
    const controls = `
      <div class="ctl-col panel" data-tint="14,24,31">
        <div class="ctl-head">MOVEMENT</div>
        ${row('Move Forward', K.D)}${row('Move Backward', K.A)}
        ${row('Sprint', K.Shift + '<span class="ctl-plus">+ D/A</span>')}
        ${row('Jump / Double Jump', K.W)}${row('Roll / Detach (ladder)', K.Space)}
        ${row('Climb Ladder', K.W)}${row('Descend Ladder', K.S)}
      </div>
      <div class="ctl-col panel" data-tint="14,24,31">
        <div class="ctl-head">COMBAT / ACTIONS</div>
        ${row('Light Attack', K.LMB)}${row('Heavy Attack', K.Shift + plus + K.LMB)}
        ${row('Special Attack (uses FP)', K.RMB)}${row('Use Healing', K.Q)}
        <div class="ctl-head ctl-gap">GAME</div>
        ${row('Open Menu', K.Esc)}${row('Interact', K.E)}
        ${row('Toggle between HP/FP Item', K.Up + '<span class="ctl-plus">/</span>' + K.Down)}
      </div>`;
    document.querySelectorAll('.controls-grid').forEach((el) => { el.innerHTML = controls; });
    $('quickRef').innerHTML = row('Jump', K.W) + row('Dodge Roll', K.Space) + row('Light Attack', K.LMB) + row('Interact', K.E);

    // decorative tiles on the title screen
    const deco = $('menuDeco');
    const tile = (name, css, size, tint) => { const el = spriteElement(name, size, size, tint); el.style.cssText += ';position:absolute;' + css; deco.appendChild(el); };
    tile('tile87', 'left:58px;bottom:48px', 208, 'rgb(138,148,160)');
    tile('tile88', 'right:58px;bottom:48px', 208, 'rgb(138,148,160)');
    tile('tile12', 'left:18px;top:120px', 120, 'rgb(120,130,142)');
    tile('tile9', 'left:112px;top:68px', 92, 'rgb(120,130,142)');
    tile('tile12', 'right:18px;top:120px', 120, 'rgb(120,130,142)');
    tile('tile0', 'right:112px;top:68px', 92, 'rgb(120,130,142)');
    ['tile12', 'tile9', 'tile0', 'tile12', 'tile9', 'tile0'].forEach((n, i) => tile(n, `left:${960 - 288 + i * 96}px;bottom:24px`, 96, 'rgb(150,160,170)'));

    // buttons
    const on = (id, fn) => $(id).addEventListener('click', fn);
    const g = this.game;
    on('mmContinue', () => g.startGame(true));
    on('mmNewGame', () => g.startGame(false));
    on('mmControls', () => this.showMainPage('controls'));
    on('mmBack', () => this.showMainPage('title'));
    on('pmContinue', () => this.closePause());
    on('pmControls', () => this.showPausePage('controls'));
    on('pmNewGame', () => { this.closeAll(); g.startGame(false); });
    on('pmQuit', () => { this.closeAll(); g.toMainMenu(); });
    on('pmBack', () => this.showPausePage('main'));
    on('bfRest', () => this.closeBonfire('rest'));
    on('bfMore', () => this.closeBonfire('more'));
    on('bfExit', () => this.closeBonfire('exit'));

    // arrow-key navigation between the buttons of the open menu
    window.addEventListener('keydown', (e) => {
      if (!this.modal) return;
      const dir = { ArrowDown: 1, ArrowRight: 1, KeyS: 1, KeyD: 1, ArrowUp: -1, ArrowLeft: -1, KeyW: -1, KeyA: -1 }[e.code];
      if (!dir) return;
      const btns = this.visibleButtons();
      if (!btns.length) return;
      const i = btns.indexOf(document.activeElement);
      btns[(i + dir + btns.length) % btns.length].focus();
      e.preventDefault();
    });
  }

  visibleButtons() {
    const root = { prompt: 'prompt', bonfire: 'bonfireMenu', pause: 'pauseMenu', main: 'mainMenu' }[this.modal];
    return root ? [...$(root).querySelectorAll('button')].filter((b) => b.offsetParent !== null && !b.disabled) : [];
  }
  focusFirst() { const b = this.visibleButtons()[0]; if (b) b.focus(); }

  /* Paint the 9-slice panel art behind every .panel inside root. */
  paintPanels(root) {
    const img = this.panelImg;
    if (!img.complete || !img.naturalWidth) { img.addEventListener('load', () => this.paintPanels(root), { once: true }); return; }
    root.querySelectorAll('.panel').forEach((el) => {
      const w = el.offsetWidth, h = el.offsetHeight;
      if (!w || !h) return;
      let cv = el.querySelector(':scope > canvas.panel-bg');
      if (!cv) { cv = document.createElement('canvas'); cv.className = 'panel-bg pixel'; el.prepend(cv); }
      if (cv.width === w && cv.height === h) return;
      cv.width = w; cv.height = h;
      // 9-slice the panel art into a mask first, then tint it (multiply) and cut it back to the mask's shape
      const mask = document.createElement('canvas'); mask.width = w; mask.height = h;
      const m = mask.getContext('2d'); m.imageSmoothingEnabled = false;
      const S = 16, T = 32, iw = img.naturalWidth, ih = img.naturalHeight;   // source slice, drawn slice
      const xs = [[0, S, 0, T], [S, iw - 2 * S, T, w - 2 * T], [iw - S, S, w - T, T]];
      const ys = [[0, S, 0, T], [S, ih - 2 * S, T, h - 2 * T], [ih - S, S, h - T, T]];
      for (const [sx, sw, dx, dw] of xs) for (const [sy, sh, dy, dh] of ys) m.drawImage(img, sx, sy, sw, sh, dx, dy, dw, dh);
      const c = cv.getContext('2d');
      c.drawImage(mask, 0, 0);
      // tint brightened so the frames read on a dark screen
      const tint = (el.dataset.tint || '11,19,26').split(',').map((v) => Math.min(255, Math.round(v * 2.4))).join(',');
      c.globalCompositeOperation = 'multiply'; c.fillStyle = `rgb(${tint})`; c.fillRect(0, 0, w, h);
      c.globalCompositeOperation = 'destination-in'; c.drawImage(mask, 0, 0);
    });
  }

  /* ================================================================ menus */
  get isPausing() { return this.modal !== null; }
  show(id) { $(id).classList.remove('hidden'); this.hideHint(); this.paintPanels($(id)); }
  hide(id) { $(id).classList.add('hidden'); }

  showMainMenu() {
    this.closeAll();
    this.modal = 'main';
    $('mmContinue').disabled = !this.game.hasSave();
    this.show('mainMenu'); this.showMainPage('title');
  }
  showMainPage(page) {
    $('mmTitlePage').classList.toggle('hidden', page !== 'title');
    $('mmControlsPage').classList.toggle('hidden', page !== 'controls');
    this.mainPage = page;
    $('mainMenu').classList.toggle('on-controls', page === 'controls');
    this.paintPanels($('mainMenu'));
    if (page === 'controls') $('mmBack').focus(); else this.focusFirst();
  }
  hideMainMenu() { this.hide('mainMenu'); if (this.modal === 'main') this.modal = null; }

  openPause() {
    if (this.modal && this.modal !== 'pause') this.closeAll();
    this.modal = 'pause';
    this.show('pauseMenu'); this.showPausePage('main');
  }
  showPausePage(page) {
    $('pmMainPage').classList.toggle('hidden', page !== 'main');
    $('pmControlsPage').classList.toggle('hidden', page !== 'controls');
    this.pausePage = page;
    this.paintPanels($('pauseMenu'));
    if (page === 'controls') $('pmBack').focus(); else $('pmContinue').focus();
  }
  closePause() { this.hide('pauseMenu'); this.modal = null; this.resumeInput(); }

  prompt(title, options, note) {
    this.modal = 'prompt';
    $('promptTitle').textContent = title;
    $('promptNote').textContent = note || ''; $('promptNote').classList.toggle('hidden', !note);
    const box = $('promptButtons'); box.innerHTML = '';
    this.promptOptions = options;
    for (const o of options) {
      const b = document.createElement('button');
      b.className = 'prompt-button'; b.textContent = o.label;
      b.addEventListener('click', () => { this.closePrompt(); if (o.fn) o.fn(); });
      box.appendChild(b);
    }
    this.show('prompt'); this.focusFirst();
  }
  closePrompt() { this.hide('prompt'); if (this.modal === 'prompt') this.modal = null; this.resumeInput(); }

  bonfireMenu(actions) {
    this.modal = 'bonfire'; this.bonfireActions = actions;
    this.show('bonfireMenu'); $('bfRest').focus();
  }
  closeBonfire(action) {
    this.hide('bonfireMenu'); this.modal = null; this.resumeInput();
    const a = this.bonfireActions; this.bonfireActions = null;
    if (action && a && a[action]) a[action]();
  }
  closeAll() {
    ['prompt', 'bonfireMenu', 'pauseMenu', 'mainMenu'].forEach((id) => this.hide(id));
    this.modal = null;
  }
  resumeInput() { this.game.player.inputBlock = 0.3; if (document.activeElement && document.activeElement.blur) document.activeElement.blur(); }

  /* Escape: step back out of whatever is open, or open the pause menu. */
  onEscape() {
    if (this.modal === 'main') { if (this.mainPage === 'controls') this.showMainPage('title'); return; }
    if (this.modal === 'prompt') { this.closePrompt(); return; }
    if (this.modal === 'bonfire') { this.closeBonfire(null); return; }
    if (this.modal === 'pause') { if (this.pausePage === 'controls') this.showPausePage('main'); else this.closePause(); return; }
    if (this.game.state === 'play') this.openPause();
  }

  /* ================================================================ timed overlays */
  *fadeEl(el, from, to, dur) {
    el.classList.remove('hidden');
    let e = 0;
    while (e < dur) { e += this.game.dt; el.style.opacity = lerp(from, to, clamp(e / dur, 0, 1)); yield; }
    el.style.opacity = to;
    if (to <= 0) el.classList.add('hidden');
  }
  /* Black screen fade, for use inside game coroutines: yield* ui.fadeTo(1, 0.4) */
  *fadeTo(v, dur) { yield* this.fadeEl($('fade'), v ? 0 : 1, v, dur); }

  /* Full screen message ("You Died", "Shadow Warrior Defeated"). onCovered runs while the screen is hidden. */
  *banner(text, cls, linger, onCovered) {
    const el = $('banner');
    $('bannerText').textContent = text; el.className = 'banner ' + cls;
    yield* this.fadeEl(el, 0, 1, 0.8);
    if (onCovered) onCovered();
    yield linger;
    yield* this.fadeEl(el, 1, 0, 0.8);
  }

  showDialogue(text, duration) {
    const el = $('dialogue'), self = this;
    el.textContent = text;
    this.routines.start((function* () {
      yield* self.fadeEl(el, 0, 1, 0.4); yield duration; yield* self.fadeEl(el, 1, 0, 0.4);
    })());
  }

  showPickup(text, sprite) {
    this.pickupQueue.push({ text, sprite });
    if (this.pickupBusy) return;
    this.pickupBusy = true;
    const self = this, el = $('pickup');
    this.routines.start((function* () {
      while (self.pickupQueue.length) {
        const item = self.pickupQueue.shift();
        $('pickupLabel').textContent = item.text;
        const icon = $('pickupIcon'); icon.innerHTML = ''; icon.appendChild(spriteElement(item.sprite, 56, 56));
        yield* self.fadeEl(el, 0, 1, 0.3); yield 2.5; yield* self.fadeEl(el, 1, 0, 0.3);
      }
      self.pickupBusy = false;
    })());
  }

  showHint(label) {
    if (this.hintVisible && this.hintText === label) return;
    this.hintVisible = true; this.hintText = label;
    $('hintText').textContent = label; $('hint').classList.remove('hidden');
  }
  hideHint() { if (!this.hintVisible) return; this.hintVisible = false; $('hint').classList.add('hidden'); }

  pulseVignette(count, duration) {
    const el = $('vignette'), self = this;
    this.routines.start((function* () {
      for (let i = 0; i < count; i++) { yield* self.fadeEl(el, 0, 0.9, duration / 2); yield* self.fadeEl(el, 0.9, 0, duration / 2); }
    })());
  }

  /* ================================================================ HUD state */
  onHealthChanged(delta) { this.flash.hp = 0.2; this.flash.hpColor = delta < 0 ? '#ff4d4d' : '#4dff4d'; }
  onFpChanged(delta) { this.flash.fp = 0.2; this.flash.fpColor = delta < 0 ? '#ff4d4d' : '#4dff4d'; }
  flashFp() { this.flash.fp = 0.25; this.flash.fpColor = '#ff4d4d'; }
  flashStamina() { this.flash.st = 0.25; }
  onBossDamaged() {}

  *tweenProp(prop, to, dur) {
    const from = this[prop]; let e = 0;
    while (e < dur) { e += this.game.dt; this[prop] = lerp(from, to, clamp(e / dur, 0, 1)); yield; }
    this[prop] = to;
  }
  fadeHud(to, dur) { this.routines.start(this.tweenProp('hudAlpha', to, dur)); if (this.bossShown) this.fadeBossHud(to, dur); }
  fadeBossHud(to, dur) { this.routines.stop(this.bossFade); this.bossFade = this.routines.start(this.tweenProp('bossAlpha', to, dur)); }
  showBossHud(name) {
    if (this.bossShown) return;
    this.bossShown = true; this.bossName = name; this.fill.boss = 1;
    this.fadeBossHud(1, 0.8);
  }
  hideBossHud() { this.routines.stop(this.bossFade); this.routines.stop(this.nameChange); this.bossShown = false; this.bossAlpha = 0; }
  changeBossName(name, total) {
    const self = this;
    this.routines.stop(this.bossFade); this.routines.stop(this.nameChange);
    this.nameChange = this.routines.start((function* () {
      yield* self.tweenProp('bossAlpha', 0, 0.15);
      self.bossName = name;
      yield Math.max(0, total - 0.3);
      yield* self.tweenProp('bossAlpha', 1, 0.15);
    })());
  }
  /* keepBanner: the "You Died" banner is still on screen while the world resets underneath it. */
  resetHud(keepBanner) {
    this.routines.stopAll();
    this.hudAlpha = 1; this.hideBossHud();
    this.pickupQueue = []; this.pickupBusy = false;
    const ids = keepBanner ? ['pickup', 'dialogue', 'vignette', 'fade'] : ['pickup', 'dialogue', 'banner', 'vignette', 'fade'];
    ids.forEach((id) => { $(id).classList.add('hidden'); $(id).style.opacity = 0; });
    this.hideHint();
    const p = this.game.player;
    this.fill.hp = p.hp / CFG.player.maxHealth; this.fill.fp = p.fp / CFG.player.maxFP; this.fill.st = p.stamina / CFG.player.maxStamina;
  }

  update(dt) {
    this.routines.update(dt);
    const p = this.game.player, P = CFG.player, b = this.game.boss, k = 1 - Math.exp(-14 * dt);
    this.fill.hp += (p.hp / P.maxHealth - this.fill.hp) * k;
    this.fill.fp += (p.fp / P.maxFP - this.fill.fp) * k;
    this.fill.st += (p.stamina / P.maxStamina - this.fill.st) * k;
    this.fill.boss += (b.hp / b.maxHp - this.fill.boss) * k;
    for (const key of ['hp', 'fp', 'st']) if (this.flash[key] > 0) this.flash[key] -= dt;
  }

  /* ================================================================ HUD drawing */
  draw() {
    const c = this.ctx, g = this.game, p = g.player, P = CFG.player;
    c.clearRect(0, 0, VIEW_W, VIEW_H);
    if (g.state !== 'play') return;
    c.imageSmoothingEnabled = false;
    const dark = { color: 'rgb(46,46,46)', mode: 'multiply', cache: true };

    if (this.hudAlpha > 0.001) {
      c.save(); c.globalAlpha = this.hudAlpha;
      // bars keep their slanted end caps at a fixed size; only the middle stretches
      const slice = (src, sx, sy, f, x, y, w, h) => {
        const cap = 6, dc = cap * h / f.h;
        if (w <= dc * 2) { c.drawImage(src, sx, sy, f.w, f.h, x, y, w, h); return; }
        c.drawImage(src, sx, sy, cap, f.h, x, y, dc, h);
        c.drawImage(src, sx + cap, sy, f.w - cap * 2, f.h, x + dc - 0.5, y, w - dc * 2 + 1, h);
        c.drawImage(src, sx + f.w - cap, sy, cap, f.h, x + w - dc, y, dc, h);
      };
      const bar = (cfg, sprite, max, fill, flash, flashColor) => {
        const w = cfg.w * max, f = Sprites[sprite];
        slice(tintedFrame(f, dark.color, dark.mode, 1, true), 0, 0, f, cfg.x, cfg.y, w, cfg.h);
        const fw = Math.max(0, w * clamp(fill, 0, 1));
        if (fw > 0.5) {
          const tint = flash > 0 ? { color: flashColor, mode: 'flash', amount: clamp(flash / 0.2, 0, 1) * 0.85 } : null;
          const src = tint ? tintedFrame(f, tint.color, tint.mode, tint.amount, false) : Assets.images[f.img];
          slice(src, tint ? 0 : f.x, tint ? 0 : f.y, f, cfg.x, cfg.y, fw, cfg.h);
        }
      };
      bar(HUD.health, 'barHealth', P.maxHealth, this.fill.hp, this.flash.hp, this.flash.hpColor);
      bar(HUD.fp, 'barFp', P.maxFP, this.fill.fp, this.flash.fp, this.flash.fpColor);
      const stFlash = p.exhausted ? 0.12 + 0.08 * Math.sin(g.time * 18) : this.flash.st;
      bar(HUD.stamina, 'barStamina', P.maxStamina, this.fill.st, stFlash, '#ff4d4d');
      drawSpriteRect(c, 'heart', HUD.heart.x, HUD.heart.y, HUD.heart.s, HUD.heart.s);

      // flasks: icon + remaining count
      c.font = '48px BoldPixels'; c.textBaseline = 'middle'; c.textAlign = 'left';
      const flaskRow = (pos, sprite, count) => {
        c.globalAlpha = this.hudAlpha * (count > 0 ? 1 : 0.45);
        drawSpriteRect(c, sprite, pos.x, pos.y, 64, 64);
        c.fillStyle = 'rgba(0,0,0,0.7)'; c.fillText('x ' + count, pos.x + 74, pos.y + 37);
        c.fillStyle = 'rgb(217,217,217)'; c.fillText('x ' + count, pos.x + 72, pos.y + 34);
        c.globalAlpha = this.hudAlpha;
      };
      flaskRow(HUD.healRow, 'healFlask', p.heals);
      if (p.maxFpFlasks > 0) {
        flaskRow(HUD.fpRow, 'fpFlask', p.fpFlasks);
        const sel = p.healSelected ? HUD.healRow : HUD.fpRow;
        drawSpriteRect(c, 'selector', 10, sel.y + 16, 25, 32);
      }
      if (g.hasKey) drawSpriteRect(c, 'key', 37, (p.maxFpFlasks > 0 ? 808 : 888), 80, 80);

      // control reference (bottom right)
      const lines = ['Move:  A / D', 'Jump:  W  (again in the air: double jump)', 'Roll / Dismount ladder:  Space', 'Sprint:  Shift', 'Climb:  W / S', 'Heal / Restore FP:  Q',
        'Light Attack:  Left Click', 'Heavy Attack:  Shift + Left Click', 'Plunge:  Right Click', 'Interact:  E', 'Menu:  Esc'];
      c.font = '20px BoldPixels'; c.textAlign = 'right'; c.textBaseline = 'alphabetic';
      lines.forEach((t, i) => {
        const y = HUD.controls.bottom - (lines.length - 1 - i) * HUD.controls.line;
        c.fillStyle = 'rgba(0,0,0,0.35)'; c.fillText(t, HUD.controls.right + 1, y + 1);
        c.fillStyle = 'rgba(255,255,255,0.42)'; c.fillText(t, HUD.controls.right, y);
      });
      c.restore();
    }

    if (this.bossAlpha > 0.001) {
      const B = HUD.boss, x = B.cx - B.barW / 2;
      c.save(); c.globalAlpha = this.bossAlpha;
      drawSpriteRect(c, 'bossBarBg', x, B.barY, B.barW, B.barH, { color: 'rgb(43,43,43)', mode: 'multiply', cache: true });
      const fw = (B.barW - 48) * clamp(this.fill.boss, 0, 1);
      if (fw > 0.5) drawSpriteRect(c, 'bossBarFill', x + 24, B.barY, fw, B.barH, { color: 'rgb(176,32,0)', mode: 'multiply', cache: true });
      drawSpriteRect(c, 'bossTop', B.cx - 200, B.barY - 53, 400, 55);
      drawSpriteRect(c, 'bossBottom', B.cx - 200, B.barY + 21, 400, 24);
      c.font = '36px BoldPixels'; c.textAlign = 'center'; c.textBaseline = 'top';
      c.fillStyle = 'rgba(0,0,0,0.8)'; c.fillText(this.bossName, B.cx + 2, B.barY + 48);
      c.fillStyle = 'rgb(200,200,200)'; c.fillText(this.bossName, B.cx, B.barY + 46);
      c.restore();
    }
  }
}
