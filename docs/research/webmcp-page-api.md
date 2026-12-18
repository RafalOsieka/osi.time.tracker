# What the WebMCP API offers a page today

Research, 2026-12-18, for issue #249 (map #248, Agent tools). Question: what can the Time Tracker App rely on when it registers Agent tools through WebMCP: API surface, runtime registration, security model, browser support, enabling it on a self-hosted instance, and testing with Playwright.

## Conclusion

1. **WebMCP is not in any stable browser by default.** Chrome runs an origin trial (Chrome 149 onward) and a flag; Edge runs its own origin trial. Opera, Brave and ChatGPT Desktop ship agent support. Safari opposes it; Firefox is positive and has a prototype behind prefs. Agent tools must be a progressive enhancement behind feature detection.
2. **The API is moving this month.** Chrome implements `document.modelContext.registerTool(tool, { signal })`. On 2026-12-14 the spec moved registration to `window.toolManager.registerTool({ name, execute, naturalLanguageProperties: { description, inputSchema, outputSchema, annotations } })`, and on 2026-12-18 moved `executeTool()` to `Tool.execute()`. Google plans to ship the new shape before Chrome 166 and keep the old one in the origin trial until then. Register through one small module of our own so the rename lands in one place.
3. **Runtime register and unregister work without a reload.** One `AbortController` per tool: `abort()` unregisters, registering again under the same name works, and `toolchange` fires each time. A switch in Agent access can apply at once.
4. **The browser does not validate input against `inputSchema` and offers no confirmation hook.** `execute` receives whatever the caller sends, so each tool parses its input with zod. `requestUserInteraction()` is gone from the spec; only the `consequentialHint` annotation asks the agent to confirm.
5. **Every same-origin caller can list and call the tools:** the page's own scripts, extensions through content scripts, and the browser's agent. There is no per-caller authentication. Tools run with the user's session. Cross-origin access needs `exposedTo` on our side, and iframes need the `tools` Permissions Policy, which defaults to `self` and is not touched by our `nuxt-security` headers.
6. **A self-hosted instance has two ways to turn it on today:** each user enables `chrome://flags/#enable-webmcp-testing` in their own Chrome (no server change), or the operator registers the instance's own origin for the origin trial and serves the token (tokens are bound to an origin and expire, so one token cannot be committed to this public repository).
7. **Playwright can exercise the tools.** `page.webmcp.tools()` and `page.webmcp.callTool()` exist since Playwright 1.64; the repository already uses 1.65.2. Chromium must be launched with `--enable-features=WebMCP`. Verified here against the bundled Chrome 159 headless shell.

## Evidence labels

- **[M]** measured here: a scratch page served from `http://localhost`, driven by the repository's installed `playwright-core` 1.65.2 with its bundled Chromium headless shell (Chrome 159.0.8154.6), with and without `--enable-features=WebMCP`. The script was not kept.
- **[S]** spec or package source: `webmachinelearning/webmcp` `index.bs`, `README.md`, `implementation-status.md` and `generalized-tool-calling.md` at the commit of 2026-12-18; `playwright-core` package tarballs 1.62.0 to 1.66.1.
- **[D]** official documentation, with its date. **[R]** registry or tracker data read on 2026-12-18 (Chrome Platform Status API, Bugzilla REST, GitHub API, npm registry).

## API surface

### What Chrome implements (`document.modelContext`)

The members on `document.modelContext` in Chrome 159 are `registerTool`, `getTools`, `executeTool`, `ontoolchange`, `ontoolactivated` and `ontoolcancel` [M]. `navigator.modelContext` was deprecated in Chrome 150 and removed in Chrome 152 [D: Updates, last updated 2026-12-14].

```ts
const controller = new AbortController();
await document.modelContext.registerTool(
  {
    name: 'list_projects',
    description: 'Lists the Projects of the signed-in user',
    inputSchema: { type: 'object', properties: {} },
    outputSchema: { type: 'object', properties: { projects: { type: 'array' } } }, // Chrome 159+
    annotations: { readOnlyHint: true },
    execute: async (input, { signal }) => ({ projects: [] }),
  },
  { signal: controller.signal },
);
controller.abort(); // unregisters
```

