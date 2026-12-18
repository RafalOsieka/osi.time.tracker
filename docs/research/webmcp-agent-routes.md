# Routes for a coding agent to call a tab's WebMCP tools

Research, 2026-12-18. Question: which routes let a coding agent such as Claude Code (an MCP client over stdio or HTTP) list and call the WebMCP tools that the Time Tracker App registers in the user's open browser tab, and which of them work when the agent runs on a different machine than the browser?

## Recommendation

**Playwright MCP (`@playwright/mcp`) with `--extension`, connected to the user's own Chrome through the Playwright Extension.** It is the only route found where the page's WebMCP tools become first-class MCP tools (`webmcp_<tool>`, with the page's schemas and `tools/list_changed`), access is limited to the tabs the user hands over, and the MCP server can serve HTTP.

Fallback: **Chrome DevTools MCP (`chrome-devtools-mcp`) with `--categoryExperimentalWebmcp`**, through `--autoConnect` on one machine or `--browserUrl` over an SSH tunnel to a separate debugging profile across machines.

Why:

1. Playwright MCP exposes the current tab's WebMCP tools by default since v0.0.82 (2026-09-18), as real MCP tools; Chrome DevTools MCP offers two generic tools (`list_webmcp_tools`, `execute_webmcp_tool` with JSON-string input) that its owners describe as a debugging feature for developers.
2. Blast radius: the Playwright Extension gives each client only the tabs the user picks or the client opens, and refuses changes to browser-wide state (it can still read browser-wide data such as cookies). Chrome DevTools MCP with `--autoConnect` gets every window of the profile, cookies and storage included.
3. Cross-machine: Playwright MCP has an HTTP transport (`--port`), so the server can run next to the browser and the agent can reach it through a tunnel. Chrome DevTools MCP is stdio only; its cross-machine path is a CDP tunnel, which Chrome since 136 allows only for a non-default profile.
4. Claude in Chrome ships `list_page_tools` / `call_page_tool` in code, but behind an unannounced server-side flag and with no documentation; Gemini in Chrome support is announced, not shipped, and offers no interface for external agents. Neither is a route today.

Main risk: WebMCP itself is not shipped. Chrome needs the `#enable-webmcp-testing` flag or an origin trial token, and the spec moved tool registration from `document.modelContext` to `window.toolManager` on 2026-12-14, which Chrome has not yet followed. Every route also lets the agent act as the signed-in user, since the tools call the app's API with the session cookie.

## Evidence labels

- [D] official documentation or blog (Chrome for Developers, Anthropic, Playwright, MCP-B)
- [S] source code, README, CHANGELOG or extension manifest read directly (GitHub, published extension package)
- [R] registry or GitHub API data (npm, GitHub releases and issues, chromestatus API, chromiumdash)
- [2] secondary source
- [I] inference from the cited facts, not stated by any source

## Comparison

| Route | WebMCP access for the agent | Maturity (2026-12-18) | License | What else it can do in the browser | Agent on another machine |
| --- | --- | --- | --- | --- | --- |
| Playwright MCP `--extension` | Current tab's tools as MCP tools `webmcp_<tool>`; on by default, `--no-webmcp` turns it off | `@playwright/mcp` 0.0.88, 2026-12-17; WebMCP since 0.0.81/0.0.82 (Sept 2026); extension 0.7.0 | Apache-2.0 (server and extension source) | Full automation of owned tabs; reads browser-wide data such as cookies; no browser-wide changes | Server must run on the browser machine (extension accepts only a loopback relay); agent connects to its HTTP transport through a tunnel [I] |
| Chrome DevTools MCP `--categoryExperimentalWebmcp` | `list_webmcp_tools`, `execute_webmcp_tool` (needs `pageId`) | `chrome-devtools-mcp` 1.17.0, 2026-12-17; WebMCP tools since 0.22.0 (2026-04-21), category marked experimental | BSD-3-Clause; source in devtools-frontend, GitHub is a mirror | Full CDP: all tabs of the profile, cookies, storage, script evaluation, network | stdio only; `--browserUrl` / `--wsEndpoint` to a Chrome started with `--remote-debugging-port` and a non-default profile, through an SSH tunnel (documented for VM to host) |
| MCP-B `@mcp-b/webmcp-local-relay` | `webmcp_list_tools`, `webmcp_call_tool`, plus each page tool registered by name | 7.1.2, 2026-12-14; active | MIT | Only the WebMCP tools of pages that embed its script; no CDP | stdio server, page connects to `ws://127.0.0.1:9333` on the browser machine; cross-machine needs a port forward [I] |
| Claude in Chrome + `claude --chrome` | `list_page_tools`, `call_page_tool` exist in extension 1.0.120 and Claude Code 2.1.352, gated by a server-side flag; undocumented | Extension 1.0.120; feature request open | Proprietary | `debugger`, `<all_urls>`, `nativeMessaging`, `downloads` and more; signed-in state of all sites | Pairs through an Anthropic WebSocket bridge; another machine is not documented |
| Gemini in Chrome | Announced "soon" (May 2026); not shipped per primary sources | n/a | Proprietary | n/a | No external-agent interface documented |
| Rook (MCP-B) | `rook` CLI hands tasks, including a page's WebMCP tools, to Rook's own browser agent | CLI 1.1.1306, 2026-12-16 | CLI Apache-2.0; extension proprietary | Extension has `debugger`, `<all_urls>`, history, bookmarks, clipboard | Relay on 127.0.0.1 only |
| Native WebMCP-to-MCP bridge in Chrome | None found | n/a | n/a | n/a | n/a |

## WebMCP in Chrome

- API names. `navigator.modelContext` was deprecated in Chrome 150 and removed in Chrome 152; pages use `document.modelContext.registerTool()`, and agents read `document.modelContext.getTools()` and call `executeTool()` [D: Chrome WebMCP API updates]. Chrome 159 added `outputSchema`; Chrome 160 adds `waitForToolsUntil()` and a `Tool` interface whose `window` member becomes `source` [D: same page, last updated 2026-12-14].
- Spec direction. The spec moved `registerTool()` to a new `ToolManager` exposed as `window.toolManager` (PR #416, merged 2026-12-14), keeping `getTools()` on `ModelContext`; on 2026-12-18 `executeTool()` moved to `Tool.execute()` (PR #420) [S: webmachinelearning/webmcp]. The explainer now shows `window.toolManager.registerTool()` [S].
- Status in Chrome. Dev trial from M146; origin trial M149 to M156, extended to M162 (2026-09-28), and on 2026-12-11 extended to M166 for the old API while the new API is implemented alongside it, with a plan "to ship WebMCP based on the new API before 166" [R: chromestatus API]. The chromestatus entry still reads "Proposed" [R]. Chrome 159 is stable since 2026-12-08, Chrome 160 is due 2027-01-05 [R: chromiumdash].
- Local use. Enable `chrome://flags/#enable-webmcp-testing` and relaunch [D: Chrome WebMCP docs, last updated 2026-10-07]; the DevTools WebMCP panel also needs `#devtools-webmcp-support` [D: What's new in DevTools 149]. Edge runs an origin trial from Edge 150 [S: webmcp implementation-status.md].
- Built-in consumers listed by the spec repo: Brave Leo (1.102.2, expected 2027-01-05), ChatGPT Desktop, Opera AI and Neon; Chrome lists only the origin trial [S: implementation-status.md]. None of these offers a documented interface for an external coding agent.

## Route 1: Playwright MCP with the Playwright Extension

- Setup: install the Playwright Extension from the Chrome Web Store; configure the MCP server as `npx @playwright/mcp@latest --extension`; on first use approve the connection and pick a tab group or tabs; optionally copy `PLAYWRIGHT_MCP_EXTENSION_TOKEN` from the extension to skip the approval [D: playwright packages/extension README]. Enable WebMCP in that Chrome (flag or origin trial).
- WebMCP: "The tools of the current tab are offered as MCP tools named `webmcp_<tool>`. Pass `--no-webmcp` to turn this off." Names, descriptions, schemas and results are page-provided and untrusted [D: getting-started-mcp.md]. v0.0.81 (2026-09-14) added `browser_webmcp_list` / `browser_webmcp_call`; v0.0.82 (2026-09-18) replaced them with per-tool MCP tools that follow the current tab and emit `tools/list_changed`; v0.0.83 notes that WebMCP tool calls work with Chromium 155+ [R: playwright-mcp releases]. The injected code reads `document.modelContext` with a `navigator.modelContext` fallback [S: packages/injected/src/webMCP.ts].
- Maturity: `@playwright/mcp` 0.0.88 published 2026-12-17, Apache-2.0 [R: npm]; Playwright 1.64.0 (2026-10-07) added `page.webmcp` / `frame.webmcp` [R: playwright releases]. Extension 0.7.0 in the Web Store [S: extension package].
- Blast radius: the extension holds `debugger`, `activeTab`, `tabs`, `tabGroups`, `storage` and `<all_urls>` [S: manifest]. Per client: "a client can only reach the tabs that it owns"; "Clients can read browser-wide data such as cookies, but they cannot change browser-wide state" [D: extension README]. A list of refused CDP methods is enforced in the extension [S: design.md].
- Cross-machine: the connect page accepts only a loopback relay ("Playwright extension only allows loopback connections (127.0.0.1 or [::1])") and the client "listens on a loopback port and starts the browser with the connect page URL" [S: connect.tsx, design.md], so the MCP server runs on the browser machine. The server has an HTTP transport: `--port 8931`, client `url` `http://localhost:8931/mcp`; `--host` defaults to localhost, `0.0.0.0` binds all interfaces; `--allowed-hosts` limits accepted Host headers [D: playwright-mcp README]. No authentication for the HTTP endpoint is documented [D], so binding it beyond loopback exposes browser control to the network; an SSH local forward to the loopback port keeps it private [I]. No primary source documents `--extension` together with `--port` [I].

## Route 2: Chrome DevTools MCP

- Setup: add `chrome-devtools-mcp@latest` with `--categoryExperimentalWebmcp` (alias `--category-experimental-webmcp`) [D: configuration.md]. Connect to the user's Chrome either with `--autoConnect` (Chrome 144+, enable remote debugging at `chrome://inspect/#remote-debugging`, approve a dialog per session) or with `--browserUrl=http://127.0.0.1:9222` to a Chrome started with `--remote-debugging-port=9222 --user-data-dir=<non-default dir>` [D: advanced-usage.md; Chrome blog 2025-12-11].
- WebMCP tools: `list_webmcp_tools` (`pageId`) and `execute_webmcp_tool` (`pageId`, `toolName`, optional JSON-string `input`); "The WebMCP category is not active by default" [D: tool-reference.md]. Debugging tools go to the separate `--categoryExperimentalThirdParty` category [D]. Requirement as stated by the repo: "Chrome 150+ with the following flag: `--enable-features=WebMCP`" [D: configuration.md], while the PR that set it says `--enable-features=WebMCPTesting` (2026-07-21) [R: PR #2163] and Chrome's docs say Chrome 149+ with the flag or an origin trial site [D: Debug WebMCP tools with AI agents]. Changelog: tools added 0.22.0 (2026-04-21), own category 0.25.0 (2026-05-06), exceptions surfaced 1.11.0, abort signal forwarded 1.17.0 [S: CHANGELOG.md].
- Maturity: 1.17.0 on 2026-12-17, BSD-3-Clause, source in `devtools-frontend/for_agents` with GitHub as a read-only mirror [R: npm, GitHub; S: README]. DevTools for agents was declared stable in Chrome 149, with WebMCP debugging "still experimental" [D: What's new in DevTools 149]. Google collects usage statistics by default (`--no-usage-statistics`), and performance tools send trace URLs to CrUX (`--no-performance-crux`) [D: README].
- Blast radius: "exposes content of the browser instance to the MCP clients allowing them to inspect, debug, and modify any data in the browser" [D: README]. With auto-connect "your agent has access to all data in your browser profile, including open tabs, session storage, local storage, cookies" [D: auto-connect docs]; "The MCP server has access to all open windows for the selected profile" [D: advanced-usage.md]. Server-side limits exist: `--allowedUrlPattern` (Chrome 149+) detaches from targets with other URLs and blocks requests, `--no-javascript-evaluation`, and per-category switches [D: configuration.md]; they restrict the MCP tools, not the CDP connection the server process holds [I].
- Transport: the server uses `StdioServerTransport` only [S: chrome-devtools-mcp-main.ts]. `--autoConnect` reads `DevToolsActivePort` from the local user data dir and connects to `ws://127.0.0.1:<port>` [S: BrowserManager.ts], so it needs the server on the browser machine.
- Cross-machine: `--browserUrl` or `--wsEndpoint` (with optional `--wsHeaders`) to a remote CDP endpoint [D: configuration.md]. The troubleshooting guide recommends, for VM to host, `ssh -N -L 127.0.0.1:9222:127.0.0.1:9222 <user>@<host>` and pointing the server at `http://127.0.0.1:9222`, because Chrome rejects other Host headers [D: troubleshooting.md]. Since Chrome 136 `--remote-debugging-port` is ignored for the default data directory and needs `--user-data-dir` pointing elsewhere [D: Chrome blog 2025-03-17], so the user signs in to the app again in that profile. Chrome warns that with the port open "Any application on your machine can connect to this port and control the browser" [D: advanced-usage.md]. Alternatively the stdio command itself can be `ssh <browser machine> npx chrome-devtools-mcp@latest --autoConnect ...`, which keeps CDP on the browser machine's loopback and the per-session dialog [I].

## Route 3: MCP-B tooling

- What exists: the original MCP-B repository (MiguelsPizza/WebMCP, last push 2025-10-07) states "The MCP-B extension is no longer open source" and points to the WebMCP-org organization [S]. WebMCP-org/npm-packages (MIT, last push 2026-12-14) publishes `@mcp-b/global`, `@mcp-b/transports`, `@mcp-b/webmcp-local-relay`, `@mcp-b/webmcp-extension` and others at 7.1.2 [R]. The Web Store "MCP-B Agent" (1.1.0.243) and "Rook" (1.1.0.1358) extensions are proprietary [S: manifests; README].
- `@mcp-b/webmcp-local-relay`: stdio MCP server plus a WebSocket bridge on `127.0.0.1:9333`; the page adds `embed.js`, which loads a hidden blob iframe that reads `document.modelContext` and connects to the relay; tools `webmcp_list_sources`, `webmcp_list_tools`, `webmcp_call_tool`, `webmcp_open_page`, plus each page tool by name [S: README]. No extension or CDP is involved, so the agent sees only the tools of pages that embed the script [S, I]. Default `--widget-origin` is `*` ("any website open in your browser can expose tools to the relay"); setting it checks the WebSocket Origin but "is not local-process authentication" [S]. Chrome 147+ may ask a public site for Local Network Access permission before it opens the loopback WebSocket [S]. A page with a strict CSP would have to allow the embed, the iframe and the loopback WebSocket [I].
- `@mcp-b/webmcp-extension`: a library and template for building your own MV3 extension that lists and calls a page's tools from a content script; it ships no bridge to desktop MCP clients [S: README].
- Rook: `rook` CLI and a Claude Code plugin hand web tasks to the Rook extension's own model through `rook serve` on 127.0.0.1 [S: rook-plugin README]. It delegates to another agent rather than exposing the tools to Claude Code.
- Cross-machine: the relay is stdio and the page dials the browser machine's loopback, so the relay runs on the browser machine, or the browser machine forwards its local port 9333 to the agent machine (for example `ssh -L 9333:127.0.0.1:9333 <agent machine>` run from the browser machine) [I]. `--host` can bind other addresses, but the README advises keeping it on loopback "unless you add a separate trusted boundary" [S].

## Route 4: Claude in Chrome and Claude Code

- Setup for browser use from the CLI: Claude in Chrome 1.0.36+, a direct Anthropic plan, `/login`, then `claude --chrome` or `/chrome`; Claude Code installs a native messaging host file; connections go through the `bridge.claudeusercontent.com` WebSocket bridge; not supported in WSL [D: code.claude.com chrome, network-config].
- WebMCP: no Anthropic documentation or release note mentions WebMCP [D: searched docs and support release notes]. Feature request #30645 was closed as not planned (2026-04-08, stale); #76809 is open, last comment 2026-12-09 asking for an update [R]. The extension package 1.0.120 contains `list_page_tools` and `call_page_tool`, implemented by evaluating `document.modelContext.getTools()` and `executeTool()` over CDP, refusing tools with `consequentialHint` without confirmation, and enabled only when a feature flag (`cobalt_heron_ferry`) and an organization setting are both on [S: extension bundle]. Claude Code 2.1.352 includes the same tool names in its `claude-in-chrome` tool handling [S: CLI bundle]. This looks like a staged rollout; availability to a given account cannot be confirmed from outside.
- Blast radius: extension permissions include `debugger`, `<all_urls>`, `tabs`, `nativeMessaging`, `downloads`, `identity`, `declarativeNetRequestWithHostAccess` [S: manifest 1.0.120]; Claude "shares your browser's login state, so it can access any site you're already signed into" [D].
- Cross-machine: the docs state only that the extension and Claude Code must use the same claude.ai account and organization and reach the bridge host; they do not say whether a CLI on another machine can pair [D]. Not verified.

## Route 5: Gemini in Chrome

- Google I/O 2026 (2026-05-19): "Gemini in Chrome will soon support WebMCP APIs" [D]. Chrome's WebMCP docs call their test extensions "separate from Gemini in Chrome" [D]. Secondary posts disagree: one (posted 2026-06-26, edited 2026-09-07) repeats the "soon" quote, and a developer quoted in it claims Gemini in Chrome already consumes the tools [2]. No primary source confirms shipped support, and no primary source documents a way for an external coding agent to drive Gemini in Chrome.

## Other routes

- Chrome's own test tools: the Model Context Tool Inspector extension and the example agentic extension call WebMCP tools with their own model (Gemini key, or a local Node server); not MCP bridges [D: Chrome WebMCP docs; S: GoogleChromeLabs/webmcp-tools].
- `@w3c/webmcp-polyfill` 0.2.2 (2026-12-10) provides `document.modelContext` where it is missing, but "Connecting to a browser agent still requires native browser support" [R; S: implementation-status.md].
- Edge: WebMCP origin trial from Edge 150 [S]. Claude in Chrome and the Playwright Extension support Edge [D]; Chrome DevTools MCP officially supports Chrome only [D].
- No native WebMCP-to-MCP bridge in Chrome was found in Chrome docs, the spec repo or chromestatus.

## Cross-machine

Setting: the agent runs on one machine, the browser with the user's session on another.

- No route offers a first-party, documented cross-machine setup for WebMCP specifically. The only primary-source recommendation for agent and browser on different hosts is Chrome DevTools MCP's: connect `--browserUrl` through an SSH local forward of the remote debugging port, which the guide gives for a VM talking to its host [D: troubleshooting.md].
- That path needs Chrome started with `--remote-debugging-port` and a non-default `--user-data-dir` (Chrome 136+) [D], so it is a dedicated profile, not the user's daily one. The port grants full browser control to anything that reaches it; keep it on loopback and tunnel it rather than exposing it on the network [D, I].
- Playwright MCP: run the server on the browser machine with `--extension --port <p>` on loopback and forward that port to the agent machine over SSH; the agent uses the `url` form of the MCP config [D for each part; I for the combination]. The extension only talks to a loopback relay, so the server cannot run on the agent machine [S].
- Any stdio server (Chrome DevTools MCP, the MCP-B relay, Playwright MCP) can also be launched by the agent as `ssh <browser machine> <command>`, which keeps the browser-side endpoints on loopback [I]. This needs an SSH server on the browser machine and gives the agent machine a shell there.
- Binding any of these endpoints to `0.0.0.0` (Playwright MCP `--host 0.0.0.0`, relay `--host`, CDP) exposes unauthenticated browser control or tool calls to the network [D for the options; I for the consequence].

## Not verified

- Whether Playwright MCP's `webmcp_<tool>` tools work in `--extension` mode (the docs describe them without restricting the mode; no test or doc confirms the combination).
- Whether Chrome DevTools MCP's WebMCP category needs the testing feature (`WebMCP` vs `WebMCPTesting`) when the site uses an origin trial token instead.
- Whether the Claude in Chrome page tools are enabled for any account, and whether `claude --chrome` can pair with a browser on another machine.
- When Chrome will ship `window.toolManager`, and whether `document.modelContext.registerTool()` keeps working after the old-API origin trial ends at M166.
- Whether Gemini in Chrome has shipped WebMCP support in any channel; only the May 2026 announcement and conflicting secondary posts were found.
- Whether Chrome's remote debugging can listen on a non-loopback address in headed mode; not checked, and not needed for the tunnel route.

## Sources

- https://github.com/ChromeDevTools/chrome-devtools-mcp (README, docs/configuration.md, docs/tool-reference.md, docs/advanced-usage.md, docs/troubleshooting.md, CHANGELOG.md, src/BrowserManager.ts, src/tools/webmcp.ts, src/bin/chrome-devtools-mcp-main.ts; release 1.17.0, 2026-12-17)
- https://github.com/ChromeDevTools/chrome-devtools-mcp/pull/2163
- https://developer.chrome.com/docs/devtools/agents/webmcp-debugging
- https://developer.chrome.com/docs/devtools/agents/use-cases/auto-connect
- https://developer.chrome.com/blog/chrome-devtools-mcp-debug-your-browser-session (2025-12-11)
- https://developer.chrome.com/blog/remote-debugging-port (2025-03-17)
- https://developer.chrome.com/blog/new-in-devtools-149 (2026-06-02)
- https://developer.chrome.com/docs/ai/webmcp (last updated 2026-10-07)
- https://developer.chrome.com/docs/ai/webmcp/updates (last updated 2026-12-14)
- https://developer.chrome.com/blog/ai-webmcp-origin-trial (2026-06-09)
- https://developer.chrome.com/blog/chrome-at-io26 (2026-05-19)
- https://chromestatus.com/feature/5117755740913664 (read through `/api/v0/features/5117755740913664`, updated 2026-12-17)
- https://chromiumdash.appspot.com/fetch_milestone_schedule
- https://github.com/webmachinelearning/webmcp (README, implementation-status.md, PRs #375, #416, #418, #420)
- https://github.com/microsoft/playwright-mcp (README; releases v0.0.81, v0.0.82, v0.0.83, v0.0.88)
- https://github.com/microsoft/playwright (docs/src/getting-started-mcp.md, packages/extension/README.md, packages/extension/design.md, packages/extension/src/ui/connect.tsx, packages/injected/src/webMCP.ts; release v1.64.0)
- https://github.com/WebMCP-org/npm-packages (packages/webmcp-local-relay/README.md, packages/webmcp-extension/README.md; releases 7.1.2)
- https://github.com/MiguelsPizza/WebMCP
- https://github.com/WebMCP-org/rook-plugin
- https://docs.mcp-b.ai
- https://github.com/GoogleChromeLabs/webmcp-tools
- https://code.claude.com/docs/en/chrome
- https://code.claude.com/docs/en/network-config
- https://support.claude.com/en/articles/12138966-release-notes
- https://github.com/anthropics/claude-code/issues/30645
- https://github.com/anthropics/claude-code/issues/76809
- Chrome Web Store packages read through the public update endpoint: Claude 1.0.120 (`fcoeoabgfenejglbffodgkkbkcdhcgfn`), Playwright Extension 0.7.0 (`mmlmfjhmonkocbjadbfplnigmagldckm`), Rook 1.1.0.1358 (`opojeelojlkcinlhkbahpcekdolfjmhi`), MCP-B Agent 1.1.0.243 (`daohopfhkdelnpemnhlekblhnikhdhfa`)
- npm registry: `@playwright/mcp`, `chrome-devtools-mcp`, `@mcp-b/webmcp-local-relay`, `@w3c/webmcp-polyfill`
- [2] https://dev.to/r0bertini/gemini-in-chrome-is-about-to-call-webmcp-the-no-agent-uses-it-yet-excuse-just-got-an-expiry-date-51be
