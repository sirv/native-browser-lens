import type { Locator } from "./Locator";
import type { Point } from "./Point";

/**
 * A note at a moment of the recording, with an optional drawing over the page.
 */
export type Annotation = { id: string, at: number, text: string, 
/**
 * Strokes in CSS pixels of the recorded page's viewport.
 */
drawing: Array<Array<Point>>, 
/**
 * The page elements under the drawing, for an agent.
 */
elements: Array<Locator>, };
