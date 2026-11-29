import { useEffect, useState } from 'react';
import type { LensClient } from '@/lens-client';
import type { Action } from '@/protocol/Action';
import type { Capture } from '@/protocol/Capture';
import { stepsOf, type Step } from '@/steps';
import { PlayIcon } from '@/ui/icons';
import { BlobImage, readText } from './Evidence';
import { clock, recordingFacts, type EvidenceEvent } from './reviewHelpers';

const count = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`;

/** One recording of the review: the page at the moment of the failure, what happened in numbers, and the way to its replay. */
export function RecordingRow({ client, capture }: { client: LensClient; capture: Capture }) {
  const [steps, setSteps] = useState<Step[] | null>(null);
  useEffect(() => {
    void readText(client, capture.evidence)
      .then((text) => {
        const evidence = JSON.parse(text) as { actions?: Action[]; events?: EvidenceEvent[] };
        setSteps(stepsOf(evidence.actions ?? [], evidence.events ?? [], capture.pageUrl));
      })
      .catch(() => setSteps([]));
  }, [client, capture.evidence, capture.pageUrl]);
  const facts = recordingFacts(steps ?? [], capture);
  const replay = browser.runtime.getURL(`/replay.html?capture=${capture.id}`);
  const failures = [facts.failed > 0 && count(facts.failed, 'failed request'), facts.errors > 0 && count(facts.errors, 'error')].filter(Boolean).join(' · ');
  return (
    <div className="row rec-row">
      <a className="rec-thumb" href={replay} target="_blank" rel="noreferrer" aria-label="Open the replay">
        <BlobImage client={client} blob={facts.thumb} alt={facts.atFailure ? 'The page at the moment of the failure' : 'The page in the recording'} />
        <span aria-hidden="true">
          <svg viewBox="0 0 24 24" width="14" height="14" fill="currentColor">
            <path d="M8 5.6v12.8a1 1 0 0 0 1.5.86l10.2-6.4a1 1 0 0 0 0-1.72L9.5 4.74A1 1 0 0 0 8 5.6z" />
          </svg>
        </span>
      </a>
      <div className="row-text">
        <h2>{capture.pageTitle || `Recording ${capture.id}`}</h2>
        <p className="small muted num">
          {[
            URL.parse(capture.pageUrl)?.host,
            capture.createdAt > capture.startedAt && capture.startedAt > 0 ? clock(capture.createdAt - capture.startedAt) : null,
            steps && count(facts.steps, 'step'),
          ]
            .filter(Boolean)
            .join(' · ')}
          {failures && <span className="rec-fail"> · {failures}</span>}
        </p>
      </div>
      <div className="row-actions">
        <a className="btn btn-secondary" href={replay} target="_blank" rel="noreferrer">
          <PlayIcon />
          Open replay and transcript
        </a>
      </div>
    </div>
  );
}
