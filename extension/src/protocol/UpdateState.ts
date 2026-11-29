
export type UpdateState = { current: string, 
/**
 * The newest version the last check found, when it is newer than this one.
 */
available: string | null, checkedAt: number | null, automatic: boolean, 
/**
 * A package manager or the Microsoft Store updates this copy instead.
 */
managedBy: string | null, lastError: string | null, };
