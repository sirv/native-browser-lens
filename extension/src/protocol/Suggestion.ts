import type { Agent } from "./Agent";
import type { SuggestedFinding } from "./SuggestedFinding";

export type Suggestion = { agent: Agent, markdown: string, findings: Array<SuggestedFinding>, };
