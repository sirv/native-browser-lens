import { StrictMode, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { enqueueTranscription } from '@/engine/speech';
import { LensClient, captureProblem } from '@/lens-client';
import type { Capture } from '@/protocol/Capture';
import type { Observation } from '@/protocol/Observation';
import type { VoiceNote } from '@/protocol/VoiceNote';
import '@/ui/base.css';
import '@/ui/page.css';
import { followSystemTheme } from '@/ui/theme';
import { DoneIcon, NextIcon } from '@/ui/icons';
import { RecordingEditor, type SaveState } from '../review/RecordingEditor';
import { clock, reportTitle, siteOf } from '../review/reviewHelpers';
import './style.css';
import { AppStatus } from '@/ui/AppStatus';

const SAVE_STATES: Record<SaveState, string> = { saved: 'Saved', saving: 'Saving…', failed: 'Not saved' };

/** One recording in the editor: the replay with the voice of its observation, notes and cuts. */
function Recording({ id }: { id: number }) {
  const [client] = useState(() => new LensClient());
  const [capture, setCapture] = useState<Capture | null>(null);
  const [voice, setVoice] = useState<VoiceNote[]>([]);
  const [problem, setProblem] = useState<string | null>(null);
  const [observation, setObservation] = useState<Observation | null>(null);
  const [saveState, setSaveState] = useState<SaveState>('saved');

  // The report's title comes from the observation. The review page can change it in another tab:
  // this page reads it again when the person comes back.
  const observationId = capture?.observation;
  useEffect(() => {
    if (observationId === undefined) return;
    const read = () => void client.request({ method: 'getObservation', params: { id: observationId } }).then(setObservation, () => {});
    read();
    window.addEventListener('focus', read);
    return () => window.removeEventListener('focus', read);
  }, [client, observationId]);

  useEffect(() => {
    client
      .request({ method: 'getCapture', params: { id } })
      .then(async (found) => {
        if (!found.recording) throw new Error('This capture has no recording.');
        setCapture(found);
        setVoice(await client.request({ method: 'listVoiceNotes', params: { observation: found.observation } }));
      })
      .catch((error: Error) => setProblem(captureProblem(error)));
    return () => client.disconnect();
  }, [client, id]);

  // Kick off in-browser/cloud transcription for waiting or orphaned 'transcribing' voice notes
  // (serialized across tabs via Web Locks: if another tab is actively transcribing, this waits cleanly;
  // if that tab closed/crashed, this tab acquires the lock immediately and finishes it).
  const transcribing = voice.some((v) => v.state === 'waiting' || v.state === 'transcribing');
  useEffect(() => {
    for (const v of voice) {
      if (v.state === 'waiting' || v.state === 'transcribing') enqueueTranscription(v.id);
    }
    if (!transcribing || !capture) return;
    const timer = setInterval(() => {
      void client
        .request({ method: 'listVoiceNotes', params: { observation: capture.observation } })
        .then((next) =>
          setVoice((prev) => (JSON.stringify(prev) === JSON.stringify(next) ? prev : next)),
        )
        .catch(() => {});
    }, 1500);
    return () => clearInterval(timer);
  }, [client, capture, transcribing, voice]);

  const session = capture?.kind === 'session';
  const site = capture ? siteOf(capture.pageUrl).replace(/^https?:\/\//, '') || capture.pageUrl : '';
  const time = capture ? new Date(capture.startedAt || capture.createdAt).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' }) : '';
  const title = capture && reportTitle(observation?.title, capture);
  useEffect(() => {
    if (capture) document.title = `Lens · ${title || site}`;
  }, [capture, title, site]);

  return (
    <main className="page recording">
      {/* The report's title, one line about the recording, and the next step. */}
      <header className="page-head editor-head">
        <div className="editor-title">
          <h1 title={title || undefined}>{capture ? title || `${site} · ${time}` : 'Recording'}</h1>
          <p role="status" className="muted small num">
            {problem ??
              (capture
                ? [
                    ...(title ? [site, time] : []),
                    session ? clock(capture.createdAt - capture.startedAt) : 'the minutes before the capture',
                    'inputs masked',
                    ...(voice.length ? ['with your voice'] : []),
                  ].join(' · ')
                : 'Loading…')}
          </p>
        </div>
        {capture && (
          <>
            <span className="small muted save-state" role="status" aria-label="Save state" data-state={saveState} title="Cuts, notes and fixes save as you make them.">
              {saveState === 'saved' && <DoneIcon size={14} />}
              {SAVE_STATES[saveState]}
            </span>
            <button
              type="button"
              className="btn btn-primary"
              onClick={() =>
                void browser.tabs.create({ url: browser.runtime.getURL(`/review.html?observation=${capture.observation}`) })
              }
            >
              Review and export
              <NextIcon />
            </button>
          </>
        )}
      </header>
      {capture && (
        <RecordingEditor
          client={client}
          capture={capture}
          voice={voice}
          onVoice={(note) => setVoice((all) => all.map((v) => (v.id === note.id ? note : v)))}
          onSaveState={setSaveState}
        />
      )}
    </main>
  );
}

followSystemTheme();
createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <AppStatus />
    <Recording id={Number(new URLSearchParams(location.search).get('capture'))} />
  </StrictMode>,
);
