import type { BlobRef } from "./BlobRef";
import type { CaptureKind } from "./CaptureKind";
import type { CaptureMode } from "./CaptureMode";
import type { Edits } from "./Edits";
import type { Shape } from "./Shape";
import type { Shot } from "./Shot";

export type Capture = { id: number, observation: number, createdAt: number, pageUrl: string, pageTitle: string, mode: CaptureMode, screenshot: BlobRef, 
/**
 * The full `Evidence` as JSON.
 */
evidence: BlobRef, eventCount: number, gapCount: number, annotations: Array<Shape>, 
/**
 * rrweb events as a JSON array.
 */
recording: BlobRef | null, kind: CaptureKind, startedAt: number, edits: Edits, shots: Array<Shot>, };
