/** The removal ledger (design doc D8): a top-level `removals` map inside `userinfos`, written
 * by `remove()` in the same write as the deletion, so a stale tab can tell "this account was
 * logged out" from "this key was never written". Pure functions over the parsed blob — like
 * `rekeyLedger`, this module imports only the pure leaf `isSafeKey` helper, so it can never join
 * an import cycle.
 *
 * Invariant: a tombstone at key `k` means the last live event at `k` was a removal. Every live
 * landing at `k` clears it (`clearTombstones`) in its own write. */

import {isSafeKey} from "./safeKey.js";

/** One removal: the key and when. No token: the uid (email + wellknown) is the anchor. */
export type Removals = Record<string, {at: number}>;

/** The most tombstones kept, oldest evicted first. A stale tab older than this many logouts
 * falls back to today's re-add, a bounded residual (D8 item 1). */
export const REMOVAL_CAP = 64;

function validTombstone(value: unknown): value is {at: number} {
	if (!value || typeof value !== "object") return false;
	const at = (value as Record<string, unknown>).at;
	return typeof at === "number" && Number.isFinite(at);
}

/** A foreign or corrupt `removals` field must never throw on a reader: junk entries are skipped,
 * as `readRekeys` does. */
export function readRemovals(info: {removals?: unknown}): Removals {
	const valid: Removals = {};
	const raw = info.removals;
	if (!raw || typeof raw !== "object" || Array.isArray(raw)) return valid;
	for (const [uid, entry] of Object.entries(raw as Record<string, unknown>)) {
		// Skip prototype-chain keys (`__proto__`, `constructor`, `prototype`); no uid is spelled that way.
		if (!isSafeKey(uid)) continue;
		if (validTombstone(entry)) valid[uid] = {at: entry.at};
	}
	return valid;
}

/** Tombstones every key `remove()` deletes, in the caller's write. Rewrites the field from its
 * valid entries, so junk found there is dropped, and evicts the oldest over the cap. */
export function addTombstones(info: {removals?: unknown}, uids: string[], at: number): void {
	const removals = readRemovals(info);
	for (const uid of uids) removals[uid] = {at};
	// The cap evicts the oldest of the tombstones already kept, never the ones this removal
	// writes: a kept entry stamped later than now (a clock that went back, or a corrupt value)
	// must not push out the removal that just happened.
	const adding = new Set(uids);
	const kept = Object.keys(removals).filter((uid) => !adding.has(uid));
	const over = kept.length + adding.size - REMOVAL_CAP;
	if (over > 0) {
		kept.sort((a, b) => removals[a].at - removals[b].at);
		for (const uid of kept.slice(0, over)) delete removals[uid];
	}
	info.removals = removals;
}

/** A live landing at these keys ends their removal (the invariant). Touches the field only when
 * one of the keys is actually tombstoned, so a store with no ledger never gains one. */
export function clearTombstones(info: {removals?: unknown}, uids: string[]): void {
	const raw = info.removals;
	if (!raw || typeof raw !== "object" || Array.isArray(raw)) return;
	const record = raw as Record<string, unknown>;
	for (const uid of uids) {
		if (Object.hasOwn(record, uid)) delete record[uid];
	}
}

/** An instance has ended elsewhere when every one of its own keys (`uid`, plus `storeKeyUid` in a
 * refused re-key window; `undefined` entries are ignored) is absent from `users` and at least
 * one of them is tombstoned. A present own key means live, whatever tombstone sits elsewhere;
 * an absent key with no tombstone keeps today's re-add. Never called with a key the instance is
 * about to move to: tombstones are read at the instance's own keys (D8 item 1). */
export function endedElsewhere(
	info: {users?: unknown; removals?: unknown},
	keys: (string | undefined)[],
): boolean {
	const own = keys.filter((k): k is string => k !== undefined);
	if (own.length === 0) return false;
	const users =
		info.users && typeof info.users === "object" ? (info.users as Record<string, unknown>) : {};
	// Own properties only: an inherited name (a prototype method) is neither a record nor a
	// tombstone.
	if (own.some((k) => Object.hasOwn(users, k) && users[k] !== undefined)) return false;
	const removals = readRemovals(info);
	return own.some((k) => Object.hasOwn(removals, k));
}

/** The ended check for one live instance (D8 item 1), by its `uid` and `storeKeyUid`. While a
 * refused re-key window is open (`storeKeyUid` set and different), `uid` never landed in the
 * store, so a tombstone there predates the window: every live landing clears its key's
 * tombstone, and every removal of this instance tombstones the store key. Presence still counts
 * at both keys (a quota overlay may hold the record at `uid`); tombstones count only at the
 * store key. */
export function instanceEndedElsewhere(
	info: {users?: unknown; removals?: unknown},
	uid: string,
	storeKeyUid: string | undefined,
): boolean {
	if (storeKeyUid === undefined || storeKeyUid === uid) return endedElsewhere(info, [uid]);
	return endedElsewhere(info, [uid, storeKeyUid]) && endedElsewhere(info, [storeKeyUid]);
}
