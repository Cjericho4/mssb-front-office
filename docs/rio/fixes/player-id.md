# A permanent player ID in the HUD and stat files

## Problem

A league with three DKs needs to know which DK hit the home run. The files say only `CharID` and `Roster N`. `N` is the place in this game's batting order, so it is a different player in the next game. After a trade, even the team doesn't help.

## How it works now

At commit `97f49f67` (branch `roster-manager`):

- A roster entry can have keys that the client doesn't know. `ReadPlayer` (`MSB_Roster.cpp:96`) keeps them in `Player::unknown_fields`, and `WritePlayer` (line 114) writes them back. A `"Player ID"` there is kept, but not used.
- `StatTracker::getHUDJSON` (`MSB_StatTracker.cpp:1423`) and `StatTracker::getStatJSON` (line 1071) write 18 entries, `"Away Roster 0"` to `"Home Roster 8"`. An entry is a row of the game's roster. It stays the same player for the whole game. Only `"Fielding Position"` changes.
- Boot To Match builds those rows in batting order. So in a match from rosters, `Roster N` is entry `N` of the roster's `"Players"`.
- Fast Reset reads the HUD with `LoadStateFromHudJson` (`MSB_HUDStateLoader.cpp:118`), which takes the keys it knows.

Rio Web, `app/views/populate_db.py` at `33f1566`: `process_game` (line 344) reads each player's values by name, so one more key does nothing.

## Change, and what was rejected

`"Player ID"` goes from a roster entry to the same player's entry in the HUD file and the final stat files.

1. `MSBNewMatch::BuildState` puts the IDs into the match state next to the characters.
2. When the match starts, the stat tracker works out who should be in which row: `MSBQuickMatchCodeBuilder::MSB_GetRosterRows`. It uses the position, as Boot To Match does for the stamina, so equal characters stay apart.
3. At the first at bat, `StatTracker::initPlayerIDs` compares all 18 characters with the ones in the game. If one is wrong, for example because the codes were off and the match was set up in the menus, the game gets no IDs.
4. Both writers add the key if the player has an ID.
5. Fast Reset reads the key back from the HUD, so a resumed game has the IDs again. In NetPlay the server sends one HUD to everyone, so everyone resumes with the same IDs.

**NetPlay.** Each client writes its files with the IDs from its own copy of the rosters. Before the start, all clients compare a checksum of the IDs with the host's. If they differ, the game doesn't start and the chat says "player 1's player IDs". See the new match document.

**Rosters come from other people**, so:

- Only a UUID in the usual form is copied, in lower case. Anything else is left out with a line in the log: other text, numbers, the nil UUID. The match still starts.
- The same ID twice in one match is refused, also across the two teams and with different case.
- A HUD with the same ID twice still resumes, but without any IDs.

**Games without IDs** write the same files as before. There is no empty key.

**Rejected:**

| Idea | Why not |
|---|---|
| Use `CharID` for it | Character stats and existing tools rely on it |
| A list of IDs at the top of the file | Every reader would have to join it. In the entry it can't get out of step |
| Match by character | Two DKs |
| Keep the IDs only in the client | A crash would lose them, and the server would never see them |
| An empty key for players without an ID | It would change the files of every normal game |
| Refuse a match with one bad ID | A typing error should not stop a game. Say if you want it stricter |

## File format, with an example

In a roster, as Front Office exports it:

```json
{"CharID": 13, "Player ID": "b4a39a06-19ef-47ed-bba0-d24457d40a7e", "Player Name": "Baby Mario"}
```

In `hud.json`, `decoded.hud.json` and all stat files (final, quit, crash), after `CharID`:

```json
"Home Roster 5": {
  "Team": "1",
  "RosterID": 5,
  "CharID": 13,
  "Player ID": "b4a39a06-19ef-47ed-bba0-d24457d40a7e",
  "Superstar": 0
}
```

36 characters, lower case, `8-4-4-4-12`. Optional for each player. Names, numbers and looks are not copied.

## How to test it, step by step

1. Start a match from two rosters that have `"Player ID"` in every entry. See "How to test it" in the new match document.
2. Throw one pitch. Each `"Roster N"` in `HudFiles/hud.json` has the ID of entry `N` of that team's roster.
3. Pause as the fielding team and swap the pitcher with another player. Throw another pitch. The two positions changed, the IDs did not.
4. Kill Rio, as in a crash. Start it again, turn on Fast Reset and start the game. `"Loaded from HUD"` is 1 and the IDs are the same.
5. Put the same ID on two players and start a new match. The menus appear, and the log says which batter it is.
6. Play a normal match from the menus. There is no `"Player ID"` in the files.

Unit tests: `ninja unittests`, or `MSB_PlayerIDTest` alone.

## Tested

Linux x86-64, 26 December 2026, original US disc. Offline, without a network, no video output. "Base" is `97f49f67` unchanged. The prototype is Rio 2.3.0 plus this branch.

