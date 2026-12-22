# Local OBS source

The desktop app includes this template in the executable. It adds the frozen lineup as base64 JSON. It writes a local HTML file only after a user chooses a destination. The browser source reads the first board from the local Project Rio Stream Helper. The page can connect only to the loopback WebSocket.

Use the [Socket.IO client 4.7.5 package](https://www.npmjs.com/package/socket.io-client/v/4.7.5). Keep the MIT license with the client. The vendored file is the unmodified distribution at `dist/socket.io.min.js`. Its SHA-256 is `73eba16bc895fdfa454e27ecb80def31ede8d861f99e175ff93b110eabec044f`. The exporter omits the source map reference. It embeds the license.
