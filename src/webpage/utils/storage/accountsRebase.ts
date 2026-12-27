import {REKEY_CAP} from "../rekeyLedger.js";
import {REMOVAL_CAP} from "../removalLedger.js";

let lastLoginGenMs = 0;

/** Mints a monotonically-ordered client login provenance token (`<base36-ms>-<rand>-<rand>`)
 * stamped by `adduser` (TASK-224). Safe in non-secure contexts (no `crypto.randomUUID`). */
export function mintLoginGen(): string {
	const ts = Math.max(Date.now(), lastLoginGenMs + 1);
	lastLoginGenMs = ts;
	const now = ts.toString(36);
	try {
		const buf = new Uint32Array(2);
		crypto.getRandomValues(buf);
		return `${now}-${buf[0]!.toString(36)}-${buf[1]!.toString(36)}`;
	} catch {
		return `${now}-${Math.random().toString(36).slice(2)}-${Math.random().toString(36).slice(2)}`;
	}
}

function parseLoginGenMs(gen: unknown): number | null {
	if (typeof gen !== "string" || gen.length === 0) return null;
	const dash = gen.indexOf("-");
	if (dash <= 0) return null;
	const prefix = gen.slice(0, dash);
	if (!/^[0-9a-z]+$/.test(prefix)) return null;
	const ms = Number.parseInt(prefix, 36);
	return Number.isSafeInteger(ms) && ms > 0 ? ms : null;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
	return Boolean(value && typeof value === "object" && !Array.isArray(value));
}

export function isSafeKey(key: string): boolean {
	return key !== "__proto__" && key !== "constructor" && key !== "prototype";
}

function jsonEqual(a: unknown, b: unknown): boolean {
	if (a === b) return true;
	if (a === undefined || b === undefined) return false;
	try {
		return JSON.stringify(a) === JSON.stringify(b);
	} catch {
		return false;
	}
}

/** Whether `candidate` carries a strictly newer client login (`login_gen`) than `baseline`.
 * Same `login_gen` (sibling READY rotation) returns false; an absent `candidate.login_gen`
 * (pre-upgrade record) returns false; a valid `candidate.login_gen` beats an absent
 * `baseline.login_gen` (pre-upgrade stale tab); when both carry timestamps, strictly greater
 * timestamp wins so an older duplicate never blocks a newer login (TASK-224). */
export function isNewerLoginRecord(candidate: unknown, baseline: unknown): boolean {
	if (!isPlainObject(candidate)) return false;
	const candGen = candidate.login_gen;
	if (typeof candGen !== "string" || candGen.length === 0) return false;
	const baseGen = isPlainObject(baseline) ? baseline.login_gen : undefined;
	if (candGen === baseGen) return false;
	if (typeof baseGen !== "string" || baseGen.length === 0) return true;
	const candMs = parseLoginGenMs(candGen);
	const baseMs = parseLoginGenMs(baseGen);
	if (candMs !== null && baseMs !== null) return candMs > baseMs;
	if (candMs !== null) return true;
	return false;
}

interface AccountBlob extends Record<string, unknown> {
	users: Record<string, unknown>;
	currentuser?: string | null;
	instances?: Record<string, unknown>;
	preferences?: Record<string, unknown>;
	accent_color?: unknown;
	pendingLogouts?: Record<string, unknown>;
	rekeys?: Record<string, unknown>;
	removals?: Record<string, unknown>;
}

function parseAccountBlob(raw: string | null | undefined): AccountBlob | null {
	if (!raw) return null;
	try {
		const parsed: unknown = JSON.parse(raw);
		if (!isPlainObject(parsed) || !isPlainObject(parsed.users)) return null;
		return parsed as AccountBlob;
	} catch {
		return null;
	}
}

function objectOrEmpty(value: unknown): Record<string, unknown> {
	return isPlainObject(value) ? value : {};
}

function cloneJson<T>(value: T): T {
	return JSON.parse(JSON.stringify(value)) as T;
}

/** Key-scoped 3-way merge of a top-level map field (`rekeys`, `instances`):
 * local additions/updates/deletions apply only when remote left that key untouched since `base`. */
