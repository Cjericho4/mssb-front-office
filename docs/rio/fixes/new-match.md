# Start a new match from two rosters

A prototype for the client. It covers the part of fast setup between "both players are ready" and the first pitch, with a check that everyone in NetPlay has the same match. It has no lobby and no window.

## Problem

Fast setup needs a match that starts from the two lineups in the lobby and still counts as a new game. Today only Fast Reset can boot into a match, and it always resumes one:

- The files say `"Loaded from HUD": 1`. Rio Web then stores the result only, without player stats.
- Boot To Match gives superstars no bonus, and a new match starts with 0 team stars.
- There is no way in from a roster. The state is only ever filled from a HUD file.

## How it works now

At commit `97f49f67` (branch `roster-manager`):

| Step | Where |
|---|---|
| The Fast Reset checkbox reads a HUD into `Gecko::HUDState` | `LocalPlayersWidget::ValidateAndApplyFastReset`, `LocalPlayersWidget.cpp:395`; NetPlay: `NetPlayClient::OnFastResetHUDSelectedMsg`, `NetPlayClient.cpp:1788` |
| The flag for the next boot | `Gecko::setFastResetFromHUD`, `GeckoCodeConfig.cpp:399` |
| Loading the codes adds Boot To Match if the flag is set | `Gecko::LoadCodes`, `GeckoCodeConfig.cpp:191` |
| The state becomes a 336-byte payload in a compiled template | `BuildPayload`, `MSB_GenerateQuickMatchSetupGeckoCode.cpp:380` |
| The match starts: the flag becomes "Loaded from HUD" and is cleared | `MSB_StatTracker.cpp:195` |
| The game gets a Game ID | `StatTracker::generateGameID`, called at `MSB_StatTracker.cpp:203` |

So the client already makes a new Game ID for every booted match. Skipping the menu's Start Game button doesn't matter.

Rio Web, `app/views/populate_db.py` at `33f1566`: `process_game` returns early at line 475 if "Loaded from HUD" is 1.

## Change, and what was rejected

**The call.** `MSBNewMatch::Start(setup)` takes both final rosters, who is away, the stadium, innings, star skills, mercy and player 2's port (none means the CPU). The next boot goes straight to the first pitch. It returns a list of problems and does nothing if there is one. `Cancel()` forgets a match that hasn't started.

**From the rosters:** batting order, positions, hands, superstars, captain, logo.
**Left to the game:** team stars from the chemistry, stamina, and the logo if a roster has none.

**Never both.** Fast Reset and a new match keep separate states. `Start()` refuses while Fast Reset is on. Turning Fast Reset on drops a new match that hasn't started. "Loaded from HUD" still comes from the Fast Reset flag alone, so a new match writes 0.

**For one game only.** The new match is forgotten when it starts, when emulation stops and when the NetPlay session ends.

**NetPlay: the same match for everyone.** The host's codes start the host's match, whatever the others have. With different rosters there would be no desync. But the other computer would write its own player IDs and show its own looks. So:

1. When the host presses Start, the server puts a checksum of each part of its match into the message that announces the codes: away team, controller ports, stadium, innings, Star Skills, mercy, and for both teams the batting order, positions, hands, Superstars, captain, logo, player IDs and looks.
2. Every client compares them with its own match. If a part differs, it answers with the list of parts instead of taking the codes.
3. The host stops the start. Everyone sees who has another match and what differs, for example: "Gwen doesn't have the same match as the host, so the game can't start. Different: player 1's positions, player 1's captain, player 1's player IDs, player 1's player looks."

One side without a match counts as a difference too. Missing pictures don't. The host also refuses to start if nobody is on controller port 1 or on player 2's port. The checksums come from the state that the codes are made from. The rosters themselves are not sent: sharing them is the lobby's job.

**Player looks** (the prototype for textures) start with the match and end when the game goes back to its menus. Otherwise the next match could show them on other players. After a Fast Reset they come back if the HUD has the same players in the same order.

**A fault in the first preview build, fixed since:** if a game was stopped during a match or on its result screen, nobody wore a look in the next match of the same session. The lineup and the player IDs were right. The stat tracker ends the looks when the match's part of the game is unloaded. It lives as long as the program, so in the next game it still remembered the match that was stopped, and dropped the new looks on the first frame. Now it forgets that when a game starts. A stop in the menus never had this fault.

**Boot To Match.** Three changes on top of pull request #24, which the 2.3.0 template has. The payload layout is the same.

