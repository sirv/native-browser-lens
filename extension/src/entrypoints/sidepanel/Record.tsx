import { useEffect, useRef, useState } from 'react';
import { addVoiceNote as persistVoiceNote } from '@/engine/db';
import type { LensClient } from '@/lens-client';
import { NO_ANSWER, send, type CaptureResult, type RecordedVideoRef, type SessionLive, type SessionStart, type TabStatus } from '@/messages';
import { AlertIcon, FlagIcon, MicIcon, ReplayIcon, StopIcon } from '@/ui/icons';
import { recordTabVideo, VideoCancelled, type RecordedVideo, type VideoRecording } from '@/video';
import { MicrophoneBlocked, record, toWav, type Recording } from '@/voice';
import { purge, spool, spooled, unspool } from '@/voice-spool';
import type { SpeechStatus } from '@/protocol/SpeechStatus';

export function hostOf(url: string | null | undefined) {
  try {
    return url ? new URL(url).host : null;
  } catch {
    return null;
  }
}

/** Chromium serves site icons to extensions; Firefox does not, so it gets the host's initial. */
export function SiteIcon({ origin }: { origin: string }) {
  const [failed, setFailed] = useState(!browser.runtime.getURL('/').startsWith('chrome-extension://'));
  if (failed) return <span className="site-icon site-initial">{(hostOf(origin) ?? '?')[0]?.toUpperCase()}</span>;
  const src = browser.runtime.getURL(`/_favicon/?pageUrl=${encodeURIComponent(origin)}&size=32` as '/');
  return <img className="site-icon" src={src} alt="" onError={() => setFailed(true)} />;
}

/** What Lens reads on a site, by how it collects there. */
const READS = {
  deep: 'Lens reads the network, the console and errors.',
  limited: import.meta.env.FIREFOX
    ? 'Lens reads network metadata only: this browser has no debugger.'
    : 'Lens watches this site, ready for an instant replay.',
  screenshotOnly: 'Screenshots only: the browser refused the debugger.',
} as const;

/** How many microphone levels the recording card shows, newest at the right. */
const BARS = 40;

/**
 * The speech model in one line under "Record my voice". A recording starts without the model:
 * Lens keeps the voice and writes its words after the download.
 */
function SpeechLine({ client, speech, onChange }: { client: LensClient; speech: SpeechStatus; onChange: (next: SpeechStatus) => void }) {
  const [problem, setProblem] = useState<string | null>(null);
  const model = speech.model;
  if (model.state === 'ready') return null;
  const mb = (bytes: number) => Math.round(Number(bytes) / 1e6);
  const failed = (error: Error) => setProblem(error.message);
  const install = () => (setProblem(null), void client.request({ method: 'installSpeech' }).then(onChange, failed));
  const cancel = () => (setProblem(null), void client.request({ method: 'cancelSpeechDownload' }).then(onChange, failed));
  return (
    <p className="small muted record-sub" aria-label="Speech model" role="group">
      {model.state === 'downloading' ? (
        <>
          <span className="record-progress" aria-hidden="true">
            <span style={{ width: `${(Number(model.received) / Math.max(1, Number(model.total))) * 100}%` }} />
          </span>
          <span className="num">
            {mb(model.received)} of {mb(model.total)} MB
          </span>{' '}
          <button type="button" className="link" onClick={cancel}>
            Cancel download
          </button>
        </>
      ) : (
        <>
          {model.state === 'failed'
            ? `The speech model did not download: ${model.reason}.`
            : `Words need the speech model, one ${mb(speech.downloadBytes)} MB download.`}{' '}
          <button type="button" className="link" onClick={install}>
            {model.state === 'failed' ? 'Try again' : 'Download'}
          </button>
        </>
      )}
      {problem && <span className="danger-text"> {problem}</span>}
    </p>
  );
}

type Kept = { wav: Blob; startedAt: number; tab: number; session: number };

/** The voice a closed panel left for this recording, as a WAV; null when none. */
async function fromSpool(tab: number, session: number): Promise<Kept | null> {
  const found = await spooled(tab, session);
  if (!found?.parts.length) return null;
  const wav = found.type === 'audio/wav' ? found.parts[0]! : await toWav(new Blob(found.parts, { type: found.type })).catch(() => null);
  return wav && { wav, startedAt: found.startedAt, tab, session };
}

