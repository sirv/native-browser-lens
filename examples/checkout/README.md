# A bug that only happens with express delivery

[Play the example](https://lens.sirv.studio/example) or open [the original evidence ZIP](checkout.zip).
The shop is a local demo. It takes no payment and never contacts a delivery service.

The report says “Order failed”. The important step happened earlier. The customer changed delivery
from Standard to Express. The total went from $24 to $30. **Place order** then sent
`POST /orders/express`, which returned HTTP 500. Standard delivery still worked.

We saved this with **Instant replay** in Chromium after the error appeared on a watched tab.
The ZIP contains the final screenshot, page replay, timeline, structured evidence, notes and test.
This capture has request status codes only. It has no voice track or HAR.

## Replay the bug without installing Lens

From the repository root, start the shop with Node.js 24.

```sh
node examples/checkout/shop.mjs
```

In a second terminal, use the repository's Playwright dependency. The example runs on
[localhost](http://127.0.0.1:4178/). You can also try the two delivery options by hand.

```sh
cd extension
pnpm install --frozen-lockfile
pnpm exec playwright install chromium
mkdir -p test/.repro-checkout
unzip -p ../examples/checkout/checkout.zip '*/capture-1.spec.ts' > test/.repro-checkout/capture-1.spec.ts
cd test/.repro-checkout
pnpm exec playwright test capture-1.spec.ts
```

Open `capture-1-reproduced.png`. The order failed. Playwright reports a pass because it completed
both steps and took the screenshot. Lens cannot infer the correct outcome of a purchase.

## Make this a regression test

In the extracted test, change the import to `import { test, expect } from '@playwright/test';`.
Add this line just before the screenshot.

```ts
await expect(page.getByRole('status')).toHaveText('Order confirmed');
```

Run the test again. It should fail. Stop the shop with Ctrl+C, then start the fixed version from
the repository root with `node examples/checkout/shop.mjs --fixed`. Repeat the same test.
It should pass with Express still selected and the total still at $30.

## Capture it yourself

Use the broken version of the shop. Open Lens and choose **Watch this site for an instant replay**.
Allow access. Return to the shop, select **Express**, click **Place order**
and press **Instant replay**. Choose **Review and export**, enter the title and notes, then
**Create review** and **Save evidence ZIP**.

The sample was exported from source with the radio-button fix. The 0.16.1 store build leaves
the radio selection out of the generated test. The timeline still shows the step.