1. Superstars get their bonus, through the game's own function.
2. Team stars `0xFF`: keep the chemistry stars, which the code now has the game work out.
3. Logo `0xFF`: keep the logo the game picks for the team.

A Fast Reset never writes `0xFF` in those places. It does get the first change: **superstars now keep their bonus after a Fast Reset.** Nothing else about a resumed match changed in the tests below.

**Refused, with a sentence that a lobby can show:**

| What | Why |
|---|---|
| A roster with anything in `MSBRoster::GetProblems`, or from a newer format | It can't be played, or wasn't fully read |
| Toy Field | It isn't in the table of the stadium screen that Boot To Match uses |
| Mario Stadium at night | Boot To Match loads the day park |
| Innings other than 1, 3, 5, 7, 9 | The menu has no others |
| Player 2 on a port other than 2, 3, 4 | Player 1 is always on port 1 |

**Not applied. The lobby has to do it:**

- Character and stadium bans, rules about duplicates, automatic superstars.
- Codes that change the settings screen, such as Default Competitive Rules.
- Easy batting, auto fielding, auto running, drop spots, and the level of the CPU. They keep the game's defaults. In the test the CPU's level was 2, and 3 after the menus.

**Rejected:**

| Idea | Why not |
|---|---|
| Write a HUD file from the rosters and use Fast Reset | Then it is a resumed game, and nothing tells the two apart |
| A second flag next to `isLoadingFromHUD` with the same `HUDState` | Both could be on, and one could start with the other's state |
| Send the host's rosters to everyone at the start | Then nobody has seen the lineups they agree to. That belongs in the lobby, before "Ready" |
| One checksum for the whole match | It can't say what differs |
| Work out the team stars in the client | Codes that change the chemistry table would not count |
| Add fields to the payload | The unused values of two existing fields are enough |

## File format, with an example

Nothing new. The input is the roster format of the `roster-manager` branch, format 1. The settings are a C++ struct, because the lobby will have its own message:

```cpp
MSBNewMatch::Setup setup;
setup.rosters = {roster_of_player_1, roster_of_player_2};  // final, in batting order
setup.away = 1;       // player 2 bats first
setup.stadium = 0;    // StadiumID, as in the stat files
setup.innings = 5;
setup.star_skills = true;
setup.mercy = true;
setup.player_2_port = 2;  // unset for the CPU
for (const auto& problem : MSBNewMatch::Start(setup))
  ShowInLobby(MSBNewMatch::Describe(problem));
```

## How to test it, step by step

1. Build the branch. It has a last commit marked TEST ONLY that replaces the lobby.
2. In the user folder, make a folder `NewMatch`. Copy two complete rosters into it.
3. Add `match.json`. Port 0 is the CPU:

   ```json
   {"Rosters": ["one.json", "two.json"], "Away": 1, "Stadium": 0, "Innings": 5,
    "Star Skills": 1, "Mercy": 1, "Player 2 Port": 0}
   ```

4. Turn on cheats. If a team has two of the same character, use the Duplicate Characters code, as in a normal match.
5. Start the game. It goes to the first pitch without the menus. Player 1 needs a name in Rio Config to be named in the files.
6. After the first pitch, look at `HudFiles/hud.json`: `"Loaded from HUD": 0`, and the lineups of the rosters.
7. Change `"Stadium"` to 6 and start again. The menus appear, and the log says why.
8. Remove the folder. Rio behaves as usual.

Unit tests: `ninja unittests`, or `MSB_NewMatchTest` alone.

## Tested

Linux x86-64, 26 December 2026, original US disc. Offline, without a network. Without video output, unless a test says otherwise. "Base" is `97f49f67` unchanged. The prototype is Rio 2.3.0 plus this branch.

