import type { BlobRef } from "./BlobRef";
import type { VoiceSegment } from "./VoiceSegment";
import type { VoiceState } from "./VoiceState";

export type VoiceNote = { id: number, observation: number, startedAt: number, durationMs: number, audio: BlobRef, state: VoiceState, language: string | null, segments: Array<VoiceSegment>, 
/**
 * Why the transcription failed, or what it waits for.
 */
detail: string | null, };
