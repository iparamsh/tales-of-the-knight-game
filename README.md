# Tales of the Knight

A 2D side-view soulslike that runs in the browser. A knight crosses a short dungeon, beats the shadow
guarding the Dungeon Master's Key, and faces one boss: Shadow Warrior Malec, who has a second form.

Plain HTML5 canvas and JavaScript. No game engine, no build step, no dependencies.

## Play

Open `index.html` in a browser (double-click it), or serve the folder:

    python3 -m http.server 8000      # then open http://localhost:8000

Progress is saved in the browser when you rest at a bonfire, open a chest or door, or defeat an enemy.

## Controls

| Action | Input |
| --- | --- |
| Move | A / D |
| Jump (double jump) | W |
| Roll (brief invincibility) / hop off a ladder | Space |
| Sprint | Shift + A/D |
| Climb / descend ladder | W / S |
| Light attack (4-hit combo) | Left click (or J) |
| Heavy attack (2 hits) | Shift + left click (or K) |
| Plunge attack (uses FP) | Right click (or L) |
| Heal / restore FP | Q |
| Switch between heal and Ether Shard | Mouse wheel (or R) |
| Interact | E |
| Menu | Esc |

`F3` toggles a debug view (collision and hitboxes). While it is on: `F4` warps to the boss door with the key,
`F6` drops the boss to just above his next phase, `F7` refills health.

## Layout

    index.html            page and menu markup
    game/style.css        menu and overlay styles
    game/data.js          sprite rectangles, animation clips, tilemaps, collision
    game/js/config.js     every tuning number (health, stamina, damage, cooldowns, hitboxes)
    game/js/engine.js     input, asset loading, coroutines, animation, sprite drawing
    game/js/level.js      tilemap rendering and collision
    game/js/player.js     the knight
    game/js/enemies.js    the boss (both forms) and the shadow clone
    game/js/world.js      doors, chests, bonfires
    game/js/ui.js         HUD and menus
    game/js/main.js       game loop, camera, rooms, checkpoints, saving
    assets/               sprites, UI art and the font

The whole screen is a fixed 1920x1080 stage that is scaled as one piece to fit the window, so the HUD and
menus keep their exact positions at any window size.

## Credits

- Font: BoldPixels by YukiPixels (CC BY-SA 4.0), see `assets/font/LICENSE.txt`
- UI borders: Fantasy UI Borders by Kenney (CC0), see `assets/ui/LICENSE-kenney.txt`
- Knight sprites: see `assets/sprites/LICENSE-knight.txt`
