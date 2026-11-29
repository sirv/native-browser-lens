
export type VideoToolsStatus = { ready: boolean, installing: boolean, node: boolean, ffmpeg: boolean, 
/**
 * Why they are not ready, or why the install failed.
 */
detail: string | null, 
/**
 * What the install does now.
 */
progress: string | null, };
