'use strict';
/* Shadow Warrior Malec (two forms) and the Shadow Clone. */

class Enemy {
  constructor(game, x, y) {
    this.game = game; this.x = x; this.y = y; this.facing = 1;
    this.routines = new Routines(); this.anim = new Anim();
    this.visible = false; this.alpha = 1; this.hitFlash = 0; this.debugBox = null; this.debugTimer = 0;
  }
  get player() { return this.game.player; }
  get originY() { return this.y + CFG.boss.centerY; }
  distanceToPlayer() { return Math.hypot(this.x - this.player.x, this.originY - this.player.cy); }
  dirToPlayer() { return this.player.x > this.x ? 1 : -1; }
  facePlayer() { this.facing = this.dirToPlayer(); }
  box(name) {
    const b = CFG.boss.hitboxes[name];
    return rectAt(this.x + b[0] * this.facing, this.originY + b[1], b[2], b[3]);
  }
  bodyHurtbox() {
    const b = CFG.boss.hurtbox;
    return rectAt(this.x + b[0] * this.facing, this.originY + b[1], b[2], b[3]);
  }
  /* One frame of an active hitbox. Returns true when the player was hit. */
  checkHitPlayer(name, damage) {
    const rect = this.box(name);
    this.debugBox = rect; this.debugTimer = 0.05;
    if (!overlap(rect, this.player.hurtbox())) return false;
    return this.player.damage(damage);
  }
  /* Active window that can hit once. */
  *hitWindow(duration, name, damage) {
    let elapsed = 0, hasHit = false;
    while (elapsed < duration) {
      if (!hasHit) hasHit = this.checkHitPlayer(name, damage);
      elapsed += this.game.dt; yield;
    }
  }
  /* Active window that can hit several times with a gap between hits. */
  *multiHitWindow(duration, name, damage, maxHits, gap) {
    let elapsed = 0, hits = 0, timer = 0;
    while (elapsed < duration) {
      timer -= this.game.dt;
      if (timer <= 0 && hits < maxHits) {
        if (this.checkHitPlayer(name, damage)) { hits++; timer = gap; } else timer = 0.02;
      }
      elapsed += this.game.dt; yield;
    }
  }
  baseUpdate(dt) {
    this.routines.update(dt);
    this.anim.update(dt);
    if (this.hitFlash > 0) this.hitFlash -= dt;
    if (this.debugTimer > 0) this.debugTimer -= dt;
  }
  drawBody(ctx, cam, baseTint) {
    if (!this.visible || this.alpha <= 0 || !this.anim.clip) return;
    drawSprite(ctx, cam, this.anim.frame, this.x, this.y, this.anim.clip.upp, this.facing, { alpha: this.alpha, tint: baseTint });
    if (this.hitFlash > 0) {
      drawSprite(ctx, cam, this.anim.frame, this.x, this.y, this.anim.clip.upp, this.facing,
        { alpha: this.alpha * clamp(this.hitFlash / 0.12, 0, 1) * 0.8, tint: { color: '#ffffff', mode: 'flash', amount: 1 } });
    }
  }
}

/* ====================================================================== BOSS */
class Boss extends Enemy {
  constructor(game) {
    super(game, CFG.world.bossStart.x, CFG.world.bossStart.y);
    this.maxHp = CFG.boss.maxHealth;
    this.defeated = false;
    this.shadow = null;                       // the shadow clone left behind by the phase-two dash
    this.reset();
  }

  reset() {
    const B = CFG.boss;
    this.routines.stopAll();
    this.x = CFG.world.bossStart.x; this.y = CFG.world.bossStart.y; this.facing = -1;
    this.hp = this.maxHp;
    this.state = this.defeated ? 'Dead' : 'Dormant';
    this.isBeast = false; this.isTransitioning = false;
    this.phaseTwoUnlocked = false; this.phase30 = false; this.phase15 = false; this.isPhaseTwo = false;
    this.moveCounter = 0; this.isDashing = false;
    this.cd = {}; for (const k of Object.keys(B.cooldown)) this.cd[k] = 0;
    this.evaluationTimer = rand(B.minEvaluationTime, B.maxEvaluationTime);
    this.poise = B.maxPoise; this.poiseRegenDelayTimer = 0;
    this.visible = false; this.alpha = 1; this.shadow = null; this.walkRoutine = null;
    this.aoeActive = false;
    this.anim.play('Boss_Idle', { loop: true });
  }