| Test | Build | How often | Result |
|---|---|---|---|
| Two teams set up in the real menus, against the same teams started from rosters. Each team has two of the same character, eight superstars in all, five changed hands, four swaps on the lineup screen, player 2 away | Menus on base, rosters on the prototype | Menus 1, rosters 2 | At the first pitch these are equal byte for byte: all 18 roster rows, lineup and positions, 9 fielders, pitcher stats, scores and count. Also equal: captains, logos (10 and 7), team stars (5 and 2), 8 superstars. What differs in the match data: the CPU's level, one byte of the settings that has no name yet, and frame counters. What the skipped menus use (cursors, draft screen) differs too |
| First HUD file of both | the same | 1 | Only the Game ID and the added player IDs differ |
| The same without logos in the rosters | Prototype | 1 | The game picks the same logos as in the menus |
| Bowser Castle, player 1 away, 3 innings, star skills and mercy off, two controllers, a DK captain with two more DKs, one roster without a logo | Prototype | 1, three pitches | All rows and settings as in the rosters. Team stars 0, because star skills are off |
| A complete one-inning game against the CPU, with a change of positions | Prototype | 1 | Finished 5-0. "Loaded from HUD" 0 in all 94 files, one new Game ID, the final score and 23 events in the stat file |
| The one-inning game from rosters, then back to the menus and a second match set up there, in one session | Prototype | 1 | The second match has the menu's order, "Loaded from HUD" 0, another new Game ID and no player IDs |
| Fast Reset of a HUD in the bottom of the first (one out, 0-1, 5-0), old and new | Base and prototype | 1 each | Same score, count, order, positions, stars, stamina. Only the rows of the superstars differ: they have their bonus now |
| The same HUD without superstars | Base and prototype | 1 each | Nothing in the match differs. The game's draft data has the unused team stars filled in |
| Fast Reset on while a new match is asked for | Prototype | 1 | The match is refused with a reason. The game resumes with "Loaded from HUD" 1 |
| Rio Web's import code (`33f1566`) with an empty local database | Stat file of the complete game | 1 | `process_game` returns OK: 1 game, 18 player rows, 23 events. Names and game mode were replaced by local ones first. The part before it, `save_game`, refuses games against the CPU and was not used |
| Two complete games from a nine-inning lineup, with two controllers and against the CPU | Prototype with the looks and the NetPlay check | 1 each | 0-0 after twelve innings and 0-5 after nine. Front Office accepts the first HUD, the last HUD and the stat file as a game that started in the menus. Rio Web's import takes the second one: 18 player rows, 143 events |
| Unit tests | Prototype | 1 | All 37 test programs pass, with 12 new tests for this. With the NetPlay check there are 16 |
| The template | Pull request #24 rebuilt with the tools named in the source | 1 | The same words as the 2.3.0 template, so the build is right |

**With pictures**, on 26 December 2026: one Rio program with Vulkan on an RTX 2070, offline, two controllers. The build has this branch and the looks. We looked at screenshots and at still pictures from the recorded video, one every half second to four seconds.

| Test | How often | Result |
|---|---|---|
| A match from rosters in Mario Stadium. Two DKs and two Toads on one team, two DKs and a Toad on the other, five of them with a look of their own | 1, into the second inning | Every look is on the right player: at bat, on the mound, in the field and on base. The Toad and the DK without a look are normal |
| Pitcher and catcher swapped in the pause menu of that match | 1 | Both looks went with their players |
| The other lineup in Bowser Castle, one inning, until the game was over | 1 | The visiting DK wears the other look of that player. The rest is right too |
| Back to the menus after each of the two matches, then a match with a DK and a Toad that stand where players with looks stood | 2 | Nobody wears a look |
| Three matches from rosters in one session, each stopped while it runs | Build before the fix: 2 matches. With the fix: 3 | Before: looks in the first match, normal characters in the second. With the fix: the same right looks in all three |
| Then a match from the menus, with the DK and the Toad batting first and second, where players with looks batted before | 1, with the fix | Both are normal |

The game's portraits, icons and the Swap Positions screen show the normal characters. The looks don't change those.

**NetPlay**, on 26 December 2026: two Rio programs on one Linux computer, connected directly, without any other network. The build is Rio 2.3.0 with this branch, the looks and some fixes. It only knows a private server. A stand-in for it accepted the two made-up accounts.

| Test | How often | Result |
|---|---|---|
| A new match from two rosters: Superstars, equal characters on both teams, one inning, until the game was over | 2 | Both games ended after four innings, 0-0. "Loaded from HUD" 0 and the same Game ID on both sides. All stat files and HUD files have the same values on both, only the times differ |
| The guest has two equal characters in another order | 2 | No start. Both chats name the guest and the four parts that differ |
| The guest has no match | 2 | No start. Both chats say that one side has no match set up |
| A new match from a nine-inning lineup, first pitches | 2 | The same on both. Team stars 3 and 5 |
| A nine-inning league game until it was over. Two outfielders swapped in the second inning, a new pitcher in the fourth | 2 | 12-6 after nine innings, 20-8 after five by the mercy rule. The first HUD, the last HUD and the stat file have the same values on both sides, and so has every HUD file that we kept from both. "Loaded from HUD" 0. Front Office records both games as practice games: its season needs a game mode for a game that counts, and there is none |
| No match on both sides, after a match in the same lobby | 3 | Both are in the normal menus |
| Start with nobody on player 2's port | 1 | Refused, and the chat says why |
| The guest is killed, once after a swap of positions. It joins again, the host turns on Fast Reset | 2 | "Loaded from HUD" 1, the same new Game ID, order, positions and IDs on both sides. The looks are there again (log only) |

