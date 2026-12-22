# Local OBS source

The app serves the label page on a private per-game loopback URL. It embeds the lineup with local slot IDs. The browser reads the first board from Project Rio Stream Helper and compares it with the local Rio frame. See the [setup](../docs/stock-overlay.md) and [pitcher check](../docs/pitcher-sync.md). The separate final score card is a static HTML file.

Use the [Socket.IO client 4.7.5 package](https://www.npmjs.com/package/socket.io-client/v/4.7.5). Keep the MIT license with the client. The vendored file is the unmodified distribution at `dist/socket.io.min.js`. Its SHA-256 is `73eba16bc895fdfa454e27ecb80def31ede8d861f99e175ff93b110eabec044f`. The exporter omits the source map reference. It embeds the license.
