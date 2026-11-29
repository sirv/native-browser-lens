
export type Observation = { id: number, title: string, url: string | null, notes: string, 
/**
 * Grows by one with every saved edit; an update must name the revision it started from.
 */
revision: number, 
/**
 * Short labels for the VibeQ task, such as `assets` or `bug`; see `clean_tags`.
 */
tags: Array<string>, 
/**
 * Milliseconds since the Unix epoch.
 */
createdAt: number, updatedAt: number, };
