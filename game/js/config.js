'use strict';
/*
 * All tuning values in one place.
 */
window.CFG = {
  view: { w: 1920, h: 1080, ortho: 10 },          // 16:9 stage, camera shows 20 world units vertically
  gravity: 9.81,

  player: {
    scale: 1.9498699, ppu: 32,                    // sprite scale in world units
    width: 1.69, height: 2.864,                   // body collider
    hurtW: 1.04, hurtH: 2.86,
    gravityScale: 5,
    moveSpeed: 7, sprintSpeed: 11, jumpForce: 18, maxJumps: 2,
    rollSpeed: 8, rollDuration: 0.6, climbSpeed: 8,
    maxHealth: 200, maxFP: 90,
    maxHeals: 2,
    healAmount: 100,
    healApplyDelay: 0.9, healDuration: 1.0,
    fpRestoreAmount: 70, fpApplyDelay: 0.9,
    deathAnimationDuration: 1.5,

    // stamina (roll and heavy cost a quarter of the bar, light a little less,
    // regen starts after one second, exhaustion lasts 1.5 seconds)
    maxStamina: 100, regenRate: 30, regenDelay: 1,
    rollCost: 25, lightAttackCost: 15, heavyAttackCost: 25, plungeAttackCost: 30,
    sprintDrainRate: 10, exhaustionDuration: 1.5,
    plungeAttackFPCost: 20,

    lightShortCooldown: 0, lightFullComboCooldown: 0.3,
    heavyCooldown: 0.7,
    plungeCooldown: 1, plungeLaunchForce: 18, plungeSlamForce: 28, plungeRiseTime: 0.7,

    poiseDamage: 15,
    // hitboxes: [offsetX, offsetY, width, height] relative to the body centre, facing right
    hitboxes: {
      light1: { box: [0.673, 0.099, 1.287, 2.149], damage: 15 },
      light2: { box: [0.881, 0.019, 1.343, 2.443], damage: 15 },
      light3: { box: [1.450, 0.180, 2.177, 0.794], damage: 15 },
      light4: { box: [1.668, 0.085, 2.310, 2.310], damage: 20 },
      heavy1a: { box: [0.936, -0.014, 1.833, 2.597], damage: 30 },
      heavy1b: { box: [0.968, -0.029, 1.681, 2.618], damage: 30 },
      plunge: { box: [0.019, -0.460, 4.224, 1.637], damage: 35 },
    },
  },

  boss: {
    name: 'Shadow Warrior Malec', nameBeast: 'The Beast Within',
    maxHealth: 380,
    centerY: 5.32,                                // sprite/hitbox origin above the feet
    hurtbox: [-0.103, -3.70, 1.49, 3.24],
    extremeRange: 16, farRange: 12, midRange: 8,
    walkSpeed: 4, sprintSpeed: 6,
    arenaMinX: 1.5, arenaMaxX: 36.5,
    aggroRange: 12,
    cooldown: {     // long enough that the same attack does not come straight back
      dash: 5, roll: 3, attack1: 1.5, attack2: 2.5, attack3: 7, jump: 3.5, teleport: 6,
      beastAtk1: 2.5, beastAtk2: 4, beastAtk3: 6, beastOverhead: 5, beastSpecial: 8, beastChomp: 5,
    },
    // tuned so a full-health knight survives 8-10 hits
    damage: {
      attack1: 20, attack2a: 20, attack2b: 25,
      attack3a: 18, attack3b: 22, attack3c: 22, attack3d: 28,
      roll: 15, dash: 32, jump: 26, teleportA: 15, teleportB: 15,
      beastAtk1: 26, beastAtk2: 24, beastAtk3: 22, beastOverhead: 28, beastSpecial: 20, beastChomp: 30,
    },
    dashDistance: 12, dashDuration: 0.4,
    jumpAttackDistance: 4, jumpAttackDuration: 0.714,
    teleportMinDistance: 3, teleportMaxDistance: 6, teleportInvisibleDuration: 0.5,
    cloneDashDistance: 12, cloneDashDuration: 0.4,
    transitionAOERadius: 4, transitionAOEDamage: 12, transitionAOEDuration: 2,
    transformationSpeed: 0.75, laterTransformSpeed: 1.6,
    minEvaluationTime: 0.45, maxEvaluationTime: 1.0, movesBeforeFormSwitch: 4,   // pause between moves: the window to attack or heal
    maxPoise: 45, poiseRegenRate: 10, poiseRegenDelay: 2.5, staggerDuration: 0.9,   // staggers after 3 hits and stays open longer
    backstepSpeed: 2, backstepDuration: 1,
    // hitboxes: [offsetX, offsetY, width, height] relative to the boss origin, facing right
    hitboxes: {
      attack1: [4.553, -2.850, 6.806, 2.864],
      attack2a: [4.748, -2.759, 7.000, 2.530],
      attack2b: [5.163, -1.956, 6.754, 4.912],
      attack3a: [4.688, -2.747, 6.940, 2.506],
      attack3b: [4.943, -1.909, 6.388, 4.818],
      attack3c: [5.515, -1.442, 7.364, 7.152],
      attack3d: [7.287, -1.549, 8.997, 7.024],
      dashBody: [0.125, -3.730, 2.538, 2.488],
      dashSpin: [-1.657, -2.596, 5.238, 4.886],
      jump: [0.373, -2.607, 10.596, 4.389],
      teleportA: [0.676, -0.652, 6.707, 5.231],
      teleportB: [0.590, -0.782, 10.164, 8.040],
      beastAtk1: [6.389, -1.872, 7.548, 6.804],
      beastAtk2a: [6.389, -1.872, 7.548, 6.804],
      beastAtk2b: [6.664, -1.872, 8.097, 6.804],
      beastAtk2c: [6.712, -1.872, 8.194, 6.804],
      beastAtk3a: [6.389, -1.872, 7.548, 6.804],
      beastAtk3b: [6.664, -1.872, 8.097, 6.804],
      beastAtk3c: [6.712, -1.872, 8.194, 6.804],
      beastAtk3d: [7.517, -1.503, 8.507, 5.218],
      beastOverhead: [1.306, -0.956, 7.926, 8.636],
      beastSpecial: [0.162, -0.466, 22.075, 9.617],
      beastChomp: [7.517, -1.503, 8.507, 5.218],
    },
  },

  clone: {
    name: 'Shadow Clone', maxHealth: 200,
    patrolMinX: -30, patrolMaxX: -7, patrolSpeed: 1.5,
    chaseMinX: -32.5, chaseMaxX: -2.5,
    aggroRange: 40, attackRange: 3,          // once awake it follows the player across its whole floor
    cooldown: { attack1: 2, attack2: 4, jump: 5 },
    damage: { attack1: 10, attack2a: 10, attack2b: 10, jump: 15 },
    jumpAttackDistance: 4, jumpAttackDuration: 0.6,
    deathDialogue: "...you've grown stronger... I will be waiting...",
    tint: 'rgb(38,13,51)',
  },

  world: {
    playerStart: { x: -30.95, y: 49.07 },
    rooms: {
      start: { minX: -50, maxX: 2, minY: -9, maxY: 59 },
      arena: { minX: -3, maxX: 41, minY: -9, maxY: 8 },
    },
    arenaSpawn: { x: 2.52, y: -6 },
    arenaExitSpawn: { x: -6.12, y: -6 },
    bossStart: { x: 20.23, y: -6 },
    cloneStart: { x: -19.94, y: 20 },
    // the clone wakes as soon as the player sets foot anywhere on its floor,
    // so it is always met before the chest
    cloneTrigger: { x0: -33.5, x1: -0.5, y0: 19.5, y1: 27 },
    // wooden step platforms, so every drop in the dungeon can be climbed back with ordinary jumps:
    // [left cell x, cell y, length in tiles]; the walkable top is at cell y + 1
    extraPlatforms: [
      [-9, -3, 2],     // out of the pit in front of the boss door: jump up from the door side, then hop left onto the hall floor
      [-9, 5, 1],      // widens the ledge half-way up the shaft ...
      [-11, 8, 2],     // ... and a last step back up to the spike corridor; the right side of the shaft stays open for dropping down
    ],
    spikeDamagePerSecond: 100,
    bonfires: [
      { id: 'top', x: -29.16, y: 49.82 },
      { id: 'bottom', x: -35.038, y: -5.232 },
    ],
    victoryBonfire: { id: 'arena', x: 18.43, y: -5.25 },
    doors: [
      // the locked door needs the Dungeon Master's Key from the guarded chest
      { id: 'boss', x: -1.31, y: -3.27, blockW: 2.8, blockOffX: -0.70, requiresKey: true, isBoss: true },
      { id: 'top', x: -36.28, y: 51.64, blockW: 2.36, blockOffX: -0.42, requiresKey: true, isBoss: false },
    ],
    chests: [
      { id: 'key', x: -2.83, y: 20.56, guarded: true, givesKey: true, shards: 2 },
      { id: 'shard', x: -41.86, y: 49.57, guarded: false, givesKey: false, shards: 1 },
    ],
  },
};
