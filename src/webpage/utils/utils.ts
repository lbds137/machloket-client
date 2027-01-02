import {I18n} from "../i18n.js";
import {Dialog} from "../settings.js";
import {fix} from "./cssMagic.js";
import {messageFrom, messageTo} from "./serviceType.js";
import {isLoopback, trimTrailingSlashes} from "./netUtils";
import {getLocalSettings, ServiceWorkerMode, setLocalSettings} from "./storage/localSettings";
import {getPreferences, getPreferencesSync} from "./storage/userPreferences";
import {animatePrefs, effectiveAnimateMode} from "./gifPlayback.js";
import {getDeveloperSettings} from "./storage/devSettings";
import {
	isNewerLoginRecord,
	mintLoginGen,
	notePartialAccountsWrite,
	overlayShadowsRemovedAccount,
	peekAccountOverlay,
	readAccounts,
	restoreAccountOverlay,
	saveAccounts,
	writeAccounts,
} from "./storage/settingOverlay";
import {type PendingLogoutEntry, parsePendingLogoutEntry} from "./storage/accountsRebase";
import {isSafeKey} from "./safeKey.js";
import {isStoreRefusal, trySetItem} from "./storage/trySetItem";
import {
	clearRekeyTokensForUid,
	insertRekey,
	peekRekey,
	pruneRekeyOnIdMismatch,
	pruneRekeysFor,
	readRekeys,
	rekeyAnchorFieldsMatch,
	rekeyAnchorMatches,
	rekeyPositiveIdMismatch,
	type RekeyEntry,
	type Rekeys,
} from "./rekeyLedger";
import {
	addTombstones,
	clearTombstones,
	endedElsewhere,
	instanceEndedElsewhere,
} from "./removalLedger";
import {assignableKey} from "./assignableKey.js";
import {DRAFT_STORAGE_KEY, forgetDrafts} from "./storage/channelDrafts";
import {MarkDown} from "../markdown.js";
import {
	API_TIMEOUT_MS,
	apiFetch,
	claimEndedAccountRoute,
	guardCredential,
	moveActiveAccount,
	routeEndedAccountToLogin,
} from "./apiFetch.js";
import {
	type AccountAuth,
	AUTH_OPT_IN_HEADER,
	buildAccountHeaders,
	cookieModeHosts,
	credentialsFor,
	CSRF_HEADER,
} from "./accountHeaders.js";

/** The DOMException name of updateLocal's ended-elsewhere refusal (D8): a refusal through the
 * store-refusal path its callers already handle, which tryUpdateLocal tells apart from a full
 * store so that no fallback write follows it. */
const ENDED_ELSEWHERE = "EndedElsewhereError";
/** Thrown as a DOMException by updateLocal when the stored record at the target key carries a
 * different `login_gen` minted by a newer `adduser` sign-in (TASK-224): a stale tab from an older
 * login must not overwrite the fresh login's token or fields. */
const SESSION_SUPERSEDED = "SessionSupersededError";

/** Whether `stored` holds a record from a strictly newer client login (`login_gen` stamped by
 * `adduser`) than `incoming` (TASK-224). Same-session READY token rotations share `login_gen` and
 * return false; pre-upgrade records without `login_gen` return false; an older login never blocks
 * a newer login's convergence or recovery. */
function isSupersededByNewerLogin(
	stored: unknown,
	incoming: {login_gen?: unknown} | null | undefined,
): boolean {
	return isStoredRecord(stored) && isNewerLoginRecord(stored, incoming);
}

fix();
const apiDoms = new Set<string>();
let instances:
	| {
			name: string;
			description?: string;
			descriptionLong?: string;
			image?: string;
			url?: string;
			display?: boolean;
			online?: boolean;
			uptime?: {alltime: number; daytime: number; weektime: number};
			urls?: {
				wellknown: string;
				api: string;
				cdn: string;
				gateway: string;
				login?: string;
			};
	  }[]
	| null = null;
let instancesLoaded = false;
await setTheme();
let stopSystemThemeWatch: (() => void) | undefined;
watchSystemTheme();
export async function setTheme(theme?: string) {
	const prefs = await getPreferences();
	document.body.className = (theme || prefs.theme) + "-theme";
}
/** Follows live OS light/dark changes while the user has not explicitly picked a theme. */
export function watchSystemTheme(): () => void {
	stopSystemThemeWatch?.();
	stopSystemThemeWatch = undefined;
	if (typeof window === "undefined" || typeof window.matchMedia !== "function") {
		return () => {};
	}
	const mq = window.matchMedia("(prefers-color-scheme: light)");
	if (!mq || typeof mq.addEventListener !== "function") {
		return () => {};
	}
	const onChange = () => {
		const prefs = getPreferencesSync();
		if (!prefs.hasExplicitTheme) {
			document.body.className = prefs.theme + "-theme";
		}
	};
	mq.addEventListener("change", onChange);
	stopSystemThemeWatch = () => {
		mq.removeEventListener("change", onChange);
	};
	return stopSystemThemeWatch;
}
export type {PendingLogoutEntry};
export const PENDING_LOGOUT_MAX_ATTEMPTS = 10;
const PENDING_LOGOUT_MAX_AGE_DAYS = 30;
export const PENDING_LOGOUT_MAX_AGE_MS = PENDING_LOGOUT_MAX_AGE_DAYS * 24 * 60 * 60 * 1000;
/** Pending logout entries upgraded in-memory from pre-TASK-162 legacy string entries: tracks
 * that their `since` was synthesized on read (so a re-read during the same request recognizes
 * the same legacy entry despite millisecond drift, while a newly persisted object does not). */
const legacyPendingEntries = new WeakSet<PendingLogoutEntry>();

/** Rebuilds the api-host caches and re-posts them to the service worker from `info`'s users
 * and pending logouts — the one shared block behind getBulkUsers' read and the D6
 * identity-move follower (`syncApiHostCachesAfterMove`), so the two lists can't drift
 * (TASK-195 design D6, the r6 low). One extraction rule covers both record shapes it can
 * meet — a raw store record (`serverurls.api`, `serverurls.authCookie`, `auth_mode`) and a
 * constructed Specialuser (the same `serverurls` property plus the `authMode` getter) — and
 * the helper never deletes: a record whose api isn't a URL is skipped, its caches left as
 * they were. On the raw path a host may be included whose record construction would reject
 * (an api that parses beside an unparseable cdn or gateway): include-direction only — the
 * next getBulkUsers rebuild drops it with the record. */
function syncApiHostCaches(info: {
	users: Record<string, unknown>;
	pendingLogouts?: Record<string, PendingLogoutEntry>;
}): void {
	apiDoms.clear();
	for (const record of Object.values(info.users)) {
		const urls = (record as {serverurls?: {api?: unknown; authCookie?: unknown} | null})
			?.serverurls;
		if (typeof urls?.api !== "string") continue;
		let parsed: URL;
		try {
			parsed = new URL(urls.api);
		} catch {
			continue;
		}
		apiDoms.add(parsed.host);
		// Add-only: a stale entry only withholds credentials from unmarked requests.
		// Keyed by hostname (matching cookieSlot): cookies ignore port.
		if (
			urls.authCookie === true ||
			(record as {authMode?: unknown}).authMode === "cookie" ||
			(record as {auth_mode?: unknown}).auth_mode === "cookie"
		) {
			cookieModeHosts.add(parsed.hostname);
		}
	}
	// A pending logout's cookie is still in the browser, whatever accounts remain.
	for (const host of Object.keys(info.pendingLogouts ?? {})) {
		try {
			cookieModeHosts.add(hostnameOf(host));
		} catch {
			// Corrupt pendingLogouts key; skip.
		}
	}
	if (getDeveloperSettings().interceptApiTraces) {
		SW.postMessage({
			code: "apiUrls",
			hosts: [...apiDoms],
		});
	} else {
		SW.postMessage({
			code: "apiUrls",
			hosts: undefined,
		});
	}
}
/** The design-D6 host-cache follower for a LANDED identity move (the r6 low): the store now
 * holds the account at its new api host, so a fresh read through the shared helper marks it
 * — without this, a cookie-mode account on a moved host sends unmarked requests to the new
 * host until the next reload. A null read returns silently: the lists stay as they are, and
 * the next getBulkUsers rebuilds them. The follower is best-effort (the fireIdentityMovedHooks
 * tolerance pattern): a throw is logged, never propagated — it must not misclassify a landed
 * write as a store refusal nor break the heal or entry-pass handlers that fire it. */
function syncApiHostCachesAfterMove(): void {
	try {
		const info = readStoredAccounts();
		if (!info) return;
		syncApiHostCaches(info);
	} catch (error) {
		console.error("machloket: host-cache follower failed:", error);
	}
}
export function getBulkUsers() {
	const json = getBulkInfo();
	foldRekeyedRecords(json);
	for (const thing in json.users) {
		try {
			json.users[thing] = new Specialuser(json.users[thing]);
		} catch {
			// Kept aside (raw) rather than dropped: an account that sits on this device but
			// that the page can't construct shouldn't silently lose its only copy.
			quarantineUnreadableAccount(thing, json.users[thing]);
			delete json.users[thing];
		}
	}
	syncApiHostCaches(json);
	return json;
}
function defaultUserInfos() {
	return {
		currentuser: null as string | null,
		users: {} as Record<string, any>,
		preferences: {
			notifications: false,
			notisound: "three",
		},
	};
}
/** Where adduser keeps the raw account list it couldn't read before it signs in over it, and
 * where a stored account the page can't construct is kept aside. */
const UNREADABLE_ACCOUNTS_KEY = "userinfos.unreadable";
export function parseStoredAccounts(raw: string | null): {
	currentuser?: string | null;
	users: Record<string, any>;
	instances?: Record<string, any>;
	preferences?: {notifications: boolean; notisound: string};
	accent_color?: string;
	/** API host -> pending logout record: a removed cookie account whose logout failed
	 * (TASK-149, TASK-162). */
	pendingLogouts?: Record<string, PendingLogoutEntry>;
	/** The re-key ledger (TASK-195 design D1); tolerated like any unknown top-level field and
	 * validated lazily by `readRekeys`. */
	rekeys?: unknown;
	/** The removal ledger (design doc D8): tombstones by uid, validated lazily by
	 * `readRemovals`. */
	removals?: unknown;
} | null {
	if (!raw) return null;
	let info: unknown;
	try {
		info = JSON.parse(raw);
	} catch (error) {
		if (!(error instanceof SyntaxError)) throw error;
		return null;
	}
	if (!info || typeof info !== "object") return null;
	const users = (info as {users?: unknown}).users;
	if (!users || typeof users !== "object" || Array.isArray(users)) return null;
	const pending = (info as {pendingLogouts?: unknown}).pendingLogouts;
	if (pending !== undefined) {
		// Another build or an extension may have written it: keep only valid entries whose API
		// host matches their key, so no reader throws on one and the next save writes clean.
		(info as {pendingLogouts?: Record<string, PendingLogoutEntry>}).pendingLogouts =
			validPendingLogouts(pending);
	}
	return info as {users: Record<string, any>};
}
function validPendingLogouts(pending: unknown): Record<string, PendingLogoutEntry> {
	const valid: Record<string, PendingLogoutEntry> = {};
	if (!pending || typeof pending !== "object" || Array.isArray(pending)) return valid;
	let now: number | undefined;
	for (const [host, raw] of Object.entries(pending)) {
		if (!isSafeKey(host)) continue;
		const parsed = parsePendingLogoutEntry(raw);
		if (!parsed) continue;
		try {
			if (new URL(parsed.api).host !== host) continue;
		} catch {
			// Not a URL: dropped.
			continue;
		}
		if (parsed.since === null) {
			now ??= Date.now();
			const entry: PendingLogoutEntry = {api: parsed.api, attempts: 0, since: now};
			legacyPendingEntries.add(entry);
			valid[host] = entry;
		} else {
			valid[host] = {api: parsed.api, attempts: parsed.attempts, since: parsed.since};
		}
	}
	return valid;
}
/** userinfos when it holds a usable `users` map; null when it is missing, unparseable or
 * without a usable users map (another tab or an extension changed the store), which is the
 * store's state. */
export function readStoredAccounts() {
	return parseStoredAccounts(readAccounts());
}
export function getBulkInfo(): any {
	const raw = readAccounts();
	const info = parseStoredAccounts(raw);
	if (info) return info;
	if (raw !== null) {
		console.warn("userinfos store is unreadable, reading as signed out");
	}
	return defaultUserInfos();
}
/** JSON for a store write. A value JSON can't hold (a BigInt, a cycle) can't be stored either,
 * so its failure reads as the store's refusal (a DataCloneError), not as a bug in the caller. */
export function serialiseForStore(value: unknown): string {
	try {
		return JSON.stringify(value);
	} catch (error) {
		throw new DOMException(String(error), "DataCloneError");
	}
}

/** This session's saved channel drafts, keyed `<uid>:<channel id>`. Re-exported from
 * storage/channelDrafts so utils.ts and channel.ts share the key (TASK-195 design M3). */
export {DRAFT_STORAGE_KEY};

/** Rekeys this session's saved channel drafts when an account's identity moves (a bad-domain
 * recovery adopting moved URLs, or the D5 fold sweep converging a stale tab): draft keys
 * embed the uid they were saved under, and a draft saved under the old key would be orphaned
 * in-session. Parse-guarded like setStoredDraft; a store that doesn't parse is left as it is,
 * and nothing is written when no key moved.
 *
 * On a same-channel collision at the new key, `mode` decides. "moved-wins" (the default)
 * overwrites: the moving draft is the authority — the adoption hook (channel.ts) and the
 * fold's actual-move path, where the record really changed hands. "keep-existing" keeps the
 * draft already at the new key and drops the moved one entirely — never parked back at the
 * from-key, which dies with the move — mirroring the account store's kept-incumbent rule;
 * only the fold's kept-incumbent path uses it, where the record rule kept the incumbent and
 * the draft rule must follow it. */
export function moveChannelDraftKeys(
	oldUid: string,
	newUid: string,
	mode: "moved-wins" | "keep-existing" = "moved-wins",
): void {
	let parsed: {[key: string]: string} = {};
	try {
		const raw = localStorage.getItem(DRAFT_STORAGE_KEY);
		const stored: unknown = raw ? JSON.parse(raw) : {};
		if (stored && typeof stored === "object" && !Array.isArray(stored)) {
			parsed = stored as {[key: string]: string};
		}
	} catch {
		return;
	}
	const prefix = `${oldUid}:`;
	let rekeyed = false;
	const next: {[key: string]: string} = {};
	for (const [key, value] of Object.entries(parsed)) {
		// The remainder must be a channel id (snowflake digits): a sibling account's uid can
		// extend this one's — the same email at the same host on another port — and its draft
		// keys share the prefix without being this account's.
		if (key.startsWith(prefix) && /^\d+$/.test(key.slice(prefix.length))) {
			const movedKey = newUid + key.slice(oldUid.length);
			// keep-existing: a draft already sits at the new key for this channel (whether
			// visited yet or not — the parsed map is the truth). The incumbent's stays; the
			// moved one is dropped, and the write still happens to lift it off the dying
			// from-key.
			if (mode === "keep-existing" && movedKey in parsed) {
				rekeyed = true;
				continue;
			}
			next[movedKey] = value;
			rekeyed = true;
		} else if (!(key in next)) {
			next[key] = value;
		}
		// A non-moved key a move already claimed (a stale draft sitting at the new uid) is
		// dropped: the moved draft wins, as in the account store — whichever order the store
		// happened to visit the entries in.
	}
	if (rekeyed) trySetItem(DRAFT_STORAGE_KEY, JSON.stringify(next));
}

/** The sweep's warns dedupe once per page: every one of them names a persistent abnormal
 * state (a declined fold, a twin pair, a hostile ledger), and the fresh read re-runs per
 * page interaction — getBulkUsers runs per Embed constructed (embed.ts) — so repetition
 * would be noise, not visibility. */
const foldWarned = new Set<string>();
function foldWarn(message: string, ...keys: string[]): void {
	const key = message + "\n" + keys.join("\n");
	if (foldWarned.has(key)) return;
	foldWarned.add(key);
	console.warn(message, ...keys);
}
/** Clears foldWarn's once-per-page dedupe (test reset). */
export function resetFoldWarnsForTests(): void {
	foldWarned.clear();
}
/** The D5 fold sweep (TASK-195 design): runs inside getBulkUsers, after parse and before the
 * host-set rebuild, the SW `apiUrls` post and instance construction, so all three see
 * converged keys. A pass over RAW records — no Specialuser construction: single-hop folds
 * over the compressed ledger (D1). A record at a from-key whose anchor (its `id`, or the
 * token fallback for a pre-READY entry) matches the entry moves to the entry's `to` key with
 * its identity fields rewritten from the entry's serverurls, so the folded record
 * reconstructs to its own key — otherwise contents-based reads re-key it backwards and the
 * fold oscillates. Payload contents (token, localuserStore, profile fields) are untouched.
 * `currentuser`, this tab's session pick, the channel drafts (direct call, per M3 above) and
 * the remaining registered identity-move hooks all follow the move; the hooks are idempotent
 * on absent keys by construction, so the drafts hook meeting the direct call is harmless.
 * The entry itself is never deleted (D1's lifecycle): a fold is a reader, so a still-live
 * stale instance's next save still converges through it. The cookie-host gate below stands
 * ABOVE the arrival rules, so both arrival cases decline alike. Arrival onto an occupied
 * key keeps the incumbent when the anchors agree (the same session — mirroring adoption's
 * silent own-record rule) and warns on any other arrival; an anchor-mismatched record at a
 * from-key prunes the entry (the record there is newer truth); and two records sharing one
 * credential anchor with no ledger entry are named, never folded (the pre-ledger installed
 * base; warn-only is the recorded policy). The write goes through the standard writer with
 * its refusal swallowed — read-only pages (invite/template/oauth2/embed) must never fail
 * because a convergence write hit quota — and is skipped entirely on a semantic no-op, so
 * clean fixtures produce zero writes and no storage-event chain in other tabs. */
function foldRekeyedRecords(info: {
	currentuser?: string | null;
	users: Record<string, any>;
	rekeys?: unknown;
	removals?: unknown;
	pendingLogouts?: Record<string, PendingLogoutEntry>;
}): void {
	let entries = readRekeys(info);
	let changed = false;
	for (const [fromUid, entry] of Object.entries(entries)) {
		const record = info.users[fromUid];
		// Store corruption, not a fold input: a null or non-object record at a from-key is
		// dropped by the construction loop's try/catch below. Reading into one here would
		// throw out of getBulkUsers — at boot, a failed module load.
		if (!isStoredRecord(record)) continue;
		if (!rekeyAnchorMatches(entry, record)) {
			const pruned = pruneRekeyOnIdMismatch(entries, fromUid, record);
			if (pruned !== entries) {
				entries = pruned;
				// The prune lands on `entries`; the write below persists the readRekeys-
				// filtered map whole, so raw invalid ledger entries drop with it — they were
				// unreadable anyway.
				changed = true;
				foldWarn(
					"machloket: fold pruned a re-key ledger entry whose from-key record no longer matches it",
					fromUid,
				);
			}
			continue;
		}
		const toUid = entry.to;
		// A cookie-mode record's cookie lives at its own api host: folding across api hosts
		// would land a record claiming a cookie the new host never set — its next request
		// 401s and the account is logged out. D2's guard's twin, with D2's own holder test:
		// auth_mode === "cookie" is what adoptCookieSession sets as it deletes the token;
		// the authCookie flag only marks that a host OFFERS cookies, so a flagged token
		// record folds cross-host with the flag dropped, exactly as D2 converges the same
		// shape at save time. The gate sits ABOVE the arrival rules: an unguarded
		// kept-incumbent branch would silently drop this record — the fold drops it, the
		// stale save re-adds it, on every fresh read (a flip-flop with D2, which refuses to
		// converge the same shape). The guard is silent at save time; the fold surface
		// declines loudly, once per page.
		try {
			if (
				record.auth_mode === "cookie" &&
				cookieSlot(entry.serverurls.api) !== cookieSlot(record.serverurls.api)
			) {
				foldWarn(
					"machloket: fold declined — a cookie-mode record cannot fold to another api host",
					fromUid,
					toUid,
				);
				continue;
			}
		} catch {
			// Fail closed, unconditionally: only a cookie-mode record reaches the slot
			// comparison — a token record short-circuits on auth_mode first — so anything
			// arriving here is a cookie claim on an api whose host can't be proven, which
			// is exactly what this gate exists to decline. No re-test of auth_mode: the
			// class is proven by reaching here.
			foldWarn(
				"machloket: fold declined — a cookie-mode record's api host is unprovable",
				fromUid,
				toUid,
			);
			continue;
		}
		const incumbent = info.users[toUid];
		if (incumbent !== undefined) {
			// Store corruption at the arrival key: decline without reading into it.
			if (!isStoredRecord(incumbent)) {
				foldWarn(
					"machloket: fold declined — the moved-to key holds a record that isn't the moved account",
					fromUid,
					toUid,
				);
				continue;
			}
			if (rekeyAnchorMatches(entry, incumbent) && incumbent.email === record.email) {
				// The same session's stale duplicate: the incumbent is kept and the arrival
				// dropped, silently, like adoption's own-record rule. A dropped arrival's
				// fresher fields are subject to the same whole-record last-writer-wins model
				// as every save here — recorded, not merged.
				// The dropped arrival's live cookie, unless the incumbent holds its slot —
				// adduser's rule with the arrival as the dropped record and the incumbent as
				// the taker (TASK-195 design D6, the r1 low's second half): a cookie-mode
				// arrival's cookie lives on at its host with no record naming it, so the next
				// start must end it. `changed` is set below, so the recording rides the
				// sweep's single write of this same `info`.
				// The self-race exemption (owner ruling 12-03), as in adoption: a same-host
				// incumbent provably of the same account (same string id, same email) holds
				// the slot for its own account — recording the dropped arrival would orphan
				// that account's own live session and turn its 401 self-healing into "dead"
				// (cookieAdoptionIsStale treats ANY pending logout in the slot as stale).
				// Fail-closed: an unprovable field means the recording stands.
				try {
					const slot = cookieSlot(record.serverurls.api);
					let selfRace = false;
					try {
						selfRace =
							sameAccountProof(incumbent, record) && cookieSlot(incumbent.serverurls.api) === slot;
					} catch {
						// The incumbent's own api is unprovable: no exemption, fail closed.
					}
					if (holdsCookieSlot(record, slot) && !holdsCookieSlot(incumbent, slot) && !selfRace) {
						addPendingLogout(info, record.serverurls.api);
					}
				} catch {
					// A record whose API isn't a URL holds no cookie this client could end.
				}
				followFoldedMove(info, fromUid, toUid, "keep-existing");
				changed = true;
			} else {
				foldWarn(
					"machloket: fold declined — the moved-to key holds a record that isn't the moved account",
					fromUid,
					toUid,
				);
			}
			continue;
		}
		// A cycle — walking `to` from this entry revisits a key — would move the record
		// back and forth: a store write on every fresh read. A cycle is hostile, or a
		// stale-ledger shape — TASK-200 amended 12-04: an anchor-agreeing insert deletes
		// the entry at its to-key, but the dev button's batch inserts opt out
		// (batchKeys), so a same-account forward chain DOES still form at insert
		// time (the recovery pin holds one) — the shape is transient in store state: the
		// next fold matches the record at the middle key to the middle entry and folds it
		// onward, leaving the head entry pointing at an emptied key. A chain of
		// disagreeing anchors remains reachable but is inert for folding (the record at
		// the middle key mismatches the middle entry, and the fold's mismatch prune
		// removes it rather than chaining), so a cycle requires a disagreeing-anchor
		// ledger — still hostile-or-stale, and the decline is the safe answer either
		// way. The fold follows a chain one read per hop in the worst case; one read when
		// entries happen to iterate first-hop-first, each hop's entry processing the
		// record the previous hop just landed, a read per hop last-hop-first. The pins
		// build the chain directly in store state — batch inserts build one too, and
		// pre-amendment stores and hostile writes still hold them — in both key orders.
		// Silent throughout.
		const seen = new Set([fromUid]);
		let cyclic = false;
		let cursor: string = toUid;
		while (entries[cursor] !== undefined) {
			if (seen.has(cursor)) {
				cyclic = true;
				break;
			}
			seen.add(cursor);
			cursor = entries[cursor]!.to;
		}
		if (cyclic) {
			foldWarn("machloket: fold declined — the ledger names a re-key cycle", fromUid, toUid);
			continue;
		}
		// The identity fields are rewritten from the entry's own URLs, which are
		// re-normalised rather than trusted as stored. Built from the four URL fields only:
		// an entry is foreign data (validEntry tolerates extra fields), and its extras must
		// never land in the stored record.
		let movedUrls: InstanceUrls;
		try {
			movedUrls = normaliseInstanceUrls({
				api: entry.serverurls.api,
				cdn: entry.serverurls.cdn,
				gateway: entry.serverurls.gateway,
				wellknown: entry.serverurls.wellknown,
			});
			// The entry's own flag, when it carries a real boolean, is the fresher answer
			// about the moved-to host (adoption's carry precedence).
			const entryFlag = (entry.serverurls as {authCookie?: unknown}).authCookie;
			if (typeof entryFlag === "boolean") movedUrls.authCookie = entryFlag;
		} catch {
			foldWarn(
				"machloket: re-key ledger entry inconsistent with its own URLs; not folding",
				fromUid,
				toUid,
			);
			continue;
		}
		// The authCookie flag describes a host: carried from the record across a
		// same-api-host move (the wellknown-only move a ledger convergence usually is) into
		// a vacuum only — an entry flag set above wins, as in adoption's carry.
		const previousAuthCookie = record.serverurls?.authCookie;
		try {
			if (
				movedUrls.authCookie === undefined &&
				typeof previousAuthCookie === "boolean" &&
				cookieSlot(movedUrls.api) === cookieSlot(record.serverurls.api)
			) {
				movedUrls.authCookie = previousAuthCookie;
			}
		} catch {
			// A stored record whose API isn't a URL carries no flag this pass could carry.
		}
		if (record.email + movedUrls.wellknown !== toUid) {
			foldWarn(
				"machloket: re-key ledger entry inconsistent with its own URLs; not folding",
				fromUid,
				toUid,
			);
			continue;
		}
		record.serverurls = movedUrls;
		info.users[toUid] = record;
		// A live landing at toUid ends any removal recorded there (the D8 invariant); it rides
		// the sweep's single write below.
		clearTombstones(info, [toUid]);
		followFoldedMove(info, fromUid, toUid);
		changed = true;
	}
	warnUnledgeredAnchorTwins(info.users, entries);
	if (!changed) return;
	// Every fold write persists the readRekeys-normalised map (not only a pruning one): a
	// hostile or corrupt raw entry scrubs at the first fold that changes anything.
	info.rekeys = entries;
	// The standard writer; saveAccounts swallows its refusal (it returns false) — a read-only
	// page must never fail because a convergence write hit quota.
	saveAccounts(serialiseForStore(info));
}

/** Everything that follows a folded move besides the record itself: the from-key leaves the
 * map, `currentuser` follows, the channel drafts move (the direct call — see
 * foldRekeyedRecords), this tab's session pick follows, and the remaining registered
 * identity-move hooks fire inside adoption's contained-throw loop. `mode` passes through to
 * the draft move: "moved-wins" when the record actually changed hands, "keep-existing" on
 * the kept-incumbent path, whose record rule the drafts must follow. */
function followFoldedMove(
	info: {currentuser?: string | null; users: Record<string, any>},
	fromUid: string,
	toUid: string,
	mode: "moved-wins" | "keep-existing" = "moved-wins",
): void {
	delete info.users[fromUid];
	if (info.currentuser === fromUid) info.currentuser = toUid;
	moveChannelDraftKeys(fromUid, toUid, mode);
	followSessionPick([fromUid], toUid);
	fireIdentityMovedHooks(fromUid, toUid);
}

