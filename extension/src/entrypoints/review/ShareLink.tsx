import { useEffect, useState } from 'react';
import { getShareLink, type ShareLink as Link, shareReview, stopSharing } from '@/engine/share';
import { CopyIcon, LinkIcon } from '@/ui/icons';

/** A link that opens the review in any browser, with no Lens and no account on the other side. */
export function ShareLink({ review, voice }: { review: number; voice: boolean }) {
  const [link, setLink] = useState<Link | null>(null);
  const [busy, setBusy] = useState<'share' | 'stop' | null>(null);
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState('');
  // The person's choice for a review that has a voice: its words always go, its sound only with this on.
  const [sound, setSound] = useState(true);
  const withVoice = voice && sound;

  useEffect(() => {
    void getShareLink(review).then(setLink).catch(() => {});
  }, [review]);

  const copy = (url: string) =>
    navigator.clipboard.writeText(url).then(
      () => setCopied(true),
      () => setCopied(false),
    );

  async function share() {
    setError('');
    setBusy('share');
    try {
      // Firefox asks the person itself before an extension sends what a website showed, and a voice.
      if (import.meta.env.FIREFOX) {
        const request = { data_collection: ['websiteContent', 'websiteActivity', 'browsingActivity', ...(withVoice ? ['personallyIdentifyingInfo'] : [])] };
        if (!(await browser.permissions.request(request as never))) throw new Error('Allow the requested access to make a share link.');
      }
      const made = await shareReview(review, withVoice);
      setLink(made);
      await copy(made.url);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(null);
    }
  }

  async function stop() {
    setError('');
    setBusy('stop');
    try {
      await stopSharing(review);
      setLink(null);
      setCopied(false);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(null);
    }
  }

  return (
    <section className="row" aria-label="Share link">
      {link ? (
        <>
          <div className="row-text">
            <h3>Share link</h3>
            <p className="small muted">
              Anybody with this link sees the replay, the steps and the failed requests{voice ? ', and hears your voice if you included it,' : ''} until {new Date(link.expiresAt).toLocaleDateString(undefined, { dateStyle: 'medium' })}. The key is the part after the #: it is in the link only.
            </p>
          </div>
          <div className="row-actions">
            <button type="button" className="btn btn-ghost" disabled={busy !== null} onClick={() => void stop()}>
              {busy === 'stop' ? 'Stopping…' : 'Stop sharing'}
            </button>
          </div>
          <div className="share-url">
            <input className="input" readOnly aria-label="Share link" value={link.url} onFocus={(e) => e.currentTarget.select()} />
            <button type="button" className="btn btn-secondary" onClick={() => void copy(link.url)}>
              <CopyIcon />
              Copy link
            </button>
          </div>
          <div role="status" aria-live="polite">
            {copied && <p className="small">Link copied.</p>}
          </div>
        </>
      ) : (
        <>
          <div className="row-text">
            <h3>Share link</h3>
            <p className="small muted">
              A link that opens the replay, the steps, the failed requests and the screenshots in any browser. Lens encrypts the review here and stores it on lens.sirv.studio for 30 days. The server cannot read it: the key stays in the link.
            </p>
          </div>
          <div className="row-actions">
            <button type="button" className="btn btn-secondary" disabled={busy !== null} onClick={() => void share()}>
              <LinkIcon />
              {busy === 'share' ? 'Making the link…' : 'Create share link'}
            </button>
          </div>
          {voice && (
            <label className="check small">
              <input type="checkbox" checked={sound} disabled={busy !== null} onChange={(e) => setSound(e.target.checked)} />
              <span>Include the sound of my voice. The parts you cut are silent. Without it, the link has your words as text only.</span>
            </label>
          )}
        </>
      )}
      {error && (
        <p role="alert" className="small">
          {error}
        </p>
      )}
    </section>
  );
}