- **Descriptor:** `name`, `description`, `inputSchema` (a JSON Schema object, no longer a string since Chrome 155), optional `outputSchema` (Chrome 159), `annotations`, `execute` [D: Imperative API, last updated 2026-11-26; Updates].
- **Annotations:** `readOnlyHint`, `untrustedContentHint` (Chrome 149), `consequentialHint` (Chrome 154), `debugging` (Chrome 156), all default `false` [D: Updates] [M].
- **`execute(input, { signal })`:** the input is an object; the second argument always carries an `AbortSignal` since Chrome 153 [D: Updates] [M]. The result is any JSON-serializable value; the spec serializes it to a string for the caller (`Tool.execute()` returns `Promise<DOMString>`) [S: index.bs].
- **Unregistering:** `unregisterTool()` was removed in Chrome 148 in favor of the `signal` option of `registerTool()`. Since Chrome 153 unregistering does not cancel an execution already in flight [D: Updates].
- **Removed earlier:** `provideContext()` and `clearContext()` (Chrome 147) [D: Updates].
- **Readiness:** `waitForToolsUntil(promise)` arrives in Chrome 160 (stable on 2027-01-05 per the Updates page): tools count as ready once every promise settles, or after 10 seconds [D: Updates; Imperative API].
- **Discovery by other callers:** `getTools({ fromOrigins })` returns `Tool` objects (`name`, `title`, `description`, `inputSchema`, `outputSchema`, `annotations`, `origin`, `source`) in alphabetical order; `executeTool(tool, input, { signal })` runs one [D: Imperative API] [M].
- **Naming and size limits:** a name is 1 to 128 characters of ASCII letters, digits, `_`, `-` and `.`, unique per document; a duplicate rejects with `InvalidStateError` [S: index.bs]. Chrome recommends at most 30 characters per tool or parameter name, 500 per tool description, 150 per parameter description and 1.5K per tool output [D: Secure tools, last updated 2026-09-01].

### Where the spec is going (`window.toolManager`)

Draft Community Group Report of the W3C Web Machine Learning CG, not on the standards track; editors from Microsoft and Google [S]. Commits from the last week:

- 2026-12-14, PR #416: registration moved to a new `ToolManager` at `window.toolManager`. A tool is `{ name, execute, naturalLanguageProperties? }`; `naturalLanguageProperties` holds `title`, `description` (required), `inputSchema` and `outputSchema` (both required) and `annotations`. A tool without it can be called by other documents but is not exposed to the browser agent [S: index.bs].
- 2026-12-18, PR #420: `ModelContext.executeTool()` became `Tool.execute()` [S: commit log].
- `document.modelContext` keeps `getTools()` and `toolchange`; `toolactivated` and `toolcancel` move to `ToolManager` [S: index.bs].

The change comes from Mozilla's feedback, which reframes WebMCP as generic tool calling between documents plus tools for models [S: generalized-tool-calling.md]. Chrome 159 has no `window.toolManager` [M]. The Chrome origin trial extension filed on 2026-12-11 says Google is implementing the new surface next to the old one, plans to ship WebMCP on the new API before Chrome 166, and wants to keep the old API in the trial until Chrome 166 [R: Chrome Platform Status].

### Input and output validation

