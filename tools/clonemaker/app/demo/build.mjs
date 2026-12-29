import {build} from "esbuild";
import {readFile,writeFile} from "node:fs/promises";
import {fileURLToPath} from "node:url";
process.chdir(fileURLToPath(new URL(".",import.meta.url)));
const js = (await build({entryPoints:["desk.mjs"],bundle:true,minify:true,write:false,format:"iife",target:"es2020",legalComments:"none"})).outputFiles[0].text;
const css=await readFile("desk.css","utf8");
await writeFile("Front-Office-Demo.html",`<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data:; form-action 'none'; base-uri 'none'">
<title>Front Office · Commissioner demo</title><style>${css}</style></head>
<body><div id="desk"></div><noscript>Open this file in a browser with JavaScript enabled to try the interactive demo.</noscript><script>${js.replaceAll("</script","<\\/script")}</script></body></html>`);