/** Whether walking the ledger's `to` links forward from `from` ever reaches `target`: a pair
 * linked by a multi-hop chain is a recorded move chain, not a duplicate. Bounded like the
 * fold's cycle walk — a visited set ends a cycle, an absent entry ends a chain. */
function ledgerReaches(entries: Rekeys, from: string, target: string): boolean {
	const seen = new Set<string>([from]);
	let cursor = from;
	while (entries[cursor] !== undefined) {
		cursor = entries[cursor]!.to;
		if (cursor === target) return true;
		if (seen.has(cursor)) return false;
		seen.add(cursor);
	}
	return false;
}

/** Visibility without destruction (D5): the pre-ledger installed base can hold two records
 * sharing one credential anchor across two keys — which key wins is ambiguous without the
 * move fact, so they are named, never folded, and heal lazily via the D2 guard when their
 * stale session next saves. A pair an entry links — directly, or through a multi-hop chain
 * (one entry's `to` is the next entry's from-key) — is a recorded move chain, not a
 * duplicate: skipped, found by a bounded forward walk on both sides. Once per pair, not per
 * anchor field; foldWarn dedupes it once per page. */
function warnUnledgeredAnchorTwins(users: Record<string, any>, entries: Rekeys): void {
	const anchors = new Map<string, string>();
	const pairs = new Map<string, [string, string]>();
	for (const [key, record] of Object.entries(users)) {
		for (const field of ["id", "token"] as const) {
			const anchor = record?.[field];
			if (typeof anchor !== "string") continue;
			const twin = anchors.get(field + ":" + anchor);
			if (twin === undefined || twin === key) {
				anchors.set(field + ":" + anchor, key);
				continue;
			}
			if (ledgerReaches(entries, twin, key) || ledgerReaches(entries, key, twin)) continue;
			pairs.set(twin < key ? twin + "\n" + key : key + "\n" + twin, [twin, key]);
		}
	}
	for (const [a, b] of pairs.values()) {
		foldWarn(
			"machloket: two stored records share one credential anchor with no ledger entry; named, not folded",
			a,
			b,
		);
	}
}
/** A refused perminfo value at least this long (serialised) is dropped when the account saves
 * without it; shorter ones stay in memory. The boot path's structural writes are tens of
 * characters; the favourites blob, the unbounded writer, runs to many kilobytes. */
const PROXY_SAVE_DROP_CHARS = 4096;
/** A value that can't be serialised (a BigInt, a cycle, a function) can't be stored either:
 * it counts as too large. */
function serialisedLength(value: unknown): number {
	try {
		return JSON.stringify(value ?? null)?.length ?? Infinity;
	} catch {
		return Infinity;
	}
}
export function applyAccentColors(primary: string, secondary: string): void {
	document.documentElement.style.setProperty("--accent-color", primary);
	document.documentElement.style.setProperty("--accent-secondary", secondary);
}

// Runs at module load on every page. It writes only when a default was missing, and a refused
// write (a full store) is logged, not thrown: a throw here stops the app booting.
// Deliberate exception to saveAccounts as the one userinfos writer (alongside
// userPreferences.ts's one-time legacy `userinfos.preferences.volume` cleanup and
// Specialuser.saveFieldsQuietly's partial-fields fallback): it fills in defaults on the stored
// list itself, and a refusal must not put a defaults-only list in the overlay.
export function setDefaults() {
	const perfs = getPreferencesSync();
	applyAccentColors(perfs.accentColor, perfs.secondaryAccentColor);
	const stored = localStorage.getItem("userinfos");
	let parsed; // stays JSON.parse's any, as before
	try {
		parsed = JSON.parse(stored as string);
	} catch (error) {
		// It holds the signed-in accounts: leave it as found instead of replacing it.
		console.warn("userinfos store is malformed, leaving it as found", error);
		return;
	}
	// Anything but an object (none stored, or a stray `false`) starts over from the defaults.
	const userinfos =
		parsed !== null && typeof parsed === "object"
			? parsed
			: {
					currentuser: null,
					users: {},
					preferences: {
						notifications: false,
						notisound: "three",
					},
				};
	if (userinfos.users === undefined) {
		userinfos.users = {};
	}
	if (userinfos.accent_color === undefined) {
		userinfos.accent_color = "#3096f7";
	}
	if (userinfos.preferences === undefined) {
		userinfos.preferences = {
			notifications: false,
			notisound: "three",
		};
	}
	if (userinfos.preferences && userinfos.preferences.notisound === undefined) {
		userinfos.preferences.notisound = "three";
	}
	const next = JSON.stringify(userinfos);
	if (next !== stored) trySetItem("userinfos", next);
}
setDefaults();
const liveSpecialUsers = new Set<WeakRef<Specialuser>>();
const liveSpecialUserRegistry = new FinalizationRegistry<WeakRef<Specialuser>>((ref) => {
	liveSpecialUsers.delete(ref);
});
/** Every live Specialuser, once each, pruning dead refs as it goes. The dedupe is by OBJECT
 * IDENTITY, and it is defensive: construction is the only registration site today (one ref
 * per instance), so it is a no-op on the current build — but if a second registration path
 * ever appears, per-identity dedupe keeps a per-uid body from running twice on one instance
 * while two DISTINCT instances sharing a uid (getBulkUsers twins) are never collapsed, which
 * is what the reach-every-instance loops (adoptCookieSession, invalidateAccount) rely on. */
function* liveInstances(): Generator<Specialuser> {
	const seen = new Set<Specialuser>();
	for (const ref of liveSpecialUsers) {
		const inst = ref.deref();
		if (!inst) {
			liveSpecialUsers.delete(ref);
			continue;
		}
		if (seen.has(inst)) continue;
		seen.add(inst);
		yield inst;
	}
}
/** Live instances whose account has already ended (design doc D8 item 5): by the outcome below,
 * or by this tab's own remove(), whose logout already ran. Per instance, so the outcome runs once
 * per instance however many triggers (a storage event, a refused save) reach it. */
const endedInstances = new WeakSet<Specialuser>();
/** The ended-elsewhere outcome (design doc D8 item 5, the owner's "end it everywhere"): another
 * tab logged `inst`'s account out. Every live instance sharing its store key (`storeKeyUid ?? uid`)
 * that is also ended in `info`, not yet ended, is logged out in
 * memory (a raw write: the store holds nothing to save it to), each header token among them gets
 * one best-effort logout (the server session the token names would otherwise outlive the removal;
 * a cookie account sends none, since the browser's cookie may already belong to a newer login),
 * and the page routes to /login when it runs that account. Everything the requests need is read
 * before the first await, the route's claim included: a switch, a fresh login or a move onto the
 * key mid-flight changes nothing about what ends, and cancels the route (that session did not
 * end). */
function endAccountEndedElsewhere(
	inst: Specialuser,
	info: NonNullable<ReturnType<typeof readStoredAccounts>>,
): void {
	// Its triggers sit inside save and storage-event paths that must not throw for it: a fault
	// here is logged, never surfaced as an unhandled rejection.
	runEndedOutcome(inst, info).catch((error: unknown) => {
		console.error("machloket: ending a logged-out account failed:", error);
	});
}
async function runEndedOutcome(
	inst: Specialuser,
	info: NonNullable<ReturnType<typeof readStoredAccounts>>,
): Promise<void> {
	if (endedInstances.has(inst)) return;
	// One account across a refused re-key window lives at its store key (`storeKeyUid ?? uid`):
	// an instance in the window (uid at the new key, storeKeyUid at the old) and a twin still
	// at the old key share that store key, while an unlanded uid never pulls in another account
	// at that key. Re-checking `instanceEndedElsewhere` on `other` ensures a live instance
	// (e.g. a window whose new key is already present) is never dragged into an ended outcome.
	const storeKey = (user: Specialuser) => user.storeKeyUid ?? user.uid;
	const targetKey = storeKey(inst);
	const group = [inst];
	for (const other of liveInstances()) {
		if (other === inst || endedInstances.has(other)) continue;
		if (
			storeKey(other) === targetKey &&
			instanceEndedElsewhere(info, other.uid, other.storeKeyUid)
		) {
			group.push(other);
		}
	}
	const logouts = new Map<string, string>();
	for (const member of group) {
		endedInstances.add(member);
		const wasRemoved = member.removed;
		member.removed = true;
		if (!wasRemoved) {
			try {
				member.endSession?.();
			} catch (error) {
				console.error(error);
			}
		}
		member.json.loggedin = false;
		const token = member.json.token;
		if (member.authMode === "cookie" || typeof token !== "string" || logouts.has(token)) continue;
		logouts.set(token, trimTrailingSlashes(member.serverurls.api) + "/auth/logout");
	}
	// Claimed before the await, for every ended member: whichever instance this page runs.
	const tickets = group.map((member) => claimEndedAccountRoute(member.uid, member));
	await Promise.all(
		[...logouts].map(([token, url]) =>
			apiFetch(url, {method: "POST", headers: {Authorization: token}, timeoutMs: 3000}).catch(
				() => {},
			),
		),
	);
	for (const ticket of tickets) routeEndedAccountToLogin(ticket);
}
/** Whether `user`'s account was logged out in another tab since this page read it (D8): its
 * record is gone from the store at every key it holds, and a tombstone marks one of them. The
 * account switcher and the invite page check it before acting as the account. */
export function accountEndedElsewhere(user: Specialuser): boolean {
	const info = readStoredAccounts();
	return info !== null && instanceEndedElsewhere(info, user.uid, user.storeKeyUid);
}
/** Whether a stored account is still usable on standalone landing pages (invite, template, OAuth2):
 * not logged out and not tombstoned by another tab. */
export function isUsableAccount(user: Specialuser): boolean {
	return user.loggedin !== false && !accountEndedElsewhere(user);
}
/** Runs the ended-elsewhere outcome immediately for `user` when a fresh store read confirms it
 * ended elsewhere (D8): flips in-memory `loggedin = false`, marks it ended so later refused
 * saves are no-ops, and sends its bounded header logout while leaving another active session
 * untouched. */
export function endAccountEndedElsewhereNow(user: Specialuser): void {
	const info = readStoredAccounts();
	if (info !== null && instanceEndedElsewhere(info, user.uid, user.storeKeyUid)) {
		endAccountEndedElsewhere(user, info);
	}
}
/** The D3 mover's own memory of a landed move (design doc D3), keyed by the old uid: it is
 * what authorizes the heal when a stale interleave erases both the re-keyed record and its
 * ledger entry. The anchor is the moved record's own at move time (D1 hygiene: a token only
 * when the record had no id); a refused adoption arms nothing — the raw store still holds the
 * old-key record, so there is nothing to heal. */
interface InMemoryMove {
	to: string;
	anchor: {id?: string; token: string | null};
	instance: WeakRef<Specialuser>;
	/** When the adoption armed this move (Date.now() at the arm site). The deliberate-return
	 * gate's discriminator: a move-back's own ledger entry postdates the arm it reverses; a
	 * stale tab's restored copy of an OLD entry predates it (review 5, finding 2). */
	armedAt: number;
}
const inMemoryMoves = new Map<string, InMemoryMove>();
/** Clears the D3 mover memory (test reset), so one test's landed move cannot heal inside the
 * next test's interleave fixture. */
export function resetInMemoryMovesForTests(): void {
	inMemoryMoves.clear();
}
/** The instance-URL normalization every record goes through, at construction and again when a
 * recovery adopts moved URLs: the api pinned to `/v9`, trailing slashes off the rest. Mutates
 * and returns the same object, so a record's extra fields (`authCookie`, `value`) survive. */
function normaliseInstanceUrls(urls: InstanceUrls): InstanceUrls {
	// All four parse first, assign after: a garbage URL (discovery passing one through) throws
	// before any field is written, so the object is never left half-normalised.
	const api = new URL(urls.api).toString().replace(/\/(v\d+\/?)?$/, "") + "/v9";
	const cdn = new URL(urls.cdn).toString().replace(/\/$/, "");
	const gateway = new URL(urls.gateway).toString().replace(/\/$/, "");
	const wellknown = new URL(urls.wellknown).toString().replace(/\/$/, "");
	urls.api = api;
	urls.cdn = cdn;
	urls.gateway = gateway;
	urls.wellknown = wellknown;
	return urls;
}
/** Followers of an identity move (adoptMovedInstanceUrls): every piece of module state that
 * captured the account's uid re-keys itself when the account's identity moves, in BOTH outcomes
 * (the store write landed or was refused — memory always follows). */
const identityMovedHooks = new Set<(oldUid: string, newUid: string) => void>();
/** Registers an identity-move follower; returns its own unregistration. */
export function onIdentityMoved(fn: (oldUid: string, newUid: string) => void): () => void {
	identityMovedHooks.add(fn);
	return () => identityMovedHooks.delete(fn);
}
/** Fires every registered follower inside one contained-throw loop. Shared by adoption and
 * the D5 fold sweep: a follower must never break the move past the identity move itself —
 * memory-side state has followed, and the store write after it still needs to run. */
function fireIdentityMovedHooks(oldUid: string, newUid: string): void {
	for (const hook of identityMovedHooks) {
		try {
			hook(oldUid, newUid);
		} catch (error) {
			console.error("machloket: identity-move follower failed:", error);
		}
	}
}
type ServerUrlsListener = {serverUrlsChanged(user: Specialuser): void};
/** Told when a live Specialuser replaces its `serverurls` object (adoptMovedInstanceUrls or
 * moveIdentityInMemory — including the dev-settings well-known clear): each live Localuser
 * refreshes `this.info` and `this.serverurls` in place so nothing stays stale until reload. */
const serverUrlsListeners = new Set<WeakRef<ServerUrlsListener>>();
export function onServerUrlsChanged(listener: ServerUrlsListener): void {
	serverUrlsListeners.add(new WeakRef(listener));
}
function announceServerUrlsChanged(user: Specialuser): void {
	for (const ref of serverUrlsListeners) {
		const listener = ref.deref();
		if (!listener) {
			serverUrlsListeners.delete(ref);
			continue;
		}
		try {
			listener.serverUrlsChanged(user);
		} catch (error) {
			console.error("machloket: serverurls-changed listener failed:", error);
		}
	}
}
/** Landed writes move this tab's session pick when it names one of `fromKeys`; on refusal the
 * stale pick is what still finds the old-key record at reload, so refusals never do — with
 * one exception, judged benign: the D5 fold moves the pick (and the drafts) BEFORE its
 * possibly-refused store write. The refusal overlay then holds the folded blob, so the
 * tab's own reads see converged keys either way, and a reload re-folds in memory. */
function followSessionPick(fromKeys: string[], toKey: string): void {
	try {
		const pick = sessionStorage.getItem("currentuser");
		if (pick !== null && fromKeys.includes(pick)) {
			sessionStorage.setItem("currentuser", toKey);
		}
	} catch {
		// Where storage is blocked, reaching sessionStorage throws.
	}
}
/** Renames `info.users[oldUid]` to `newUid` (the value is the same live Specialuser — only the
 * key is stale) and follows a `currentuser` naming the old key. A record already at `newUid` is
 * the stale duplicate: the moved record wins, as in adoption. Two tolerances: an absent
 * snapshot no-ops (defensive — the hook registration sits after the Localuser class body, so
 * the boot fold, which runs inside the class's static init, has no snapshot hook to fire);
 * and a value whose own uid doesn't name the new key no-ops — that premise is adoption's,
 * not a fold's: a mid-session fold fires this hook under a live instance that hasn't
 * adopted yet, and moving it would strand the snapshot at key N with a uid-O value. The
 * instance's own D2 adoption re-fires the hook once it moves. */
export function rekeyUsersSnapshot(
	info: {currentuser?: string | null; users: Record<string, any>} | undefined | null,
	oldUid: string,
	newUid: string,
): void {
	if (!info) return;
	const user = info.users[oldUid];
	if (user === undefined) return;
	// The instance itself must have moved (adoption moves memory first): otherwise the
	// snapshot would hold key N with a value whose uid is still O — the key/contents
	// divergence the fold exists to prevent, mirrored in memory.
	if (typeof user.uid === "string" && user.uid !== newUid) return;
	delete info.users[oldUid];
	info.users[newUid] = user;
	if (info.currentuser === oldUid) info.currentuser = newUid;
}

