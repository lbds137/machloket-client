/** The re-key ledger (design doc D1): a top-level `rekeys` map inside `userinfos`, written
 * atomically with each re-key, that lets a stale tab converge onto the key its account moved to
 * instead of re-adding the old one. Pure functions over the parsed blob — this module imports
 * nothing from the app, so it can never join an import cycle. */

/** An entry's instance URLs: the moved-to location, structurally typed so this module stays
 * independent of `InstanceUrls` (importing it would close a cycle). */
export interface EntryUrls {
	api: string;
	cdn: string;
	gateway: string;
	wellknown: string;
}

/** One recorded move: the record keyed at the from-key now lives at `to`, with these URLs and
 * this credential anchor. `token` is stored only for a record that predated READY (no `id`);
 * an id-bearing entry stores `token: null` so the ledger never duplicates a bearer token. */
export interface RekeyEntry {
	to: string;
	serverurls: EntryUrls;
	id?: string;
	token: string | null;
	authMode?: "cookie";
	at: number;
}

export type Rekeys = Record<string, RekeyEntry>;

/** The most entries the ledger keeps: stale tabs converge or their tab closes, so an entry
 * ages out once its from-key no longer holds the record (design doc D1). */
export const REKEY_CAP = 16;

function isUrlString(value: unknown): value is string {
	if (typeof value !== "string") return false;
	try {
		new URL(value);
		return true;
	} catch {
		return false;
	}
}

/** A foreign or corrupt `rekeys` field must never throw on a reader (the tolerance style of
 * `validPendingLogouts`): drop malformed entries and self-loops (the real ones are deleted at
 * insert; a surviving self-loop would be eviction-pinned forever). */
export function readRekeys(info: {rekeys?: unknown}): Rekeys {
	const valid: Rekeys = {};
	const raw = info.rekeys;
	if (!raw || typeof raw !== "object" || Array.isArray(raw)) return valid;
	for (const [fromUid, entry] of Object.entries(raw as Record<string, unknown>)) {
		if (!validEntry(entry, fromUid)) continue;
		valid[fromUid] = entry;
	}
	return valid;
}

function validEntry(entry: unknown, fromUid: string): entry is RekeyEntry {
	if (!entry || typeof entry !== "object") return false;
	const e = entry as Record<string, unknown>;
	if (typeof e.to !== "string" || e.to === fromUid) return false;
	if (typeof e.at !== "number") return false;
	// The anchor fields must be present-and-typed or absent. This check alone does NOT reject
	// an entry carrying neither (an undefined id and a null token both pass): the safety
	// lives in rekeyAnchorMatches, which requires entry.token !== null before its token
	// fallback compares — so an anchor-less entry matches nothing, rather than any token-less
	// record through an undefined === undefined comparison.
	if (e.id !== undefined && typeof e.id !== "string") return false;
	if (e.token !== null && typeof e.token !== "string") return false;
	const urls = e.serverurls;
	if (!urls || typeof urls !== "object") return false;
	const u = urls as Record<string, unknown>;
	return (
		isUrlString(u.api) && isUrlString(u.cdn) && isUrlString(u.gateway) && isUrlString(u.wellknown)
	);
}

/** The one-entry read for save-time hot paths: validates exactly the entry at `uid` with the
 * same rules as `readRekeys`, without parsing every entry in the ledger. */
export function peekRekey(info: {rekeys?: unknown}, uid: string): RekeyEntry | undefined {
	const raw = info.rekeys;
	if (!raw || typeof raw !== "object" || Array.isArray(raw)) return undefined;
	const entry = (raw as Record<string, unknown>)[uid];
	return validEntry(entry, uid) ? entry : undefined;
}

/** Applies the token rule at one place: an id-bearing entry stores `token: null`. */
function normalisedEntry(entry: RekeyEntry): RekeyEntry {
	return {
		to: entry.to,
		serverurls: {...entry.serverurls},
		id: entry.id,
		token: entry.id === undefined ? entry.token : null,
		authMode: entry.authMode,
		at: entry.at,
	};
}

function sameMove(a: RekeyEntry, b: RekeyEntry): boolean {
	return (
		a.to === b.to &&
		a.serverurls.api === b.serverurls.api &&
		a.serverurls.cdn === b.serverurls.cdn &&
		a.serverurls.gateway === b.serverurls.gateway &&
		a.serverurls.wellknown === b.serverurls.wellknown &&
		a.id === b.id &&
		a.token === b.token &&
		a.authMode === b.authMode
	);
}

