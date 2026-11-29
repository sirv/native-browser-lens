import type { BlobRef } from "./BlobRef";
import type { CaptureKind } from "./CaptureKind";
import type { ObservationStatus } from "./ObservationStatus";

/**
 * An observation in a list: no notes, so long notebooks stay under the reply limit.
 */
export type ObservationSummary = { id: number, title: string, url: string | null, createdAt: number, updatedAt: number, captureCount: number, 
/**
 * Session when it holds a Record mode recording.
 */
kind: CaptureKind, 
/**
 * The length of its recordings, in milliseconds.
 */
durationMs: number, voiceCount: number, 
/**
 * Requests that failed in its captures; null when a capture is older than this count.
 */
failedCount: number | null, status: ObservationStatus, 
/**
 * The newest capture's screenshot, for a thumbnail.
 */
thumbnail: BlobRef | null, 
/**
 * The first finding, or the first line of the notes.
 */
headline: string | null, 
/**
 * The VibeQ task of the newest filed review.
 */
taskUrl: string | null, };
