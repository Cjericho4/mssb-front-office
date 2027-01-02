# Quick Match and Rio rosters

Project Rio 2.3.2 can save a team as a **roster** and start a new NetPlay game from two of them. Rio calls that **Quick Match**. Front Office writes the rosters, gives both players the steps, and reads the result.

What is **read in Rio's code** (release 2.3.2) and what is **tested in a game** is listed [at the end](#what-is-known-and-from-where). No Quick Match of the released 2.3.2 has been played with Front Office yet.

## Play a game with Quick Match

### For the organizer

1. Check the league's Game Mode first. It needs the tag **Quick Match Allowed** (ID 428). Whoever manages the mode has to add it. Without it, nobody can start, and Rio says: *This Game Mode doesn't allow Quick Match.* A practice game needs no Game Mode.
2. **Schedule → Set up game.** For **Start game** choose **Quick Match**. Check names, controllers, logos, stadium, settings and one captain for each club. Confirm the lineup.
3. Select **Save matchup…** and give the file to both players. There is no pack to build, and nobody needs the disc in Front Office.
4. After the game, select **Compare both results…** and open the two files that the players send you.

Rio does not check the other rules of your mode in a Quick Match. Its window says so: *Game Mode rules for rosters and settings aren't checked here.* Check Superstars, copies and settings yourself.

### For the players

You need Project Rio 2.3.2, Front Office and the file `Matchup.json` from the organizer.

1. Open Front Office and select **Open matchup…**. Choose the file. You see both lineups and the steps below, with the names and settings of your game.
2. In Rio, select **Rosters** in the toolbar, then **Open Rosters Folder**. In Front Office, select the **Save … for Rio…** button of your own club and put the file in that folder. Replace an older file with the same name. In Rio, select **Refresh**.
3. The host opens the lobby, chooses the Game Mode, assigns controller ports 1 and 2, turns on **Quick Match Set-up**, and sets home team, stadium, nine innings, Star skills and Mercy.
4. Both choose their club in the list next to their name and compare **both** lineups with Front Office. Do not change the lineup in the lobby. **Reset** brings the saved one back. Then select **Ready**. Every later change takes both Ready marks away.
5. Before the host selects **Start**, both select **Capture opening…** in Front Office, then **Watch first pitch…**, and choose Rio's user folder. In Rio, **File → Open User Folder** shows where it is. Wait for **Rio folder found and lineup checked**.
6. Play. After the last out, select **Save result for organizer…** and send the file to the organizer.

A practice game against the CPU works on one computer: put both clubs in the folder and select **Rio Config** in Rio's toolbar. Choose your account as **Player 1** and **No Game Mode Selected**. Under **Local Quick Match**, turn on **Quick Match Set-up**, choose **Player 1 vs. CPU**, the settings and both clubs, then start the game from Rio's game list. Turn **Quick Match Set-up** off afterwards. While it is on, every game you start there is this match again.

### If something does not work

| You see | What to do |
|---|---|
| *This Game Mode doesn't allow Quick Match.* Or the host cannot turn on **Quick Match Set-up** | Nothing in the lobby helps. Tell the organizer that the league's mode needs the tag **Quick Match Allowed** |
| *This Game Mode needs a captain, and …'s roster doesn't have one.* | It is not the roster from Front Office, or it was changed. Save it again, replace the file, **Refresh**, and choose it again |
| *No complete rosters*, or your club is missing | The file is not in the Rosters folder, or Rio could not read it. Do step 2 again |
| *… isn't ready for the Quick Match.* | That player has to check both lineups and select **Ready** |
| Front Office names a setting or a player that differs | Stop the game, correct it, capture a new opening and start again |

If the game crashes, Fast Reset can resume it in Rio. Rio then marks it as `Loaded from HUD`, and Front Office does not accept it as the game that was confirmed. The organizer decides what happens.

## Copies of a character

Rio 2.3.2 writes no player IDs. Front Office therefore goes by the confirmed batting order, and it checks everything that Rio does write: characters, hands, captain, Superstars, teams, accounts, ports, logos, stadium and settings, at the first pitch and at the end. Starting positions are checked at the first pitch, because players may change them later.

That leaves one gap. Take two DKs of one club with the same hands:

- They changed **only** their batting spots, or only their positions: Front Office notices it at the first pitch and names both.
- They changed **both**: Rio's files are the same as for the confirmed lineup. Nothing shows it, and the stats go to the wrong player.