export class Specialuser {
	email: string;
	/** A header account's token; a cookie account has none. */
	token?: string;
	json;
	/** The account's instance URLs: its stored record's, read live, so a reconnect recovery that
	 * stores moved URLs (Localuser's errorBackoff) moves the account with it — apiFetch's
	 * credential guard and the 401 probe compare against these. */
	get serverurls(): InstanceUrls {
		return this.json.serverurls;
	}
	set serverurls(urls: InstanceUrls) {
		this.json.serverurls = urls;
	}
	/** The wellknown the account's uid is keyed on: construction takes it from the record, and a
	 * bad-domain recovery that adopts moved URLs moves it (adoptMovedInstanceUrls), so the uid
	 * tracks the record's wellknown. */
	private uidWellknown: string;
	/** Set while a re-key's store write is refused: the raw store's record for this account
	 * still sits at the old uid, so store fallbacks (saveFieldsQuietly, remove) reach it there.
	 * A landed write through this account clears it; a bulk save by another writer (the account
	 * switcher) doesn't, so saveFieldsQuietly heals a window that closed underneath it.
	 * (Not `private`: the module-scope D3 entry pass reads it — TS private is class-only.
	 * Still internal to this module by convention, like the D3 methods above.) */
	storeKeyUid: string | undefined;
	constructor(json: any) {
		if (json instanceof Specialuser) {
			console.error("specialuser can't construct from another specialuser");
		}
		if (!json.serverurls) throw new Error("nope");
		this.json = json;
		normaliseInstanceUrls(this.serverurls);
		this.uidWellknown = this.serverurls.wellknown;
		this.email = json.email;
		this.token = json.token;
		this.json.loggedin ??= true;
		this.json.localuserStore ??= {};
		const ref = new WeakRef(this);
		liveSpecialUsers.add(ref);
		liveSpecialUserRegistry.register(this, ref);
		if (!this.serverurls || !this.email || (!this.token && this.authMode !== "cookie")) {
			console.error("There are fundamentally missing pieces of info missing from this user");
		}
	}
	get authMode(): "cookie" | undefined {
		return this.json.auth_mode === "cookie" ? "cookie" : undefined;
	}
	set loggedin(e: boolean | undefined) {
		this.json.loggedin = e;
		this.tryUpdateLocal();
	}
	get loggedin(): boolean | undefined {
		return this.json.loggedin;
	}
	async logout() {
		let ended = false;
		for (let i = 0; i < 3; i++) {
			try {
				const res = await apiFetch(this.serverurls.api + "/auth/logout", {
					method: "POST",
					headers: buildAccountHeaders(this, {json: false}),
				});
				// A 401 means the session was already dead: logged out all the same.
				ended = res.ok || res.status === 401;
				if (ended) break;
			} catch {}
			if (i == 2) {
				// goAbove: the account switcher sits at z-index 111; at .background's default 102
				// this dialog opens underneath it.
				const d = new Dialog("", {goAbove: true});
				if (
					await new Promise<boolean>((res) => {
						const buttons = d.options.addOptions(I18n.logout.error.title(), {
							ltr: true,
						});
						buttons.addText(I18n.logout.error.desc());
						buttons.addButtonInput("", I18n.logout.error.cont(), () => {
							res(false);
							d.hide();
						});
						buttons.addButtonInput("", I18n.logout.error.cancel(), () => {
							res(true);
							d.hide();
						});
						// Closed with Escape or a click beside it: the same as Cancel.
						d.onhide = () => res(true);
						d.show();
						// Stop at the dialog's background so Contextmenu's closeIfOutside
						// doesn't take clicks or scrolling here for outside the switcher.
						const bg = d.background.deref();
						bg?.addEventListener("click", (e) => e.stopPropagation());
						bg?.addEventListener("wheel", (e) => e.stopPropagation(), {passive: true});
						bg?.addEventListener("touchmove", (e) => e.stopPropagation(), {passive: true});
					})
				)
					return false;
			}
		}
		// Removed with its session still live: the cookie stays in the browser, so the next start
		// retries its logout. A header account's token goes with its record; a cookie retry would
		// end some other account's session, not this one's.
		await this.remove(!ended && this.authMode === "cookie" ? this.serverurls.api : undefined);
		return true;
	}
	/** Set once the account is removed from this device: nothing saves it back. */
	removed = false;
	/** Ends this page's session of the account, when it has one (the Localuser sets it). */
	endSession?: () => void;
	/** Removes this account from this device: its session here, its stored account and drafts,
	 * and the attachments cached on this device (they aren't kept per account, so all go).
	 * `orphanedCookieApi`, for a cookie account whose session outlived it, records the pending
	 * logout in the same write: no state in between holds both the live account and the entry
	 * (another tab's retry would drop it).
	 * Intentionally does NOT gate on `login_gen` (PR #316(7)): `remove()` is only called from
	 * explicit user actions (switcher logout, account deletion — never automatic background 401
	 * invalidation, which gates on `holdsCredential`), and blocking an explicit logout would
	 * leave the button broken and strand a cookie session already revoked by `logout()`. */
	async remove(orphanedCookieApi?: string) {
		this.removed = true;
		try {
			this.endSession?.();
		} catch (error) {
			// The account still leaves the store: a session that failed to end can't keep it.
			console.error(error);
		}
		forgetDrafts(this.uid);
		if (this.storeKeyUid !== undefined && this.storeKeyUid !== this.uid) {
			forgetDrafts(this.storeKeyUid);
		}
		this.forgetStored(orphanedCookieApi);
		await forgetCachedFiles();
	}
	private forgetStored(orphanedCookieApi?: string) {
		// The refused window of a re-key: the raw store's record sits at the old key while this
		// account's uid already moved — the pick may name either.
		const key = this.storeKeyUid ?? this.uid;
		if (
			sessionStorage.getItem("currentuser") === this.uid ||
			(this.storeKeyUid !== undefined && sessionStorage.getItem("currentuser") === this.storeKeyUid)
		) {
			sessionStorage.removeItem("currentuser");
		}
		const info = readStoredAccounts();
		if (!info) {
			if (orphanedCookieApi !== undefined) {
				console.warn(
					"userinfos store is unreadable: the pending logout for",
					orphanedCookieApi,
					"can't be recorded; its cookie stays until a login or logout on that host",
				);
			}
			return;
		}
		const entries = readRekeys(info);
		// The refusal overlay holds the same record re-keyed: the account leaves both keys,
		// whichever the map in hand carries.
		const removedKeys = key !== this.uid ? [key, this.uid] : [key];
		// D8 forward resolution (a logout ends the account in every tab): a stale-keyed
		// remover whose key moved also removes the record it moved to — otherwise the logout
		// ends the account only at the key this tab still holds, and every tab at the new key
		// stays live. Read before any deletion.
		let forward: ReturnType<Specialuser["forwardRemovalTarget"]>;
		for (const own of [...removedKeys]) {
			forward ??= this.forwardRemovalTarget(info, entries, own, removedKeys);
		}
		// The hops the walk passed through are absent keys of this account: they leave the
		// ledger and get tombstoned with the rest.
		if (forward !== undefined) removedKeys.push(...forward.via, forward.to);
		const removedRecords = new Map(removedKeys.map((k) => [k, info.users[k]] as const));
		for (const removed of removedKeys) delete info.users[removed];
		if (forward !== undefined) {
			forgetDrafts(forward.to);
			this.endForwardRecordSession(info, forward.record);
		}
		// D8 backward resolution: an absent old key that moved here gets the tombstone too, or
		// a stale tab still at it reads users, rekeys and removals all absent there and re-adds
		// the account this remove just ended. Not an occupied one: that is a live landing an
		// older entry never pruned. Not one whose entry proves another account.
		// Run to a fixed point: a chain A → B → C whose middle key the fold already emptied
		// reaches A only through B, and a head tab left at A untombstoned would converge
		// through A → B and land the account again.
		const tombstoned = [...removedKeys];
		// Carry each removed key's stored record backward through absent intermediate hops so a
		// chain A → B → C checks A → B against C's record anchor rather than falling back to a
		// pre-READY remover's id-less `this.json`.
		const anchorFor = new Map<string, any>(removedRecords);
		for (let grew = true; grew;) {
			grew = false;
			for (const [from, entry] of Object.entries(entries)) {
				if (tombstoned.includes(from) || !tombstoned.includes(entry.to)) continue;
				if (info.users[from] !== undefined) continue;
				const at = anchorFor.get(entry.to);
				const anchor = isStoredRecord(at) ? at : this.json;
				if (rekeyPositiveIdMismatch(entry, anchor)) continue;
				tombstoned.push(from);
				anchorFor.set(from, anchor);
				grew = true;
			}
		}
		addTombstones(info, tombstoned, Date.now());
		// This tab ended these sessions itself: the remover's own (its logout ran), and any live
		// instance at an ended key holding a token this removal already logged out (its own, or
		// the forward record's). A later refused save of theirs must not send a second logout
		// (D8 item 5). An instance at an ended key holding another token is left to the outcome:
		// its session may still be live, and the outcome's logout is what ends it.
		// A cookie session has no token to match: when this removal ended a cookie session, a
		// cookie instance at an ended key is that session too (the outcome sends a cookie account
		// no logout, so only its route would run, and this tab's own logout owns the navigation).
		const endedTokens = new Set<string>(
			[this.json.token, forward?.record.token].filter((t): t is string => typeof t === "string"),
		);
		const endedCookie = this.authMode === "cookie" || forward?.record.auth_mode === "cookie";
		for (const inst of liveInstances()) {
			// Match by authoritative store key (`storeKeyUid ?? uid`), never an unlanded
			// refused-window `uid` that belongs to another account (`inst === this` covers `this`,
			// and `tombstoned` holds `this.storeKeyUid` for any twin in the same window).
			const atEndedKey = tombstoned.includes(inst.storeKeyUid ?? inst.uid);
			const sameSession =
				(typeof inst.json.token === "string" && endedTokens.has(inst.json.token)) ||
				(endedCookie && inst.authMode === "cookie");
			if (inst === this || (atEndedKey && sameSession)) {
				endedInstances.add(inst);
			}
		}
		// A deliberately logged-out account must not be laundered back onto its moved-to key by
		// a later fold, and its token must not linger in the ledger (TASK-195 design D1) — at
		// every key it was ended at, the tombstoned chain hops included.
		const pruned = pruneRekeysFor(entries, tombstoned);
		// A pruning remove writes the readRekeys-filtered map (raw invalid entries vanish
		// with it — no loss, they were never readable to begin with). A nothing-pruned
		// remove leaves the ledger as read, junk included — the write below exists for the
		// record deletion, and rewriting an untouched ledger would be a normalisation this
		// caller never earned; the fold normalises because it only writes when IT changed
		// something.
		if (pruned !== entries) info.rekeys = pruned;
		// The same D1 rationale disarms the mover memory (council review, slice 3): this tab
		// never receives its own remove write as a storage event, so the both-absent spend
		// never runs here — and a stale tab's later re-add of the old key would otherwise
		// present the full interleave signature and heal the logout back onto the moved-to
		// key. `move.to` is the load-bearing arm for the common logout-after-adoption (the
		// map key is the old uid; `key`/this.uid is the new one).
		for (const [armedKey, move] of inMemoryMoves) {
			if (tombstoned.includes(armedKey) || tombstoned.includes(move.to)) {
				inMemoryMoves.delete(armedKey);
			}
		}
		if (forward !== undefined && sessionStorage.getItem("currentuser") === forward.to) {
			sessionStorage.removeItem("currentuser");
		}
		if (orphanedCookieApi !== undefined) addPendingLogout(info, orphanedCookieApi);
		if (typeof info.currentuser === "string" && removedKeys.includes(info.currentuser)) {
			// `users` is keyed by uid, not an array. The pointer re-derivation takes the first
			// remaining record that CONSTRUCTS: a truthy object without a serverurls object is
			// the junk shape, not an account to point at (TASK-212), and neither is a null —
			// and a record the constructor still rejects is skipped, not a stop, so the real
			// account behind it gets the pointer instead of leaving it unset.
			let derived: string | null = null;
			for (const record of Object.values(info.users)) {
				// A record without a usable serverurls object is the junk shape: skip it and
				// keep looking (the guard is also the fast path past a construction throw).
				if (!hasServerurlsObject(record)) continue;
				try {
					derived = new Specialuser(record).uid;
					break;
				} catch {
					// That record's shape defeated even the constructor: keep looking.
				}
			}
			info.currentuser = derived;
		}
		saveAccounts(serialiseForStore(info));
		for (const removed of removedKeys) forgetQuarantined(removed);
	}
	/** D8 forward resolution's target: the record this remover's key moved to, walking the
	 * ledger from `key` through absent keys (a chain whose middle key the fold emptied) while
	 * every hop's entry anchors to this account, to a stored record carrying this account's
	 * email. `via` lists the absent keys passed. `undefined` otherwise: an anchor mismatch is
	 * another account's move, a junk record or another email holds nothing of this account's
	 * to end, and a cycle or a walk back into the remover's own keys ends nowhere. */
	private forwardRemovalTarget(
		info: {users: Record<string, unknown>},
		entries: Rekeys,
		key: string,
		removedKeys: string[],
	): {to: string; record: Record<string, any>; via: string[]} | undefined {
		const via: string[] = [];
		const seen = new Set(removedKeys);
		for (let entry = entries[key]; entry !== undefined; entry = entries[entry.to]) {
			if (seen.has(entry.to)) return undefined;
			if (!rekeyAnchorMatches(entry, this.json)) return undefined;
			const record = info.users[entry.to];
			if (record === undefined) {
				seen.add(entry.to);
				via.push(entry.to);
				continue;
			}
			if (!isStoredRecord(record) || record.email !== this.email) return undefined;
			return {to: entry.to, record, via};
		}
		return undefined;
	}
	/** The forward-removed record's session, which this remover's own logout never reached: a
	 * logged-in cookie account's cookie goes to `pendingLogouts` (unless this remover is a
	 * cookie account in the same slot, whose own logout or orphan entry already owns it — the
	 * slot holds one cookie); a header record holding another token gets one best-effort
	 * logout of its own, or the server session it names outlives the removal. The
	 * request is fire-and-forget: `remove()` is synchronous, and a failure leaves only the
	 * token's natural expiry, the same as a failed logout today. */
	private endForwardRecordSession(
		info: {pendingLogouts?: Record<string, PendingLogoutEntry>},
		record: any,
	) {
		const api = record?.serverurls?.api;
		if (typeof api !== "string" || !URL.canParse(api)) return;
		if (record.auth_mode === "cookie") {
			const covered =
				this.authMode === "cookie" && cookieSlot(this.serverurls.api) === cookieSlot(api);
			if (!covered) recordDroppedCookieRecord(info, record);
			return;
		}
		if (typeof record.token !== "string" || record.token === this.json.token) return;
		apiFetch(trimTrailingSlashes(api) + "/auth/logout", {
			method: "POST",
			headers: {Authorization: record.token},
		}).catch(() => {});
	}
	set pfpsrc(e) {
		this.json.pfpsrc = e;
		this.tryUpdateLocal();
	}
	get pfpsrc() {
		return this.json.pfpsrc;
	}
	set username(e) {
		this.json.username = e;
		this.tryUpdateLocal();
	}
	get username() {
		return this.json.username;
	}
	set localuserStore(e) {
		this.json.localuserStore = e;
		this.tryUpdateLocal();
	}
	proxySave(e: Object) {
		// Array.prototype.push sets `proxy[idx] = val` and then synchronously follows up with
		// `proxy.length = newLen`. When the element set is rolled back and `target.length`
		// restored, skip that follow-up length write so rolling back a refused single-arg push
		// leaves no sparse trailing hole (TASK-66). Cleared in a microtask so a direct
		// `arr[n] = big` rollback cannot swallow a later unrelated `arr.length = n + 1` write
		// (PR #316(2)). Multi-arg `push(big, small)` and shifting ops like `unshift(big)` are
		// outside this single-element rollback.
		let rolledBackArrayLength: number | undefined;
		let rolledBackArrayToken = 0;
		return new Proxy(e, {
			set: (target, p, newValue, receiver) => {
				if (typeof p === "string" && !assignableKey(target, p)) return true;
				if (
					Array.isArray(target) &&
					p === "length" &&
					rolledBackArrayLength !== undefined &&
					newValue === rolledBackArrayLength
				) {
					rolledBackArrayLength = undefined;
					rolledBackArrayToken++;
					return true;
				}
				rolledBackArrayLength = undefined;
				rolledBackArrayToken++;
				const had = Object.hasOwn(target, p);
				const previous = Reflect.get(target, p, receiver) as unknown;
				const prevLength = Array.isArray(target) ? target.length : -1;
				const bool = Reflect.set(target, p, newValue, receiver);
				if (this.tryUpdateLocalStatus() !== "refused") return bool;
				// Refused. Boot writes here (a guild's `perminfo ??= {channels: {}}`, the focused
				// channel): rolling one of those back hands the next read an undefined, so a small
				// value stays for this session; the store is full or at its edge, and the next
				// save fails with or without it. A large value that the store takes the account
				// without is what doesn't fit: drop it, or it sinks every later save.
				if (serialisedLength(newValue) < PROXY_SAVE_DROP_CHARS) return bool;
				// Snapshot the overlay before probing rollback so double-refusal restores it
				// without a third serialise/setItem pass (TASK-66).
				const savedOverlay = peekAccountOverlay();
				if (had) Reflect.set(target, p, previous, receiver);
				else {
					Reflect.deleteProperty(target, p);
					if (prevLength >= 0 && (target as unknown[]).length > prevLength) {
						const token = ++rolledBackArrayToken;
						rolledBackArrayLength = (target as unknown[]).length;
						(target as unknown[]).length = prevLength;
						queueMicrotask(() => {
							if (rolledBackArrayToken === token) rolledBackArrayLength = undefined;
						});
					}
				}
				if (this.updateLocalQuietly()) return bool;
				// The store refuses even the account without it (full): keep it for this session
				// and restore the overlay (and any pending hand-off) to hold what memory holds.
				rolledBackArrayLength = undefined;
				rolledBackArrayToken++;
				Reflect.set(target, p, newValue, receiver);
				restoreAccountOverlay(savedOverlay);
				return bool;
			},
			get: (target, p, receiver) => {
				if (p === "__proto__" && !Object.hasOwn(target, p)) return undefined;
				const value = Reflect.get(target, p, receiver) as unknown;
				if (Object.hasOwn(target, p) && value instanceof Object) {
					return this.proxySave(value);
				}
				return value;
			},
		});
	}
	get localuserStore() {
		type jsonParse = {
			[key: string | number]: any;
		};
		return this.proxySave(this.json.localuserStore) as {
			[key: string | number]: jsonParse;
		};
	}
	/** The account's saved status as last seen, so the next connect announces it. */
	set status(e: string | undefined) {
		this.json.status = e;
		this.tryUpdateLocal();
	}
	get status(): string | undefined {
		return this.json.status;
	}
	set id(e) {
		this.json.id = e;
		this.tryUpdateLocal();
	}
	get id() {
		return this.json.id;
	}
	get uid() {
		return this.email + this.uidWellknown;
	}
	toJSON() {
		return this.json;
	}
	/** The D2 guard, against the freshly read store: when a ledger entry names this account's
	 * key as moved and its anchor (id, or the token fallback for a pre-READY entry) matches
	 * this instance, the save becomes the full adoption — memory, hooks, one atomic store
	 * write — landing this instance's own payload at the moved-to key. Returns whether the
	 * save was handled (the caller writes nothing); on every other evidence state it warns at
	 * most and returns false, leaving today's unconditional write in place. */
	private convergeByRekeyLedger(info: {users: Record<string, any>; rekeys?: unknown}): boolean {
		// A dead payload never converges: the 401 path's loggedin:false record (invalidateAccount's
		// flip and every save a flipped instance makes afterwards) is not a live save in flight —
		// converging it would land the poison over the mover's healthy record at the moved-to key.
		// (The extracted entry path re-checks this for its other caller, the switch seam.)
		if (this.json.loggedin === false) return false;
		const entry = peekRekey(info, this.uid);
		if (entry !== undefined && rekeyAnchorMatches(entry, this.json)) {
			return this.adoptThroughLedgerEntry(info, entry);
		}
		// Only a usable record takes the present-key branch: a null (or non-object) record at
		// the own key is the corrupt-store shape the fold skips (F1) — no id to compare —
		// so the D5 scan below classifies the evidence instead of throwing here.
		const ownStored = info.users[this.uid] as {id?: unknown} | null | undefined;
		if (isStoredRecord(ownStored)) {
			if (
				typeof this.json.id === "string" &&
				typeof ownStored.id === "string" &&
				this.json.id !== ownStored.id
			) {
				// Visibility, not refusal: token rotation needs unconditional present-key writes.
				console.warn(
					"machloket: account save over a stored record with a different id",
					this.json.id,
					ownStored.id,
				);
			}
			return false;
		}
		for (const [otherUid, record] of Object.entries(info.users)) {
			// This account's own record inside a refused re-key window is not "another record".
			if (otherUid === this.storeKeyUid) continue;
			// The corrupt-store shape the fold skips (F1): a null or non-object record holds no
			// credential, so it is not an ambiguity evidence state — and reading into one
			// would throw.
			if (!isStoredRecord(record)) continue;
			const other = record as {id?: unknown; token?: unknown};
			const sameId = typeof this.json.id === "string" && other.id === this.json.id;
			// The live json token, like the anchor check above (this.token goes stale when
			// json.token is mutated in place).
			const jsonToken = this.json.token;
			const sameToken =
				typeof jsonToken === "string" &&
				typeof other.token === "string" &&
				jsonToken === other.token;
			if (sameId || sameToken) {
				// Ambiguous evidence (design D5's rule — an anchor match without a ledger entry
				// is never adopted): named, not folded; today's re-add stands.
				console.warn(
					"machloket: account key without a usable record while another stored record holds its credential; re-adding at",
					this.uid,
					"credential also held by",
					otherUid,
				);
				break;
			}
		}
		return false;
	}
	/** The D2 guard's entry path, shared with the account-switch seam (design D4): every gate
	 * between an anchor-matched ledger entry and the full adoption — dead payload, derivation,
	 * cookie host, email at the target — then the adoption itself. Returns whether the save was
	 * handled (the caller writes nothing); every decline warns at most and returns false,
	 * leaving the caller's pointer-only path in place. The anchor match is the CALLER's branch
	 * condition: an anchor-mismatched entry must fall to D2's ambiguity scan, not decline here.
	 *
	 * (Not `private`: the module-scope persistAccountSwitch seam calls it, the way the D3 entry
	 * pass calls moveIdentityInMemory.) */
	adoptThroughLedgerEntry(
		info: {users: Record<string, any>; rekeys?: unknown},
		entry: RekeyEntry,
	): boolean {
		// A dead payload never converges: the 401 path's loggedin:false record (invalidateAccount's
		// flip and every save a flipped instance makes afterwards) is not a live save in flight —
		// converging it would land the poison over the mover's healthy record at the moved-to key.
		// (The same gate as the D2 caller's early return above, which guards its no-entry
		// branches; this copy guards the seam, which enters here directly.)
		if (this.json.loggedin === false) return false;
		// The target must be the key the entry's OWN urls derive: a stored entry can be
		// re-normalisation-unstable (normalisation strips one trailing slash at a time) or
		// corrupt, and entry.to alone is not trusted — the structural no-self-loop guarantee
		// is validEntry's (to !== fromUid), so a mismatch here means the write would land at
		// a key neither the same-email check nor entry.to names.
		const derived = this.email + normaliseInstanceUrls({...entry.serverurls}).wellknown;
		if (derived !== entry.to) {
			console.warn(
				"machloket: re-key ledger entry inconsistent with its own URLs; not converging",
				this.uid,
				entry.to,
			);
			return false;
		}
		// A cookie-mode record's cookie lives at its own api host: converging across api
		// hosts would land a record claiming a cookie the new host never set — its next
		// request 401s and the account (the mover included) is logged out. Silent skip,
		// like the dead-payload gate.
		if (
			this.json.auth_mode === "cookie" &&
			cookieSlot(entry.serverurls.api) !== cookieSlot(this.json.serverurls.api)
		) {
			return false;
		}
		// Two independent instances can mint the same id: a record at the target key with
		// another email is not this account's moved record.
		const atTarget = info.users[entry.to] as {email?: unknown} | null | undefined;
		if (atTarget !== undefined && !isStoredRecord(atTarget)) {
			// The D3 entry pass's twin for the same evidence state (its warn text below is that
			// pass's): a null (or non-object) value at the target key is the corrupt-store shape
			// the fold skips without removing (F1) — not a record, so not "another account"
			// either. Decline like the entry pass does; the save falls back to its plain
			// whole-record write at the old key (the switch seam's pointer-only tolerance
			// already covers its own decline).
			console.warn(
				"machloket: re-key ledger names a move onto a key that holds no record; not converging",
				this.uid,
				entry.to,
			);
			return false;
		}
		if (atTarget !== undefined && atTarget.email !== this.email) {
			console.warn(
				"machloket: re-key ledger names a move onto a key held by another account",
				this.email,
				atTarget.email,
			);
			return false;
		}
		if (atTarget !== undefined && isSupersededByNewerLogin(atTarget, this.json)) {
			console.warn(
				"machloket: re-key ledger target holds a newer login; refusing stale convergence",
				this.uid,
				entry.to,
			);
			throw new DOMException(
				"this session was superseded by a newer login; its save is refused",
				SESSION_SUPERSEDED,
			);
		}
		const adopted = this.adoptMovedInstanceUrls({...entry.serverurls}, {ledger: true});
		if (adopted) return true;
		if (this.uid === entry.to) {
			// Adoption moved memory but the store refused it: surface the refusal as the
			// store-refusal DOMException updateLocal's callers already handle, so the
			// saveFieldsQuietly heal converges the fields to the new key.
			throw new DOMException("The re-keyed account save was refused", "QuotaExceededError");
		}
		// Unreachable for a validated entry (validEntry URL-parses all four fields and
		// normalisation re-parses the same strings): kept as adoption's own guard's twin.
		return false;
	}
	/** Saves this account into userinfos. Throws a refused write (a full store), a missing or
	 * unusable userinfos, or an account another tab removed — each as a DOMException; any other
	 * error it throws is a bug. The D2 re-key guard runs on every save except a dead payload's
	 * (loggedin false) and a cookie-mode record whose entry crosses api hosts (the cookie is
	 * host-bound — see convergeByRekeyLedger). */
	updateLocal() {
		// A session or list still holding a removed account would otherwise store it again.
		// Refused through ENDED_ELSEWHERE (D8) so tryUpdateLocal reports false and skips the
		// fields fallback without logging an error.
		if (this.removed) {
			throw new DOMException("this account was logged out; its save is refused", ENDED_ELSEWHERE);
		}
		// Checked before readStoredAccounts() rebases accountOverlayBase: if the overlay took
		// this uid from the store and another tab removed it from the store since, refuse and
		// end the session rather than resurrecting it through the shadowed view.
		if (overlayShadowsRemovedAccount(this.uid)) {
			this.removed = true;
			try {
				this.endSession?.();
			} catch (error) {
				console.error(error);
			}
			throw new DOMException("this account was logged out; its save is refused", ENDED_ELSEWHERE);
		}
		const info = readStoredAccounts();
		// Another tab cleared or corrupted site data mid-session: the store's state, not a bug.
		if (!info) throw new DOMException("userinfos is missing or unusable", "NotFoundError");
		// D8: this account was logged out — every key this instance owns is gone and one is
		// tombstoned. A save now would resurrect it; it writes nothing. Thrown as a DOMException
		// so tryUpdateLocal reports "not saved" through its one refusal path, which skips the
		// fields fallback for this name. A logout in another tab ends the instance here too (the
		// outcome is a no-op when this tab's own remove() ran it).
		if (instanceEndedElsewhere(info, this.uid, this.storeKeyUid)) {
			endAccountEndedElsewhere(this, info);
			throw new DOMException("this account was logged out; its save is refused", ENDED_ELSEWHERE);
		}
		// The write-path convergence guard (TASK-195 design D2): a save whose key a recorded
		// re-key moved converges through the full adoption instead of re-adding the stale key.
		if (this.convergeByRekeyLedger(info)) return;
		// TASK-224: a stale tab from an older login must not overwrite a newer re-login at this
		// uid (or at its refused-window store key). Same-session READY token rotations share
		// `login_gen` and pass through.
		if (
			isSupersededByNewerLogin(info.users[this.uid], this.json) ||
			(this.storeKeyUid !== undefined &&
				this.storeKeyUid !== this.uid &&
				isSupersededByNewerLogin(info.users[this.storeKeyUid], this.json))
		) {
			throw new DOMException(
				"this session was superseded by a newer login; its save is refused",
				SESSION_SUPERSEDED,
			);
		}
		let windowKey: string | undefined;
		if (this.storeKeyUid !== undefined && this.storeKeyUid !== this.uid) {
			// A no-overlay refusal (serialiseForStore threw before writeAccounts) left the raw
			// store at the old key: a landed save must MOVE the record, not duplicate it — and
			// the store's currentuser follows it. The tab's pick follows too, but only once the
			// write LANDS (below): on refusal the stale pick is what still finds the old-key
			// record at reload.
			windowKey = this.storeKeyUid;
			delete info.users[windowKey];
			if (info.currentuser === windowKey) info.currentuser = this.uid;
		}
		const written = this.toJSON();
		// The pre-write record at this key, from the RAW store, past the session overlay, and
		// captured BEFORE the write: a refused move left the overlay already holding the moved
		// record, so the RMW read (overlay-first) would show the moved host on both sides of
		// the compare below — the plain save after a quota-refused move would slip through.
		// What the durable store held before this write is what this write can change.
		let preWrite: {serverurls?: {api?: unknown}} | undefined;
		try {
			preWrite = parseStoredAccounts(localStorage.getItem("userinfos"))?.users[this.uid] as
				| {
						serverurls?: {api?: unknown};
				  }
				| undefined;
		} catch {
			// Where storage is blocked the read throws: treat it as absent (the compare below
			// then fires the follower) rather than failing the save.
		}
		info.users[this.uid] = written;
		// A live landing at this.uid ends any removal recorded there (the D8 invariant) — the
		// window-closing move above included.
		clearTombstones(info, [this.uid]);
		if (!writeAccounts(serialiseForStore(info))) {
			throw new DOMException(
				"userinfos was cleared or corrupted underneath the save",
				"NotFoundError",
			);
		}
		// A landed store write ends any refused re-key window: the record lives at this.uid.
		this.storeKeyUid = undefined;
		if (windowKey !== undefined) {
			followSessionPick([windowKey], this.uid);
			// The window's host-cache follow is subsumed by the general host follower below:
			// the raw store held the record at windowKey, so its pre-write read at this.uid
			// finds nothing and the follower fires.
		}
		// The general host follower (D6): any landed write that changed the record's api host —
		// a plain save after a refused move, or any future plain-save host move — refreshes the
		// host caches without waiting for the next getBulkUsers rebuild. A throw in the compare
		// (an unparseable or absent pre-write api — a first save, or a record whose pre-write
		// home was another key) fires anyway: the follower is add-only, extra marking is safe.
		try {
			if (cookieSlot(preWrite?.serverurls?.api as string) !== cookieSlot(written.serverurls.api)) {
				syncApiHostCachesAfterMove();
			}
		} catch {
			syncApiHostCachesAfterMove();
		}
	}
	/** updateLocal for the saves that run while the app boots (name, avatar, id, status, token,
	 * localuserStore): a refused write (a full store) is logged, and the value still holds in
	 * memory for this session. Thrown, it would abort READY and the app would never boot.
	 * Returns whether the whole account saved; when it didn't, the account's own fields (a
	 * refreshed token above all) still save beside the localuserStore as last stored. */
	tryUpdateLocal(): boolean {
		return this.tryUpdateLocalStatus() === "saved";
	}
	private tryUpdateLocalStatus(): "saved" | "refused" | "ended" {
		try {
			this.updateLocal();
			return "saved";
		} catch (error) {
			if (!isStoreRefusal(error)) throw error;
			// An ended-account refusal is the expected state of a logged-out account, not a
			// fault, and it writes nothing at all: the fields fallback reads the RAW store, which
			// can still hold the record when the removal itself was refused and lives only in
			// this page's overlay.
			if (error.name === ENDED_ELSEWHERE || error.name === SESSION_SUPERSEDED) {
				console.info("machloket:", error.message);
				return "ended";
			}
			console.error(error);
			this.saveFieldsQuietly();
			return "refused";
		}
	}
	/** The localuserStore is what grows (perminfo kept in memory once the store refused it rides
	 * in every later save), so on a near-full store the rest of the account can still fit. It
	 * re-reads userinfos, so other accounts and the store as last saved (by any tab) stay.
	 * It reads and writes localStorage itself, past the session overlay: the refused save just
	 * before it left the whole account there, newer than this partial copy, so the overlay
	 * (and any pending handoff) must stay as it is.
	 * In a re-key's refused window the record sits at its old key (storeKeyUid): the fields
	 * still save there, keeping the STORED record's own serverurls and localuserStore — the
	 * stored (key, wellknown) pair stays consistent, so the next reload re-walks recovery from
	 * that record with the fresh token. Outside the window the record saves whole at this.uid,
	 * moved urls included. */
	private saveFieldsQuietly() {
		try {
			const info = parseStoredAccounts(localStorage.getItem("userinfos"));
			let key = this.storeKeyUid ?? this.uid;
			let saved = info?.users[key] as {serverurls?: unknown; localuserStore?: unknown} | undefined;
			if (!hasServerurlsObject(saved) && key !== this.uid) {
				// No usable record at the window key: either the window closed underneath (the
				// record landed at this.uid) or the corrupt-store shape (F1) sits there — a
				// null or non-object value, or a truthy object without a serverurls object
				// (TASK-211): the fields save would keep its missing serverurls and land a
				// record no boot can construct. There is nothing to keep at that key either
				// way, so the fields heal to this.uid like the window-closed branch: the store
				// keeps what it holds at this.uid, and the pointers frozen at the dead key
				// follow it.
				const healedFrom = key;
				key = this.uid;
				saved = info?.users[key] as {serverurls?: unknown; localuserStore?: unknown} | undefined;
				if (saved !== undefined) {
					this.storeKeyUid = undefined;
					followSessionPick([healedFrom], this.uid);
					// The writer that closed the window landed the re-keyed record at this.uid
					// (D6, the r6 low): its api host may have moved, and the host caches follow
					// the converged store — best-effort, contained like every follower.
					syncApiHostCachesAfterMove();
				}
			}
			if (!info || !saved) return;
			// TASK-224: never overwrite a newer login's token via the partial-fields fallback.
			if (isSupersededByNewerLogin(saved, this.json)) return;
			if (key !== this.uid) {
				info.users[key] = {
					...this.toJSON(),
					serverurls: saved.serverurls,
					localuserStore: saved.localuserStore,
				};
			} else {
				info.users[key] = {...this.toJSON(), localuserStore: saved.localuserStore};
			}
			const serialised = serialiseForStore(info);
			localStorage.setItem("userinfos", serialised);
			notePartialAccountsWrite(serialised);
		} catch (error) {
			if (!isStoreRefusal(error)) throw error;
			console.warn("Account fields (token) could not be saved:", error);
		}
	}
	/** tryUpdateLocal without the log: proxySave's retry after a refusal it already logged. */
	private updateLocalQuietly(): boolean {
		try {
			this.updateLocal();
			return true;
		} catch (error) {
			if (!isStoreRefusal(error)) throw error;
			return false;
		}
	}
	/** Adopts a bad-domain recovery's moved instance URLs as this account's: the URLs are
	 * normalised, and the account's identity — its uid, the stored record's key — moves to the
	 * moved wellknown with one atomic store write that re-keys the record, so no store state
	 * holds a key that disagrees with its record's wellknown (the reload duplicate, TASK-192).
	 * Identity always moves with an accepted recovery, even when the write is refused: the
	 * store then keeps the old-key record (old wellknown) and the next reload re-walks the
	 * recovery ladder from it, while this session runs the moved record — a refused write
	 * leaves the re-keyed map in the overlay; an unreadable store or an unserialisable record
	 * has no overlay, and the session just runs moved while the raw store keeps the old record
	 * — a later landed save (updateLocal) moves that record instead of duplicating it.
	 * Returns whether the write landed (false, with nothing changed, for URLs this client
	 * can't adopt at all). A wellknown that didn't move (a normalization-only recovery, e.g.
	 * the `/v9` fold) is an ordinary account save. The same write records the move in the
	 * re-key ledger (TASK-195 design D1), so stale tabs converge onto the new key; with
	 * `{ledger: true}` (the D2 guard's call) the stale-duplicate warning stays off — a
	 * ledger-driven convergence is a designed one, not a recovery duplicate. */
	adoptMovedInstanceUrls(urls: InstanceUrls, opts?: {ledger?: boolean}): boolean {
		// An instance already ended (by another tab's removal or this tab's own) adopts nothing:
		// a later re-login at its old key must not let it adopt or bump activeAccountGen.
		if (endedInstances.has(this)) return false;
		const oldUid = this.uid;
		let moved: InstanceUrls;
		try {
			moved = normaliseInstanceUrls(urls);
		} catch (error) {
			// Discovery can pass a garbage URL through (getApiUrlsV2 checks only loopbacks):
			// adopting half-parsed URLs would leave the identity moved onto broken URLs, so
			// nothing changes and the recovery ladder keeps retrying.
			console.warn("machloket: recovery resolved URLs this client can't use:", error);
			return false;
		}
		const newUid = this.email + moved.wellknown;
		// D8: an account logged out in another tab adopts nothing. Checked before any identity or
		// URL moves, at the keys this instance owns now (never at newUid: a tombstone there is
		// another session's old removal, which this landing clears below). An unreadable store
		// falls through to the paths below, which already handle it. The instance ends (D8 item 5).
		const before = readStoredAccounts();
		if (before && instanceEndedElsewhere(before, oldUid, this.storeKeyUid)) {
			endAccountEndedElsewhere(this, before);
			return false;
		}
		// TASK-224: a stale session superseded by a newer login at its source or target key must
		// not move identity or overwrite the fresh login.
		if (
			before &&
			(isSupersededByNewerLogin(before.users[oldUid], this.json) ||
				(this.storeKeyUid !== undefined &&
					isSupersededByNewerLogin(before.users[this.storeKeyUid], this.json)) ||
				(newUid !== oldUid && isSupersededByNewerLogin(before.users[newUid], this.json)))
		) {
			console.info("machloket: this session was superseded by a newer login; adoption refused");
			return false;
		}
		const previousUrls = this.json.serverurls;
		this.json.serverurls = moved;
		// The authCookie flag describes a host: the carry fills a vacuum (a same-api-host
		// move whose urls say nothing about the flag — the wellknown-only move a ledger
		// convergence makes), while a fresher answer from the caller wins (discovery passing
		// its verdict in the urls). Across a host change it always drops — the new host's
		// offering is unknown until its own discovery refresh says otherwise.
		if (
			moved.authCookie === undefined &&
			typeof previousUrls.authCookie === "boolean" &&
			cookieSlot(moved.api) === cookieSlot(previousUrls.api)
		) {
			moved.authCookie = previousUrls.authCookie;
		}
		this.uidWellknown = moved.wellknown;
		announceServerUrlsChanged(this);
		if (newUid === oldUid) {
			const landed = this.tryUpdateLocal();
			if (landed) {
				// A same-wellknown adoption (the api/gateway moved behind an unchanged
				// wellknown — the recovery ladder's same-key shape, localuser.ts) moves no
				// identity, but the landed save moved the record's api host: the r6 symptom
				// is exactly present, so the host caches follow (D6). A throw in the slot
				// compare fires anyway — add-only, extra marking is safe.
				try {
					if (cookieSlot(moved.api) !== cookieSlot(previousUrls.api)) {
						syncApiHostCachesAfterMove();
					}
				} catch {
					syncApiHostCachesAfterMove();
				}
			}
			return landed;
		}
		// The identity moved, in both outcomes below: the page's active-account registration
		// follows when it names this account (a recovery on a swapped-out account must not
		// steal the new account's registration), and so does every follower of the move
		// (Localuser's boot snapshot, the channel drafts) — memory-side state must never hold
		// the old key again.
		moveActiveAccount(oldUid, newUid, this);
		fireIdentityMovedHooks(oldUid, newUid);
		try {
			const info = readStoredAccounts();
			if (!info) throw new DOMException("userinfos is missing or unusable", "NotFoundError");
			// A no-overlay refusal (serialiseForStore threw before writeAccounts) can leave the raw
			// store at the WINDOW's key (storeKeyUid), not oldUid: a landed re-key moves that record
			// too, and the pointers frozen at either old key follow.
			const windowKeys =
				this.storeKeyUid !== undefined && this.storeKeyUid !== oldUid ? [this.storeKeyUid] : [];
			for (const key of [oldUid, ...windowKeys]) delete info.users[key];
			// A pre-existing record at newUid is the stale duplicate the bug created: the live
			// session's record replaces it. A DIFFERENT token is what makes it a duplicate
			// (the account's own record from an earlier landed write has the same token) —
			// replacing one is a drop the owner of the dropped token should see.
			// A null (or non-object) value at the target key is the corrupt-store shape the
			// read-time fold skips (F1): no token to compare, no id to race, no cookie to
			// orphan. Normalize it to absent so every guard below reads one shape — the same
			// verdict the gate, the walk and the anchor rule give this shape.
			const replacedRecord: unknown = info.users[newUid];
			const replaced = isStoredRecord(replacedRecord)
				? (replacedRecord as {
						token?: unknown;
						serverurls?: {api?: unknown};
						id?: unknown;
						email?: unknown;
					})
				: undefined;
			if (!opts?.ledger && replaced !== undefined && replaced.token !== this.json.token) {
				console.warn("machloket: recovery replaced a stale duplicate record at", newUid);
			}
			// The replaced record's live cookie, unless this adoption takes over its slot —
			// adduser's rule for a replaced record (TASK-195 design D6, the r1 low): a cookie
			// account on another api host is left with no record, so the next start must end
			// its cookie like any other orphaned one, at its own API base. The recording goes
			// in BEFORE the write so the same write persists it (D1's one-write invariant).
			const replacedApi: unknown = replaced?.serverurls?.api;
			let replacedSlot: string | undefined;
			try {
				if (typeof replacedApi === "string") replacedSlot = cookieSlot(replacedApi);
			} catch {
				// A stored record whose API isn't a URL holds no cookie this client could end.
			}
			// The self-race exemption (owner ruling 12-03): a token taker replacing its OWN
			// account's same-host cookie record is a self-race, not a stranger-orphan —
			// recording it would turn cookieVerdictFor401's self-healing into "dead"
			// (cookieAdoptionIsStale treats ANY pending logout in the slot as stale). The
			// pre-slice behavior for this shape was recovery, and the exemption preserves it.
			// Fail-closed: any unprovable field (a non-string id or email on either side)
			// means the recording stands.
			const selfRace =
				replaced !== undefined &&
				sameAccountProof(replaced, this.json) &&
				replacedSlot === cookieSlot(moved.api);
			const orphans =
				replacedSlot !== undefined &&
				holdsCookieSlot(replaced, replacedSlot) &&
				!(this.authMode === "cookie" && replacedSlot === cookieSlot(moved.api)) &&
				!selfRace;
			if (orphans) addPendingLogout(info, replacedApi as string);
			info.users[newUid] = this.toJSON();
			// A live landing at newUid ends any removal recorded there (the D8 invariant).
			clearTombstones(info, [newUid]);
			if (
				info.currentuser === oldUid ||
				(typeof info.currentuser === "string" && windowKeys.includes(info.currentuser))
			) {
				info.currentuser = newUid;
			}
			// The ledger entry lands in the same write as the re-key itself (D1's invariant);
			// the entry's urls are cloned off `moved` so it can never alias the live record.
			// The result is a readRekeys-filtered map, so any raw invalid entries the store
			// held are quietly dropped by this write — they couldn't be read back anyway.
			info.rekeys = insertRekey(
				readRekeys(info),
				oldUid,
				{
					to: newUid,
					serverurls: {
						api: moved.api,
						cdn: moved.cdn,
						gateway: moved.gateway,
						wellknown: moved.wellknown,
					},
					id: typeof this.json.id === "string" ? this.json.id : undefined,
					token: this.json.token ?? null,
					authMode: this.authMode === "cookie" ? "cookie" : undefined,
					at: Date.now(),
				},
				info.users,
			);
			// One write: the re-key lands whole or not at all.
			if (!writeAccounts(serialiseForStore(info))) {
				throw new DOMException(
					"userinfos was cleared or corrupted underneath the save",
					"NotFoundError",
				);
			}
			this.storeKeyUid = undefined;
			// This tab's pick follows a landed re-key only: on refusal the stale pick is what
			// still finds the old-key record at reload.
			followSessionPick([oldUid, ...windowKeys], newUid);
			// Arm the D3 mover memory (landed path only): this move is the heal's
			// authorization if a stale interleave later erases both the re-keyed record and
			// its ledger entry.
			// The mover-memory mirror of the ledger's self-loop delete (M-b, TASK-204
			// review): a move back arming over this instance's own earlier arm at the key
			// it returns to is that arm's dead history — the flap O→N→O must not leave a
			// same-instance armed cycle for the heal pass to mis-compose. Another
			// instance's arm at the key is left alone: its owner instance still needs it.
			const back = inMemoryMoves.get(newUid);
			if (back !== undefined && back.instance.deref() === this) inMemoryMoves.delete(newUid);
			const anchorId = typeof this.json.id === "string" ? this.json.id : undefined;
			inMemoryMoves.set(oldUid, {
				to: newUid,
				anchor: {
					id: anchorId,
					token: anchorId === undefined ? (this.json.token ?? null) : null,
				},
				instance: new WeakRef(this),
				armedAt: Date.now(),
			});
			// The host caches follow the landed move (D6, the r6 low): the store now holds
			// the account at its new api host.
			syncApiHostCachesAfterMove();
			return true;
		} catch (error) {
			if (!isStoreRefusal(error)) throw error;
			console.error(error);
			// The raw store's record stays at the old key for as long as the window lasts: keep
			// the FIRST old key — the one the raw store actually holds (a second refused move
			// would otherwise point the fallbacks at a key nothing sits at).
			this.storeKeyUid ??= oldUid;
			return false;
		}
	}
	/** The D3 memory-only identity move (design doc D3): the memory-side block of
	 * adoptMovedInstanceUrls — normalise the urls, adopt them (with adoption's authCookie
	 * carry), move the uid and the active-account registration — with no hooks, no pick and no
	 * store write: the entry-path caller batches the hooks per moved pair and writes nothing
	 * (the authority's record is already in place at the target key). Returns the new uid, or
	 * the old one unchanged when the urls won't normalise (the caller treats that as a skip;
	 * the pass's derivation check already guarded this path — the tolerance only keeps the
	 * method total). */
	// (Not `private`: the module-scope D3 passes below call it — TS private is class-only.
	// Still internal to this module by convention, like the rest of the D3 machinery.)
	moveIdentityInMemory(urls: InstanceUrls): string {
		const oldUid = this.uid;
		let moved: InstanceUrls;
		try {
			moved = normaliseInstanceUrls(urls);
		} catch {
			return oldUid;
		}
		const newUid = this.email + moved.wellknown;
		const previousUrls = this.json.serverurls;
		this.json.serverurls = moved;
		// The authCookie carry, as in adoption: the flag describes a host, so it fills a
		// vacuum on a same-api-host move (the wellknown-only move a ledger convergence is).
		if (
			moved.authCookie === undefined &&
			typeof previousUrls.authCookie === "boolean" &&
			cookieSlot(moved.api) === cookieSlot(previousUrls.api)
		) {
			moved.authCookie = previousUrls.authCookie;
		}
		this.uidWellknown = moved.wellknown;
		announceServerUrlsChanged(this);
		moveActiveAccount(oldUid, newUid, this);
		return newUid;
	}
	/** The D3 mover's race healer (design doc D3): when a stale interleave erased this
	 * account's landed re-key — the old key holding an anchor-matching record, the moved-to
	 * key and the ledger entry both gone — this writes the whole re-key back: own payload at
	 * the moved-to key (the mover's record is the authority here, unlike the entry path), the
	 * old-key record deleted, the ledger entry re-inserted, one write. May NOT reuse
	 * adoptMovedInstanceUrls: this instance's uid already moved, so adoption's
	 * `newUid === oldUid` early path would write at toUid but insert no ledger entry and
	 * delete no old-key record — exactly the residue the heal exists to clean. The full
	 * signature is re-verified against a fresh read inside this own write block (the store may
	 * have moved since the handler's read), against the ARMED anchor — the mover's in-memory
	 * pre-move record, NOT this instance's current json: a pre-READY move whose tab reaches
	 * READY between arm and heal would otherwise re-derive an id-bearing anchor that can
	 * never match the pre-READY old-key record, and the re-inserted entry would carry the
	 * post-READY fields instead of what the move originally recorded. Returns whether the
	 * heal landed; a missing store or a refused write returns false and leaves the memory
	 * armed (a refused heal did not heal, so the next foreign event retries) — while a bail
	 * (the instance has since moved elsewhere, chained or refused) returns false having
	 * spent it (see below). */
	// (Not `private`, as above: the module-scope heal pass calls it.)
	healInterleavedMove(
		oldUid: string,
		toUid: string,
		anchor: {id?: string; token: string | null},
		armedAt: number,
		componentKeys?: readonly string[],
	): boolean {
		const info = readStoredAccounts();
		if (!info) return false;
		// Fail-safe behind runRekeyHealPass's `inst.uid === finalTo` check: if this instance no
		// longer lives at `toUid`, healing onto `toUid` is unproven — spend the whole component
		// and leave the store untouched.
		if (this.uid !== toUid) {
			for (const key of componentKeys ?? [oldUid]) inMemoryMoves.delete(key);
			return false;
		}
		const oldRecord = info.users[oldUid];
		if (oldRecord === undefined || !isStoredRecord(oldRecord)) {
			return false;
		}
		if (info.users[toUid] !== undefined) return false;
		// D8: the move's record at toUid was logged out (absent above, tombstoned here). The
		// matching record at the old key is then a stale re-add — a resurrection, not an
		// interleave — and healing it onto the removed key would undo the logout. Write nothing
		// and stay armed; the pass's spend-whole for this shape is the chain rule's. With this
		// refusal in place, a landed heal never finds a tombstone at toUid to clear.
		if (endedElsewhere(info, [toUid])) return false;
		if (peekRekey(info, oldUid) !== undefined) return false;
		// Deliberate-return gate: a ledger entry from `toUid` back to `oldUid` whose `at`
		// postdates `armedAt` is a deliberate move-back, so healing forward would undo it. Keep
		// blocking unless `rekeyPositiveIdMismatch` proves a different account (an anchor-match
		// conjunct would break when READY rotates a token-anchored return or after cookie
		// conversion). Stale-restored return entries predate `armedAt`; stays armed while blocked.
		const returnEntry = peekRekey(info, toUid);
		if (
			returnEntry !== undefined &&
			returnEntry.to === oldUid &&
			returnEntry.at > armedAt &&
			!rekeyPositiveIdMismatch(returnEntry, oldRecord)
		) {
			return false;
		}
		if (!rekeyAnchorFieldsMatch(anchor, oldRecord)) return false;
		if (isSupersededByNewerLogin(oldRecord, this.json)) return false;
		try {
			delete info.users[oldUid];
			if (info.currentuser === oldUid) info.currentuser = toUid;
			info.users[toUid] = this.toJSON();
			// The ledger entry is rebuilt from the instance's CURRENT (already moved) urls,
			// cloned off the live record's object so it can never alias it; the id/token
			// fields are the ARMED anchor's move-time values — what adoption originally
			// wrote (D1's hygiene included: a token only when the move had no id).
			info.rekeys = insertRekey(
				readRekeys(info),
				oldUid,
				{
					to: toUid,
					serverurls: {
						api: this.json.serverurls.api,
						cdn: this.json.serverurls.cdn,
						gateway: this.json.serverurls.gateway,
						wellknown: this.json.serverurls.wellknown,
					},
					id: anchor.id,
					token: anchor.token,
					authMode: this.authMode === "cookie" ? "cookie" : undefined,
					at: Date.now(),
				},
				info.users,
			);
			if (!writeAccounts(serialiseForStore(info))) return false;
		} catch (error) {
			if (!isStoreRefusal(error)) throw error;
			console.error(error);
			return false;
		}
		this.storeKeyUid = undefined;
		followSessionPick([oldUid], toUid);
		// The host caches follow the landed heal (D6, the r6 low), as after a landed adoption.
		syncApiHostCachesAfterMove();
		return true;
	}
}
/** The D3 heal pass (design doc D3 / D8 item 6): one pass over the mover memory, firing a heal
 * only on the interleave signature (the moved-to key absent and untombstoned, an old key holding
 * an anchor-matching record, no ledger entry). One instance's armed moves form a connected
 * component through shared keys (a tree as well as a line) evaluated once as a unit from its
 * unique sink to `finalTo`: every disposition spends or keeps the whole component. Arms link by
 * deref equality (same live instance, or wholly dead runs retired together); same-instance cycles
 * cannot form, so map order is never an input. After a landed heal the pass re-reads the store so
 * later components never judge a pre-heal snapshot. Returns whether any heal wrote. */
