# lens.sirv.studio — design

The site has the look of the Lens app itself: white, Outfit headings, Inter text, Sirv blue. The
product is shown in a browser window on a tinted stage, with what Lens kept floating around it.

## Tokens (site/public/assets/site.css, `:root`; a dark block follows them)

| Token | Job |
| --- | --- |
| `--bg`, `--card` | page ground; buttons, chips and boxes on it |
| `--ink`, `--soft` | text, secondary text |
| `--line` | hairlines between rows |
| `--tint`, `--tint-strong` | the stage behind a product screen, the hero glow |
| `--blue`, `--blue-hover` | actions and the install panel |
| `--blue-ink`, `--blue-wash` | blue as text; step numbers and the summary box |
| `--fail` | failures only (HTTP 500) |
| `--band*` | the one dark panel: what an agent gets |
| `--shadow-window`, `--shadow-card` | the two elevations: a product window, a floating chip |

## Type

- Outfit 650 (self-hosted, from the extension): headings, tight tracking.
- Inter (self-hosted, from the extension): text and controls.
- System monospace: requests, the record excerpt, code.

## Rules

- One blue. Red only for a failure. No second accent.
- A product screen is a real capture, never a drawing. It sits in `.window` (hero) or on `.art`.
  Crop it so its text stays readable; let it bleed off the stage edge.
- The hero chips are real values of the recording: what was said, the step, the failed request.
- One dark panel (agents) and one blue panel (install) per page. Other sections are plain.
- No eyebrows above headings, no icon cards.
- Motion: the hero window rises once and the chips appear in order; the voice bars move. Reduced
  motion shows all of it at once.
- The install panel gives the visitor's browser the white button (`site.js`).

## Sources

Everything shows one real recording on hydrogen.shop (Shopify's Hydrogen demo store), made by
`extension/test/store-shots.mjs <folder>`. The chips and the record excerpt are its real values.

- Product images: `sh site/shots.sh <folder>`.
- og.png: `node site/og.mjs`.
- Browsers keep `/assets/` files for a day, so a changed film or image gets a new file name.
- The film (`film-3.mp4`, 24 s; `film-3.jpg` is its frame at 7.6 s): a second real recording of the same bug,
  captured as screen footage with a tester voice from ElevenLabs; music by ElevenLabs.
- Fonts and their licence: copies of `extension/public/fonts/`.
