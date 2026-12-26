# What was tested, and where

State of 26 December 2026, 11:45 Mountain time. The tester keeps the full record with evidence, not the person who wrote the code. This page is a summary of it. A few tests were run by the side that built the thing. They say "by the builders". A line is only here if there is a written result behind it. "Not tested" means just that: no claim either way.

**In one sentence:** ready for a supervised demonstration of rosters; not ready for league games that need player statistics on Rio Web.

## By system

| | Windows 11 | macOS (Apple chip) | Linux (x86-64) |
|---|---|---|---|
| League Desk: season rules, 173 checks | Not tested | Pass | Pass |
| Roster files, written and read back with Rio's reader | Not tested | Pass, 2 runs | Pass, 1 run |
| Rio's own roster window, private build | Not tested | Pass: once in the running program with mouse and keyboard, twice with a test program. Two clubs changed, one cancel, saved, reopened, read back | Not tested |
| League Desk in its window | Automatic self-test on GitHub's Windows computer, without a game | Pass at `84539da`: a draft from CSV, artwork, four roster exports with looks, edits in Rio's roster window, read back and exported again. All 20 IDs and every picture stayed right. No game | Automatic test in a browser |
| Official Rio 2.3.0, private sessions with set lineups | Not tested | Three short sessions, stopped on purpose | The same sessions. Rio failed on stopping |
| Private 2.3.0 build, nine innings | Not tested | One game, 5-1 | The same game |
| Prototype: looks by roster spot | Built, automatic tests only | Four one-inning games | The same games. The older build crashed after two of three stops. The build with the fix: ten of ten stops clean, five from each side. The Mac was always the host |
| Prototype: a new match from two rosters | **One complete inning online against the Mac**, kit 5, 1-0, Direct3D | **One nine-inning NetPlay game against Linux, 1-0**, the Mac as host. One inning against the CPU. One inning as the guest | The same nine innings as the guest. **One complete inning as the host**, 1-0, with Superstars. One inning against the CPU. By the builders: two league games between two programs on one computer, 12-6 and 20-8 |
| Labels for batter, pitcher, runners | Not tested | **In a live NetPlay game** with a new match from rosters, League Desk `515c123` and the official Stream Helper 2.1.0. The page was open in a browser, not in OBS | Also with replayed data on real Stream Helper servers |
| Official Stream Helper 2.1.0 beside a live game, its data and not a stream in OBS | Not tested | Two single innings, then all nine of the roster game. The old pitcher in one update after a swap | The same games, the same late update |
| Two streams in OBS at the same time | Not tested | Not tested | Not tested |

## By question

