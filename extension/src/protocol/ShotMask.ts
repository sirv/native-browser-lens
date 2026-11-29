import type { Area } from "./Area";

/**
 * Black boxes over one shot, as fractions (0 to 1) of its width and height.
 */
export type ShotMask = { 
/**
 * The shot's time.
 */
at: number, areas: Array<Area>, };
