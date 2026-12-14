import {REKEY_CAP} from "../rekeyLedger.js";
import {REMOVAL_CAP} from "../removalLedger.js";
import {isStoreRefusal} from "./trySetItem.js";

export const ACCOUNT_HANDOFF_KEY = "machloket.sessionAccounts";
const ACCOUNT_HANDOFF_BASE_KEY = "machloket.sessionAccountsBase";
const HANDOFF_BASE_NULL = "n";
const HANDOFF_BASE_PREFIX = "s:";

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

function encodeHandoffBase(base: string | null | undefined): string {
	return typeof base === "string" ? HANDOFF_BASE_PREFIX + base : HANDOFF_BASE_NULL;
}

function decodeHandoffBase(encoded: string | null): string | null | undefined {
	if (encoded === HANDOFF_BASE_NULL) return null;
	if (encoded !== null && encoded.startsWith(HANDOFF_BASE_PREFIX)) {
		return encoded.slice(HANDOFF_BASE_PREFIX.length);
	}
	return undefined;
}

// Settings refused by a full store live here for the rest of the session so every reader sees
// the choice the user just made until the page reloads. Account state ("userinfos") lives in its
// own slot below so generic settings such as trustedDomains never share a map with accounts.
const overlay = new Map<string, string>();
let accountsOverlay: string | undefined = undefined;
// The raw localStorage "userinfos" value that the active "userinfos" overlay was computed from.
// undefined when no "userinfos" overlay is active; null when localStorage held no "userinfos".
let accountOverlayBase: string | null | undefined = undefined;
const notifiedThisSession = new Set<"setting" | "account">();
// Bumped only by resetSettingOverlayForTests: a Dialog still loading from an earlier test
// must not open into the next one. In the app it never changes.
let sessionGeneration = 0;

function readRawLocal(key: string): string | null {
	try {
		return localStorage.getItem(key);
	} catch {
		return null;
	}
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
	return Boolean(value && typeof value === "object" && !Array.isArray(value));
}

