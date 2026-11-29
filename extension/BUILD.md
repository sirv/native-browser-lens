# Building the Sirv Lens extension from source

Requirements: Node.js 24 and pnpm 11 (any OS).

```sh
pnpm install --frozen-lockfile
pnpm build:firefox   # Firefox: .output/firefox-mv3
pnpm build           # Chrome:  .output/chrome-mv3
```

`pnpm zip:firefox` makes the same package as the one submitted. The code is TypeScript and React,
bundled by WXT (Vite); nothing is fetched or generated at run time. `src/protocol` holds the
TypeScript types of the extension's own requests and records, committed as source.

The extension needs no other program: it keeps recordings in the browser's own storage.
