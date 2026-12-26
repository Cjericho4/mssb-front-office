# What we need from the Rio developers

Sorted by importance for a league night. Each entry says what we need, why, and how we would both notice that it works. "Decision" means that we only need an answer, not code.

## 1. A match from rosters that counts as a new game
**Need:** the lobby starts a match from two saved rosters. The match has a new Game ID and `"Loaded from HUD": 0` in the HUD and the stat files.

**Why:** Rio Web takes only the result of a game with `Loaded from HUD: 1` (`app/views/populate_db.py`, "Resumed games (loaded from HUD) have unreliable character/event data"). With Fast Reset, a league game can never have player stats there.

**Works when:** a finished match from rosters has all 18 stat lines in a test database, and a game resumed after a crash is still marked as resumed.

**Decision:** which menu rules does the lobby check itself? The menus do not run, so character and stadium bans, "Default Competitive Rules" (drop spots with Superstars), Auto Superstar and the night version of Mario Stadium have no effect today.

## 2. The roster format, fixed
**Need:** a statement that `Roster Format: 1` is stable, and names for five things that we already write as extra keys.

| What | Our key today | Remarks |
|---|---|---|
| Permanent player ID | `Player ID` | UUID, created once by the league |
| Name and number of the person | `Player Name`, `Jersey Number` | Text. For labels and texture packs |
| Look | `Look`, `Away Look` | A name, never a path |
| Texture pack | `Texture Pack` with `Name` and `SHA256` | So that the lobby can say what is missing |
| Reserve | `Bench` | A list of its own. The reader refuses a tenth entry in `Players` |

**Why:** the reader keeps unknown keys, which is excellent. But two tools with different names for the same thing would be worse than none.

**One bug to fix with it:** in the roster window, `SetCharacter` keeps the unknown keys when another character is picked for a spot. The new character then has the ID and look of the old player. League Desk notices this when it reads the file back and refuses it, but other tools will not. Clearing the keys, or asking, solves it. In our test this happened every time (four of four), and League Desk refused all four files.

**One wish for the window:** show `Player Name` and `Jersey Number` beside the character. With three DKs in a club the window shows "DK" three times, and after a swap nobody can see who is who.

**Works when:** a file written by League Desk, opened, changed and saved in Rio comes back with the same IDs on the same people.

## 3. The player ID in HUD, stat files and database
**Need:** the field from point 2 copied to each `Away Roster N` and `Home Roster N`, in the HUD, the decoded HUD and the final files. In the database, one nullable column on `character_game_summary`.

**Why:** the position in the roster never changes during a game, so the client can copy the ID straight from the loaded roster. Every batting, pitching, fielding and event row on Rio Web already links to `character_game_summary`.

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
**Need:** the roster spot of each runner in the scoreboard state, next to the character name. This is for matt-gree.

**Why:** Rio's HUD has the spot of every runner. Stream Helper reads it, looks up the character and drops the spot, so three DKs on base are three times "DK". League Desk can work around this for its own labels by reading the HUD. Every other layout can not.

**Works when:** three copies of a character on three bases show three different names, and the names go away when the bases are empty.

## 7. Timing
**Decisions:** will phase 1 come on 2.3 or on the new Dolphin base (2612)? Which release should a league wait for? Our changes exist for 2.3.0. Texture loading was rewritten on the new base, so the looks need a port.
