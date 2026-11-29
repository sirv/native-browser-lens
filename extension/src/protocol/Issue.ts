
/**
 * One problem of a recording that shows several, as its own task.
 */
export type Issue = { title: string, findings: Array<string>, tags: Array<string>, 
/**
 * Where it happens, in seconds on the voice transcript's clock (its `[mm:ss]` lines). Null
 * without a transcript.
 */
fromSeconds: number | null, toSeconds: number | null, };
