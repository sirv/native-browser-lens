
export type LiveDigest = { url: string, title: string, 
/**
 * Failed requests, console errors and exceptions.
 */
findings: Array<string>, 
/**
 * The newest steps, requests and console lines, oldest first.
 */
timeline: string, };