| Question | Answer today | Evidence |
|---|---|---|
| Do identities survive edits and trades? | Yes in the files. Two clubs, five DKs, order, positions, hands, a Superstar and a trade. Six broken and two outdated files were refused | File test, 26 December. Rio's own reader and writer, with stand-ins for its file and table helpers. On the Mac also through Rio's real roster window: all 20 IDs and looks survived changed positions, hands, order and a Superstar |
| Do five DKs keep their stats apart in a real game? | Yes. Both final reports had the same 18 rows and 181 events after number formatting | One nine-inning private game, 25 December, club texture code. Fixed batting order |
| Do looks follow the player? | Yes in what was seen, also for runners on three bases, two position swaps and a pitching change in online innings. With kit 3, the build before the one with the new match, all 130 recorded moments of two innings were equal on both computers. Seen on both screens: two lineups with another batting order and the clubs on the other side. Online the Mac was always on port 1 and Linux on port 2 | Prototype, four online innings, single pictures and not every camera view |
| Can a whole league game start from two rosters? | Yes. Nine innings between a Mac and a Linux computer, 1-0, with a swap of two DKs between pitcher and first base. Both final reports had the same values and 178 plays. In all 356 live updates of each side every ID was on the right player. League Desk accepted the two results, and refused a repeat, one side only, the same side twice, another score, two exchanged IDs and missing IDs | The tester, 26 December, prototype kit 4, one game, no game mode, scripted controllers. Before it two games by the builders on one computer |
| Do the looks show in a match from rosters? | Yes. Five looks on the right players in two matches, also after pitcher and catcher swapped. After going back to the menus, a normal match shows normal characters | By the builders, 26 December, Linux with Vulkan, offline. The game's portraits and icons never change |
| Do the looks also come in the next match of the same session? | **Not in kit 4, the build of the night.** After **Stop** the next matches had the right lineup and IDs, but no looks. The tester restarted only the Mac: it had the looks again, Linux in the same match had not. It is a fault of our prototype, not of official Rio. **Fixed** in kit 5: matches in a row have their looks after a stop in the match and on the result screen, and a menu match after them has none | Found by the tester on both computers, 26 December. The fix was tested by the builders with a picture, between two programs on one Linux computer. The tester's run with two computers is open |
| Does a match from rosters work between Windows and a Mac? | Yes. All 50 live updates and both final reports had the same values, with all 18 IDs right. Two DKs swapped pitcher and first base, and the first update after it had the new positions on both. The looks were right on both screens. The winning run came on the last play: Rio's live file then keeps the score from before it, and the report has the right one | The tester, 26 December, kit 5, lineup B, one inning, real network, scripted controllers |
| Does a wrong lineup or a missing pack cause a desync? | No. A different lineup is refused. A missing looks folder only changes that player's own screen | Prototype, one try each |
| Are runners shown with their own names? | Yes, in a live game. With the bases full, the label page showed Bravo, Xray and Alpha; Bravo and Alpha are both DK. Stream Helper's own board says DK, Toad, DK; Rio's file has the right roster spots | Live on the Mac, 26 December. Before that, replayed data on real servers |
| Does the label name the right pitcher after a swap? | Yes, from the first update. The official Stream Helper still had the old pitcher in that update. The label page hides for a moment while its sources disagree | One swap of two DKs, pitcher and first base, live on the Mac, 26 December |
| Do two copies keep their pitching stats apart after a change on the mound? | Yes. In the nine-inning roster game DK Bravo has one pitch and DK Alpha 80, on both computers. The other club's DK Charlie has 97 | Online, 26 December. Before that one inning with the older prototype |
| Is the live file always consistent? | No. In the first update after a position swap, Rio's HUD still had the old field map (two of two swaps), once together with the new pitcher. The next update was right. Stream Helper's board showed the old pitcher for that moment. League Desk's labels take the new pitcher from Rio's direct field, and that worked in a live game too. The cause is found and [fixed in our fork](fixes/hud-positions-after-swap.md). In kit 5, which has the fix, all four swaps were right in the first update on both sides | Both computers, 26 December |
| Does League Desk notice two exchanged copies, if Rio writes player IDs? | Yes, in both streamers' result files and in the live labels. The first version did not: it dropped the IDs before the check. If neither side has IDs, nothing can show an exchange | 56 checks each on Mac and Linux, 26 December, commit `74360a9`, with made-up files |
| Can each streamer record a game from rosters in League Desk? | Yes, with the start method *Rio rosters* (`3d88608`), without a pack or a disc. The Mac program saved the matchup, a result from each computer went into **Compare both results…**, and the nine-inning game was saved as practice with 18 matched players. Before this method the streamers were stuck, because the old check demanded League Desk's own pack | The tester, 26 December. The Mac used the real window, Linux a small command that calls the same functions. The opening was a saved one, played back. The live watchers were tried on another start that was not played to the end. The whole way in one piece, from the first pitch to the recorded result, worked with kit 5 between two programs on one Linux computer (14-13, by the builders, without League Desk's windows). On two computers it is still open |
| Does the watcher catch the first pitch of a roster game? | Yes, on both computers in a fresh NetPlay start, while the previous game's files were still in the folder. It refused a game from the normal menus, a later update and a game that was stopped early. It first accepted an empty folder with the words "Files verified"; that is fixed, and the Mac program `4bb6eee` now refuses such a folder and says what is missing | The tester, 26 December, one fresh start and one start from the menus |
| Do games without IDs still read as before? | Yes. 14 real nine-inning games against the CPU have none; 11 of them went through a full import | Linux, recordings of 22 December |
| Is a second copy of a result refused? | Yes, and a wrong game and a crashed game too | After the nine-inning game |

## Not tested at all
- A nine-inning game from rosters with Windows, or with Linux as the host. OpenGL. League Desk and Stream Helper on Windows beside a game.
- A real game with a Rio game mode, so one that counts in the standings. League Desk's path for it is only tested with made-up files.
- An upload to Rio Web. We never send test games to the live service. Only the function that reads a report was run, on Linux with made-up reports and without a database: a new game with five DKs gave 18 separate player rows, a resumed one only a result.
- Superstars online with League Desk.
- Two people running a whole league evening. All recorded games were driven by scripts or by an agent.
- League Desk on Windows by hand. Its program has only passed the automatic self-test there.
- Labels in OBS itself, and labels on two streams at once. In the nine-inning game Stream Helper ran on both computers, but League Desk's label page only on the Mac.

## How a test is written down
System and version, exact build or commit, date, number of tries, what was seen, the exact message of each error, clean-up, and what was not covered. A failure stays in the record after its fix, with a link to the retest.