  get name() { return this.isBeast ? CFG.boss.nameBeast : CFG.boss.name; }
  hurtbox() {
    if (!this.visible || this.state === 'Dead' || this.state === 'Dormant') return null;
    return this.bodyHurtbox();
  }
  clampX() { this.x = clamp(this.x, CFG.boss.arenaMinX, CFG.boss.arenaMaxX); }

  update(dt) {
    const B = CFG.boss;
    this.baseUpdate(dt);
    if (this.shadow) this.shadow.anim.update(dt);
    if (this.state === 'Dormant') {
      if (this.game.room === 'arena' && !this.game.transitioning && Math.abs(this.x - this.player.x) <= B.aggroRange) this.routines.start(this.entrance());
      return;
    }
    if (this.state === 'Dead' || this.state === 'Staggered' || this.state === 'Attacking' || this.state === 'Entering') return;
    if (this.isTransitioning) return;

    this.facePlayer();
    for (const k in this.cd) if (this.cd[k] > 0) this.cd[k] -= dt;
    if (this.poiseRegenDelayTimer > 0) this.poiseRegenDelayTimer -= dt;
    else if (this.poise < B.maxPoise) this.poise = Math.min(B.maxPoise, this.poise + B.poiseRegenRate * dt);
    if (this.checkPhaseTransitions()) return;

    if (this.state === 'Idle') {
      this.playIdle();
      if (this.evaluationTimer > 0) this.evaluationTimer -= dt; else this.evaluateBehavior();
    }
    if (this.state === 'Walking') this.x += this.dirToPlayer() * B.walkSpeed * dt;
    else if (this.state === 'Sprinting') this.x += this.dirToPlayer() * B.sprintSpeed * dt;
    else if (this.state === 'Backstepping') this.x -= this.dirToPlayer() * B.backstepSpeed * dt;
    this.clampX();
  }

  playIdle() { this.anim.play(this.isBeast ? 'Beast_Idle' : 'Boss_Idle', { loop: true, restart: false }); }
  toIdle(randomDelay) {
    this.state = 'Idle';
    this.evaluationTimer = randomDelay ? rand(CFG.boss.minEvaluationTime, CFG.boss.maxEvaluationTime) : 0;
    this.playIdle();
  }

  checkPhaseTransitions() {
    const pct = this.hp / this.maxHp;
    if (!this.phaseTwoUnlocked && pct <= 0.5) {                       // 50%: first transformation
      this.phaseTwoUnlocked = true; this.isPhaseTwo = true;
      this.routines.start(this.phaseTransition()); return true;
    }
    if (this.phaseTwoUnlocked && this.isBeast && !this.phase30 && pct <= 0.3) {   // 30%: forced back to human
      this.phase30 = true; this.routines.start(this.switchToHuman()); return true;
    }
    if (this.phaseTwoUnlocked && !this.isBeast && this.phase30 && !this.phase15 && pct <= 0.15) {  // 15%: beast again
      this.phase15 = true; this.routines.start(this.switchToBeast()); return true;
    }
    return false;
  }

  /* -------------------------------------------------------- evaluation */
  evaluateBehavior() {
    const B = CFG.boss;
    const distance = this.distanceToPlayer();
    if (this.phase15 && this.moveCounter >= B.movesBeforeFormSwitch) {   // free form switching below 15%
      this.moveCounter = 0;
      if (Math.random() < 0.5) { this.routines.start(this.isBeast ? this.switchToHuman() : this.switchToBeast()); return; }
    }
    const band = distance > B.extremeRange ? 'Extreme' : distance > B.farRange ? 'Far' : distance > B.midRange ? 'Mid' : 'Close';
    this['evaluate' + (this.isBeast ? 'Beast' : 'Human') + band]();
  }
  attack(gen) { this.state = 'Attacking'; this.moveCounter++; this.routines.start(gen); }
  wait() { this.toIdle(true); }

  evaluateHumanExtreme() { if (Math.random() < 0.85) this.startMove('Sprinting'); else this.startMove('Walking'); }
  evaluateHumanFar() {
    const roll = Math.random();
    if (roll < 0.60) this.startMove('Walking');
    else if (roll < 0.75) this.wait();
    else if (roll < 0.88 && this.cd.dash <= 0) this.attack(this.dashAttack(this.isPhaseTwo));
    else if (this.cd.teleport <= 0 && Math.random() < 0.4) this.attack(this.teleportAttack());
    else this.startMove('Walking');
  }
  evaluateHumanMid() {
    const roll = Math.random();
    if (roll < 0.45) this.startMove('Walking');
    else if (roll < 0.60) { if (Math.random() < 0.2) this.routines.start(this.backstep()); else this.wait(); }
    else if (roll < 0.78 && this.cd.dash <= 0) this.attack(this.dashAttack(this.isPhaseTwo));
    else if (this.cd.teleport <= 0 && Math.random() < 0.4) this.attack(this.teleportAttack());
    else this.startMove('Walking');
  }
  /* The sword and claw hitboxes start in front of the boss, so a player standing inside him would be
   * safe from them. When that happens he answers with an attack that covers his own position, or steps back. */
  playerIsHugging() { return Math.abs(this.player.x - this.x) < 1.3; }