function runRekeyHealPass(
	info: {users: Record<string, any>; rekeys?: unknown; removals?: unknown},
	readFresh: () => {users: Record<string, any>; rekeys?: unknown; removals?: unknown} | undefined,
): boolean {
	let wrote = false;
	// Deref-equal links, both directions: succ maps a member to the same-instance arm at
	// its target key (when such an arm exists), pred reverses it.
	const succ = new Map<string, string>();
	const pred = new Map<string, string[]>();
	for (const [key, move] of inMemoryMoves) {
		const inst = move.instance.deref();
		const next = inMemoryMoves.get(move.to);
		if (next !== undefined && next.instance.deref() === inst) {
			succ.set(key, move.to);
			const preds = pred.get(move.to);
			if (preds === undefined) pred.set(move.to, [key]);
			else preds.push(key);
		}
	}
	const visited = new Set<string>();
	for (const start of inMemoryMoves.keys()) {
		if (visited.has(start)) continue;
		// Collect the component both ways over the deref-equal links.
		const component: string[] = [];
		const queue = [start];
		visited.add(start);
		while (queue.length > 0) {
			const key = queue.pop()!;
			component.push(key);
			const nextKey = succ.get(key);
			if (nextKey !== undefined && !visited.has(nextKey)) {
				visited.add(nextKey);
				queue.push(nextKey);
			}
			for (const p of pred.get(key) ?? []) {
				if (!visited.has(p)) {
					visited.add(p);
					queue.push(p);
				}
			}
		}
		// Retire dead components before the sink check (dead WeakRefs deref-equal regardless of
		// owner and can link into a sinkless cross-owner cycle). A live acyclic out-degree-one
		// component has a unique sink; decline anything with no sink as defensive belt.
		let inst: Specialuser | undefined;
		let dead = false;
		for (const key of component) {
			const inst_ = inMemoryMoves.get(key)!.instance.deref();
			if (!inst_) {
				dead = true;
				break;
			}
			inst ??= inst_;
		}
		if (dead) {
			for (const key of component) inMemoryMoves.delete(key);
			continue;
		}
		// Component's latest arm time: a deliberate move-back postdates every arm it reverses,
		// whereas a stale-restored return entry predates them.
		let armedAt = 0;
		for (const key of component) {
			armedAt = Math.max(armedAt, inMemoryMoves.get(key)!.armedAt);
		}
		const sink = component.find((key) => !succ.has(key));
		if (sink === undefined) continue;
		const finalTo = inMemoryMoves.get(sink)!.to;
		// D8 item 6 (fail-closed chain rule; priority order is load-bearing):
		// 6.1 Final target occupied: converged, stays armed (a present key outranks any
		// tombstone or mismatching old key).
		if (info.users[finalTo] !== undefined) continue;
		// 6.2 Final target absent and tombstoned: removal shape, spends whole. Checked above the
		// heal branch so a matching stale re-add at an old key never heals onto a removed target.
		if (endedElsewhere(info, [finalTo])) {
			for (const key of component) inMemoryMoves.delete(key);
			continue;
		}
		// 6.3 Look for the matching member closest to the sink (BFS depth; equal-depth ties break
		// lexicographically by key so collection order never decides). Positive move evidence at
		// one hop outranks a mismatch or junk at another hop.
		const depth = new Map<string, number>([[sink, 0]]);
		const depthQueue = [sink];
		while (depthQueue.length > 0) {
			const key = depthQueue.shift()!;
			for (const p of pred.get(key) ?? []) {
				if (!depth.has(p)) {
					depth.set(p, depth.get(key)! + 1);
					depthQueue.push(p);
				}
			}
		}
		let healFrom: string | undefined;
		let healAnchor: {id?: string; token: string | null} | undefined;
		let best = Number.POSITIVE_INFINITY;
		for (const key of component) {
			const move = inMemoryMoves.get(key)!;
			const record = info.users[key];
			if (isStoredRecord(record) && rekeyAnchorFieldsMatch(move.anchor, record)) {
				const d = depth.get(key)!;
				if (d < best || (d === best && key < healFrom!)) {
					best = d;
					healFrom = key;
					healAnchor = move.anchor;
				}
			}
		}
		if (healFrom === undefined) {
			// 6.4 No member matches, and an old key holds a readable mismatching record:
			// without positive move evidence, fail closed and spend the component whole.
			if (component.some((key) => isStoredRecord(info.users[key]))) {
				for (const key of component) inMemoryMoves.delete(key);
				continue;
			}
			// 6.5 No member matches, and an old key holds corrupt-store junk (null/non-object):
			// junk is store corruption, not mismatch or removal evidence — stay armed whole.
			if (component.some((key) => info.users[key] !== undefined)) continue;
			// 6.6 No member matches, and every key is absent and untombstoned: removal shape —
			// resurrect nothing and spend the component whole.
			for (const key of component) inMemoryMoves.delete(key);
			continue;
		}
		// An entry at the healing key means the ordinary entry paths own the state (whether
		// it names this move or a newer one from the same key): no heal, stay armed whole.
		if (peekRekey(info, healFrom) !== undefined) continue;
		// Deliberate-return gate: a ledger entry from `finalTo` back to `healFrom` whose `at`
		// postdates the component's arms is a deliberate move-back, so healing forward would undo
		// it. Keep blocking unless `rekeyPositiveIdMismatch` proves a different account (an
		// anchor-match conjunct would break when READY rotates a token-anchored return or after
		// cookie conversion). Stale-restored old return entries predate `armedAt`; while the
		// entry stands, stay armed here (once it vanishes, the uid check below spends the arm if
		// this tab has moved away).
		const returnEntry = peekRekey(info, finalTo);
		if (
			returnEntry !== undefined &&
			returnEntry.to === healFrom &&
			returnEntry.at > armedAt &&
			!rekeyPositiveIdMismatch(returnEntry, info.users[healFrom])
		) {
			continue;
		}
		// The instance no longer lives at the final target — a refused later move shifted it
		// without arming anything — so the whole component's disposition is unreconstructable:
		// spend it, store untouched.
		if (inst!.uid !== finalTo) {
			for (const key of component) inMemoryMoves.delete(key);
			continue;
		}
		if (inst!.healInterleavedMove(healFrom, finalTo, healAnchor!, armedAt, component)) {
			// One heal per component, counted on heals that landed: the whole component is
			// spent. And the re-read: healInterleavedMove judged and wrote against its own
			// fresh parse, which this pass's snapshot never sees — every later component
			// judges the real store state, never the pre-heal one.
			for (const key of component) inMemoryMoves.delete(key);
			wrote = true;
			const fresh = readFresh();
			if (fresh === undefined) return wrote;
			info = fresh;
		}
	}
	return wrote;
}
/** The D3 storage follower (design doc D3): a foreign tab's landed userinfos write is the
 * trigger that converges this tab's live stale instances while they are still live — a
 * self-consistent stale tab whose old domain still answers never fails a request, so no write
 * path can converge it. The event is a hint only; everything reads the store fresh (delivery
 * follows the synchronous commit, and a later writer's fresher state wins). Writes happen in
 * the heal pass alone; the entry pass converges memory only, so the converged state produces
 * no write and the event chain terminates. */
export function handleRekeyStorageEvent(event: StorageEvent): void {
	if (event.key !== "userinfos" || event.newValue === null) return;
	convergeOnForeignMove();
}
function convergeOnForeignMove(): void {
	let info = readStoredAccounts();
	if (!info) return;
	// The heal pass first, and a fresh re-read when it wrote: a heal that lands puts the
	// mover's own instance's key back in the store, so the entry pass skips it instead of
	// warning on it. (The pass also re-reads internally per landed heal — its later
	// components judge fresh state.)
	if (runRekeyHealPass(info, () => readStoredAccounts() ?? undefined)) {
		info = readStoredAccounts();
		if (!info) return;
	}
	const entries = readRekeys(info);
	const moves = new Map<string, {to: string; fromKeys: string[]}>();
	for (const inst of liveInstances()) {
		// An instance already ended must not converge on a later re-login+move at its old key
		// (which would call moveActiveAccount and cancel its in-flight /login route).
		if (endedInstances.has(inst)) continue;
		const oldUid = inst.uid;
		// A refused re-key window keeps the record at one of TWO keys, by the refusal's
		// shape: a no-overlay refusal (unserialisable record) leaves the raw store at
		// storeKeyUid, while a quota refusal stores the re-keyed map in the session overlay
		// — which reads prefer — with the record at uid. The presence check accepts either,
		// or the pass warns "absent with no ledger entry" on a windowed instance whose
		// record is right there. The entry lookup below widens the same way: a foreign
		// tab's move away from the key the raw store holds writes its ledger entry keyed by
		// that key (storeKeyUid), so the pass looks the entry up under either presence key —
		// `oldUid` itself stays `inst.uid` for the warns, the moves map and the pick (the
		// in-memory identity is what moves).
		if (
			info.users[inst.uid] !== undefined ||
			(inst.storeKeyUid !== undefined && info.users[inst.storeKeyUid] !== undefined)
		) {
			continue;
		}
		// A tombstone at a key this instance owns settles it before any ledger entry is read:
		// another tab logged the account out (D8 item 5), and an entry left behind (an unpruned
		// or unrelated one) cannot keep it live or converge it elsewhere. The store is untouched.
		if (instanceEndedElsewhere(info, oldUid, inst.storeKeyUid)) {
			endAccountEndedElsewhere(inst, info);
			continue;
		}
		const entry =
			entries[oldUid] ?? (inst.storeKeyUid !== undefined ? entries[inst.storeKeyUid] : undefined);
		if (entry === undefined) {
			// The "warn at most, touch nothing" rule: no entry and no tombstone means
			// ambiguous (the pre-ledger installed base, a removal from before the removal
			// ledger).
			foldWarn(
				"machloket: live account's stored key is absent with no ledger entry; not converging",
				oldUid,
			);
			continue;
		}
		const atTarget = info.users[entry.to] as {email?: unknown} | null | undefined;
		if (atTarget === undefined || !isStoredRecord(atTarget)) {
			// Entry-present + target-absent: removals prune the entry and the ledger lands
			// atomically with the re-key, so a lasting pair like this is hostile or stale —
			// the one transient exception is the batch-built chain a fold has not yet
			// collapsed (its head entry names an emptied key until that read; TASK-200
			// review 3). The warn is the safe answer for all of them.
			foldWarn(
				"machloket: re-key ledger names a move onto a key that holds no record; not converging",
				oldUid,
				entry.to,
			);
			continue;
		}
		// Not provably the moved account (e.g. a pre-READY re-login at the old wellknown):
		// D2's silent posture — its next save takes D2's path.
		if (!rekeyAnchorFieldsMatch(entry, inst.json)) continue;
		// The derivation check, mirroring D2's guard and the fold's own (which wraps its
		// normalise in try/catch): the target must be the key the entry's OWN urls derive,
		// and nothing the normalise throws on may escape the handler.
		try {
			if (inst.email + normaliseInstanceUrls({...entry.serverurls}).wellknown !== entry.to) {
				foldWarn(
					"machloket: re-key ledger entry inconsistent with its own URLs; not converging",
					oldUid,
					entry.to,
				);
				continue;
			}
		} catch {
			foldWarn(
				"machloket: re-key ledger entry inconsistent with its own URLs; not converging",
				oldUid,
				entry.to,
			);
			continue;
		}
		// The cookie-host gate, D2's silent skip and the fold's fail-closed catch: only a
		// cookie-mode record reaches the comparison, and anything the slot comparison throws
		// on declines silently.
		if (inst.json.auth_mode === "cookie") {
			try {
				if (cookieSlot(entry.serverurls.api) !== cookieSlot(inst.json.serverurls.api)) continue;
			} catch {
				continue;
			}
		}
		// The email rule (D2's twin): two independent instances can mint the same id, and a
		// record at the target with another email is not this account's moved record.
		if (atTarget.email !== inst.email) {
			foldWarn(
				"machloket: re-key ledger names a move onto a key held by another account",
				inst.email,
				atTarget.email as string, // display-only, as D2's console.warn prints it raw
			);
			continue;
		}
		const to = inst.moveIdentityInMemory({...entry.serverurls});
		// The urls would not normalise (totality tolerance): skip.
		if (to === oldUid) continue;
		const fromKeys = [oldUid];
		if (inst.storeKeyUid !== undefined) {
			// The convergence closes a refused window (mirroring saveFieldsQuietly's heal):
			// the pick may name the raw-store key — the refusal contract — so it follows from
			// EITHER key, and the armed windowKey is spent: no later landed save may delete a
			// record that reappears at the old key.
			if (inst.storeKeyUid !== oldUid) fromKeys.push(inst.storeKeyUid);
			inst.storeKeyUid = undefined;
		}
		moves.set(oldUid, {to, fromKeys});
	}
	// Per pair, once: the followers, then this tab's pick. No saveAccounts anywhere in this
	// pass — the authority's record is already in place.
	for (const [oldUid, move] of moves) {
		fireIdentityMovedHooks(oldUid, move.to);
		followSessionPick(move.fromKeys, move.to);
	}
	// The host caches follow a converged move too (D6, the r6 low): the foreign write the
	// event reported already landed the records at their new api hosts.
	if (moves.size > 0) syncApiHostCachesAfterMove();
}
/** The dev-settings well-known clear's live-side convergence (TASK-195 r6): for one pair of
 * the button's re-key, every live instance at the old uid moves its identity in memory (the D3
 * entry pass's memory-only move — the store write already landed through the button's fresh
 * read), then the move's followers (this tab's snapshot, the channel drafts) and the session
 * pick follow — the same per-pair batch the entry pass runs, so the tab's live state holds no
 * stale key in the window before the button's reload. Called with oldUid === newUid it is a
 * same-key URL refresh (R4): the instances' URLs still update, but no identity moved, so the
 * identity-moved hooks and the session pick stay untouched. */
