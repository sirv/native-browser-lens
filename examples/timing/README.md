# Two bugs that depend on timing

Start the [shop](shop.mjs) with `node examples/timing/shop.mjs`. It only listens on localhost. No orders leave the page.
Stop it and add `--fixed` to try each repair.

* [Double order](http://127.0.0.1:4179/) · Double-click **Place order**. The [Lens recording](double.zip) shows two clicks and two successful requests. Disabling the button immediately prevents a second click in this demo. A real checkout also needs server-side safeguards against duplicate orders.
* [Stale search](http://127.0.0.1:4179/find) · Type **blue** quickly. Blue appears first, then Black returns. In the [Lens recording](search.zip), the request for **bl** finished after **blue**. The fix ignores old responses.

The exported tests are starting points. Two separate clicks can wait for a disabled button. Filling the entire word skips the intermediate requests. [The regression check](check.mjs) uses a double click and individual keystrokes and checks both the broken and fixed outcomes.

From the repository root with Node.js 24 and pnpm installed, run

```sh
(cd extension && pnpm install --frozen-lockfile && pnpm exec playwright install chromium)
node examples/timing/check.mjs
```