  evaluateHumanClose() {
    const roll = Math.random(), cd = this.cd;
    if (this.playerIsHugging() && roll < 0.8) {
      if (cd.jump <= 0) this.attack(this.jumpAttack());
      else if (cd.roll <= 0) this.attack(this.rollAttack());
      else this.routines.start(this.backstep());
      return;
    }
    if (roll < 0.55) {
      const combo = Math.random();
      if (this.isPhaseTwo) {                                           // the four-hit combo only exists after the transformation
        if (combo < 0.2 && cd.attack1 <= 0) this.attack(this.attack1());
        else if (combo < 0.6 && cd.attack2 <= 0) this.attack(this.attack2());
        else if (cd.attack3 <= 0) this.attack(this.attack3());
        else if (cd.attack1 <= 0) this.attack(this.attack1());
        else this.wait();
      } else {
        if (combo < 0.5 && cd.attack1 <= 0) this.attack(this.attack1());
        else if (cd.attack2 <= 0) this.attack(this.attack2());
        else if (cd.attack1 <= 0) this.attack(this.attack1());
        else this.wait();
      }
    } else if (roll < 0.72 && cd.roll <= 0) this.attack(this.rollAttack());
    else if (roll < 0.84 && cd.jump <= 0) this.attack(this.jumpAttack());
    else if (Math.random() < 0.35) this.routines.start(this.backstep());
    else this.wait();
  }

  evaluateBeastExtreme() { if (Math.random() < 0.85) this.startMove('Sprinting'); else this.startMove('Walking'); }
  evaluateBeastFar() {
    const roll = Math.random();
    if (roll < 0.65) this.startMove('Walking');
    else if (roll < 0.80) this.wait();
    else if (this.cd.beastSpecial <= 0) this.attack(this.beastSpecial());
    else this.startMove('Walking');
  }
  evaluateBeastMid() {
    const roll = Math.random();
    if (roll < 0.45) this.startMove('Walking');
    else if (roll < 0.60) this.wait();
    else if (roll < 0.78 && this.cd.beastOverhead <= 0) this.attack(this.beastOverhead());
    else if (this.cd.beastSpecial <= 0 && Math.random() < 0.3) this.attack(this.beastSpecial());
    else this.startMove('Walking');
  }
  evaluateBeastClose() {
    const roll = Math.random(), cd = this.cd;
    if (this.playerIsHugging() && roll < 0.8) {
      if (cd.beastOverhead <= 0) this.attack(this.beastOverhead());
      else this.routines.start(this.backstep());
      return;
    }
    if (roll < 0.55) {
      const combo = Math.random();
      if (combo < 0.35 && cd.beastAtk1 <= 0) this.attack(this.beastAtk1());
      else if (combo < 0.65 && cd.beastAtk2 <= 0) this.attack(this.beastAtk2());
      else if (cd.beastAtk3 <= 0) this.attack(this.beastAtk3());
      else if (cd.beastAtk1 <= 0) this.attack(this.beastAtk1());
      else this.wait();
    } else if (roll < 0.70 && cd.beastOverhead <= 0) this.attack(this.beastOverhead());
    else if (roll < 0.82 && cd.beastChomp <= 0) this.attack(this.beastChomp());
    else if (Math.random() < 0.25) this.routines.start(this.backstep());
    else this.wait();
  }

  /* -------------------------------------------------------- movement */
  startMove(state) {
    const B = CFG.boss;
    this.routines.stop(this.walkRoutine);
    this.state = state;
    const sprint = state === 'Sprinting';
    if (this.isBeast) this.anim.play('Beast_Run', { loop: true, restart: false, speed: sprint ? 1.3 : 1 });
    else this.anim.play(sprint ? 'Boss_Run' : 'Boss_Walk', { loop: true, restart: false });
    const maxTime = sprint ? rand(0.4, 0.8) : rand(0.5, 1.2);
    const self = this;
    this.walkRoutine = this.routines.start((function* () {
      let elapsed = 0;
      while (elapsed < maxTime) {
        elapsed += self.game.dt;
        const d = self.distanceToPlayer();
        if (self.state === 'Sprinting' && d <= B.farRange) break;
        if (self.state === 'Walking' && d <= B.midRange) break;
        yield;
      }
      if (self.state === 'Walking' || self.state === 'Sprinting') self.toIdle(false);
    })());
  }
  *backstep() {
    this.state = 'Backstepping';
    this.playIdle();
    yield CFG.boss.backstepDuration;
    if (this.state === 'Backstepping') this.toIdle(false);
  }