export function moveLiveSpecialusersInMemory(
	oldUid: string,
	newUid: string,
	urls: InstanceUrls,
): void {
	let identityMoved = false;
	let urlRefreshed = false;
	for (const inst of liveInstances()) {
		if (inst.uid !== oldUid) continue;
		const beforeApi = inst.json.serverurls.api;
		const to = inst.moveIdentityInMemory({...urls});
		// A same-key call moves no identity (to === oldUid); only the URLs refresh (R4) —
		// but the refresh may move the api host, so the host caches follow either way.
		if (to !== oldUid && to === newUid) identityMoved = true;
		try {
			if (cookieSlot(inst.json.serverurls.api) !== cookieSlot(beforeApi)) urlRefreshed = true;
		} catch {
			// An unprovable slot fires (add-only: extra marking is safe).
			urlRefreshed = true;
		}
	}
	if (identityMoved) {
		fireIdentityMovedHooks(oldUid, newUid);
		followSessionPick([oldUid], newUid);
	}
	// The host caches follow the button's landed write (D6, the r6 low) on an identity move
	// AND on a same-key URL refresh (R4): either can change the record's api host.
	if (identityMoved || urlRefreshed) syncApiHostCachesAfterMove();
}
/** Re-keys every record in `info` whose recomputed uid differs from its stored key (the
 * dev-settings well-known clear moves N records at once): each record's URLs are normalised by
 * the construction pass even when its key stays, `currentuser` follows a moved key, and the
 * caller lands the whole store in one write. Collisions — two records re-keying onto one
 * uid, or a junk record at a key a moved record took — resolve to the constructable record:
 * two constructable records fall last-in-iteration-order (the drop warned), and a record
 * Specialuser can't construct at a contested key drops loudly. Every move is recorded in
 * the re-key ledger (D1's invariant: the entry lands atomically with the re-key, built
 * from the moved record at its new key with the D1 hygiene adoption uses), so stale tabs
 * converge onto the new keys (R3-2). Returns the moves as old uid -> new uid. */
export function rekeyStoredUsers(info: {
	currentuser?: string | null;
	users: Record<string, any>;
	rekeys?: unknown;
	/** Written when a collision drops a logged-in cookie record (the D6 recording, TASK-206);
	 * rides `info` into the caller's save. */
	pendingLogouts?: Record<string, PendingLogoutEntry>;
	removals?: unknown;
}): Map<string, string> {
	const users: Record<string, any> = {};
	const moved = new Map<string, string>();
	// Each move's record, captured AT MOVE TIME: a collision (or a kept unconstructable
	// record) can leave a different record at the moved key afterwards, and an entry built
	// from `users[newUid]` would then describe — or throw on — that record, not the move (R7).
	const movedRecords = new Map<string, any>();
	for (const [uid, record] of Object.entries(info.users)) {
		try {
			const rekeyed = new Specialuser(record).uid;
			if (rekeyed !== uid) {
				moved.set(uid, rekeyed);
				movedRecords.set(uid, record);
			}
			if (users[rekeyed] !== undefined) {
				// A constructable record, or junk an earlier catch iteration kept at its own
				// key, contested at one uid: last wins — make the drop visible instead of
				// silent data loss. (A junk record at a contested key takes the catch below:
				// the constructable record wins there too.)
				// The dropped record's cookie is orphaned unless the survivor provably holds
				// the same account's slot (the self-race exemption, as in the fold); the
				// recording rides `info`, the caller's same write (TASK-206, D6).
				console.warn("machloket: record dropped in a re-key collision at", rekeyed);
				recordDroppedCookieRecord(info, users[rekeyed], record);
			}
			users[rekeyed] = record;
		} catch {
			if (users[uid] !== undefined) {
				// A kept unconstructable record must not silently displace the record an
				// earlier iteration's move landed here (the reverse order warns above): the
				// constructable record stays — the ledger entry describes IT — and the junk
				// drops loudly (TASK-205).
				console.warn("machloket: record dropped in a re-key collision at", uid);
				recordDroppedCookieRecord(info, record, users[uid]);
			} else {
				users[uid] = record;
			}
		}
	}
	info.users = users;
	// Each move is a live landing at its new key: any removal recorded there ends (the D8
	// invariant), in the caller's same write.
	clearTombstones(info, [...moved.values()]);
	if (typeof info.currentuser === "string" && moved.has(info.currentuser)) {
		info.currentuser = moved.get(info.currentuser)!;
	}
	if (moved.size > 0) {
		// The ledger lands in the same write as the re-key itself (D1's invariant). Each
		// entry mirrors adoption's derivation: the four URL fields cloned off the MOVED
		// record at its new key (construction normalised them above), `id` when the record
		// holds one, the token fallback only when it doesn't (insertRekey's normalisation
		// nulls it otherwise), authMode only for a cookie record.
		let entries = readRekeys(info);
		// The batch's own from-keys: inserts are simultaneous moves over one snapshot, so
		// they are not each other's later evidence (no sibling supersession or
		// compression) — entries predating the batch keep the default rules (TASK-200
		// review; review 3 finding 1 scoped the opt-out to exactly these keys).
		const batchKeys = new Set<string>();
		for (const [oldUid, newUid] of moved) {
			const record = movedRecords.get(oldUid);
			entries = insertRekey(
				entries,
				oldUid,
				{
					to: newUid,
					serverurls: {
						api: record.serverurls.api,
						cdn: record.serverurls.cdn,
						gateway: record.serverurls.gateway,
						wellknown: record.serverurls.wellknown,
					},
					id: typeof record.id === "string" ? record.id : undefined,
					token: record.token ?? null,
					authMode: record.auth_mode === "cookie" ? "cookie" : undefined,
					at: Date.now(),
				},
				users,
				{batchKeys},
			);
			batchKeys.add(oldUid);
		}
		info.rekeys = entries;
	}
	return moved;
}
/** The account switch's persist (the switcher's and the invite accept's store write), extracted
 * as a seam (TASK-195 design D4). Resolves the picked uid through the re-key ledger, then writes
 * ONLY the pick pointer against a fresh store read — never this tab's snapshot's record payloads
 * — so a stale tab's switch cannot revert another tab's landed re-key. Returns the resolved uid.
 *
 * Paths: the resolved record exists in the store → pointer-only write. When this tab holds the
 * picked session live and its record moved under it (a single-hop walk only — see below), the
 * session first lands its own payload through the D2 guard's whole gate set
 * (`adoptThroughLedgerEntry`); a gate decline adopts nothing and the write stays pointer-only.
 * When no record and no ledger entry name the pick — a deliberately picked account this store
 * has never held, the invite's kept-for-the-session one, or an unreadable store — today's
 * semantics stand, loudly warned (D4 step 3): on a readable store the write is the fresh read
 * plus ONLY this tab's snapshot's record for the picked account (nothing else from the
 * snapshot — no wholesale revert of other tabs' logins, removals or rekeys); the
 * whole-snapshot write from `Localuser.users` remains only for the unreadable store, where
 * there is nothing to revert. Every path sets the per-tab pick in sessionStorage.
 *
 * Returns: steps 1–2 return the resolved uid — what every pointer names and the store holds.
 * Step 3 returns the picked uid — what was written, and what the store now holds after the
 * bounded write (the walked-to key the degenerate chain landed on may name nothing). A refused
 * adoption write (`isStoreRefusal`) is caught at the adoption call and falls through to the
 * pointer-only / step-3 path below. A pick the store holds no record for, whose picked or
 * resolved key is tombstoned (an account logged out since this tab read it), returns
 * `{refused: "ended-elsewhere"}` with nothing written (design doc D8 item 4); a refused-window
 * pick superseded by a newer login at its store key returns `{refused: "session-superseded"}`. */
export async function persistAccountSwitch(
	pickedUid: string,
	opts?: {picked?: Specialuser},
): Promise<string | {refused: "ended-elsewhere" | "session-superseded"}> {
	// The Localuser import sits above the first store read: from the read to the write the
	// seam is synchronous, so a storage event (or any foreign writer) can never slip into a
	// microtask window between them and be reverted (R3).
	const {Localuser} = await import("../localuser");
	if (opts?.picked !== undefined && endedInstances.has(opts.picked)) {
		return {refused: "ended-elsewhere"};
	}
	// When the caller passed the live Specialuser, read its current uid after the await so a
	// re-key between reading .uid at the call site and resolving the import cannot leave a
	// mismatch between the written record and the pointer.
	const targetUid = opts?.picked !== undefined ? opts.picked.uid : pickedUid;
	const info = readStoredAccounts();
	// D4 step 1: follow the ledger while the current key holds no record and an entry names it.
	// Single hop is the normal case (compression rewrites back-pointers); the loop with its
	// visited set and hop cap is belt-and-braces.
	let resolved = targetUid;
	let hops = 0;
	if (info) {
		const visited = new Set<string>([targetUid]);
		while (!isStoredRecord(info.users[resolved])) {
			const entry = peekRekey(info, resolved);
			if (entry === undefined) break;
			if (visited.has(entry.to) || hops >= 8) {
				console.warn("machloket: re-key ledger walk did not settle; switching to", resolved);
				break;
			}
			visited.add(entry.to);
			resolved = entry.to;
			hops++;
		}
	}
	// D8 item 4, step 3's tombstoned twin: no usable record, and the picked key or the key the
	// walk landed on was logged out (by another tab, or by this one before its snapshot caught
	// up). Step 3 would write this tab's snapshot record back and resurrect the account: refuse
	// instead, writing nothing and moving no pointer. The callers check accountEndedElsewhere
	// first; this is the check for a removal that lands after theirs. The picked key is judged
	// as the pick's own (its snapshot instance's refused re-key window included, the same rule
	// as accountEndedElsewhere); the key the walk moved to, at itself.
	const pickedRecord = opts?.picked ?? Localuser.users.users[targetUid];
	const pickedStoreKey = pickedRecord?.storeKeyUid;
	const windowKey =
		pickedStoreKey !== undefined && pickedStoreKey !== targetUid ? pickedStoreKey : undefined;
	if (
		info &&
		!isStoredRecord(info.users[resolved]) &&
		(instanceEndedElsewhere(info, targetUid, pickedStoreKey) ||
			(resolved !== targetUid && endedElsewhere(info, [resolved])))
	) {
		return {refused: "ended-elsewhere"};
	}
	if (
		info &&
		!isStoredRecord(info.users[resolved]) &&
		windowKey !== undefined &&
		pickedRecord !== undefined &&
		isSupersededByNewerLogin(info.users[windowKey], pickedRecord.json)
	) {
		return {refused: "session-superseded"};
	}
	// D4 step 2's adoption sub-case, guarded (R1): only a single-hop walk (with two or more
	// hops the first hop's entry would land the instance at hop 1 while the pointer goes to
	// the last hop), only for a live instance this entry provably names (the anchor match),
	// and through the D2 guard's whole gate set (adoptThroughLedgerEntry): dead payload,
	// derivation, cookie host, email at the target. A gate decline adopts nothing — the
	// store's moved-to record stands, the pointer-only write below runs, and the instance
	// stays at its old key until its own convergence path (the D3 follower) or the reload.
	let adopted = false;
	if (info && hops === 1) {
		const entry = peekRekey(info, targetUid);
		if (entry !== undefined) {
			for (const inst of liveInstances()) {
				if (inst.uid !== targetUid) continue;
				// The anchor match is this call's branch condition, as in the D2 guard: an
				// anchor-mismatched entry does not name this instance. A ledger-driven
				// convergence is a designed one, not a recovery duplicate: adoption's
				// stale-duplicate warning stays off. Its result stands either way; the write
				// below still runs.
				if (rekeyAnchorMatches(entry, inst.json)) {
					try {
						adopted = inst.adoptThroughLedgerEntry(info, entry);
					} catch (error) {
						// D2's refusal throw: adoption moved memory but the store refused its write. The D2
						// caller wants the throw (updateLocal's saveFieldsQuietly heal); the seam's contract is
						// the pointer-only tolerance saveAccounts already keeps — the mover's record stands at
						// the moved-to key, the pointer-only write below picks it, and the reload reconciles the
						// live instance. (No storage event fires for a refused write, so the D3 follower does
						// not run here.)
						if (!isStoreRefusal(error)) throw error;
						if (error.name !== SESSION_SUPERSEDED) {
							console.warn(
								"machloket: the re-keyed account save was refused; keeping the pointer-only switch",
								error,
							);
						}
						adopted = false;
					}
				}
				break;
			}
		}
	}
	// The tab's in-memory snapshot pointer (the switcher UI and the next boot read it here),
	// as the switcher's own write always did — before any store work, so nothing between
	// resolves it.
	Localuser.users.currentuser = resolved;
	// After a landed adoption, re-read fresh: the adoption's write is the store now.
	let fresh = info;
	if (adopted) fresh = readStoredAccounts() ?? info;
	if (fresh && isStoredRecord(fresh.users[resolved])) {
		// D4 step 2: pointer-only — the store's own bytes, the pick changed.
		fresh.currentuser = resolved;
		saveAccounts(JSON.stringify(fresh));
		sessionStorage.setItem("currentuser", resolved);
		return resolved;
	}
	// D4 step 3: no usable record with no entry — whether or not an anchor match exists
	// elsewhere, this is a record the store does not hold: loudly warned. In the degenerate
	// chain case (the walk moved past a key whose record is absent too) the pointers keep the
	// picked uid — the key the tab's snapshot actually holds the record at.
	console.warn("machloket: switching to an account the store does not hold", resolved);
	Localuser.users.currentuser = targetUid;
	if (fresh) {
		// A readable store: the fresh read plus ONLY this tab's snapshot's record for the
		// picked account, at its own key — bounded to the deliberately picked account, as the
		// design's step 3 says (R2: no wholesale revert of other tabs' logins, removals or
		// rekeys; the whole boot snapshot never rides along).
		if (pickedRecord !== undefined) {
			// TASK-226: a refused-window pick moves its record off `storeKeyUid` instead of
			// duplicating it at `targetUid` while leaving the old store key behind. Record the
			// move in `rekeys[windowKey]` atomically (D1 / PR #316(5)) whenever `windowKey` was
			// actually moved off, so another tab still holding `windowKey` converges instead of
			// resurrecting a duplicate at `windowKey`.
			const movedWindowKey = windowKey !== undefined && Object.hasOwn(fresh.users, windowKey);
			if (windowKey !== undefined) delete fresh.users[windowKey];
			fresh.users[targetUid] = pickedRecord;
			if (movedWindowKey) {
				fresh.rekeys = insertRekey(
					readRekeys(fresh),
					windowKey,
					{
						to: targetUid,
						serverurls: {
							api: pickedRecord.serverurls.api,
							cdn: pickedRecord.serverurls.cdn,
							gateway: pickedRecord.serverurls.gateway,
							wellknown: pickedRecord.serverurls.wellknown,
						},
						id: typeof pickedRecord.json.id === "string" ? pickedRecord.json.id : undefined,
						token: pickedRecord.json.token ?? null,
						authMode: pickedRecord.authMode === "cookie" ? "cookie" : undefined,
						at: Date.now(),
					},
					fresh.users,
				);
			}
			// A live landing at targetUid ends any removal recorded there (the D8 invariant):
			// e.g. a refused-window pick landing over an older tombstone at its unlanded key.
			clearTombstones(fresh, [targetUid]);
		}
		fresh.currentuser = targetUid;
		const landed = saveAccounts(JSON.stringify(fresh));
		if (landed && pickedRecord !== undefined && windowKey !== undefined) {
			pickedRecord.storeKeyUid = undefined;
			syncApiHostCachesAfterMove();
		}
	} else {
		// Unreadable store: nothing to revert, write the snapshot with `opts.picked` winning over
		// any slot impostor in `Localuser.users.users` (D8 slice-2 r4 L-B).
		const snapshot =
			opts?.picked !== undefined
				? {
						...Localuser.users,
						currentuser: targetUid,
						users: {...Localuser.users.users, [targetUid]: opts.picked},
					}
				: Localuser.users;
		saveAccounts(JSON.stringify(snapshot));
	}
	sessionStorage.setItem("currentuser", targetUid);
	// The picked uid: what step 3 wrote, and what the store now holds after the bounded
	// write — the walked-to `resolved` may name a key the store lacks (the degenerate chain).
	return targetUid;
}
function keepUnreadableAccounts(raw: string): void {
	trySetItem(UNREADABLE_ACCOUNTS_KEY, raw);
}

/** The kept-aside copy, read where it is written: the store itself (`trySetItem`). It is a
 * copy for the device, so a refused write is not kept for the session, and nothing puts this
 * key in the session overlay. A blocked store throws here; both callers catch it. */
function readUnreadableAccounts(): string | null {
	return localStorage.getItem(UNREADABLE_ACCOUNTS_KEY);
}

/** Adds a stored account the page couldn't construct to the kept-aside copy, so the only copy
 * of it on the device isn't dropped silently. A `__proto__`/`constructor` key never becomes a
 * prototype write; the store's own entry stays as it is (a later sign-in over it replaces
 * both). */
function quarantineUnreadableAccount(uid: string, entry: unknown): void {
	if (uid === "__proto__" || uid === "constructor") return;
	try {
		const copyRaw = readUnreadableAccounts();
		let copy: {users?: unknown} | null = null;
		if (copyRaw) {
			const parsed: unknown = JSON.parse(copyRaw);
			if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
				copy = parsed as {users?: unknown};
			}
		}
		const stored = copy?.users;
		const users =
			stored && typeof stored === "object" && !Array.isArray(stored)
				? (stored as Record<string, unknown>)
				: {};
		users[uid] = entry;
		// The list is read often and meets the same record each time: write only a change.
		const next = JSON.stringify({...copy, users});
		if (next !== copyRaw) trySetItem(UNREADABLE_ACCOUNTS_KEY, next);
	} catch (error) {
		// A copy that can't be merged keeps what it had; the store's entry stays too.
		console.warn("Could not keep an unreadable stored account aside:", error);
	}
}

/** Drops `uid` from the kept-aside copy: its account was removed, or a fresh sign-in stored a
 * good copy over the junk. */
function forgetQuarantined(uid: string): void {
	try {
		const copyRaw = readUnreadableAccounts();
		if (!copyRaw) return;
		const copy: unknown = JSON.parse(copyRaw);
		const users = (copy as {users?: Record<string, unknown>} | null)?.users;
		if (users && typeof users === "object" && Object.hasOwn(users, uid)) {
			delete users[uid];
			trySetItem(UNREADABLE_ACCOUNTS_KEY, JSON.stringify(copy));
		}
	} catch (error) {
		console.warn("Could not drop a kept-aside account:", error);
	}
}
export function adduser(user: typeof Specialuser.prototype.json): Specialuser {
	const suser = new Specialuser(user);
	// TASK-224: stamp a fresh client login provenance token so stale tabs from an earlier login
	// of the same uid cannot overwrite this login's token via unconditional present-key saves.
	suser.json.login_gen = mintLoginGen();
	let info = readStoredAccounts();
	const unreadable = info ? null : readAccounts();
	info ??= defaultUserInfos();
	const slot = cookieSlot(suser.serverurls.api);
	const replaced = info.users[suser.uid];
	// The replaced record's live cookie, unless this login takes over its slot: a header login,
	// or a cookie login on another hostname (the instance's API moved), leaves it with no
	// record, so the next start ends it like any other orphaned cookie, at its own API base.
	const replacedApi: unknown = replaced?.serverurls?.api;
	let replacedSlot: string | undefined;
	try {
		if (typeof replacedApi === "string") replacedSlot = cookieSlot(replacedApi);
	} catch {
		// A stored record whose API isn't a URL holds no cookie this client could end.
	}
	const orphans =
		replacedSlot !== undefined &&
		holdsCookieSlot(replaced, replacedSlot) &&
		!(suser.authMode === "cookie" && replacedSlot === slot);
	if (suser.authMode === "cookie") {
		// The browser keeps one cookie per hostname, whatever the port, and it is this login's
		// now: a pending retry would end this session, and another cookie record on the hostname
		// would send this account's session as its own. Dropping a pending logout strands no live
		// session by the server contract (docs/design/token-storage.md): over another user's valid
		// cookie the server ignores the opt-in and answers a token, so that login never reaches
		// here, and a login by the same user ends the old cookie's session as it replaces it.
		for (const host of Object.keys(info.pendingLogouts ?? {})) {
			if (hostnameOf(host) === slot) delete info.pendingLogouts![host];
		}
		for (const [uid, other] of Object.entries(info.users)) {
			if (uid === suser.uid || !holdsCookieSlot(other, slot)) continue;
			other.loggedin = false;
			delete other.auth_mode;
		}
		cookieModeHosts.add(slot);
	}
	if (orphans) addPendingLogout(info, replacedApi as string);
	info.users[suser.uid] = suser;
	// A deliberate login is the only way back for a removed account: it ends the removal
	// recorded at its key (the D8 invariant), in this same write.
	clearTombstones(info, [suser.uid]);
	info.currentuser = suser.uid;
	sessionStorage.setItem("currentuser", suser.uid);
	saveAccounts(JSON.stringify(info), {signIn: true});
	// After the account: on a near-full store the copy must not take the account's room. Kept
	// even when the account was refused: the raw value then still sits in userinfos, and the
	// next write that lands (a token refresh) would replace it with no copy.
	if (unreadable !== null) keepUnreadableAccounts(unreadable);
	// A good copy of this uid replaces any kept-aside junk under it.
	forgetQuarantined(suser.uid);
	return suser;
}
/** The account a login, register or second-factor answer signs in, or null when the answer
 * carries no session. A body `token` wins: the server answers one when it ignored the opt-in. */
export function adduserFromAuth(
	res: {token?: unknown; auth_mode?: unknown},
	serverurls: InstanceUrls,
	email: string,
): Specialuser | null {
	if (typeof res.token === "string") return adduser({serverurls, email, token: res.token});
	if (res.auth_mode === "cookie") return adduser({serverurls, email, auth_mode: "cookie"});
	return null;
}

//region Cookie sessions (TASK-149)
/** The cookie slot an API base's session cookie lives in: its hostname. Cookies ignore the
 * port, so two API ports on one hostname share one cookie. */
function cookieSlot(api: string): string {
	return new URL(api).hostname;
}
/** The hostname of a `host[:port]` key (pendingLogouts keys). */
function hostnameOf(host: string): string {
	return new URL("http://" + host).hostname;
}
/** Whether a stored value is a record the rekey paths may read into: the corrupt-store null
 * (the shape the read-time fold skips, F1) and non-object junk are not — they hold no
 * account, and reading into them throws. Exported so a future tightening happens in one
 * place; accepts arrays — harmless today, every reader derefs named fields an array does
 * not carry. rekeyLedger.ts mirrors this check open-coded by design (that module imports
 * nothing from the app); their tests keep the two in step. */
export function isStoredRecord(value: unknown): value is Record<string, any> {
	return value !== undefined && value !== null && typeof value === "object";
}
/** Whether a stored record carries a serverurls object — the "usable record" shape the re-key
 * guards skip junk for: a non-record, or a record whose serverurls is null or not an object,
 * holds no instance URLs to refresh, keep, or write through. The guard shape shared by the
 * dev button's read and assignment passes, the saveFieldsQuietly heal and remove()'s
 * re-derivation. */
export function hasServerurlsObject(
	value: unknown,
): value is {serverurls: Record<string, any>} & Record<string, any> {
	if (!isStoredRecord(value)) return false;
	const serverurls = (value as {serverurls?: unknown}).serverurls;
	return serverurls !== null && typeof serverurls === "object";
}
/** Whether a stored account record is a logged-in cookie account in cookie slot `slot`: the
 * slot's one cookie is then that account's. */
function holdsCookieSlot(u: any, slot: string): boolean {
	if (u?.auth_mode !== "cookie" || u.loggedin === false) return false;
	try {
		return cookieSlot(u.serverurls.api) === slot;
	} catch {
		return false;
	}
}
function slotHasCookieAccount(users: Record<string, any> | undefined, slot: string): boolean {
	return Object.values(users ?? {}).some((u) => holdsCookieSlot(u, slot));
}
/** Runs `fn` holding the cookie slot's lock, shared across tabs. Needs Web Locks: a cookie
 * login, a pending-logout retry, the migration and the 401 path's adoption all stop first
 * without them, so no cookie session starts or is adopted there. */
async function withCookieLock<T>(slot: string, fn: () => Promise<T>): Promise<T> {
	return navigator.locks.request("machloket-cookie-session:" + slot, fn);
}
/** Pending-logout retries this page started, by API host. They never reject. */
const pendingLogoutRuns = new Map<string, Promise<void>>();

/** The lock a cookie login on the slot holds while it is out. */
function cookieLoginLockName(slot: string): string {
	return "machloket-cookie-login:" + slot;
}
/** Takes `name` if no one holds it and resolves to its release, or to null when it is held.
 * The browser drops it with the page, so a closed or crashed tab never holds it. */
function tryHoldLock(name: string): Promise<(() => void) | null> {
	return new Promise((settled, refused) => {
		navigator.locks
			.request(name, {ifAvailable: true}, (lock) => {
				if (!lock) {
					settled(null);
					return;
				}
				return new Promise<void>((release) => settled(release));
			})
			.catch(refused);
	});
}
/** Whether a cookie login on the slot is out, in this tab or another. Needs Web Locks: its
 * callers (sendPendingLogout via retryPendingLogout or the migration, and migrateToCookieSession)
 * stop first without them. Ask it under the slot's lock and before reading the store (see
 * sendPendingLogout). */
async function cookieLoginInFlight(slot: string): Promise<boolean> {
	return navigator.locks.request(
		cookieLoginLockName(slot),
		{ifAvailable: true},
		async (lock) => lock === null,
	);
}

/**
 * The opt-in headers for a login, register or second-factor request to `instance`, with the
 * release of the login's hold, or undefined when it shouldn't ask for a cookie: discovery
 * didn't offer cookie sessions, a logged-in cookie account already holds the host's cookie, or
 * another cookie login on the hostname is out (this tab's or another's: the browser keeps one
 * cookie there, and two logins' answers could land in either order, so this one goes by token).
 * It first waits for any retry of the host's pending logout already running here or in another
 * tab, so that retry can't end the session this request starts. Until released, the hold makes
 * any later retry on the hostname (another tab's start) leave its pending logout for a later
 * start: the login's cookie may land before its account is stored. The slot's lock itself isn't
 * held through the login, which can wait minutes on a second factor while another tab's start
 * waits on that lock to migrate. Without Web Locks (an insecure context, a very old browser)
 * none of these guards exist across tabs, so the login goes by token.
 *
 * A re-submit of the same form while its first submit waits on a captcha or second factor
 * closes that prompt (Form.prompts): the first submit settles and releases its hold, once any
 * code or key assertion it already sent has its answer (that answer may start a session). If the
 * re-submit's opt-in runs before that release lands, it finds the hold taken and goes by token:
 * the same rule as two forms' logins. When either submit completes login or registration, the
 * form closes and cancels the other's pending prompts so no second 2FA prompt or second login
 * follows; if a late cookie session lands after a token re-submit already won, a pending logout
 * is recorded for that unused cookie instead of replacing the live account. It is reachable: the
 * code prompt (a Dialog) sets no focus trap, and Tab gets back to the form's submit button
 * behind it.
 */
