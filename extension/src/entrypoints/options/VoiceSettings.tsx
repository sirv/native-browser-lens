import { useCallback, useEffect, useRef, useState } from 'react';
import {
  defaultLocalSpeechModel,
  getSpeechConfig,
  LOCAL_WHISPER_MODELS,
  saveSpeechConfig,
  verifySpeechApiKey,
  type SpeechConfig,
} from '@/engine/speech';
import type { LensClient } from '@/lens-client';
import type { SpeechStatus } from '@/protocol/SpeechStatus';
import { DoneIcon } from '@/ui/icons';
import { useStored } from '../sidepanel/Record';
import { ModelNotice } from '../sidepanel/Voice';
import { Problem, Saved, notifySettingsChanged, useLoadOnFocus } from './shared';

type Service = 'groq' | 'openai';
const SERVICES: Record<Service, { name: string; host: string; model: string; key: 'groqApiKey' | 'openaiApiKey' }> = {
  groq: { name: 'Groq', host: 'api.groq.com', model: 'whisper-large-v3-turbo', key: 'groqApiKey' },
  openai: { name: 'OpenAI', host: 'api.openai.com', model: 'whisper-1', key: 'openaiApiKey' },
};

/** The speech models in plain words: the name, then what it can hear. */
const SPEECH_MODEL_NAMES: Record<string, [string, string]> = {
  'parakeet-v3': ['Parakeet v3', '25 European languages'],
  'parakeet-v2': ['Parakeet v2', 'English only'],
  base: ['Whisper base', '99 languages'],
  small: ['Whisper small', '99 languages'],
  tiny: ['Whisper tiny', '99 languages'],
};

const LANGUAGES = [
  ['en', 'English'],
  ['uk', 'Ukrainian'],
  ['de', 'German'],
  ['fr', 'French'],
  ['es', 'Spanish'],
  ['pt', 'Portuguese'],
  ['ja', 'Japanese'],
  ['zh', 'Chinese'],
] as const;
const OTHER = 'other';
const megabytes = (bytes: number) => `${Math.round(bytes / 1e6)} MB`;
const MAX_PROMPT = 1000;

