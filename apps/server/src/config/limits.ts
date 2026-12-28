/** Server-side limits and lifecycle constants (PLAN section 4.7, C7 section 1). */
export const SERVER_LIMITS = {
  /** `POST /api/session` token bucket: 30 creations per minute per IP. */
  sessionPerMinute: 30,
  sessionRateWindowMs: 60_000,
  /** Sessions expire after 24 hours; expired sessions are swept periodically. */
  sessionTtlMs: 24 * 60 * 60 * 1000,
  sessionSweepIntervalMs: 10 * 60 * 1000,
  /** Socket.IO payload cap (C7: 8 KB). */
  maxSocketBufferBytes: 8192,
  /** Replaced tab is notified immediately and disconnected after this delay. */
  sessionReplacedDisconnectMs: 100,
  /** RoomService wall-clock lifecycle sweep cadence (votes, graces, caps). */
  roomSweepIntervalMs: 250,
  /** RoomRunner fixed-step loop parameters (C8 section 1). */
  runnerIntervalMs: 25,
  runnerTickMs: 50,
  runnerMaxAccumulatorMs: 250,
  runnerMaxTicksPerWake: 5,
} as const;
