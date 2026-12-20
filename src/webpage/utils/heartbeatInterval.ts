/** Bounds a server-supplied heartbeat interval before passing it to a timer.
 * - Floor 5s: prevents tight timer loops from tiny values (real servers use 13.75–45s).
 * - Ceiling 2min: prevents 32-bit timer overflow (delays past 2^31-1 ms fire immediately);
 *   beating more often than requested remains protocol-compliant.
 * - Non-finite or non-positive values fall back to `fallback`. */
export const HEARTBEAT_FLOOR_MS = 5_000;
export const HEARTBEAT_CEILING_MS = 120_000;

export function heartbeatInterval(raw: unknown, fallback: number): number {
	if (typeof raw !== "number" || !Number.isFinite(raw) || raw <= 0) return fallback;
	return Math.min(Math.max(raw, HEARTBEAT_FLOOR_MS), HEARTBEAT_CEILING_MS);
}
