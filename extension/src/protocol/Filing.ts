
export type Filing = { review: number, 
/**
 * Null until VibeQ confirmed the task.
 */
taskUrl: string | null, 
/**
 * Files VibeQ does not hold yet; filing the review again uploads them.
 */
missingFiles: number, };
