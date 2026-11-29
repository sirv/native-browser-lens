import { BackIcon, NextIcon } from '@/ui/icons';
import { jumpTarget } from './reviewHelpers';

export const SPEEDS = [1, 1.5, 2] as const;

/** The kinds of moments a person can jump between: the name in the list, and one of them in a label. */
export const JUMP_KINDS = [
  ['error', 'Errors', 'error'],
  ['step', 'Steps', 'step'],
  ['speech', 'Voice lines', 'voice line'],
  ['note', 'Notes', 'note'],
  ['marker', 'Markers', 'marker'],
] as const;
export type JumpKind = (typeof JUMP_KINDS)[number][0];
export type JumpTimes = Record<JumpKind, number[]>;

/** The kind a jump uses until the person chooses one: the first that has moments, errors first. */
export const firstJumpKind = (times: JumpTimes): JumpKind => JUMP_KINDS.find(([kind]) => times[kind].length > 0)?.[0] ?? 'error';

/** Jumps to the previous or next moment of one kind: a list of kinds with their counts, and two arrows. */
export function Jump({
  disabled,
  now,
  kind,
  onKind,
  times,
  onSeek,
}: {
  disabled: boolean;
  now: number;
  kind: JumpKind;
  onKind: (kind: JumpKind) => void;
  times: JumpTimes;
  onSeek: (at: number) => void;
}) {
  const one = JUMP_KINDS.find(([k]) => k === kind)![2];
  const arrow = (direction: 1 | -1) => {
    const target = jumpTarget(times[kind], now, direction);
    return (
      <button
        type="button"
        className="btn btn-secondary btn-icon btn-sm"
        aria-label={`${direction === 1 ? 'Next' : 'Previous'} ${one}`}
        title={direction === 1 ? `Next ${one} (J)` : `Previous ${one} (Shift+J)`}
        disabled={disabled || target === null}
        onClick={() => target !== null && onSeek(target)}
      >
        {direction === 1 ? <NextIcon /> : <BackIcon />}
      </button>
    );
  };
  return (
    <span className="jump" role="group" aria-label="Jump">
      {arrow(-1)}
      <select className="select" aria-label="Jump to" value={kind} disabled={disabled} onChange={(e) => onKind(e.target.value as JumpKind)}>
        {JUMP_KINDS.map(([k, name]) => (
          <option key={k} value={k} disabled={times[k].length === 0}>
            {name} · {times[k].length}
          </option>
        ))}
      </select>
      {arrow(1)}
    </span>
  );
}