  /* -------------------------------------------------------- human attacks */
  *attack1() {
    const dmg = CFG.boss.damage;
    this.anim.play('Boss_Attack1'); this.cd.attack1 = CFG.boss.cooldown.attack1;
    yield 0.357;
    yield* this.hitWindow(0.15, 'attack1', dmg.attack1);
    yield 0.285;
    this.toIdle(true);     // short pause after every attack: the opening to punish
  }
  *attack2() {
    const dmg = CFG.boss.damage;
    this.anim.play('Boss_Attack2'); this.cd.attack2 = CFG.boss.cooldown.attack2;
    yield 0.428;
    yield* this.hitWindow(0.071, 'attack2a', dmg.attack2a);
    yield 0.428;
    yield* this.hitWindow(0.214, 'attack2b', dmg.attack2b);
    yield 0.285;
    this.toIdle(true);     // short pause after every attack: the opening to punish
  }
  *attack3() {
    const dmg = CFG.boss.damage;
    this.anim.play('Boss_Attack3'); this.cd.attack3 = CFG.boss.cooldown.attack3;
    yield 0.417;
    yield* this.hitWindow(0.083, 'attack3a', dmg.attack3a);
    yield 0.417;
    yield* this.hitWindow(0.167, 'attack3b', dmg.attack3b);
    yield 0.417;
    yield* this.hitWindow(0.250, 'attack3c', dmg.attack3c);
    yield 0.083;
    yield* this.hitWindow(0.167, 'attack3d', dmg.attack3d);
    yield 0.083;
    this.toIdle(true);     // short pause after every attack: the opening to punish
  }
  *rollAttack() {
    this.anim.play('Boss_Roll'); this.cd.roll = CFG.boss.cooldown.roll;
    let elapsed = 0, hasHit = false;
    while (elapsed < 0.5) {
      const dir = this.dirToPlayer();
      this.facing = dir;
      this.x += dir * 8 * this.game.dt; this.clampX();
      if (!hasHit) hasHit = this.checkHitPlayer('dashBody', CFG.boss.damage.roll);
      elapsed += this.game.dt; yield;
    }
    yield 0.2;
    this.toIdle(true);     // short pause after every attack: the opening to punish
  }
  *dashAttack(withShadow) {
    const B = CFG.boss;
    this.isDashing = true;
    this.anim.play('Boss_Dash'); this.cd.dash = B.cooldown.dash;
    const startX = this.x;
    yield 0.607;                                                       // wind-up
    const dir = this.dirToPlayer(); this.facing = dir;
    const speed = B.dashDistance / B.dashDuration;
    let elapsed = 0, hasHit = false;
    while (elapsed < B.dashDuration) {
      this.x += dir * speed * this.game.dt; this.clampX();
      if (!hasHit) hasHit = this.checkHitPlayer('dashBody', B.damage.dash);
      elapsed += this.game.dt; yield;
    }
    const destination = this.x;
    this.isDashing = false;
    yield* this.hitWindow(0.214, 'dashSpin', B.damage.dash);          // scythe spin on arrival
    if (withShadow) {
      // phase two: a shadow clone follows the same path a moment later
      yield 0.4;
      const sh = { x: startX, facing: destination > startX ? 1 : -1, anim: new Anim(), alpha: 1 };
      sh.anim.play('Boss_Dash', { t: 0.72 });
      this.shadow = sh;
      const total = B.cloneDashDuration * 2.5, cloneSpeed = B.cloneDashDistance / total;
      let e = 0, hit = false;
      while (e < total) {
        const d = destination > sh.x ? 1 : -1;
        sh.x += d * cloneSpeed * this.game.dt;
        sh.alpha = clamp((total - e) / 0.2, 0, 1);
        if (!hit) {
          const b = B.hitboxes.dashBody;
          const rect = rectAt(sh.x + b[0] * sh.facing, this.originY + b[1], b[2], b[3]);
          this.debugBox = rect; this.debugTimer = 0.05;
          if (overlap(rect, this.player.hurtbox())) hit = this.player.damage(B.damage.dash);
        }
        e += this.game.dt; yield;
      }
      this.shadow = null;
    }
    yield 0.228;
    this.toIdle(true);     // short pause after every attack: the opening to punish
  }
  *jumpAttack() {
    const B = CFG.boss;
    this.anim.play('Boss_JumpAttack'); this.cd.jump = B.cooldown.jump;
    let elapsed = 0;
    while (elapsed < B.jumpAttackDuration) {
      const dir = this.dirToPlayer();
      this.x += dir * (B.jumpAttackDistance / B.jumpAttackDuration) * this.game.dt; this.clampX();
      elapsed += this.game.dt; yield;
    }
    yield 0.05;
    yield* this.hitWindow(0.143, 'jump', B.damage.jump);
    yield 0.571;
    this.toIdle(true);     // short pause after every attack: the opening to punish
  }
  *teleportAttack() {
    const B = CFG.boss;
    this.anim.play('Boss_TeleportDisappear'); this.cd.teleport = B.cooldown.teleport;
    yield Clips.Boss_TeleportDisappear.len;
    this.visible = false;
    yield B.teleportInvisibleDuration;
    let offset = rand(B.teleportMinDistance, B.teleportMaxDistance) * (Math.random() > 0.5 ? 1 : -1);
    if (this.player.x + offset < B.arenaMinX || this.player.x + offset > B.arenaMaxX) offset = -offset;
    this.x = this.player.x + offset; this.clampX();
    this.facePlayer();
    this.anim.play('Boss_TeleportReappear');
    this.visible = true;
    yield* this.teleportReappearAttack();
    this.toIdle(true);     // short pause after every attack: the opening to punish
  }
  *teleportReappearAttack() {
    const dmg = CFG.boss.damage;
    yield 0.4375;
    yield* this.multiHitWindow(0.156, 'teleportA', dmg.teleportA, 2, 0.08);
    yield 0.0625;
    yield* this.multiHitWindow(0.3125, 'teleportB', dmg.teleportB, 3, 0.1);
    yield 0.469;
  }

