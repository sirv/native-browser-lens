
export type BrowserCheck = { name: string, installed: boolean, 
/**
 * The browser can start this Lens binary for the Lens extension.
 */
registered: boolean, 
/**
 * What is wrong, and what fixes it, when it is not registered.
 */
problem: string | null, };
