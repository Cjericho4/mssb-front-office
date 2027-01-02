# Front Office

**A season manager for Mario Superstar Baseball leagues, built around the tools Project Rio players already use.**

Front Office takes over after the draft. It keeps the rosters, trades, schedule, results and stats for a season. It also prepares each game so that Project Rio opens with the right eighteen players, and three Donkey Kongs on one team are three different people with their own numbers, uniforms and stat lines.

> **Status: early version, 1 January 2027.** There is no download yet; you [build it yourself](#build-and-test). It now accepts Rio 2.3.2 and its Quick Match. That part is checked with made-up files only, and nobody has played such a game with it yet. The season side works and is tested. Nine-inning test games between two computers were recorded with it, but no real league has used it for a season. The newest results are in [what was tested, and where](docs/rio/TESTED.md).
>
> Front Office was called **League Desk** until 29 December 2026. Seasons and backups saved with the old name still open.
>
> Ideas, questions and bug reports are welcome in the [issues](https://github.com/Cjericho4/mssb-front-office/issues). Please never attach game files, or texture packs made from the game.

![Front Office showing a club's batting order. Three Donkey Kongs have different names, numbers and player IDs.](docs/front-office/clubs.png)

<sub>The practice season that ships with the app. The clubs and players are made up.</sub>

**Contents:** [The problem](#the-problem) · [Native to Rio](#staying-native-to-rio) · [How a game works](#how-a-game-works) · [Architecture](#architecture) · [Data structure](#data-structure) · [Status](#what-is-proven-and-what-is-not) · [Open questions](#open-questions-for-rio-and-stream-helper-developers) · [Run it](#build-and-test)

---

## The problem

Rio identifies a player by character. A draft league needs to identify a player by **draft pick**.

If one club drafts three DKs and another drafts two, Rio reports five rows that all say `DK`. Nothing in the game or the report says which DK was the first-round pick, which one was traded last week, or which one just hit the home run. On screen they also look the same.

Front Office solves that with three ideas:

1. **Every draft pick gets a permanent ID.** It never changes, even after a trade, a new number or a new spot in the batting order.
2. **Each game stores a confirmed lineup.** It ties each ID to a side and a batting row for that one game. Rio's report uses the same rows, so each stat line leads back to one draft pick.
3. **Old games never change.** A trade affects the next game. Earlier results keep the club, number and name the player had that day.

## Staying native to Rio

The main design goal was to **add as little as possible**. Players keep official Project Rio, official NetPlay, their own Rio accounts and Stream Helper. Front Office prepares files those programs already read, and reads files they already write.

| Need | What we use | What we avoided |
|---|---|---|
| Start a game with set lineups | Rio's own **Fast Reset** and its `HudFiles/hud.json` | A changed game disc or a custom launcher |
| Different looks for duplicates | Rio's **custom texture packs**, plus one Gecko code | New models or a forked emulator |
| Online play | Official **NetPlay** and Rio **game modes** | Our own matchmaking or servers |
| Who is playing | The **Rio usernames** in the lobby | Another account system |
| The score and stats | Rio's **decoded HUD and game report** | Our own stat tracker |
| Names on stream | **Stream Helper's** local feed and address book, in an OBS browser source | A separate overlay suite |
| Player ratings | The **original game's** stats | Custom stat edits, which Front Office refuses |

Two further rules follow from this goal:

- **Nothing is uploaded.** Front Office has no server. The season lives on the organizer's computer. There are two outside requests: the surrounding Clone Maker app asks GitHub whether a newer version exists, and [My league](tools/clonemaker/app/docs/my-league.md) reads the website of a league that the player joined.
- **We never hide what Rio says.** Rio marks a Fast Reset game with `Loaded from HUD = 1`. Front Office keeps that mark and adds its own evidence next to it.

### Where it is not fully native

These are the places that need a decision or help from others:

- **The texture code.** A texture pack alone cannot tell two identical characters apart, because the game loads the same picture for both. A 65-line Gecko code marks each picture with its lineup spot. In an official game mode, the mode's owner would have to include it.
- **Superstars.** Fast Reset in Rio 2.3.0 does not give chosen Superstars their bonus, so Front Office refuses to export those lineups for that version. Rio has since fixed it, and Front Office allows them for 2.3.2. We read the fix in the code and have not tested it in a game.
- **Counting Fast Reset games in Stream Helper.** Official Stream Helper skips every game loaded from a HUD file. A changed version of ours can accept one when Front Office has signed for it.
- **Public Rio stats.** Rio's service does not know about draft picks. League totals stay local.

### Fit with Rio's rosters and Quick Match

Rio 2.3.2 saves a team of nine as a JSON file in its own folder. Its **Quick Match** starts a new NetPlay game from two of them. **Front Office writes and reads that format**, and it can [run a scheduled game with Quick Match](tools/clonemaker/app/docs/rio-rosters.md#play-a-game-with-quick-match). That is tested with made-up files, not yet in a game with the released Rio. The two formats line up:

| Rio roster file | Front Office | Same values? |
|---|---|---|
| `Players`, in batting order | `rows[9]` | Yes |
| `CharID`, 0 to 53 | `source` | Yes |
| `Fielding Position`, 0 to 8 | `pos` | Yes |
| `Batting Hand`, `Fielding Hand` | `hands` | Yes, 0 right and 1 left |
| `Captain`, `Superstar` | `captain`, `star` | Yes, as 0 or 1 |
| `Logo`, 0 to 47 | Chosen for each game | Yes |
| `ID`, one per roster | `teamId` | Yes, without dashes |
| Unknown fields are kept | `playerId`, `label`, `number`, the reserve, uniforms | Saved as extra fields. The names are a proposal |

Rio does not show the uniforms yet. [Quick Match and Rio rosters](tools/clonemaker/app/docs/rio-rosters.md) explains the files, and one exchange of two copies that nobody can notice without player IDs.

## How a game works

```mermaid
flowchart LR
    D["Draft list<br/>(CSV)"] --> S["Season<br/>on the organizer's computer"]
    S --> L["Confirmed lineup<br/>for one game"]
    L --> F["Starting file<br/>+ texture pack"]
    F --> R["Project Rio<br/>both players"]
    R --> H["Rio's live HUD<br/>and final report"]
    H --> O["Stream labels<br/>in OBS"]
    H --> C["Two result files<br/>compared"]
    C --> S
```

1. **Draft.** Import a CSV with ten players per club. Lock the draft.
2. **Confirm.** Pick a scheduled game. Check batting order, positions, hands, captains and park for both clubs.
3. **Build.** Each player builds the pack from their own copy of the game. Both computers must arrive at the same fingerprint, so no game files are exchanged.
4. **Start.** Both players use Fast Reset. Front Office checks the first event against the confirmed lineup before anyone relies on it.
5. **Stream.** Each streamer adds a local browser source that names the current batter and pitcher.
6. **Finish.** Each player saves a small result file. The organizer opens both together. They must agree before the game counts.

![The confirmation screen lists both lineups side by side with a permanent ID for each player.](docs/front-office/review.png)

## Architecture

Front Office is a screen inside the **MSSB Clone Maker** desktop app, which already reads the game disc and builds textures. That is why this repository contains the whole app.

```mermaid
flowchart TB
    subgraph App["Desktop app (Tauri)"]
        UI["Screens and season rules<br/>plain JavaScript, no framework"]
        RS["Files, hashing, local label page<br/>Rust"]
        CORE["Game disc and texture code<br/>Rust core"]
        DB[("Season storage<br/>IndexedDB")]
        UI --> RS --> CORE
        UI --> DB
    end
    RS -->|"hud.json, texture pack"| RIO["Project Rio"]
    RIO -->|"decoded HUD, reports"| RS
    RIO --> SH["Stream Helper"]
    RS -->|"address book, signed credit"| SH
    SH -->|"live score state"| OBS["OBS browser source"]
    RS -->|"label page, this computer only"| OBS
```

| Part | Where | Job |
|---|---|---|
| Season rules | [`ui/league-book.mjs`](tools/clonemaker/app/ui/league-book.mjs), [`league-transactions.mjs`](tools/clonemaker/app/ui/league-transactions.mjs) | The season file, validation, trades, standings, totals |
| Storage | [`ui/league-store.mjs`](tools/clonemaker/app/ui/league-store.mjs) | Saves seasons and refuses to overwrite a newer copy |
| Draft and schedule | [`ui/season-draft.mjs`](tools/clonemaker/app/ui/season-draft.mjs), [`season-series.mjs`](tools/clonemaker/app/ui/season-series.mjs) | CSV import, series, hosts, parks, pitching rules |
| Lineups | [`ui/season-match.mjs`](tools/clonemaker/app/ui/season-match.mjs), [`stock-hud.mjs`](tools/clonemaker/app/ui/stock-hud.mjs) | Freezes one game's lineup and makes the starting HUD |
| Uniforms | [`ui/season-art.mjs`](tools/clonemaker/app/ui/season-art.mjs), [`core/src/stock_pack.rs`](tools/clonemaker/core/src/stock_pack.rs) | Artwork layers and the texture pack |
| Pack and install | [`src/tournament/stock.rs`](tools/clonemaker/app/src/tournament/stock.rs) | Fingerprints, export and a checked install into Rio's folder |
| Joined leagues | [`ui/joined-league.mjs`](tools/clonemaker/app/ui/joined-league.mjs), [`src/league_site.rs`](tools/clonemaker/app/src/league_site.rs) | Reads a league's website for a player and keeps a copy, apart from own seasons |
| Live labels | [`ui/season-overlay.mjs`](tools/clonemaker/app/ui/season-overlay.mjs), [`src/season_feed.rs`](tools/clonemaker/app/src/season_feed.rs) | Batter and pitcher names for OBS |
| Results | [`ui/season-proof.mjs`](tools/clonemaker/app/ui/season-proof.mjs), [`stock-results.mjs`](tools/clonemaker/app/ui/stock-results.mjs) | Reads Rio's report and compares both sides |
| Credit | [`ui/season-credit.mjs`](tools/clonemaker/app/ui/season-credit.mjs), [`src/season_credit.rs`](tools/clonemaker/app/src/season_credit.rs) | Signs a counted Fast Reset game for Stream Helper |

Paths starting with `ui/` and `src/` are in [`tools/clonemaker/app`](tools/clonemaker/app).

## Data structure

Everything is plain JSON with a `format` name and version. A newer file is refused with a clear message instead of being misread. IDs are random version 4 UUIDs.

### Which ID means what

This table is the heart of the design. Mixing these up is what makes duplicate characters go wrong.

| Value | How long it lasts | Used for |
|---|---|---|
| `playerId` | Forever, through trades | Number, hands, personal artwork, season totals |
| `teamId` | As long as the club exists | Club uniforms, stadium, standings |
| `source` / `sourceCharId` | Fixed by the draft | Rio's character, 0 to 53. DK is 2 |
| Batting row, 0 to 8 | One game | Finds the player's row in Rio's HUD and report |
| Controller port and row | One game | Picks the texture. Player 1 may be home or away |
| Field position | One moment | Changes during play. **Never** used as identity |
| Rio `GameID` | One attempt | Links the opening, live labels and final report |

### The season file

`mssb-league-season-v2` is the one record the organizer keeps and backs up.

```mermaid
erDiagram
    SEASON ||--|{ CLUB : has
    SEASON ||--o{ GAME : schedules
    SEASON ||--o{ TRADE : records
    CLUB ||--|{ PLAYER : "9 active + 1 reserve"
    CLUB ||--|| STADIUM : owns
    GAME ||--o| LINEUP : confirms
    GAME ||--o| RESULT : "ends with"
    LINEUP ||--|{ LINEUP_ROW : "9 per side"
    RESULT ||--|{ STAT_LINE : "18 rows"
    PLAYER ||--o{ LINEUP_ROW : "playerId"
    PLAYER ||--o{ STAT_LINE : "playerId"
```

| Field | Contents |
|---|---|
| `id`, `name`, `locked` | The season. After `locked`, players only move by trade |
| `teams[]` | `league` (club ID, name, code, colors), `player` (Rio username), `rows[9]` in batting order |
| `reserves` | The tenth player, by club ID |
| `hands` | Batting and throwing hand by player ID: `0` right, `1` left |
| `venues` | Stadium by club ID: `fixed`, `wild` or `flex` |
| `draft[]` | Who drafted whom, saved at the lock |
| `proposals[]`, `trades[]` | Trade agreements (`pending`, `vetoed`, `executed`) and the executed moves |
| `games[]` | The schedule, with lineup and result once they exist |
| `discardedGameIds[]` | Aborted Rio games that may never be imported |

Ownership is checked by **replaying every trade from the draft**. If the result does not match the current rosters, the file is refused.

<details>
<summary><b>Example: one club and one player</b></summary>

```json
{
  "player": "Summit",
  "league": {
    "teamId": "a14d2a75-d409-4f75-8fea-61065591b6e5",
    "displayName": "Summit Pines",
    "abbreviation": "PIN",
    "uniformId": "standard",
    "primaryColor": "#115346",
    "secondaryColor": "#bfe591"
  },
  "rows": [
    {
      "playerId": "43e4590f-a1a2-4848-8b42-b37d1072d947",
      "source": 2,
      "label": "Cedar",
      "number": "24",
      "pos": 2,
      "captain": false,
      "star": false
    }
  ]
}
```

`source` 2 is DK and `pos` 2 is first base. A real club has nine rows, and the order of the rows is the batting order. `number` is text, so `07` stays `07`.
</details>

<details>
<summary><b>Example: one scheduled game</b></summary>

```json
{
  "id": "d4822b33-9e3a-4919-89d2-90b4dcd7f53a",
  "seriesId": "f4b9f4b0-f2e2-4748-b240-1eea0605a491",
  "round": "Week 1 · Game 1",
  "week": 1,
  "gameNumber": 1,
  "seriesLength": 3,
  "playoff": false,
  "away": "a14d2a75-d409-4f75-8fea-61065591b6e5",
  "home": "9db1f8df-0813-40a2-ad73-3500102f1f40",
  "host": "9db1f8df-0813-40a2-ad73-3500102f1f40",
  "venueTeam": "9db1f8df-0813-40a2-ad73-3500102f1f40"
}
```

Home, lobby host and stadium owner are separate on purpose. In game 3 of a regular series, the club that hosts and picks the park bats first.

As the game moves along, it also gains:

| Field | Added when |
|---|---|
| `lineup`, `tradeCount` | The lineup is confirmed. `tradeCount` records which trades had already happened |
| `pack` | The pack is built. Holds its fingerprints |
| `liveId` | Rio's real game ID is seen at the first event |
| `result`, `pitching` | Both reports agree |
</details>

<details>
<summary><b>Example: a stat line in a result</b></summary>

```json
{
  "teamId": "a14d2a75-d409-4f75-8fea-61065591b6e5",
  "id": "43e4590f-a1a2-4848-8b42-b37d1072d947",
  "name": "Cedar",
  "number": "24",
  "ab": 5, "hits": 3, "hr": 1, "rbi": 2, "walks": 0,
  "pitches": 0, "outs": 0, "strikeouts": 0
}
```

The numbers here are an illustration. The club, name and number are copied into the line, so a later trade cannot rewrite it. Season totals add up lines by `id`.
</details>

### The files that move between people

| File | Format | From → to | Contains |
|---|---|---|---|
| Season backup | `mssb-league-season-v2` | Organizer only | The whole season |
| `Matchup.json` | `mssb-stock-matchup-v1` | Organizer → both players | One lineup and two fingerprints |
| Matchup with designs | `mssb-league-designs-v1` | Organizer → both players | The same, plus original artwork you may share |
| `hud.json` | Rio's own | Front Office → Rio | The starting state for Fast Reset |
| Texture pack | Rio's own | Built on each computer | Pictures and `pack.json`. **Never shared** |
| Result file | `mssb-private-result-v2` | Each player → organizer | Opening, final rows, score, plays, pitch counts |
| Credit file | `mssb-desk-credit-v1` | Front Office → Stream Helper | A signed statement for one counted game |
| Address book | `.prsh-book.zip` | Organizer → both players | Club badges and Rio usernames |

`mssb-private-result-v1` is a shorter form for practice games and for games started from the menus.

### How uniforms are layered

Artwork is stored by owner, so it follows the right person or club:

1. The original texture from the player's own disc
2. The club's shared design, then its home or away design
3. The player's own marks, such as a number

A traded player keeps their personal layer and puts on the new club's uniform.

### How two computers prove they match

The pack fingerprint is one SHA-256 over the texture code, the lineup, the starting HUD and every picture. If one pixel, player or line of code differs, the fingerprint differs and the install is refused.

## Safeguards

- **Practice never counts.** Rehearsals stay out of the standings and the season totals.
- **Two reports, one result.** An official Fast Reset game needs matching files from both players.
- **No repeats.** The same Rio game cannot be recorded twice in a season, and it cannot earn a second, different credit even after a backup is restored.
- **Fresh starts only.** A resumed game, a quit, a tie or an unfinished game earns no credit.
- **Live labels fail safe.** If Rio and Stream Helper disagree, the names disappear. A wrong name is worse than none.
- **No game files in this repository.** You need your own copy of the game. Discs, texture packs and extracted textures stay out of git. A few older Clone Maker screenshots show the game's characters.

What it cannot do: result files carry no proof of who sent them, so the organizer should get each one directly from its player.

## What is proven and what is not

State of 25 December 2026. [Newer tests](docs/rio/TESTED.md) go further, for example a nine-inning game between two computers and Stream Helper beside it.

| Area | State |
|---|---|
| Rosters, trades, schedule, standings, backups | **Works.** A simulated season with 14 clubs, 140 players and 273 games passes |
| Pack building and refusal of wrong files | **Works**, checked with all 54 characters |
| Duplicate looks and correct rows, offline | **Works** in full nine-inning games on official Rio 2.3.0 |
| Duplicate looks online | **Partly.** In one private Mac and Linux session, five DKs kept their looks through position and pitching changes. It was stopped on purpose, so there was no final score |
| Importing a finished online game | **Not yet done** |
| Credit through Stream Helper | Tested on running servers with **simulated games only** |
| Two live streams in OBS | Tested with simulated feeds in a browser. **OBS itself is untested** |
| Windows | **Not tested** by a person |
| Lineups with Superstars | **Allowed** in Fast Reset with Rio 2.3.2, but **not tested in a game**. Blocked with older versions. Starting from Rio's menus is a pilot |
| Rio 2.3.1 and 2.3.2 | File formats **compared in Rio's code**. No game played yet |

**Next steps:** one complete nine-inning online game, then a test on Windows. We are also testing a second texture code that goes by club logo and character. It would allow one pack per club for a whole season instead of a new pack for each game. It is not part of this version.

This version is built for one league format: 14 clubs, ten players each, three-game series over a six-week season plus floating series, and playoffs of three, five or seven games. Other league sizes need changes.

## Open questions for Rio and Stream Helper developers

1. Could a league game mode include the texture code, and who would review it?
2. Is Fast Reset acceptable for scheduled league games? If so, could Rio mark a fresh start differently from a resumed one?
3. Is there a way to run a private test in a real game mode without posting to public stats?
4. Would an optional league player ID in Rio's HUD and reports be useful to anyone else?
5. Which field names should the roster files use for the player ID, name, number, uniform and reserve? Front Office writes [these](tools/clonemaker/app/docs/rio-rosters.md) for now.

## Build and test

You need Rust, Node 22 or later, and on Linux the WebKitGTK packages that Tauri uses. Run these in `tools/clonemaker/app`.

```sh
cargo run --release              # open the app, then choose Front Office
node --test selftest/*.test.mjs  # season rules, lineups, results and credit
cargo test --locked              # files, packs, signatures and the label page
node selftest/season-long.mjs    # simulate a whole season
```

To look around without a game disc, choose **Front Office → Try an exhibition**.

### More documentation

| For | Read |
|---|---|
| Players in a league | [My league](tools/clonemaker/app/docs/my-league.md) |
| Organizers and players | [User guide](tools/clonemaker/app/docs/front-office.md) · [Draft CSV](tools/clonemaker/app/docs/season-draft.md) · [Rio setup](tools/clonemaker/app/docs/stock-setup.md) |
| Streamers | [OBS labels](tools/clonemaker/app/docs/stock-overlay.md) · [Stream Helper book](tools/clonemaker/app/docs/stock-book.md) |
| Developers | [Design review with Rio source references](tools/clonemaker/app/docs/league-review.md) · [Result checks](tools/clonemaker/app/docs/stock-report-contract.md) · [Fast Reset credit](tools/clonemaker/app/docs/fast-reset-credit.md) · [Superstar findings](tools/clonemaker/app/docs/stock-star-review.md) |
| The surrounding app | [Clone Maker guide](tools/clonemaker/README.md) |

---

[MIT licensed](LICENSE). A fan project, not affiliated with Nintendo, Namco or Project Rio.
