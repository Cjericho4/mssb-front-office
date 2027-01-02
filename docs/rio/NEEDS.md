# What we need from the Rio developers

Sorted by importance for a league night. Each entry says what we need, why, and how we would both notice that it works. "Decision" means that we only need an answer, not code.

## 1. A match from rosters that counts as a new game
**Since Rio 2.3.2 (30 December 2026) this exists: Quick Match.** Read in the code: a new Game ID, and `"Loaded from HUD": 0`. Front Office can [set up and read such a game](../../tools/clonemaker/app/docs/rio-rosters.md). We have not played one with it yet. What is still open from this point: whether all 18 stat lines arrive in the database, and the rules that the lobby does not check. The text below is from before the release.

*We have a private prototype of this. It finished a nine-inning NetPlay game between a Mac and a Linux computer: [new-match](fixes/new-match.md). It shows that it can be done, and what is left to decide. It is not a finished feature.*

**Need:** the lobby starts a match from two saved rosters. The match has a new Game ID and `"Loaded from HUD": 0` in the HUD and the stat files.

**Why:** in the public server code (`app/views/populate_db.py` at `a4f442e`), a game with `Loaded from HUD: 1` is recorded as a result in `GameHistory`. The rows for the game, its players and its events are skipped. Both ways answer `OK`, so the client cannot see the difference. With Fast Reset, a league game would therefore have no player stats there. We ran only this function, with made-up reports and with one finished game of the prototype, on our own computer; we have never sent a game.

**Works when:** a finished match from rosters has all 18 stat lines in a test database, and a game resumed after a crash is still marked as resumed.

**Decision:** which menu rules does the lobby check itself? The menus do not run, so character and stadium bans, "Default Competitive Rules" (drop spots with Superstars), Auto Superstar and the night version of Mario Stadium have no effect today.

## 2. The roster format, fixed
**Need:** a statement that `Roster Format: 1` is stable, and names for five things that we already write as extra keys.

| What | Our key today | Remarks |
|---|---|---|
| Permanent player ID | `Player ID` | UUID, created once by the league |
| Name and number of the person | `Player Name`, `Jersey Number` | Text. For labels and texture packs |
| Uniform | `Home Uniform`, `Away Uniform` | A name, never a path. Without the second, the first counts for both. Until January 2027 we wrote `Look` and `Away Look` |
| Texture pack | `Texture Pack` with `Name` and `SHA256` | So that the lobby can say what is missing |
| Reserve | `Bench` | A list of its own. The reader refuses a tenth entry in `Players` |

**Why:** the reader keeps unknown keys, which is excellent. But two tools with different names for the same thing would be worse than none.

**One bug to fix with it:** in the roster window, `SetCharacter` keeps the unknown keys when another character is picked for a spot. The new character then has the ID and uniform of the old player. Rio 2.3.2 still does this (`RosterManagerDialog.cpp:925`). Front Office notices this when it reads the file back and refuses it, but other tools will not. Clearing the keys, or asking, solves it. In our test this happened every time (four of four), and Front Office refused all four files. A small branch with a solution is ready: [`roster/clear-player-keys`](fixes/roster-clear-player-keys.md).

**One wish for the window:** show `Player Name` and `Jersey Number` beside the character. With three DKs in a club the window shows "DK" three times, and after a swap nobody can see who is who. This is ready too: [`roster/show-player-names`](fixes/roster-show-player-names.md).

**Works when:** a file written by Front Office, opened, changed and saved in Rio comes back with the same IDs on the same people.

## 3. The player ID in HUD, stat files and database (later, together)
Your phase 1 keeps the stat file as it is, and that is fine for us: Front Office can join the roster spot to its own ID, as it does today. This point is for the step after it.

**Need:** the field from point 2 copied to each `Away Roster N` and `Home Roster N`, in the HUD, the decoded HUD and the final files. In the database, one nullable column on `character_game_summary`.

**State in 2.3.2:** the files have no ID. Front Office goes by the batting order. Two copies with the same hands that trade both spot and position before the game cannot be noticed, so it asks the players to check.

**Why:** the position in the roster never changes during a game, so the client can copy the ID straight from the loaded roster. Every batting, pitching, fielding and event row on Rio Web already links to `character_game_summary`. An extra key in the report does no harm today: in our test with the function above, a `Player ID` in the report was simply not used.

**Decisions:**
- What happens if the ID is missing? We suggest: the game counts as before, without a league player.
- What if one ID appears twice in a match? We suggest: the lobby refuses to start.
- Who checks that the player was on that club on that day? We suggest: Rio Web, from its log of picks and trades.
- Does a game resumed after a crash keep its player stats? Today it loses them. For a league this matters more than for casual games.

**Works when:** two DKs of one club change field positions in a game, and their stats stay apart in the stat file and in the database.

## 4. A place to test without touching real stats
**Need:** a test server, or a test game mode whose games are accepted and then thrown away, and somebody who can look at the received data with us.

**Why:** we never send test games to the live service, so the last step of every league game is unproven from our side: the upload, the check of the rules, and the player stats on the website.

**Works when:** one league game with Superstars and duplicate characters is played on two computers, uploaded, and found complete.

## 5. Textures by roster spot
**Need:** an opinion on [two ways](HELP.md#4-looks-that-follow-a-player) to give each copy of a character its own textures from the roster, together with VicklessFalcon, who wrote the code in gecko pull request 26.

**Decision:** a texture code with a table for the 18 roster spots, which works in a prototype, or no code at all, with the texture cache telling the players apart by memory address, which we have only read about in the source.

## 6. Stream Helper: who is on base
**Need:** nothing that blocks us. A wish for matt-gree: the roster spot of each runner in the scoreboard state, next to the character name.

**Why:** Rio's HUD has the spot of every runner. Stream Helper reads it, looks up the character and drops the spot, so three DKs on base are three times "DK". Front Office can work around this for its own labels by reading the HUD. Every other layout can not.

**Works when:** three copies of a character on three bases show three different names, and the names go away when the bases are empty.

## 7. Timing
**Decisions:** will phase 1 come on 2.3 or on the new Dolphin base (2612)? Which release should a league wait for? Our changes exist for 2.3.0. Texture loading was rewritten on the new base, so the looks need a port.

## Your seven questions
| Question | Our answer today | Still yours to decide |
|---|---|---|
| Q1. Can a new match set chemistry stars? | Yes. Shown offline with a small patch, 5 and 2 stars as in the menus instead of 0 and 0 | Whether to take the patch |
| Q2. Fast setup for local games? | Yes, please. It is the easiest way to practise and to test | When |
| Q3. Which leagues test phase 1? | We can test with a made-up season of 14 clubs at once. A real league needs its commissioner's word | The league and its mode. For each rule that only the menu knows today: does the lobby check it, or refuse the mode? |
| Q4. Which release? | Rosters do not touch NetPlay, so they could go first. The lobby part fits the new base better, because that changes the NetPlay packets | The release |
| Q5. Who hosts texture packs? | Start without hosting: a look name, a hash, and a warning if the pack is missing. Accept only PNG files with known texture names | Host, approval, size limit |
| Q6. The same logo on both teams? | Our proposal: give one team another slot, and save the team name separately, because the logo also decides the name in the files. Not seen in a game yet; we only tested that two rosters with the same logo are saved correctly | The rule for who moves |
| Q7. Roster loading in Rio Web's phase 4? | One roster format for both | Matt: is the fetch still planned for phase 4, who owns the shared format, and does loading a file without the server stay possible? |
