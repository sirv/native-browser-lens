# Store listing texts (Chrome Web Store, Firefox Add-ons)

Packages: `cd extension && LENS_STORE=1 pnpm zip && LENS_STORE=1 pnpm zip:firefox`
(`.output/sirv-lens-extension-<v>-chrome.zip`, `-firefox.zip`, `-sources.zip`). Images: this folder.

## Screenshots

`1-record.png` to `5-private.png` (1280x800) show one real recording on hydrogen.shop, Shopify's
public Hydrogen demo store: a discount code in the cart returns HTTP 500 and the page breaks. The
words come from the in-browser speech model and the title from Claude Haiku through
`scripts/lens-local-proxy.mjs`.
Make them again: `cd extension && pnpm build && node test/store-shots.mjs <folder> && node test/store-frames.mjs <folder>`.

Both stores show the same five images. When they change, replace them in the Chrome Web Store
(Store listing) and in Firefox Add-ons (Edit product page > Images). Firefox wants a caption for each:

1. Record a bug with your voice: use the site and say what is wrong
2. Replay it with your words: your voice, your steps and the network errors on one timeline
3. A draft report from your recording: your own AI model writes the title and findings
4. File a task that an agent can reproduce: Linear, GitHub Issues, Jira, Basecamp or an evidence ZIP
5. Private by default: recordings and your voice stay in your browser

## Name and summary

- Name: Sirv Lens
- Summary (manifest description): Save a bug after it happens on a watched site. Share a replay, failed requests and a Playwright test. Free, no account.
- Category: Developer Tools (Chrome); Web Development (Firefox)
- Homepage: https://lens.sirv.studio
- Support: https://lens.sirv.studio/support, lens@sirv.studio
- Privacy policy: https://lens.sirv.studio/privacy
- Promo video (Chrome): https://www.youtube.com/watch?v=-Aw5SJIS2vg

## Description

No lists of product names in this text. On 2026-11-29 the Chrome Web Store rejected a draft at once for
"excessive keywords" (reference Yellow Argon): the sentence that named six AI providers.

The bug happened once. Now it works. What do you put in the ticket?

Sirv Lens lets you save what happened on a site you already watch. Send a developer the replay, the steps and the request that failed. They can open the link without installing Lens.

How to catch the next one

1. Open the Lens side panel and choose “Watch this site for an instant replay”. Allow access to the site. You can leave your microphone off.
2. Lens now keeps up to 10 minutes per tab in memory on this site. When something breaks, press Instant replay. You can stop watching at any time.
3. Review the evidence. Create a share link or save a ZIP that includes a Playwright test. The test repeats your steps and takes a screenshot. Add an assertion to check the fix.

Want to explain what you expected? Press Record and talk. Lens lines up your words with your clicks and errors. Instant replay cannot recover earlier audio or response bodies.

What else you can do

- Trim and cut, draw on the page, highlight an element, and black out anything private.
- With your own AI key or a local model (optional), Lens writes the title and findings and splits a long recording into one task per problem.
- Open a draft in Linear or GitHub Issues, or copy a summary into Jira Cloud. In Basecamp, Lens fills the title and Notes and attaches your evidence ZIP and, when you recorded one, the tab video. You post the to-do when ready.
- Choose whether to include your recorded voice in a share link. The link lasts 30 days, or until you stop it.
- Keep a copy of the report, replay and available screenshots. When Lens captures response bodies, the ZIP also includes a network archive (HAR).
- "Record tab video" also records the tab as a video (WebM), for pages with canvas, WebGL or video. It goes into the evidence ZIP.
- Coding agents read reviewed recordings over MCP (optional).

Runs completely in your browser
- No companion app and no account. Install the extension and press Record.
- A speech model in the browser writes down your voice. It downloads once (about 650 MB; smaller models are in Settings). You can use a cloud speech service with your own key instead.
- The AI model is yours: connect your own API key, or a local model that runs on your computer.

Private by default
- Lens reads a site only after you allow it, one site at a time. "Stop watching" ends it. The watched minutes stay in memory, and nothing is saved until you record or save an instant replay.
- Recordings and your voice stay in your browser until you file, export or share them. A tab video keeps the sound it was recorded with, which can include your voice.
- Passwords, card numbers and private fields are masked. Cookies, request headers and tokens are never recorded.
- A share link is encrypted in your browser. The key stays in the link, so the Lens server stores a file that it cannot read.
- No analytics and no tracking. Lens sends data only where you choose: your tracker, your AI provider, a share link, and the Lens MCP service when you sync a review for a coding agent.

Why each permission: https://lens.sirv.studio/permissions
Privacy policy: https://lens.sirv.studio/privacy

## Chrome: privacy practices

Single purpose: Lens records a browser session with the user's voice and turns it into a reproducible bug report (the steps, the network and console evidence, and a replay) that the user reviews and files.

