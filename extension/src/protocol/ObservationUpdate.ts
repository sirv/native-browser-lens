
export type ObservationUpdate = { id: number, revision: number, title: string, notes: string, 
/**
 * Left out (or null), the tags stay as they are.
 */
tags?: Array<string>, };
