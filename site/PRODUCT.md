# Sirv Lens — product truth

Inferred by an agent from README.md, the extension and the old site copy (2026-11-21). No ask round
took place; correct anything that is wrong.

## What it is

A free browser extension (Chrome, Edge, Brave, Chromium, Firefox). Since 0.13 there is no desktop
app: everything runs in the extension. The person presses Record in the side panel, uses the site
and talks. Lens keeps the clicks, keys, page changes, network and console, the voice (written down
in the browser by Parakeet TDT or Whisper, or by the person's own Groq or OpenAI key) and an rrweb
replay. Stop opens the recording editor, then a review: title and findings (the person's own AI key
or local model), notes, marks and masks on shots, a replay with captions. The review goes to
Linear, GitHub Issues, Jira Cloud, Basecamp or VibeQ, to an evidence ZIP, or to a coding agent
(Claude Code, Codex, Cursor) through Remote HTTP MCP.

## Unique mechanism

Watch a site directly or record it once. Lens keeps up to ten minutes of each watched tab in memory.
Instant replay saves the page, steps and request statuses after a bug happens. Voice and response
bodies require an active recording. A developer can run the exported Playwright steps locally
and add an assertion for the expected outcome.

## Audience

Web developers, QA people, designers and product people who find bugs in a browser and must hand
them to someone (a person or a coding agent). They read issue trackers, devtools, terminals and
diff views daily.

## Brand commitments

- Name: Sirv Lens. Icon: a blue rounded square with white viewfinder corners and a circle.
- Blue (#2b72ff to #0a4fe0) is the product color; the app follows Sirv's sid-kit tokens.
- Recordings stay local by default. Explain cloud providers, sharing, filing and agent sync separately.
- Free. No numbers, logos, customers or testimonials exist; never invent them.

## Register

The marketing site is Persuade mode: one visitor should understand the mechanism in one viewport,
believe it from real product captures, and download.