Front Office names such copies before the game, after the first pitch and when the result comes in. Before an official game with such copies is recorded, the organizer has to confirm that both players checked the order in the lobby. Copies with different hands, or of which one is the captain or a Superstar, are always told apart.

Each result says how it was matched: `matchedBy` is `playerId` or `battingOrder`. `orderConfirmed` is there if the organizer had to confirm the order.

| In Rio's files | Front Office |
|---|---|
| No IDs | Goes by the batting order, as above |
| All 18 IDs, each on the right player | Goes by the IDs |
| Only some IDs, a wrong or foreign one, or IDs in only one file | Stops and says why |

Only a private test build of Rio writes IDs so far. It calls itself 2.3.0. A matchup that was made for it still needs all 18.

## Compared with the other ways to start

| | Fast Reset | Rio menus | Quick Match |
|---|---|---|---|
| Rio version | 2.3.0 to 2.3.2. Superstars need 2.3.2 | 2.3.0 to 2.3.2 | 2.3.2 |
| Rio's mark `Loaded from HUD` | 1 | 0 | 0 |
| Fingerprints | Pack and starting HUD | Pack and lineup | Lineup |
| Captain, if the club has several copies | Any | The last copy in the batting order | Any |
| Superstars | Rio 2.3.2 only | Yes | Yes |
| Different textures for copies | Yes, with the pack | Yes, with the pack | No |

Front Office cannot tell whether a new game came from rosters or from the menus. If the lineup and the settings are right, Front Office accepts both.

An official Quick Match follows the rules that already apply to official games: an approved mode ID, two people online, and a result from each that agrees with the other. Practice games never count.

## For players who joined a league

**My next game** shows the next open game of the player's club, both lineups and the same steps as above. **Put rosters in Rio** writes both clubs into the folder `Rosters` of the Rio folder that the setup check remembers.

- The league website has the clubs' current lineups, without logos. Front Office says that they are not confirmed. When the player opens the organizer's `Matchup.json`, its lineups replace them, and the differences are listed. The result only counts with that file.
- Front Office looks for a club by the `ID` inside the files. So it also finds a roster that was renamed in Rio, and it never makes a second file with the same ID.
- It asks, and shows each difference, before it replaces a roster that is not as Front Office wrote it, or another roster with the same name. The key `Front Office SHA256` in the file tells whether it is unchanged. Rio keeps the key.
- The replaced file goes to `Rosters/Replaced by Front Office`. Rio does not read folders inside `Rosters`.
- The file has the name that Rio would choose. If a club name would be a risky file name, the file is called `Club` and the start of the ID.
- Links are never followed. If `Rosters`, the copies folder or the file with the club's name is a link, nothing is replaced.

## Save a club without a game

1. Open **Clubs** and choose the club. Select **Rio roster…**.
2. Choose a team logo, or let the game choose. For a scheduled game, use the button in the matchup instead. It has the confirmed logo, and Front Office compares it.
3. If the club has artwork, you can include the uniforms. That needs a clean USA ISO. Rio 2.3.2 does not show them yet.

Without uniforms you save one `.json` file for the Rosters folder. With uniforms you get a folder that is laid out like Rio's user folder, with a README.

## Read a lineup back

Change the lineup in Rio's Rosters window, save it there, then select **Read a Rio roster…** in **Clubs** and choose the file. Front Office lists every change and asks before it uses them. Games that you already confirmed keep their lineup.

| Rio decides | Front Office decides |
|---|---|
| Batting order, positions, hands, captain, Superstars, who sits on the bench | Who is on the club, names, numbers, permanent IDs, artwork |

Front Office finds each player by `Player ID`. Without an ID it accepts a player only if the club has exactly one free player with that character. It refuses the file, and says why, if:

- the club is not in this season, or a player is not on the club (trades happen in Front Office);
- the character of a spot does not fit its player ID (see the trap below);
- somebody is in the lineup twice, a position or a hand is missing, or there is not exactly one captain;
- the file comes from a newer roster format.

## The file

One JSON file for each club, in the folder `Rosters` of Rio's user folder. The file name is the name of the club.

| Key | Rio 2.3.2 uses it | Meaning |
|---|---|---|
| `Roster Format`, `ID`, `Name`, `Logo` | Yes | Format 1. `ID` is the club's permanent ID without dashes. Without `Logo` the game chooses |
| `Players`, nine in batting order | Yes | `CharID`, `Fielding Position`, `Batting Hand`, `Fielding Hand`, `Superstar`, `Captain` |
| `No Captain`, `Logo and Chemistry CharID` | Yes | For a team without a captain. Front Office does not write or accept that |
| `Player ID`, `Player Name`, `Jersey Number` | Kept, not used | The permanent identity |
| `Home Uniform`, `Away Uniform` | Kept, not used | The name of a uniform. Without `Away Uniform` the player wears the home uniform everywhere |
| `Texture Pack` | Kept, not used | `Name` and `SHA256` of the uniforms |
| `Bench` | Kept, not used | The reserve. Rio refuses a tenth entry in `Players` |

