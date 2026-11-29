import type { SecretStoreStatus } from "./SecretStoreStatus";

export type Hello = { version: string, protocol: number, dataDir: string, secretStore: SecretStoreStatus, 
/**
 * Collection is paused from the Lens menu: no tab collects until it resumes.
 */
paused: boolean, };
