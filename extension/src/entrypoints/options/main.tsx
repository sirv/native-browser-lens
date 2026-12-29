import { StrictMode, useCallback, useEffect, useState, type FormEvent } from 'react';
import { createRoot } from 'react-dom/client';
import {
  DEFAULT_LLM_MODELS,
  getLlmConfig,
  isLlmProviderConfigured,
  listProviderModels,
  normalizeCustomBaseUrl,
  saveLlmConfig,
  testLlmConnection,
  verifyLlmApiKey,
  type LlmConfig,
  type LlmProvider,
} from '@/engine/llm';
import {
  DEFAULT_MCP_ENDPOINT,
  generateRemoteMcpToken,
  getRemoteMcpConfig,
  saveRemoteMcpConfig,
  type RemoteMcpConfig,
} from '@/engine/mcp-sync';
import { getSpeechConfig, type SpeechConfig } from '@/engine/speech';
import { LensClient } from '@/lens-client';
import { sitePattern, stopWatching } from '@/messages';
import type { DestinationSettings } from '@/protocol/DestinationSettings';
import type { SpeechStatus } from '@/protocol/SpeechStatus';
import type { StorageUsage } from '@/protocol/StorageUsage';
import type { VibeQSettings } from '@/protocol/VibeQSettings';
import { trackerNames } from '@/tracker-drafts';
import {
  AgentIcon,
  BackIcon,
  CompassIcon,
  DoneIcon,
  DraftIcon,
  InfoIcon,
  LensMark,
  LinkIcon,
  MicIcon,
  NextIcon,
  RocketIcon,
  ShieldIcon,
  SlidersIcon,
  StorageIcon,
} from '@/ui/icons';
import { useStored } from '../sidepanel/Record';
import { Problem, Saved, formatBytes, notifySettingsChanged, useLoadOnFocus } from './shared';
import { Voice } from './VoiceSettings';
import { Storage } from './Storage';
import { PrivacyRules } from './PrivacyRules';
import '@/ui/base.css';
import { followSystemTheme } from '@/ui/theme';
import './style.css';
import { DestinationForm } from '@/ui/Destination';

const DEFAULT_VIBEQ = 'https://work.sirv.studio';
const SIGN_IN_WAIT_MS = 10 * 60_000;
const VIEW_KEY = 'lens.settings.view';
const WIZARD_DONE_KEY = 'lens.settings.wizardDone';

type ViewMode = 'wizard' | 'all';
/** The steps of the guided setup, and the sections of All settings. The address of the page names one: `options.html#agents`. */
const STEP_IDS = ['destination', 'voice', 'ai', 'agents', 'finish'] as const;
const SECTION_IDS = ['destination', 'voice', 'ai', 'agents', 'privacy', 'storage', 'about'] as const;
type StepId = (typeof STEP_IDS)[number];
type SectionId = (typeof SECTION_IDS)[number];
type PanelId = StepId | SectionId;
const isStep = (id: string | null): id is StepId => STEP_IDS.includes(id as StepId);
const isSection = (id: string | null): id is SectionId => SECTION_IDS.includes(id as SectionId);
/** The steps a person can skip. */
const SKIPPABLE: PanelId[] = ['destination', 'ai', 'agents'];

/** One heading and one sentence for each panel: `setup` in the guided setup, `text` in All settings. */
const PANELS: Record<PanelId, { name: string; icon: typeof LinkIcon; setup?: [string, string]; text: string }> = {
  destination: {
    name: 'Destination',
    icon: LinkIcon,
    setup: [
      'Where do your bug reports go?',
      'Lens opens a draft there when you create a review. If you do not know yet, skip this step. You can choose when you create your first review.',
    ],
    text: 'Lens opens a draft there when you create a review.',
  },
  voice: {
    name: 'Voice',
    icon: MicIcon,
    setup: ['Do you want to talk while you record?', 'Say what is wrong as you click. Lens writes your words beside the steps.'],
    text: 'Say what is wrong as you click. Lens writes your words beside the steps.',
  },
  ai: {
    name: 'AI draft',
    icon: DraftIcon,
    setup: [
      'Let a model write the title and the findings',
      'Optional. After a recording, a model reads the steps, the failed requests and your words, and writes a first report. You check it.',
    ],
    text: 'A model reads the steps, the failed requests and your words, and writes a first report. You check it.',
  },
  agents: {
    name: 'Coding agents',
    icon: AgentIcon,
    setup: [
      'Let a coding agent read your reviews',
      'Optional. Claude Code, Codex and Cursor can read a reviewed report: the steps, the HAR, the screenshots and a Playwright test.',
    ],
    text: 'Claude Code, Codex and Cursor can read a reviewed report: the steps, the HAR, the screenshots and a Playwright test.',
  },
  finish: {
    name: 'Finish',
    icon: RocketIcon,
    setup: ['You’re ready to use Lens', 'Open the site you want to test, then open the Lens side panel.'],
    text: '',
  },
  privacy: {
    name: 'Privacy rules',
    icon: ShieldIcon,
    text: 'Lens always removes passwords, tokens, cookies and card numbers. Add rules for the data of your product. Each box saves when you leave it.',
  },
  storage: { name: 'Storage', icon: StorageIcon, text: 'What Lens keeps on this computer, and for how long.' },
  about: { name: 'About', icon: InfoIcon, text: 'Sirv Lens' },
};

interface SetupSnapshot {
  destination: DestinationSettings | null;
  speech: SpeechStatus | null;
  speechConfig: SpeechConfig | null;
  llm: LlmConfig | null;
  mcp: RemoteMcpConfig | null;
}