function mergeKeyedMap3Way(
	merged: AccountBlob,
	field: "rekeys" | "instances",
	baseMap: Record<string, unknown>,
	localMap: Record<string, unknown>,
	remoteMap: Record<string, unknown>,
	opts?: {
		skipKey?: (key: string) => boolean;
		canKeepLocal?: (key: string) => boolean;
	},
): void {
	const keys = new Set<string>([...Object.keys(baseMap), ...Object.keys(localMap)]);
	for (const k of keys) {
		if (!isSafeKey(k) || opts?.skipKey?.(k)) continue;
		const inBase = Object.hasOwn(baseMap, k);
		const inLocal = Object.hasOwn(localMap, k);
		if (inBase === inLocal && (!inBase || jsonEqual(localMap[k], baseMap[k]))) continue;
		const remoteUntouched =
			Object.hasOwn(remoteMap, k) === inBase && (!inBase || jsonEqual(remoteMap[k], baseMap[k]));
		if (!remoteUntouched) continue;
		if (inLocal) {
			if (!opts?.canKeepLocal || opts.canKeepLocal(k)) {
				if (!isPlainObject(merged[field])) merged[field] = {};
				(merged[field] as Record<string, unknown>)[k] = cloneJson(localMap[k]);
			}
		} else if (isPlainObject(merged[field])) {
			delete (merged[field] as Record<string, unknown>)[k];
		}
	}
}

export interface PendingLogoutEntry {
	api: string;
	attempts: number;
	since: number;
}

export interface ParsedPendingLogout {
	api: string;
	attempts: number;
	/** Persisted creation timestamp, or `null` for a pre-TASK-162 legacy string entry. */
	since: number | null;
}

/** Validates a raw `pendingLogouts` entry (either a legacy API string or a `{api, attempts, since}`
 * object). Shared by `validPendingLogouts` (`utils.ts`) and `mergePendingLogouts3Way` so both paths
 * accept the exact same shape. */
export function parsePendingLogoutEntry(value: unknown): ParsedPendingLogout | null {
	if (typeof value === "string") {
		return {api: value, attempts: 0, since: null};
	}
	if (!isPlainObject(value)) return null;
	const {api, attempts, since} = value;
	if (
		typeof api !== "string" ||
		typeof attempts !== "number" ||
		!Number.isSafeInteger(attempts) ||
		attempts < 0 ||
		typeof since !== "number" ||
		!Number.isFinite(since) ||
		since <= 0
	) {
		return null;
	}
	return {api, attempts, since};
}

/** Key-scoped 3-way merge of `pendingLogouts` (TASK-162), pure (never reads `Date.now()`):
 * - Single-side local changes apply when remote left the key untouched.
 * - Foreign deletes win over local attempt increments or updates.
 * - Same-`api` conflicts: a newer orphan (`since > base.since`) beats an older entry's attempt
 *   increment; otherwise merges `attempts = max` and `since = min` (preferring a persisted
 *   `since` over a legacy string).
 * - Different-`api` or unparseable conflicts keep remote. */
function mergePendingLogouts3Way(
	merged: AccountBlob,
	baseMap: Record<string, unknown>,
	localMap: Record<string, unknown>,
	remoteMap: Record<string, unknown>,
): void {
	const setEntry = (k: string, value: unknown): void => {
		if (!isPlainObject(merged.pendingLogouts)) merged.pendingLogouts = {};
		merged.pendingLogouts[k] = value;
	};
	const keys = new Set<string>([...Object.keys(baseMap), ...Object.keys(localMap)]);
	for (const k of keys) {
		if (!isSafeKey(k)) continue;
		const inBase = Object.hasOwn(baseMap, k);
		const inLocal = Object.hasOwn(localMap, k);
		if (inBase === inLocal && (!inBase || jsonEqual(localMap[k], baseMap[k]))) continue;
		const inRemote = Object.hasOwn(remoteMap, k);
		const remoteUntouched = inRemote === inBase && (!inBase || jsonEqual(remoteMap[k], baseMap[k]));
		if (remoteUntouched) {
			if (inLocal) {
				setEntry(k, cloneJson(localMap[k]));
			} else if (isPlainObject(merged.pendingLogouts)) {
				delete merged.pendingLogouts[k];
			}
			continue;
		}
		// Foreign delete wins; a local delete (e.g. a 204 clear) yields to a concurrent foreign
		// change — unlikely since retries run under the slot lock, and fail-safe (at worst a
		// confirmed logout is retried once on the next start).
		if (!inRemote || !inLocal) continue;
		const localEntry = parsePendingLogoutEntry(localMap[k]);
		const remoteEntry = parsePendingLogoutEntry(remoteMap[k]);
		if (!localEntry || !remoteEntry || localEntry.api !== remoteEntry.api) continue;

		const baseEntry = inBase ? parsePendingLogoutEntry(baseMap[k]) : null;
		// Two differing persisted `since` values only merge (min since / max attempts) when both
		// sides concurrently upgraded the same legacy string entry from `base`; otherwise they
		// represent distinct orphans on the same `api`, so the newer `since` keeps its own budget.
		// Edge case: if one side upgraded the legacy string entry while the other cleared it and
		// recorded a brand-new orphan on the same `api` before rebasing, `baseEntry.since` is still
		// `null`, so the new orphan inherits the upgraded side's `attempts` count (bounded to the
		// one-time legacy string migration window).
		const isLegacyBaseUpgrade =
			baseEntry !== null && baseEntry.api === localEntry.api && baseEntry.since === null;
		if (
			!isLegacyBaseUpgrade &&
			localEntry.since !== null &&
			remoteEntry.since !== null &&
			localEntry.since !== remoteEntry.since
		) {
			if (localEntry.since > remoteEntry.since) {
				setEntry(k, {
					api: localEntry.api,
					attempts: localEntry.attempts,
					since: localEntry.since,
				});
			}
			continue;
		}

		const since =
			localEntry.since !== null && remoteEntry.since !== null
				? Math.min(localEntry.since, remoteEntry.since)
				: (localEntry.since ?? remoteEntry.since);
		if (since === null) continue;
		setEntry(k, {
			api: localEntry.api,
			attempts: Math.max(localEntry.attempts, remoteEntry.attempts),
			since,
		});
	}
}