Permission justifications:
- debugger: To read what the page did during a recording on sites the user allowed: network requests and their status, bodies of the site's own API calls and failed requests, console errors, and a screenshot after each step. Lens attaches only during a recording, and for a moment when the user saves an instant replay, and only to tabs of allowed sites.
- webRequest: To watch an allowed site between recordings without the debugger: the addresses, methods and status of its requests, kept in memory for ten minutes so the user can save an instant replay of a problem after it happened. Lens only observes; it never blocks or changes a request and reads no bodies this way.
- alarms: To keep the background awake during a recording and while a site is watched.
- sidePanel: Lens works from the side panel: Record, Stop, recordings and notes.
- tabs: To know which site the active tab shows, so Lens collects only on allowed sites, and to open the review page after a recording.
- scripting: To add the recorder (page structure and the user's steps, private fields masked) to tabs of allowed sites.
- activeTab: To capture the tab in front when the user clicks the Lens button or presses its shortcut.
- storage: To keep the user's settings, such as the recording mode and whether to record the voice.
- offscreen: To keep recording the user's voice while the side panel is closed during a recording.
- favicon: To show each site's icon in the side panel.
- Host permissions (optional, http/https): requested for sites you choose to record and for the saved Basecamp destination when you choose to fill its draft.

Remote code: No. All code is in the package.

Data usage (handled in the user's browser, sent only where the user files or shares; a share link is encrypted in the browser and the publisher's server cannot read it): Website content, User activity, Web history, Personally identifiable information (optional recorded voice). Certify: not sold to third parties; not used or transferred for purposes unrelated to the single purpose; not used for creditworthiness or lending.

## Firefox: notes for reviewers

The extension needs no companion app since 0.13. To test: load the add-on, open its sidebar on any http(s) site, press "Record this site", allow the site, then press "Stop and open". The recording opens for review. The site then stays watched: "Instant replay" in the sidebar saves the last minutes of the tab with no recording running.

Source: the package is built with WXT (Vite) from the attached source archive; see BUILD.md in it (`pnpm install --frozen-lockfile && pnpm zip:firefox`). The `<all_urls>` optional permission is requested only because Firefox allows tab screenshots (tabs.captureVisibleTab) only with it; Lens still records only the sites the user adds. Basecamp draft sharing requests optional Firefox data permissions for the selected review content and URLs, recorded interactions in attachments, and microphone audio when included. "Create share link" on a review requests the optional data permissions for website content, website activity and browsing activity, and for personally identifying information when the review has a recorded voice and the person leaves "Include the sound of my voice" on. It reads the pictures, fonts and style sheets that the recording names from their sites again, then uploads the review with them and the voice to lens.sirv.studio, encrypted in the browser (AES-256-GCM; the key is only in the link, after the #). The page that opens a link is built from `extension/src/viewer` by `node site/deploy.mjs`; it is not part of the add-on. The replay of a recording (replay.html) loads the pictures, fonts and style sheets of the recorded page from their sites, as a visit to the page does, and sends no recorded data; "Show images from the site" in the View menu of the replay turns that off.

## Firefox: description

Firefox Add-ons has its own summary and description (Edit product page > Describe Add-on; some
Markdown works). Summary: the manifest description above. It differs from the Chrome text: it says
"sidebar" and "add-on" and names the Firefox limits. Neither text names an MP4: Lens records the
tab video as WebM and cannot convert it.

The bug happened once. Now it works. What do you put in the ticket?

Sirv Lens lets you save what happened on a site you already watch. Send a developer the replay, the steps and the request that failed. They can open the link without installing Lens.

How to catch the next one

1. Open the Lens sidebar and choose “Watch this site for an instant replay”. Allow access to the site. You can leave your microphone off.
2. Lens now keeps up to 10 minutes per tab in memory on this site. When something breaks, press Instant replay. You can stop watching at any time.
3. Review the evidence. Create a share link or save a ZIP that includes a Playwright test. The test repeats your steps and takes a screenshot. Add an assertion to check the fix.

Want to explain what you expected? Press Record and talk. Lens lines up your words with your clicks and errors. Instant replay cannot recover earlier audio or response bodies.

What else you can do

- Trim and cut, draw on the page, highlight an element, and black out anything private.
- With your own AI key or a local model (optional), Lens writes the title and findings and splits a long recording into one task per problem.
- Open a draft in Linear or GitHub Issues, or copy a summary into Jira Cloud. In Basecamp, Lens fills the title and Notes and attaches your evidence ZIP and, when you recorded one, the tab video. You post the to-do when ready.
- Choose whether to include your recorded voice in a share link. The link lasts 30 days, or until you stop it.
- Keep a copy of the report, replay and available screenshots. When Lens captures response bodies, the ZIP also includes a network archive (HAR).
- "Record tab video" also records the tab as a video (WebM), for pages with canvas, WebGL or video. It goes into the evidence ZIP.
- Coding agents read reviewed recordings over MCP (optional).

**Runs completely in your browser**

- No companion app and no account. Install the add-on and press Record.
- A speech model in the browser writes down your voice. It downloads once (about 650 MB; smaller models are in Settings). You can use a cloud speech service with your own key instead.
- The AI model is yours: connect your own API key, or a local model that runs on your computer.

**On Firefox**

- Firefox shows extensions fewer request details than Chromium browsers do.
- Firefox takes screenshots only with access to all sites. Lens asks once, and the grant is optional. Without it, a recording has its replay but no screenshots.

**Private by default**

- Lens reads a site only after you allow it, one site at a time. "Stop watching" ends it. The watched minutes stay in memory, and nothing is saved until you record or save an instant replay.
- Recordings and your voice stay in your browser until you file, export or share them. A tab video keeps the sound it was recorded with, which can include your voice.
- Passwords, card numbers and private fields are masked. Cookies, request headers and tokens are never recorded.
- A share link is encrypted in your browser. The key stays in the link, so the Lens server stores a file that it cannot read. Firefox asks for your consent before Lens uploads it.
- No analytics and no tracking. Lens sends data only where you choose: your tracker, your AI provider, a share link, and the Lens MCP service when you sync a review for a coding agent.

Why each permission: https://lens.sirv.studio/permissions
Privacy policy: https://lens.sirv.studio/privacy
