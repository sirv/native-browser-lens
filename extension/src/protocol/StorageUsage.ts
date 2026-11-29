
export type StorageUsage = { recordingsBytes: number, audioBytes: number, screenshotsBytes: number, modelsBytes: number, 
/**
 * Evidence, reviews, filings, the database and the replay tools.
 */
otherBytes: number, totalBytes: number, observationCount: number, reviewCount: number, 
/**
 * Observations older than this many days go every hour; null keeps everything.
 */
retentionDays: number | null, retentionFiledOnly: boolean, };
