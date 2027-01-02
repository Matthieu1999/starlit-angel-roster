# Angel Roster

An **unofficial, free** mod for the Steam game *Starlit Archive: Idle Collector*.

It adds an **Angels** button next to Challenge. The button opens one list with all your characters, their solo record against the Satellite Angels, how far they should get now, and a **Fight** button.

![The list: records, estimates, essence cost and queue](docs/images/list.jpg)

## What it does

- **One list for everyone.** Record, level, equipped angel and raid team, with filters, rarities, sorting and a search by name.
- **Estimates.** How many angels each character should beat now, from the game's own simulation. Real fights vary a little, so treat it as an estimate.
- **Fight in two clicks.** The fight is a normal one, on the main screen. The list then comes back with the result.
- **Queue.** Tick characters and they fight one after another, about 23 seconds each. Open the list again to press **Stop**: the current fight ends normally and nothing starts after it.
- **Raid.** The counter at the top right opens the game's raid window with your favorite, even when they have not beaten angel 10. Close it and the list comes back.
- **Essences.** The flask button shows how many essences a character needs for the next angel and for angel 10. **Add essences** adds them from the list. When you do not have enough, **Add what you have** adds your stock for the next angel. You see the expected effect first, and the mod always asks you to confirm: used essences cannot be taken back.
- **After a lost fight.** When a character loses a fight they should have won, the row shows their chance per fight, and the flask how many more essences bring it to about 90%.

The mod is in English and French. Other languages get English.

| After a fight | After a queue |
|---|---|
| ![Result of one fight](docs/images/fight-result.jpg) | ![Result of a queue](docs/images/queue-result.jpg) |

## Install

You need Windows, the game on Steam, and the [Starlit Archive Modloader](https://github.com/xKittyNyaa/Starlit-Archive-Modloader), another fan-made tool.

1. Download `angel-roster-<version>.zip` from the releases. Do not unzip it.
2. Drop it onto the Modloader window, or choose **Install mod**.
3. Turn **Angel Roster** on.
4. Choose **Play with mods**. The **Angels** button is next to **Challenge**.

To update, drop the new ZIP the same way and accept to replace the older version.

Checked with game **1.3.1** and Modloader **1.1.3**.

## Turn off or uninstall

- **Turn it off:** switch it off in the Modloader, or start the game from Steam.
- **Uninstall:** close the game and the Modloader, then delete the folder `Documents\Starlit Archive Modloader\Mods\angel-roster`.

The mod leaves nothing behind. Records set with it are normal records, saved by the game.

## Good to know

- **Your save.** The mod reads it and never writes to it. Fights, the raid and essences go through the game's own buttons, with their normal length, results and limits, and the game saves them itself. As with any mod, you can make a copy of your save first: **Copy to new slot** in the Modloader.
- **Essences are permanent.** The mod only uses them after you confirm, for one character at a time, and never in the queue. The first amount is the smallest one that should do, so you may need to try the fight again. Trying again is free. The game can stop for a moment while it adds them.
- **Normal battles wait** during a solo fight. FEVER battles are not used up, and the mod does not start a fight during a Demon Gate battle.
- **Lost fights are forgotten when you close the game**, and only those started from the list or the queue count.
- **No network.** The mod sends and downloads nothing.
- **After a game update.** If something the mod needs has changed, it shows a short message and turns itself off. The game keeps working.
- **With the Starlit QoL Toolkit 1.4.1.** No conflict found in our tests. Do not run its Auto Angels and this queue together: the last one started takes over and can cut the other one's fight short.

## Problems

[Open an issue](https://github.com/Matthieu1999/starlit-angel-roster/issues), for a problem or an idea. Pull requests are turned off. Say which versions of the game, the Modloader and the mod you have, and what you clicked. The newest file `game-<date>.log` in `Documents\Starlit Archive Modloader\Logs` helps, but it can contain your Windows user name or Steam ID: remove them before you share it.

Please do not report problems with this mod to the game's developer.

## For developers

Plain JavaScript, no dependency, no build step. The tools need Windows, Edge or Chrome, Node.js 22 or later (used with 26) and your own copy of the game.

| Command | What it does |
|---|---|
| `node --test test/roster.test.mjs` | Tests the logic on invented data. |
| `node tools/check-save.mjs <app.asar> <copy of save.json>` | Compares every estimate with the game's. |
| `node tools/check-screen.mjs <app.asar> <copy of save.json>` | Plays the screen with real fights in a separate browser. |
| `node tools/release.mjs <app.asar>` | Checks that no game file or personal data is included, then builds the ZIP in `dist/`. |

Always use a **copy** of your save. After a game update, follow [the checklist](docs/game-update-checklist.md). [PROJECT_MEMORY.md](PROJECT_MEMORY.md) explains how the mod and the game work together.

## Licence and credits

The code of this mod is under the [MIT licence](LICENSE). That licence does not cover the game.

Made by **Matthieu1999**, also known as **Darkkidness**: two names of the same person.

This is a fan project. Not affiliated with, endorsed or supported by Prismaiden. *Starlit Archive: Idle Collector*, its characters and its artwork, including what the screenshots show, belong to their owners. The mod contains no game file: it reads pictures and names from your own installation.
