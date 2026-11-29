import type { SecretStoreStatus } from "./SecretStoreStatus";

export type VibeQSettings = { endpoint: string | null, 
/**
 * Whether a token is saved. The token itself never leaves the daemon.
 */
hasToken: boolean, 
/**
 * The VibeQ name of the member the saved token belongs to, recorded when it was saved.
 */
account: string | null, 
/**
 * The token comes from LENS_VIBEQ_TOKEN, not the secret store.
 */
tokenFromEnvironment: boolean, secretStore: SecretStoreStatus, };
