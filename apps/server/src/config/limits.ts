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
  /** Input token bucket: 35 frames/s sustained, burst 40 (C2 section 1). */
  inputFramesPerSecond: 35,
  inputBurst: 40,
  /** 60 dropped/violation input frames within 10 s disconnects the socket. */
  inputViolationLimit: 60,
  inputViolationWindowMs: 10_000,
  /** Non-input commands: 10/min per session. */
  commandPerMinute: 10,
  commandRateWindowMs: 60_000,
  /** Room create/join: 20/min per IP. */
  joinCreatePerMinute: 20,
  /** Periodic limit-state cleanup cadence. */
  limitCleanupIntervalMs: 60_000,
} as const;