| Test | Build | How often | Result |
|---|---|---|---|
| Complete one-inning game with two equal characters on each team. The pitcher and the shortstop swapped after the first pitch | Prototype | 1 | 92 HUD files and 2 stat files: every ID on the right row. The new pitcher's 13 pitches are on the new pitcher's ID |
| Three DKs on one team and two on the other, IDs from an unchanged Front Office export | Prototype | 1, three pitches | 14 files, every ID on the right row |
| `kill -9` after a position swap, then Fast Reset | Prototype | 1 | "Loaded from HUD" 1, new Game ID, all IDs and positions as in the HUD |
| Fast Reset in the bottom of the first with batters 9 and 2 up | Prototype | 1 | The same |
| No rosters: the same match without any input, so that both builds see the same frames. HUD and stat files compared byte for byte after blanking the Game ID, the version and the times | Base 2, prototype 2 | 2 pairs | 52 files, 1,110,783 bytes, no difference. No "Player ID" |
| The one-inning game from rosters, then back to the menus and a second match set up there, in one session | Prototype | 1 | The second match has the menu's order, "Loaded from HUD" 0, another new Game ID and no player IDs |
| The same ID on two teams, once in capitals | Prototype | 1 | The match is refused, the log names the batter, and the game stays in its menus |
| Rio Web's import code (`33f1566`) with an empty local database | Stat file with 18 IDs | 1 | `process_game` returns OK. 18 player rows with the values of the file. The ID is ignored |
| Unit tests: valid and bad IDs, repeated IDs, both sides, every batter in both halves | Prototype | 1 | All 37 test programs pass, with 6 new tests for this |

**NetPlay**, on 26 December 2026: two Rio programs on one Linux computer, connected directly, without any other network. The build is Rio 2.3.0 with this branch, the looks and some fixes. It only knows a private server. A stand-in for it accepted the two made-up accounts.

| Test | How often | Result |
|---|---|---|
| A match from rosters until the game was over, with the pitcher and the third baseman swapped on the way | 1, and 1 without a swap | On both sides every row has the same, right ID in all HUD and stat files. The 32 pitches are on the new pitcher's ID |
| The guest has two DKs in another order, so that only the IDs, positions, captain and looks differ | 2 | No start. The chat names the player IDs |
| The guest is killed, once after a swap. Then Fast Reset | 2 | The IDs are on the same rows on both sides |
| The files of a nine-inning start and of a finished game in Front Office, which compares the IDs with its own lineup | 1 each | Accepted |
| A nine-inning league game until it was over, with a swap of two outfielders and a new pitcher after the first inning. Each side saves its result from its own files, and Front Office compares the two | 2 games: 12-6 after nine innings, 20-8 after five by the mercy rule | Recorded as practice games. All 18 lines are on the right player, with four DKs and three Toads in the lineup. Pitches, hits, RBI and strikeouts, counted again from the single plays, are the same (223 and 181 plays). The new pitcher's 69 and 32 pitches are on the new pitcher's ID |
| The same two results with something wrong: one side only, one side twice, another score on one side, or the IDs of two DKs exchanged in both | 1 each per game | Refused |

## Not tested and open questions for the Rio developers

Not tested:

- NetPlay between two computers.
- Windows and macOS.
- Rio Web's own upload address, and its database with a column for the ID.
- The IDs in other tools that read these files.

Questions:

1. Is `"Player ID"` the name you want? It is our proposal. The key is in one place in the client.
2. A UUID, or a number from Rio Web later? A UUID works before the server knows about leagues.
3. A resumed game stores only its result on the server. With IDs its player stats would still be lost. Should the server join the two parts of a game?
4. Should an upload check that the ID was on that manager's roster at that time?
5. In the roster window, choosing another character keeps the keys it doesn't know. The new character then has the old player's ID. Clear them, or ask?
6. The running game that the client posts to the server has no IDs. Do live pages need them?
7. Should a bad ID stop the match instead of being left out?

## Where it is

Client: branch `private/new-match`. Not pushed. It needs the new match commits before it.

- `40e09f8333` Record permanent player IDs in the HUD and stat files. Line numbers are from here.

| File | Lines | What |
|---|---|---|
| `Source/Core/Core/MSB_PlayerID.h`, `.cpp` | all | The key, the check |
| `Source/Core/Core/MSB_StatTracker.cpp` | 197-200, 249-250, 1143-1144, 1521-1522, 2068-2089 | Takes the IDs at the start, writes them |
| `Source/Core/Core/MSB_GenerateQuickMatchSetupGeckoCode.cpp` | 806-843 | Who is in which row |
| `Source/Core/Core/MSB_HUDStateLoader.cpp` | 36-56, 256, 310, 347 | Reads them from a HUD |
| `Source/Core/Core/MSB_NewMatch.cpp` | 63, 107-118 | Takes them from the rosters, refuses repeats |
| `Source/UnitTests/Core/MSB_PlayerIDTest.cpp` | all | 6 tests |

- The NetPlay check: branch `private/league-preview`, commit `b56eed0d14`.
