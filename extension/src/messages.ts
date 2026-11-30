import type { BlobRef } from './protocol/BlobRef';
import type { Capture } from './protocol/Capture';
import type { CaptureMode } from './protocol/CaptureMode';
import type { LensClient } from './lens-client';

/** An uploaded tab video from getDisplayMedia, attached to the recording on Stop. */
export type RecordedVideoRef = { blob: BlobRef; startedAt: number; truncated: boolean };

/** Side panel → background. */
export type BackgroundRequest =
  /** Record mode: everything from now until stopSession becomes one recording. */
  /** `voice`: Chrome records the microphone in the background's offscreen page. */
  | { kind: 'startSession'; tabId: number; voice?: boolean }
  | { kind: 'stopSession'; tabId: number; video?: RecordedVideoRef | null }
  /** A timestamped marker in the tab's running recording: "here it went wrong". */
  | { kind: 'dropMarker'; tabId: number; label?: string }
  /** Ends the recording without saving it: Cancel in the side panel. */
  | { kind: 'discardSession'; tabId: number }
  | { kind: 'tabStatus'; tabId: number }
  | { kind: 'projectsChanged' }
  /** Re-enable Chrome's debugger after the person clicked Cancel on the debugging bar. */
  | { kind: 'resumeDebugger'; tabId: number }
  /** Whether the background's own connection to the app answers: true or false. */
  | { kind: 'lensReachable' }
  /** What the tab's running recording holds so far: a `SessionLive`, or null when none runs. */
  | { kind: 'sessionLive'; tabId: number }
  /** Instant replay: saves what a watched tab did in the last minutes and opens it: a `CaptureResult`. */
  | { kind: 'instantReplay'; tabId: number };

export interface SessionLive {
  steps: number;
  /** Requests that failed: an answer of 400 or more, or no answer. */
  failed: number;
  lastStep: string | null;
  /** The microphone now, 0 to 1; null when the background does not record the voice. */
  level: number | null;
}

export type CaptureResult =
  | { ok: true; capture: Capture; voiceError?: string }
  | { ok: false; error: string };

export type SessionStart =
  | { ok: true; startedAt: number }
  /** `microphoneBlocked`: the person must allow the microphone in a tab first. */
  | { ok: false; error: string; microphoneBlocked?: boolean };

/** Background → the offscreen page (Chrome), which holds a session's microphone. */
export type OffscreenRequest =
  | { target: 'offscreen'; kind: 'mic-start' | 'mic-stop' | 'mic-cancel' | 'mic-level' }
  | { target: 'offscreen'; kind: 'mic-part'; id: number; offset: number };
/**
 * mic-stop gives the WAV's size and an id; mic-part then gives that WAV in base64 parts from
 * `offset` on. The id makes sure every part comes from the same WAV.
 */
export type OffscreenReply =
  | { ok: true; startedAt: number; size?: number; id?: number; wav?: string; level?: number }
  | { ok: false; error: string; blocked?: boolean };
/** One message carries at most 64 MiB: a long voice note goes in parts of this many bytes. */
export const OFFSCREEN_PART_BYTES = 8 * 1024 * 1024;

export interface TabStatus {
  /** The origin when the tab shows an http(s) page. */
  origin: string | null;
  projectId: number | null;
  /** Lens may read this origin (the person granted it). */
  permitted: boolean;
  /** Null when Lens is not collecting on this tab. */
  mode: CaptureMode | null;
  /** The person clicked Cancel on Chrome's debugging bar. */
  debuggerDeclined?: boolean;
  /** Collection is paused from the Lens menu. */
  paused: boolean;
  /** When a Record mode session started in this tab, if one runs. */
  session: number | null;
  /** The session records the microphone in the background (Chrome). */
  voice: boolean;
  /**
   * Whether the recorder runs in the page; null when Lens does not collect here. False on a page
   * that was open before its site was allowed and the browser kept the recorder out: a reload fixes it.
   */
  recorder: boolean | null;
  /** The last server error or script error of a watched tab with no recording, in its last ten minutes. */
  lastError?: { at: number; text: string } | null;
  /** The page shows a large canvas or a video, which the DOM recording replays blank. */
  hasHeavyMedia?: boolean;
}

/** Background → every extension page. */
export type Broadcast =
  | { kind: 'captured'; capture: Capture }
  | { kind: 'annotated'; capture: Capture }
  | { kind: 'tabChanged'; tabId: number };

/**
 * The reply, or undefined when no part of the extension answered (the background was restarting):
 * a caller that reads `ok` uses NO_ANSWER then.
 */
export function send<T>(request: BackgroundRequest): Promise<T | undefined> {
  return browser.runtime.sendMessage(request) as Promise<T | undefined>;
}

export const NO_ANSWER: { ok: false; error: string; microphoneBlocked?: boolean } = {
  ok: false,
  error: 'Lens did not answer in the browser; try again',
};

/**
 * The permission pattern Lens asks for to collect on a site. Firefox grants nothing to scripts for
 * a pattern with a port (the recorder never ran on localhost:3000), so there it is the host on
 * every port. Lens still collects only on the project's exact origins.
 */
export function sitePattern(origin: string): string {
  if (!import.meta.env.FIREFOX) return `${origin}/*`;
  const { protocol, hostname } = new URL(origin);
  return `${protocol}//${hostname}/*`;
}

/** Lens stops watching a site: its project goes, or loses that origin. The browser's grant stays. */
export async function stopWatching(client: LensClient, origin: string) {
  for (const project of await client.request({ method: 'listProjects' })) {
    if (!project.origins.includes(origin)) continue;
    const origins = project.origins.filter((o) => o !== origin);
    if (origins.length) await client.request({ method: 'saveProject', params: { ...project, origins } });
    else await client.request({ method: 'deleteProject', params: { id: project.id } });
  }
  await send({ kind: 'projectsChanged' });
}

export function originOf(url: string | undefined): string | null {
  if (!url) return null;
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:' ? parsed.origin : null;
  } catch {
    return null;
  }
}
