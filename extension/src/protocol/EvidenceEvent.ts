import type { JsonValue } from "./serde_json/JsonValue";

export type EvidenceEvent = { timestamp: number, kind: string, data: JsonValue, };