/** The default shortcut with Alt, Shift and this key, as the keyboard shows it. */
export const shortcut = (key: string) => (navigator.userAgent.includes('Mac') ? ['⌥', '⇧', key] : ['Alt', 'Shift', key]);
export const shortcutText = (key: string) => shortcut(key).join(navigator.userAgent.includes('Mac') ? '' : '+');

/** The keys of a shortcut inside a button; hidden from its accessible name. */
export function Keys({ letter }: { letter: string }) {
  return (
    <span className="keys" aria-hidden="true">
      {shortcut(letter).map((k) => (
        <kbd key={k} className="kbd">
          {k}
        </kbd>
      ))}
    </span>
  );
}

const clock = (ms: number) => {
  const s = Math.max(0, Math.floor(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};

/**
 * Firefox takes a tab screenshot only with access to all sites (or right after a toolbar click). Without
 * it, a recording has its replay but no screenshots; the grant stays optional, offered here once.
 * Lens still collects only on the sites the person adds.
 */
const ALL_SITES = { origins: ['<all_urls>'] };
export function ScreenNotice() {
  const [seen, setSeen] = useStored('lens.screenNotice', false);
  const [granted, setGranted] = useState(true);
  useEffect(() => {
    if (import.meta.env.FIREFOX) void browser.permissions.contains(ALL_SITES).then(setGranted, () => {});
  }, []);
  if (!import.meta.env.FIREFOX || granted || seen) return null;
  return (
    <div role="note" className="notice" data-tone="info">
      <span>
        Screenshots: Firefox takes them only with access to all sites. Without it, a recording has its replay but
        no screenshots. Lens still collects only on the sites you add.{' '}
        <button
          type="button"
          className="btn btn-ghost btn-sm"
          onClick={async () => {
            // The first await of the click: Firefox asks only during the person's gesture.
            setGranted(await browser.permissions.request(ALL_SITES).catch(() => false));
            setSeen(true);
          }}
        >
          Allow
        </button>
        <button type="button" className="btn btn-ghost btn-sm" onClick={() => setSeen(true)}>
          Not now
        </button>
      </span>
    </div>
  );
}

/** A setting kept in the browser profile; stays in sync across already-open extension tabs. */
export function useStored<T>(key: string, initial: T): [T, (value: T) => void] {
  const [value, setValue] = useState(initial);
  const initialRef = useRef(initial);
  initialRef.current = initial;
  useEffect(() => {
    let alive = true;
    void browser.storage.local
      .get(key)
      .then((found) => alive && found[key] !== undefined && setValue(found[key] as T))
      .catch(() => {});
    const onChanged = (changes: Record<string, { newValue?: unknown }>, area: string) => {
      if (area !== 'local' || !(key in changes)) return;
      const next = changes[key]?.newValue;
      setValue(next === undefined ? initialRef.current : (next as T));
    };
    browser.storage.onChanged?.addListener(onChanged);
    return () => {
      alive = false;
      browser.storage.onChanged?.removeListener(onChanged);
    };
  }, [key]);
  return [value, (next: T) => (setValue(next), void browser.storage.local.set({ [key]: next }).catch(() => {}))];
}

/**
 * The card of this site. Record starts a session in this tab (and the microphone, when chosen); Stop
 * saves everything since as one recording and opens it; Cancel ends it and saves nothing. A running
 * recording takes the whole card.
 */
export function RecordControls({
  client,
  tabId,
  site,
  compact,
  problem,
  onProblem,
  onAllow,
  onPause,
  onUnwatch,
  onRefresh,
}: {
  client: LensClient;
  tabId: number | null;
  site: TabStatus | null;
  /** One line: the list or a recording below has the room. */
  compact: boolean;
  problem: string | null;
  onProblem: (message: string | null) => void;
  /** Asks the browser for this site, as the first await of a click. The new status, or null when refused. */
  onAllow: () => Promise<TabStatus | null>;
  /** Pauses or resumes Lens on all sites. */
  onPause: () => void;
  /** Lens stops watching this site. */
  onUnwatch: () => void;
  onRefresh: () => void;
}) {
  const [voice, setVoice] = useStored('lens.voice', true);
  /** Also film the tab via getDisplayMedia, for canvas, WebGL and video that the DOM recording replays blank. */
  const [videoMode, setVideoMode] = useStored('lens.videoMode', false);
  const [notice, setNotice] = useState<string | null>(null);
  const [marked, setMarked] = useState(false);
  const [busy, setBusy] = useState(false);
  const [now, setNow] = useState(Date.now());
  /** Firefox: the panel's one microphone, and the tab whose recording it belongs to. */
  const microphone = useRef<Recording | null>(null);
  const microphoneTab = useRef<number | null>(null);
  /** The tab video recorded in the panel via getDisplayMedia, and which tab it belongs to. */
  const videoRec = useRef<VideoRecording | null>(null);
  const videoTab = useRef<number | null>(null);
  const keptVideo = useRef<{ film: RecordedVideo; tab: number; session: number } | null>(null);
  /** The voice of a Stop that the app did not take: the next Stop in that tab saves it. */
  const keptVoice = useRef<Kept | null>(null);
  /** The recording the panel's microphone spools for, once the background named it. */
  const spoolFor = useRef<number | null>(null);
  const spoolFailed = useRef(false);
  const running = site?.session ?? null;
  /** The recording whose Stop failed: Stop again can still save it. */
  const [failedStop, setFailedStop] = useState<number | null>(null);
  /** Cancel asks once more before the recording goes: there is no way back. */
  const [confirmDiscard, setConfirmDiscard] = useState(false);
  /** The one-line card shows its options on demand. */
  const [optionsOpen, setOptionsOpen] = useState(false);
  // A confirmation belongs to one recording in one tab.
  useEffect(() => setConfirmDiscard(false), [tabId, running]);
  // With the voice on, the speech model must be there to write it down: offer it here, once.
  const [speech, setSpeech] = useState<SpeechStatus | null>(null);
  const downloading = speech?.model.state === 'downloading';
  useEffect(() => {
    if (!voice) return;
    let alive = true;
    const load = () =>
      client
        .request({ method: 'speechStatus' })
        .then((s) => alive && setSpeech(s))
        .catch(() => {});
    void load();
    const timer = downloading ? setInterval(load, 1000) : undefined;
    return () => {
      alive = false;
      clearInterval(timer);
    };
  }, [client, voice, downloading]);

  useEffect(() => {
    if (running === null) return;
    const timer = setInterval(() => setNow(Date.now()), 500);
    return () => clearInterval(timer);
  }, [running]);

  /** What the running recording holds so far, and the last microphone levels: asked a few times a second. */
  const [live, setLive] = useState<SessionLive | null>(null);
  const [levels, setLevels] = useState<number[]>([]);
  useEffect(() => {
    setLive(null);
    setLevels([]);
    if (running === null || tabId === null) return;
    let alive = true;
    const ask = async () => {
      const found = (await send<SessionLive | null>({ kind: 'sessionLive', tabId }).catch(() => null)) ?? null;
      if (!alive) return;
      setLive(found);
      // Firefox records the voice in this panel; Chrome in the background, which gives its level.
      const level = microphoneTab.current === tabId && microphone.current ? microphone.current.level() : (found?.level ?? null);
      setLevels((old) => (level === null ? [] : [...old, level].slice(-BARS)));
    };
    void ask();
    const timer = setInterval(() => void ask(), 250);
    return () => {
      alive = false;
      clearInterval(timer);
    };
  }, [running, tabId]);

  // Firefox: if the session stopped externally (e.g. Alt+Shift+R shortcut) while the sidebar held the mic,
  // release the microphone so the browser mic indicator does not stay stuck on.
  useEffect(() => {
    if (running !== null || tabId === null) return;
    if (microphoneTab.current === tabId && microphone.current) {
      microphone.current.cancel();
      microphone.current = microphoneTab.current = null;
    }
    if (videoTab.current === tabId && videoRec.current) {
      videoRec.current.cancel();
      videoRec.current = videoTab.current = null;
    }
  }, [running, tabId]);

  // Firefox only: closing the panel ends its microphone; the session keeps running in the tab, and
  // the voice so far waits in the spool for its Stop. Chrome records the voice in the background,
  // so it survives the panel.
  useEffect(() => () => (microphone.current?.cancel(), videoRec.current?.cancel()), []);
  const inBackground = !import.meta.env.FIREFOX;

  // One start at a time: a second click while the first starts would start the microphone again,
  // and the second start cancels the first one's voice.
  async function start() {
    if (busy || tabId === null) return;
    setBusy(true);
    let film: VideoRecording | null = null;
    try {
      // The first await of the click: browsers open the screen-share picker only during a user gesture.
      if (videoMode) {
        try {
          film = await recordTabVideo({ includeMic: voice });
          setNotice(null);
        } catch (error) {
          setNotice(
            error instanceof VideoCancelled
              ? 'No tab video: screen sharing was cancelled. Lens records the page and steps.'
              : `No tab video: ${(error as Error).message}. Lens records the page and steps.`,
          );
        }
      } else {
        setNotice(null);
      }
      await begin(film);
    } finally {
      setBusy(false);
    }
  }

  /** A new site: the browser asks for it in this click, then the recording starts. */
  async function allowAndStart() {
    if (busy) return;
    setBusy(true);
    try {
      // The first await of the click: the browser asks for a site only during the person's gesture.
      const status = await onAllow();
      if (!status) return;
      if (!status.mode) return onProblem('Lens does not read this site yet. Try again.');
      // The page was open before the grant and has no recorder: the card now says to reload it.
      if (status.recorder === false) return;
      // The screen-share picker needs a click of its own.
      if (videoMode) return setNotice('Lens can read this site now. Press Record to start with the tab video.');
      await begin(null);
    } finally {
      setBusy(false);
    }
  }

  /** What this watched tab did in the last minutes: the background saves it and opens it. */
  async function instantReplay() {
    if (busy || tabId === null) return;
    setBusy(true);
    onProblem(null);
    try {
      const saved = (await send<CaptureResult>({ kind: 'instantReplay', tabId })) ?? NO_ANSWER;
      if (!saved.ok) onProblem(`The instant replay was not saved: ${saved.error}`);
    } catch (error) {
      onProblem(`The instant replay was not saved: ${(error as Error).message}`);
    } finally {
      setBusy(false);
    }
  }

  async function mark() {
    if (tabId === null) return;
    const reply = (await send<{ ok: boolean; error?: string }>({ kind: 'dropMarker', tabId })) ?? NO_ANSWER;
    if (!reply.ok) return onProblem(`The marker was not added: ${reply.error}`);
    setMarked(true);
  }
  useEffect(() => {
    if (!marked) return;
    const timer = setTimeout(() => setMarked(false), 1500);
    return () => clearTimeout(timer);
  }, [marked]);
  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => setNotice(null), 8000);
    return () => clearTimeout(timer);
  }, [notice]);

  async function begin(film: VideoRecording | null) {
    if (tabId === null) {
      film?.cancel();
      return;
    }
    onProblem(null);
    if (voice && !inBackground) {
      // One microphone: a recording with voice in another tab keeps it until its Stop.
      if (microphone.current && microphoneTab.current !== tabId) {
        film?.cancel();
        return onProblem('Stop the recording in the other tab first: it is using the microphone.');
      }
      try {
        // Earlier recordings of this tab are over: their voice can only be stale now.
        await purge((entry) => entry.tab !== tabId);
        const tab = tabId;
        spoolFor.current = null;
        spoolFailed.current = false;
        microphone.current = await record((parts, type, startedAt) => {
          const session = spoolFor.current;
          if (session === null) return;
          spool({ tab, session, startedAt, type, parts }).catch((error: Error) => {
            if (spoolFailed.current) return;
            spoolFailed.current = true;
            onProblem(`Keep this panel open until Stop: the browser does not keep your voice (${error.message}).`);
          });
        });
        microphoneTab.current = tabId;
      } catch (error) {
        film?.cancel();
        if (error instanceof MicrophoneBlocked) {
          await browser.tabs.create({ url: browser.runtime.getURL('/microphone.html') });
          return onProblem('Allow the microphone in the tab that opened, then press Record again.');
        }
        return onProblem(`The microphone did not start: ${(error as Error).message}`);
      }
    }
    const started = (await send<SessionStart>({ kind: 'startSession', tabId, voice: voice && inBackground })) ?? NO_ANSWER;
    if (!started.ok) {
      film?.cancel();
      if (microphoneTab.current === tabId) {
        microphone.current?.cancel();
        microphone.current = microphoneTab.current = null;
      }
      if (started.microphoneBlocked) {
        await browser.tabs.create({ url: browser.runtime.getURL('/microphone.html') });
        return onProblem('Allow the microphone in the tab that opened, then press Record again.');
      }
      return onProblem(started.error);
    }
    if (film) {
      videoRec.current?.cancel();
      videoRec.current = film;
      videoTab.current = tabId;
    }
    if (microphoneTab.current === tabId) spoolFor.current = started.startedAt;
    setNow(Date.now());
  }

  async function stop() {
    if (tabId === null || running === null) return;
    const session = running;
    setBusy(true);
    setConfirmDiscard(false);
    const mine = microphoneTab.current === tabId;
    const spoken = mine ? microphone.current : null;
    if (mine) microphone.current = microphoneTab.current = null;
    const mineVideo = videoTab.current === tabId;
    const activeVideo = mineVideo ? videoRec.current : null;
    if (mineVideo) videoRec.current = videoTab.current = null;
    try {
      const mineKept = keptVoice.current?.tab === tabId && keptVoice.current.session === session;
      const kept = mineKept ? keptVoice.current : spoken ? null : await fromSpool(tabId, session);
      const mineKeptVideo = keptVideo.current?.tab === tabId && keptVideo.current.session === session;
      const film = mineKeptVideo ? keptVideo.current!.film : activeVideo ? await activeVideo.stop().catch(() => null) : null;
      let uploadedVideo: RecordedVideoRef | null = null;
      if (film) {
        const blob = await client
          .upload(film.webm, 'video/webm' as Parameters<LensClient['upload']>[1])
          .catch(() => null);
        if (blob) uploadedVideo = { blob, startedAt: film.startedAt, truncated: film.truncated };
        else keptVideo.current = { film, tab: tabId, session };
      }
      let decodeVoiceError: string | null = null;
      const [result, wav] = await Promise.all([
        send<CaptureResult>({ kind: 'stopSession', tabId, video: uploadedVideo }).then((reply) => reply ?? NO_ANSWER),
        kept
          ? Promise.resolve(kept.wav)
          : spoken
            ? spoken.stop().catch((error: Error) => {
                decodeVoiceError = error.message;
                return null;
              })
            : Promise.resolve(null),
      ]);
      const startedAt = kept?.startedAt ?? spoken?.startedAt;
      if (!result.ok) {
        setFailedStop(session);
        if (film) keptVideo.current = { film, tab: tabId, session };
        // The background keeps the session; the voice waits here for Stop again.
        if (wav && startedAt !== undefined) {
          keptVoice.current = { wav, startedAt, tab: tabId, session };
          // Also past this panel: closing it before Stop again keeps the voice.
          const kept = spool({ tab: tabId, session, startedAt, type: 'audio/wav', parts: [wav] }).then(
            () => '',
            (error: Error) => ` Keep this panel open: the browser does not keep your voice (${error.message}).`,
          );
          return onProblem(`The recording was not saved: ${result.error}${await kept}`);
        }
        return onProblem(`The recording was not saved: ${result.error}`);
      }
      if (kept) keptVoice.current = null;
      if (film) keptVideo.current = null;
      setFailedStop(null);
      // The recording is saved: a voice note that fails says so, and the review still opens.
      let voiceProblem: string | null = result.voiceError ?? null;
      if (decodeVoiceError) {
        voiceProblem = `The recording is saved, but its voice note could not be decoded: ${decodeVoiceError}`;
      }
      try {
        if (wav && startedAt !== undefined) {
          const audio = await client.upload(wav, 'audio/wav');
          // Save as 'waiting' without starting heavy ONNX inside the sidebar; replay.html/review.html opens next and transcribes it cleanly.
          await persistVoiceNote({ observation: result.capture.observation, startedAt, audio });
        }
        await unspool(tabId, session).catch(() => {});
      } catch (error) {
        // The voice stays in the browser's spool; only the voice note is missing.
        voiceProblem = `The recording is saved, but its voice note is not: ${(error as Error).message}`;
      }
      onProblem(voiceProblem);
      const nextPage = result.capture.recording
        ? `/replay.html?capture=${result.capture.id}`
        : `/review.html?observation=${result.capture.observation}`;
      await browser.tabs.create({
        url: browser.runtime.getURL(nextPage as '/'),
        active: true,
      });
    } catch (error) {
      onProblem(`The recording was not saved: ${(error as Error).message}`);
    } finally {
      setBusy(false);
    }
  }

  /** Cancel: the recording and its voice go unsaved, and the tab collects on as before Record. */
  async function discard() {
    if (tabId === null || running === null) return;
    setBusy(true);
    try {
      // The voice goes only once the background confirms: else Stop again can still save it.
      const done = (await send<{ ok: boolean; error?: string }>({ kind: 'discardSession', tabId })) ?? NO_ANSWER;
      if (!done.ok) return onProblem(`The recording was not discarded: ${done.error}`);
      if (microphoneTab.current === tabId) {
        microphone.current?.cancel();
        microphone.current = microphoneTab.current = null;
      }
      if (videoTab.current === tabId) {
        videoRec.current?.cancel();
        videoRec.current = videoTab.current = null;
      }
      keptVoice.current = null;
      keptVideo.current = null;
      await unspool(tabId, running).catch(() => {});
      setFailedStop(null);
      onProblem(null);
    } catch (error) {
      onProblem(`The recording was not discarded: ${(error as Error).message}`);
    } finally {
      setConfirmDiscard(false);
      setBusy(false);
    }
  }

  const alert = problem && (
    <div role="alert" className="notice">
      <AlertIcon />
      <span>{problem}</span>
    </div>
  );
  const host = hostOf(site?.origin);

  if (running !== null) {
    const filmed = videoTab.current === tabId || keptVideo.current?.tab === tabId;
    const spoken = Boolean(microphone.current || keptVoice.current || site?.voice);
    const bars = Array.from({ length: BARS }, (_, i) => levels[levels.length - BARS + i] ?? 0);
    const steps = live?.steps ?? 0;
    const failed = live?.failed ?? 0;
    return (
      <>
      <section className="card site live" aria-label="Recording">
        <div className="live-head">
          <span className="rec-dot" aria-hidden="true" />
          <span className="live-timer num" role="timer" aria-label="Recording time">
            {clock(now - running)}
          </span>
          {site?.origin && (
            <span className="small muted live-site">
              <SiteIcon key={site.origin} origin={site.origin} />
              <span>{host}</span>
            </span>
          )}
        </div>
        {/* The status is what is recorded, not the clock: a ticking live region reads out every second. */}
        <span className="sr-only" role="status" aria-label="Recording">
          {spoken ? 'Screen, steps and your voice' : 'Screen and steps'}
          {filmed && ' · video'}
        </span>
        {levels.length > 0 && (
          <div className="live-level" role="status" aria-label="Microphone">
            <MicIcon size={14} />
            <span className="live-bars" aria-hidden="true">
              {bars.map((level, i) => (
                <i key={i} style={{ transform: `scaleY(${Math.max(0.12, Math.min(1, Math.sqrt(level)))})` }} />
              ))}
            </span>
            <span className="small">{Math.max(...levels) > 0.02 ? 'Lens hears you' : 'No sound yet'}</span>
          </div>
        )}
        <dl className="live-seen small">
          <div>
            <dt className="muted">Last step</dt>
            <dd title={live?.lastStep ?? undefined}>{live?.lastStep ?? 'Nothing yet. Use the site as usual.'}</dd>
          </div>
          <div>
            <dt className="muted">So far</dt>
            <dd className="num">
              {steps} {steps === 1 ? 'step' : 'steps'} ·{' '}
              <span className={failed ? 'fail' : undefined}>
                {failed === 0 ? 'no failed requests' : `${failed} failed ${failed === 1 ? 'request' : 'requests'}`}
              </span>
            </dd>
          </div>
          {filmed && (
            <div>
              <dt className="muted">Video</dt>
              <dd>Keep this panel open.</dd>
            </div>
          )}
        </dl>
        {confirmDiscard ? (
          <div className="live-actions" data-confirm>
            <button type="button" className="btn btn-secondary btn-lg" autoFocus onClick={() => setConfirmDiscard(false)}>
              Keep recording
            </button>
            <button type="button" className="btn btn-danger btn-lg" onClick={() => void discard()} disabled={busy}>
              Discard it for good
            </button>
          </div>
        ) : (
          <>
            <div className="live-actions">
              <button
                type="button"
                className="btn btn-secondary btn-lg live-mark"
                title={`Drop a marker (${shortcutText('M')})`}
                onClick={() => void mark()}
              >
                <FlagIcon />
                {marked ? 'Marked' : 'Mark'}
              </button>
              <button
                type="button"
                className="btn btn-danger btn-lg"
                title={`Stop and open the recording (${shortcutText('R')})`}
                onClick={() => void stop()}
                disabled={busy}
              >
                <StopIcon />
                {busy ? 'Saving…' : failedStop === running ? 'Stop again' : 'Stop and open'}
              </button>
            </div>
            <button
              type="button"
              className="link small muted live-cancel"
              title="End the recording without saving it"
              onClick={() => setConfirmDiscard(true)}
              disabled={busy}
            >
              Cancel the recording
            </button>
          </>
        )}
        {notice && (
          <span className="small muted" role="note">
            {notice}
          </span>
        )}
        {alert}
      </section>
      {site?.debuggerDeclined && tabId !== null && (
        <div role="note" className="notice" data-tone="warning">
          <span>
            Debugging cancelled: from here this recording has no network or console.{' '}
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => void send({ kind: 'resumeDebugger', tabId }).then(onRefresh)}>
              Reconnect debugger
            </button>
          </span>
        </div>
      )}
      <p className="small muted live-tip">
        {spoken
          ? 'Say what you see: what is wrong, and what you expected. Lens writes your words beside the steps.'
          : 'Use the site as usual. Press Mark at the moment that something goes wrong.'}
      </p>
      </>
    );
  }

  if (!site?.origin) {
    return (
      <section className="card site" aria-label="This site">
        <p className="small muted">Open a web page (http or https) to record it.</p>
        {alert}
      </section>
    );
  }

  const collecting = site.mode !== null;
  const options = (
    <div className="record-options">
      <label className="check">
        <input type="checkbox" checked={voice} onChange={(e) => setVoice(e.target.checked)} />
        <span>
          <MicIcon size={14} /> Record my voice
        </span>
      </label>
      {voice && speech && <SpeechLine client={client} speech={speech} onChange={setSpeech} />}
      <label className="check">
        <input type="checkbox" checked={videoMode} onChange={(e) => setVideoMode(e.target.checked)} />
        <span>
          Record tab video <span className="muted">for canvas, WebGL and video. Keep this panel open.</span>
        </span>
      </label>
      {!videoMode && site.hasHeavyMedia && (
        <p className="small muted record-sub" role="note">
          This page shows a canvas or a video. Turn on Record tab video to record its pixels.
        </p>
      )}
    </div>
  );
  const recordButton = (large: boolean) => (
    <button
      type="button"
      className={`btn btn-primary record-go${large ? ' btn-lg btn-block' : ''}`}
      onClick={() => void (collecting ? start() : allowAndStart())}
      disabled={busy}
      title={collecting ? `Record (${shortcutText('R')})` : undefined}
    >
      <span className="rec-dot rec-dot-still" aria-hidden="true" />
      {collecting ? 'Record' : 'Record this site'}
      {large && collecting && <Keys letter="R" />}
    </button>
  );
  const seen = site.lastError
    ? `Lens saw ${site.lastError.text} at ${new Date(site.lastError.at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}.`
    : null;
  /** A watched site: what just happened is in memory, and this saves it. */
  const replay = (large: boolean) =>
    collecting && (
      <div className="replay" data-large={large || undefined}>
        <button
          type="button"
          className={`btn btn-secondary record-go${large ? ' btn-lg btn-block' : ' btn-sm'}`}
          onClick={() => void instantReplay()}
          disabled={busy}
          title={`Save what just happened in this tab (${shortcutText('S')})`}
        >
          <ReplayIcon />
          Instant replay
          {large && <Keys letter="S" />}
        </button>
        <span className="small muted" role={seen ? 'status' : undefined} data-tone={seen ? 'warning' : undefined}>
          {seen ?? 'Lens keeps the last 10 minutes of this tab.'}
        </span>
      </div>
    );
  const links = collecting ? (
    <button type="button" className="link small" onClick={onUnwatch} disabled={busy}>
      Stop watching {host}
    </button>
  ) : (
    <button type="button" className="link small" onClick={() => void onAllow()} disabled={busy}>
      Watch this site for an instant replay
    </button>
  );
  const below = (
    <>
      {site.recorder === false && tabId !== null && (
        <div role="note" className="notice" data-tone="warning">
          <span>
            Reload this page to record it: it was open before Lens could read this site, so the browser keeps the
            recorder out until it loads again.{' '}
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => void browser.tabs.reload(tabId)}>
              Reload
            </button>
          </span>
        </div>
      )}
      {notice && (
        <span className="small muted" role="note">
          {notice}
        </span>
      )}
      {alert}
    </>
  );
  const asks = !collecting && !site.permitted && (
    <p className="small muted">The browser asks one time if Lens can read {host}. Then the recording starts.</p>
  );

  if (site.paused) {
    return (
      <section className="card site" aria-label="This site">
        <div className="site-row">
          <SiteIcon key={site.origin} origin={site.origin} />
          <div className="site-text">
            <span className="site-host" title={site.origin}>
              {host}
            </span>
            <span className="small muted">Lens is paused and reads no site.</span>
          </div>
          <button type="button" className="btn btn-secondary btn-sm" onClick={onPause}>
            Resume
          </button>
        </div>
        {alert}
      </section>
    );
  }

  if (compact) {
    return (
      <section className="card site" aria-label="This site">
        <div className="site-row">
          <SiteIcon key={site.origin} origin={site.origin} />
          <div className="site-text">
            <span className="site-host" title={site.origin}>
              {host}
            </span>
            <span className="small muted">
              Voice {voice ? 'on' : 'off'} · video {videoMode ? 'on' : 'off'}{' '}
              <button
                type="button"
                className="link"
                aria-expanded={optionsOpen}
                aria-controls="record-options"
                aria-label={optionsOpen ? 'Close the recording options' : 'Change the recording options'}
                onClick={() => setOptionsOpen(!optionsOpen)}
              >
                {optionsOpen ? 'Close' : 'Change'}
              </button>
            </span>
          </div>
          {recordButton(false)}
        </div>
        {asks}
        {replay(false)}
        {optionsOpen && (
          <div id="record-options" className="record-more">
            {options}
            {links}
            {collecting && (
              <button type="button" className="link small" onClick={onPause}>
                Pause Lens on all sites
              </button>
            )}
          </div>
        )}
        {below}
      </section>
    );
  }

  return (
    <section className="card site" aria-label="This site">
      <div className="site-row">
        <SiteIcon key={site.origin} origin={site.origin} />
        <div className="site-text">
          <span className="site-host" title={site.origin}>
            {host}
          </span>
          <span className="small muted">
            {site.mode ? READS[site.mode] : 'Lens does not read this site yet.'}
          </span>
        </div>
        {collecting && (
          <button type="button" className="btn btn-ghost btn-sm" title="Lens stops reading all sites until you resume it" onClick={onPause}>
            Pause
          </button>
        )}
      </div>
      {recordButton(true)}
      {asks}
      {replay(true)}
      {options}
      {links}
      {below}
    </section>
  );
}
