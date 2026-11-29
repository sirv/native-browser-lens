import type { ProtocolError } from "./ProtocolError";
import type { Reply } from "./Reply";

export type Outcome = { "status": "ok", result: Reply, } | { "status": "error", error: ProtocolError, };
