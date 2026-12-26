# Local OBS source

The app serves the label page on a private per-game loopback URL. It embeds the lineup with local slot IDs. The app reads Scoreboard 1 from Project Rio Stream Helper. The browser compares the selected fields with the local Rio frame. It shows the batter, pitcher and verified runners. See the [setup](../docs/stock-overlay.md) and [pitcher check](../docs/pitcher-sync.md). The separate final score card is a static HTML file.

The label page uses only its own local address. It does not load the archived Socket.IO client.
