import { StrictMode, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import '@/ui/base.css';
import { DoneIcon, LensMark, MicIcon, MicOffIcon } from '@/ui/icons';
import { followSystemTheme } from '@/ui/theme';
import { levelMeter } from '@/voice';
// The level row and the link are the side panel's.
import '../sidepanel/style.css';
import './style.css';

followSystemTheme();

type State = { kind: 'ask' } | { kind: 'on' } | { kind: 'blocked' } | { kind: 'failed'; message: string };

const BARS = 40;
/** Long enough to see that the microphone hears; then the tab gets out of the way. */
const CLOSE_MS = 4000;

const closeTab = () =>
  void browser.tabs
    .getCurrent()
    .then((tab) => (tab?.id === undefined ? window.close() : browser.tabs.remove(tab.id)))
    .catch(() => window.close());

/**
 * A side panel cannot show the microphone prompt; a tab of the same extension can, and the browser
 * then remembers the answer for the side panel too. The page asks as it opens, shows that the
 * microphone hears, and closes.
 */
function Microphone() {
  const [state, setState] = useState<State>({ kind: 'ask' });
  const [levels, setLevels] = useState<number[]>([]);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let alive = true;
    let release = () => {};
    setState({ kind: 'ask' });
    setLevels([]);
    navigator.mediaDevices.getUserMedia({ audio: true }).then(
      (stream) => {
        const meter = levelMeter(stream);
        const timer = setInterval(() => setLevels((old) => [...old, meter.level()].slice(-BARS)), 120);
        const closing = setTimeout(closeTab, CLOSE_MS);
        release = () => {
          clearInterval(timer);
          clearTimeout(closing);
          meter.close();
          stream.getTracks().forEach((track) => track.stop());
        };
        if (!alive) return release();
        setState({ kind: 'on' });
      },
      (error: DOMException) =>
        alive && setState(error.name === 'NotAllowedError' ? { kind: 'blocked' } : { kind: 'failed', message: error.message }),
    );
    return () => {
      alive = false;
      release();
    };
  }, [attempt]);

  const again = () => setAttempt((n) => n + 1);
  const withoutVoice = (
    <button
      type="button"
      className="link small"
      onClick={() => void browser.storage.local.set({ 'lens.voice': false }).then(closeTab, closeTab)}
    >
      Record without my voice
    </button>
  );

  if (state.kind === 'on') {
    const bars = Array.from({ length: BARS }, (_, i) => levels[levels.length - BARS + i] ?? 0);
    return (
      <section className="card mic-card" aria-labelledby="mic-title">
        <span className="mic-state" aria-hidden="true">
          <DoneIcon size={24} />
        </span>
        <h1 id="mic-title">The microphone is on</h1>
        <div className="live-level" role="status" aria-label="Microphone">
          <MicIcon size={14} />
          <span className="live-bars" aria-hidden="true">
            {bars.map((level, i) => (
              <i key={i} style={{ transform: `scaleY(${Math.max(0.12, Math.min(1, Math.sqrt(level)))})` }} />
            ))}
          </span>
          <span className="small">{Math.max(0, ...levels) > 0.02 ? 'Lens hears you' : 'Say something'}</span>
        </div>
        <p>This tab closes in a moment. Then press Record in the side panel.</p>
        <button type="button" className="btn btn-primary btn-lg" onClick={closeTab}>
          Close this tab
        </button>
      </section>
    );
  }

  if (state.kind === 'ask') {
    return (
      <section className="card mic-card" aria-labelledby="mic-title">
        <LensMark />
        <h1 id="mic-title">Lens needs the microphone</h1>
        <p>The browser asks one time. Lens listens only while you record, and your voice stays on this computer.</p>
        <button type="button" className="btn btn-primary btn-lg" onClick={again}>
          <MicIcon />
          Allow the microphone
        </button>
      </section>
    );
  }

  return (
    <section className="card mic-card" aria-labelledby="mic-title">
      <span className="mic-state" data-tone="warning" aria-hidden="true">
        <MicOffIcon size={24} />
      </span>
      {state.kind === 'blocked' ? (
        <>
          <h1 id="mic-title">The browser blocked the microphone</h1>
          <ol className="mic-steps">
            <li>Click the icon at the left of the address bar.</li>
            <li>Set Microphone to Allow.</li>
            <li>Press Try again.</li>
          </ol>
        </>
      ) : (
        <>
          <h1 id="mic-title">The microphone did not start</h1>
          <p role="alert">{state.message}</p>
        </>
      )}
      <button type="button" className="btn btn-primary btn-lg" onClick={again}>
        Try again
      </button>
      {withoutVoice}
    </section>
  );
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <main className="mic">
      <Microphone />
    </main>
  </StrictMode>,
);
