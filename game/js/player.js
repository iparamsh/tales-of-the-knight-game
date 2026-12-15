'use strict';
/* The knight: movement, stamina, healing and the three attacks. */

class Player {
  constructor(game) {
    this.game = game;
    const P = CFG.player;
    this.hw = P.width / 2; this.h = P.height;
    this.routines = new Routines();
    this.anim = new Anim();
    this.maxFpFlasks = 0;
    this.reset(CFG.world.playerStart.x, CFG.world.playerStart.y);
  }

  reset(x, y) {
    const P = CFG.player;
    this.routines.stopAll();
    this.x = x; this.y = y; this.vx = 0; this.vy = 0; this.facing = 1;
    this.grounded = false; this.jumpsRemaining = 0;
    this.hp = P.maxHealth; this.fp = P.maxFP; this.stamina = P.maxStamina;
    this.heals = P.maxHeals; this.fpFlasks = this.maxFpFlasks; this.healSelected = true;
    this.regenDelayTimer = 0; this.exhausted = false; this.exhaustionTimer = 0;
    this.rolling = false; this.invincible = false; this.healing = false; this.dead = false;
    this.onLadder = false; this.plunging = false;
    this.combat = 'none'; this.comboQueued = false; this.cooldown = 0; this.attackRoutine = null;
    this.inputBlock = 0; this.hurtFlash = 0; this.healFlash = 0; this.airTime = 0;
    this.activeHitbox = null;
    this.anim.play('Idle', { loop: true });
  }

  get cx() { return this.x; }
  get cy() { return this.y + this.h / 2; }
  bodyBox() { return { x0: this.x - this.hw, x1: this.x + this.hw, y0: this.y, y1: this.y + this.h }; }
  hurtbox() { return rectAt(this.x, this.cy, CFG.player.hurtW, CFG.player.hurtH); }
  hitboxRect(name) {
    const b = CFG.player.hitboxes[name].box;
    return rectAt(this.x + b[0] * this.facing, this.cy + b[1], b[2], b[3]);
  }

  /* ------------------------------------------------------------ stamina */
  consumeStamina(amount) {
    if (this.exhausted) return false;
    this.stamina = Math.max(this.stamina - amount, 0);
    this.regenDelayTimer = CFG.player.regenDelay;
    if (this.stamina <= 0) { this.exhausted = true; this.exhaustionTimer = CFG.player.exhaustionDuration; return false; }
    return true;
  }
  trySpend(cost) {
    if (this.exhausted || this.stamina < cost) { this.game.ui.flashStamina(); return false; }
    this.consumeStamina(cost);   // spending the last of the bar still performs the action, then exhausts
    return true;
  }
  updateStamina(dt, sprinting) {
    const P = CFG.player;
    if (this.exhausted) { this.exhaustionTimer -= dt; if (this.exhaustionTimer <= 0) this.exhausted = false; }
    if (sprinting && !this.exhausted) this.consumeStamina(P.sprintDrainRate * dt);
    if (this.exhausted || this.stamina >= P.maxStamina) return;
    if (this.regenDelayTimer > 0) { this.regenDelayTimer -= dt; return; }
    this.stamina = Math.min(this.stamina + P.regenRate * dt, P.maxStamina);
  }

  /* ------------------------------------------------------------ damage */
  damage(amount, opts) {
    if (this.dead || amount <= 0) return false;
    if (this.invincible) return false;
    this.hp = Math.max(0, this.hp - amount);
    this.regenDelayTimer = CFG.player.regenDelay;
    if (!(opts && opts.silent)) { this.hurtFlash = 0.25; this.game.shake(0.15, 0.12); }
    this.game.ui.onHealthChanged(-amount);
    if (this.hp <= 0) this.die();
    return true;
  }
  die() {
    if (this.dead) return;
    this.dead = true;
    this.routines.stopAll();
    this.rolling = false; this.invincible = false; this.healing = false; this.plunging = false;
    this.combat = 'none'; this.comboQueued = false; this.cooldown = 0; this.onLadder = false; this.activeHitbox = null;
    this.vx = 0;
    this.anim.play('Death');
    this.game.onPlayerDied();
  }