async function cookieOptIn(
	instance: InstanceUrls,
): Promise<{headers: Record<string, string>; release: () => void} | undefined> {
	if (instance.authCookie !== true) return undefined;
	if (!navigator.locks) return undefined;
	const slot = cookieSlot(instance.api);
	if (slotHasCookieAccount(readStoredAccounts()?.users, slot)) return undefined;
	await Promise.all(
		[...pendingLogoutRuns].filter(([host]) => hostnameOf(host) === slot).map(([, run]) => run),
	);
	// Another tab's retry holds the slot's lock for as long as its request is out. The hold is
	// taken under it, so a retry that gets the lock next sees the login.
	const release = await withCookieLock(slot, async () => {
		// Re-read: a cookie login may have been stored while this one waited.
		if (slotHasCookieAccount(readStoredAccounts()?.users, slot)) return null;
		return tryHoldLock(cookieLoginLockName(slot));
	});
	if (!release) return undefined;
	return {headers: {[AUTH_OPT_IN_HEADER]: "cookie", [CSRF_HEADER]: "1"}, release};
}
/** A login or register form's cookie opt-in: each submit to a cookie-session instance asks for
 * a cookie and holds pending-logout retries off until the submit is over (cookieOptIn). */
export function addCookieOptIn(
	form: {
		submitHeaders?: (sent: object) => Promise<Record<string, string> | undefined>;
		submitSettled?: (sent: object) => void;
	},
	instanceFor: (sent: object) => InstanceUrls | undefined,
): void {
	const releases = new WeakMap<object, () => void>();
	form.submitHeaders = async (sent) => {
		const instance = instanceFor(sent);
		const optIn = instance ? await cookieOptIn(instance) : undefined;
		if (!optIn) return undefined;
		releases.set(sent, optIn.release);
		return optIn.headers;
	};
	form.submitSettled = (sent) => {
		releases.get(sent)?.();
		releases.delete(sent);
	};
}

/** Records in `info` (the caller saves it) that the cookie on `api`'s host outlived its
 * account, for the next start to end. */
function addPendingLogout(
	info: {pendingLogouts?: Record<string, PendingLogoutEntry>},
	api: string,
): void {
	const url = new URL(api);
	// Add-only before the caller's save: even if storage refuses the write, the cookie is still
	// in the browser, so withholding credentials on this hostname stays fail-safe.
	cookieModeHosts.add(url.hostname);
	info.pendingLogouts = {
		...info.pendingLogouts,
		[url.host]: {api, attempts: 0, since: Date.now()},
	};
}
/** The self-race exemption's account-proof half, fail-closed: the two records are PROVABLY
 * the same account — same string id and (same string email on both sides, or both records
 * affirmatively email-less — null on both, owner ruling 2026-12-04 relaxing the 12-03
 * strict letter for the proven-absent case); two undefineds are not a proof, and any other
 * unprovable field means no exemption. One copy for adoption and the fold sweep so the rule
 * can't drift; the slot compare stays at each site (the two compare different apis). */
function sameAccountProof(
	a: {id?: unknown; email?: unknown} | undefined | null,
	b: {id?: unknown; email?: unknown},
): boolean {
	return (
		a !== undefined &&
		a !== null &&
		typeof a.id === "string" &&
		typeof b.id === "string" &&
		a.id === b.id &&
		((typeof a.email === "string" && typeof b.email === "string" && a.email === b.email) ||
			(a.email === null && b.email === null))
	);
}
/** A re-key collision's dropped record may be a logged-in cookie account: its cookie outlives
 * the record, so the next start must end it (TASK-206 — the D6 recording outside D6's named
 * sites). Records into `info` (the caller's same write); `survivor`, when given, is the
 * record keeping the key — a provably same-account same-host survivor holds the slot for its
 * own session, so no orphan is recorded. Throw-safe on any dropped value: a record the
 * constructor rejected may still parse as a cookie account, and an api that isn't a URL
 * holds no cookie this client could end. */
function recordDroppedCookieRecord(
	info: {pendingLogouts?: Record<string, PendingLogoutEntry>},
	dropped: unknown,
	survivor?: unknown,
): void {
	try {
		const api = (dropped as {serverurls?: {api?: unknown}} | null)?.serverurls?.api;
		if (typeof api !== "string" || !holdsCookieSlot(dropped, cookieSlot(api))) return;
		if (survivor !== undefined) {
			// The survivor holding the slot as a logged-in cookie account is a live session
			// in the slot — the fold's rule: the dropped cookie is not an orphan, proof or
			// not (a pre-READY survivor carries no id to prove). Recording it would end the
			// survivor's own cookie at the next start.
			if (holdsCookieSlot(survivor, cookieSlot(api))) return;
			try {
				const survivorApi = (survivor as {serverurls?: {api?: unknown}}).serverurls?.api;
				if (
					typeof survivorApi === "string" &&
					sameAccountProof(
						survivor as {id?: unknown; email?: unknown},
						dropped as {id?: unknown; email?: unknown},
					) &&
					cookieSlot(survivorApi) === cookieSlot(api)
				) {
					return;
				}
			} catch {
				// The survivor's own api is unprovable: no exemption, the recording stands.
			}
		}
		addPendingLogout(info, api);
	} catch {
		// An api that isn't a URL, or otherwise unreadable: nothing to record.
	}
}
/** Whether `current` still represents the same pending logout as `expected` (not replaced by
 * a newer orphan for the same or another API base while a retry was in flight). Note: if an
 * unrelated `saveAccounts` persists a legacy string entry as an object while a legacy-string
 * retry is in flight, the two sides disagree on `legacyPendingEntries` and this returns false,
 * skipping the clear/increment — costing at most one extra retry at the next start, which errs
 * on the safe side rather than risking clobbering a genuine newer orphan. */
function samePendingEntry(
	current: PendingLogoutEntry | undefined,
	expected: PendingLogoutEntry,
): boolean {
	if (!current || current.api !== expected.api) return false;
	const currentLegacy = legacyPendingEntries.has(current);
	const expectedLegacy = legacyPendingEntries.has(expected);
	if (currentLegacy && expectedLegacy) return true;
	if (currentLegacy !== expectedLegacy) return false;
	return current.since === expected.since && current.attempts >= expected.attempts;
}
/** Returns the drop reason when a pending logout has reached its retry or age cap (TASK-162),
 * or `null` while it is still eligible to retry. */
function pendingLogoutDropReason(entry: PendingLogoutEntry, now: number): string | null {
	if (entry.attempts >= PENDING_LOGOUT_MAX_ATTEMPTS) {
		return `after reaching the retry cap (${entry.attempts}/${PENDING_LOGOUT_MAX_ATTEMPTS} attempts)`;
	}
	if (now - entry.since >= PENDING_LOGOUT_MAX_AGE_MS) {
		return `after exceeding the ${PENDING_LOGOUT_MAX_AGE_DAYS}d age cap (${entry.attempts} attempts)`;
	}
	return null;
}
/** Own-property lookup for `info.pendingLogouts[host]`, guarding against `Object.prototype`
 * property names such as `constructor`. */
function pendingLogoutEntry(
	info: {pendingLogouts?: Record<string, PendingLogoutEntry>} | null | undefined,
	host: string,
): PendingLogoutEntry | undefined {
	const pending = info?.pendingLogouts;
	if (!pending || !Object.hasOwn(pending, host)) return undefined;
	return pending[host];
}
/** Clears the host's pending logout if it is still `expected`: one written meanwhile is a
 * newer orphaned cookie, still to end. Leaves `cookieModeHosts` add-only for this page
 * session; future starts no longer re-add the host from `pendingLogouts`. */
function clearPendingLogout(host: string, expected: PendingLogoutEntry): void {
	const info = readStoredAccounts();
	if (!info || !samePendingEntry(pendingLogoutEntry(info, host), expected)) return;
	delete info.pendingLogouts![host];
	saveAccounts(serialiseForStore(info));
}
/** Drops an already-capped or aged-out pending logout unsent if it is still `expected`,
 * logging a warning. Leaves `cookieModeHosts` intact for this page session because the
 * browser may still hold the cookie. */
function dropExpiredPendingLogout(
	host: string,
	expected: PendingLogoutEntry,
	reason: string,
): void {
	const info = readStoredAccounts();
	if (!info || !samePendingEntry(pendingLogoutEntry(info, host), expected)) return;
	delete info.pendingLogouts![host];
	saveAccounts(serialiseForStore(info));
	console.warn("Dropping pending logout for", host, reason);
}
/** Records one failed retry attempt for `host` if `expected` is still the stored entry. Drops
 * the entry with a warning once it reaches the attempt or age cap (leaving `cookieModeHosts`
 * intact for this page session because the browser may still hold the cookie); returns
 * whether it was dropped. */
function recordPendingLogoutFailure(host: string, expected: PendingLogoutEntry): boolean {
	const info = readStoredAccounts();
	const current = pendingLogoutEntry(info, host);
	if (!info || !samePendingEntry(current, expected)) return false;
	const attempts = current!.attempts + 1;
	const since = legacyPendingEntries.has(current!) ? expected.since : current!.since;
	const updated: PendingLogoutEntry = {api: current!.api, attempts, since};
	const dropReason = pendingLogoutDropReason(updated, Date.now());
	if (dropReason !== null) {
		delete info.pendingLogouts![host];
		saveAccounts(serialiseForStore(info));
		console.warn("Dropping pending logout for", host, dropReason);
		return true;
	}
	info.pendingLogouts![host] = updated;
	saveAccounts(serialiseForStore(info));
	return false;
}
/** Whether a logout answer ends the pending logout: done (2xx) or already dead (401). Anything
 * else (a CSRF or Origin refusal, a 5xx, a rate limit) leaves the cookie possibly live, so the
 * next start tries again up to `PENDING_LOGOUT_MAX_ATTEMPTS` / `PENDING_LOGOUT_MAX_AGE_MS`. */
function endsPendingLogout(status: number): boolean {
	return (status >= 200 && status < 300) || status === 401;
}
async function retryPendingLogout(host: string): Promise<void> {
	// Without Web Locks a cookie login out in another tab can't be seen, and its cookie may be
	// the one this logout would end: the entry waits for a start that has them.
	if (!navigator.locks) return;
	await withCookieLock(hostnameOf(host), () => sendPendingLogout(host));
}
/** Sends a cookie-authenticated `POST /auth/logout` to `api` (shared by `sendPendingLogout`
 * and `sendDirectOrphanLogout`). */
function postCookieLogout(api: string): Promise<Response> {
	return apiFetch(trimTrailingSlashes(api) + "/auth/logout", {
		method: "POST",
		headers: {[CSRF_HEADER]: "1"},
		credentials: "include",
	});
}
/** `host`'s pending logout, sent by cookie. The caller holds the slot's lock (withCookieLock). */
async function sendPendingLogout(host: string): Promise<void> {
	// A cookie login is out on the hostname: the cookie may be its session already. Kept for
	// a later start without burning an attempt; a cookie login that lands drops it (adduser).
	// ORDER MATTERS: this probe must come BEFORE readStoredAccounts below. No login can take
	// its hold while the caller holds the slot's lock, so a free answer here means any earlier
	// login has already stored its account and released, and the read sees it. Read first,
	// and a login that stores and releases between the read and the probe goes unseen: the
	// logout would end its fresh session.
	if (await cookieLoginInFlight(hostnameOf(host))) return;
	// Read under the lock: a cookie login stored since owns the cookie now, and the entry may
	// have been replaced while the caller waited.
	const info = readStoredAccounts();
	const entry = pendingLogoutEntry(info, host);
	if (!info || !entry) return;
	if (slotHasCookieAccount(info.users, hostnameOf(host))) {
		clearPendingLogout(host, entry);
		return;
	}
	const dropReason = pendingLogoutDropReason(entry, Date.now());
	if (dropReason !== null) {
		dropExpiredPendingLogout(host, entry, dropReason);
		return;
	}
	let res: Response;
	try {
		res = await postCookieLogout(entry.api);
	} catch (e) {
		if (!recordPendingLogoutFailure(host, entry)) {
			console.warn("Pending logout for", host, "got no answer; retrying at the next start", e);
		}
		return;
	}
	if (endsPendingLogout(res.status)) {
		clearPendingLogout(host, entry);
		return;
	}
	recordPendingLogoutFailure(host, entry);
}
/**
 * Retries every pending logout by cookie. The app's start runs it (never module load: a test
 * file importing this module would send it); a cookie opt-in on the same host waits for it.
 */
export function runPendingLogouts(): Promise<void> {
	const pending = readStoredAccounts()?.pendingLogouts ?? {};
	const runs = Object.keys(pending).map((host) => {
		const run = retryPendingLogout(host)
			// A failed run (a lock or store error) waits for the next start; it must not stall a
			// login waiting on it, nor reject unhandled at start.
			.catch((e) =>
				console.warn("Pending logout for", host, "failed; retrying at the next start", e),
			)
			.finally(() => {
				if (pendingLogoutRuns.get(host) === run) pendingLogoutRuns.delete(host);
			});
		pendingLogoutRuns.set(host, run);
		return run;
	});
	return Promise.all(runs).then(() => {});
}

//region Moving header sessions into the cookie (TASK-150)
type CookieSessionListener = {cookieSessionAdopted(uid: string): void};
/** Told when an account's session moved into the cookie: each live Localuser, which re-applies
 * its headers in place and reconnects a gateway that closed on the dead token. Held weakly, so
 * a Localuser swapped away isn't kept alive by it. */
const cookieSessionListeners = new Set<WeakRef<CookieSessionListener>>();
export function onCookieSessionAdopted(listener: CookieSessionListener): void {
	cookieSessionListeners.add(new WeakRef(listener));
}
function announceCookieSession(uid: string): void {
	for (const ref of cookieSessionListeners) {
		const listener = ref.deref();
		if (!listener) {
			cookieSessionListeners.delete(ref);
			continue;
		}
		try {
			listener.cookieSessionAdopted(uid);
		} catch (e) {
			console.error("A listener failed on the move into the cookie session:", e);
		}
	}
}
/** Whether `api`'s host offers cookie sessions as far as this page can tell. Re-reads the store
 * beside the page's set: a tab started before the host turned cookie mode on learns it from the
 * record another tab's start refreshed. */
function isCookieModeApi(api: string): boolean {
	const url = new URL(api);
	const host = url.host;
	const slot = url.hostname;
	if (cookieModeHosts.has(slot)) return true;
	const info = readStoredAccounts();
	if (
		Object.keys(info?.pendingLogouts ?? {}).some((h) => {
			try {
				return hostnameOf(h) === slot;
			} catch {
				return false;
			}
		})
	) {
		return true;
	}
	return Object.values(info?.users ?? {}).some((u) => {
		try {
			return (
				new URL(u.serverurls.api).host === host &&
				(u.serverurls.authCookie === true || u.auth_mode === "cookie")
			);
		} catch {
			return false;
		}
	});
}
/** The id of the user whose session the browser's cookie on `api`'s host holds: a string on a
 * 200 naming one, null when the server said there is none (a 401) or answered a JSON 200
 * without an id, undefined when it gave no verdict (no answer, a redirect, a body cut off or not
 * JSON - a proxy's page -, a 429 or 5xx). Raw fetch, briefly timed, never cached: it runs inside
 * the 401 path, which apiFetch would re-enter. */
async function cookieSessionUserId(api: string): Promise<string | null | undefined> {
	let text: string;
	try {
		const res = await fetch(trimTrailingSlashes(api) + "/users/@me", {
			headers: {[CSRF_HEADER]: "1"},
			credentials: "include",
			cache: "no-store",
			redirect: "error",
			signal: AbortSignal.timeout(10_000),
		});
		if (res.status === 401) return null;
		if (res.status !== 200) return undefined;
		text = await res.text();
	} catch {
		return undefined;
	}
	try {
		const body: unknown = JSON.parse(text);
		const id = (body as {id?: unknown} | null)?.id;
		return typeof id === "string" && id ? id : null;
	} catch {
		return undefined;
	}
}
/** Whether `uid`'s stored record no longer stands for the header session holding `deadToken`:
 * removed (another tab's logout), logged out, or replaced by a newer login. A stored cookie
 * record in slot `slot` is the same move made by another tab, so it still stands; one in another
 * slot (a login after the API moved host) replaced it. A session-only account is stored in this
 * tab too (readStoredAccounts reads this tab's session overlay first), so no record means removed;
 * an unreadable store reads the same way. */
function cookieRecordSuperseded(uid: string, deadToken: string, slot: string): boolean {
	const stored = readStoredAccounts()?.users[uid] as
		{token?: unknown; auth_mode?: unknown; loggedin?: unknown} | null | undefined;
	if (!stored || typeof stored !== "object") return true;
	if (stored.loggedin === false) return true;
	if (stored.auth_mode === "cookie") return !holdsCookieSlot(stored, slot);
	return !holdsCredential(stored, {uid, token: deadToken});
}
/** Whether converting `uid` to the slot's cookie would override a later decision: a logout
 * pending on the slot (the cookie is to end), or the record superseded (cookieRecordSuperseded). */
function cookieAdoptionIsStale(uid: string, deadToken: string, slot: string): boolean {
	const info = readStoredAccounts();
	if (Object.keys(info?.pendingLogouts ?? {}).some((host) => hostnameOf(host) === slot))
		return true;
	return cookieRecordSuperseded(uid, deadToken, slot);
}
/** Records a pending logout for the cookie on `api`'s host, which belongs to no stored account
 * now: the exchange moved a session into it whose record was removed, logged out or replaced
 * meanwhile. Whether it was recorded. */
export function recordOrphanedCookie(api: string): boolean {
	const info = readStoredAccounts();
	if (!info) {
		console.warn(
			"userinfos store is unreadable: the pending logout for",
			api,
			"can't be recorded for retry; attempting a direct logout now",
		);
		return false;
	}
	addPendingLogout(info, api);
	saveAccounts(serialiseForStore(info));
	return true;
}
/**
 * Converts the records of `uid` that still hold `deadToken` into cookie accounts, after the
 * server confirmed the browser's cookie on `api`'s hostname is that account's session: the
 * exchange's 204, or a cookie probe answering its user id. The caller holds the slot's lock.
 * The account record saves through tryUpdateLocal (refusal semantics: utils/accountSave.test.ts);
 * the slot's other state goes in a second write, as the cookie now belongs to this account: a
 * pending logout there would end it, and another cookie record there would send it as its own.
 */
function adoptCookieSession(uid: string, deadToken: string, api: string): void {
	const dead: AccountAuth = {uid, token: deadToken};
	let saver: Specialuser | undefined;
	for (const inst of liveInstances()) {
		if (inst.uid !== uid || !holdsCredential(inst.json, dead)) continue;
		inst.json.auth_mode = "cookie";
		delete inst.json.token;
		inst.token = undefined;
		saver = inst;
	}
	const before = readStoredAccounts();
	const storedRecord = before?.users[uid] as {token?: unknown; auth_mode?: unknown} | undefined;
	// Over a newer login stored since (another tab's), the whole-record save would undo it, and
	// with no record (another tab removed the account) it would re-add it. The callers check
	// both under the slot's lock first (cookieRecordSuperseded); this is the save's own guard.
	const storedHoldsDead = !!storedRecord && holdsCredential(storedRecord, dead);
	// Convergence stays ON for this save (the cookie-mode record landing at the canonical key
	// is desired), so the account's uid may MOVE under it: every key the account answers to
	// from here on is `uid` plus the saver's post-save uid.
	if (saver && storedHoldsDead) saver.tryUpdateLocal();
	const ownUids = [uid, ...(saver && saver.uid !== uid ? [saver.uid] : [])];
	const slot = cookieSlot(api);
	const info = readStoredAccounts();
	if (info) {
		let changed = false;
		// The exchanged token must not outlive the session it became: the ledger entries
		// naming this account — at either of its keys — lose theirs in this write (D1, L1).
		let entries = readRekeys(info);
		for (const ownUid of ownUids) {
			const cleared = clearRekeyTokensForUid(entries, ownUid);
			if (cleared === entries) continue;
			entries = cleared;
			changed = true;
			info.rekeys = cleared;
		}
		for (const host of Object.keys(info.pendingLogouts ?? {})) {
			if (hostnameOf(host) !== slot) continue;
			delete info.pendingLogouts![host];
			changed = true;
		}
		for (const [otherUid, other] of Object.entries(info.users)) {
			if (ownUids.includes(otherUid)) {
				// No live copy to save it (another tab's 401 path): convert the stored one.
				if (!saver && other && holdsCredential(other, dead)) {
					other.auth_mode = "cookie";
					delete other.token;
					changed = true;
				}
				continue;
			}
			if (!holdsCookieSlot(other, slot)) continue;
			other.loggedin = false;
			delete other.auth_mode;
			changed = true;
		}
		if (changed) saveAccounts(serialiseForStore(info));
	}
	cookieModeHosts.add(slot);
	// Every key the account answers to: a Localuser holding a non-saver instance still sits at
	// the old uid and must hear the re-apply/reconnect too.
	for (const own of ownUids) announceCookieSession(own);
}
/** Converts `account` when the cookie is its own session (the probe answers its user id) and no
 * later decision stands in the way (cookieAdoptionIsStale), under the caller's slot lock. True
 * when converted; false when the cookie is someone else's or dead, the record has no id to
 * compare, or the move is stale; undefined when the probe gave no verdict. */
async function adoptCookieIfSameUser(
	account: AccountAuth,
	deadToken: string,
): Promise<boolean | undefined> {
	const api = account.serverurls?.api;
	if (!api || typeof account.id !== "string" || !account.id) return false;
	const found = await cookieSessionUserId(api);
	if (found === undefined) return undefined;
	if (found !== account.id) return false;
	// Read after the probe: a logout can land while it is out.
	if (cookieAdoptionIsStale(account.uid, deadToken, cookieSlot(api))) return false;
	adoptCookieSession(account.uid, deadToken, api);
	return true;
}
/**
 * The 401 path's second look at a header account whose token probe answered 401: on a host that
 * offers cookie sessions, the session may have moved into the cookie (another tab's migration,
 * or this one's whose save was refused). "adopted" when the cookie is the account's own and the
 * record is converted, "dead" when the account is to be logged out as before, "unanswered" when
 * the cookie probe got no answer (left alone, as an unanswered token probe is).
 */
export async function cookieVerdictFor401(
	account: AccountAuth,
): Promise<"adopted" | "dead" | "unanswered"> {
	const api = account.serverurls?.api;
	const token = account.token;
	if (account.authMode === "cookie" || typeof token !== "string" || !token || !api) return "dead";
	if (!isCookieModeApi(api)) return "dead";
	const verdict = async () => {
		const adopted = await adoptCookieIfSameUser(account, token);
		return adopted === true ? "adopted" : adopted === undefined ? "unanswered" : "dead";
	};
	// Without Web Locks no cookie session starts, so none is adopted either: the account is dead
	// as on a host without cookie sessions. (A pending logout recorded there is never retried, so
	// an unlocked adoption would also be refused forever by cookieAdoptionIsStale.)
	if (!navigator.locks) return "dead";
	return withCookieLock(cookieSlot(api), verdict);
}
/** The exchange answers fast or not at all; the app's start waits on it. */
const SESSION_COOKIE_EXCHANGE_MS = 10_000;
/**
 * The start's migration: `beforeStart` is what the start awaits before the gateway, `done` the
 * whole run. A header account whose record says its instance offers no cookie sessions starts at
 * once: its discovery only refreshes the stored flag behind the start, and an instance that has
 * turned cookie mode on since is migrated at the next start, before that start's gateway (the
 * exchange ends the header session, and the server would drop a live socket identified with it).
 * An unset or `true` flag holds the start through discovery and the exchange, as before.
 */
export function startCookieMigration(user: Specialuser): {
	beforeStart: Promise<void>;
	done: Promise<void>;
} {
	if (user.serverurls.authCookie === false) {
		return {beforeStart: Promise.resolve(), done: refreshAuthCookieFlag(user)};
	}
	const done = migrateToCookieSession(user);
	return {beforeStart: done, done};
}
/** Refreshes the stored `authCookie` from the instance's discovery, for a header account; a
 * missing or unusable answer keeps the flag. Discovery can take seconds, and meanwhile a logout
 * may remove the record or another tab may move it into the cookie or log it in anew, so the
 * whole-record save runs only while this user and its stored record still hold the token it
 * started with. Never throws. */
async function refreshAuthCookieFlag(user: Specialuser): Promise<void> {
	try {
		if (user.authMode === "cookie" || user.loggedin === false) return;
		const token = user.token;
		if (typeof token !== "string") return;
		const api = user.serverurls.api;
		const offered = await discoverAuthCookie(api);
		if (offered ?? user.serverurls.authCookie) cookieModeHosts.add(cookieSlot(api));
		if (offered === undefined || offered === user.serverurls.authCookie) return;
		if (!stillHeaderLoggedIn(user, token)) return;
		user.serverurls.authCookie = offered; // the record's own serverurls object
		user.tryUpdateLocal();
	} catch (e) {
		console.warn("Refreshing the instance's cookie-session flag failed", e);
	}
}
/** Whether `user`, in memory and in storage, is still the logged-in header account holding
 * `token`: false once a logout removed the record, another tab moved it into the cookie, or a
 * newer login or an invalidation replaced it. */
function stillHeaderLoggedIn(user: Specialuser, token: string): boolean {
	if (user.authMode === "cookie" || user.loggedin === false || user.token !== token) return false;
	const stored = readStoredAccounts()?.users[user.uid];
	return (
		stored !== null &&
		typeof stored === "object" &&
		stored.loggedin !== false &&
		holdsCredential(stored, {uid: user.uid, token})
	);
}
/** Sends a one-shot cookie logout for a 204-orphaned exchange when `userinfos` is unreadable
 * and `pendingLogouts` cannot be persisted. The caller holds the slot's lock. */
async function sendDirectOrphanLogout(api: string, slot: string): Promise<void> {
	// Same ordering rule as sendPendingLogout: don't end a concurrent cookie login's session.
	if (await cookieLoginInFlight(slot)) return;
	let res: Response;
	try {
		res = await postCookieLogout(api);
	} catch (e) {
		console.warn("Direct logout for orphaned cookie on", slot, "got no answer", e);
		return;
	}
	if (!endsPendingLogout(res.status)) {
		console.warn(
			"Direct logout for orphaned cookie on",
			slot,
			"returned",
			res.status,
			"(nothing blocks; the orphan cookie may persist until the next logout)",
		);
	}
}
/**
 * Moves the current account's header session into the cookie at start: its own discovery
 * refreshes the stored `authCookie` (a plain start runs none otherwise), and when the instance
 * offers cookie sessions and no logged-in cookie account holds the hostname's cookie, it calls
 * `POST /auth/session-cookie`. A 204 converts the record (or, when the record was logged out,
 * removed or replaced meanwhile, logs the cookie out); a 401 (another tab moved it already)
 * converts it when the cookie probe answers this user; anything else, or no answer, keeps the
 * header account. It waits for the host's pending-logout retry, then holds the slot's lock from
 * the check through the record's save, and asks nothing while a cookie login on the hostname is
 * out; without Web Locks it asks nothing and the account stays on its token. Never throws: the
 * start goes on with whatever it got.
 */
