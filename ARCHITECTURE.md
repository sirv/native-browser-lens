# Sirv Lens architecture

Lens is one browser extension (WXT, Manifest V3) for Chrome, Edge, Brave, Chromium and Firefox.
Until 0.12 it had a desktop app in Rust (a daemon, a native messaging host, a CLI and a local MCP
server). Since 0.13 the extension does all of it, and the Rust code is gone from this repository;
it stays readable in git history.

## Parts

```
 Browser profile
┌──────────────────────────────────────────────────────────────┐
│ Pages of the allowed sites                                   │
│   recorder.content.ts: rrweb recording, steps, masked inputs │
│ Background (service worker)                                  │
│   collector: network and console (debugger; Firefox:         │
│   webRequest), screenshots, the last ten minutes per tab     │
│ Side panel, replay editor, review, settings (React)          │
│ Offscreen page: the microphone while the panel is closed     │
│ Engine: IndexedDB `sirv-lens-v1`, export, speech, AI calls   │
└──────────────────────────────────────────────────────────────┘
        │ only when the person chooses it
        ▼
 Issue tracker · AI provider (own key or local) · Share link and Remote MCP (site/worker)
```

- **Collector** (`extension/src/collector`, `entrypoints/background.ts`): reads only sites the
  person allowed. It redacts as it collects: cookies, headers and tokens are never kept, and
  private fields are masked.
- **Engine** (`extension/src/engine`): the store and everything that used to be the desktop app.
  Pages call it through `lens-client.ts`, which dispatches requests in the page, with no other
  process. `extension/src/protocol` holds the request and record types; they were generated from
  the Rust types once and are maintained by hand now.
- **Speech** (`engine/speech.ts`): a model in the browser writes down the voice, or a cloud
  service with the person's own key.
- **Export** (`engine/export.ts`, `engine/repro.ts`): the evidence ZIP with the report, a
  Playwright test, the HAR, the screenshots and the replay, and the `lens-capture.v1` record.
- **Remote MCP** (`engine/mcp-sync.ts`, `site/worker/index.ts`): optional. The extension sends a
  reviewed report to the worker, which keeps it in KV under a hash of the person's token for 90
  days. Coding agents read it over Streamable HTTP MCP with that token.
- **Share link** (`src/share.ts`, `engine/share.ts`, `src/viewer`, `site/worker/index.ts`): the
  extension packs a review (the report, `capture-N.lens.json`, the replay, the screenshots, the
  voice with silence in the cut parts, and copies of the pictures, fonts and other sites' style sheets that the replay names,
  read again from their sites: at most 3 MiB each and 10 MiB in all), gzips
  it and encrypts it with a new AES-256-GCM key, and posts the bytes to the worker, which keeps
  them in KV for 30 days. The link is `/s/<id>#<key>`: the key is never sent to a server.
  `site/public/share.html` with the script built from `src/viewer` reads the bytes, opens them
  with the key and shows the replay under a policy that lets the page load nothing from other
  sites. A delete token, kept in the extension, ends the link.

## Browsers

| Browser | Level | Why |
|---|---|---|
| Chrome, Edge, Brave, Chromium | Full | `debugger` (CDP): request bodies, screenshots after each step |
| Firefox | Limited | No `debugger`; `webRequest` and page probes |
| Safari | Not supported | No CDP |

## Decisions

1. No program beside the browser: nothing to install, update or register, and no account.
2. Recordings stay in the browser profile until the person files, exports, shares or syncs a review.
3. Recording: rrweb first; a tab video (`getDisplayMedia`) for canvas, WebGL and video pages.
4. The AI model is the person's own key or a local model; without one, the person writes the title.
5. Updates come from the browser stores.

## Open checks

- Screenshots show typed text as pixels. Recordings mask inputs and evidence is redacted, but the
  review before filing must make the person check the screenshots and mask what is private.
- Some comments in the extension still name "the app" from the desktop era.
- Firefox without access to all sites saves a recording with an empty 1x1 screenshot. The desktop app
  rendered one from the replay; the extension does not, and a coverage gap says so.
