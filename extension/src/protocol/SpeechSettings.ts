
/**
 * How voice notes are transcribed.
 */
export type SpeechSettings = { 
/**
 * `large-v3-turbo` or `small`.
 */
model: string, 
/**
 * A language code such as `en`; null detects it.
 */
language: string | null, 
/**
 * Words the model should expect: product names, people.
 */
prompt: string | null, };