export async function migrateToCookieSession(user: Specialuser): Promise<void> {
	try {
		await refreshAuthCookieFlag(user);
		if (user.authMode === "cookie" || user.loggedin === false) return;
		if (typeof user.token !== "string") return;
		if (user.serverurls.authCookie !== true) return;
		const api = user.serverurls.api;
		// Without Web Locks the guards across tabs don't exist, so no cookie session starts: the
		// account stays on its token (a cookie login goes by token there too).
		if (!navigator.locks) return;
		const slot = cookieSlot(api);
		await Promise.all(
			[...pendingLogoutRuns].filter(([host]) => hostnameOf(host) === slot).map(([, run]) => run),
		);
		await withCookieLock(slot, async () => {
			// A cookie login out in another tab (on a second factor, say) holds the login's hold,
			// not this lock: its Set-Cookie and this exchange's could land in either order, and
			// leave a stored cookie account that isn't the cookie's. The next start migrates.
			// Asked before the store read, as in sendPendingLogout.
			if (await cookieLoginInFlight(slot)) return;
			if (slotHasCookieAccount(readStoredAccounts()?.users, slot)) return;
			const token = user.token;
			// Discovery and the waits above can take seconds: a record logged out, removed or
			// logged in anew meanwhile is not this session's to exchange.
			if (typeof token !== "string" || !stillHeaderLoggedIn(user, token)) return;
			let res: Response;
			try {
				// Untagged headers: this request's 401 is answered here, not by the 401 path.
				res = await apiFetch(
					trimTrailingSlashes(api) + "/auth/session-cookie",
					{
						method: "POST",
						headers: {Authorization: token, [AUTH_OPT_IN_HEADER]: "cookie", [CSRF_HEADER]: "1"},
					},
					{timeoutMs: SESSION_COOKIE_EXCHANGE_MS},
				);
			} catch (e) {
				console.warn("The session cookie exchange got no answer; staying on the token", e);
				return;
			}
			if (res.status === 204) {
				// The exchange ended the header session and moved it into the cookie. A logout,
				// invalidation or newer login (a cookie one on another API host included) stored
				// while it was out decided against this session: the record stays as decided, and
				// the cookie, now no account's, is logged out. Still under this lock, so a cookie
				// login queued behind the exchange goes out after it, not beside a live cookie
				// the server would keep over its opt-in.
				if (!stillHeaderLoggedIn(user, token)) {
					if (recordOrphanedCookie(api)) {
						await sendPendingLogout(new URL(api).host);
					} else {
						// Store is unreadable so no pending logout can be persisted for retry:
						// still mark the slot (in-memory only; does not outlive the page) and
						// send a direct logout under this held lock.
						cookieModeHosts.add(slot);
						await sendDirectOrphanLogout(api, slot);
					}
					return;
				}
				adoptCookieSession(user.uid, token, api);
			} else if (res.status === 401) await adoptCookieIfSameUser(user, token);
			// 403 (cookie mode off for this origin, a bot) and 409 (another user's cookie) change
			// nothing on the server: the header account stays.
		});
	} catch (e) {
		console.warn("Moving the session into the cookie failed; staying on the token", e);
	}
}
//endregion
function isValidAccount(user: unknown): boolean {
	return Boolean(
		user && typeof user === "object" && (user as {loggedin?: unknown}).loggedin !== false,
	);
}
/** Whether a stored or live account record holds the credential the probe found dead. A record
 * for the same uid with another credential is a newer login (another tab's), not this session. */
function holdsCredential(record: {token?: unknown; auth_mode?: unknown}, dead: AccountAuth) {
	if (dead.authMode === "cookie") return record.auth_mode === "cookie";
	return (
		typeof dead.token === "string" && record.auth_mode !== "cookie" && record.token === dead.token
	);
}
/** Marks invalid the records of the 401'd request's account that still hold its dead credential,
 * persisting through tryUpdateLocal so E5 save-refusal semantics apply. A record of the same uid
 * holding another credential (a re-login stored since) stays. Returns whether anything matched. */
export function invalidateAccount(dead: AccountAuth): boolean {
	const uid = dead.uid;
	let matched = 0;
	const handled = new Set<string>();
	// Several live instances can share one uid (getBulkUsers constructs a fresh
	// Specialuser per call), so the flip and any rollback must reach every matching
	// instance while the save goes through the last-constructed one.
	const toSave = new Map<string, Specialuser[]>();
	for (const inst of liveInstances()) {
		if (inst.uid === uid && holdsCredential(inst.json, dead)) {
			matched++;
			handled.add(inst.uid);
			if (inst.json.loggedin !== false) {
				const group = toSave.get(inst.uid);
				if (group) group.push(inst);
				else toSave.set(inst.uid, [inst]);
			}
		}
	}
	const storedRecord = (raw: unknown) =>
		(raw instanceof Specialuser ? raw.json : raw) as
			{token?: unknown; auth_mode?: unknown} | null | undefined;
	const before = readStoredAccounts();
	for (const instances of toSave.values()) {
		// The save writes the whole record: over a newer login's, it would put the dead token
		// back, and with no record (another tab removed the account) it would re-add it. So it
		// saves only over a record still holding the dead credential; otherwise only these live
		// instances flip, and the store stays as it is. A stored users[uid] that exists but is
		// not an object (corrupt entry) is intentionally left untouched; other readers skip
		// non-objects too.
		const stored = storedRecord(before?.users[uid]);
		const persist = !!stored && typeof stored === "object" && holdsCredential(stored, dead);
		const prevs = instances.map((u) => ({
			loggedin: u.json.loggedin,
			hasAuthMode: "auth_mode" in u.json,
			authMode: u.json.auth_mode,
		}));
		for (const u of instances) {
			u.json.loggedin = false; // raw write: the setter would save mid-loop
			delete u.json.auth_mode;
		}
		try {
			if (persist) instances[instances.length - 1].tryUpdateLocal();
		} catch (e) {
			instances.forEach((u, i) => {
				u.json.loggedin = prevs[i].loggedin; // raw write (see above)
				if (prevs[i].hasAuthMode) u.json.auth_mode = prevs[i].authMode;
			});
			// A non-refusal throw ends the pass on purpose — later groups and the
			// stored-accounts pass stay untouched, and the released 401 latch lets the
			// next attempt redo the whole invalidation.
			throw e;
		}
	}
	const info = readStoredAccounts();
	if (info) {
		for (const [storedUid, raw] of Object.entries(info.users)) {
			if (!raw || typeof raw !== "object") continue;
			if (storedUid !== uid) continue;
			if (handled.has(storedUid)) continue;
			const record = storedRecord(raw);
			if (!record || !holdsCredential(record, dead)) continue;
			matched++;
			if ((raw as {loggedin?: unknown}).loggedin === false) continue;
			try {
				const suser = raw instanceof Specialuser ? raw : new Specialuser(raw);
				delete suser.json.auth_mode;
				suser.loggedin = false;
			} catch {
				delete (raw as {auth_mode?: unknown}).auth_mode;
				(raw as {loggedin?: boolean}).loggedin = false;
				try {
					saveAccounts(serialiseForStore(info));
				} catch (e) {
					// E5: a refused save warns — it never throws out of the 401 path.
					console.warn("machloket: account invalidation could not persist:", e);
				}
			}
		}
	}
	return matched > 0;
}
/** The account the app boots: this tab's pick while that account exists, else the stored
 * default. A session-only sign-in leaves its pick behind after the reload drops the account. */
export function bootAccountId(info: {currentuser?: string | null; users: Record<string, unknown>}) {
	const pick = sessionStorage.getItem("currentuser");
	if (pick && Object.hasOwn(info.users, pick) && isValidAccount(info.users[pick])) return pick;
	if (
		info.currentuser &&
		Object.hasOwn(info.users, info.currentuser) &&
		isValidAccount(info.users[info.currentuser])
	) {
		return info.currentuser;
	}
	for (const [uid, user] of Object.entries(info.users)) {
		if (isValidAccount(user)) return uid;
	}
	// Nothing bootable. Callers route both "no pick" and "a pick that is not a stored
	// account" to the login page off null (index.ts), so a raw id says nothing null doesn't.
	return null;
}
/** The account a booted tab runs, of the list it holds: its own pick while the list has that
 * account, else the list's default. The two differ in a tab that booted its pick: the list's
 * default is the stored one as the page loaded it, and only an account switch changes it. */
export function runningAccountId(info: {
	currentuser?: string | null;
	users: Record<string, unknown>;
}): string | null {
	const pick = sessionStorage.getItem("currentuser");
	if (pick && Object.hasOwn(info.users, pick)) return pick;
	return info.currentuser ?? null;
}
/** Extracts a rotated auth token (`newToken` preferred over `token`) from an account-update response. */
export function rotatedTokenOf(body: unknown): unknown {
	const rec = body as {newToken?: unknown; token?: unknown} | null | undefined;
	return typeof rec?.newToken === "string" && rec.newToken ? rec.newToken : rec?.token;
}

function requestStoragePersistence(): void {
	// Best-effort persistence hint; Safari/WebKit ephemeral contexts can reject or omit persist().
	try {
		void navigator.storage?.persist?.().catch(() => {});
	} catch {}
}
requestStoragePersistence();

class Directory {
	private static _home?: Promise<Directory>;
	static get home(): Promise<Directory> {
		if (!this._home) {
			const pending = this.createHome().catch((err) => {
				if (this._home === pending) this._home = undefined;
				throw err;
			});
			this._home = pending;
		}
		return this._home;
	}
	handle: FileSystemDirectoryHandle;
	writeWorker?: Worker;
	private constructor(handle: FileSystemDirectoryHandle) {
		this.handle = handle;
	}
	static async createHome(): Promise<Directory> {
		const home = new Directory(await navigator.storage.getDirectory());
		return home;
	}
	async *getAllInDir() {
		for await (const [name, handle] of this.handle.entries()) {
			if (handle instanceof FileSystemDirectoryHandle) {
				yield [name, new Directory(handle)] as [string, Directory];
			} else if (handle instanceof FileSystemFileHandle) {
				yield [name, await handle.getFile()] as [string, File];
			}
		}
	}
	async getRawFileHandler(name: string) {
		return await this.handle.getFileHandle(name);
	}
	async getRawFile(name: string) {
		try {
			return await (await this.handle.getFileHandle(name)).getFile();
		} catch {
			return undefined;
		}
	}
	async getString(name: string): Promise<string | undefined> {
		try {
			return await (await this.getRawFile(name))!.text();
		} catch {
			return undefined;
		}
	}
	initWorker() {
		if (this.writeWorker) return this.writeWorker;
		// This exact form is what Vite recognises and bundles; the build never shipped the
		// literal /utils/dirrWorker.js path this used to name.
		this.writeWorker = new Worker(new URL("./dirrWorker.ts", import.meta.url));
		this.writeWorker.onmessage = (event) => {
			const res = this.wMap.get(event.data[0]);
			this.wMap.delete(event.data[0]);
			if (!res) throw new Error("Res is not defined here somehow");
			res(event.data[1]);
		};
		return this.writeWorker;
	}
	wMap = new Map<number, (input: boolean) => void>();
	async setStringWorker(name: FileSystemFileHandle, value: ArrayBuffer) {
		const worker = this.initWorker();
		const random = Math.random();
		worker.postMessage([name, value, random]);
		return new Promise<boolean>((res) => {
			this.wMap.set(random, res);
		});
	}
	async setString(name: string, value: string): Promise<boolean> {
		const file = await this.handle.getFileHandle(name, {create: true});
		const contents = new TextEncoder().encode(value);

		if (file.createWritable as unknown) {
			const stream = await file.createWritable({keepExistingData: false});
			await stream.write(contents);
			await stream.close();
			return true;
		} else {
			//Curse you webkit!
			return await this.setStringWorker(file, contents.buffer as ArrayBuffer);
		}
	}
	async getDir(name: string) {
		return new Directory(await this.handle.getDirectoryHandle(name, {create: true}));
	}
}

export {Directory};