interface StepState {
  ready: boolean;
  inProgress?: boolean;
  detail: string;
}

const LLM_ORDER: LlmProvider[] = ['openrouter', 'anthropic', 'openai', 'gemini', 'custom'];
const PROVIDER_LABELS: Record<LlmProvider, string> = {
  openrouter: 'OpenRouter',
  anthropic: 'Anthropic',
  openai: 'OpenAI',
  gemini: 'Google Gemini',
  custom: 'A model on my computer',
};

function stored(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}
function store(key: string, value: string) {
  try {
    localStorage.setItem(key, value);
  } catch {
    // The page works without the storage: it only forgets the layout.
  }
}

function readInitial(): { view: ViewMode; step: StepId; section: SectionId } {
  const params = new URLSearchParams(window.location.search);
  const hash = window.location.hash.slice(1);
  // The last step had the name "privacy" before.
  const asked = params.get('step') === 'privacy' ? 'finish' : params.get('step');
  const saved = stored(VIEW_KEY);
  let view: ViewMode = saved === 'all' ? 'all' : 'wizard';
  if (isStep(hash) !== isSection(hash)) view = isStep(hash) ? 'wizard' : 'all';
  if (params.get('view') === 'wizard' || params.get('setup') === '1' || asked) view = 'wizard';
  if (params.get('view') === 'all') view = 'all';
  return {
    view,
    step: isStep(hash) ? hash : isStep(asked) ? asked : 'destination',
    section: isSection(hash) ? hash : 'destination',
  };
}

function computeStepStates(
  snapshot: SetupSnapshot,
  voiceOn: boolean,
  wizardDone: boolean,
  wizard: boolean,
): Record<StepId, StepState> {
  const destTracker = snapshot.destination?.choice?.tracker ?? null;

  const speech = snapshot.speechConfig;
  const speechState = snapshot.speech?.model.state;
  let voice: StepState;
  if (!voiceOn) voice = { ready: false, detail: 'No voice' };
  else if (speech && speech.backend !== 'local') {
    const name = speech.backend === 'openai' ? 'OpenAI' : 'Groq';
    const hasKey = Boolean((speech.backend === 'openai' ? speech.openaiApiKey : speech.groqApiKey).trim());
    voice = { ready: hasKey, detail: hasKey ? (wizard ? `${name} key` : `With my own key · ${name}`) : `${name}: no key` };
  } else {
    voice = {
      ready: speechState === 'ready',
      inProgress: speechState === 'downloading',
      detail:
        speechState === 'downloading'
          ? 'Downloading…'
          : wizard
            ? 'This computer'
            : `On this computer · ${speechState === 'ready' ? 'ready' : 'no model yet'}`,
    };
  }

  const llm = snapshot.llm;
  const firstConfigured = llm ? (LLM_ORDER.find((p) => isLlmProviderConfigured(llm, p)) ?? null) : null;
  const activeLlm = llm?.provider && isLlmProviderConfigured(llm, llm.provider) ? llm.provider : firstConfigured;
  const mcpReady = Boolean(snapshot.mcp?.enabled && snapshot.mcp.token);

  return {
    destination: { ready: Boolean(destTracker), detail: destTracker ? trackerNames[destTracker] : 'Not chosen' },
    voice,
    ai: {
      ready: activeLlm !== null,
      detail: activeLlm ? PROVIDER_LABELS[activeLlm] : wizard ? 'Optional' : 'No provider',
    },
    agents: { ready: mcpReady, detail: mcpReady ? 'On' : wizard ? 'Optional' : 'Off' },
    finish: { ready: wizardDone, detail: wizardDone ? 'Done' : 'Check and start' },
  };
}

const plural = (count: number, word: string) => `${count} ${word}${count === 1 ? '' : 's'}`;