/** Records `fromUid → entry.to` (`users` = the blob's users map, for eviction protection).
 * Chain compression rewrites every entry pointing at `fromUid` unless it can prove a
 * DIFFERENT account (a positive id mismatch — both anchors id-bearing and different, the
 * fold-prune's own test): the rewritten entry takes the new target with the insert's
 * identity fields, so no fold or adoption lands at a dead hop. Unprovable mixes (an
 * id-less side) collapse as they always have; a provably foreign entry keeps pointing
 * where it did (review 4, finding 2 — walking its identity through another account's hop
 * re-anchors it to the wrong id, order-dependently). A
 * rewritten entry whose `to` equals its own from-key is deleted (a move back is a net
 * no-op); an identical re-insert is a no-op (its old `at` stands); over cap, the oldest
 * entry whose from-key holds no record is evicted. Insert-time supersession (TASK-200,
 * default on) deletes the entry anchored at the insert's own to-key when the anchors agree.
 * `opts.batchKeys` (the dev button's pass) marks the from-keys the batch itself has already
 * inserted: a batch's inserts are SIMULTANEOUS moves over one snapshot, so they are not
 * each other's later evidence — no supersession and no compression between siblings
 * (review 3 + F4). Entries that predate the batch keep the default rules: a batch insert
 * still supersedes a pre-existing agreeing onward entry and still compresses pre-existing
 * back-pointers, so a move-back insert deletes the dead reverse hop it supersedes
 * instead of leaving a 2-cycle the next save would undo (TASK-204 review 3, finding 1). */
export function insertRekey(
	entries: Rekeys,
	fromUid: string,
	entry: RekeyEntry,
	users: Record<string, unknown>,
	opts?: {batchKeys?: Set<string>},
): Rekeys {
	if (fromUid === entry.to) return entries;
	const stored = normalisedEntry(entry);
	const next: Rekeys = {};
	for (const [key, existing] of Object.entries(entries)) {
		if (key === fromUid) continue;
		// Only sibling entries are simultaneous with this insert; pre-existing entries
		// keep the rewrite (and the self-loop delete below it).
		if (existing.to !== fromUid || opts?.batchKeys?.has(key)) {
			next[key] = existing;
			continue;
		}
		// Compression crosses a hop unless it can prove a DIFFERENT account: the rewrite
		// is declined only on a positive id mismatch (both anchors id-bearing and
		// different) — the fold-prune's own test (rekeyPositiveIdMismatch), for the same
		// reason (review 4, finding 2: the wholesale rewrite re-anchored a foreign
		// account's entry order-dependently). Unprovable mixes — an id-less side —
		// collapse as they always have (M-a's dead-hop avoidance): declining those
		// re-opens the mixed-anchor 2-cycle, whose next ordinary save re-keys the record
		// onto the dead hop (review 5, finding 1). The rewrite carries the insert's
		// identity (its id, token nulled), so the account question is settled by the id
		// from then on: a foreign record arriving at that key prunes the entry by id
		// mismatch, the same account matches it (review 6, nit).
		if (existing.id !== undefined && stored.id !== undefined && existing.id !== stored.id) {
			next[key] = existing;
			continue;
		}
		const rewritten = {...stored, at: existing.at};
		if (rewritten.to === key) continue;
		next[key] = rewritten;
	}
	// Insert-time supersession (TASK-200): an entry FROM this insert's to-key whose anchor
	// agrees with the inserted anchor is superseded history — this insert witnesses the same
	// account arriving at `to` by a real adoption, so the old onward move is dead: keeping it
	// would re-key the live record onto a possibly-dead hop and can form cycles. A disagreeing
	// or unprovable anchor keeps the entry: the fold's mismatch prune owns that shape. A
	// sibling from this same batch is not later evidence of anything — the two inserts are
	// simultaneous moves over one snapshot, and each twin's stale tab converges through its
	// own entry (R3-2) — so it supersedes nothing.
	const onward = opts?.batchKeys?.has(entry.to) ? undefined : next[entry.to];
	if (onward !== undefined && rekeyAnchorFieldsMatch(stored, onward)) {
		delete next[entry.to];
	}
	const incumbent = entries[fromUid];
	next[fromUid] = incumbent !== undefined && sameMove(incumbent, stored) ? incumbent : stored;
	evictOverCap(next, users, fromUid);
	return next;
}