/** Evicts oldest entries from a merged ledger map (`removals` or `rekeys`) down to `cap`,
 * protecting entries newly written by the remote tab and ordering remaining entries by an optional
 * priority rank then `at` timestamp. */
function evictLedgerEntries(
	ledger: Record<string, unknown>,
	cap: number,
	isProtected: (key: string) => boolean,
	priority?: (key: string) => number,
): void {
	const keys = Object.keys(ledger);
	const over = keys.length - cap;
	if (over <= 0) return;
	const evictable = keys.filter((k) => !isProtected(k));
	const atOf = (k: string): number => {
		const entry = ledger[k];
		const at = isPlainObject(entry) ? entry.at : undefined;
		return typeof at === "number" && Number.isFinite(at) ? at : 0;
	};
	evictable.sort((a, b) => {
		if (priority) {
			const diff = priority(a) - priority(b);
			if (diff !== 0) return diff;
		}
		return atOf(a) - atOf(b);
	});
	for (const k of evictable.slice(0, over)) {
		delete ledger[k];
	}
}

/**
 * Rebases a quota-refused `userinfos` overlay (`localRaw`, computed from `baseRaw`) onto a
 * newer raw `localStorage["userinfos"]` (`remoteRaw`) written by another tab (TASK-223).
 *
 * Foreign changes (removals, tombstones, re-keys, logins, credential updates, pendingLogouts)
 * always survive and win any key-level conflict; this tab's own deltas on keys the foreign tab
 * did not touch (such as a session-only login or an edit to an unrelated account) are preserved.
 * Returns `{kind: "rebased", value}` when a merged overlay applies, or `{kind: "drop", value}`
 * when the foreign store was wiped or became unreadable so the stale overlay must clear.
 */