function isSafeKey(key: string): boolean {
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
function rebaseAccountsOverlay(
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
	//    its unlanded target key.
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
	const rekeyKeys = new Set<string>([...Object.keys(baseRekeys), ...Object.keys(localRekeys)]);
	for (const from of rekeyKeys) {
		if (!isSafeKey(from) || movedFrom.has(from)) continue;
		const inBase = Object.hasOwn(baseRekeys, from);
		const inLocal = Object.hasOwn(localRekeys, from);
		if (inBase === inLocal && (!inBase || jsonEqual(localRekeys[from], baseRekeys[from]))) continue;
		const remoteUntouched =
			Object.hasOwn(remoteRekeys, from) === inBase &&
			(!inBase || jsonEqual(remoteRekeys[from], baseRekeys[from]));
		if (!remoteUntouched) continue;
		if (inLocal) {
			if (!newlyTombstonedInRemote(from)) {
				if (!isPlainObject(merged.rekeys)) merged.rekeys = {};
				merged.rekeys[from] = cloneJson(localRekeys[from]);
			}
		} else if (isPlainObject(merged.rekeys)) {
			delete merged.rekeys[from];
		}
	}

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

	// 5. Key-scoped 3-way merge for `pendingLogouts` and `instances`.
	for (const mapField of ["pendingLogouts", "instances"] as const) {
		const bMap = objectOrEmpty(base[mapField]);
		const lMap = objectOrEmpty(local[mapField]);
		const rMap = objectOrEmpty(remote[mapField]);
		const keys = new Set<string>([...Object.keys(bMap), ...Object.keys(lMap)]);
		for (const k of keys) {
			if (!isSafeKey(k)) continue;
			const inBase = Object.hasOwn(bMap, k);
			const inLocal = Object.hasOwn(lMap, k);
			if (inBase === inLocal && (!inBase || jsonEqual(lMap[k], bMap[k]))) continue;
			const remoteUntouched =
				Object.hasOwn(rMap, k) === inBase && (!inBase || jsonEqual(rMap[k], bMap[k]));
			if (!remoteUntouched) continue;
			if (inLocal) {
				if (!isPlainObject(merged[mapField])) merged[mapField] = {};
				(merged[mapField] as Record<string, unknown>)[k] = cloneJson(lMap[k]);
			} else if (isPlainObject(merged[mapField])) {
				delete (merged[mapField] as Record<string, unknown>)[k];
			}
		}
	}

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

	// Respect the removal-ledger cap when merging local and remote tombstones, keeping
	// newly-written remote tombstones and evicting oldest entries first.
	if (isPlainObject(merged.removals)) {
		const keys = Object.keys(merged.removals);
		const over = keys.length - REMOVAL_CAP;
		if (over > 0) {
			const evictable = keys.filter((k) => !newlyTombstonedInRemote(k));
			const atOf = (k: string): number => {
				const entry = (merged.removals as Record<string, unknown>)[k];
				const at = isPlainObject(entry) ? entry.at : undefined;
				return typeof at === "number" && Number.isFinite(at) ? at : 0;
			};
			evictable.sort((a, b) => atOf(a) - atOf(b));
			for (const k of evictable.slice(0, over)) {
				delete (merged.removals as Record<string, unknown>)[k];
			}
		}
	}

	// Respect the rekey-ledger cap when merging local and remote rekeys, preferring to keep
	// newly-written remote entries and entries whose from-key still holds a live user record.
	if (isPlainObject(merged.rekeys)) {
		const keys = Object.keys(merged.rekeys);
		const over = keys.length - REKEY_CAP;
		if (over > 0) {
			const newlyRekeyedInRemote = (k: string): boolean =>
				Object.hasOwn(remoteRekeys, k) && !jsonEqual(remoteRekeys[k], baseRekeys[k]);
			const evictable = keys.filter((k) => !newlyRekeyedInRemote(k));
			const atOf = (k: string): number => {
				const entry = (merged.rekeys as Record<string, unknown>)[k];
				const at = isPlainObject(entry) ? entry.at : undefined;
				return typeof at === "number" && Number.isFinite(at) ? at : 0;
			};
			evictable.sort((a, b) => {
				const aLive = Object.hasOwn(merged.users, a) ? 1 : 0;
				const bLive = Object.hasOwn(merged.users, b) ? 1 : 0;
				if (aLive !== bLive) return aLive - bLive;
				return atOf(a) - atOf(b);
			});
			for (const k of evictable.slice(0, over)) {
				delete (merged.rekeys as Record<string, unknown>)[k];
			}
		}
	}

	return {kind: "rebased", value: JSON.stringify(merged)};
}

function syncPendingHandoff(value: string, base: string | null | undefined): void {
	try {
		if (sessionStorage.getItem(ACCOUNT_HANDOFF_KEY) === null) return;
		sessionStorage.setItem(ACCOUNT_HANDOFF_KEY, value);
		sessionStorage.setItem(ACCOUNT_HANDOFF_BASE_KEY, encodeHandoffBase(base));
	} catch (handoffError) {
		try {
			sessionStorage.removeItem(ACCOUNT_HANDOFF_KEY);
			sessionStorage.removeItem(ACCOUNT_HANDOFF_BASE_KEY);
		} catch {
			// ignore
		}
		console.error(handoffError);
	}
}

function clearPendingHandoff(): void {
	try {
		if (sessionStorage.getItem(ACCOUNT_HANDOFF_KEY) !== null) {
			sessionStorage.removeItem(ACCOUNT_HANDOFF_KEY);
		}
		if (sessionStorage.getItem(ACCOUNT_HANDOFF_BASE_KEY) !== null) {
			sessionStorage.removeItem(ACCOUNT_HANDOFF_BASE_KEY);
		}
	} catch {
		// Where storage is blocked, reaching sessionStorage throws.
	}
}

/** Whether this page was loaded by a reload, not a navigation. A navigation to the URL already
 * open (the switcher's logout) still reads as "navigate". */
function pageWasReloaded(): boolean {
	const [entry] = performance.getEntriesByType("navigation") as PerformanceNavigationTiming[];
	return entry?.type === "reload";
}

/** Set by pageNav.reload to the URL it reloads: that one reload is the app's, not the user's,
 * and keeps the hand-off. Read and cleared by the next page load, whatever it is. */
export const APP_RELOAD_KEY = "machloket.appReload";

/** Reads the accounts the previous page handed off. A reload drops them instead, on every page
 * (not only the app's, which also uses them up at boot): session-only accounts end at a reload,
 * as their Dialog says. The app's own reload of this URL (APP_RELOAD_KEY) is the exception. */
export function loadAccountHandoff(): void {
	try {
		const appReloadOf = sessionStorage.getItem(APP_RELOAD_KEY);
		sessionStorage.removeItem(APP_RELOAD_KEY);
		const handoff = sessionStorage.getItem(ACCOUNT_HANDOFF_KEY);
		const handoffBase = sessionStorage.getItem(ACCOUNT_HANDOFF_BASE_KEY);
		if (handoff === null) return;
		if (pageWasReloaded() && appReloadOf !== window.location.href) {
			sessionStorage.removeItem(ACCOUNT_HANDOFF_KEY);
			sessionStorage.removeItem(ACCOUNT_HANDOFF_BASE_KEY);
		} else {
			const decodedBase = decodeHandoffBase(handoffBase);
			accountsOverlay = handoff;
			// A handoff without our base companion (e.g. legacy or test-seeded handoff) falls back
			// to the current raw store; an explicit null-base marker stays `null` so foreign
			// accounts written before load survive rebase instead of being overwritten.
			accountOverlayBase = decodedBase !== undefined ? decodedBase : readRawLocal("userinfos");
		}
	} catch {
		// Where storage is blocked, reaching sessionStorage throws.
	}
}
loadAccountHandoff();

export function readAccounts(): string | null {
	if (accountsOverlay !== undefined) {
		const currentRaw = readRawLocal("userinfos");
		const localRaw = accountsOverlay;
		if (currentRaw === accountOverlayBase) return localRaw;
		const res = rebaseAccountsOverlay(accountOverlayBase, localRaw, currentRaw);
		if (res.kind === "drop") {
			accountsOverlay = undefined;
			accountOverlayBase = undefined;
			clearPendingHandoff();
			return res.value;
		}
		accountsOverlay = res.value;
		accountOverlayBase = currentRaw;
		syncPendingHandoff(res.value, currentRaw);
		return res.value;
	}
	return localStorage.getItem("userinfos");
}

export function readItem(key: string): string | null {
	if (key === "userinfos") return readAccounts();
	return overlay.get(key) ?? localStorage.getItem(key);
}

/**
 * Reads a setting stored as a JSON object. Unset reads as {}; a corrupt or non-object value
 * also reads as {} (with a warning), because these readers run at module load and a throw
 * there stops the app booting.
 */
export function readStoredObject(key: string): Record<string, unknown> {
	const raw = readItem(key);
	if (!raw) return {};
	try {
		const parsed: unknown = JSON.parse(raw);
		if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
			return parsed as Record<string, unknown>;
		}
		console.warn(`${key} store is not an object, using defaults`);
	} catch (error) {
		console.warn(`${key} store is malformed, using defaults`, error);
	}
	return {};
}

