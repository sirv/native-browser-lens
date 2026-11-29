
export type ReviewSummary = { id: number, observation: number, revision: number, createdAt: number, title: string, captures: number, 
/**
 * The first capture's page (written by the website: untrusted).
 */
pageUrl: string | null, 
/**
 * The VibeQ task this review was filed as, if it was.
 */
vibeqTaskId: string | null, vibeqTaskUrl: string | null, };
