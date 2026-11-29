import type { Locator } from "./Locator";

/**
 * The page elements under one mark.
 */
export type MarkTarget = { 
/**
 * The mark's position among the capture's marks, from 1.
 */
mark: number, 
/**
 * `rectangle`, `arrow`, `pen`, `text` or `badge`.
 */
kind: string, elements: Array<Locator>, };
