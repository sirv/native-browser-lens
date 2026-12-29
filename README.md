# Sirv Lens

**Save the bug you just saw. Give the developer a replay and a Playwright test.**

Sirv Lens is a free, open-source browser extension. Choose a site to watch.
If a bug appears later, press **Instant replay** to save what happened in that tab.
For a walkthrough, press **Record** and talk through what you expected.

[Watch a checkout fail](https://lens.sirv.studio/example) · [Run the exported test](examples/checkout/) · [See the 24-second film](https://lens.sirv.studio/#film)

[Break a demo checkout](https://lens.sirv.studio/playground) · [Watch four debugging videos](https://lens.sirv.studio/videos) · [Run the timing bugs](examples/timing/) · [Join the pilot](https://lens.sirv.studio/pilot)

Setup guides for [Cursor](https://lens.sirv.studio/cursor), [Codex](https://lens.sirv.studio/codex) and [Claude Code](https://lens.sirv.studio/claude-code).

## Install

- Chrome, Edge, Brave: [Chrome Web Store](https://chromewebstore.google.com/detail/sirv-lens/lihjnfpbomppjmdlnchkookggmefanbg)
- Firefox: [Firefox Add-ons](https://addons.mozilla.org/firefox/addon/sirv-lens/)
- The same packages, with SHA-256 sums: [GitHub Releases](https://github.com/sirv/native-browser-lens/releases/latest)

No account or desktop app required. Open the Lens side panel and allow access to the site you choose.

- **Watch this site for an instant replay** lets you save a bug later. No microphone or speech model needed.
- **Record this site** starts a recording now and keeps the site watched afterward. Turn on **Record my voice** to narrate.

Lens now keeps up to ten minutes per tab in memory on that site. Use **Instant replay**
(Alt+Shift+S) to save the steps, page replay and request statuses. **Stop watching** ends this
for the site. Instant replay cannot recover earlier audio or network response bodies.

## What a developer gets

In the [demo shop](examples/checkout/), standard delivery works. Express delivery changes the
total to $30 and the order fails. The [evidence ZIP](examples/checkout/checkout.zip) connects the
selection and the **Place order** click to `POST /orders/express` returning **HTTP 500**.

Review the report before you share it. Send a replay link that opens without Lens, attach the
ZIP to an issue, or [hand the review to a coding agent](#agents). The exported Playwright test
repeats the actions and takes a screenshot. Add an assertion for the expected result to check a fix.

To include a Playwright test in a new encrypted link, preview the script and select the checkbox before you create the link. The option starts off. Recipients can inspect and copy the script. Review it before running it.

[Optional issue template for maintainers](examples/issue-template.md)

## Develop

See [how Lens works](ARCHITECTURE.md).

Install Node.js 24 and pnpm. The end-to-end test runs in headless Chromium.

```sh
cd extension
pnpm install
pnpm build                      # .output/chrome-mv3; pnpm build:firefox for Firefox
pnpm compile && pnpm test       # TypeScript and unit tests
pnpm exec playwright-core install chromium  # once before the end-to-end test
node ../site/deploy.mjs --dry-run        # builds the website: the end-to-end test opens a share link on it
LENS_E2E=1 pnpm build && pnpm test:e2e   # real Chromium with the extension and a fixture site
```

Load `extension/.output/chrome-mv3` with **Load unpacked** in `chrome://extensions` and click the
Lens button. A `LENS_E2E` build grants the fixture sites ahead of time: never install or ship it.
`scripts/check.sh` runs every check.

## Release

1. Set the same version in `extension/package.json`, `server.json` and the two `plugin/*/plugin.json` files.
2. `cd extension && LENS_STORE=1 pnpm zip && LENS_STORE=1 pnpm zip:firefox` makes the store
   packages in `.output/` (Chrome, Firefox, and the source archive that Firefox Add-ons asks for).
3. A `v*` tag on `main` runs `.github/workflows/release.yml`: it builds the same packages and
   publishes a GitHub Release with SHA256SUMS.
4. Upload the Chrome package in the Chrome Web Store dashboard and the Firefox package with its
   sources in Firefox Add-ons. The store texts are in `site/store/listing.md`.

## Website

`site/` is lens.sirv.studio: the landing page, privacy policy, permissions, terms and support (the
pages the extension stores ask for), the page that opens a share link (`/s/<id>#<key>`; its script
is `extension/src/viewer`), and the share link and Remote MCP server (`site/worker/`), on Cloudflare
Workers. `node site/deploy.mjs` builds `site/dist` and deploys it (`--dry-run` only builds). It
needs `pnpm install` in `extension/` first.

## Agents

Coding agents read the reviews a person synced, reproduce them and prove the fix.

- **Remote MCP.** In Lens, Settings > Coding agents gives one command that
  connects Claude Code, Codex or Cursor to `https://lens.sirv.studio/mcp` with a personal token.
  "Hand off to a coding agent" on a review syncs that review.

  | | |
  | --- | --- |
  | Tools | `list_reviews`, `search_reviews`, `get_review`, `read_review_file`, `query_review_evidence`, `playwright_test` |
  | Prompt | `fix` (a review id, or the VibeQ task it was filed as): `/mcp__sirv-lens__fix 12` in Claude Code |

  Every tool only reads. Page text in every answer is untrusted data.
- **The plugin** (`plugin/`): the `sirv-lens` skill for Claude Code and Codex, which tells an agent
  how to read a review and prove a fix.

  ```
  /plugin marketplace add sirv/native-browser-lens
  /plugin install sirv-lens@sirv-lens
  ```

  In Codex, run

  ```sh
  codex plugin marketplace add sirv/native-browser-lens
  codex plugin add sirv-lens@sirv-lens
  ```

  [Remote server in the MCP Registry](https://registry.modelcontextprotocol.io/v0.1/servers/io.github.sirv%2Fsirv-lens/versions/latest)

- **No MCP?** "Save evidence ZIP" on a review gives the same files: the report, a Playwright test,
  the available screenshots and replay, and a HAR when Lens captured response bodies.

`scripts/lens-local-proxy.mjs` is a small OpenAI-compatible proxy for a local Claude Code or Codex,
for the AI model setting of Lens.

## Issue trackers

Choose your default destination in Lens Settings. Linear and GitHub Issues open a draft with the
reviewed title and summary. Jira Cloud opens its create form with the summary on the clipboard.
For Basecamp, save a to-do list or new-to-do URL once: **Open Basecamp draft** fills the title and
Notes in your signed-in browser and adds the selected files, and you post the to-do. For VibeQ,
sign in under Settings. Use Clipboard for another tracker, or the evidence ZIP.

## License

[Apache License 2.0](LICENSE). Copyright 2026 Sirv LTD. See [NOTICE](NOTICE): the license gives no right
to the names "Sirv" and "Sirv Lens" for a changed version. The fonts on the website have their own
license (`site/public/assets/LICENSE.txt`), and the speech models that Lens downloads keep theirs.