function Settings() {
  const [client] = useState(() => new LensClient());
  const [initial] = useState(readInitial);
  const [version, setVersion] = useState<string | null>(null);
  const [view, setView] = useState<ViewMode>(initial.view);
  const [step, setStep] = useState<StepId>(initial.step);
  const [section, setSection] = useState<SectionId>(initial.section);
  const [wizardDone, setWizardDone] = useState(() => stored(WIZARD_DONE_KEY) === '1');
  const [justFinished, setJustFinished] = useState(false);
  /** The same flag as "Record my voice" in the side panel. */
  const [voiceOn] = useStored('lens.voice', true);
  const [ruleCount, setRuleCount] = useState<number | null>(null);
  const [usage, setUsage] = useState<StorageUsage | null>(null);
  const [snapshot, setSnapshot] = useState<SetupSnapshot>({
    destination: null,
    speech: null,
    speechConfig: null,
    llm: null,
    mcp: null,
  });

  useEffect(() => {
    client
      .request({ method: 'hello' })
      .then((hello) => setVersion(hello.version))
      .catch(() => {});
    return () => client.disconnect();
  }, [client]);

  const loadSnapshot = useCallback(async () => {
    const [destination, speech, speechConfig, llm, mcp] = await Promise.all([
      client.request({ method: 'getDestination' }).catch(() => null),
      client.request({ method: 'speechStatus' }).catch(() => null),
      getSpeechConfig().catch(() => null),
      getLlmConfig().catch(() => null),
      getRemoteMcpConfig().catch(() => null),
    ]);
    setSnapshot({ destination, speech, speechConfig, llm, mcp });
  }, [client]);

  useLoadOnFocus(loadSnapshot);

  useEffect(() => {
    const refresh = () => void loadSnapshot();
    window.addEventListener('lens-settings-changed', refresh);
    window.addEventListener('lens-destination-changed', refresh);
    return () => {
      window.removeEventListener('lens-settings-changed', refresh);
      window.removeEventListener('lens-destination-changed', refresh);
    };
  }, [loadSnapshot]);

  const wizard = view === 'wizard';
  const current: PanelId = wizard ? step : section;
  const states = computeStepStates(snapshot, voiceOn, wizardDone, wizard);
  const stepIndex = STEP_IDS.indexOf(step);
  const prevStep = STEP_IDS[stepIndex - 1] ?? null;
  const nextStep = STEP_IDS[stepIndex + 1] ?? null;
  /** The state of each section, as the list of sections shows it. */
  const details: Record<SectionId, string> = {
    destination: states.destination.detail,
    voice: states.voice.detail,
    ai: states.ai.detail,
    agents: states.agents.detail,
    privacy: ruleCount ? `${plural(ruleCount, 'rule')} of your own` : 'The standard rules',
    storage: usage
      ? `${formatBytes(usage.totalBytes)} · ${usage.retentionDays === null ? 'kept forever' : `kept ${usage.retentionDays} days`}`
      : '',
    about: version ? `Version ${version}` : '',
  };
  const sentences: Partial<Record<PanelId, string>> = {
    storage: usage
      ? `${plural(usage.observationCount, 'recording')} and ${plural(usage.reviewCount, 'review')} on this computer.`
      : undefined,
    about: version ? `Sirv Lens ${version}` : undefined,
  };
  const [title, sentence] = wizard
    ? (PANELS[current].setup ?? [PANELS[current].name, PANELS[current].text])
    : [PANELS[current].name, sentences[current] ?? PANELS[current].text];

  function show(nextView: ViewMode, id: PanelId) {
    setView(nextView);
    if (nextView === 'wizard' && isStep(id)) setStep(id);
    if (nextView === 'all' && isSection(id)) setSection(id);
    setJustFinished(false);
    store(VIEW_KEY, nextView);
    history.replaceState(null, '', `#${id}`);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }
  /** The other layout opens on the same subject, when it has one. */
  function changeView(nextView: ViewMode) {
    if (nextView === view) return;
    const same = nextView === 'wizard' ? isStep(section) : isSection(step);
    show(nextView, same ? current : nextView === 'wizard' ? step : section);
  }
  const go = (id: PanelId) => show(view, id);

  function finishSetup() {
    setWizardDone(true);
    setJustFinished(true);
    store(WIZARD_DONE_KEY, '1');
    // The setup is done: the page opens on All settings from now on.
    store(VIEW_KEY, 'all');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  return (
    <main className={`page settings ${wizard ? 'settings-wizard' : 'settings-all'}`}>
      <header className="settings-head">
        <div className="settings-brand">
          <LensMark />
          <h1>{wizard ? 'Set up Lens' : 'Settings'}</h1>
        </div>
        <div className="segmented view-toggle" role="group" aria-label="Settings layout">
          <button type="button" className="btn btn-sm" aria-pressed={wizard} onClick={() => changeView('wizard')}>
            <CompassIcon size={14} />
            Guided setup
          </button>
          <button type="button" className="btn btn-sm" aria-pressed={!wizard} onClick={() => changeView('all')}>
            <SlidersIcon size={14} />
            All settings
          </button>
        </div>
      </header>

      {wizard ? (
        <nav className="card wizard-stepper" aria-label="Setup steps">
          <ol className="wizard-step-list">
            {STEP_IDS.map((id, idx) => {
              const st = states[id];
              return (
                <li key={id}>
                  <button
                    type="button"
                    className="wizard-step-btn"
                    data-active={id === step || undefined}
                    data-ready={st.ready || undefined}
                    aria-current={id === step ? 'step' : undefined}
                    onClick={() => go(id)}
                  >
                    <span className="wizard-step-badge" aria-hidden="true">
                      {st.inProgress ? (
                        <span className="spinner" />
                      ) : st.ready ? (
                        <DoneIcon size={14} />
                      ) : (
                        <span className="num">{idx + 1}</span>
                      )}
                    </span>
                    <span className="wizard-step-copy">
                      <span className="wizard-step-name">{PANELS[id].name}</span>
                      <span className="wizard-step-detail">{st.detail}</span>
                    </span>
                  </button>
                </li>
              );
            })}
          </ol>
        </nav>
      ) : (
        <nav className="settings-nav" aria-label="Sections">
          {SECTION_IDS.map((id) => {
            const Icon = PANELS[id].icon;
            return (
              <button key={id} type="button" aria-current={id === section ? 'page' : undefined} onClick={() => go(id)}>
                <Icon />
                <span>
                  <strong>{PANELS[id].name}</strong>
                  <span className="small muted num">{details[id]}</span>
                </span>
              </button>
            );
          })}
        </nav>
      )}

      <div className="settings-body">
        <div className="wizard-stage-head">
          <h2 className="wizard-stage-title">{title}</h2>
          <p className="small muted num">{sentence}</p>
        </div>

        <div className="wizard-panel" hidden={current !== 'destination'}>
          <DestinationForm client={client} vibeq={<VibeQ client={client} />} />
        </div>
        <div className="wizard-panel" hidden={current !== 'voice'}>
          <Voice client={client} />
        </div>
        <div className="wizard-panel" hidden={current !== 'ai'}>
          <Models />
        </div>
        <div className="wizard-panel" hidden={current !== 'agents'}>
          <CodingAgents />
        </div>
        {wizard ? (
          <div className="wizard-panel" hidden={current !== 'finish'}>
            <SetupSummary states={states} justFinished={justFinished} onEditStep={go} onShowRules={() => show('all', 'privacy')} />
          </div>
        ) : (
          <>
            <div className="wizard-panel" hidden={current !== 'privacy'}>
              <PrivacyRules client={client} onCount={setRuleCount} />
            </div>
            <div className="wizard-panel" hidden={current !== 'storage'}>
              <Storage client={client} onUsage={setUsage} />
            </div>
            <div className="wizard-panel" hidden={current !== 'about'}>
              <section className="card settings-section" aria-label="What Lens reads">
                <h3>What Lens reads</h3>
                <p className="small muted">
                  Lens runs in your browser and keeps recordings on this computer. It reads a site only after you allow
                  it from the side panel, and then watches that site until you stop it. While a recording runs, Chrome
                  shows a bar that says Lens started debugging this browser. You can pause Lens at any time from the
                  side panel.
                </p>
                {import.meta.env.FIREFOX !== true && <IncognitoNote />}
                <p className="small">
                  <a
                    href="#destination"
                    onClick={(e) => {
                      e.preventDefault();
                      show('wizard', 'destination');
                    }}
                  >
                    Run the guided setup again
                  </a>{' '}
                  ·{' '}
                  <a href="https://lens.sirv.studio/privacy" target="_blank" rel="noreferrer">
                    Privacy policy
                  </a>{' '}
                  ·{' '}
                  <a href="https://lens.sirv.studio/support" target="_blank" rel="noreferrer">
                    Support
                  </a>
                </p>
              </section>
              <WatchedSites client={client} />
            </div>
          </>
        )}
      </div>

      {wizard && (
        <footer className="wizard-footer" aria-label="Setup navigation">
          <div className="wizard-footer-left">
            {prevStep ? (
              <button type="button" className="btn btn-secondary" onClick={() => go(prevStep)}>
                <BackIcon size={15} />
                Back
              </button>
            ) : (
              <span className="small muted">Changes save at once.</span>
            )}
          </div>
          <div className="wizard-footer-right">
            {nextStep && SKIPPABLE.includes(step) && !states[step].ready && (
              <button type="button" className="btn btn-ghost" onClick={() => go(nextStep)}>
                Skip for now
              </button>
            )}
            {nextStep ? (
              <button type="button" className="btn btn-primary" onClick={() => go(nextStep)}>
                Next: {PANELS[nextStep].name}
                <NextIcon size={15} />
              </button>
            ) : justFinished ? (
              <button type="button" className="btn btn-secondary" onClick={() => show('all', 'destination')}>
                <SlidersIcon size={14} />
                View all settings
              </button>
            ) : (
              <button type="button" className="btn btn-primary" onClick={finishSetup}>
                <RocketIcon size={15} />
                Finish setup
              </button>
            )}
          </div>
        </footer>
      )}
    </main>
  );
}

/** The checklist says what happens without a choice. */
const NOT_SET: Partial<Record<StepId, string>> = {
  destination: 'Not chosen. You can choose at your first review.',
  ai: 'No provider: I write the report',
  agents: 'Off',
};

/** The last step: what the person chose, with a way back to each choice. */
function SetupSummary({
  states,
  justFinished,
  onEditStep,
  onShowRules,
}: {
  states: Record<StepId, StepState>;
  justFinished: boolean;
  onEditStep: (id: StepId) => void;
  onShowRules: () => void;
}) {
  return (
    <section className="card settings-section setup-summary" aria-label="Setup summary">
      {justFinished && (
        <div className="notice setup-complete-banner" data-tone="info" role="status">
          <DoneIcon size={16} />
          <div>
            Choose <strong>Watch this site</strong> to keep the last 10 minutes available for instant replay, or{' '}
            <strong>Record this site</strong> to start a recording.
          </div>
        </div>
      )}
      <div className="summary-grid">
        {STEP_IDS.slice(0, 4).map((id) => {
          const st = states[id];
          const Icon = PANELS[id].icon;
          return (
            <button key={id} type="button" className="summary-item" onClick={() => onEditStep(id)}>
              <span className="summary-icon" data-ready={st.ready || undefined}>
                {st.ready ? <DoneIcon size={15} /> : <Icon size={15} />}
              </span>
              <span className="summary-text">
                <span className="summary-title">{PANELS[id].name}</span>
                <span className="small muted">
                  {st.ready || id === 'voice' ? st.detail : NOT_SET[id]}
                </span>
              </span>
              <span className="summary-action small">Change</span>
            </button>
          );
        })}
      </div>
      <p className="small muted">
        <ShieldIcon size={14} /> Lens runs in your browser and keeps recordings on this computer. It reads a site only
        after you allow it. Privacy rules and storage are in{' '}
        <a
          href="#privacy"
          onClick={(e) => {
            e.preventDefault();
            onShowRules();
          }}
        >
          All settings
        </a>
        .
      </p>
    </section>
  );
}

/** The VibeQ sign-in. It shows only to a person who chooses VibeQ, or who is signed in. */
function VibeQ({ client }: { client: LensClient }) {
  const [settings, setSettings] = useState<VibeQSettings | null>(null);
  const [address, setAddress] = useState('');
  const [waitingFor, setWaitingFor] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  useEffect(() => {
    client
      .request({ method: 'getVibeQ' })
      .then((found) => {
        setSettings(found);
        setAddress(found.endpoint ?? DEFAULT_VIBEQ);
      })
      .catch((error: Error) => setProblem(error.message));
  }, [client]);

  const save = useCallback(
    async (endpoint: string, token: string) => {
      setSettings(await client.request({ method: 'setVibeQ', params: { endpoint, token } }));
      window.dispatchEvent(new Event('lens-destination-changed'));
      setWaitingFor(null);
      setProblem(null);
    },
    [client],
  );

  const tryToken = useCallback(
    async (origin: string) => {
      const token = await mintToken(origin);
      if (token === null) return false;
      await save(origin, token);
      return true;
    },
    [save],
  );

  async function signIn() {
    let origin: string;
    try {
      origin = new URL(address.trim() || DEFAULT_VIBEQ).origin;
    } catch {
      return setProblem('Type the VibeQ address, for example https://work.sirv.studio');
    }
    let granted: boolean;
    try {
      granted = await browser.permissions.request({ origins: [sitePattern(origin)] });
    } catch (error) {
      return setProblem((error as Error).message);
    }
    if (!granted) return setProblem('Lens needs access to VibeQ to sign in.');
    setBusy(true);
    setProblem(null);
    try {
      if (!(await tryToken(origin))) {
        await browser.tabs.create({ url: `${origin}/` });
        setWaitingFor(origin);
      }
    } catch (error) {
      setProblem((error as Error).message);
    } finally {
      setBusy(false);
    }
  }

  useEffect(() => {
    if (!waitingFor) return;
    const started = Date.now();
    let running = false;
    let cancelled = false;
    const attempt = async () => {
      if (running || cancelled) return;
      if (Date.now() - started > SIGN_IN_WAIT_MS) {
        setWaitingFor(null);
        return setProblem('Lens stopped waiting for the VibeQ sign-in. Try again.');
      }
      running = true;
      try {
        const token = await mintToken(waitingFor);
        if (token !== null && !cancelled) await save(waitingFor, token);
      } catch (error) {
        if (cancelled) return;
        setWaitingFor(null);
        setProblem((error as Error).message);
      } finally {
        running = false;
      }
    };
    const timer = setInterval(attempt, 2000);
    window.addEventListener('focus', attempt);
    return () => {
      cancelled = true;
      clearInterval(timer);
      window.removeEventListener('focus', attempt);
    };
  }, [waitingFor, save]);

  async function signOut() {
    try {
      setSettings(await client.request({ method: 'setVibeQ', params: { endpoint: settings!.endpoint!, token: '' } }));
      window.dispatchEvent(new Event('lens-destination-changed'));
      setProblem(null);
    } catch (error) {
      setProblem((error as Error).message);
    }
  }

  if (!settings) return problem ? <Problem text={problem} /> : null;
  const signedIn = settings.hasToken && !!settings.endpoint;
  const host = settings.endpoint ? new URL(settings.endpoint).host : '';

  return (
    <div className="vibeq" role="group" aria-label="VibeQ">
      {signedIn ? (
        <div className="account" role="status" aria-label="VibeQ account">
          <span className="avatar" aria-hidden="true">
            {(settings.account ?? host).slice(0, 1).toUpperCase()}
          </span>
          <span className="account-text">
            <strong>{settings.account ?? 'Signed in'}</strong>
            <span className="small muted">{host}</span>
          </span>
          <button type="button" className="btn btn-secondary btn-sm" onClick={() => void signOut()}>
            Sign out
          </button>
        </div>
      ) : (
        <>
          <div className="field">
            <label htmlFor="endpoint" className="label">
              VibeQ address
            </label>
            <input
              id="endpoint"
              className="input"
              value={address}
              onChange={(e) => setAddress(e.target.value)}
              placeholder={DEFAULT_VIBEQ}
              disabled={!!waitingFor}
            />
          </div>
          {waitingFor ? (
            <div role="status" aria-label="Sign-in" className="notice waiting" data-tone="info">
              <span className="spinner" aria-hidden="true" />
              <span>
                Sign in to VibeQ in the new tab. Lens continues here when you are signed in.
                <button type="button" className="btn btn-ghost btn-sm" onClick={() => setWaitingFor(null)}>
                  Cancel
                </button>
              </span>
            </div>
          ) : (
            <div className="actions">
              <button type="button" className="btn btn-primary" onClick={() => void signIn()} disabled={busy}>
                <LinkIcon />
                {busy ? 'Signing in…' : 'Sign in with VibeQ'}
              </button>
            </div>
          )}
          <TokenForm address={address} save={save} />
        </>
      )}
      {problem && <Problem text={problem} />}
    </div>
  );
}

function TokenForm({ address, save }: { address: string; save: (endpoint: string, token: string) => Promise<void> }) {
  const [token, setToken] = useState('');
  const [problem, setProblem] = useState<string | null>(null);
  async function submit(event: FormEvent) {
    event.preventDefault();
    try {
      await save(address.trim() || DEFAULT_VIBEQ, token.trim());
      setToken('');
    } catch (error) {
      setProblem((error as Error).message);
    }
  }
  return (
    <details className="token-form">
      <summary className="small muted">Use a personal token</summary>
      <form onSubmit={submit}>
        <input
          aria-label="Personal token"
          className="input"
          type="password"
          autoComplete="off"
          value={token}
          onChange={(e) => setToken(e.target.value)}
          placeholder="Paste a personal token from VibeQ"
        />
        <button type="submit" className="btn btn-secondary" disabled={!token.trim()}>
          Save token
        </button>
      </form>
      {problem && <Problem text={problem} />}
    </details>
  );
}

async function mintToken(origin: string): Promise<string | null> {
  const response = await fetch(`${origin}/auth/mcp-token?label=${encodeURIComponent('Sirv Lens')}`, {
    credentials: 'include',
    cache: 'no-store',
  });
  if (response.status === 401) return null;
  if (!response.ok) throw new Error(`VibeQ did not sign Lens in (HTTP ${response.status})`);
  const body: unknown = await response.json().catch(() => null);
  const token = (body as { token?: unknown } | null)?.token;
  if (typeof token !== 'string' || !token) throw new Error('VibeQ sent no token');
  return token;
}

/** The model that writes the first report: one provider, then only the fields of that provider. */
function Models() {
  const [config, setConfig] = useState<LlmConfig | null>(null);
  const [liveModels, setLiveModels] = useState<string[]>([]);
  const [loadingModels, setLoadingModels] = useState(false);
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<string | null>(null);
  const [verifying, setVerifying] = useState(false);
  const [verified, setVerified] = useState<{ ok: boolean; text: string } | null>(null);
  const [savedNotice, setSavedNotice] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  const load = useCallback(() => {
    void getLlmConfig()
      .then(setConfig)
      .catch((error: Error) => setProblem(error.message));
  }, []);
  useLoadOnFocus(load);

  /** No provider chosen: Lens uses the first one that has a key or an address. */
  const firstConfigured = config ? (LLM_ORDER.find((p) => isLlmProviderConfigured(config, p)) ?? null) : null;
  const activeProvider: LlmProvider | null = config ? (config.provider ?? firstConfigured) : null;
  const activeConfigured = Boolean(config && activeProvider && isLlmProviderConfigured(config, activeProvider));
  const activeKey = config && activeProvider ? config.keys[activeProvider] : '';
  const customBaseUrl = config?.customBaseUrl ?? '';

  const refreshModels = useCallback(async () => {
    if (!activeProvider || !activeConfigured) {
      setLiveModels([]);
      return;
    }
    setLoadingModels(true);
    setProblem(null);
    try {
      setLiveModels(await listProviderModels(activeProvider, activeKey, customBaseUrl));
    } catch (error) {
      setProblem((error as Error).message);
    } finally {
      setLoadingModels(false);
    }
  }, [activeProvider, activeConfigured, activeKey, customBaseUrl]);

  useEffect(() => {
    if (!activeProvider || !activeConfigured) {
      setLiveModels([]);
      return;
    }
    if (activeProvider !== 'custom' && activeKey.trim().length < 10) {
      setLiveModels([]);
      return;
    }
    const timer = setTimeout(() => void refreshModels(), 600);
    return () => clearTimeout(timer);
  }, [activeProvider, activeConfigured, activeKey, customBaseUrl, refreshModels]);

  if (!config) return problem ? <Problem text={problem} /> : null;

  async function update(patch: Partial<LlmConfig>) {
    setProblem(null);
    setSavedNotice(false);
    setVerified(null);
    const optimistic: LlmConfig = {
      ...config!,
      ...patch,
      keys: { ...config!.keys, ...(patch.keys ?? {}) },
    };
    setConfig(optimistic);
    try {
      const next = await saveLlmConfig(patch);
      setConfig(next);
      setSavedNotice(true);
      notifySettingsChanged();
    } catch (error) {
      setProblem((error as Error).message);
    }
  }

  async function verify() {
    const provider = activeProvider!;
    const base = normalizeCustomBaseUrl(config!.customBaseUrl);
    setVerifying(true);
    setVerified(null);
    try {
      if (provider === 'custom' && base && browser.permissions?.request) {
        await browser.permissions.request({ origins: [sitePattern(new URL(base).origin)] }).catch(() => false);
      }
      const res = await verifyLlmApiKey(provider, config!.keys[provider], provider === 'custom' ? base : undefined);
      if (provider === 'custom' && res.models?.length) {
        setLiveModels(res.models);
        if (!config!.model && res.models[0]) await update({ model: res.models[0] });
      }
      setVerified({ ok: true, text: res.detail });
    } catch (error) {
      setVerified({ ok: false, text: (error as Error).message });
    } finally {
      setVerifying(false);
    }
  }

  const normalizedCustom = normalizeCustomBaseUrl(config.customBaseUrl);
  const customPresets = [
    ['Ollama', 'http://127.0.0.1:11434/v1'],
    ['LM Studio', 'http://127.0.0.1:1234/v1'],
    ['Local proxy', 'http://127.0.0.1:4000/v1'],
  ] as const;
  const verifyButton = (
    <button
      type="button"
      className="btn btn-secondary btn-sm"
      disabled={(activeProvider === 'custom' ? !normalizedCustom : !activeKey.trim()) || verifying}
      onClick={() => void verify()}
    >
      {verifying ? 'Checking…' : 'Verify'}
    </button>
  );
  const verifyMessage = verified && (
    <span className={`small key-verify-msg ${verified.ok ? 'success-text' : 'danger-text'}`} role="status">
      {verified.ok && <DoneIcon size={13} />} {verified.text}
    </span>
  );
  const modelField = (
    <>
      <input
        id="findings-model"
        aria-label="Model name"
        className="input"
        list="live-llm-models"
        defaultValue={config.model ?? ''}
        key={`${activeProvider ?? 'auto'}:${config.model ?? ''}`}
        placeholder={
          activeProvider && DEFAULT_LLM_MODELS[activeProvider]
            ? `Leave empty for the default model: ${DEFAULT_LLM_MODELS[activeProvider]}`
            : 'For example llama3.2 or qwen2.5-coder'
        }
        maxLength={100}
        spellCheck={false}
        onBlur={(e) => {
          const model = e.target.value.trim() || null;
          if (model !== config.model) void update({ model });
        }}
      />
      <datalist id="live-llm-models">
        {liveModels.map((m) => (
          <option key={m} value={m} />
        ))}
      </datalist>
    </>
  );
  const modelActions = activeConfigured && (
    <div className="actions">
      <button type="button" className="btn btn-secondary btn-sm" disabled={loadingModels} onClick={() => void refreshModels()}>
        {loadingModels ? 'Loading…' : `Refresh the list (${liveModels.length})`}
      </button>
      <button
        type="button"
        className="btn btn-secondary btn-sm"
        disabled={testing}
        onClick={() => {
          setTesting(true);
          setTestResult(null);
          setProblem(null);
          void testLlmConnection()
            .then((res) => setTestResult(`The model answers: ${PROVIDER_LABELS[res.provider]} (${res.model})`))
            .catch((error: Error) => setProblem(error.message))
            .finally(() => setTesting(false));
        }}
      >
        {testing ? 'Testing…' : 'Test the model'}
      </button>
      {testResult && (
        <span className="small key-verify-msg success-text" role="status">
          <DoneIcon size={13} /> {testResult}
        </span>
      )}
    </div>
  );

  return (
    <section aria-label="AI draft" className="card settings-section">
      <div className="field">
        <label htmlFor="llm-provider" className="label">
          Provider
        </label>
        <select
          id="llm-provider"
          className="select"
          value={config.provider ?? ''}
          onChange={(e) => void update({ provider: (e.target.value || null) as LlmProvider | null })}
        >
          <option value="">
            {firstConfigured ? `Automatic: ${PROVIDER_LABELS[firstConfigured]}` : 'No provider: I write the report'}
          </option>
          {LLM_ORDER.map((p) => (
            <option key={p} value={p}>
              {PROVIDER_LABELS[p]}
              {p === 'custom' && ' (Ollama, LM Studio)'}
            </option>
          ))}
        </select>
      </div>

      {activeProvider && activeProvider !== 'custom' && (
        <div className="reveal">
          <div className="field">
            <label htmlFor="llm-key" className="label">
              API key
            </label>
            <div className="key-input-row">
              <input
                id="llm-key"
                className="input"
                type="password"
                autoComplete="off"
                value={activeKey}
                placeholder="Paste the key"
                onChange={(e) => void update({ keys: { ...config.keys, [activeProvider]: e.target.value } })}
              />
              {verifyButton}
            </div>
            {verifyMessage}
            <span className="small muted">
              The key stays in this browser. Lens sends the evidence from your browser to the provider, and to no other
              place.
            </span>
          </div>
        </div>
      )}

      {activeProvider === 'custom' && (
        <div className="reveal">
          <div className="field">
            <label htmlFor="custom-llm-url" className="label">
              Address of the model
            </label>
            <div className="key-input-row">
              <input
                id="custom-llm-url"
                className="input"
                type="url"
                spellCheck={false}
                value={config.customBaseUrl}
                placeholder="http://127.0.0.1:11434/v1"
                onChange={(e) => void update({ customBaseUrl: e.target.value })}
              />
              {verifyButton}
            </div>
            <div className="preset-chips">
              {customPresets.map(([label, url]) => (
                <button
                  key={label}
                  type="button"
                  className="btn btn-ghost btn-sm preset-chip"
                  onClick={() => void update({ provider: 'custom', customBaseUrl: url })}
                >
                  {label}
                </button>
              ))}
            </div>
            {verifyMessage}
          </div>
          <div className="provider-keys-grid">
            <div className="field">
              <label htmlFor="findings-model" className="label">
                Model name
              </label>
              {modelField}
            </div>
            <div className="field">
              <label htmlFor="key-custom" className="label">
                API key, if the model needs one
              </label>
              <input
                id="key-custom"
                className="input"
                type="password"
                autoComplete="off"
                value={config.keys.custom}
                onChange={(e) => void update({ keys: { ...config.keys, custom: e.target.value } })}
              />
            </div>
          </div>
          {modelActions}
        </div>
      )}

      {activeProvider && (
        <label className="check">
          <input type="checkbox" checked={config.enabled} onChange={(e) => void update({ enabled: e.target.checked })} />
          <span>
            Write a draft after each recording
            <span className="small muted" style={{ display: 'block' }}>
              Off: you write the title and the findings yourself.
            </span>
          </span>
        </label>
      )}

      {activeProvider && activeProvider !== 'custom' && (
        <details className="advanced">
          <summary className="small muted">Advanced: model name</summary>
          <div className="field">{modelField}</div>
          {modelActions}
        </details>
      )}

      {savedNotice && !problem && <Saved />}
      {problem && <Problem text={problem} />}
    </section>
  );
}

/** The remote MCP endpoint, where Claude Code, Codex and Cursor read the reviews that Lens sends. */
function CodingAgents() {
  const [config, setConfig] = useState<RemoteMcpConfig | null>(null);
  const [copied, setCopied] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  const load = useCallback(() => {
    void getRemoteMcpConfig()
      .then(setConfig)
      .catch((error: Error) => setProblem(error.message));
  }, []);
  useLoadOnFocus(load);

  if (!config) return problem ? <Problem text={problem} /> : null;

  async function update(patch: Partial<RemoteMcpConfig>) {
    setProblem(null);
    setSaved(false);
    setConfig((cur) => (cur ? { ...cur, ...patch } : cur));
    try {
      setConfig(await saveRemoteMcpConfig(patch));
      setSaved(true);
      notifySettingsChanged();
    } catch (error) {
      setProblem((error as Error).message);
    }
  }

  const mcpUrl = `${config.endpoint.replace(/\/+$/, '')}/mcp`;
  const claudeCmd = `claude mcp add --transport http sirv-lens ${mcpUrl} --header "Authorization: Bearer ${config.token || '<your-token>'}"`;
  const mcpJson = JSON.stringify(
    {
      mcpServers: {
        'sirv-lens': {
          url: mcpUrl,
          headers: { Authorization: `Bearer ${config.token || '<your-token>'}` },
        },
      },
    },
    null,
    2,
  );

  async function copy(label: string, text: string) {
    await navigator.clipboard.writeText(text);
    setCopied(label);
    setTimeout(() => setCopied(null), 2500);
  }

  return (
    <section aria-label="Coding agents" className="card settings-section">
      <label className="check">
        <input
          type="checkbox"
          checked={config.enabled}
          onChange={(e) => {
            const enabled = e.target.checked;
            void update({ enabled, token: enabled && !config.token ? generateRemoteMcpToken() : config.token });
          }}
        />
        <span>
          Sync my reviews for coding agents
          <span className="small muted" style={{ display: 'block' }}>
            Lens sends a review that you create to your remote MCP endpoint, where the agent reads it. A recording that
            you did not review stays on this computer.
          </span>
        </span>
      </label>

      {config.enabled && (
        <>
          <label className="check">
            <input type="checkbox" checked={config.autoSync} onChange={(e) => void update({ autoSync: e.target.checked })} />
            <span>Sync each new review when I create it</span>
          </label>

          <div className="field">
            <label htmlFor="mcp-endpoint" className="label">
              Address of the MCP server
            </label>
            <input
              id="mcp-endpoint"
              className="input"
              defaultValue={config.endpoint}
              placeholder={DEFAULT_MCP_ENDPOINT}
              spellCheck={false}
              onBlur={(e) => {
                const next = e.target.value.trim().replace(/\/+$/, '') || DEFAULT_MCP_ENDPOINT;
                if (next !== config.endpoint) void update({ endpoint: next });
              }}
            />
          </div>

          <div className="field">
            <label htmlFor="mcp-token" className="label">
              Access token
            </label>
            <div className="inline-fields">
              <input
                id="mcp-token"
                className="input"
                type="password"
                autoComplete="off"
                value={config.token}
                onChange={(e) => void update({ token: e.target.value })}
                placeholder="lens_..."
              />
              <button type="button" className="btn btn-secondary btn-sm" onClick={() => void update({ token: generateRemoteMcpToken() })}>
                Make a new token
              </button>
            </div>
            <span className="small muted">
              Lens and your coding agents use the same token. Only a person with the token can read your reviews.
            </span>
          </div>

          {config.token && (
            <div className="section">
              <p className="label">Connect Claude Code</p>
              <pre className="code command-line">
                {claudeCmd}
              </pre>
              <div className="actions">
                <button type="button" className="btn btn-secondary btn-sm" onClick={() => void copy('the Claude Code command', claudeCmd)}>
                  Copy Claude Code command
                </button>
                <button type="button" className="btn btn-ghost btn-sm" onClick={() => void copy('the MCP JSON', mcpJson)}>
                  Copy MCP JSON (Cursor, Codex)
                </button>
                {copied && (
                  <span className="small muted" role="status">
                    <DoneIcon size={14} /> Copied {copied}.
                  </span>
                )}
              </div>
            </div>
          )}
        </>
      )}
      {saved && !problem && <Saved />}
      {problem && <Problem text={problem} />}
    </section>
  );
}

/** The sites Lens reads while the person browses them, each with its way out. */
function WatchedSites({ client }: { client: LensClient }) {
  const [sites, setSites] = useState<string[] | null>(null);
  const load = useCallback(async () => {
    const projects = await client.request({ method: 'listProjects' });
    const origins = projects.filter((p) => p.enabled).flatMap((p) => p.origins);
    const granted = await Promise.all(origins.map((o) => browser.permissions.contains({ origins: [sitePattern(o)] })));
    setSites(origins.filter((_, i) => granted[i]));
  }, [client]);
  useLoadOnFocus(load);
  return (
    <section className="card settings-section" aria-label="Watched sites">
      <h3>Watched sites</h3>
      <p className="small muted">
        Lens reads these sites while you browse them. It keeps the last 10 minutes of each tab in memory, so an instant
        replay can save a problem after it happened. Nothing is saved until you record or save a replay.
      </p>
      {sites?.length === 0 && <p className="small">No watched sites yet. Open a site and choose “Watch this site” or “Record this site” in the Lens side panel.</p>}
      {sites && sites.length > 0 && (
        <ul className="watched-list small">
          {sites.map((origin) => (
            <li key={origin}>
              <span title={origin}>{new URL(origin).host}</span>
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => void stopWatching(client, origin).then(load)}>
                Stop watching
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function IncognitoNote() {
  const [allowed, setAllowed] = useState<boolean | null>(null);
  const load = useCallback(() => {
    void browser.extension?.isAllowedIncognitoAccess?.().then(setAllowed, () => {});
  }, []);
  useLoadOnFocus(load);
  if (allowed !== false) return null;
  return (
    <div className="section-row">
      <p className="small muted">
        To use Lens in Incognito windows, turn on <strong>Allow in Incognito</strong> in the extension details of
        Chrome.
      </p>
      <button
        type="button"
        className="btn btn-secondary btn-sm"
        onClick={() => void browser.tabs.create({ url: `chrome://extensions/?id=${browser.runtime.id}` })}
      >
        Extension details
      </button>
    </div>
  );
}

followSystemTheme();

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Settings />
  </StrictMode>,
);
