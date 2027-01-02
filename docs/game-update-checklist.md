# After a game update

Do this each time the game changes version, before you say that the mod works with it. `<app.asar>` is `resources\app.asar` in the game's folder.

**Before you start**

- [ ] Close the game and copy `save.json` somewhere else. Work only on that copy.
- [ ] Note the new version of the game, and of the Modloader if it changed.

**Automatic checks**

- [ ] `node --test test/roster.test.mjs`: everything passes.
- [ ] `node tools/check-save.mjs <app.asar> <copy of save.json>`: every estimate is the same as the game's.
- [ ] `node tools/check-screen.mjs <app.asar> <copy of save.json> [folder for screenshots]`: every line says `ok`. Everything at once is heavy. Add a part of a scenario name to run only some of them, three or four at a time.

If one fails, the message names what is missing. Every name taken from the game is in `mod/game.mjs`, so start there.

**What no test can see**

- [ ] The solo challenge still has 10 angels and lasts 20 seconds. If not, update the texts, `LAST_ANGEL` and `FIGHT_SECONDS`.
- [ ] `baseStats` in `mod/game.mjs` still does the same as `getBaseStatsWithConstellation` in the game, which is private. A difference shows up in `check-save.mjs`.
- [ ] Look at the screenshots: nothing cut off, all pictures there.

**In the real game, through the Modloader, on a separate save slot**

- [ ] The **Angels** button opens the list. Compare three records with the characters' own pages.
- [ ] One fight from the list, then back to the list with the result.
- [ ] A queue of two: F10 during the first fight, back to the normal window at the end, the result shows.
- [ ] A queue of two: **Stop** during the first fight, nothing starts after it.
- [ ] Raid counter at the top right: the raid window opens with the favorite, Escape brings the list back. Start a raid: the list stays closed and the game shows its own result.
- [ ] Flask button, **Add what you have** or **Add essences**, **Use them**: each essence gets a tick, then the character's "Use items" screen shows the same new totals, and the stock went down by the amounts shown.
- [ ] Mod switched off: no button, the game is as before.
- [ ] No error line from Angel Roster in the newest `game-<date>.log`.

**Release**

- [ ] `version` and, if needed, `gameVersion` in `mod/mod.json`.
- [ ] The versions in `README.md` and the state in `PROJECT_MEMORY.md`.
- [ ] `node tools/release.mjs <app.asar>`, then install the ZIP it builds and open the list once.