  /* ------------------------------------------------------------ update */
  update(dt) {
    const P = CFG.player, g = this.game;
    this.routines.update(dt);
    this.anim.update(dt);
    if (this.cooldown > 0) this.cooldown -= dt;
    if (this.inputBlock > 0) this.inputBlock -= g.realDt;
    if (this.hurtFlash > 0) this.hurtFlash -= dt;
    if (this.healFlash > 0) this.healFlash -= dt;

    const canAct = !this.dead && !g.inputLocked;
    const move = canAct ? (Input.isDown('KeyD', 'ArrowRight') ? 1 : 0) - (Input.isDown('KeyA', 'ArrowLeft') ? 1 : 0) : 0;
    const climb = canAct ? (Input.isDown('KeyW', 'ArrowUp') ? 1 : 0) - (Input.isDown('KeyS', 'ArrowDown') ? 1 : 0) : 0;
    const shift = Input.isDown('ShiftLeft', 'ShiftRight');
    const heavyNow = this.combat === 'heavy1';
    let sprinting = false;

    if (canAct) {
      if (Input.wheel !== 0 || Input.wasPressed('KeyR')) { if (this.fpFlasks > 0 || !this.healSelected) this.healSelected = !this.healSelected; }

      // ladders
      const ladderBox = { x0: this.x - 0.6, x1: this.x + 0.6, y0: this.y + 0.1, y1: this.y + this.h - 0.1 };
      const touchingLadder = Level.touches(Level.ladders, ladderBox);
      const busy = this.rolling || this.healing || this.combat !== 'none';
      if (!this.onLadder && touchingLadder && climb !== 0 && !busy) {
        // do not grab the ladder when pressing down while standing on the floor below it
        if (!(climb < 0 && this.grounded && !Level.touches(Level.ladders, { x0: ladderBox.x0, x1: ladderBox.x1, y0: this.y - 0.6, y1: this.y - 0.1 }))) {
          this.onLadder = true; this.vx = 0; this.vy = 0;
        }
      }
      if (this.onLadder && !touchingLadder) { this.onLadder = false; if (climb > 0) this.vy = 9; this.jumpsRemaining = 1; }

      if (this.onLadder) {
        this.vx = move * 3.5; this.vy = climb * P.climbSpeed;      // A/D steps off the side of the ladder
        if (move) this.facing = move;
        if (Input.wasPressed('Space')) {            // detach: hop off in the held direction
          this.onLadder = false; this.jumpsRemaining = 1;
          this.vy = P.jumpForce * 0.6; this.vx = move * P.moveSpeed;
          if (move) this.facing = move;
        }
      } else {
        // horizontal movement
        if (!this.rolling) {
          if (heavyNow || this.healing) this.vx = 0;
          else {
            sprinting = shift && !this.exhausted && move !== 0;
            this.vx = move * (sprinting ? P.sprintSpeed : P.moveSpeed);
            if (move) this.facing = move;
          }
        }
        // jump (W). On a ladder tile W climbs instead.
        if (Input.wasPressed('KeyW', 'ArrowUp') && !this.rolling && !this.healing && !(touchingLadder && !busy) && this.jumpsRemaining > 0) {
          this.jumpsRemaining--; this.vy = P.jumpForce; this.grounded = false;
          if (this.combat === 'none') this.anim.play('Jump');
        }
        // roll
        if (Input.wasPressed('Space') && !this.healing && !this.rolling && this.combat !== 'plunge' && this.trySpend(P.rollCost)) {
          this.cancelAttack();
          this.routines.start(this.rollRoutine(move !== 0 ? move : this.facing));
        }
        // heal / restore FP
        if (Input.wasPressed('KeyQ') && !this.rolling && !this.healing && this.combat === 'none') this.useFlask();
        // attacks
        if (this.inputBlock <= 0) {
          if (Input.wasPressed('Mouse0', 'KeyJ')) { if (shift || Input.wasPressed('KeyK')) this.onHeavyAttack(); else this.onLightAttack(); }
          else if (Input.wasPressed('KeyK')) this.onHeavyAttack();
          if (Input.wasPressed('Mouse2', 'KeyL')) this.onPlunge();
        }
      }
    } else if (!this.rolling) this.vx = 0;

    this.updateStamina(dt, sprinting);

    // physics
    if (!this.onLadder) this.vy = Math.max(this.vy - CFG.gravity * P.gravityScale * dt, -45);
    this.step = this.grounded && !this.onLadder ? 0.45 : 0;
    const res = Level.move(this, this.vx * dt, this.vy * dt);
    if (res.ground) { this.grounded = true; this.vy = 0; this.jumpsRemaining = P.maxJumps; this.airTime = 0; if (this.onLadder && climb < 0) this.onLadder = false; }
    else { this.airTime += dt; if (this.airTime > 0.08) this.grounded = false; }
    if (res.ceiling && this.vy > 0) this.vy = 0;

    // hazards
    if (!this.dead) {
      const hb = this.hurtbox(); hb.y0 += 0.05;
      if (Level.touches(Level.spikes, hb)) this.damage(CFG.world.spikeDamagePerSecond * dt, { silent: this.hurtFlash > 0 });
      if (this.y < -30) this.damage(9999);
    }

    this.updateAnimation(move, sprinting, climb);
  }