  /* -------------------------------------------------------- beast attacks */
  *beastAtk1() {
    const dmg = CFG.boss.damage;
    this.anim.play('Boss_BeastAtk1'); this.cd.beastAtk1 = CFG.boss.cooldown.beastAtk1;
    yield 0.667;
    yield* this.hitWindow(0.25, 'beastAtk1', dmg.beastAtk1);
    yield 0.333;
    this.toIdle(true);
  }
  *beastAtk2() {
    const dmg = CFG.boss.damage;
    this.anim.play('Boss_BeastAtk2'); this.cd.beastAtk2 = CFG.boss.cooldown.beastAtk2;
    yield 0.667;
    yield* this.hitWindow(0.250, 'beastAtk2a', dmg.beastAtk2);
    yield 0.417;
    yield* this.hitWindow(0.167, 'beastAtk2b', dmg.beastAtk2);
    yield 0.167;
    yield* this.hitWindow(0.250, 'beastAtk2c', dmg.beastAtk2);
    yield 0.167;
    this.toIdle(true);
  }
  *beastAtk3() {
    const dmg = CFG.boss.damage;
    this.anim.play('Boss_BeastAtk3'); this.cd.beastAtk3 = CFG.boss.cooldown.beastAtk3;
    yield 0.667;
    yield* this.hitWindow(0.250, 'beastAtk3a', dmg.beastAtk3);
    yield 0.417;
    yield* this.hitWindow(0.167, 'beastAtk3b', dmg.beastAtk3);
    yield 0.167;
    yield* this.hitWindow(0.250, 'beastAtk3c', dmg.beastAtk3);
    yield 0.500;
    yield* this.hitWindow(0.500, 'beastAtk3d', dmg.beastAtk3);
    yield 0.333;
    this.toIdle(true);
  }
  *beastOverhead() {
    this.anim.play('Boss_BeastOverhead'); this.cd.beastOverhead = CFG.boss.cooldown.beastOverhead;
    yield 0.583;
    yield* this.hitWindow(0.333, 'beastOverhead', CFG.boss.damage.beastOverhead);
    yield 0.083;
    this.toIdle(true);
  }
  *beastSpecial() {
    this.anim.play('Boss_BeastSpecial'); this.cd.beastSpecial = CFG.boss.cooldown.beastSpecial;
    yield 0.833;
    yield* this.multiHitWindow(0.583, 'beastSpecial', CFG.boss.damage.beastSpecial, 3, 0.194);
    yield 0.417;
    this.toIdle(true);
  }
  *beastChomp() {
    this.anim.play('Boss_BeastSpecialChomp'); this.cd.beastChomp = CFG.boss.cooldown.beastChomp;
    yield 0.917;
    yield* this.hitWindow(0.250, 'beastChomp', CFG.boss.damage.beastChomp);
    yield 0.500;
    this.toIdle(true);
  }

