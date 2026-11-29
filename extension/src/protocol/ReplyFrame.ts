import type { ProtocolError } from "./ProtocolError";
import type { Reply } from "./Reply";

export type ReplyFrame = { id: number, } & ({ "status": "ok", result: Reply, } | { "status": "error", error: ProtocolError, });