// Keep in sync with the isMobile check in e2e/fixtures.ts (`openMockChannel`).
function isMobile(): boolean {
	return Boolean(
		/iPhone|iPad|iPod|Android/i.test(navigator.userAgent) ||
		(window.matchMedia && window.matchMedia("(pointer: coarse)").matches),
	);
}
const mobile = isMobile();
const iOS =
	/iPhone|iPad|iPod/i.test(navigator.userAgent) ||
	(navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
export {mobile, iOS};

export function getViewportHeight() {
	return (
		window.visualViewport?.height || document.documentElement.clientHeight || window.innerHeight
	);
}

export function getViewportWidth() {
	return window.visualViewport?.width || document.documentElement.clientWidth || window.innerWidth;
}

/**
 * An entry of `public/instances.json`, the only instance list Machloket reads (never the
 * Spacebar Explorer catalog). `{hostname}` in `url` stands for the host the client was loaded
 * from, so one build reaches the instance from the Deck and from a phone on the LAN.
 */
type LocalInstance = {
	name: string;
	icon?: string;
	description?: string;
	url: string;
};
const localInstancesFetch = fetch(new URL("/instances.json", window.location.origin).href).then(
	async (res) => {
		if (!res.ok) {
			throw new Error("Failed to fetch instances.json");
		}
		const json: unknown = await res.json();
		if (!Array.isArray(json)) throw new Error("instances.json must be an array");
		return json.filter((entry): entry is LocalInstance => {
			const usable = typeof entry?.name === "string" && typeof entry?.url === "string";
			if (!usable) console.error("Skipping an instances.json entry without a name and url:", entry);
			return usable;
		});
	},
);
function iconUrl(icon: string | undefined) {
	if (!icon || !URL.canParse(icon, window.location.origin)) return undefined;
	return new URL(icon, window.location.origin).href;
}
function normalizeLocalInstance(instance: LocalInstance) {
	return {
		name: instance.name,
		description: instance.description,
		descriptionLong: undefined,
		image: iconUrl(instance.icon),
		url: instance.url.replaceAll("{hostname}", window.location.hostname),
		display: true,
		online: undefined,
		uptime: undefined,
		urls: undefined,
	};
}
/** Normalizes the list and indexes each instance's name to its URL, so a typed name resolves. */
export function indexInstances(json: LocalInstance[]) {
	const list = json.map(normalizeLocalInstance);
	for (const instance of list) {
		const name = instance.name.toLowerCase();
		if (name !== instance.url.toLowerCase()) stringURLMap.set(name, instance.url);
	}
	return list;
}
// Never rejects, and never waits on translations: instance lookups settle even if they fail to load.
const instancesIndexed = localInstancesFetch.then(indexInstances).catch((e) => {
	console.error("Couldn't load the instance list:", e);
	return [];
});
// Never rejects: a missing or broken list leaves the picker empty instead of stalling it.
export const instancefetch = instancesIndexed.then(async (list) => {
	await I18n.done;
	instances = list;
	instancesLoaded = true;
});

const stringURLMap = new Map<string, string>();

export interface InstanceUrls {
	admin?: string;
	api: string;
	cdn: string;
	gateway: string;
	wellknown: string;
	/** Whether the instance's discovery (`/policies/instance/domains`) offers this client
	 * origin cookie sessions. Absent when discovery didn't answer: a refresh then keeps the
	 * stored value (keepAuthCookie). */
	authCookie?: boolean;
}

/**
 * Whether `found` keeps the account's API and gateway on the origins it signed in to: the
 * token goes wherever those two point. An unparseable URL counts as a different origin.
 */
function sameTokenOrigins(stored: InstanceUrls, found: InstanceUrls): boolean {
	try {
		return (["api", "gateway"] as const).every(
			(key) => new URL(String(found[key])).origin === new URL(String(stored[key])).origin,
		);
	} catch {
		return false;
	}
}

/**
 * An account's URLs after its instance's own well-known was read again: `found`'s URLs, unless
 * the lookup failed or moved the API or gateway to another origin — the token would follow
 * them there, so an instance that really moved needs a fresh sign-in. The stored well-known
 * (where the account signed in) stays. The CDN may move: only ever read `found` from the
 * account's own well-known (or instance-list entry), never a broader one. The check is by
 * origin, the web's own boundary: instances served from different paths of one origin are
 * not told apart.
 */
export function adoptRediscovered<T extends InstanceUrls>(
	stored: T,
	found: InstanceUrls | null,
): T {
	if (!found || !sameTokenOrigins(stored, found)) return stored;
	return {...stored, ...found, wellknown: stored.wellknown};
}

export interface InstanceInfo extends InstanceUrls {
	value: string;
}

/** Resolves `str` to its instance's URLs. Pass `{discoverAuthCookie: true}` when the caller
 * uses or stores `authCookie` (login/register pick, stored-account refresh, moved-domain
 * recovery); other callers skip the extra `/policies/instance/domains` round-trip and leave
 * `cookieModeHosts` untouched. */
export async function getapiurls(
	str: string,
	opts?: {discoverAuthCookie?: boolean},
): Promise<InstanceUrls | null> {
	const urls = await resolveApiUrls(str);
	if (!urls) return null;
	if (opts?.discoverAuthCookie) {
		const authCookie = await discoverAuthCookie(urls.api);
		if (authCookie !== undefined) urls.authCookie = authCookie;
		if (authCookie) cookieModeHosts.add(cookieSlot(urls.api));
	}
	return urls;
}

/** A refreshed discovery that got no `authCookie` answer keeps the one `old` had. `old` also
 * accepts the stored-record serverurls shape (`Record<string, any>` — what the
 * hasServerurlsObject guard narrows to): only the authCookie flag is read off it. */
export function keepAuthCookie<T extends InstanceUrls>(
	fresh: T,
	old: InstanceUrls | Record<string, any> | undefined,
): T {
	if (fresh.authCookie === undefined && old?.authCookie !== undefined) {
		fresh.authCookie = old.authCookie;
	}
	return fresh;
}

/** A shorter budget than the well-known's: the URLs are already known, and a login must not
 * wait 30 s on a flag. */
const AUTH_COOKIE_DISCOVERY_MS = 5000;
/** Discovery's `authCookie` for the instance at `api`: true or false when it answered, undefined
 * when it didn't (an error status, no answer or a body that isn't our JSON). Its own request,
 * though getApiUrlsV2 reads the same route: that one asks the base before resolution, and
 * checkURLs may then swap the URLs; the flag must come from the API the account will use. That
 * API is already resolved, so apiFetch's refused redirect is right here (unlike discoveryJson). */
async function discoverAuthCookie(api: string): Promise<boolean | undefined> {
	try {
		const res = await apiFetch(trimTrailingSlashes(api) + "/policies/instance/domains", undefined, {
			timeoutMs: AUTH_COOKIE_DISCOVERY_MS,
		});
		if (!res.ok) return undefined;
		const body: unknown = await res.json();
		if (!body || typeof body !== "object" || Array.isArray(body)) return undefined;
		return (body as {authCookie?: unknown}).authCookie === true;
	} catch {
		return undefined;
	}
}

async function resolveApiUrls(str: string): Promise<InstanceUrls | null> {
	str = str.trim();
	if (!str) return null;

	console.info("Attempting to fetch .well-known's for", str);

	// Override first:
	let urls: InstanceUrls | null = await getInstanceInfo(str);
	if (urls) return urls;

	// Otherwise, fall back to looking it up...
	const v2 = await getApiUrlsV2Result(str);
	if (v2 === "rejected") return null;
	if (v2) return v2;
	return await getApiUrlsV1(str);
}

//region Instance list
export async function getInstanceInfo(str: string): Promise<InstanceInfo | null> {
	// The name index fills when the list loads; an empty or failed list still settles.
	await instancesIndexed;

	console.info("Checking if we already know", str, "in our instance lists:", {
		stringURLMap,
	});

	if (stringURLMap.has(str.toLowerCase())) {
		// The resolver, not getapiurls: the outer getapiurls runs discovery once for both.
		return (await resolveApiUrls(stringURLMap.get(str.toLowerCase())!)) as InstanceInfo;
	}

	return null;
}
//endregion

//region Well-Known v2
/** Instance discovery's GET: answers within the API budget or throws. Redirects are followed
 * (raw fetch, not apiFetch): a well-known may redirect (spacebar.chat's adds a trailing slash),
 * and no token rides along. The timer covers the body read too. */
async function discoveryJson(url: string): Promise<unknown> {
	const controller = new AbortController();
	const timer = setTimeout(() => controller.abort(), API_TIMEOUT_MS);
	try {
		return await (await fetch(url, {signal: controller.signal})).json();
	} finally {
		clearTimeout(timer);
	}
}

function asRecord(value: unknown): Record<string, unknown> | null {
	return value !== null && typeof value === "object" && !Array.isArray(value)
		? (value as Record<string, unknown>)
		: null;
}

function baseUrlOf(value: unknown): string | undefined {
	const rec = asRecord(value);
	return typeof rec?.baseUrl === "string" ? rec.baseUrl : undefined;
}

async function getApiUrlsV2Result(str: string): Promise<InstanceUrls | "rejected" | null> {
	if (!URL.canParse(str)) {
		console.log("getApiUrlsV2:", str, "is not a parseable url");
		return null;
	}
	str = trimTrailingSlashes(str);
	try {
		const info = asRecord(await discoveryJson(str + "/.well-known/spacebar/client"));
		const apiBase = baseUrlOf(info?.api);
		const gatewayBase = baseUrlOf(info?.gateway);
		const cdnBase = baseUrlOf(info?.cdn);
		if (!apiBase || !gatewayBase || !cdnBase) {
			throw new TypeError("missing well-known v2 baseUrl fields");
		}
		let urls: InstanceUrls = {
			admin: baseUrlOf(info?.admin),
			api: apiBase + "/api/v9", //We don't support anything other than v9
			gateway: gatewayBase,
			cdn: cdnBase,
			wellknown: str,
		};
		const check = await checkURLs(str, urls);
		if (check === null) return "rejected";
		if (check) {
			urls = check;
		}
		return urls;
	} catch (e) {
		console.log("No .well-known v2 for", str, (e as Error).message);
		return null;
	}
}

export async function getApiUrlsV2(str: string): Promise<InstanceUrls | null> {
	const result = await getApiUrlsV2Result(str);
	return result === "rejected" ? null : result;
}
//endregion

//region Well-Known v1
/** The /ping budget for instance checks: an unreachable instance must read as absent, not
 * hang the lookup forever. */
export const pingTimeoutMs = 10_000;

/** The /ping response inside the budget, or null once it passed: an abort and a network
 * failure both read as absent. (Exported for the pingGuard tests.) The budget is a
 * parameter with the module default, so tests can wait out a short real budget instead of
 * the production 10 s (fake timers are ruled out: see pingGuard.test.ts). Note: `budgetMs <= 0`
 * disables `apiFetch`'s timeout, so callers must pass a positive budget to keep the hang guard. */
export async function pingResponse(
	api: URL | string,
	budgetMs: number = pingTimeoutMs,
): Promise<Response | null> {
	const base = api.toString();
	try {
		return await apiFetch(base + (base.endsWith("/") ? "" : "/") + "ping", {
			timeoutMs: budgetMs,
		});
	} catch {
		return null;
	}
}

/** Whether an instance's API answers /ping, inside the budget. (Exported for the pingGuard
 * tests.) */
export async function pingOK(
	api: URL | string,
	budgetMs: number = pingTimeoutMs,
): Promise<boolean> {
	return (await pingResponse(api, budgetMs))?.ok === true;
}

/**
 * this function checks if a string is an instance, it'll either return the API urls or null
 * (exported for the pingGuard tests)
 */
export async function checkURLs(
	wellknown: string,
	urls: InstanceUrls,
	budgetMs: number = pingTimeoutMs,
) {
	if (isLoopback(urls.api) !== isLoopback(wellknown)) {
		return new Promise<InstanceUrls | null>(async (res) => {
			// goAbove: the caller may have raised its own layer (the login dialog sits at
			// z-index 200, the reconnect splash at 110); at .background's default 102 this
			// dialog opens underneath it — invisible, unclickable, and the check waits on a
			// prompt the user cannot see or click (seen live 2026-10-16).
			const menu = new Dialog("", {goAbove: true});
			const options = menu.float.options;
			options.addMDText(new MarkDown(I18n.incorrectURLS(), undefined));
			const opt = options.addOptions("", {ltr: true});
			let clicked = false;
			opt.addButtonInput("", I18n.yes(), async () => {
				if (clicked) return;
				clicked = true;
				try {
					const temp = new URL(wellknown);
					const newOrigin = temp.hostname;
					const protocol = temp.protocol;
					const tempurls = {
						api: new URL(urls.api),
						cdn: new URL(urls.cdn),
						gateway: new URL(urls.gateway),
						wellknown: new URL(urls.wellknown),
					};
					tempurls.api.host = newOrigin;
					tempurls.api.protocol = protocol;

					tempurls.cdn.host = newOrigin;
					tempurls.cdn.protocol = protocol;

					tempurls.gateway.host = newOrigin;
					tempurls.gateway.protocol = temp.protocol === "http:" ? "ws:" : "wss:";

					tempurls.wellknown.host = newOrigin;
					tempurls.wellknown.protocol = protocol;
					// Setting `host` without a port keeps the old (loopback) one: take the site's own port.
					for (const url of Object.values(tempurls)) url.port = temp.port;

					if (!(await pingOK(tempurls.api, budgetMs))) {
						res(null);
						menu.hide();
						return;
					}
					res({
						api: tempurls.api.toString(),
						cdn: tempurls.cdn.toString(),
						gateway: tempurls.gateway.toString(),
						wellknown: tempurls.wellknown.toString(),
					});
					menu.hide();
				} catch {
					res(null);
					menu.hide();
				}
			});
			const no = opt.addButtonInput("", I18n.no(), async () => {
				if (clicked) return;
				clicked = true;
				try {
					if (!(await pingOK(urls.api, budgetMs))) {
						res(null);
						menu.hide();
						return;
					}
				} catch {
					res(null);
					menu.hide();
					return;
				}
				res(urls);
				menu.hide();
			});
			const span = document.createElement("span");
			options.addHTMLArea(span);
			const t = setInterval(() => {
				if (!document.contains(span)) {
					clearInterval(t);
					no.onClick();
				}
			}, 100);
			menu.show();
		});
	}
	return undefined;
}
export async function getApiUrlsV1(str: string): Promise<InstanceUrls | null> {
	function appendApi(path: string) {
		return /(?:^|\/)api(?:\/|$)/i.test(path)
			? path
			: path.endsWith("/")
				? path + "api"
				: path + "/api";
	}
	// `localhost:3001` parses as a URL (scheme `localhost:`), so a parse alone doesn't say the
	// address names a web scheme.
	if (!URL.canParse(str) || !/^https?:\/\//i.test(str)) {
		await instancesIndexed;
		const val = stringURLMap.get(str.toLowerCase());
		if (val) {
			str = val;
		} else if (!/^https?:\/\//i.test(str)) {
			str = (isLoopback("http://" + str) ? "http://" : "https://") + str;
		}
	}
	str = trimTrailingSlashes(str);
	let api: string;
	try {
		const info = asRecord(await discoveryJson(`${str}/.well-known/spacebar`));
		if (typeof info?.api !== "string") throw new TypeError("missing well-known v1 api");
		api = trimTrailingSlashes(info.api);
	} catch {
		api = str;
	}
	if (!URL.canParse(api)) {
		return null;
	}
	const url = new URL(api);
	let urls: undefined | InstanceUrls;
	function fixApi() {
		if (!urls) return;
		urls = {
			wellknown: trimTrailingSlashes(urls.wellknown),
			api: trimTrailingSlashes(urls.api),
			cdn: trimTrailingSlashes(urls.cdn),
			gateway: trimTrailingSlashes(urls.gateway),
		};
	}

	try {
		const info = asRecord(
			await discoveryJson(`${url.origin}${appendApi(url.pathname)}/policies/instance/domains`),
		);
		if (
			typeof info?.apiEndpoint !== "string" ||
			typeof info?.gateway !== "string" ||
			typeof info?.cdn !== "string"
		) {
			throw new TypeError("missing domains fields");
		}
		const apiurl = new URL(info.apiEndpoint);
		urls = {
			api: apiurl.origin + appendApi(apiurl.pathname),
			gateway: info.gateway,
			cdn: info.cdn,
			wellknown: str,
		};
		fixApi();
	} catch {
		// No domains answer; urls stays unset and the caller falls back.
	}
	if (urls) {
		const check = await checkURLs(str, urls);
		if (check === null) return null;
		if (check) {
			urls = check;
		}
		//*/
		try {
			if (!(await pingOK(urls.api))) {
				return null;
			}
		} catch {
			return null;
		}
		return urls;
	}
	return null;
}
//endregion

async function isAnimated(src: string) {
	try {
		src = new URL(src).pathname;
	} catch {}
	return (
		src.endsWith(".apng") ||
		src.endsWith(".gif") ||
		src.split("/").at(-1)?.startsWith("a_") ||
		src.includes("avatar-decoration-presets")
	);
}
const staticImgMap = new Map<string, string | Promise<string | undefined>>();

/** Validates an image URL before assigning it to `img.src`: resolves relative paths against
 * `location.href` and admits only http(s) and blob URLs. */
export function safeImgUrl(raw: string): string | null {
	if (!raw || !URL.canParse(raw, location.href)) return null;
	const parsed = new URL(raw, location.href);
	return parsed.protocol === "http:" || parsed.protocol === "https:" || parsed.protocol === "blob:"
		? parsed.href
		: null;
}

const removeAniToken = new WeakMap<HTMLElement, symbol>();

export async function removeAni(elm: HTMLElement, time = 500) {
	const token = Symbol();
	removeAniToken.set(elm, token);
	elm.classList.add("removeElm");
	const ani = elm.getAnimations();
	let timer: ReturnType<typeof setTimeout> | undefined;
	try {
		await Promise.race([
			Promise.all(
				ani.map((a) =>
					a.finished.catch((err) => {
						if (!(err instanceof DOMException && err.name === "AbortError")) throw err;
					}),
				),
			),
			new Promise<void>((res) => {
				timer = setTimeout(res, time);
			}),
		]);
		if (
			removeAniToken.get(elm) === token &&
			elm.classList.contains("removeElm") &&
			document.contains(elm)
		) {
			elm.remove();
		}
	} finally {
		clearTimeout(timer);
		if (removeAniToken.get(elm) === token) removeAniToken.delete(elm);
	}
}
export type safeImg = HTMLImageElement & {
	setSrcs: (nsrc: string, nstaticsrc?: string | void) => void;
	isAnimated: () => Promise<boolean>;
	getAnimateMode: () => Promise<string>;
	setPaused: (paused: boolean, onStateChange?: (paused: boolean) => void) => void;
	isPendingSource: () => boolean;
};
export function createImg(
	src: string | undefined,
	staticsrc: string | void,
	elm: HTMLElement | void,
	type: "gif" | "icon" = "gif",
	focusableOnHover = false,
): safeImg {
	const aniOpt = animatePrefs.getMode(type).then(effectiveAnimateMode);
	const img = document.createElement("img");
	img.loading = "lazy";
	img.decoding = "async";
	const target = elm || img;
	let rev = 0;
	let committedRev = 0;
	let committedSrc: string | undefined;
	let pendingNext = false;
	let hovered = false;
	let focused = false;
	let userPaused = false;
	let ownsTabIndex = false;
	let ownsRole = false;
	let onPauseSync: ((paused: boolean) => void) | undefined;

	img.addEventListener("error", () => {
		img.classList.add("error");
		if (userPaused && !staticsrc && !pendingNext) {
			userPaused = false;
			onPauseSync?.(false);
		}
	});
	// createImg owns the error class: any successful load clears it so callers don't need
	// per-site once-only load listeners that linger if a fallback also fails.
	img.addEventListener("load", () => {
		img.classList.remove("error");
	});

	// Skipping identical URLs avoids redundant reloads/flicker; audited callers only pass distinct
	// URLs (CDN refresh, avatar/banner change, fallback) and never retry a failed load at the same URL.
	const setImgSrc = (raw: string) => {
		const safe = safeImgUrl(raw);
		if (safe && img.src !== safe) img.src = safe;
	};

	const isShowingSrc = (expectedSrc: string): boolean => {
		const expectedAbs = safeImgUrl(expectedSrc);
		if (!expectedAbs) return false;
		if (img.src !== expectedAbs) return false;
		if (img.currentSrc && img.currentSrc !== expectedAbs) return false;
		return true;
	};

	const wantsStill = (mode: string): boolean =>
		(mode !== "always" || userPaused) && !(mode === "hover" && (hovered || focused));

	const captureStaticSrc = async (targetSrc: string): Promise<string | undefined> => {
		const cached = staticImgMap.get(targetSrc);
		if (cached) return await cached;
		if (
			!img.complete ||
			img.naturalWidth === 0 ||
			img.naturalHeight === 0 ||
			!isShowingSrc(targetSrc)
		) {
			return undefined;
		}
		const promise = (async (): Promise<string | undefined> => {
			try {
				const c = new OffscreenCanvas(img.naturalWidth, img.naturalHeight);
				const ctx = c.getContext("2d");
				if (!ctx) return undefined;
				ctx.drawImage(img, 0, 0);
				const blob = await c.convertToBlob();
				return URL.createObjectURL(blob);
			} catch {
				return undefined;
			}
		})();
		staticImgMap.set(targetSrc, promise);
		const result = await promise;
		if (!result && staticImgMap.get(targetSrc) === promise) {
			staticImgMap.delete(targetSrc);
		}
		return result;
	};

	// Runs after the Promise.all microtask in applySrc: callers (embed.fillImage, file.getHTML)
	// append img to its wrapper synchronously after createImg, so parentElement.closest sees the
	// local wrapper, though an ancestor attached only asynchronously later would not be seen here.
	// A covered panel doesn't count: it can take the focus only until its reveal, and what it
	// holds is inert until then.
	const syncFocusability = (animated: boolean, mode: string) => {
		if (focusableOnHover && animated && mode === "hover") {
			const hasFocusableAncestor = Boolean(
				img.parentElement?.closest(
					"a[href], button, [tabindex]:not([tabindex='-1'], .componentSpoiler)",
				),
			);
			if (target.tabIndex < 0 && img.tabIndex < 0 && !hasFocusableAncestor) {
				img.tabIndex = 0;
				ownsTabIndex = true;
				if (img.onclick && !img.hasAttribute("role")) {
					img.setAttribute("role", "button");
					ownsRole = true;
				}
			}
		} else if (ownsTabIndex) {
			img.removeAttribute("tabindex");
			ownsTabIndex = false;
			if (ownsRole) {
				img.removeAttribute("role");
				ownsRole = false;
			}
		}
	};

	const applySrc = (nsrc: string | undefined, nstaticsrc: string | void, isUpdate: boolean) => {
		const myRev = ++rev;
		src = nsrc;
		staticsrc = nstaticsrc;
		pendingNext = isUpdate && Boolean(nsrc);
		if (!nsrc) {
			committedRev = myRev;
			committedSrc = undefined;
			img.classList.remove("animatedGif");
			syncFocusability(false, "never");
			return;
		}
		void (async () => {
			const [animated, mode] = await Promise.all([isAnimated(nsrc), aniOpt]);
			if (myRev !== rev) return;
			pendingNext = false;
			committedRev = myRev;
			committedSrc = nsrc;
			if (animated) {
				img.crossOrigin = "anonymous";
				img.classList.add("animatedGif");
			} else {
				img.removeAttribute("crossorigin");
				img.classList.remove("animatedGif");
			}
			syncFocusability(animated, mode);
			setImgSrc(wantsStill(mode) ? staticsrc || nsrc : nsrc);
		})();
	};

	applySrc(src, staticsrc, false);

	img.addEventListener("load", async () => {
		const myRev = rev;
		const mySrc = src;
		if (committedRev !== myRev || committedSrc !== mySrc || !mySrc || !isShowingSrc(mySrc)) return;
		const mode = await aniOpt;
		if (myRev !== rev || committedRev !== myRev || !isShowingSrc(mySrc)) return;
		if (mode === "always" && !userPaused) return;
		if ((await isAnimated(mySrc)) && !staticsrc) {
			if (myRev !== rev || committedRev !== myRev || !isShowingSrc(mySrc)) return;
			const captured = await captureStaticSrc(mySrc);
			if (myRev !== rev || committedRev !== myRev) return;
			if (!captured) {
				if (mode === "always" && userPaused) {
					userPaused = false;
					onPauseSync?.(false);
				}
				return;
			}
			staticsrc = captured;
			if (wantsStill(mode) && !isShowingSrc(staticsrc)) {
				setImgSrc(staticsrc);
			}
		}
	});

	const syncInteraction = async () => {
		const myRev = rev;
		const mySrc = committedSrc;
		if (committedRev !== myRev || !mySrc) return;
		const mode = await aniOpt;
		if (myRev !== rev || committedRev !== myRev) return;
		if (mode === "hover") {
			if (hovered || focused) {
				if (!isShowingSrc(mySrc)) setImgSrc(mySrc);
			} else if (staticsrc && !isShowingSrc(staticsrc)) {
				setImgSrc(staticsrc);
			}
		}
	};

	target.addEventListener("mouseover", () => {
		hovered = true;
		void syncInteraction();
	});
	target.addEventListener("mouseleave", () => {
		hovered = false;
		void syncInteraction();
	});
	const onFocusIn = () => {
		focused = true;
		void syncInteraction();
	};
	const onFocusOut = (e: FocusEvent) => {
		if (e.relatedTarget instanceof Node && target.contains(e.relatedTarget)) return;
		focused = false;
		void syncInteraction();
	};
	target.addEventListener("focusin", onFocusIn);
	target.addEventListener("focusout", onFocusOut);

	return Object.assign(img, {
		setSrcs: (nsrc: string, nstaticsrc?: string | void) => {
			applySrc(nsrc, nstaticsrc, true);
		},
		isAnimated: async () => {
			return !!(src && (await isAnimated(src)));
		},
		getAnimateMode: () => aniOpt,
		setPaused: (paused: boolean, onStateChange?: (paused: boolean) => void) => {
			if (onStateChange) onPauseSync = onStateChange;
			userPaused = paused;
			const myRev = rev;
			const mySrc = committedSrc;
			if (committedRev !== myRev || !mySrc) return;
			void (async () => {
				const mode = await aniOpt;
				if (myRev !== rev || committedRev !== myRev || mode !== "always") return;
				if (paused) {
					if (!staticsrc) {
						if (
							!img.complete ||
							img.naturalWidth === 0 ||
							img.naturalHeight === 0 ||
							!isShowingSrc(mySrc)
						) {
							return;
						}
						const captured = await captureStaticSrc(mySrc);
						if (myRev !== rev || committedRev !== myRev || !userPaused) return;
						if (!captured) {
							userPaused = false;
							onPauseSync?.(false);
							return;
						}
						staticsrc = captured;
					}
					if (staticsrc && !isShowingSrc(staticsrc)) setImgSrc(staticsrc);
				} else if (!isShowingSrc(mySrc)) {
					setImgSrc(mySrc);
				}
			})();
		},
		isPendingSource: () => pendingNext,
	});
}

/**
 * Resolves `instance` (a URL or a listed instance's name) to its URLs, or undefined if it isn't
 * a reachable instance. It leaves the UI alone: checks can finish out of order, so only the
 * caller knows whether this result is still the one to show.
 */
async function checkInstance(instance: string): Promise<InstanceInfo | undefined> {
	try {
		await instancefetch;
		const instanceinfo = (await getapiurls(instance, {
			discoverAuthCookie: true,
		})) as InstanceInfo | null;
		if (!instanceinfo) return undefined;
		instanceinfo.value = instance;
		return instanceinfo;
	} catch {
		return undefined;
	}
}
{
	//TODO look at this and see if this can be made less hacky :P
	const originalFetch = window.fetch;
	window.fetch = function (input: RequestInfo | URL, init?: RequestInit) {
		const url = new URL(input instanceof Request ? input.url : input, window.location.href);
		const credentials = credentialsFor(url, init, apiDoms, cookieModeHosts);
		if (credentials !== undefined && init?.credentials === undefined) {
			init = {...init, credentials};
		}
		// The boundary catch: a raw-fetch caller's tagged headers keep their credential only on
		// the account's own API origin, as apiFetch already enforces on its own sends. A
		// re-wrapped copy (`new Headers(tagged)`, `new Request(url, {headers})`) copies string
		// entries and reads as untagged — and untagged headers pass UNCHANGED, the credential
		// is not stripped cross-origin — so a raw-fetch caller must pass the tagged headers
		// object itself.
		if (init !== undefined) {
			init = guardCredential(input, init);
		}

		return originalFetch(input, init);
	};
}
export {checkInstance};

export type UpdateCheckResult = "updated" | "upToDate" | "timedOut" | "unavailable";

export class SW {
	static worker: undefined | ServiceWorker;
	static registration: ServiceWorkerRegistration;
	static port?: MessagePort;
	private static startPromise?: Promise<void>;
	private static starting = false;
	static init() {
		SW.setMode(getLocalSettings().serviceWorkerMode);
		const port = new MessageChannel();
		SW.worker?.postMessage(
			{
				code: "port",
				port: port.port2,
			},
			[port.port2],
		);
		this.port = port.port1;
		this.port.onmessage = (e) => {
			this.handleMessage(e.data);
		};
		window.addEventListener("beforeunload", () => {
			this.postMessage({code: "close"});
			port.port1.close();
		});
		this.postMessage({code: "ping"});
		this.postMessage({code: "isDev", dev: getDeveloperSettings().cacheSourceMaps});
		this.captureEvent("updates", (update, stop) => {
			this.needsUpdate ||= update.updates;
			if (update.updates) {
				stop();
				void import("./assetCache.js").then(({refreshStylesheetsForUpdate}) =>
					refreshStylesheetsForUpdate(),
				);
				const updateIcon = document.getElementById("updateIcon");
				if (updateIcon) {
					updateIcon.hidden = false;
				}
			}
		});
	}
	static traceInit() {
		getBulkUsers();
	}
	static needsUpdate = false;
	private static async deliverMessage(message: messageTo): Promise<boolean> {
		if (!("serviceWorker" in navigator)) return false;
		if (!this.port) {
			// The default mode registers no worker (and switching back to it closes the port),
			// so no port will arrive: return immediately instead of waiting.
			if (getLocalSettings().serviceWorkerMode == ServiceWorkerMode.Unregistered) return false;
			// Wait for an in-flight start() to settle rather than polling forever if registration fails.
			if (this.startPromise) {
				await this.startPromise;
			}
		}
		const port = this.port;
		if (!port) return false;
		port.postMessage(message);
		return true;
	}
	static async postMessage(message: messageTo): Promise<void> {
		await this.deliverMessage(message);
	}
	static eventListeners = new Map<
		messageFrom["code"],
		Set<(y: messageFrom, remove: () => void) => void>
	>();
	static captureEvent<X extends messageFrom["code"]>(
		name: X,
		fucny: (y: Extract<messageFrom, {code: X}>, remove: () => void) => void,
	) {
		let sett = this.eventListeners.get(name);
		if (!sett) {
			sett = new Set();
			this.eventListeners.set(name, sett);
		}
		sett.add(fucny as () => void);
	}
	static uncaptureEvent<X extends messageFrom["code"]>(
		name: X,
		fucny: (y: Extract<messageFrom, {code: X}>, remove: () => void) => void,
	) {
		let sett = this.eventListeners.get(name);
		if (!sett) return;
		sett.delete(fucny as () => void);
	}
	static async handleMessage(message: messageFrom) {
		const sett = this.eventListeners.get(message.code);
		if (sett) {
			for (const thing of sett) {
				thing(message, () => {
					this.uncaptureEvent(message.code, thing);
				});
			}
		}
		switch (message.code) {
			case "close": {
				for (const thing of await navigator.serviceWorker.getRegistrations()) {
					await thing.unregister();
				}
				await this.start();
				this.postMessage({code: "replace"});
				break;
			}
			case "closing": {
				await this.start();
				break;
			}
			case "updates": {
				break;
			}
			case "isValid": {
			}
		}
	}

	static async isValid(url: string): Promise<boolean> {
		return new Promise((res) => {
			let settled = false;
			const finish = (valid: boolean) => {
				if (settled) return;
				settled = true;
				clearTimeout(timer);
				this.uncaptureEvent("isValid", listener);
				res(valid);
			};
			const listener = (e: Extract<messageFrom, {code: "isValid"}>) => {
				if (e.url === url) {
					finish(e.valid);
				}
			};
			const timer = setTimeout(() => finish(false), 5_000);
			this.captureEvent("isValid", listener);
			void this.deliverMessage({code: "isValid", url}).then((sent) => {
				if (!sent) finish(false);
			});
		});
	}
	static async checkUpdates(): Promise<UpdateCheckResult> {
		if (this.needsUpdate) return "updated";
		return new Promise((res) => {
			let settled = false;
			const finish = (result: UpdateCheckResult) => {
				if (settled) return;
				settled = true;
				clearTimeout(timer);
				this.uncaptureEvent("updates", listener);
				res(result);
			};
			const listener = (update: Extract<messageFrom, {code: "updates"}>) => {
				finish(update.updates ? "updated" : "upToDate");
			};
			const timer = setTimeout(() => finish("timedOut"), 60_000);
			this.captureEvent("updates", listener);
			void this.deliverMessage({code: "CheckUpdate"}).then((sent) => {
				if (!sent) finish("unavailable");
			});
		});
	}
	/**
	 * A module worker: Vite emits service.ts as an ES module (dev and build), whose `export {}`
	 * is a syntax error in a classic worker. Browsers without module service workers fail this
	 * registration and run without one.
	 *
	 * `notificationsOnly` registers it as a worker that leaves fetches and caches alone
	 * (service.ts reads the query).
	 */
	static register(notificationsOnly = false) {
		const url = notificationsOnly ? "/service.js?notifications" : "/service.js";
		return navigator.serviceWorker.register(url, {scope: "/", type: "module"});
	}
	/**
	 * The registration that shows notifications where the page may not construct them
	 * (Android Chrome). The default mode starts no worker, so it gets a notifications-only one;
	 * the other modes' worker (start) serves. Rejects rather than waiting forever (not
	 * `navigator.serviceWorker.ready`, which never settles without a worker and, once settled,
	 * keeps answering with a registration that may since have been unregistered).
	 */
	static async notificationRegistration(): Promise<ServiceWorkerRegistration> {
		let registration = await navigator.serviceWorker.getRegistration();
		if (!registration) {
			if (getLocalSettings().serviceWorkerMode != ServiceWorkerMode.Unregistered) {
				throw new Error("No service worker is running to show the notification");
			}
			registration = await SW.register(true);
		}
		const worker = registration.installing ?? registration.waiting;
		if (!registration.active && worker) {
			await new Promise<void>((res, rej) => {
				const timeout = setTimeout(
					() => rej(new Error("The service worker didn't activate in time")),
					10_000,
				);
				worker.addEventListener("statechange", () => {
					if (worker.state === "activated") {
						clearTimeout(timeout);
						res();
					} else if (worker.state === "redundant") {
						clearTimeout(timeout);
						rej(new Error("The service worker didn't activate"));
					}
				});
			});
		}
		return registration;
	}
	static async start() {
		if (!("serviceWorker" in navigator)) return;

		// If it's registered, it handles CDN caching regardless of settings.
		if (getLocalSettings().serviceWorkerMode == ServiceWorkerMode.Unregistered) return;
		this.starting = true;
		const run = (async () => {
			try {
				const registration = await SW.register();
				// If the user switched back to Unregistered while register() was pending,
				// abort instead of wiring up a port for a worker they asked to remove.
				if (getLocalSettings().serviceWorkerMode == ServiceWorkerMode.Unregistered) {
					SW.worker = undefined;
					SW.port = undefined;
					void registration.unregister();
					return;
				}
				let serviceWorker: ServiceWorker | undefined;
				if (registration.installing) {
					serviceWorker = registration.installing;
					console.log("Service worker: installing");
				} else if (registration.waiting) {
					serviceWorker = registration.waiting;
					console.log("Service worker: waiting");
				} else if (registration.active) {
					serviceWorker = registration.active;
					console.log("Service worker: active");
				}
				SW.registration = registration;
				if (!serviceWorker) {
					SW.worker = undefined;
					SW.port = undefined;
					return;
				}
				SW.worker = serviceWorker;
				SW.init();
				console.log("Service worker state changed:", serviceWorker.state);
				serviceWorker.addEventListener("statechange", (_) => {
					console.log("Service worker state changed:", serviceWorker.state);
				});
			} catch (e) {
				// E.g. a browser without module service workers: run without one.
				console.error("Service worker registration failed:", e);
				SW.worker = undefined;
				SW.port = undefined;
			} finally {
				this.starting = false;
			}
		})();
		this.startPromise = run;
		await run;
	}
	static setMode(mode: ServiceWorkerMode) {
		const localSettings = getLocalSettings();
		localSettings.serviceWorkerMode = mode;
		setLocalSettings(localSettings);
		if (this.worker) {
			this.worker.postMessage({data: mode, code: "setMode"});
		}

		if (mode === ServiceWorkerMode.Unregistered) {
			this.port?.postMessage({code: "close"});
			this.port?.close();
			this.port = undefined;
			this.worker = undefined;
			this.registration?.unregister().then((r) => console.log("Service worker unregistered:", r));
		} else if (!this.worker && !this.starting) {
			void this.start();
		}
	}

	static forceClear() {
		if (this.worker) {
			this.worker.postMessage({code: "ForceClear"});
		}
	}
}
/** Drops the attachments the worker cached and its list of their URLs. The page deletes them
 * itself, so they're gone before it moves on whether or not a worker is running; a running one
 * is told too, as it holds the list in memory and would save it again. Not awaited: with no
 * port yet, the message waits for one. Never rejects: the account is already off the device
 * when this runs, and a cache the browser won't touch (a storage error, some private modes)
 * can't make its logout or deletion fail. Each step is tried on its own and a failure logged. */
async function forgetCachedFiles(): Promise<void> {
	void SW.postMessage({code: "clearCdnCache"});
	// Missing outside a secure context (no worker there either).
	if (!globalThis.caches) return;
	try {
		await caches.delete("cdn");
	} catch (error) {
		console.error("Couldn't clear the cached attachments:", error);
	}
	try {
		if (await caches.has("save")) await (await caches.open("save")).delete("/save");
	} catch (error) {
		console.error("Couldn't clear the list of cached attachments:", error);
	}
}
SW.start();
let installPrompt: Event | undefined = undefined;
window.addEventListener("beforeinstallprompt", (event) => {
	event.preventDefault();
	installPrompt = event;
});
export function installPGet() {
	return installPrompt;
}

export function getInstances() {
	return instances ?? [];
}

/**
 * The instance a new login starts on: the first usable listed one whose scheme matches the
 * page's, else the first usable one. Valid once `instancefetch` settles.
 */
export function getDefaultInstanceUrl(protocol = window.location.protocol): string | undefined {
	// Same scheme as the page: an https page can't call an http instance (mixed content), and
	// an http page is usually where the https address isn't reachable (the Deck itself).
	let fallback: string | undefined;
	for (const instance of getInstances()) {
		const url = instance.url || instance.urls?.wellknown;
		if (instance.display === false || instance.online === false || !url) continue;
		if (URL.canParse(url) && new URL(url).protocol === protocol) return url;
		fallback ??= url;
	}
	return fallback;
}

/**
 * The instance last picked on this browser's login page (`instanceinfo`), when the store holds
 * a usable one: its URLs and `value`, the address it was picked by. The /reset page recovers on
 * it.
 */
export function pickedInstance(): {api: string; wellknown?: string; value?: string} | undefined {
	let raw: string | null;
	try {
		raw = localStorage.getItem("instanceinfo");
	} catch {
		// Where storage is blocked, reaching it throws: nothing was picked here.
		return undefined;
	}
	if (!raw) return undefined;
	try {
		const picked: unknown = JSON.parse(raw);
		if (
			picked &&
			typeof picked === "object" &&
			typeof (picked as {api?: unknown}).api === "string" &&
			(picked as {api: string}).api
		) {
			// Only strings for the named fields: a reader trims them and shows them.
			const {wellknown, value} = picked as {wellknown?: unknown; value?: unknown};
			return {
				...(picked as {api: string}),
				wellknown: typeof wellknown === "string" ? wellknown : undefined,
				value: typeof value === "string" ? value : undefined,
			};
		}
		console.warn("instanceinfo store is unusable, using default instance");
	} catch (error) {
		console.warn("instanceinfo store is malformed, using default instance", error);
	}
	return undefined;
}

export function isInstanceListLoaded() {
	return instancesLoaded;
}

export function getStringURLMap() {
	return stringURLMap;
}

/** An instance address as a comparable URL: a bare host gets the scheme the lookup gives it. */
function comparableInstanceUrl(str: string): string | undefined {
	const withScheme = /^https?:\/\//i.test(str)
		? str
		: (isLoopback("http://" + str) ? "http://" : "https://") + str;
	return URL.canParse(withScheme) ? trimTrailingSlashes(new URL(withScheme).href) : undefined;
}

/**
 * Whether `value` (what was typed or linked as the instance) is one of the listed instances: a
 * listed name, or a listed URL give or take a trailing slash. The whole URL, not the origin: a
 * path under a listed host is another tenant's instance. Valid once `instancefetch` settles.
 */
export function isListedInstance(value: string): boolean {
	const str = value.trim();
	if (!str) return false;
	if (stringURLMap.has(str.toLowerCase())) return true;
	const asked = comparableInstanceUrl(str);
	if (!asked) return false;
	return getInstances().some((instance) => {
		const url = instance.url || instance.urls?.wellknown;
		return !!url && comparableInstanceUrl(url) === asked;
	});
}

/**
 * Whether `value` is the default instance's own address: its whole URL give or take a trailing
 * slash, as isListedInstance compares. A listed name doesn't count, only the address. Valid once
 * `instancefetch` settles.
 */
export function isDefaultInstance(value: string): boolean {
	const own = getDefaultInstanceUrl();
	const asked = comparableInstanceUrl(value);
	return !!own && asked !== undefined && comparableInstanceUrl(own) === asked;
}

const laterStorageFollowers: ((event: StorageEvent) => void)[] = [];
/** Adds `follower` to the page's one storage listener, after the D3 re-key follower and after
 * the followers added before it. Returns what takes it off again. An account that moved is
 * moved in this tab before a later follower looks for accounts the store no longer holds: one
 * listener keeps that order, where two would leave it to the order modules happen to load in. */
export function onStorageAfterRekeyFollower(follower: (event: StorageEvent) => void): () => void {
	laterStorageFollowers.push(follower);
	return () => {
		const at = laterStorageFollowers.indexOf(follower);
		if (at !== -1) laterStorageFollowers.splice(at, 1);
	};
}
/** The page's one storage listener. A follower that throws is logged and the next still runs,
 * as separate listeners would. */
export function dispatchStorageEvent(event: StorageEvent): void {
	for (const follower of [handleRekeyStorageEvent, ...laterStorageFollowers]) {
		try {
			follower(event);
		} catch (error) {
			console.error(error);
		}
	}
}
let rekeyFollowerRegistered = false;
// Not `!import.meta.env.VITEST`: this repo's Vitest browser build does not define that flag
// (runtime probe: MODE "test", VITEST undefined, DEV true), so it registered under the test
// runner too. MODE carries the same property and IS set — registers on the dev server and in
// production, never under the test runner. Unknown custom modes register deliberately (a
// custom mode is a real app run; only the test runner is excluded), and the repo currently
// defines none.
if (import.meta.env.MODE !== "test") {
	rekeyFollowerRegistered = true;
	window.addEventListener("storage", dispatchStorageEvent);
}
/** Test-only: the production-only storage-follower registration ran. (D3: module-scope
 * storage listeners cross-fire between Vitest's concurrently running browser test files.) */
export function rekeyFollowerRegisteredForTests(): boolean {
	return rekeyFollowerRegistered;
}