function notifyOnce(kind: "setting" | "account"): void {
	if (notifiedThisSession.has(kind)) return;
	notifiedThisSession.add(kind);
	const generation = sessionGeneration;
	// Storage modules are awaited at boot (i18n.ts awaits userPreferences.ts), so neither
	// settings.js nor i18n.js may be imported statically from here.
	Promise.all([import("../../settings.js"), import("../../i18n.js")])
		.then(async ([{Dialog}, {I18n}]) => {
			await I18n.done;
			return {Dialog, I18n};
		})
		.then(
			({Dialog, I18n}) => {
				if (generation !== sessionGeneration) return;
				const copy = kind === "account" ? I18n.accountNotSaved() : I18n.settingNotSaved();
				new Dialog(copy).show();
			},
			(error: unknown) => {
				// A chunk that can't load (offline, or a deploy swapped the chunks): the user hasn't
				// been told yet, so the next refused write tries again.
				console.error(error);
				if (generation === sessionGeneration) notifiedThisSession.delete(kind);
			},
		)
		.catch((error: unknown) => {
			console.error(error);
		});
}

/**
 * Saves a user-chosen setting to localStorage. When the store refuses the write, keeps the
 * value in the session overlay for readItem and tells the user once per session. Any error
 * that isn't the store's refusal is rethrown with no overlay or dialog.
 */
export function saveSetting(key: string, value: string): boolean {
	try {
		localStorage.setItem(key, value);
		overlay.delete(key);
		return true;
	} catch (error) {
		if (!isStoreRefusal(error)) throw error;
		console.error(error);
		overlay.set(key, value);
		// The Dialog's copy says the storage is full; a browser that blocks storage
		// (SecurityError) keeps the value for the session without it.
		if (error.name === "QuotaExceededError") notifyOnce("setting");
		return false;
	}
}

/** Clears a setting's overlay entry once a direct writer (e.g. `setPreferences`) lands it. */
export function clearSettingOverlay(key: string): void {
	if (key === "userinfos") {
		accountsOverlay = undefined;
		accountOverlayBase = undefined;
		return;
	}
	overlay.delete(key);
}

/** Updates an already-active setting overlay entry when a quiet writer's store write is refused. */
export function updateExistingSettingOverlay(key: string, value: string): void {
	if (overlay.has(key)) overlay.set(key, value);
}

/**
 * Records this tab's own partial direct write to `localStorage["userinfos"]` (`saveFieldsQuietly`)
 * so the active refusal overlay treats the written fields as its new base without dropping
 * in-memory `localuserStore` growth kept in the overlay.
 */
export function notePartialAccountsWrite(writtenRaw: string): void {
	if (accountsOverlay === undefined) return;
	accountOverlayBase = writtenRaw;
	syncPendingHandoff(accountsOverlay, writtenRaw);
}

export interface AccountOverlaySnapshot {
	hasOverlay: boolean;
	value: string | undefined;
	base: string | null | undefined;
}

