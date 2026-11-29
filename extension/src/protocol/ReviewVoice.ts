import type { VoiceSegment } from "./VoiceSegment";

/**
 * The transcript shared in a review. Optional MP4 narration uses separate local audio references.
 */
export type ReviewVoice = { startedAt: number, durationMs: number, language: string | null, segments: Array<VoiceSegment>, };
