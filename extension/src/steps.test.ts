import { describe, expect, it } from 'vitest';
import { failedRequests, stepsOf } from './steps';
import type { Action } from './protocol/Action';

const page = 'https://app.test/assets';
const action = (kind: Action['kind'], extra: Partial<Action> = {}): Action => ({
  timestamp: 1,
  kind,
  url: page,
  target: null,
  value: null,
  masked: false,
  ...extra,
});

describe('stepsOf', () => {
  it('names failures by request, drops browser cancels, and keeps names short', () => {
    const steps = stepsOf(
      [
        action('click', {
          target: { testId: null, role: null, name: null, nth: null, css: 'div', text: 'New Ctrl+K Upload Sirv account Filter Layout Sort View' },
        }),
        action('navigate', { timestamp: 2, url: 'https://app.test/assets/library?x=1' }),
      ],
      [
        { timestamp: 3, kind: 'request', data: { requestId: 'a', url: 'https://app.test/api/assets', method: 'POST' } },
        { timestamp: 4, kind: 'networkFailure', data: { requestId: 'a', errorText: 'NS_ERROR_DOM_NETWORK_ERR' } },
        { timestamp: 5, kind: 'request', data: { requestId: 'b', url: 'https://app.test/api/x', method: 'GET' } },
        { timestamp: 6, kind: 'networkFailure', data: { requestId: 'b', errorText: 'NS_BINDING_ABORTED' } },
        { timestamp: 7, kind: 'response', data: { requestId: 'c', url: 'https://cdn.other/p.png', status: 404 } },
      ],
      page,
    );
    expect(steps.map((s) => s.text)).toEqual([
      'Click “New Ctrl+K Upload Sirv account Filter…”',
      'Go to /assets/library?x=1',
      'Request failed · POST /api/assets',
      'HTTP 404 · cdn.other/p.png',
    ]);
  });
});

describe('failedRequests', () => {
  it('counts answers of 400 or more and requests with no answer, not browser cancels or console errors', () => {
    expect(
      failedRequests([
        { timestamp: 1, kind: 'response', data: { status: 200 } },
        { timestamp: 2, kind: 'response', data: { status: 500 } },
        { timestamp: 3, kind: 'networkFailure', data: { errorText: 'net::ERR_CONNECTION_RESET' } },
        { timestamp: 4, kind: 'networkFailure', data: { errorText: 'net::ERR_ABORTED' } },
        { timestamp: 5, kind: 'console', data: { level: 'error', text: 'boom' } },
        { timestamp: 6, kind: 'response', data: null },
      ]),
    ).toBe(2);
  });
});