  /* -------------------------------------------------------- form changes */
  *phaseTransition() {
    const B = CFG.boss, g = this.game, cam = g.camera;
    this.isTransitioning = true; this.state = 'Attacking';
    this.routines.stop(this.walkRoutine);
    this.playIdle();
    yield 1.5;                                                        // dramatic pause

    g.ui.fadeHud(0, 0.3);
    g.timeScale = 0.3;                                                // brief slow motion
    yield 0.3 * 0.3;
    g.timeScale = 1;

    g.shake(0.5, 0.15);
    g.ui.pulseVignette(4, 0.9);

    cam.overridden = true;
    const originalSize = CFG.view.ortho, zoomSize = originalSize * 0.7, zoomDuration = 0.4;
    const startX = cam.x, startY = cam.y, targetX = this.x, targetY = this.originY - 2.2;
    let e = 0;
    while (e < zoomDuration) {
      e += g.dt; const t = clamp(e / zoomDuration, 0, 1);
      cam.size = lerp(originalSize, zoomSize, t); cam.x = lerp(startX, targetX, t); cam.y = lerp(startY, targetY, t);
      yield;
    }

    this.anim.play('Boss_Transform', { speed: B.transformationSpeed });
    const transformLength = Clips.Boss_Transform.len / B.transformationSpeed;
    g.ui.changeBossName(B.nameBeast, transformLength * 0.6);

    let aoe = 0, lock = 0;
    while (lock < transformLength) {
      cam.x = targetX; cam.y = targetY;
      this.aoeActive = aoe < B.transitionAOEDuration;
      if (this.aoeActive) {
        // the area around the boss burns: the player has to back away
        if (Math.hypot(this.x - this.player.x, this.originY - 3.7 - this.player.cy) <= B.transitionAOERadius)
          this.player.damage(B.transitionAOEDamage * g.dt, { silent: this.player.hurtFlash > 0 });
        aoe += g.dt;
      }
      lock += g.dt; yield;
    }
    this.aoeActive = false;

    e = 0;
    while (e < zoomDuration) {
      e += g.dt; cam.size = lerp(zoomSize, originalSize, clamp(e / zoomDuration, 0, 1)); yield;
    }
    cam.size = originalSize; cam.overridden = false;

    this.isBeast = true;
    g.ui.fadeHud(1, 0.3);
    this.isTransitioning = false;
    this.toIdle(true);
  }
  *switchToBeast() {
    this.isTransitioning = true; this.state = 'Attacking';
    this.routines.stop(this.walkRoutine);
    const speed = CFG.boss.laterTransformSpeed;
    this.anim.play('Boss_Transform', { speed });
    this.game.ui.changeBossName(CFG.boss.nameBeast, Clips.Boss_Transform.len / speed * 0.6);
    yield Clips.Boss_Transform.len / speed;
    this.isBeast = true; this.moveCounter = 0;
    this.isTransitioning = false;
    this.toIdle(false);
  }
  *switchToHuman() {
    this.isTransitioning = true; this.state = 'Attacking';
    this.routines.stop(this.walkRoutine);
    this.anim.play('Boss_Beast2Human');
    this.game.ui.changeBossName(CFG.boss.name, Clips.Boss_Beast2Human.len * 0.6);
    yield Clips.Boss_Beast2Human.len;
    this.isBeast = false; this.moveCounter = 0;
    this.isTransitioning = false;
    this.toIdle(false);
  }

