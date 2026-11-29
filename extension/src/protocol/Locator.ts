
/**
 * Ways to find an element again, best first: test ID, role and accessible name, text, CSS.
 */
export type Locator = { testId: string | null, role: string | null, name: string | null, 
/**
 * Which match it is, from 0, when the role and name match more than one element.
 */
nth: number | null, text: string | null, css: string, };
