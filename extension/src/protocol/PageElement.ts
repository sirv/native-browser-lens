import type { Locator } from "./Locator";

/**
 * An element on screen at the moment of the capture, in CSS pixels of the viewport.
 */
export type PageElement = { locator: Locator, x: number, y: number, width: number, height: number, };
