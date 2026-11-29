
export type AgentSetup = { 
/**
 * The agent, or the skill folder, such as "Claude Code" or "~/.agents/skills".
 */
agent: string, ok: boolean, 
/**
 * What was done, or why not.
 */
detail: string, };
