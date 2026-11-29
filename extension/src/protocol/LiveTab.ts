import type { JsonValue } from "./serde_json/JsonValue";

/**
 * One collected tab's buffer, as the extension sends it: the same evidence as a capture, without
 * the screenshot, the shots and the replay.
 */
export type LiveTab = { url: string, title: string, evidence: JsonValue, };
