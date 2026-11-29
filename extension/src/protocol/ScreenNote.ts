
export type ScreenNote = { at: number, text: string, 
/**
 * Text and labelled controls that appeared, and those that went away (a page load lists
 * what it showed as appeared).
 */
appeared: Array<string>, gone: Array<string>, 
/**
 * After a click, not a page load.
 */
afterClick: boolean, };