/** Who writes down the person's words: this computer, a service with the person's key, or nobody. */
export function Voice({ client }: { client: LensClient }) {
  /** The same flag as "Record my voice" in the side panel. */
  const [voiceOn, setVoiceOn] = useStored('lens.voice', true);
  const [speech, setSpeech] = useState<SpeechStatus | null>(null);
  const [config, setConfig] = useState<SpeechConfig | null>(null);
  const [otherLanguage, setOtherLanguage] = useState(false);
  const [prompt, setPrompt] = useState('');
  const [problem, setProblem] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [verifying, setVerifying] = useState(false);
  const [verified, setVerified] = useState<{ ok: boolean; text: string } | null>(null);
  const lastState = useRef<string | null>(null);

  const showStatus = useCallback((next: SpeechStatus) => {
    setSpeech(next);
    // A download reports each second: the list of sections hears only a change of state.
    if (lastState.current !== next.model.state) notifySettingsChanged();
    lastState.current = next.model.state;
  }, []);
  const loadStatus = useCallback(
    () => client.request({ method: 'speechStatus' }).then(showStatus).catch(() => {}),
    [client, showStatus],
  );
  const load = useCallback(
    () =>
      Promise.all([
        loadStatus(),
        getSpeechConfig().then((found) => {
          setConfig(found);
          setPrompt(found.prompt ?? '');
          setOtherLanguage(found.language !== null && !LANGUAGES.some(([code]) => code === found.language));
        }),
      ]).catch((error: Error) => setProblem(error.message)),
    [loadStatus],
  );
  useLoadOnFocus(load);

  useEffect(() => {
    if (speech?.model.state !== 'downloading') return;
    const timer = setInterval(() => void loadStatus(), 1000);
    return () => clearInterval(timer);
  }, [speech?.model.state, loadStatus]);

  async function save(patch: Partial<SpeechConfig>) {
    setProblem(null);
    setSaved(false);
    setConfig((cur) => (cur ? { ...cur, ...patch } : cur));
    try {
      const stored = await saveSpeechConfig(patch);
      setConfig(stored);
      setPrompt(stored.prompt ?? '');
      setSaved(true);
      await loadStatus();
      notifySettingsChanged();
    } catch (error) {
      setProblem((error as Error).message);
    }
  }

  if (!speech || !config) return problem ? <Problem text={problem} /> : null;
  const mode = !voiceOn ? 'off' : config.backend === 'local' ? 'local' : 'key';
  const service: Service = config.backend === 'openai' ? 'openai' : 'groq';
  const key = config[SERVICES[service].key];
  const language = otherLanguage ? OTHER : (config.language ?? '');
  const localModel = config.backend === 'local' ? config.model : defaultLocalSpeechModel();
  const localSize = megabytes(LOCAL_WHISPER_MODELS[localModel]?.bytes ?? speech.downloadBytes);

  function choose(next: 'local' | 'key' | 'off') {
    setVerified(null);
    setVoiceOn(next !== 'off');
    setSaved(next === 'off' || next === mode);
    if (next === 'local' && config!.backend !== 'local') void save({ backend: 'local', model: defaultLocalSpeechModel() });
    if (next === 'key' && config!.backend === 'local') {
      const to: Service = config!.openaiApiKey && !config!.groqApiKey ? 'openai' : 'groq';
      void save({ backend: to, model: SERVICES[to].model });
    }
  }

  return (
    <section aria-label="Voice" className="card settings-section">
      <div className="choices" role="radiogroup" aria-label="Who writes down your words">
        <label className="check">
          <input type="radio" name="voice-mode" checked={mode === 'local'} onChange={() => choose('local')} />
          <span>
            On this computer
            <span className="small muted" style={{ display: 'block' }}>
              Free. One download of {localSize}. Your voice does not leave this browser.
            </span>
          </span>
        </label>
        <label className="check">
          <input type="radio" name="voice-mode" checked={mode === 'key'} onChange={() => choose('key')} />
          <span>
            With my own key
            <span className="small muted" style={{ display: 'block' }}>
              Groq or OpenAI writes the words. Faster on a slow computer. The sound goes to that service.
            </span>
          </span>
        </label>
        <label className="check">
          <input type="radio" name="voice-mode" checked={mode === 'off'} onChange={() => choose('off')} />
          <span>
            No voice
            <span className="small muted" style={{ display: 'block' }}>
              Lens records the steps only. You can type notes later.
            </span>
          </span>
        </label>
      </div>

      {mode === 'local' &&
        (speech.model.state === 'ready' ? (
          <p className="small ok-line" role="status" aria-label="Speech model">
            <DoneIcon size={14} /> The speech model is ready.{' '}
            <span className="muted">
              {SPEECH_MODEL_NAMES[config.model]?.[0] ?? speech.modelName} · {localSize}
            </span>
          </p>
        ) : (
          <ModelNotice
            speech={speech}
            onInstall={() => client.request({ method: 'installSpeech' }).then(showStatus)}
            onCancel={() => client.request({ method: 'cancelSpeechDownload' }).then(showStatus)}
          />
        ))}

      {mode === 'key' && (
        <div className="reveal">
          <div className="provider-keys-grid">
            <div className="field">
              <label htmlFor="voice-service" className="label">
                Service
              </label>
              <select
                id="voice-service"
                className="select"
                value={service}
                onChange={(e) => {
                  const to = e.target.value as Service;
                  setVerified(null);
                  void save({ backend: to, model: SERVICES[to].model });
                }}
              >
                <option value="groq">Groq</option>
                <option value="openai">OpenAI</option>
              </select>
            </div>
            <div className="field">
              <label htmlFor="voice-key" className="label">
                API key
              </label>
              <div className="key-input-row">
                <input
                  id="voice-key"
                  className="input"
                  type="password"
                  autoComplete="off"
                  value={key}
                  placeholder="Paste the key"
                  onChange={(e) => {
                    setVerified(null);
                    void save({ [SERVICES[service].key]: e.target.value });
                  }}
                />
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  disabled={!key.trim() || verifying}
                  onClick={() => {
                    setVerifying(true);
                    setVerified(null);
                    void verifySpeechApiKey(service, key)
                      .then((res) => setVerified({ ok: true, text: res.detail }))
                      .catch((error: Error) => setVerified({ ok: false, text: error.message }))
                      .finally(() => setVerifying(false));
                  }}
                >
                  {verifying ? 'Checking…' : 'Verify'}
                </button>
              </div>
            </div>
          </div>
          {verified && (
            <span className={`small key-verify-msg ${verified.ok ? 'success-text' : 'danger-text'}`} role="status">
              {verified.ok && <DoneIcon size={13} />} {verified.text}
            </span>
          )}
          <span className="small muted">
            The key stays in this browser. Lens sends the sound only to {SERVICES[service].host}.
          </span>
        </div>
      )}

      {mode !== 'off' && (
        <div className="provider-keys-grid">
          <div className="field">
            <label htmlFor="speech-language" className="label">
              Language
            </label>
            <div className="inline-fields">
              <select
                id="speech-language"
                className="select"
                value={language}
                onChange={(e) => {
                  const value = e.target.value;
                  setOtherLanguage(value === OTHER);
                  if (value !== OTHER) void save({ language: value || null });
                }}
              >
                <option value="">Find it from my voice</option>
                {LANGUAGES.map(([code, label]) => (
                  <option key={code} value={code}>
                    {label}
                  </option>
                ))}
                <option value={OTHER}>Other…</option>
              </select>
              {otherLanguage && (
                <input
                  aria-label="Language code"
                  className="input language-code"
                  defaultValue={config.language ?? ''}
                  placeholder="nl"
                  maxLength={8}
                  onBlur={(e) => {
                    const code = e.target.value.trim().toLowerCase();
                    if (code !== (config.language ?? '')) void save({ language: code || null });
                  }}
                />
              )}
            </div>
          </div>
          <div className="field">
            <label htmlFor="speech-prompt" className="label">
              Words to expect
            </label>
            <textarea
              id="speech-prompt"
              className="textarea words"
              rows={1}
              maxLength={MAX_PROMPT}
              placeholder="Product names, API names, people"
              value={prompt}
              onChange={(e) => setPrompt(e.target.value)}
              onBlur={() => {
                if (prompt.trim() !== (config.prompt ?? '')) void save({ prompt: prompt.trim() || null });
              }}
            />
          </div>
        </div>
      )}

      {mode === 'local' && (
        <details className="advanced">
          <summary className="small muted">Advanced: speech model</summary>
          <div className="choices" role="radiogroup" aria-label="Speech model">
            {Object.entries(LOCAL_WHISPER_MODELS).map(([value, info]) => (
              <label key={value} className="check">
                <input
                  type="radio"
                  name="speech-model"
                  checked={config.model === value}
                  onChange={() => void save({ model: value })}
                />
                <span>
                  {SPEECH_MODEL_NAMES[value]?.[0] ?? value}{' '}
                  <span className="muted">
                    · {SPEECH_MODEL_NAMES[value]?.[1] ?? info.label} · {megabytes(info.bytes)}
                    {value === defaultLocalSpeechModel() && ' · default'}
                  </span>
                </span>
              </label>
            ))}
          </div>
          <p className="small muted">
            Lens runs the model on: {speech.engines.length ? speech.engines.join(', then ') : 'no engine found'}.
            {import.meta.env.FIREFOX === true &&
              ' On Firefox, Whisper base is the fastest. Parakeet needs about 2 GB of memory there.'}
          </p>
        </details>
      )}

      {saved && !problem && <Saved />}
      {problem && <Problem text={problem} />}
    </section>
  );
}
