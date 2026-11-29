
export type ModelState = { "state": "missing" } | { "state": "downloading", received: number, total: number, } | { "state": "ready" } | { "state": "failed", reason: string, };