  /* -------------------------------------------------------- damage */
  takeDamage(damage, poiseDamage) {
    if (this.state === 'Dead' || this.state === 'Dormant' || this.isTransitioning) return;
    this.hp = Math.max(0, this.hp - damage);
    this.hitFlash = 0.12;
    this.game.ui.onBossDamaged();
    if (this.hp <= 0) { this.die(); return; }
    if (!this.isDashing) {
      this.poise -= poiseDamage; this.poiseRegenDelayTimer = CFG.boss.poiseRegenDelay;
      if (this.poise <= 0 && this.state !== 'Entering') { this.routines.stopAll(); this.shadow = null; this.visible = true; this.routines.start(this.stagger()); }
    }
  }
  *stagger() {
    this.state = 'Staggered';
    this.anim.play(this.isBeast ? 'Boss_BeastTakeHit' : 'Boss_TakeHit');
    this.poise = CFG.boss.maxPoise;
    yield CFG.boss.staggerDuration;
    this.toIdle(true);
  }
  die() {
    if (this.state === 'Dead') return;
    this.state = 'Dead'; this.defeated = true;
    this.routines.stopAll(); this.shadow = null; this.visible = true; this.isDashing = false;
    this.routines.start(this.deathSequence());
  }
  *deathSequence() {
    const g = this.game;
    if (this.isBeast) {
      this.anim.play('Boss_Beast2Human');
      yield Clips.Boss_Beast2Human.len;
      this.isBeast = false;
    }
    this.anim.play('Boss_Death');
    yield Clips.Boss_Death.len;
    g.ui.fadeBossHud(0, 2.5);
    let e = 0;
    while (e < 2.5) { e += g.dt; this.alpha = lerp(1, 0, clamp(e / 2.5, 0, 1)); yield; }
    this.visible = false;
    g.onBossDefeated();
  }

  /* -------------------------------------------------------- entrance */
  *entrance() {
    this.state = 'Entering'; this.visible = false;
    yield 0.5;
    this.facePlayer();
    this.anim.play('Boss_TeleportReappear');
    this.visible = true;
    this.game.ui.showBossHud(CFG.boss.name);
    yield Clips.Boss_TeleportReappear.len;
    this.toIdle(true);
  }

  draw(ctx, cam) {
    if (this.aoeActive) {                         // danger zone during the transformation
      const r = CFG.boss.transitionAOERadius * cam.ppu, x = cam.sx(this.x), y = cam.sy(this.y + 1.6);
      const pulse = 0.5 + 0.5 * Math.sin(this.game.time * 14);
      const grd = ctx.createRadialGradient(x, y, r * 0.2, x, y, r);
      grd.addColorStop(0, 'rgba(255,90,30,0)'); grd.addColorStop(0.75, `rgba(255,70,20,${0.18 + 0.12 * pulse})`); grd.addColorStop(1, 'rgba(255,60,20,0)');
      ctx.fillStyle = grd; ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill();
    }
    if (this.shadow) {
      const sh = this.shadow;
      drawSprite(ctx, cam, sh.anim.frame, sh.x, this.y, sh.anim.clip.upp, sh.facing, { alpha: sh.alpha, tint: { color: CFG.clone.tint, mode: 'multiply', cache: true } });
    }
    this.drawBody(ctx, cam, null);
  }
}