  updateAnimation(move, sprinting, climb) {
    if (this.dead || this.rolling || this.healing || this.combat !== 'none') return;
    if (this.onLadder) { this.anim.play('LadderClimb', { loop: true, restart: false, speed: climb !== 0 ? 1 : 0 }); return; }
    if (!this.grounded) {
      if (this.anim.name !== 'Jump') this.anim.play('Jump', { t: 0.5 });
      return;
    }
    if (move !== 0) this.anim.play('Run', { loop: true, restart: false, speed: sprinting ? 1.6 : 1.15 });
    else this.anim.play('Idle', { loop: true, restart: false });
  }

  /* ------------------------------------------------------------ roll / heal */
  *rollRoutine(dir) {
    const P = CFG.player;
    this.rolling = true; this.invincible = true; this.facing = dir;
    this.anim.play('Roll', { loop: true, speed: 1.4 });
    let elapsed = 0;
    while (elapsed < P.rollDuration) { this.vx = dir * P.rollSpeed; elapsed += this.game.dt; yield; }
    this.vx = 0; this.rolling = false; this.invincible = false;
  }

  useFlask() {
    const P = CFG.player;
    if (this.healSelected) {
      if (this.heals <= 0 || this.hp >= P.maxHealth) return;
      this.heals--;
      this.routines.start(this.flaskRoutine(P.healApplyDelay, () => {
        this.hp = Math.min(P.maxHealth, this.hp + P.healAmount);
        this.healFlash = 0.35; this.game.ui.onHealthChanged(+1);
      }));
    } else {
      if (this.fpFlasks <= 0 || this.fp >= P.maxFP) return;
      this.fpFlasks--;
      this.routines.start(this.flaskRoutine(P.fpApplyDelay, () => {
        this.fp = Math.min(P.maxFP, this.fp + P.fpRestoreAmount);
        this.game.ui.onFpChanged(+1);
        if (this.fpFlasks <= 0) this.healSelected = true;
      }));
    }
  }
  *flaskRoutine(delay, apply) {
    this.healing = true; this.vx = 0;
    this.anim.play('Heal');
    yield delay;
    apply();
    yield Math.max(0, CFG.player.healDuration - delay);
    this.healing = false;
  }

  /* ------------------------------------------------------------ attacks */
  cancelAttack() {
    if (this.combat === 'none') return;
    this.routines.stop(this.attackRoutine);
    this.combat = 'none'; this.comboQueued = false; this.cooldown = 0; this.plunging = false; this.activeHitbox = null;
  }
  enterCooldown(d) { this.combat = 'none'; this.comboQueued = false; this.cooldown = d; this.activeHitbox = null; }

