# Data and publishing, version 1

Everything is JSON under `/api/v1/seasons`. Reading is open to every website and program. Writing needs the key.

**Promise:** within version 1, fields may be added and never renamed or removed. Ignore fields you do not know. A change that breaks readers gets a new `format` name and a new address.

## Reading

| Address | Content | `format` |
|---|---|---|
| `GET /api/v1/seasons` | All seasons on this site, the newest first | `mssb-league-api-v1` |
| `GET …/{season}` | Standings, clubs, schedule, results, player totals, trades | `mssb-league-api-v1` |
| `GET …/{season}/clubs/{club}` | Roster, stats for this club, former players, games | `mssb-league-api-v1` |
| `GET …/{season}/players/{player}` | Totals, totals by club, one row for each game | `mssb-league-api-v1` |
| `GET …/{season}/manifest` | What a program needs to join the league | `mssb-league-manifest-v1` |
| `GET …/{season}/rosters/{club}.json` | The club in Rio's roster format 1, as Front Office saves it | Rio's own |
| `GET …/{season}/data` | The whole public copy | `mssb-league-public-v1` |

`{season}` is the season ID or the word `current` for the newest season. All IDs are Front Office's permanent IDs, so a player ID stays the same after a trade.

Every answer has an `ETag`. Send it back as `If-None-Match` to get an empty `304` if nothing changed. Errors look like `{"format":…,"error":{"code":"not-found","message":"…"}}`.

Answers about one season start with:

```json
{"format":"mssb-league-api-v1","season":{"id":"…","name":"…"},"version":4,"publishedAt":"2027-01-01T20:15:00.000Z"}
```

`version` goes up by one with each publish. It starts again at 1 if the season was deleted, so compare `publishedAt` too.

### Values

They follow Project Rio, so that data can move between the two.

| Field | Values |
|---|---|
| `charId` | Rio's character, 0 to 53 |
| `battingOrder` | 0 to 8 |
| `fieldingPos` | 0 to 8: P, C, 1B, 2B, 3B, SS, LF, CF, RF |
| `battingHand`, `fieldingHand` | 0 right, 1 left |
| `outs` | Outs pitched. Three are one inning |
| `standings.rule` | `series`: wins, head-to-head, run differential with at most ten per game. `simple`: wins, then fewest losses |

### Rio's own numbers

A league service for Project Rio is in development. Our IDs stay the main ones. Its numbers may stand next to them in `rio`, with the names used there:

| Where | Fields | Today |
|---|---|---|
| Season | `rio.version`, `rio.tag_set_id` (the game mode) | Filled from the confirmed lineups, else `null` |
| Club | `rio.team_id` | `rio` is `null` |
| Player | `rio.league_character_id`, `rio.char_id`, `rio.copy_num` (2 for "DK-2") | `rio` is `null` |

This site is only a published copy. It has no drafting, trading or lineup editing, and it is not meant to get them.

## The manifest

For programs that join a league. **My league** in Front Office reads it, together with the season, the player's club, the next opponents and their roster files. It takes the address of any page of this website, and it always keeps a season ID and never `current`.

```json
{
  "format": "mssb-league-manifest-v1",
  "season": {"id": "…", "name": "Sample League"},
  "version": 4,
  "publishedAt": "2027-01-01T20:15:00.000Z",
  "rio": {"version": "2.3.2", "tag_set_id": 41},
  "clubs": [{"id": "…", "name": "Ironwood Owls", "code": "IRO", "rio": null, "roster": "rosters/….json"}],
  "uniforms": []
}
```

`roster` is relative to the address of the manifest: `new URL(club.roster, manifestUrl)`. A program should only follow it on the same website.

`uniforms` is empty in version 1. Nothing can be uploaded for it. If it is used later:

- It lists **original overlay artwork only**, and only if its maker allows sharing. Each entry has to name the owner (club or player ID), the maker, the permission, the file, its size and its SHA-256.
- It **never** lists a finished texture pack or a picture that contains parts of the game. The player's app builds the pack from the player's own disc.

## Publishing

This is the contract for `publish.mjs` now and for the button in Front Office later.

```
PUT /api/v1/seasons/{season}
Authorization: Bearer <publish key>
Content-Type: application/json
```

```json
{
  "format": "mssb-league-publish-v1",
  "replaces": 3,
  "savedAt": 1798830900000,
  "allowOlder": false,
  "season": {"format": "mssb-league-public-v1"}
}
```

1. Make the public copy with `publicSeason()` in `src/public-season.mjs`. Never send the backup. The server refuses every field it does not know.
2. `replaces` is the `version` that this copy replaces, or `0` for a season that is not on the site. **The app should remember the version it published last and send that one.** Then a second computer with an old season is stopped. `publish.mjs` has no memory, so it reads the live version first and relies on the two checks below.
3. `savedAt` is the time of the season's last change, in milliseconds.
4. `allowOlder` is optional. Send `true` only after the organizer said so. It skips the checks for old copies, but never `replaces`.

Send it from the app's own process and not from a web page. The server does not allow writing from other websites (CORS), and the key does not belong in a page.

| Status | `error.code` | Meaning |
|---|---|---|
| 201, 200 | | Published for the first time, or replaced. The answer has the new `version` |
| 400, 415 | `not-json` | Not valid JSON, or the wrong content type |
| 401 | `wrong-key` | The key is missing or wrong |
| 409 | `version-changed` | `replaces` is not the live version. Show the organizer what is live |
| 409 | `older-copy` | Results or trades would disappear, or `savedAt` is earlier than the live copy. Ask before sending `allowOlder` |
| 409 | `too-many` | The site holds 30 seasons |
| 413 | `too-large` | More than 1,500,000 bytes. A full season with 273 games has about 300,000 |
| 422 | `refused` | A field is unknown or does not fit. The message names it |
| 503 | `no-key` | The site has no key, or one with fewer than 24 characters |
| 503 | `try-again` | The database did not answer. Nothing was changed |

A publish is one database transaction. Visitors see the old season or the new one, and nothing in between.

`DELETE /api/v1/seasons/{season}` with the same key removes a season from the site.

### The public copy

`mssb-league-public-v1` is a small form of the season. Look at `GET …/data` for a full example.

- `players[]` lists everybody once: `id`, `name`, `number`, `charId`, `battingHand`, `fieldingHand`. Other places point to a player by position in this list.
- `clubs[].lineup` has nine entries in batting order, `bench` is the tenth player.
- `games[].result.lines` has 18 rows: nine for the away club, then nine for the home club, in the order of `lineFields`. The number and name are the ones of that day.
- `trades[]` has only trades that happened.
