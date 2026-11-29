
export type Project = { id: number, name: string, 
/**
 * Exact origins such as `https://shop.example.com`. Evidence is collected only on these.
 */
origins: Array<string>, enabled: boolean, };
