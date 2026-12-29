# Count an official Fast Reset game

Rio marks every game that starts from a HUD file with `Loaded from HUD = 1`. The mark cannot tell a fresh scheduled game from a resumed one. By default Stream Helper refuses all of them. Front Office can write a private credit file for one recorded official game. The mark stays on the game. Practice games, resumed games, quits and repeat imports never get a credit.

## Steps for the organizer

1. Record the game with **Compare both results…**. See [result checks](stock-report-contract.md). Front Office refuses to record an official Fast Reset game if any check below fails.
2. Open **View lineup** to see **Loaded from HUD · Start checked**.
3. Select **Stream Helper credit…** for that game. Choose the same two result files again. The season keeps only a digest of them.
4. Select **Write credit file**. Front Office cannot take a credit back.
5. Start Stream Helper on the same computer with `PRSH_DESK_CREDIT_DIR` set to the folder shown. That computer also needs Rio's own report of the game. Without the setting Stream Helper keeps refusing.

## What Front Office checks

| Check | Refused |
| --- | --- |
| The game is on the schedule, official, and starts by Fast Reset | Practice, CPU and unknown games. A menu game needs no credit file. |
| The saved digest is the SHA-256 of the starting HUD made from the scheduled lineup | A changed or unknown starting file |
| Opening at event `0a`, first inning, no outs, score, hits, stars or stats | A resumed game or a start partway through |
| One result from each human side, with different capture IDs | One report, or one capture sent twice |
| Both results agree on the opening, last HUD, 18 player rows and every play | Any difference |
| Nine complete innings, or a mercy finish when the lineup has Mercy on. No quitter, no tie. | A quit, a short game or a tie |
| The Rio game ID and the scheduled game have no earlier result | A repeat import, a discarded ID, or a second Rio game for the same schedule entry |

The native side checks the statement against the lineup and calculates the starting digest again. It then refuses a second, different credit for the same scheduled game or Rio game, also after a restart or a restored backup.

## The files

The folder is `league-credit` in the Front Office application data folder. On Linux and Mac only its owner can open it. It holds `desk-credit.key` and one `credit-<GameID>.json` per game. Each credit has a statement and its HMAC-SHA256. Do not share, move or edit the folder. If you delete it, Front Office no longer knows which credits it wrote. Stream Helper keeps its own list of used credits.

## What this does not prove

- Result files have no sender signature. The capture IDs catch the same file sent twice. They do not prove that two people or two computers took part. Get each file directly from its streamer.
- The HMAC ties a file to one Front Office installation. It does not protect against another program that runs as the same user.
- On Windows, the app does not check who can open the folder.
- An opening saved by an older Front Office lacks fields for these checks. Both streamers and the organizer need this version before the first pitch.

## Offline fixture

`selftest/credit-fixture.mjs` plays a small game with invented names through the app's own admission code. The ignored native test signs it with a new key. No recorded game or real key is used.

```sh
node selftest/credit-fixture.mjs /tmp/credit-sample
CREDIT_SAMPLE=/tmp/credit-sample/credit-sample.json CREDIT_OUTPUT=/tmp/credit-sample/league-credit \
  cargo test --locked write_offline_fixture -- --ignored
```

`selftest/season-credit.test.mjs` covers the accepted game and each refusal. The tests in `src/season_credit.rs` cover the signature, changed statements, repeats, damaged files, open permissions and links.