/** Snapshots the active `userinfos` overlay so `proxySave`'s rollback probe can restore it on
 * double-refusal without running a third full `updateLocal` serialise/setItem pass (TASK-66). */
export function peekAccountOverlay(): AccountOverlaySnapshot {
	return {
		hasOverlay: accountsOverlay !== undefined,
		value: accountsOverlay,
		base: accountOverlayBase,
	};
}

export function restoreAccountOverlay(snapshot: AccountOverlaySnapshot): void {
	if (snapshot.hasOverlay && snapshot.value !== undefined) {
		accountsOverlay = snapshot.value;
		accountOverlayBase = snapshot.base;
		syncPendingHandoff(snapshot.value, snapshot.base);
	} else {
		accountsOverlay = undefined;
		accountOverlayBase = undefined;
		clearPendingHandoff();
	}
}

/**
 * The single writer of `userinfos`. Returns `true` when the write landed in `localStorage`, or
 * `false` when the active overlay was dropped because `localStorage` was wiped or corrupted
 * underneath. When the store refuses the write, keeps the value in the session overlay (and
 * updates any pending navigation handoff) before rethrowing the refusal for callers
 * (`updateLocal`, `proxySave`) that branch on it.
 */
export function writeAccounts(value: string): boolean {
	const currentRaw = readRawLocal("userinfos");
	let toWrite = value;
	if (accountsOverlay !== undefined && currentRaw !== accountOverlayBase) {
		const res = rebaseAccountsOverlay(accountOverlayBase, value, currentRaw);
		if (res.kind === "drop") {
			accountsOverlay = undefined;
			accountOverlayBase = undefined;
			clearPendingHandoff();
			return false;
		}
		toWrite = res.value;
		accountOverlayBase = currentRaw;
	}
	try {
		localStorage.setItem("userinfos", toWrite);
		accountsOverlay = undefined;
		accountOverlayBase = undefined;
		clearPendingHandoff();
		return true;
	} catch (error) {
		if (!isStoreRefusal(error)) throw error;
		if (accountsOverlay === undefined) accountOverlayBase = currentRaw;
		accountsOverlay = toWrite;
		syncPendingHandoff(toWrite, accountOverlayBase);
		throw error;
	}
}

export function saveAccounts(value: string, opts?: {signIn?: boolean}): boolean {
	try {
		return writeAccounts(value);
	} catch (error) {
		if (!isStoreRefusal(error)) throw error;
		console.error(error);
		if (opts?.signIn && error.name === "QuotaExceededError") notifyOnce("account");
		return false;
	}
}

export function carryAccountsAcrossNavigation(): void {
	const value = accountsOverlay;
	if (value === undefined) return;
	try {
		sessionStorage.setItem(ACCOUNT_HANDOFF_KEY, value);
		sessionStorage.setItem(ACCOUNT_HANDOFF_BASE_KEY, encodeHandoffBase(accountOverlayBase));
	} catch (error) {
		try {
			sessionStorage.removeItem(ACCOUNT_HANDOFF_KEY);
			sessionStorage.removeItem(ACCOUNT_HANDOFF_BASE_KEY);
		} catch {
			// ignore
		}
		console.error(error);
	}
}

/** Removes the navigation handoff (its accounts stay in the overlay for this page) and says
 * whether there was one. The app's boot calls it before anything that can throw, so a reload
 * signs a session-only account out even after a failed boot. */
export function consumeAccountHandoff(): boolean {
	try {
		if (sessionStorage.getItem(ACCOUNT_HANDOFF_KEY) !== null) {
			sessionStorage.removeItem(ACCOUNT_HANDOFF_KEY);
			sessionStorage.removeItem(ACCOUNT_HANDOFF_BASE_KEY);
			return true;
		}
	} catch (error) {
		console.error(error);
	}
	return false;
}

/** The "signed in for this session only" Dialog, once per session: for the boot, once the
 * account a handoff carried has started. */
export function notifyAccountKeptForSession(): void {
	notifyOnce("account");
}

/** Whether the browser's store itself holds the account, not only this session's overlay: a
 * hand-off can carry a stored account beside a session-only one, and only a session-only
 * account is lost on reload. An unreadable store holds none. */
export function isAccountStored(uid: string): boolean {
	try {
		const raw = localStorage.getItem("userinfos");
		if (!raw) return false;
		const users = (JSON.parse(raw) as {users?: unknown} | null)?.users;
		return Boolean(users && typeof users === "object" && Object.hasOwn(users, uid));
	} catch {
		return false;
	}
}

export function resetSettingOverlayForTests(): void {
	overlay.clear();
	accountsOverlay = undefined;
	accountOverlayBase = undefined;
	notifiedThisSession.clear();
	sessionGeneration++;
	try {
		sessionStorage.removeItem(ACCOUNT_HANDOFF_BASE_KEY);
	} catch {
		// ignore
	}
}