function evictOverCap(entries: Rekeys, users: Record<string, unknown>, inserted: string): void {
	const keys = Object.keys(entries);
	while (keys.length > REKEY_CAP) {
		let victim: string | undefined;
		for (const key of keys) {
			// An entry whose from-key still holds a record is that record's only fold path, and
			// the entry this very insert just recorded is never its own eviction's victim.
			if (key === inserted || users[key] !== undefined) continue;
			if (victim === undefined || entries[key].at < entries[victim].at) victim = key;
		}
		if (victim === undefined) return;
		keys.splice(keys.indexOf(victim), 1);
		delete entries[victim];
	}
}

/** Deletes every entry a removal makes obsolete: a deliberately logged-out account must not be
 * laundered back onto its moved-to key by a later fold, and its token must not linger. */
export function pruneRekeysFor(entries: Rekeys, removedUids: string[]): Rekeys {
	const removed = new Set(removedUids);
	let next: Rekeys | undefined;
	for (const [key, entry] of Object.entries(entries)) {
		if (!removed.has(key) && !removed.has(entry.to)) continue;
		next ??= {...entries};
		delete next[key];
	}
	return next ?? entries;
}

/** The fold-prune's positive-mismatch test, in one place: an entry PROVES it names a
 * different account only when both anchors are id-bearing and the ids differ — every other
 * mix is a match or unprovable (an id-less side). Shared by `pruneRekeyOnIdMismatch` and
 * the D3 heal's deliberate-return gates (review 6: the gates must decline on exactly this
 * test — an anchor-MATCH conjunct re-opens the deliberate-return undo for token-anchored
 * entries, whose token rotates at READY and stops matching, and for cookie-converted
 * entries, which match nothing). */
export function rekeyPositiveIdMismatch(entry: {id?: string}, record: {id?: unknown}): boolean {
	return entry.id !== undefined && typeof record.id === "string" && entry.id !== record.id;
}

/** Prunes only on a positive `id` mismatch at a from-key (a different server account now sits
 * there); token mismatch alone never prunes — that is the READY-divergence shape, and an
 * id-bearing record at an id-less (pre-READY) entry's from-key is not a mismatch either:
 * the entry has no id to mismatch against, and it is the only move history there is. */
export function pruneRekeyOnIdMismatch(
	entries: Rekeys,
	fromUid: string,
	storedRecord: {id?: unknown; token?: unknown},
): Rekeys {
	const entry = entries[fromUid];
	if (entry === undefined || !rekeyPositiveIdMismatch(entry, storedRecord)) {
		return entries;
	}
	const next = {...entries};
	delete next[fromUid];
	return next;
}

/** Clears the token of every entry naming `uid` (cookie conversion): the token must not
 * outlive the session that exchanged it (design doc D1, L1). Returns the same record when
 * nothing changed. */
export function clearRekeyTokensForUid(entries: Rekeys, uid: string): Rekeys {
	let next: Rekeys | undefined;
	for (const [key, entry] of Object.entries(entries)) {
		if (key !== uid && entry.to !== uid) continue;
		if (entry.token === null) continue;
		next ??= {...entries};
		next[key] = {...entry, token: null};
	}
	return next ?? entries;
}

/** The two-field anchor rule in one place: an anchor matches a record by `id` (the one stable
 * credential across a move and per-tab READY refresh), or — only for an anchor with no id (a
 * pre-READY move, D1's token fallback) — by token. Shared by `rekeyAnchorMatches` (a ledger
 * entry against a record) and the D3 mover heal (its in-memory move anchor against the record
 * a stale interleave left at the old key), so the two can never drift. */
export function rekeyAnchorFieldsMatch(
	anchor: {id?: string; token: string | null},
	record: {id?: unknown; token?: unknown},
): boolean {
	// A null or non-object record is the corrupt-store shape the fold skips (F1): it matches
	// nothing, so every caller reads the same verdict instead of throwing on the deref.
	// Mirrors utils.ts's isStoredRecord, open-coded here by design — this module imports
	// nothing from the app, so it can never join an import cycle; their tests keep the two
	// in step.
	if (record === null || typeof record !== "object") return false;
	if (anchor.id !== undefined) return record.id === anchor.id;
	return anchor.token !== null && record.token === anchor.token;
}

/** Whether `record` is the account an entry moved: by `id` (the one stable credential across
 * a move and per-tab READY refresh), or — only for an id-less (pre-READY) entry — by token. */
export function rekeyAnchorMatches(
	entry: RekeyEntry,
	record: {id?: unknown; token?: unknown},
): boolean {
	return rekeyAnchorFieldsMatch(entry, record);
}
