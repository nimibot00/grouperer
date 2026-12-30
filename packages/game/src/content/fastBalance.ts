/**
 * Guarded E2E fast-balance profile (C8 section 4). Only enabled by the test server harness when
 * NODE_ENV=test and E2E_FAST_BALANCE=1. It only changes balance values and the starting seed;
 * all rules (puzzles, votes, revives, Sibling Rivalry, shoves) remain active.
 */
export interface FastBalanceProfile {
  readonly seed: string;
  readonly attackEnemyCount: number;
  readonly weakEnemyHp: number;
  readonly enemySpeedMult: number;
  readonly enemyDamageMult: number;
  readonly bleedoutTicks: number;
  readonly defendDurationTicks: number;
  readonly defendEnemyCount: number;
  readonly runeSequenceLength: number;
  readonly harassIntervalTicks: number;
  readonly harassEnemyCount: number;
  readonly harassBatchCount: number;
  readonly eliteHp: number;
  readonly bossHp: number;
  readonly eliteBossTimerMult: number;
  readonly introTicks: number;
  readonly clearedTicks: number;
  readonly failedTicks: number;
  readonly voteDeadlineMs: number;
}

export const FAST_BALANCE: Readonly<FastBalanceProfile> = Object.freeze({
  // Valid 6-char seed from the protocol alphabet (no 0/1/O/I/L).
  seed: "E2E2E2",
  attackEnemyCount: 3,
  weakEnemyHp: 1,
  enemySpeedMult: 0.5,
  enemyDamageMult: 3,
  bleedoutTicks: 100,
  defendDurationTicks: 160,
  defendEnemyCount: 2,
  runeSequenceLength: 2,
  harassIntervalTicks: 60,
  harassEnemyCount: 1,
  harassBatchCount: 12,
  eliteHp: 40,
  bossHp: 60,
  eliteBossTimerMult: 3,
  introTicks: 10,
  clearedTicks: 10,
  failedTicks: 10,
  voteDeadlineMs: 3_000,
});

let active: Readonly<FastBalanceProfile> | null = null;

/** Enable/disable the guarded fast profile (server harness only; never exposed to clients). */
export function setFastBalanceEnabled(enabled: boolean): void {
  active = enabled ? FAST_BALANCE : null;
}

export function isFastBalanceEnabled(): boolean {
  return active !== null;
}

export function fastBalance(): Readonly<FastBalanceProfile> | null {
  return active;
}
