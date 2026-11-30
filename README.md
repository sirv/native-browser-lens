# Sirv Lens

Record a browser bug with your voice. Lens keeps your steps, the network and the console, and what
you said, and turns them into a task that a developer or a coding agent can reproduce. It is a
browser extension and nothing else: there is no desktop app and no account. See
[ARCHITECTURE.md](ARCHITECTURE.md).

## Install

- Chrome, Edge, Brave: [Chrome Web Store](https://chromewebstore.google.com/detail/sirv-lens/lihjnfpbomppjmdlnchkookggmefanbg)
- Firefox: [Firefox Add-ons](https://addons.mozilla.org/firefox/addon/sirv-lens/)
- The same packages, with SHA-256 sums: [GitHub Releases](https://github.com/sirv/native-browser-lens/releases/latest)

Open the Lens side panel on the site you test and press "Record this site". The browser asks one
time if Lens can read the site, then the recording starts.

After that, Lens watches the site and keeps the last 10 minutes of each of its tabs in memory. When
a problem happens with no recording running, press "Instant replay" (Alt+Shift+S): Lens saves what
just happened and opens it. Chrome shows its debugging bar only during a recording. "Stop watching"
is in the side panel and in Settings, About.

## Develop

Requirements: Node.js 24 and pnpm. The end-to-end test also needs Chromium and a display (or
`xvfb-run`).

```sh
cd extension
pnpm install
pnpm build                      # .output/chrome-mv3; pnpm build:firefox for Firefox
pnpm compile && pnpm test       # TypeScript and unit tests
node ../site/deploy.mjs --dry-run        # builds the website: the end-to-end test opens a share link on it
LENS_E2E=1 pnpm build && pnpm test:e2e   # real Chromium with the extension and a fixture site
```

Load `extension/.output/chrome-mv3` with **Load unpacked** in `chrome://extensions` and click the
Lens button. A `LENS_E2E` build grants the fixture sites ahead of time: never install or ship it.
`scripts/check.sh` runs every check.

## Release

1. Set the same version in `extension/package.json` and the two `plugin/*/plugin.json` files.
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
  /plugin install sirv-lens --marketplace sirv/native-browser-lens
  ```

- **No MCP?** "Save evidence ZIP" on a review gives the same files: the report, a Playwright test,
  the HAR, the screenshots and the replay.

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