/* ====================================================================== SHADOW CLONE */
class ShadowClone extends Enemy {
  constructor(game) {
    super(game, CFG.world.cloneStart.x, CFG.world.cloneStart.y);
    this.maxHp = CFG.clone.maxHealth;
    this.defeated = false;
    this.reset();
  }
  reset() {
    this.routines.stopAll();
    this.x = CFG.world.cloneStart.x; this.y = CFG.world.cloneStart.y; this.facing = -1;
    this.hp = this.maxHp;
    this.state = this.defeated ? 'Dead' : 'Dormant';
    this.cd = { attack1: 0, attack2: 0, jump: 0 };
    this.evaluationTimer = 0; this.patrolDirection = 1;
    this.visible = false; this.alpha = 1; this.barTimer = 0;
    this.anim.play('Boss_Idle', { loop: true });
  }
  hurtbox() {
    if (!this.visible || this.state === 'Dead' || this.state === 'Dormant') return null;
    return this.bodyHurtbox();
  }
  aggro() {
    if (this.state !== 'Dormant') return;
    this.state = 'Entering';
    const self = this;
    this.routines.start((function* () {
      self.facePlayer();
      self.anim.play('Boss_TeleportReappear');
      self.visible = true;
      yield Clips.Boss_TeleportReappear.len;
      self.state = 'Patrolling'; self.evaluationTimer = 0;
    })());
  }
  update(dt) {
    const C = CFG.clone, t = CFG.world.cloneTrigger, p = this.player;
    this.baseUpdate(dt);
    if (this.barTimer > 0) this.barTimer -= dt;
    if (this.state === 'Dormant') {
      if (p.x > t.x0 - p.hw && p.x < t.x1 + p.hw && p.y < t.y1 && p.y + p.h > t.y0) this.aggro();
      return;
    }
    if (this.state !== 'Patrolling') return;
    for (const k in this.cd) if (this.cd[k] > 0) this.cd[k] -= dt;
    this.facePlayer();
    const distance = this.distanceToPlayer();
    if (distance <= C.aggroRange) {
      if (distance > C.attackRange) {
        this.x += this.dirToPlayer() * C.patrolSpeed * 2 * dt;
        this.x = clamp(this.x, C.chaseMinX, C.chaseMaxX);
        this.anim.play('Boss_Walk', { loop: true, restart: false });
      } else {
        this.anim.play('Boss_Idle', { loop: true, restart: false });
        if (this.evaluationTimer > 0) this.evaluationTimer -= dt; else this.evaluate();
      }
    } else {
      this.x += this.patrolDirection * C.patrolSpeed * dt;
      if (this.x >= C.patrolMaxX) this.patrolDirection = -1; else if (this.x <= C.patrolMinX) this.patrolDirection = 1;
      this.facing = this.patrolDirection;
      this.anim.play('Boss_Walk', { loop: true, restart: false });
    }
  }
  evaluate() {
    const roll = Math.random();
    if (roll < 0.4 && this.cd.attack1 <= 0) this.attack(this.attack1());
    else if (roll < 0.7 && this.cd.attack2 <= 0) this.attack(this.attack2());
    else if (this.cd.jump <= 0) this.attack(this.jumpAttack());
    else this.evaluationTimer = rand(0.2, 0.5);
  }
  attack(gen) { this.state = 'Attacking'; this.routines.start(gen); }
  done() { this.state = 'Patrolling'; this.evaluationTimer = rand(0.1, 0.4); }
  *attack1() {
    this.anim.play('Boss_Attack1'); this.cd.attack1 = CFG.clone.cooldown.attack1;
    yield 0.43;
    yield* this.hitWindow(0.15, 'attack1', CFG.clone.damage.attack1);
    yield 0.285;
    this.done();
  }
  *attack2() {
    this.anim.play('Boss_Attack2'); this.cd.attack2 = CFG.clone.cooldown.attack2;
    yield 0.428;
    yield* this.hitWindow(0.071, 'attack2a', CFG.clone.damage.attack2a);
    yield 0.428;
    yield* this.hitWindow(0.214, 'attack2b', CFG.clone.damage.attack2b);
    yield 0.285;
    this.done();
  }
  *jumpAttack() {
    const C = CFG.clone;
    this.anim.play('Boss_JumpAttack'); this.cd.jump = C.cooldown.jump;
    let elapsed = 0;
    while (elapsed < C.jumpAttackDuration) {
      this.x += this.dirToPlayer() * (C.jumpAttackDistance / C.jumpAttackDuration) * this.game.dt;
      this.x = clamp(this.x, C.chaseMinX, C.chaseMaxX);
      elapsed += this.game.dt; yield;
    }
    yield 0.05;
    yield* this.hitWindow(0.143, 'jump', C.damage.jump);
    yield 0.571;
    this.done();
  }
  takeDamage(damage) {
    if (this.state === 'Dead' || this.state === 'Dormant') return;
    this.hp = Math.max(0, this.hp - damage);
    this.hitFlash = 0.12; this.barTimer = 3.5;
    if (this.hp <= 0) this.die();
  }
  die() {
    this.state = 'Dead'; this.defeated = true;
    this.routines.stopAll();
    const self = this, g = this.game;
    this.routines.start((function* () {
      self.anim.play('Boss_Death');
      yield 0.5;
      g.ui.showDialogue(CFG.clone.deathDialogue, 3);
      g.onCloneDefeated();
      yield 0.4 + 3 + 0.4;
      let e = 0;
      while (e < 1.5) { e += g.dt; self.alpha = lerp(1, 0, clamp(e / 1.5, 0, 1)); yield; }
      self.visible = false;
    })());
  }
  draw(ctx, cam) {
    this.drawBody(ctx, cam, { color: CFG.clone.tint, mode: 'multiply', cache: true });
    if (this.barTimer > 0 && this.visible) {                 // floating health bar
      const a = clamp(this.barTimer / 0.5, 0, 1) * this.alpha;
      const w = 2.55 * cam.ppu, h = 0.3 * cam.ppu, x = cam.sx(this.x) - w / 2, y = cam.sy(this.y + 4.4);
      ctx.save(); ctx.globalAlpha = a;
      drawSpriteRect(ctx, 'cloneBar', x, y, w, h, { color: 'rgb(41,5,5)', mode: 'multiply', cache: true });
      const pct = this.hp / this.maxHp;
      if (pct > 0) {
        const f = Sprites.cloneBar;
        ctx.drawImage(Assets.images[f.img], f.x, f.y, f.w * pct, f.h, x, y, w * pct, h);
      }
      ctx.restore();
    }
  }
}
