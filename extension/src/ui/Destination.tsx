import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { LensError, type LensClient } from '@/lens-client';
import type { DestinationSettings } from '@/protocol/DestinationSettings';
import type { Tracker } from '@/protocol/Tracker';
import { trackerNames } from '@/tracker-drafts';
import { DoneIcon } from './icons';

const addressFields: Partial<Record<Tracker, [string, string]>> = {
  jira: ['Jira Cloud site', 'https://team.atlassian.net'],
  basecamp: ['Basecamp to-do list or form URL', 'https://app.basecamp.com/…'],
  github: ['GitHub repository', 'https://github.com/owner/repo'],
};
/** The trackers in the order of the list, each with what a person must know before the choice. */
const choices: [Tracker, string?][] = [
  ['linear'],
  ['jira'],
  ['github'],
  ['basecamp'],
  ['vibeq', 'Files the task with the evidence. Needs a sign-in.'],
  ['clipboard', 'Copies the report as Markdown. Paste it where you like.'],
];

async function migrateBrowserChoice(client: LensClient, settings: DestinationSettings) {
  const key = 'lens.draftDestination';
  const legacy = (await browser.storage.local.get(key))[key];
  if (typeof legacy !== 'string' || !Object.hasOwn(trackerNames, legacy)) return settings;
  const tracker = legacy as Tracker;
  const addressKey = 'lens.draftAddress.' + tracker;
  const address = String((await browser.storage.local.get(addressKey))[addressKey] ?? '');
  if ((addressFields[tracker] && !address) || (tracker === 'vibeq' && !settings.vibeqConnected)) return settings;
  const migrated = await client.request({
    method: 'setDestination', params: { choice: { tracker, address }, onlyIfUnset: true },
  }).catch(() => settings);
  if (migrated.choice) await browser.storage.local.remove(key);
  return migrated;
}

export function useDestination(client: LensClient) {
  const [settings, setSettings] = useState<DestinationSettings | null>(null);
  const [error, setError] = useState('');
  const sequence = useRef(0);
  const checkedBrowserChoice = useRef(false);
  /** True when the settings loaded. */
  const refresh = useCallback(async (): Promise<boolean> => {
    const request = ++sequence.current;
    try {
      let next = await client.request({ method: 'getDestination' });
      if (!checkedBrowserChoice.current) {
        next = await migrateBrowserChoice(client, next);
        checkedBrowserChoice.current = true;
      }
      if (request === sequence.current) {
        setSettings((previous) => previous &&
          previous.vibeqConnected === next.vibeqConnected &&
          previous.choice?.tracker === next.choice?.tracker &&
          previous.choice?.address === next.choice?.address ? previous : next);
        setError('');
      }
      return true;
    } catch (e) {
      // A quit app is the page banner's to say (AppStatus); the last settings stay.
      const quit = e instanceof LensError && e.code === 'quit';
      if (request === sequence.current && !quit) setError((e as Error).message);
      return false;
    }
  }, [client]);
  useEffect(() => {
    let active = true;
    let timer: ReturnType<typeof setTimeout>;
    // Each request can start the app's shim: while the app stays away, ask less often, up to once a minute.
    let failures = 0;
    const poll = async () => {
      if (!document.hidden) failures = (await refresh()) ? 0 : failures + 1;
      if (active) timer = setTimeout(poll, Math.min(60_000, 3000 * 2 ** failures));
    };
    void poll();
    const visible = () => { if (!document.hidden) void refresh(); };
    window.addEventListener('focus', refresh);
    window.addEventListener('lens-destination-changed', refresh);
    document.addEventListener('visibilitychange', visible);
    return () => {
      active = false;
      clearTimeout(timer);
      ++sequence.current;
      window.removeEventListener('focus', refresh);
      window.removeEventListener('lens-destination-changed', refresh);
      document.removeEventListener('visibilitychange', visible);
    };
  }, [refresh]);
  return { settings, error, refresh };
}

/**
 * The list of destinations. A choice saves at once; a tracker that needs an address saves when the
 * address is there, and VibeQ saves after the sign-in. `vibeq` is the VibeQ sign-in: it shows only
 * to a person who chooses VibeQ, or who is signed in.
 */