- The browser passes input to `execute` without checking it against `inputSchema`: a call with `{ nope: 1 }` against a schema that requires `text` reached `execute` unchanged [M]. Native validation is an open question in the spec (issue #92) [S: README]. Each Agent tool must parse its input itself.
- The spec only requires that schemas and inputs serialize to a JSON object; otherwise registration or the call throws [S: commit #410]. Chrome DevTools can show how the browser parses a schema [D: WebMCP overview].
- `outputSchema` lets an agent validate the result and return a tool error to the model on mismatch [D: Imperative API].

### User interaction and confirmation

- There is no confirmation API today. `requestUserInteraction()` and the `ModelContextClient` interface are not in the current spec or in Chrome 159; the README lists user prompting as an open question (issues #50, #165) [S: README] [M]. Chrome's secure-tools page still mentions `requestUserInteraction()` without an example, which is out of date [D: Secure tools].
- What exists: `consequentialHint: true` so the agent or browser can ask the user before running the tool, and `readOnlyHint` so it can skip asking [D: Secure tools] [S: index.bs, section on the consequential annotation]. A tool may still open its own dialog inside its async `execute`.
- `untrustedContentHint` marks output that carries user-generated or external content [D: Secure tools]. Tracker issue titles and descriptions fit that.
- `toolactivated` and `toolcancel` events tell the page that an agent started or cancelled a tool [D: Updates] [S].

## Runtime register and unregister

Measured in Chrome 159 [M]: registering fired `toolchange`; `controller.abort()` removed the tool from `getTools()` and fired `toolchange`; registering the same name again succeeded and fired `toolchange` again. Nothing needed a reload. Tools belong to the document, so in a Nuxt app they survive client-side navigation and must be registered again after a full page load.

## Security model

- **Secure context only.** Every WebMCP interface is `[SecureContext]`; `localhost` counts [S: index.bs].
- **Same origin by default.** A tool is visible only to same-origin documents unless the page lists origins in `exposedTo` (default empty since 2026-12-04, PR #404), and a cross-origin caller must also ask for them with `fromOrigins`. Opaque origins cannot execute tools [S: index.bs] [D: Imperative API].
- **Permissions Policy `tools`,** default allowlist `self`: tools work in top-level and same-origin frames and are disabled in cross-origin iframes unless the iframe has `allow="tools"` [D: WebMCP overview]. Our `nuxt-security` 2.7.0 default `Permissions-Policy` lists only camera, display-capture, fullscreen, geolocation and microphone, so `tools` stays at its default [S: nuxt-security `defaultConfig.mjs`].
- **Who can call.** Same-origin scripts (in-page agents), Chrome extensions through content scripts, and the browser's own agent, which reads the tools from an observation of the page that includes the origin [D: WebMCP overview] [S: index.bs, Page observations]. The spec has no caller identity or per-caller permission: anything that can run script in the page or inject a content script can call every registered tool [S: index.bs].
- **What a tool can do** is what the page can do: it runs in the page's JavaScript with the user's session. That keeps ADR-0001 intact (tracker calls stay in the browser) and makes Agent access the only gate.
- The spec's security section covers prompt injection through tool output (tool poisoning), misrepresentation of intent, and privacy leaks through over-parameterized inputs [S: index.bs, section 6]. Chrome frames the API as "primarily designed for local browser workflows with a human in the loop" [D: WebMCP overview].

## Browser support

| Browser | State on 2026-12-18 | Source |
| --- | --- | --- |
| Chrome | Not shipped. Dev trial behind a flag from 146. Origin trial "WebMCP" from 149, first to 156, extended to 162; a further extension to 166 for the old API was filed on 2026-12-11. Third-party tokens supported. Local flag `chrome://flags/#enable-webmcp-testing`; command line `--enable-features=WebMCP` | [R: Chrome Platform Status] [D: WebMCP overview] [S: Playwright] |
| Edge | Origin trial "WebMCP" live in Edge 150, expires 2027-05-25, third-party matching available | [S: implementation-status.md] [D: Edge origin trials] |
| Opera | Supported in Opera AI (One, GX, Air) and Neon Chat | [S: implementation-status.md] |
| Brave | Leo AI from Brave 1.102.2, expected 2027-01-05 | [S: implementation-status.md] |
| ChatGPT Desktop | Supported | [S: implementation-status.md] |
| Firefox | Position positive; prototype meta bug open (NEW); Playwright enables it with `dom.modelcontext.enabled` and `dom.modelcontext.testing.enabled` | [R: Bugzilla 2018306, mozilla/standards-positions#1412] [S: Playwright] |
| Safari | WebKit position: oppose (security, privacy, consent, duplication, venue) | [R: WebKit/standards-positions#670] |

Chrome's own sample agents (the Model Context Tool Inspector and the example agentic extension) are separate from Gemini in Chrome; the docs do not say that Gemini in Chrome calls WebMCP tools [D: WebMCP overview]. How a coding agent reaches the tools is issue #250.

Helpers: `@w3c/webmcp-polyfill` 0.2.2 provides `document.modelContext` where it is missing, so a page can register and test tools, but connecting to a browser agent still needs native support; `webmcp-types` 0.2.1 has TypeScript definitions [S: implementation-status.md, README] [R: npm].

## Enabling it on a self-hosted instance

- **Flag, per browser:** the user enables `chrome://flags/#enable-webmcp-testing` and relaunches Chrome [D: WebMCP overview]. No server change; works for `localhost` and any HTTPS origin.
- **Origin trial, per instance:** a token is bound to the origin it was registered for and is served as `<meta http-equiv="origin-trial" content="…">`, as an `Origin-Trial` response header, or injected into `<head>` with JavaScript; tokens expire and are renewed by email [D: Origin trials guide]. So each operator registers their own origin (in Chrome's and, separately, Edge's console) and passes the token to the app through runtime configuration. A third-party token only works from an external script served by the registered origin, so it does not fit a self-hosted app either [D: Origin trials guide]. The trial ends with Chrome 162 or 166 and may change the API before shipping.
- No Content-Security-Policy change is needed for a meta tag or header token.

## Testing with Playwright

- `page.webmcp.tools()` and `page.webmcp.callTool(name, input)` (and `frame.webmcp`) appear in Playwright 1.64.0 (2026-10-07) and are absent from 1.63.0 [S: package types]. The repository pins `^1.65.2`.
- Chromium needs `--enable-features=WebMCP` at launch; without it `document.modelContext` is undefined [M] and Playwright throws "WebMCP is not enabled" [S: `server/webmcp.ts` in the bundle]. WebKit is not supported [S].
- Measured with 1.65.2 and its headless shell (Chrome 159): `tools()` listed the tool with name, description, input schema and `readOnly`; `callTool('echo', { text: 'hi' })` returned `{ echoed: 'hi' }`; after `abort()` the list was empty [M].
- Playwright reads tools through `document.modelContext.getTools()` and `executeTool()` (falling back to a JSON string input for older builds), so it will need an update when Chrome ships `Tool.execute()` [S: bundle].
- Playwright's CLI also lists and calls a page's WebMCP tools (`webmcp-list`, `webmcp-call`) [S: `playwright-cli` skill in the package]; this is a candidate route for #250.

## Sources

- Chrome for Developers, "WebMCP", published 2026-05-18, updated 2026-10-07: https://developer.chrome.com/docs/ai/webmcp
- "WebMCP imperative API", updated 2026-11-26: https://developer.chrome.com/docs/ai/webmcp/imperative-api
- "WebMCP updates", updated 2026-12-14: https://developer.chrome.com/docs/ai/webmcp/updates
- "Build secure WebMCP tools", updated 2026-09-01: https://developer.chrome.com/docs/ai/webmcp/secure-tools
- "WebMCP origin trial", 2026-06-09: https://developer.chrome.com/blog/ai-webmcp-origin-trial
- Origin trials guide: https://developer.chrome.com/docs/web-platform/origin-trials
- Chrome Platform Status, feature 5117755740913664 (API, updated 2026-12-17): https://chromestatus.com/feature/5117755740913664
- Spec draft, 2026-12-18: https://webmachinelearning.github.io/webmcp/ and https://github.com/webmachinelearning/webmcp (`index.bs`, `README.md`, `implementation-status.md`, `generalized-tool-calling.md`)
- Edge origin trial: https://developer.microsoft.com/en-us/microsoft-edge/origin-trials/trials/0b76fe60-b266-458e-a285-04e375c0c31a
- Mozilla position: https://github.com/mozilla/standards-positions/issues/1412; Bugzilla: https://bugzilla.mozilla.org/show_bug.cgi?id=2018306
- WebKit position: https://github.com/WebKit/standards-positions/issues/670
- Playwright `WebMCP` class: https://playwright.dev/docs/api/class-webmcp (read from the `playwright-core` package types)

## Open questions

- When Chrome exposes `window.toolManager`, and whether Chrome 160 or 161 already has it behind the flag (not measured; Playwright 1.66 bundles Chrome 161).
- Whether the origin trial extension to Chrome 166 is approved.
- Whether Gemini in Chrome calls a page's WebMCP tools (the docs do not say).
- Whether the spec gains a built-in-agent keyword for `exposedTo` (README open question): it would change what a top-level page exposes by default.