export function rebaseAccountsOverlay(
	baseRaw: string | null | undefined,
	localRaw: string,
	remoteRaw: string | null,
): {kind: "rebased"; value: string} | {kind: "drop"; value: string | null} {
	if (remoteRaw === baseRaw) return {kind: "rebased", value: localRaw};
	if (remoteRaw === null) {
		// baseRaw was non-null and another tab wiped site data: drop the stale overlay rather than
		// resurrecting wiped accounts.
		return {kind: "drop", value: null};
	}
	const remote = parseAccountBlob(remoteRaw);
	const local = parseAccountBlob(localRaw);
	if (!remote || !local) {
		// Foreign store became corrupt or overlay isn't a valid blob: leave the raw store intact.
		return {kind: "drop", value: remoteRaw};
	}
	const base: AccountBlob = parseAccountBlob(baseRaw) ?? {users: {}};
	const merged = cloneJson(remote);

	const baseUsers = base.users;
	const localUsers = local.users;
	const remoteUsers = remote.users;
	const baseRemovals = objectOrEmpty(base.removals);
	const localRemovals = objectOrEmpty(local.removals);
	const remoteRemovals = objectOrEmpty(remote.removals);
	const baseRekeys = objectOrEmpty(base.rekeys);
	const localRekeys = objectOrEmpty(local.rekeys);
	const remoteRekeys = objectOrEmpty(remote.rekeys);

	const newlyTombstonedInRemote = (uid: string): boolean =>
		Object.hasOwn(remoteRemovals, uid) && !jsonEqual(remoteRemovals[uid], baseRemovals[uid]);
	const newlyTombstonedInLocal = (uid: string): boolean =>
		Object.hasOwn(localRemovals, uid) && !jsonEqual(localRemovals[uid], baseRemovals[uid]);

	// 1. Detect refused local moves (from -> to in newly added local.rekeys where local deleted
	//    from and created to). If remote deleted, moved, tombstoned or modified `from` or `to`,
	//    remote wins and the refused move is dropped so a logged-out account cannot resurrect at
	//    its unlanded target key. Note: this means even a benign remote save to `from` (e.g. a
	//    status/avatar update) drops the refused move from the overlay until this tab's next
	//    write lands, which is acceptable because the raw record stays intact at `from`.
	const movedFrom = new Set<string>();
	const movedTo = new Set<string>();
	for (const from of Object.keys(localRekeys)) {
		if (!isSafeKey(from)) continue;
		const entry = localRekeys[from];
		if (!isPlainObject(entry) || typeof entry.to !== "string" || !isSafeKey(entry.to)) continue;
		if (jsonEqual(entry, baseRekeys[from])) continue;
		const to = entry.to;
		if (
			Object.hasOwn(baseUsers, from) &&
			!Object.hasOwn(localUsers, from) &&
			Object.hasOwn(localUsers, to)
		) {
			movedFrom.add(from);
			movedTo.add(to);
			const fromUntouched =
				Object.hasOwn(remoteUsers, from) &&
				jsonEqual(remoteUsers[from], baseUsers[from]) &&
				!newlyTombstonedInRemote(from);
			const toUntouched =
				Object.hasOwn(remoteUsers, to) === Object.hasOwn(baseUsers, to) &&
				jsonEqual(remoteUsers[to], baseUsers[to]) &&
				!newlyTombstonedInRemote(to);
			if (fromUntouched && toUntouched && jsonEqual(remoteRekeys[from], baseRekeys[from])) {
				delete merged.users[from];
				merged.users[to] = cloneJson(localUsers[to]);
				if (!isPlainObject(merged.rekeys)) merged.rekeys = {};
				merged.rekeys[from] = cloneJson(entry);
				if (isPlainObject(merged.removals) && !newlyTombstonedInRemote(to)) {
					delete merged.removals[to];
				}
			}
		}
	}

	// 2. Record-scoped 3-way merge of `users` (excluding keys already resolved as refused moves).
	const touchedUserKeys = new Set<string>([...Object.keys(baseUsers), ...Object.keys(localUsers)]);
	for (const uid of touchedUserKeys) {
		if (!isSafeKey(uid) || movedFrom.has(uid) || movedTo.has(uid)) continue;
		const inBase = Object.hasOwn(baseUsers, uid);
		const inLocal = Object.hasOwn(localUsers, uid);
		if (inBase === inLocal && (!inBase || jsonEqual(localUsers[uid], baseUsers[uid]))) {
			// This tab did not touch `uid`: keep remote as-is.
			continue;
		}
		const inRemote = Object.hasOwn(remoteUsers, uid);
		if (!inBase && inLocal) {
			// Local added a session-only account: keep unless remote landed an at-least-as-new
			// record or tombstoned the key.
			if (!inRemote && !newlyTombstonedInRemote(uid)) {
				merged.users[uid] = cloneJson(localUsers[uid]);
			} else if (
				inRemote &&
				isNewerLoginRecord(localUsers[uid], remoteUsers[uid]) &&
				!newlyTombstonedInRemote(uid)
			) {
				merged.users[uid] = cloneJson(localUsers[uid]);
			}
		} else if (inBase && !inLocal) {
			// Local deleted `uid`: apply if remote left `uid` untouched, OR if local newly
			// tombstoned `uid` (a refused logout) and remote only made a non-relogin field update
			// on the older login. A genuinely newer foreign re-login still wins.
			if (
				inRemote &&
				(jsonEqual(remoteUsers[uid], baseUsers[uid]) ||
					(newlyTombstonedInLocal(uid) && !isNewerLoginRecord(remoteUsers[uid], baseUsers[uid])))
			) {
				delete merged.users[uid];
			}
		} else if (inBase && inLocal) {
			// Local modified `uid`: apply if remote left `uid` untouched, OR if local holds a
			// genuinely newer session-only re-login (`login_gen`) than remote.
			if (
				inRemote &&
				(jsonEqual(remoteUsers[uid], baseUsers[uid]) ||
					isNewerLoginRecord(localUsers[uid], remoteUsers[uid]))
			) {
				merged.users[uid] = cloneJson(localUsers[uid]);
			}
		}
	}

	// 3. Merge `rekeys` (entries not already handled as refused moves above).
	mergeKeyedMap3Way(merged, "rekeys", baseRekeys, localRekeys, remoteRekeys, {
		skipKey: (from) => movedFrom.has(from),
		canKeepLocal: (from) => !newlyTombstonedInRemote(from),
	});

	// 4. Merge `removals` (tombstones): preserve all foreign tombstones, carry newly-added local
	//    tombstones for keys that are absent in `merged.users`, and honor local clears only when
	//    the key is live in `merged.users` and remote did not write a newer tombstone there.
	const removalKeys = new Set<string>([
		...Object.keys(baseRemovals),
		...Object.keys(localRemovals),
	]);
	for (const uid of removalKeys) {
		if (!isSafeKey(uid)) continue;
		const inBase = Object.hasOwn(baseRemovals, uid);
		const inLocal = Object.hasOwn(localRemovals, uid);
		if (inBase === inLocal && (!inBase || jsonEqual(localRemovals[uid], baseRemovals[uid]))) {
			continue;
		}
		if (inLocal) {
			if (!Object.hasOwn(merged.users, uid) && !newlyTombstonedInRemote(uid)) {
				if (!isPlainObject(merged.removals)) merged.removals = {};
				merged.removals[uid] = cloneJson(localRemovals[uid]);
			}
		} else if (
			Object.hasOwn(merged.users, uid) &&
			isPlainObject(merged.removals) &&
			jsonEqual(remoteRemovals[uid], baseRemovals[uid])
		) {
			delete merged.removals[uid];
		}
	}

	// 5. Key-scoped 3-way merge for `pendingLogouts` (attempts/since aware) and `instances`.
	mergePendingLogouts3Way(
		merged,
		objectOrEmpty(base.pendingLogouts),
		objectOrEmpty(local.pendingLogouts),
		objectOrEmpty(remote.pendingLogouts),
	);
	mergeKeyedMap3Way(
		merged,
		"instances",
		objectOrEmpty(base.instances),
		objectOrEmpty(local.instances),
		objectOrEmpty(remote.instances),
	);

	// 6. Scalar top-level fields: apply local change only when remote left the field untouched.
	if (
		!jsonEqual(local.currentuser, base.currentuser) &&
		jsonEqual(remote.currentuser, base.currentuser)
	) {
		if (
			local.currentuser === null ||
			(typeof local.currentuser === "string" && Object.hasOwn(merged.users, local.currentuser))
		) {
			merged.currentuser = local.currentuser;
		}
	}
	for (const scalar of ["accent_color", "preferences"] as const) {
		if (!jsonEqual(local[scalar], base[scalar]) && jsonEqual(remote[scalar], base[scalar])) {
			if (local[scalar] === undefined) delete merged[scalar];
			else (merged as Record<string, unknown>)[scalar] = cloneJson(local[scalar]);
		}
	}

	// Respect ledger caps when merging local and remote entries, keeping newly-written remote
	// entries and evicting oldest entries first (for rekeys, prefer keeping live from-keys).
	if (isPlainObject(merged.removals)) {
		evictLedgerEntries(merged.removals, REMOVAL_CAP, newlyTombstonedInRemote);
	}
	if (isPlainObject(merged.rekeys)) {
		const newlyRekeyedInRemote = (k: string): boolean =>
			Object.hasOwn(remoteRekeys, k) && !jsonEqual(remoteRekeys[k], baseRekeys[k]);
		evictLedgerEntries(merged.rekeys, REKEY_CAP, newlyRekeyedInRemote, (k) =>
			Object.hasOwn(merged.users, k) ? 1 : 0,
		);
	}

	return {kind: "rebased", value: JSON.stringify(merged)};
}