  onLightAttack() {
    if (this.onLadder || this.rolling || this.healing) return;
    if (this.combat === 'light1' || this.combat === 'light2' || this.combat === 'light3') { this.comboQueued = true; return; }
    if (this.combat !== 'none' || this.cooldown > 0) return;
    if (!this.trySpend(CFG.player.lightAttackCost)) return;
    this.attackRoutine = this.routines.start(this.lightAttack(1));
  }
  onHeavyAttack() {
    if (this.onLadder || this.rolling || this.healing) return;
    if (this.combat !== 'none' || this.cooldown > 0) return;
    if (!this.trySpend(CFG.player.heavyAttackCost)) return;
    this.attackRoutine = this.routines.start(this.heavyAttack());
  }
  onPlunge() {
    const P = CFG.player;
    if (this.onLadder || this.rolling || this.healing) return;
    if (this.combat !== 'none' || this.cooldown > 0) return;
    if (this.fp < P.plungeAttackFPCost) { this.game.ui.flashFp(); return; }
    if (!this.trySpend(P.plungeAttackCost)) return;
    this.fp -= P.plungeAttackFPCost; this.game.ui.onFpChanged(-1);
    this.attackRoutine = this.routines.start(this.plungeAttack());
  }

  checkHit(name) {
    const hb = CFG.player.hitboxes[name], rect = this.hitboxRect(name);
    this.activeHitbox = rect;
    for (const e of this.game.enemies()) {
      const hurt = e.hurtbox();
      if (hurt && overlap(rect, hurt)) { e.takeDamage(hb.damage, CFG.player.poiseDamage); return true; }
    }
    return false;
  }
  /* Active or recovery window. Returns early when the next combo hit has been queued. */
  *window(duration, hitbox, breakOnCombo) {
    let elapsed = 0, hasHit = false;
    while (elapsed < duration) {
      if (hitbox && !hasHit) hasHit = this.checkHit(hitbox);
      if (breakOnCombo && this.comboQueued) break;
      elapsed += this.game.dt; yield;
    }
    this.activeHitbox = null;
  }

  *lightAttack(n) {
    const P = CFG.player;
    // [startup, active, recovery] per combo step, from PlayerCombat
    const T = { 1: [0.3, 0.2, 0.1], 2: [0.1, 0.2, 0.1], 3: [0.1, 0.3, 0.1], 4: [0.2, 0.3, 0.1] }[n];
    this.combat = 'light' + n; this.comboQueued = false;
    this.anim.play('LightAttack' + n);
    yield T[0];
    yield* this.window(T[1], 'light' + n, n < 4);
    if (n < 4) {
      yield* this.window(T[2], null, true);
      if (this.comboQueued && this.trySpend(P.lightAttackCost)) {
        this.comboQueued = false;
        this.attackRoutine = this.routines.start(this.lightAttack(n + 1));
        return;
      }
      this.enterCooldown(P.lightShortCooldown);
    } else {
      yield T[2];
      this.enterCooldown(P.lightFullComboCooldown);
    }
  }

  *heavyAttack() {
    this.combat = 'heavy1'; this.comboQueued = false;
    this.anim.play('HeavyAttack1');
    yield* this.window(0.25, 'heavy1a', false);     // first swing
    yield 0.25;
    yield* this.window(0.25, 'heavy1b', false);     // follow-up hit
    yield 0.125;
    this.enterCooldown(CFG.player.heavyCooldown);
  }

  *plungeAttack() {
    const P = CFG.player;
    this.combat = 'plunge'; this.plunging = true;
    this.vx = 0; this.vy = P.plungeLaunchForce; this.grounded = false; this.jumpsRemaining = 0;
    this.anim.play('Jump');
    yield P.plungeRiseTime;
    this.vy = -P.plungeSlamForce;
    this.anim.play('PlungeAttack1');
    yield 0.286;
    this.game.shake(0.15, 0.1);
    yield* this.window(0.429, 'plunge', false);
    yield 0.286;
    this.plunging = false;
    this.enterCooldown(P.plungeCooldown);
  }

  /* ------------------------------------------------------------ draw */
  draw(ctx, cam) {
    let tint = null;
    if (this.hurtFlash > 0) tint = { color: '#ff3b3b', mode: 'flash', amount: clamp(this.hurtFlash / 0.25, 0, 1) * 0.75 };
    else if (this.healFlash > 0) tint = { color: '#7dff8a', mode: 'flash', amount: clamp(this.healFlash / 0.35, 0, 1) * 0.6 };
    else if (this.exhausted) tint = { color: '#5a6b7a', mode: 'flash', amount: 0.35 };
    const alpha = this.rolling ? 0.8 : 1;
    drawSprite(ctx, cam, this.anim.frame, this.x, this.y, this.anim.clip.upp, this.facing, { tint, alpha });
  }
}
