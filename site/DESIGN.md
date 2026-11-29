# lens.sirv.studio — design

The site is the record of one bug, kept like a certified transcript: numbered lines, speakers,
exhibits, redactions. The app keeps Sirv's sid-kit look; the site shares only its blue and icon.

## Tokens (site/public/assets/site.css, `:root`)

| Token | Light | Dark | Job |
| --- | --- | --- | --- |
| `--paper` | oklch(0.985 0.004 258) | oklch(0.17 0.018 262) | page ground |
| `--sheet` | oklch(1 0 0) | oklch(0.205 0.02 262) | the transcript sheet, download boxes |
| `--ink` / `--ink-soft` | 0.2 / 0.42 L | 0.95 / 0.77 L | text, secondary text |
| `--rule` / `--rule-strong` | hairlines | hairlines | section rules, sheet and shot edges |
| `--blue` | oklch(0.51 0.25 258) | oklch(0.53 0.22 259) | actions, exhibit stickers (white text ≥4.5:1) |
| `--blue-ink` | blue as text | blue as text | links, "You said", Q./A. |
| `--fail` | red | red | failures only (HTTP 500) |
| `--band*` | ink band | deeper ink | the one dark band: what an agent gets |
| `--line` | 1.75rem | | the line pitch; section spacing is a multiple of it |

## Type

- Libre Franklin (variable, self-hosted): headings 780–800 with -0.02em tracking, prose 400.
- Courier Prime (self-hosted): transcript lines, times, speakers, exhibit marks, code. Never for prose.

## Rules

- Paper or ink: no gray card fills and no soft shadows. Edges are 1px hairlines, radii 3–6px.
- Product captures are exhibits: a hairline frame and a blue sticker. `Exhibit A` is the film,
  `B` to `E` are the screens of the same recording.
- The headline runs across the page like a case caption; the pitch and the sheet sit under it.
- The three stations (Record, Review, File) are numbered in a gutter behind a double rule, like the
  lines of the sheet.
- The visitor's browser is the solid install box; the other is dashed.
- One motion: the hero lines type in once, in order. Reduced motion shows them at once.
- No eyebrows above headings; the Q./A. marks in Questions are the transcript's own form.

## Sources

Everything shows one real recording on hydrogen.shop (Shopify's Hydrogen demo store), made by
`extension/test/store-shots.mjs <folder>`. The sheet lines and the record excerpt are its real values.

- Exhibits B to E, from that folder:
  `magick step-2-site.png \( -size 2x1280 xc:'#d5d8de' \) step-2-panel.png +append -quality 88 shot-record.webp`,
  `magick replay.png -crop 2784x1560+0+0 +repage -quality 88 shot-replay.webp`,
  `magick review-draft.png -quality 88 shot-review.webp`, `magick review.png -quality 88 shot-file.webp`.
- Exhibit A (`promo.mp4`, `promo.jpg`): the 22-second film, built from the same stills; music by
  ElevenLabs.
- og.png: `node site/og.mjs`.