export function DestinationForm({ client, onboarding = false, vibeq }: { client: LensClient; onboarding?: boolean; vibeq?: ReactNode }) {
  const { settings, error, refresh } = useDestination(client);
  /** A choice that is not saved yet: it waits for its address or for the VibeQ sign-in. */
  const [tracker, setTracker] = useState<Tracker | null>(null);
  const [address, setAddress] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState(false);
  const [problem, setProblem] = useState('');

  const commit = useCallback(async (next: Tracker, nextAddress: string) => {
    setBusy(true);
    setProblem('');
    try {
      await client.request({ method: 'setDestination', params: {
        choice: { tracker: next, address: nextAddress }, onlyIfUnset: false,
      }});
      await refresh();
      window.dispatchEvent(new Event('lens-destination-changed'));
      setTracker(null);
      setAddress(null);
      setSaved(true);
    } catch (e) {
      setProblem((e as Error).message);
    } finally {
      setBusy(false);
    }
  }, [client, refresh]);

  // The person chose VibeQ and then signed in: the choice saves now.
  const vibeqReady = tracker === 'vibeq' && settings?.vibeqConnected === true;
  useEffect(() => {
    if (vibeqReady) void commit('vibeq', '');
  }, [vibeqReady, commit]);

  if (onboarding && (!settings || settings.choice)) return null;
  const selected = tracker ?? settings?.choice?.tracker ?? null;
  const field = selected ? addressFields[selected] : undefined;
  const needsVibeQSignIn = selected === 'vibeq' && !settings?.vibeqConnected;
  const value = address ?? (selected === settings?.choice?.tracker ? settings?.choice?.address : '') ?? '';

  function choose(next: Tracker) {
    setSaved(false);
    setProblem('');
    setAddress(null);
    if (next === settings?.choice?.tracker) return setTracker(null);
    setTracker(next);
    if (!addressFields[next] && (next !== 'vibeq' || settings?.vibeqConnected)) void commit(next, '');
  }

  function saveAddress(input: HTMLInputElement) {
    const typed = value.trim();
    if (!selected || !typed || !input.checkValidity()) return;
    if (selected === settings?.choice?.tracker && typed === settings.choice.address) return;
    void commit(selected, typed);
  }

  return (
    <section className="card settings-section destination-form" aria-label="Destination">
      {onboarding && <h2>Where do you track issues?</h2>}
      {/* A failed poll keeps the form. */}
      {settings && <div className="choices choice-grid" role="radiogroup" aria-label="Destination">
        {choices.map(([key, hint]) => (
          <label key={key} className="check">
            <input type="radio" name="destination" checked={selected === key} disabled={busy} onChange={() => choose(key)} />
            <span>
              {trackerNames[key]}
              {hint && <span className="small muted" style={{ display: 'block' }}>{hint}</span>}
            </span>
          </label>
        ))}
      </div>}
      {settings && field && <form className="field" onSubmit={(e) => { e.preventDefault(); saveAddress(e.currentTarget.elements.namedItem('address') as HTMLInputElement); }}>
        <label htmlFor="destination-address" className="label">{field[0]}</label>
        <input id="destination-address" name="address" className="input" type="url" required placeholder={field[1]} value={value}
          onChange={(e) => { setAddress(e.target.value); setSaved(false); setProblem(''); }}
          onBlur={(e) => saveAddress(e.currentTarget)} />
        {tracker && <span className="small muted">Lens saves the choice when the address is here.</span>}
      </form>}
      {settings && vibeq && (selected === 'vibeq' || settings.vibeqConnected) && <div className="reveal">{vibeq}</div>}
      {needsVibeQSignIn && <p className="small muted">{vibeq ? 'Lens saves the choice after the sign-in.' : 'Sign in to VibeQ in Settings to use it.'}</p>}
      {needsVibeQSignIn && !vibeq && (
        <button type="button" className="btn btn-secondary" onClick={() => void browser.tabs.create({ url: browser.runtime.getURL('/options.html#destination') })}>
          Open Settings
        </button>
      )}
      {(problem || error) && <p role="alert" className="small">{problem || error}</p>}
      {saved && !problem && <span className="small saved-note" role="status"><DoneIcon size={14} /> Saved</span>}
    </section>
  );
}
