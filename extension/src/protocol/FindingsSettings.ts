
/**
 * The findings a model writes from a recording.
 */
export type FindingsSettings = { enabled: boolean, 
/**
 * `claude` or `codex`; null picks one automatically.
 */
provider: string | null, 
/**
 * A model name for that agent; null is its default.
 */
model: string | null, };