Until January 2027 the uniform keys were called `Look` and `Away Look`. Front Office still opens files with the old names, and writes only the new ones.

**Known trap in Rio 2.3.2:** if you pick another character for a spot in the Rosters window, the extra keys stay. The new character then has the old player's ID and uniform. Move players instead, or save the club again from Front Office.

## The uniforms folder

**Rio 2.3.2 does not show uniforms.** It only keeps the names in the roster. The folder is the one that a [proposed change](../../../../docs/rio/fixes/player-looks.md) to Rio reads.

```text
Harbor Lights for Rio/
  README.txt
  Rosters/Harbor Lights.json
  Load/Uniforms/Harbor Lights/DK/beacon-19-04f5/tex1_64x64_a38de5f8ccfb8fbc_14.png
```

- The path is `Load/Uniforms/<pack>/<character>/<uniform>/`. `<pack>` is `Name` in `Texture Pack`. The characters have the names from Rio's stat files.
- One folder for each uniform, with only the painted pictures. They have the names that Rio uses for the **untouched** disc.
- A club with home art and no away art wears the home art everywhere. The two keys cannot say "plain on the road".
- `SHA256` covers the uniforms in the order of character number and name. For each one: character, uniform, then each picture's name without `.png` and its data. The length of each field comes first, as a 64-bit big-endian number.
- Do not put the pictures in `TexturePacks`. Every copy of a character asks for the same names there.
- Keep the folder private. A picture painted over the original contains the original.

With the released Rio, **Build pack…** with the 65-line code stays the way to play with uniforms. That works with Fast Reset and the menus.

`core/src/stock_pack/look_tests.rs` checks on the real disc that all 494 character pictures can get a separate name in all 18 roster spots. Copy numbers alone are not enough: 144 pictures belong to more than one character.

## What is known, and from where

**Read in the code of Rio 2.3.2, not tried in a game by us:**

- The folder and the format (`FileUtil.cpp:844`, `MSB_Roster.cpp:29-43`), and that unknown keys are kept and also sent to the lobby (`MSB_Roster.cpp:109`, `NetPlayQuickMatch.cpp:33`).
- Port 1 is player 1. Player 2 is the first other port that is taken (`NetPlayServer.cpp:858`). The host chooses who is home. At first it is player 2 (`MSB_NewMatch.h:24`).
- The lobby has home team, stadium, innings, Star skills and Mercy (`MatchSettingsWidget.cpp:52-74`). Toy Field is not there.
- A mode needs tag 428 (`TagSet.h:37`, `TagSet.h:226`). It can also demand a captain (`TagSet.h:232`).
- Any character of the twelve captains can be captain, and any copy of it (`MSB_Roster.cpp:396-413`, `MSB_NewMatch.cpp:32-65`).
- `Loaded from HUD` is 0 for these games (`MSB_StatTracker.cpp:197`). Rows in the files have no player ID (`MSB_StatTracker.cpp:1526-1534`).

- Rio loads each `.json` file directly in `Rosters`. If two have the same ID, the one named after its roster keeps it, and Rio writes a new ID into the other (`MSB_Roster.cpp`, `LoadAll`). Saving in Rio renames the file to the roster's name (`Save`).
- An open Rosters window needs **Refresh**. That also updates an open lobby (`MainWindow.cpp`, `ShowRosterManager`). Opening the window, or a new lobby, reads the files anyway.

**Tested with made-up game files:** matchup, rosters, both result files and the import, including wrong settings and exchanged copies.

**Tested in a game:** only with the private test build, in December 2026. See [what was tested](../../../../docs/rio/TESTED.md).

**Not tested:** a Quick Match of the released 2.3.2 with Front Office, on any system. Practice against the CPU with **Rio Config → Local Quick Match**. By Rio's code it writes the same files as a lobby game: `Loaded from HUD` is 0 (`MSB_StatTracker.cpp:197`), the person has the name of Player 1 and port 0, the CPU is called `CPU` and has port 5, and Rio uploads no game with a CPU or without a Game Mode (`MSB_StatTracker.cpp:1867`, `:1915`). Whether Rio's website shows full player stats for such a game.
