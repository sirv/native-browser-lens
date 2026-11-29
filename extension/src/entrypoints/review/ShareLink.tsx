import { useEffect, useState } from 'react';
import { getShareLink, type ShareLink as Link, shareReview, stopSharing } from '@/engine/share';

/** A link that opens the review in any browser, with no Lens and no account on the other side. */
export function ShareLink({ review, voice }: { review: number; voice: boolean }) {
  const [link, setLink] = useState<Link | null>(null);
  const [busy, setBusy] = useState<'share' | 'stop' | null>(null);
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState('');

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
        const request = { data_collection: ['websiteContent', 'websiteActivity', 'browsingActivity', ...(voice ? ['personallyIdentifyingInfo'] : [])] };
        if (!(await browser.permissions.request(request as never))) throw new Error('Allow the requested access to make a share link.');
      }
      const made = await shareReview(review);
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
    <section className="card attachments" aria-label="Share link">
      <h2>Share link</h2>
      {link ? (
        <>
          <p className="small muted">
            Anybody with this link sees the replay{voice ? ' and hears your voice' : ''}, with the steps and the failed requests, until {new Date(link.expiresAt).toLocaleDateString(undefined, { dateStyle: 'medium' })}. The key is the part after the #: it is in the link only.
          </p>
          <input className="input" readOnly aria-label="Share link" value={link.url} onFocus={(e) => e.currentTarget.select()} />
          <div className="attachment-actions">
            <button type="button" className="btn btn-secondary" onClick={() => void copy(link.url)}>
              Copy link
            </button>
            <button type="button" className="btn btn-ghost" disabled={busy !== null} onClick={() => void stop()}>
              {busy === 'stop' ? 'Stopping…' : 'Stop sharing'}
            </button>
          </div>
          <div role="status" aria-live="polite">
            {copied && <p className="small">Link copied.</p>}
          </div>
        </>
      ) : (
        <>
          <p className="small muted">
            Make a link that opens this review in any browser: the replay{voice ? ' with your voice' : ''}, the steps, the failed requests and the screenshots. Lens reads the pictures and styles of the page again and adds them, so the replay looks as the page did. Lens encrypts the review in your browser and stores it on lens.sirv.studio for 30 days. The server cannot read it, because the key stays in the link.
          </p>
          <div className="attachment-actions">
            <button type="button" className="btn btn-secondary" disabled={busy !== null} onClick={() => void share()}>
              {busy === 'share' ? 'Making the link…' : 'Create share link'}
            </button>
          </div>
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
