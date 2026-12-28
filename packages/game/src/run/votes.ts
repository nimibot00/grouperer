import { rngForStream } from "../rng.js";

export type VoteKind = "map" | "reward";
export type VoteResolutionReason =
  "all_voted" | "majority" | "plurality" | "host_tiebreak" | "seeded_tiebreak" | "no_votes_seeded";

export interface VoteResolution {
  readonly choice: string;
  readonly reason: VoteResolutionReason;
  readonly lockedAtMs: number;
}

export interface VoteState {
  readonly id: string;
  readonly kind: VoteKind;
  readonly options: readonly string[];
  readonly votes: Readonly<Record<string, string>>;
  readonly openedAtMs: number;
  readonly deadlineMs: number;
  readonly resolved?: VoteResolution;
}

export function createVote(
  id: string,
  kind: VoteKind,
  options: readonly string[],
  openedAtMs: number,
  deadlineMs: number,
): VoteState {
  return {
    id,
    kind,
    options: Object.freeze([...options]),
    votes: Object.freeze({}),
    openedAtMs,
    deadlineMs,
  };
}

function seededPick(runSeed: string, voteId: string, candidates: readonly string[]): string {
  if (candidates.length === 0) throw new RangeError("cannot pick from empty candidates");
  const rng = rngForStream(runSeed, `tie:${voteId}`);
  return rng.pick(candidates);
}

function voteCounts(vote: VoteState): Map<string, number> {
  const counts = new Map<string, number>(vote.options.map((option) => [option, 0]));
  for (const option of Object.values(vote.votes)) {
    if (counts.has(option)) counts.set(option, (counts.get(option) ?? 0) + 1);
  }
  return counts;
}

function topOptions(vote: VoteState): { options: string[]; top: number; total: number } {
  const counts = voteCounts(vote);
  let top = 0;
  let total = 0;
  for (const value of counts.values()) {
    total += value;
    if (value > top) top = value;
  }
  const options = vote.options.filter((option) => (counts.get(option) ?? 0) === top);
  return { options, top, total };
}

/**
 * Evaluate a vote per C3 §3 resolution rules. Returns the same object when unresolved.
 * `connectedPlayerIds` are eligible voters; disconnected votes remain counted and visible.
 */
export function evaluateVote(
  vote: VoteState,
  connectedPlayerIds: readonly string[],
  hostId: string | null,
  runSeed: string,
  nowMs: number,
): VoteState {
  if (vote.resolved) return vote;
  const connected = [...new Set(connectedPlayerIds)].sort();
  const connectedCount = connected.length;
  const counts = voteCounts(vote);

  const resolveTie = (tied: readonly string[], lockedAtMs: number): VoteResolution => {
    const hostVote = hostId !== null ? vote.votes[hostId] : undefined;
    if (hostVote !== undefined && tied.includes(hostVote)) {
      return { choice: hostVote, reason: "host_tiebreak", lockedAtMs };
    }
    return {
      choice: seededPick(runSeed, vote.id, tied),
      reason: "seeded_tiebreak",
      lockedAtMs,
    };
  };

  // 1. No eligible voters: wait for deadline or abandon.
  if (connectedCount === 0 && nowMs < vote.deadlineMs) return vote;

  // 2. All connected players voted -> plurality, tie-break if needed.
  if (connectedCount > 0 && connected.every((id) => vote.votes[id] !== undefined)) {
    const { options: tied, top, total } = topOptions(vote);
    if (total > 0 && tied.length === 1 && tied[0] !== undefined && top > 0) {
      return {
        ...vote,
        resolved: { choice: tied[0], reason: "all_voted", lockedAtMs: nowMs },
      };
    }
    if (tied.length > 0) {
      return { ...vote, resolved: resolveTie(tied, nowMs) };
    }
  }

  // 3. Strict majority of connected players -> early lock.
  if (connectedCount > 0) {
    for (const option of vote.options) {
      if ((counts.get(option) ?? 0) > connectedCount / 2) {
        return {
          ...vote,
          resolved: { choice: option, reason: "majority", lockedAtMs: nowMs },
        };
      }
    }
  }

  // 4. Otherwise wait until deadline.
  if (nowMs < vote.deadlineMs) return vote;
  const { options: tied, top, total } = topOptions(vote);
  if (total === 0 || top === 0) {
    return {
      ...vote,
      resolved: {
        choice: seededPick(runSeed, vote.id, vote.options),
        reason: "no_votes_seeded",
        lockedAtMs: nowMs,
      },
    };
  }
  if (tied.length === 1 && tied[0] !== undefined) {
    return {
      ...vote,
      resolved: { choice: tied[0], reason: "plurality", lockedAtMs: nowMs },
    };
  }
  return { ...vote, resolved: resolveTie(tied, nowMs) };
}

/** Apply a vote:cast replacement. Caller validates phase/player/option/open/closed. */
export function castVoteInState(
  vote: VoteState,
  playerId: string,
  option: string,
  connectedPlayerIds: readonly string[],
  hostId: string | null,
  runSeed: string,
  nowMs: number,
): VoteState {
  const next: VoteState = {
    ...vote,
    votes: Object.freeze({ ...vote.votes, [playerId]: option }),
  };
  return evaluateVote(next, connectedPlayerIds, hostId, runSeed, nowMs);
}
