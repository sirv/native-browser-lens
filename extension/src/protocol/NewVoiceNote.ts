import type { BlobRef } from "./BlobRef";

export type NewVoiceNote = { observation: number, 
/**
 * When the recording began, in Unix milliseconds: segment times are relative to it.
 */
startedAt: number, 
/**
 * A 16 kHz mono 16-bit WAV from UploadChunk.
 */
audio: BlobRef, };
