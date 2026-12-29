import { useCallback, useEffect, useRef, useState } from 'react';
import { LensClient } from '@/lens-client';
import { originOf, send, sitePattern, stopWatching, type Broadcast, type TabStatus } from '@/messages';
import type { Capture } from '@/protocol/Capture';
import type { Hello } from '@/protocol/Hello';
import type { ObservationSummary } from '@/protocol/ObservationSummary';
import type { Observation } from '@/protocol/Observation';
import { AlertIcon, BackIcon, CameraIcon, DeleteIcon, FileIcon, LensMark, LinkIcon, MicIcon, PenIcon, PlayIcon, SettingsIcon } from '@/ui/icons';
import { readable, splitNotes } from '@/findings';
import type { BlobRef } from '@/protocol/BlobRef';
import { VoiceNotes } from './Voice';
import { RecordControls, ScreenNotice, hostOf, useStored } from './Record';

type Connection = { state: 'connecting' } | { state: 'ready'; hello: Hello } | { state: 'failed'; message: string };

function ago(ms: number) {
  const minutes = Math.round((Date.now() - ms) / 60_000);
  if (minutes < 1) return 'just now';
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours} h ago`;
  return new Date(ms).toLocaleDateString();
}

export function App() {
  const [client, setClient] = useState<LensClient | null>(null);
  const [connection, setConnection] = useState<Connection>({ state: 'connecting' });
  const [observations, setObservations] = useState<ObservationSummary[] | null>(null);
  const [selected, setSelected] = useState<number | null>(null);
  const [tabId, setTabId] = useState<number | null>(null);
  const [site, setSite] = useState<TabStatus | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const lastWebTab = useRef<number | null>(null);

  /**
   * The tab this panel works on: `?tab=` when given, else the active tab of the panel's window. A
   * Lens page (review, annotate) is not a site, so the panel keeps the last web tab it targeted.
   */
  const refreshSite = useCallback(async () => {
    const pinned = Number(new URLSearchParams(location.search).get('tab'));
    let id: number | null = pinned || null;
    if (!id) {
      const [active] = await browser.tabs.query({ active: true, currentWindow: true });
      const web = originOf(active?.url) !== null;
      id = web ? (active?.id ?? null) : lastWebTab.current;
      if (id !== null && !web) await browser.tabs.get(id).catch(() => (id = null));
    }
    if (id !== null) lastWebTab.current = id;
    setTabId(id);
    const status = id === null ? null : ((await send<TabStatus>({ kind: 'tabStatus', tabId: id }).catch(() => null)) ?? null);
    setSite(status);
    return status;
  }, []);

  useEffect(() => {
    let alive = true;
    const lens = new LensClient();
    setClient(lens);
    Promise.all([lens.request({ method: 'hello' }), lens.request({ method: 'listObservations' })])
      .then(([hello, list]) => {
        if (!alive) return;
        setConnection({ state: 'ready', hello });
        setObservations(list);
        void send({ kind: 'projectsChanged' }).catch(() => {});
      })
      .catch((error: Error) => {
        if (!alive) return;
        setConnection({ state: 'failed', message: error.message });
      });
    void refreshSite();
    const listener = (message: Broadcast) => {
      if (message.kind === 'tabChanged') void refreshSite();
      if (message.kind === 'captured') {
        void lens.request({ method: 'listObservations' }).then(setObservations);
        setSelected(message.capture.observation);
      }
    };
    browser.runtime.onMessage.addListener(listener);
    return () => {
      alive = false;
      browser.runtime.onMessage.removeListener(listener);
      lens.disconnect();
    };
  }, [refreshSite]);

  const reloadObservations = useCallback(() => {
    void client?.request({ method: 'listObservations' }).then(setObservations);
  }, [client]);
  // Titles and transcripts finish in the background: the list looks again now and then.
  useEffect(() => {
    if (connection.state !== 'ready') return;
    const timer = setInterval(reloadObservations, 10_000);
    return () => clearInterval(timer);
  }, [connection.state, reloadObservations]);

  async function togglePaused() {
    if (!client) return;
    const nextPaused = !site?.paused;
    await client.request({ method: 'setPaused', params: { paused: nextPaused } });
    await send({ kind: 'projectsChanged' });
    await refreshSite();
  }

  /** Asks the browser for this site and adds it. The new status, or null when that failed. */
  async function track(): Promise<TabStatus | null> {
    if (!client || !site?.origin) return null;
    const origin = site.origin;
    const refused = (message: string) => (setProblem(message), null);
    let granted: boolean;
    try {
      // The first await of the click: the browser asks only during the person's gesture.
      granted = await browser.permissions.request({ origins: [sitePattern(origin)] });
    } catch (error) {
      return refused((error as Error).message);
    }
    if (!granted) return refused(`Lens may not read ${origin}.`);
    try {
      if (site.projectId === null) {
        await client.request({
          method: 'saveProject',
          params: { id: null, name: new URL(origin).host, origins: [origin], enabled: true },
        });
      }
      await send({ kind: 'projectsChanged' });
      const status = await refreshSite();
      setProblem(null);
      return status;
    } catch (error) {
      return refused((error as Error).message);
    }
  }

  const current = observations?.find((o) => o.id === selected) ?? null;
  const recording = site?.session != null;

  return (
    <div className="panel">
      <header className="topbar">
        <LensMark />
        <span className="brand">Lens</span>
        <span
          className="conn"
          data-state={connection.state}
          role="status"
          aria-label="Status"
          title={connection.state === 'failed' ? connection.message : undefined}
        >
          {connection.state === 'connecting' && 'Loading…'}
          {connection.state === 'ready' && 'Ready'}
          {connection.state === 'failed' && 'Storage error'}
        </span>
        <button
          type="button"
          className="btn btn-ghost btn-icon btn-sm"
          aria-label="Settings"
          title="Settings"
          onClick={() => void browser.runtime.openOptionsPage()}
        >
          <SettingsIcon />
        </button>
      </header>

      {connection.state === 'failed' && (
        <div role="alert" className="notice">
          <AlertIcon />
          <span>Lens local storage failed to open: {connection.message}</span>
        </div>
      )}

      {connection.state === 'ready' && client && (
        <>
          <ScreenNotice />
          <RecordControls
            client={client}
            tabId={tabId}
            site={site}
            compact={current !== null || (observations?.length ?? 0) > 0}
            problem={problem}
            onProblem={setProblem}
            onAllow={track}
            onPause={() => void togglePaused().catch((error: Error) => setProblem(error.message))}
            onUnwatch={() =>
              site?.origin &&
              void stopWatching(client, site.origin).then(refreshSite, (error: Error) => setProblem(error.message))
            }
            onRefresh={() => void refreshSite()}
          />

          {/* A running recording has the panel: the list and an open recording wait for its Stop. */}
          {recording ? null : current ? (
            <Detail
              key={current.id}
              client={client}
              observation={current}
              onBack={() => setSelected(null)}
              onSaved={reloadObservations}
            />
          ) : (
            <Observations client={client} list={observations} onOpen={setSelected} onChanged={reloadObservations} />
          )}
        </>
      )}
    </div>
  );
}

/** Screenshots shown in the list, kept for the life of the panel. */
const thumbnails = new Map<string, Promise<string>>();

function Thumbnail({ client, blob }: { client: LensClient; blob: BlobRef | null }) {
  const [src, setSrc] = useState<string | null>(null);
  useEffect(() => {
    if (!blob) return;
    let cached = thumbnails.get(blob.sha256);
    if (!cached) {
      cached = client.readBlob(blob).then((data) => URL.createObjectURL(data));
      thumbnails.set(blob.sha256, cached);
    }
    void cached.then(setSrc).catch(() => thumbnails.delete(blob.sha256));
  }, [client, blob]);
  return <span className="obs-thumb">{src && <img src={src} alt="" />}</span>;
}

function dayOf(ms: number) {
  const day = new Date(ms);
  day.setHours(0, 0, 0, 0);
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const days = Math.round((today.getTime() - day.getTime()) / 86_400_000);
  if (days === 0) return 'Today';
  if (days === 1) return 'Yesterday';
  return day.toLocaleDateString([], { weekday: days < 7 ? 'long' : undefined, day: 'numeric', month: 'short' });
}

const length = (ms: number) => {
  const s = Math.max(1, Math.round(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};

function Observations({
  client,
  list,
  onOpen,
  onChanged,
}: {
  client: LensClient;
  list: ObservationSummary[] | null;
  onOpen: (id: number) => void;
  onChanged: () => void;
}) {
  // Search the titles and findings; show all, the ones still to file, or the filed ones.
  const [query, setQuery] = useState('');
  const [show, setShow] = useStored<'all' | 'open' | 'filed'>('lens.listFilter', 'all');
  const [problem, setProblem] = useState<string | null>(null);
  if (list === null) {
    return (
      <div className="list-skeleton" aria-hidden="true">
        <span className="skeleton" />
        <span className="skeleton" />
      </div>
    );
  }
  const words = query.trim().toLowerCase();
  const shown = list.filter(
    (o) =>
      (show === 'all' || (show === 'filed') === (o.status === 'filed')) &&
      (!words || `${o.title} ${o.headline ?? ''}`.toLowerCase().includes(words)),
  );
  const days: [string, ObservationSummary[]][] = [];
  for (const o of shown) {
    const day = dayOf(Number(o.createdAt));
    if (days.at(-1)?.[0] === day) days.at(-1)![1].push(o);
    else days.push([day, [o]]);
  }
  async function remove(o: ObservationSummary) {
    if (!confirm(`Delete “${o.title}” with its recordings and notes? Tasks already filed stay in your tracker.`)) return;
    setProblem(null);
    await client
      .request({ method: 'deleteObservation', params: { id: o.id } })
      .catch((error: Error) => setProblem(`“${o.title}” was not deleted: ${error.message}`));
    onChanged();
  }
  return (
    <section className="observations" aria-label="Your recordings">
      <div className="section-head">
        <h2>Recordings</h2>
        {list.length > 0 && (
          <span className="small muted num">{shown.length === list.length ? list.length : `${shown.length} of ${list.length}`}</span>
        )}
      </div>
      {problem && (
        <div role="alert" className="notice">
          <AlertIcon />
          <span>{problem}</span>
        </div>
      )}
      {/* Shown while a filter or search is on, so it can always be cleared. */}
      {(list.length > 5 || show !== 'all' || words) && (
        <div className="obs-tools">
          <input
            className="input obs-search"
            type="search"
            aria-label="Search recordings"
            placeholder="Search titles and findings"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
          <div className="segmented" role="group" aria-label="Show">
            {(
              [
                ['all', 'All'],
                ['open', 'To file'],
                ['filed', 'Filed'],
              ] as const
            ).map(([value, label]) => (
              <button key={value} type="button" className="btn btn-sm" aria-pressed={show === value} onClick={() => setShow(value)}>
                {label}
              </button>
            ))}
          </div>
        </div>
      )}
      {list.length > 0 && shown.length === 0 && <p className="small muted">Nothing matches.</p>}
      {list.length === 0 ? (
        <div className="empty">
          <p>Nothing recorded yet.</p>
          <ol className="first-steps small muted">
            <li>Press Record and use the site as usual.</li>
            <li>Say what you see as you go: what is wrong, what you expected.</li>
            <li>Press Stop. Lens opens the recording with your words, to cut, annotate and file.</li>
          </ol>
        </div>
      ) : (
        days.map(([day, items]) => (
          <div key={day} className="obs-day">
            <h3 className="label">{day}</h3>
            <ul className="obs-list" aria-label={day === 'Today' ? 'Recordings of today' : `Recordings of ${day}`}>
              {items.map((o) => (
                <li key={o.id} className="obs-item">
                  <button type="button" className="obs-row" onClick={() => onOpen(o.id)}>
                    <Thumbnail client={client} blob={o.thumbnail} />
                    <span className="obs-text">
                      <span className="obs-title">{o.title}</span>
                      <span className="obs-headline small muted">
                        {o.failedCount !== null && (
                          <>
                            <span className={o.failedCount ? 'fail' : undefined}>
                              {o.failedCount === 0
                                ? 'No failed requests'
                                : `${o.failedCount} failed ${o.failedCount === 1 ? 'request' : 'requests'}`}
                            </span>
                            {hostOf(o.url) && ' · '}
                          </>
                        )}
                        {hostOf(o.url)}
                      </span>
                      <span className="obs-meta small muted num">
                        {o.kind === 'session' ? (
                          <span className="obs-kind">
                            <span className="rec-dot rec-dot-still" aria-hidden="true" />
                            {length(Number(o.durationMs))}
                          </span>
                        ) : (
                          <span className="obs-kind">
                            <CameraIcon size={12} />
                            {o.captureCount > 1 ? `${o.captureCount} captures` : 'Capture'}
                          </span>
                        )}
                        {o.voiceCount > 0 && (
                          <span className="obs-kind" title="With voice">
                            <MicIcon size={12} />
                          </span>
                        )}
                        <span>{ago(Number(o.createdAt))}</span>
                      </span>
                    </span>
                    {o.status !== 'draft' && (
                      <span className="pill obs-status" data-tone={o.status === 'filed' ? 'success' : 'info'}>
                        {o.status === 'filed' ? 'Filed' : 'Reviewed'}
                      </span>
                    )}
                  </button>
                  {originOf(o.taskUrl ?? undefined) && (
                    <a
                      className="btn btn-ghost btn-icon btn-sm obs-task"
                      href={o.taskUrl ?? undefined}
                      target="_blank"
                      rel="noreferrer"
                      aria-label={`Open the filed task of ${o.title}`}
                      title="Open the filed task"
                    >
                      <LinkIcon />
                    </a>
                  )}
                  <button
                    type="button"
                    className="btn btn-ghost btn-icon btn-sm obs-delete"
                    aria-label={`Delete ${o.title}`}
                    title="Delete"
                    onClick={() => void remove(o)}
                  >
                    <DeleteIcon />
                  </button>
                </li>
              ))}
            </ul>
          </div>
        ))
      )}
    </section>
  );
}

function Detail({
  client,
  observation,
  onBack,
  onSaved,
}: {
  client: LensClient;
  observation: ObservationSummary;
  onBack: () => void;
  onSaved: () => void;
}) {
  const [record, setRecord] = useState<Observation | null>(null);
  const [captures, setCaptures] = useState<Capture[] | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let alive = true;
    const load = () =>
      void client
        .request({ method: 'listCaptures', params: { observation: observation.id } })
        .then((list) => alive && (setCaptures(list), setProblem(null)))
        .catch((error: Error) => alive && setProblem(error.message));
    load();
    const listener = (message: Broadcast) => {
      if ((message.kind === 'captured' || message.kind === 'annotated') && message.capture.observation === observation.id) load();
    };
    browser.runtime.onMessage.addListener(listener);
    return () => {
      alive = false;
      browser.runtime.onMessage.removeListener(listener);
    };
  }, [client, observation.id, attempt]);
  // The report as text. Lens writes the title and the findings in the background: the list's
  // `updatedAt` says when to read them again.
  const [reportProblem, setReportProblem] = useState<string | null>(null);
  useEffect(() => {
    let alive = true;
    client
      .request({ method: 'getObservation', params: { id: observation.id } })
      .then((found) => alive && (setRecord(found), setReportProblem(null)))
      .catch((error: Error) => alive && setReportProblem(`The report did not load: ${error.message}`));
    return () => {
      alive = false;
    };
  }, [client, observation.id, observation.updatedAt]);
  /** A voice note's words go to the end of the notes; the review page edits them. */
  async function appendNote(text: string) {
    try {
      const latest = await client.request({ method: 'getObservation', params: { id: observation.id } });
      const notes = latest.notes.trim() ? `${latest.notes.trimEnd()}\n\n${text}` : text;
      setRecord(
        await client.request({
          method: 'updateObservation',
          params: { id: observation.id, revision: latest.revision, title: latest.title, notes, tags: latest.tags },
        }),
      );
      setReportProblem(null);
      onSaved();
    } catch (error) {
      setReportProblem(`The words were not added to the notes: ${(error as Error).message}`);
    }
  }
  const open = (path: string) => void browser.tabs.create({ url: browser.runtime.getURL(path as '/') });
  const newest = captures?.at(-1);
  const review = `/review.html?observation=${observation.id}`;
  const parts = record ? splitNotes(record.notes) : null;
  return (
    <section className="detail" aria-label="Recording">
      <div className="detail-top">
        <button type="button" className="btn btn-ghost btn-sm back" onClick={onBack}>
          <BackIcon size={14} />
          All recordings
        </button>
        {originOf(observation.taskUrl ?? undefined) ? (
          <a className="pill" data-tone="success" href={observation.taskUrl ?? undefined} target="_blank" rel="noreferrer" title={observation.taskUrl ?? undefined}>
            Filed · Open task
          </a>
        ) : (
          observation.status !== 'draft' && (
            <span className="pill" data-tone={observation.status === 'filed' ? 'success' : 'info'}>
              {observation.status === 'filed' ? 'Filed' : 'Reviewed'}
            </span>
          )
        )}
      </div>
      <h2 className="detail-title">{record?.title ?? observation.title}</h2>
      {captures === null && problem ? (
        <div role="alert" className="notice">
          <AlertIcon />
          <span>
            The captures did not load: {problem}.{' '}
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => setAttempt((n) => n + 1)}>
              Try again
            </button>
          </span>
        </div>
      ) : captures === null ? (
        <span className="hero skeleton" aria-hidden="true" />
      ) : newest ? (
        <Hero client={client} capture={newest} onOpen={() => open(newest.recording ? `/replay.html?capture=${newest.id}` : `/annotate.html?capture=${newest.id}`)} />
      ) : (
        <p className="small muted">Nothing recorded here yet.</p>
      )}
      <div className="detail-actions">
        <button type="button" className="btn btn-primary" onClick={() => open(review)}>
          <FileIcon />
          Review and file
        </button>
        {newest?.recording && (
          <button type="button" className="btn btn-secondary" onClick={() => open(`/replay.html?capture=${newest.id}`)}>
            <PlayIcon />
            Open in editor
          </button>
        )}
      </div>
      {reportProblem && (
        <div role="alert" className="notice">
          <AlertIcon />
          <span>{reportProblem}</span>
        </div>
      )}
      {record && parts && (
        <article className="report" aria-label="Report">
          {record.tags.length > 0 && (
            <div className="tag-chips" role="group" aria-label="Tags">
              {record.tags.map((tag) => (
                <span key={tag} className="tag-chip">
                  {tag}
                </span>
              ))}
            </div>
          )}
          {parts.findings && (
            <ul className="report-findings">
              {parts.findings.map((finding, i) => (
                <li key={i}>{readable(finding)}</li>
              ))}
            </ul>
          )}
          {parts.rest.trim() && <p className="report-notes">{parts.rest.trim()}</p>}
          <p className="small muted">
            {parts.findings && 'A model wrote the findings from the recording. '}
            <button type="button" className="link" onClick={() => open(review)}>
              Edit report
            </button>
          </p>
        </article>
      )}
      <VoiceNotes client={client} observation={observation.id} onAppend={(text) => void appendNote(text)} />
      {captures && captures.length > 1 && (
        <section className="more" aria-label="Captures">
          <h3 className="label">All {captures.length} captures</h3>
          <ol className="captures">
            {captures.map((c) => (
              <li key={c.id}>
                <Hero client={client} capture={c} small onOpen={() => open(c.recording ? `/replay.html?capture=${c.id}` : `/annotate.html?capture=${c.id}`)} />
              </li>
            ))}
          </ol>
        </section>
      )}
      {captures?.length === 1 && <ol aria-label="Captures" className="sr-only"><li>{captureLabel(captures[0]!)}</li></ol>}
    </section>
  );
}

function captureLabel(c: Capture) {
  const time = new Date(Number(c.createdAt)).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  if (c.kind === 'session') return `Recording · ${length(Number(c.createdAt) - Number(c.startedAt))} · ${time}`;
  return `Capture · ${time}`;
}

/** A capture as a picture: its screenshot, with a play button when it has a recording. */
function Hero({ client, capture, onOpen, small = false }: { client: LensClient; capture: Capture; onOpen: () => void; small?: boolean }) {
  const marks = capture.annotations.length;
  return (
    <div className="hero-wrap" data-small={small || undefined}>
      <button
        type="button"
        className="hero"
        aria-label={capture.recording ? `Open the recording, ${captureLabel(capture)}` : `Annotate capture ${capture.id}`}
        onClick={onOpen}
      >
        <Screenshot client={client} capture={capture} />
        {capture.recording && (
          <span className="hero-play" aria-hidden="true">
            <svg viewBox="0 0 24 24">
              <path d="M8 5.6v12.8a1 1 0 0 0 1.5.86l10.2-6.4a1 1 0 0 0 0-1.72L9.5 4.74A1 1 0 0 0 8 5.6z" />
            </svg>
          </span>
        )}
        <span className="hero-badge num">{captureLabel(capture)}</span>
      </button>
      <div className="hero-meta small muted">
        {capture.mode === 'limited' && (
          <span>
            {import.meta.env.FIREFOX
              ? 'Network answers were not recorded in this browser.'
              : 'An instant replay has the status of each request, not its answer.'}
          </span>
        )}
        {capture.mode === 'screenshotOnly' && <span>Only the screenshot: Lens did not collect on this site.</span>}
        {capture.kind !== 'session' && (
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            aria-label={`Annotate capture ${capture.id}`}
            onClick={() => void browser.tabs.create({ url: browser.runtime.getURL(`/annotate.html?capture=${capture.id}`) })}
          >
            <PenIcon /> Mark up{marks ? ` · ${marks}` : ''}
          </button>
        )}
      </div>
    </div>
  );
}

function Screenshot({ client, capture }: { client: LensClient; capture: Capture }) {
  const [src, setSrc] = useState<string | null>(null);
  useEffect(() => {
    let url: string | null = null;
    let alive = true;
    client
      .readBlob(capture.screenshot)
      .then((blob) => alive && setSrc((url = URL.createObjectURL(blob))))
      .catch(() => {});
    return () => {
      alive = false;
      if (url) URL.revokeObjectURL(url);
    };
  }, [client, capture.screenshot]);
  return src ? (
    <img className="thumb" src={src} alt={`Screenshot of ${capture.pageTitle || capture.pageUrl}`} />
  ) : (
    <span className="thumb skeleton" />
  );
}
