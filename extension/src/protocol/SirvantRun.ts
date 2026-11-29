
/**
 * Sirvant's run on a task, as VibeQ started it.
 */
export type SirvantRun = { sessionId: string, 
/**
 * Sirvant already worked on the task; VibeQ started nothing new.
 */
alreadyRunning: boolean, };
