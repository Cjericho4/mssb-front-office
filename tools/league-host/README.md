# League website for Front Office

A small website for one Mario Superstar Baseball league. It shows the standings, the schedule, the results, the rosters and the stats of every player. You host it in your own Cloudflare account.

Front Office keeps the season on your computer. That stays the real one. The website only shows a copy that you publish. Nobody can change anything on the website itself.

> **First version, January 2027.** It works and has tests, but nobody has run a league with it yet, and the button below has not been tried in a real account. Publishing still needs a command. A button in Front Office is planned.

## Put it online

You need a free [Cloudflare](https://dash.cloudflare.com/sign-up) account and a free [GitHub](https://github.com/signup) account.

[![Deploy to Cloudflare](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/Cjericho4/mssb-front-office/tree/main/tools/league-host)

1. Make up a **publish key** first. It is the password for your website. Use at least 24 characters, for example from a password manager, and keep it there.
2. Select the button. Sign in to Cloudflare and connect GitHub.
3. Give the project a name. The name becomes part of the address, such as `my-league.your-name.workers.dev`.
4. Let Cloudflare create a new database.
5. Put your key into **PUBLISH_KEY**. Do not keep the example text. The website refuses short keys.
6. Start the deployment at the end of the page. After a few minutes Cloudflare shows the address.

The website now says "No season yet". That is right.

## Publish your season

For now this needs [Node.js](https://nodejs.org) 22 or later and this folder on your computer. Your own GitHub copy has it: **Code → Download ZIP**. There is nothing else to install.

1. In Front Office, save a season backup.
2. Open a terminal in this folder.
3. Set your key and publish.

Windows (PowerShell):

```powershell
$env:LEAGUE_PUBLISH_KEY = "your key"
node publish.mjs "C:\path\to\season.json" --url https://my-league.your-name.workers.dev
```

Mac and Linux:

```sh
export LEAGUE_PUBLISH_KEY="your key"
node publish.mjs season.json --url https://my-league.your-name.workers.dev
```

Do the same after each game day. The new copy replaces the old one in one step. If something fails, the old one stays.

**Want to look first?** Add `--save public.json` instead of `--url …`. This writes exactly what would be public into a file and sends nothing.

**"It looks like an old backup."** The website has results or trades that your file does not have, or your file was saved earlier. Save a fresh backup in Front Office. If you removed a result on purpose, add `--allow-older`.

**Before the first league game** the website cannot know the Rio version and game mode. Add them with `--rio-version 2.3.2 --game-mode 123`.

**A new season** gets its own page. The front page shows the season that was added last. The older ones stay linked at the bottom.

## For your players

Send them the address. Each club's page shows the address to copy into **Front Office → My league**. There they see their roster, their next game and what is new. [The guide for players](https://github.com/Cjericho4/mssb-front-office/blob/main/tools/clonemaker/app/docs/my-league.md) is one page.

If the website moves to another address, tell your players. They have to leave the league in Front Office and join again.

## What is public

Anyone with the address can see and copy all of this:

- season name, clubs, colors, stadiums
- rosters with names, numbers, characters, hands, positions and **the batting order that is set in Front Office right now**
- schedule, scores, stats from each counted game, and trades that happened
- Rio version and game mode

These are never sent:

- trades that are only proposed or were refused
- practice games
- lineups of games that are not finished
- artwork, file fingerprints and Rio's IDs of single games

**Rio usernames** are left out. Add `--rio-names` only if your players agree.

Search engines are asked not to list the site. That is a request and not a lock. To allow them, remove `X-Robots-Tag` in `public/_headers` and the `robots` line in `public/index.html`.

The website sets no cookies and has no visitor statistics. It remembers light or dark in the visitor's own browser. Cloudflare handles every visit and has its own logs.

## Keep it running

| You want to | Do this |
|---|---|
| Change the key | Cloudflare → your Worker → **Settings → Variables and Secrets** → edit `PUBLISH_KEY`. Do it at once if somebody else saw the key |
| Back up | Keep your Front Office backups. They hold more than the website, and you can publish them again. Cloudflare can also turn the database back by up to 7 days on the free plan ([Time Travel](https://developers.cloudflare.com/d1/reference/time-travel/)) |
| Update the website | Your GitHub copy does not update itself. Download this folder again and replace the files in your copy, but **keep your own `wrangler.jsonc`**. Cloudflare then deploys by itself |
| Remove one season | `node publish.mjs --delete SEASON-ID --url …` The ID is in the address of the season's page |
| Delete everything | In Cloudflare, delete the Worker and then the D1 database. Delete the copy on GitHub. Your season in Front Office stays |

## What it costs

Cloudflare's free plan should be enough for a league. Limits, checked in January 2027:

| Free plan | Per day | What a league needs |
|---|---|---|
| [Visits that ask for data](https://developers.cloudflare.com/workers/platform/limits/) | 100,000 | One or two for each page somebody opens |
| [Database rows written](https://developers.cloudflare.com/d1/platform/pricing/) | 100,000 | A few hundred for each publish |
| [Database rows read](https://developers.cloudflare.com/d1/platform/pricing/) | 5 million | A few for each page |
| [Database size](https://developers.cloudflare.com/d1/platform/limits/) | 500 MB in total | About 1 to 3 MB for a full season |

If a daily limit is reached, the website pauses until midnight UTC. You do not get a bill.

One limit is tight: the free plan allows 10 ms of computing for one request. Publishing a full season with 14 clubs and 273 games came close to that in our measurements. Cloudflare allows an occasional longer request. If publishing ever fails with "error 1102", try again. If it stays, the paid plan solves it.

## Uniforms

The website hosts no pictures. Its data has an empty place for uniforms, so that Front Office can fill it later. This rule comes with it:

- Only **original artwork whose maker allows sharing** may ever be hosted.
- **Finished texture packs are never uploaded.** They contain pictures from the game. Each player's app builds them from their own disc.

## For developers

```sh
npm ci --ignore-scripts
cp .dev.vars.example .dev.vars   # then put in a key of 24 characters or more
npm run dev                      # local website and local database, no account needed
npm test
```

In a second terminal: `LEAGUE_PUBLISH_KEY=… node publish.mjs example/season.json --url http://localhost:8787`. The clubs, players and results in the example are invented.

| File | Job |
|---|---|
| `src/public-season.mjs` | Picks what may be public. An allow-list |
| `src/check.mjs` | Checks every field on the server and refuses unknown ones |
| `src/pages.mjs` | Standings, totals and pages |
| `src/app-rules.mjs` | The app's own functions, copied by `npm run sync-rules`. A test fails if they are out of date |
| `src/index.mjs` | The server |
| `public/` | The pages. No framework |
| `publish.mjs` | The publish command |

The format of the data and the steps for publishing are in [API.md](API.md).

The button only copies this folder, so nothing here may depend on the rest of the repository while it runs. `database_id` in `wrangler.jsonc` is a placeholder that the button replaces. Without the button, create a database with `npx wrangler d1 create league-site`, put its ID there, run `npm run deploy` and set the key with `npx wrangler secret put PUBLISH_KEY`.

This project uses Wrangler and not Cloudflare's newer `cf` tool. With `cf`, the button [does not ask for the key and does not run the database setup](https://developers.cloudflare.com/workers/platform/deploy-buttons/#repositories-that-use-cf).

[MIT licensed](https://github.com/Cjericho4/mssb-front-office/blob/main/LICENSE). A fan project, not affiliated with Nintendo, Namco or Project Rio.
