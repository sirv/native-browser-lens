import type { ModelState } from "./ModelState";

export type SpeechStatus = { model: ModelState, 
/**
 * The engines found next to Lens, best first, such as `GPU (Vulkan)` and `CPU`.
 */
engines: Array<string>, 
/**
 * The model's name, for the settings page.
 */
modelName: string, downloadBytes: number, };