**Several matches in one lobby**, the same setup, without video output unless the row says otherwise. The log counts the textures that came from a look, on both sides:

| Test | Before the fix | With the fix |
|---|---|---|
| Stop during the match, then the same match again | 10, then 0 | 10 in each of four matches in a row |
| Stop on the result screen, then another match | 86, then 0 | The second match has 10 |
| Then no match on both sides, and one set up in the menus with a DK and a Toad | not run | 0 |
| After that, a match from rosters again | not run | 10 |
| Stop during a match, then Fast Reset | not run | 10, "Loaded from HUD" 1 |
| The same steps with a picture on both programs, up to the menu match | not run | The right looks on both screens in every match from rosters, a normal DK in the menu match |
| The guest is killed after a swap, then Fast Reset, with a picture | not run | The looks are back on both screens, same score, positions and IDs |

All 44 unit test programs pass. A new test runs the tracker on made-up game memory and fails without the fix.

## Not tested and open questions for the Rio developers

Not tested:

- NetPlay between two computers, through a traversal server, with spectators or with more than two players.
- Windows and macOS. The Visual Studio project files were changed but not built.
- Pictures with Direct3D, Metal or OpenGL.
- Player 2 on port 3 or 4. The payload and the check of the ports have unit tests, a match does not.
- A game mode. In a game mode every client makes the codes itself, so the check matters even more.
- A new match without the test file, because there is no lobby. That a waiting match is forgotten when somebody leaves the lobby was read, and tested as a function.
- Emulation > Reset in a booted match. Then the boot may start the same match again, and nothing would mark that. The looks probably end there, because the match is unloaded without a new start. Fast Reset has the same question.

Questions:

1. Where should a lobby call `Start()`? Our guess: where the server's lineup message arrives, once everyone is ready. The check at the start stays useful, because it compares what will really be booted.
2. Should a lobby refuse a game mode with menu rules, or apply them? The client would need to know them. They are in code tags today.
3. Should the CPU's level, drop spots and the four assist settings be part of a lobby? Boot To Match would need new fields.
4. Is the superstar fix in the same template all right, or should it be a separate release?
5. The menu stops player 2 from taking player 1's captain. This doesn't. Should the lobby?
6. The menu makes the last copy of a character the captain if a team has several. Here any copy can be. Is that fine?
7. The comparison needs a new message (`SyncCodeID::DifferentMatch`) and changes an old one (`SyncCodeID::Notify`). Which release may do that?

## Where it is

Client: branch `private/new-match`, on `97f49f67`. Not pushed.

- `3e1ffea6a8` Boot To Match: refresh the template
- `ea0cc01e5c` Start a new match from two rosters
- `40e09f8333` player IDs (other document)
- `705277d6ed` TEST ONLY: match.json and resume.json

- NetPlay check and looks: branch `private/league-preview`, `56f35c13e7` and `b56eed0d14`. This branch also has the looks, the roster window changes and some fixes. It talks to a private server only.
- After the first preview build: branch `private/league-preview-fixes`, `4d737548cd` positions after a swap and `0598dfcc93` looks after a stop.

The comparison of old and new Fast Resets used `private/new-match-before`: the base plus the resume file. Line numbers are from `40e09f8333`.

| File | Lines | What |
|---|---|---|
| `Source/Core/Core/MSB_NewMatch.h`, `.cpp` | all | The call, the checks, the state |
| `Source/Core/Core/GeckoCodeConfig.cpp` | 198-205, 408-444 | Adds the codes; keeps the two apart |
| `Source/Core/Core/MSB_GenerateQuickMatchSetupGeckoCode.cpp` | 46-195, 508-511, 564-565 | The template, and the two `0xFF` values |
| `Source/Core/Core/MSB_StatTracker.cpp` | 201-203 | Forgets the match when it starts |
| `Source/UnitTests/Core/MSB_NewMatchTest.cpp` | all | 12 tests |

Boot To Match: branch `new-match`, three commits on pull request #24 (`8200260`): `a9d84b6` superstars, `f73a4a6` chemistry stars, `984e979` logo. Built code: `codes/new-match.txt`.
