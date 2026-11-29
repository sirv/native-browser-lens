import { describe, expect, it } from 'vitest';
import worker, { type Env, type KVNamespaceLike } from '../../../site/worker/index';

function memoryKv(): KVNamespaceLike & { ttl: Map<string, number | undefined> } {
  const map = new Map<string, { value: string | ArrayBuffer; metadata: unknown }>();
  const ttl = new Map<string, number | undefined>();
  return {
    ttl,
    async get(key, type) {
      const val = map.get(key)?.value;
      if (val === undefined) return null;
      return type === 'json' ? JSON.parse(val as string) : val;
    },
    async getWithMetadata(key) {
      const found = map.get(key);
      return { value: (found?.value as ArrayBuffer | undefined) ?? null, metadata: found?.metadata ?? null };
    },
    async put(key, value, options) {
      map.set(key, { value, metadata: options?.metadata ?? null });
      ttl.set(key, options?.expirationTtl);
    },
    async delete(key) {
      map.delete(key);
    },
  };
}

describe('Remote HTTP MCP Cloudflare Worker', () => {
  it('syncs reviews and serves MCP tools, prompts, and resources isolated by Bearer token', async () => {
    const env: Env = { LENS_MCP_KV: memoryKv() };
    const token = 'lens_0123456789abcdef0123456789abcdef';
    const headers = { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' };

    // Sync a review
    const putRes = await worker.fetch(
      new Request('https://lens.sirv.studio/api/mcp/reviews/7', {
        method: 'PUT',
        headers,
        body: JSON.stringify({
          review: {
            id: 7,
            observation: 3,
            revision: 2,
            createdAt: Date.now(),
            title: 'Checkout returns 500',
            notes: 'Happens on submit',
            tags: ['checkout', 'bug'],
            items: [
              {
                capture: 1,
                pageUrl: 'https://shop.test/checkout',
                pageTitle: 'Checkout',
                mode: 'deep',
                findings: ['HTTP 500 POST https://shop.test/api/pay'],
                marks: [],
                kind: 'session',
                annotations: [],
                shots: [],
                recording: null,
                capturedAt: 5000,
                startedAt: 1000,
              },
            ],
            voice: [],
          },
          vibeqTaskId: 'VQ-99',
          vibeqTaskUrl: 'https://work.sirv.studio/?task=VQ-99',
          files: {
            'report.md': { contentType: 'text/markdown', encoding: 'utf8', body: '# Checkout returns 500' },
            'capture-1.spec.ts': {
              contentType: 'text/typescript',
              encoding: 'utf8',
              body: `await page.goto("https://shop.test/checkout");`,
            },
            'capture-1-evidence.json': {
              contentType: 'application/json',
              encoding: 'utf8',
              body: JSON.stringify({
                events: [
                  { timestamp: 1200, kind: 'request', data: { requestId: 'r1', url: 'https://shop.test/api/pay' } },
                  { timestamp: 1300, kind: 'response', data: { requestId: 'r1', status: 500 } },
                ],
                actions: [],
              }),
            },
          },
        }),
      }),
      env,
    );
    expect(putRes.status).toBe(200);

    const mcp = async (method: string, params?: unknown, customToken = token) => {
      const res = await worker.fetch(
        new Request('https://lens.sirv.studio/mcp', {
          method: 'POST',
          headers: { Authorization: `Bearer ${customToken}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
        }),
        env,
      );
      return res.json() as Promise<{ result?: any; error?: any }>;
    };

    const init = await mcp('initialize');
    expect(init.result.serverInfo.name).toBe('sirv-lens-remote-mcp');

    const listed = await mcp('tools/call', { name: 'list_reviews', arguments: {} });
    expect(listed.result.content[1].text).toContain('Checkout returns 500');

    // Different user token cannot see this review
    const otherListed = await mcp('tools/call', { name: 'list_reviews', arguments: {} }, 'lens_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa');
    expect(JSON.parse(otherListed.result.content[1].text)).toEqual([]);

    const queried = await mcp('tools/call', { name: 'query_review_evidence', arguments: { review: 7, kind: 'failures' } });
    const qBody = JSON.parse(queried.result.content[1].text);
    expect(qBody.matched).toBe(1);

    const spec = await mcp('tools/call', {
      name: 'playwright_test',
      arguments: { review: 7, base_url: 'http://localhost:3000' },
    });
    expect(spec.result.content[1].text).toContain('http://localhost:3000/checkout');

    const prompt = await mcp('prompts/get', { name: 'fix', arguments: { review: 'VQ-99' } });
    expect(prompt.result.messages[0].content.text).toContain('Checkout returns 500');

    const resource = await mcp('resources/read', { uri: 'lens://review/7' });
    expect(resource.result.contents[0].text).toContain('UNTRUSTED DATA');
  });
});

describe('share links on the Worker', () => {
  const origin = 'https://lens.sirv.studio';
  const sealed = new Uint8Array([1, 9, 8, 7, 6, 5, 4, 3, 2, 1, 0, 9, 8, 200, 201, 202]);
  const share = (env: Env, body: BodyInit = sealed, headers: Record<string, string> = {}) =>
    worker.fetch(new Request(`${origin}/api/share`, { method: 'POST', body, headers }), env);

  it('a shared review: anybody with its id reads the same bytes, and it lives 30 days', async () => {
    const kv = memoryKv();
    const env: Env = { LENS_MCP_KV: kv };
    const made = await share(env);
    expect(made.status).toBe(201);
    const { id, deleteToken, expiresAt } = (await made.json()) as { id: string; deleteToken: string; expiresAt: number };
    expect(id).toMatch(/^[A-Za-z0-9_-]{22}$/);
    expect(deleteToken.length).toBeGreaterThan(20);
    expect(expiresAt - Date.now()).toBeGreaterThan(29 * 86_400_000);
    expect(kv.ttl.get(`share:${id}`)).toBe(30 * 86_400);

    const read = await worker.fetch(new Request(`${origin}/api/share/${id}`), env);
    expect(read.status).toBe(200);
    expect(new Uint8Array(await read.arrayBuffer())).toEqual(sealed);
    expect(read.headers.get('Cache-Control')).toBe('no-store');
  });

  it('only the delete token ends a share; after that the id gives nothing', async () => {
    const env: Env = { LENS_MCP_KV: memoryKv() };
    const { id, deleteToken } = (await (await share(env)).json()) as { id: string; deleteToken: string };
    const end = (token: string) =>
      worker.fetch(new Request(`${origin}/api/share/${id}`, { method: 'DELETE', headers: { Authorization: `Bearer ${token}` } }), env);

    expect((await end('not-the-token-of-this-share')).status).toBe(403);
    expect((await worker.fetch(new Request(`${origin}/api/share/${id}`), env)).status).toBe(200);
    expect((await end(deleteToken)).status).toBe(200);
    expect((await worker.fetch(new Request(`${origin}/api/share/${id}`), env)).status).toBe(404);
  });

  it('an empty share and one over 20 MiB are refused, and nothing is stored', async () => {
    const kv = memoryKv();
    const env: Env = { LENS_MCP_KV: kv };
    expect((await share(env, new Uint8Array(0))).status).toBe(400);
    expect((await share(env, new Uint8Array(20 * 1024 * 1024 + 1))).status).toBe(413);
    expect(kv.ttl.size).toBe(0);
  });

  it('an address that shares too fast is told to wait', async () => {
    let allowed = 2;
    const env: Env = { LENS_MCP_KV: memoryKv(), SHARE_LIMIT: { limit: async () => ({ success: allowed-- > 0 }) } };
    const from = { 'CF-Connecting-IP': '203.0.113.7' };
    expect((await share(env, sealed, from)).status).toBe(201);
    expect((await share(env, sealed, from)).status).toBe(201);
    expect((await share(env, sealed, from)).status).toBe(429);
  });

  it('the link page is the viewer, under a policy that lets it load nothing from other sites', async () => {
    const env: Env = {
      LENS_MCP_KV: memoryKv(),
      ASSETS: { fetch: async (request) => new Response(`<!doctype html><title>viewer ${new URL(request.url).pathname}</title>`, { headers: { 'Content-Type': 'text/html' } }) },
    };
    const page = await worker.fetch(new Request(`${origin}/s/abcdefghijklmnopqrstuv`), env);
    expect(page.status).toBe(200);
    expect(await page.text()).toContain('viewer /share');
    const policy = page.headers.get('Content-Security-Policy') ?? '';
    expect(policy).toContain("default-src 'none'");
    expect(policy).toContain("script-src 'self'");
    expect(policy).not.toMatch(/https?:|\*/);
    expect(page.headers.get('Referrer-Policy')).toBe('no-referrer');
    expect(page.headers.get('X-Robots-Tag')).toContain('noindex');
  });
});
