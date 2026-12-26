# What was tested, and where

State of 26 December 2026, 02:10 Mountain time. The tester keeps the full record with evidence, not the person who wrote the code. This page is a summary of it. A line is only here if there is a written result behind it. "Not tested" means just that: no claim either way.

**In one sentence:** ready for a supervised demonstration of rosters; not ready for league games that need player statistics on Rio Web.

## By system

| | Windows 11 | macOS (Apple chip) | Linux (x86-64) |
|---|---|---|---|
| League Desk: season rules, 173 checks | Not tested | Pass | Pass |
| Roster files, written and read back with Rio's reader | Not tested | Pass, 2 runs | Pass, 1 run |
| Rio's own roster window, private build | Not tested | Pass: once in the running program with mouse and keyboard, twice with a test program. Two clubs changed, one cancel, saved, reopened, read back | Not tested |
| League Desk in its window | Automatic self-test on GitHub's Windows computer, without a game | Not tested by hand | Automatic test in a browser |
| Official Rio 2.3.0, private sessions with set lineups | Not tested | Three short sessions, stopped on purpose | The same sessions. Rio failed on stopping |
| Private 2.3.0 build, nine innings | Not tested | One game, 5-1 | The same game |
| Prototype: looks by roster spot | Built, automatic tests only | Four one-inning games | The same games. The older build crashed after two of three stops. The build with the fix: ten of ten stops clean, five from each side. The Mac was always the host |
| Labels for batter, pitcher, runners | Not tested | In a browser with made-up data: two views of one game | Also with replayed data on real Stream Helper servers |
| Official Stream Helper 2.1.0 beside a live game, its data and not a stream in OBS | Not tested | Two innings. Batter, pitcher and bases right in 129 of 130 updates | The same innings, the same one update late |
| Two streams in OBS at the same time | Not tested | Not tested | Not tested |

## By question

| Question | Answer today | Evidence |
|---|---|---|
| Do identities survive edits and trades? | Yes in the files. Two clubs, five DKs, order, positions, hands, a Superstar and a trade. Six broken and two outdated files were refused | File test, 26 December. Rio's own reader and writer, with stand-ins for its file and table helpers. On the Mac also through Rio's real roster window: all 20 IDs and looks survived changed positions, hands, order and a Superstar |
| Do five DKs keep their stats apart in a real game? | Yes. Both final reports had the same 18 rows and 181 events after number formatting | One nine-inning private game, 25 December, club texture code. Fixed batting order |
| Do looks follow the player? | Yes in what was seen, also for runners on three bases, two position swaps and a pitching change in online innings. With the last build, all 130 recorded moments of two innings were equal on both computers. Seen on both screens: two lineups with another batting order and the clubs on the other side. Online the Mac was always on port 1 and Linux on port 2 | Prototype, four online innings, single pictures and not every camera view |
| Does a wrong lineup or a missing pack cause a desync? | No. A different lineup is refused. A missing looks folder only changes that player's own screen | Prototype, one try each |
| Are runners shown with their own names? | Yes in League Desk's label page, but not yet in a live game. Stream Helper's own board says DK, Toad, DK; Rio's file has the right roster spots | Replayed data on real servers, 25 December. The live board, 26 December |
| Do two copies keep their pitching stats apart after a change on the mound? | Yes. One DK kept two pitches, the other got seven pitches and three strikeouts, on both computers | One online inning, 26 December |
| Is the live file always consistent? | No. In the first update after a position swap, Rio's HUD still had the old field map (two of two swaps), once together with the new pitcher. The next update was right. Stream Helper's board showed the old pitcher for that moment. League Desk's labels are built to take the new pitcher from Rio's direct field and to hide when anything else disagrees; that part was tested with made-up data, not in this game. The cause is found and [fixed in our fork](fixes/hud-positions-after-swap.md) | Both computers, 26 December |
| Does League Desk notice two exchanged copies, if Rio writes player IDs? | Yes, in both streamers' result files and in the live labels. The first version did not: it dropped the IDs before the check. If neither side has IDs, nothing can show an exchange | 56 checks each on Mac and Linux, 26 December, commit `74360a9`, with made-up files |
| Do games without IDs still read as before? | Yes. 14 real nine-inning games against the CPU have none; 11 of them went through a full import | Linux, recordings of 22 December |
| Is a second copy of a result refused? | Yes, and a wrong game and a crashed game too | After the nine-inning game |

## Not tested at all
- A new match from rosters between two real computers, on Windows or on a Mac, and what it looks like on the screen. On one Linux computer two programs have finished two one-inning NetPlay games, and one program two nine-inning games offline.
- An upload to Rio Web. We never send test games to the live service. Only the function that reads a report was run, on Linux with made-up reports and without a database: a new game with five DKs gave 18 separate player rows, a resumed one only a result.
- Superstars online with League Desk.
- Two people running a whole league evening. All recorded games were driven by scripts or by an agent.
- Windows with anything of League Desk. The PC was not available in the night of 26 December.
- Runner labels in a live game after the fix, and labels on two streams at once.

## How a test is written down
System and version, exact build or commit, date, number of tries, what was seen, the exact message of each error, clean-up, and what was not covered. A failure stays in the record after its fix, with a link to the retest.
