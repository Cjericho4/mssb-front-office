# Rio rosters and player looks

Front Office can save a club for the **Rosters** window that Project Rio is building. That window is on Rio's `roster-manager` branch (format 1, checked at `97f49f67`). Rio 2.3.0 does not have it.

## Save a club

1. Open **Clubs** and choose the club.
2. Select **Rio roster…**. Choose a team logo, or let the game choose.
3. If the club has saved artwork, decide whether to include the player looks. That needs a clean USA ISO.
4. Without looks you save one `.json` file. With looks you choose a folder, and Front Office makes a new folder in it: the roster, a looks folder and a README.

When your Rio has the window: close the window, copy the `.json` file into the `Rosters` folder of your Rio user folder, and open the window again.

Saving again makes a new copy of what Front Office has.

## Read a lineup back

Change the lineup in Rio's Rosters window, save it there, then select **Read a Rio roster…** in **Clubs** and choose the file. Front Office lists every change and asks before it uses them. Games that you already confirmed keep their lineup.

| Rio decides | Front Office decides |
|---|---|
| Batting order, positions, hands, captain, Superstars, who sits on the bench | Who is on the club, names, numbers, permanent IDs |

Front Office finds each player by `Player ID`. Without an ID it accepts a player only if the club has exactly one free player with that character. It refuses the file, and says why, if:

- the club is not in this season, or a player is not on the club (trades happen in Front Office);
- the character of a spot does not fit its player ID (see the trap below);
- somebody is in the lineup twice, a position or a hand is missing, or there is not exactly one captain;
- the file comes from a newer roster format.

## The file

| Key | Rio reads it | Meaning |
|---|---|---|
| `Roster Format`, `ID`, `Name`, `Logo` | Yes | `ID` is the club's permanent ID without dashes |
| `Players`, nine in batting order | Yes | `CharID`, `Fielding Position`, `Batting Hand`, `Fielding Hand`, `Superstar`, `Captain` |
| `Player ID`, `Player Name`, `Jersey Number` | Kept, not used | The permanent identity |
| `Look`, `Away Look` | Kept, not used | The name of a look. `Away Look` appears only if the club has different away art |
| `Bench` | Kept, not used | The reserve. Rio refuses a tenth entry in `Players` |
| `Texture Pack` | Kept, not used | `Name` and `SHA256` of the looks folder |

The extra key names are our proposal to the Rio developers. They can still change.

**Known trap in Rio's branch:** changing the character of a spot keeps the extra keys. The new character then has the old player's ID and look. Move players instead, or save the club again from Front Office.

## Play a game from rosters

Only with a test version of Rio that starts a new game from two rosters. Released versions cannot do this.

1. **Schedule → Set up game.** For **Start game** choose **Rio rosters · private test**. Check names, controllers, logos, stadium and settings.
2. Select **Save matchup…** and give the file to both streamers. There is no pack to build, so nobody needs the disc in Front Office.
3. Save both clubs with **Clubs → Rio roster…** after the last change of the lineup, and give the rosters and looks to both streamers.
4. In Rio, turn off League packs and the League texture code. The looks come from the rosters.
5. Each streamer selects **Open matchup… → Capture opening… → Watch first pitch…** before the first pitch, and chooses the folder that Rio opens with **File → Open User Folder**. Wait for **Rio folder found and lineup checked**. Front Office cannot see in advance whether Rio has the right rosters loaded. It checks that with the first pitch. After the game: **Save result for organizer…**.
6. The organizer selects **Compare both results…**.

| | Fast Reset | Rio menus | Rio rosters |
|---|---|---|---|
| Rio's mark `Loaded from HUD` | 1 | 0 | 0 |
| Fingerprints | Pack and starting HUD | Pack and lineup | Lineup |
| Player IDs in Rio's files | If there are any, all must fit | The same | **Required.** Without them Front Office stops at the first file |
| Captain, if the club has several copies | Any | The last copy in the batting order | Any |

The fingerprint covers the confirmed lineup and the settings. It does not cover the pictures. Rio has to compare those itself, and the prototype does.

## Player IDs in Rio's files

A private prototype of Rio copies `Player ID` into each `Away Roster N` and `Home Roster N` of the HUD and the final report. Released versions do not. Front Office accepts both:

- **No IDs at all:** as before, except in a game from rosters, where Front Office stops. It trusts the confirmed batting order.
- **All 18 IDs:** each must belong to the player whom the confirmed lineup has in that spot. If not, Front Office names both players and stops, when you link the live game and when you import the result. This is the only way to notice that two copies of a character with the same hands changed places before the game.
- **Only some IDs, a foreign one, or IDs in only one of the files:** it stops.

The private result files of the two streamers keep the IDs, in lower case. The opening, the last HUD, the report and both streamers must all have them or all lack them. The live labels follow the same rule. The statement for Stream Helper leaves them out, because Stream Helper compares a fixed list of fields.

## The looks folder

```text
Harbor Lights looks/
  looks.json                       {"Look Format":1,"Looks":{"beacon-19-04f5":{"CharID":2,"Pictures":[…]}}}
  beacon-19-04f5/
    tex1_64x64_a38de5f8ccfb8fbc_14.png
```

- One folder for each look, with only the painted pictures. The names are the ones Rio uses for the **untouched** disc.
- `SHA256` covers every file in path order. For each file: the length of the path, the path, the length of the data, the data. Lengths are 64-bit big-endian numbers.
- Do not put this folder in `TexturePacks`. Every copy of a character asks for the same names there.
- Keep it private. A picture painted over the original contains the original.

## How Rio could match looks to players

The client knows both lineups before the game starts. It can then do this by itself:

1. Give each of the 18 roster spots a marker from 1 to 18. Use 0 for a player without a look.
2. Send that 18-byte table with the lineup, so that every client runs the same code.
3. The texture code adds the marker to byte 7 of each picture of that spot's model, **once for each picture**.
4. The client works out the marked name of each picture in the look, and points it at the look's file.
5. A marked picture without a file in the look falls back to the normal name, so other packs keep working.

This is [gecko pull request 26](https://github.com/ProjectRio/ProjectRio-Modding/pull/26) with the roster spot in place of the copy number. Two details matter:

- **Copy numbers are not enough.** 144 of the 494 character pictures belong to more than one character. The first DK and the first Toad of a team share a file, so they cannot differ there.
- **Add the marker once.** Some models list one picture twice, and the pull request then adds the marker twice. With spot markers, that gives one picture the same name for two characters in different spots.

`core/src/stock_pack/look_tests.rs` checks the names on the real disc. All 494 pictures get a separate name in all 18 spots. In three different lineups the matched pictures are the same as in Front Office's own pack.

**State on 26 December 2026.** A private prototype of the code and of the client part exists, on Rio's `roster-manager` branch. The same looks folder followed the players through two lineups, offline on Linux and for one inning each online between a Mac and a Linux PC. A different lineup was refused before the start. A missing looks folder only changed that player's own screen. Rio crashed on Linux after two of the three games were stopped; that is being worked on. Not tested: Windows, runners on base online, a full game. See [what was tested](../../../../docs/rio/TESTED.md). It is not part of any released Rio.

With the released Rio, **Build pack…** with the 65-line code stays the way to play with looks.
