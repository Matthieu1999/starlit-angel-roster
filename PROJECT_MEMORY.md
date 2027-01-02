# Project memory: Angel Roster

Unofficial, free mod for the Steam game *Starlit Archive: Idle Collector* (app 4433840). It adds an "Angels" screen that lists every owned character with their solo Satellite Angel record, an estimate and a Fight button.

## State

- 2026-12-31: phase 0 (feasibility) done. The prototype ran in the real game 1.3.1 through the Modloader 1.1.3, on a separate save slot: fight started, result after 21.6 s, record saved by the game (0 to 5 angels), page and history clean, only that character's angel record changed, save seal still valid. 
- 2026-12-31: phase 1 (data and estimate) done.
- 2026-12-31: phase 2, version 1 of the screen done and checked in the test bench on game 1.3.1: "Angels" button after "Challenge", list, sorts, filters, search, raid counter, Fight, return to the list with a result pop-up, English and French. Tried by the owner in the real game the same day through the Modloader: fine, nothing in the logs.
- 2026-12-31: phase 3 done and checked in the test bench (0.2.0): fight queue with a clean Stop, and essence cost per character. The owner ran it in the real game: the queue works. They asked to watch the fights on the main screen and to get a result after Withdraw; done in 0.2.1, checked in the bench.
- 2026-12-31: phase 4 (robustness) done and checked in the test bench (0.3.0). The owner ran it in the real game on 2027-01-01: queue, F10 and Withdraw as expected, nothing in the logs.
- 2027-01-01: phase 5 done: version 1.0.0 (same code as 0.3.0), README, MIT licence, ZIP, release check, update checklist. The owner put it on GitHub the same day (`Matthieu1999/starlit-angel-roster`, release `v1.0.0`), now public. Only the owner pushes to `main` and publishes. The owner installed the ZIP by dropping it on the Modloader: it offers to replace the older version, and that works.
- 2027-01-01: version 1.1.0, essences can be added from the list after a confirmation. The owner tried a first build in the real game: the essences went in and the estimate was right. They reported that nothing showed while the essences were added, and that the panel then asked for one more essence of each and for an "angel 11". Both fixed before the release, and a lost fight now gives a new proposal. Checked in the test bench on 1.3.1, all scenarios, and one with the Toolkit 1.4.1. The owner published it the same day as `v1.1.0`; the published ZIP holds the same files as the tag. The owner installed it through the Modloader and reported that it works in the real game; nothing in the logs.
- 2027-01-02: version 1.2.0, the raid counter is a button that opens the raid. Checked in the test bench on 1.3.1, all scenarios, and the raid one with the Toolkit 1.4.1. Not tried in the real game yet, not published yet.
- Checked against game **1.3.0** (Steam build 27776862), then **1.3.1** (build 27809842, installed 2026-12-31). On 1.3.1 the satellite, save-profile, save-seal and FEVER files are byte-identical; `runtime.js`, `main.js`, `preload.js`, `index.html` and `equipment-combat.js` changed. The fight, estimate and FEVER checks were run again on 1.3.1 with the same results.
- **Not checked:** the real F10 key (the bench sends the page the same message as the game's main process); the Toolkit's own launcher and its older Modloader edition 1.3.3, which replaces whole files made for game 1.3.0; a pending ending.

## Structure

| Path | Purpose |
|---|---|
| `mod/` | The mod itself, the folder to install and to zip. |
| `mod/game.mjs` | The only file that knows the game's module paths, function names, private constants and save layout. `connect` loads the game functions or throws with the missing name; `buildState` rebuilds the solo-fight state from a save, in memory. Also every selector (`findPage` throws with the one that is gone), art path, the fight start, the raid window (`visitRaid`), the use of essences (`useEssences`), the wait for a fight's end and the copy of the game's result window. |
| `mod/roster.mjs` | Pure logic: rows of the list, estimate for one or all characters (in slices), raid goal, filters, sorts, essence cost, the chance to win one fight (`winChance`), what the essence panel proposes (`essenceLines`, `essenceOffer`) and the order of the queue (`runQueue`). Gets the game functions as an argument. |
| `mod/main.mjs` | Entry script. Waits for the game, adds the button, reads the save, runs the estimates, starts a fight or the queue and brings the list back, adds essences. Any unexpected error goes to `turnOff`. |
| `mod/screen.mjs`, `mod/style.css` | The list, the queue bar, the essence panel with its question, and the result pop-up: two `<dialog>` on `body`, built with the game's own classes and art. No game logic. A row is redrawn only when `lookOf` changes. |
| `mod/text.mjs` | The mod's words, English and French. Other languages get English. |
| `test/` | `node --test test/roster.test.mjs`: invented data, a small stand-in for the game, plus a source check that the mod never saves or uses the network. |
| `tools/check-save.mjs` | Runs the mod's modules in the test bench on a copy of a save, prints totals and compares every estimate with the game's live state. It skips who gained a level or a minute as favorite in between: the favorite's bonus grows with every minute of play. Run it after each game update. |
| `tools/check-screen.mjs` | Plays the screen in the test bench with real fights: fight and return, fight refused, another screen open, a fight not started by the mod, queue (repeat, wait, give up, Stop), essences (part of a pack, whole pack, after a lost fight, during a fight, wrong character or too many), the raid button (team, favorite without 10/10, nobody), missing game element (at the start and later), small F10 window, FEVER, Demon Gate battle and its call, a recruit during a fight, a new game, keyboard, French at 1280 x 720 and 1024 x 576. Optional arguments: a part of a scenario name, and a folder with another mod's files laid out like the archive. Everything at once is heavy: run three or four scenarios in parallel by name. |
| `tools/asar.mjs` | Read-only reader for the player's `app.asar` (list, extract to `.local/`). |
| `tools/harness.mjs` | Test bench: serves the installed game's renderer from `app.asar` to a separate headless browser with a fake `gameApi`. The save is an in-memory copy, nothing is written back, outside network is blocked. Option `mod` injects a mod folder, `overlay` serves another mod's files in place of the game's. |
| `tools/release.mjs` | `node tools/release.mjs <app.asar>`: looks at every file outside the git-ignored folders and refuses to build if one is a game file, has a line of game code, or contains a Steam id, a user name, a personal folder, an e-mail address or a save. Then writes `dist/angel-roster-<version>.zip`: one `angel-roster/` folder with `mod/` and the licence. |
| `README.md`, `LICENSE`, `docs/` | For players and for publication. `docs/images/` holds the only pictures: three screenshots of the mod's own screen, taken in the test bench. |
| `.github/FUNDING.yml` | The account behind the Sponsor button on GitHub. |
| `.local/` | Git-ignored: extracted game files, save copy, test scripts. Never commit. |

No dependency, no build step. After a game update, follow `docs/game-update-checklist.md`.

Install for a test: copy `mod/` to `Documents\Starlit Archive Modloader\Mods\angel-roster`, restart the Modloader, switch the mod on.

## Sharing conditions

Pinned Steam thread "Mods and fan-made tools", posted by Prismaiden on 2026-12-27, read on a screenshot from the owner on 2027-01-01. Mods are welcome if they are clearly labelled unofficial, are free, have no adult content, and do not include any of the game's own files, "including character art and music". The developer does not check or support them, asks players to back up their save first and to try again without mods when something goes wrong, may add similar features to the game, and may change these terms in that post: read it again before each release.

Checked on 2027-01-01: the ZIP of 1.1.0 holds only the mod's own code, its description and the licence. The three README screenshots show character art as it appears on the mod's screen. They are in the repository, not in the ZIP.

## Hard rules

- Never call `gameApi.saveGame`, never write a file, never use the network, never replace a game file.
- No game file, save or Steam id in the repository or in releases.
- Do not copy code from the Starlit QoL Toolkit (no open source licence).
- If an expected element is missing: short message, mod off, game untouched.

## How the game works (1.3.0, read in the code; "run" = also seen in the test bench)

**Start a fight (run).** Push `#/unit/<id>` with `history.pushState({...history.state, __unitProfileRoute: true, unitId}, ...)`, dispatch `popstate`, click `.unit-detail-gear-socket.is-angel`, then `.ss-start` in `#satellite-dialog`. All of it is synchronous, so it fits in one click. The game closes the character page and the dialog itself.
- With the `__unitProfileRoute` key, closing steps back in history like a normal opening: no entries pile up, Back and Escape work.
- Started = `#satellite-dialog` is closed afterwards. Refused = it stays open and `.ss-message` holds the reason. The mod must then close the dialog and the page.
- An unknown id does not open the page but leaves the hash: call `history.back()`.
- A character with 10/10 opens on the Raid tab (`dialog.dataset.mode === 'raid'`). Never click `.ss-start` unless the mode is `solo`.
- Refused while the Challenge screen is open (run), an ending is pending, offline catch-up runs or the starter is not chosen.

**During and after.** 1.6 s intro + 20 s fight, about 21.6 s in total (run). The result shows in `#satellite-result` (`hidden` attribute). `.challenge-primary` retries; `.challenge-secondary` are, in order, character page and back to normal battles. The game returns by itself after 10 s (run). The game saves right after the fight (run).

**What a solo fight interrupts.**
- Normal battle: restarted, its progress is lost.
- FEVER: no FEVER battle is used up; the count stays the same (run), only the battle in progress restarts.
- Demon Gate battle: ends early; damage dealt so far is committed (code only). The mod never starts a fight during one (run).
- Demon Gate announced but not started: only delayed, the Gate comes after the fight (run).
- A running skill is skipped (code only).
- Another solo fight: dropped without being counted as an attempt (run). The mod must block Fight while one is running.

**Raid (run).** The raid is the second side of the same window, `#satellite-dialog` with `data-mode="raid"`. A character with 10/10 opens on it; for any other one, click the last `.ss-tab`. It opens in about 0.3 s, also on top of the open list.
- "Edit formation" opens `#raid-formation-board` above it. Escape goes back one step at a time.
- When a raid starts, the game closes the character page and the window by itself, as for a solo fight, and `#challenge-button` is disabled until the end.
- A raid ends as soon as the next stage needs more members than the team has.

**"Challenge with everyone" (run on a copy with 30 raid members).** The game's own button, from 30 raid members on, plays every unfinished character at once without a battle on screen: 248 characters in about 1 s, one save, the normal battle goes on. There is no way to choose the characters. Only one real solo fight can run at a time.

**Use essences (run).** Open the character page as for a fight, click `#unit-detail-items`: `#unit-items-dialog` has one card per essence (`[data-item]`) with an amount and a use button.
- The game checks the stock, the amount and the critical chance limit, then saves, once per essence kind. It is permanent, there is no refund. It works during a battle.
- **Trap:** when the character page did not open, `#unit-detail-items` still opens the dialog, for the **previous** character. So `useEssences` compares the name shown with the character's full name before every click. All 278 full names are different and equal to what the game shows (all checked in English, 47 in French and in Japanese).
- Each use holds the page for about 0.3 s, up to 0.8 s for the first one with the page to open.
- The screen says whether the last use went through: `.challenge-item-message` has `data-tone` "ok" or "error", cleared each time it opens.
- With the exact pack found by `essenceCost`, 51 to 85% of the simulated fights win (the six characters closest to angel 10), because the estimate is a median. About 90% takes 1 to 49% more essences, 95% up to 57% more.
- Normal battles give essences now and then (the lucky reel), so the stock can go up at any time (run). Check what a character received, not what left the stock.

**Reading data.**
- `gameApi.loadGame()` returns the parsed save. It only reads, with two exceptions in `save-profiles.cjs`: if the save file on disk is damaged the game's own recovery runs, and it clears the "start over pending" flag. So call it only when the screen opens and after a fight.
- `gameApi.listAssets()` returns every unit with base stats, trait and elements. No need to parse `units.csv`.
- Game modules imported from the page are the same instances, already configured (run): `systems/satellite.js`, `systems/satellite-all.js`.
- Raid membership excludes `rare5_101` to `rare5_110` **and** `rare5_111` to `rare5_116` (`isSpecialUnit`). Use `isRaidMember`, not an id range.

**Estimate (run).** `soloReach(state, unit, baseStats)` on a state rebuilt with the game's `normalize…` functions, plus `applyAsterismReach` for each unit. Repeat while a new angel gets equipped, on a copy. Values for a save copy of 2026-12-31 15:34: 278 owned, 228 never tried, 6 raid members, 252 can progress, 0 new 10/10, 553 fights, 0.5 s for everyone, 10 ms at most per character.
- Checked on 1.3.1 (2026-12-31): all 278 owned characters give exactly the same damage as the game's live state. Owner's control values found again on the same save without the records set after 15:22: 233 never tried, 256 can progress, 558 fights.
- Against real fights: of the 15 characters whose single fight was on 2026-12-31, 13 were predicted exactly and 2 were off by one angel (one high, one low). It is a median of 9 simulated fights, so always show it as an estimate.
- Cost with 278 characters: about 1 s in slices of 8 ms at most, plus about 50 ms to read the save and rebuild the state and 30 to 45 ms for the names.
- Names come from the game's `loadUnitNameCatalog`, so custom and Latin names set in the game are respected.

## Starlit Archive Modloader 1.1.3 (its guide and loader script, read 2026-12-31)

- Loads mods at the page's `dom-ready`: styles first, then scripts in order. A `.mjs` file is loaded with `import()`, so ES modules work. Any other script runs inside a function, in the page, so `document.currentScript` is empty.
- Gives `window.StarlitMods`: `asset(modId, file)` for a mod file's address, `game(path)` for one of the game's modules, relative to `src/renderer/`.
- The page keeps its `file:` address, so the mod runs with the game's own rights.
- Console errors of the page are copied to `Documents\Starlit Archive Modloader\Logs\game-<date>.log`, cut at 600 characters, and to the game's own `logs/runtime.log`. Use them to diagnose, and keep the mod quiet there.
- Mods live in `Documents\Starlit Archive Modloader\Mods\<id>`. Save slots: the one "In use" is the game's normal save; "Copy to new slot" makes a separate copy. Inactive slots are kept in `Save Slots\<id>\`. New mod folders show up after the Modloader is restarted.
- To share a mod, zip its folder.

## How the screen works

1. "Angels" button: `gameApi.loadGame()` + `listAssets()` -> `buildState` -> `listRoster` -> list shown, then `forecastAll` fills the estimates and sorts again if the list was not scrolled.
2. Fight: the list closes, `startFight` clicks the game's buttons. If the game refuses, the list comes back with the game's reason.
3. `fightEnd` watches `#satellite-result` and `#challenge-button`. 1.5 s after the result, `copyResult` clones the game's result window (texts already translated), the save is read again, the mod clicks "Return to normal battles", and the list comes back with the clone in a pop-up. Order and scroll position do not change after a fight; the fought row is outlined.
4. The list stays closed when another screen is in front (`isScreenInFront`), when the player left the result, or when the attempt count did not go up (the result belongs to another fight).
5. Fight is blocked while `#challenge-button` is disabled: the game does that for every special battle (solo, raid, seal, Demon Gate), and starting a fight would throw that battle away.

6. Queue: `runQueue` fights the ticked characters in the order they were ticked, about 23.2 s each. Starting it closes the list, so the player watches the fights on the main screen; the "Angels" button shows the turn ("Angels 2 / 24"). The list can be opened meanwhile (that is where Stop is): `screen.aside` then closes it, starts the next fight and opens it again in the same frame. The next fight starts straight from the game's result window, after 1.5 s; "Return to normal battles" is clicked once at the end. Stop is only read between two fights. The queue waits while another screen of the game is in front, and ends when the player gives up a fight (Withdraw) or the game refuses one. The result uses the game's own tiles (`ui/satellite-all.js`) with the mod's title and lists every finished fight, with or without a new record. It waits for any other screen to close. Nothing is shown when no fight was finished.
7. A character fights again in the queue only if a new angel got equipped **and** the estimate still sees a progress.
8. Essence cost (flask button): `essenceCost` looks for the smallest pack that takes the character to the next angel it should not beat yet, and to angel 10, fighting again when a new angel gets equipped. Computed only when asked, about 0.2 to 0.8 s in short slices.
   - `essenceOffer` says what the stock allows and its effect: "Add essences" for a whole pack, "Add what you have" for part of one, only for the next angel. Each opens a question in the row with the exact amounts and the focus on Cancel. Escape closes it, new data or a starting queue too.
   - After the confirmation, which takes about 3 s, the question stays: "Adding the essences…" replaces its buttons, each essence gets a tick once the game says it used it, and the row's buttons are off. `addEssences` holds the list (`inert`), lets `useEssences` click the game's page behind it, then reads the save until the new totals are there. If they never come, the message says to check the stock. The estimates start again, because those still running used the old save.
   - Once the estimate says angel 10, the panel only says that no essences are needed, with the stock.
   - After a fight from the list or the queue that sets no record although the estimate saw one, `missed` remembers the record and the essences used at that moment. While both stay the same, the row shows `winChance` for the next angel (200 simulated fights, same luck every time so that the figure does not move), and the panel proposes what brings it to 90%. From 90% on it says it was bad luck and proposes nothing. `missed` is only in memory.
   - Blocked while a queue runs. Allowed during a single fight: the game refreshes the stats at once, so a running fight of that character gets stronger, as with the game's own screen (code only).

   - Raid counter: `visitRaid` opens the raid window on top of the list with the favorite, or with the first raid member when there is no favorite. When it closes without a battle, the save is read again and the list is refreshed. When a raid was started, the list closes and the game shows its own result. The button is off during a queue and when nobody is a raid member; during a special battle it says to wait.

9. Demon Gate: with a screen in front, the game announces the Gate for 10 seconds, then closes the screens. With none it starts at once. So the mod opens its list **before** it clicks "Return to normal battles"; the other way round the Gate started out of sight behind the list.
10. Small window (F10): the game closes the list and the pop-up like its own screens. The queue goes on; nothing opens in that window, and the queue's result waits for the normal one. After a single fight the player finds the game's own result there.
11. New characters: the game only adds one on a click that the open list prevents, so there is nothing to watch. One recruited during a fight gets a row when the list comes back.
12. Another mod or the player can start a fight over the queue's: the queue then ends and leaves that fight and its result alone. With the Toolkit 1.4.1, the last queue started wins and the other one stops, without an error (run).
13. The smallest game window is 1024 x 576. Under 1200 px the body of the list uses `zoom: .85`, the way the game's own Satellite screen shrinks.

Measured in the bench with 278 characters: list after 0.13 s, estimates after 1.5 s, slowest scrolling frame about 30 ms. Rows use `content-visibility: auto`, so the browser only draws the visible ones.

## Decisions

- 2027-01-02: the raid opens from the list (1.2.0), asked by the owner. It opens with the favorite even without 10/10, because the raid uses the whole team and not that character.
- 2027-01-02: no button to fight all the angels at the same time. The owner first asked for it, then dropped it: the game has it from 30 raid members on, and the mod should not give it earlier. A progress window for the queue was offered and not kept.
- 2027-01-01: after a lost fight, the mod aims for 90% per fight, not 95%. Reason: the last points are expensive (Tacitia: +128 instead of +8). Nothing is proposed before a loss, because trying again is free. The loss is kept in memory only, because the mod writes nothing.
- 2027-01-01: essences can be added from the list (1.1.0), asked by the owner; before, the mod only showed the cost. Confirmation every time, because it cannot be undone. Left out on purpose: several characters at once, automatic use in the queue, and opening the game's page with the amounts filled in.
- 2027-01-01: pull requests are turned off in the repository settings, people use issues. A change is committed locally and the owner pushes it.
- 2027-01-01: GitHub's Sponsor button is on (`.github/FUNDING.yml`). The mod itself stays free, with nothing reserved for sponsors, as the sharing conditions ask.
- 2027-01-01: the name stays "Angel Roster". The author is credited as Matthieu1999 (GitHub) and Darkkidness, two names of the same person. Commits are signed Matthieu1999, with the hidden (noreply) address GitHub provides, never a personal one. This file is public with the code.
- 2027-01-01: the phase 0 prototype was deleted by the owner before the first commit, it had no use any more.
- 2027-01-01: the first public version is 1.0.0. The README shows screenshots although they show game art. Reason: the brief asks for them; they are pictures of the mod's screen, not game files, and the README says who owns the art.
- 2026-12-31: the mock-up is approved by the owner, who asked for a pop-up after a fight that reuses the game's end-of-fight window. Done by cloning that window, so nothing is imitated or translated again.
- 2026-12-31: after a fight the list is not sorted again. Reason: the owner wants the scroll position kept.
- 2026-12-31: the owner reported no result after Withdraw during the second fight. Not reproduced in the bench, even with a copy of the same save. The two ways a result could be missed are closed: no new record (it was one short line), and another screen in front (it waited for the next opening of the list).
- 2026-12-31: the owner wants both the queue and the essence cost, although the game's "Challenge with everyone" replaces the queue from 30 raid members on (`satellite-all.js`, `SOLO_ALL_MEMBERS`).
- 2026-12-31: the cost uses the mix the game gives every day (`dailyElixirs`, 26% for speed at this stage), not a fixed number, and stops critical chance at 100%. Owner's control values: Beneris about 145, found 145; Ecoria about 137, found 135.
- 2026-12-31: the cost is shown for the next angel too, not only for angel 10. "You have" counts the essences in stock, not those still waiting on the Challenge screen.
- 2026-12-31: an angel slot missing from a character page turns the mod off. Reason: the game draws it for every owned character, so its absence means the game changed.
- 2026-12-31: the queue goes on in the small F10 window. Reason: it is made to watch battles while doing something else.
- 2026-12-31: the mod turns off if the solo challenge no longer has 10 angels, because texts, path and art rely on it.

- 2026-12-31: test in `tools/harness.mjs` before asking for a manual test in the real game. Reason: real game code, no risk for the save, repeatable after each game update.
- 2026-12-31: use the interface path (`popstate` + the game's buttons) to start fights. Reason: `startSoloBattle` is private and the path works without touching game code.

## Open questions

- None.
