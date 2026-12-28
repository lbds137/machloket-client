import {isNewerLoginRecord, mintLoginGen, rebaseAccountsOverlay} from "./accountsRebase.js";
import {isStoreRefusal} from "./trySetItem.js";

export {isNewerLoginRecord, mintLoginGen};

// Update reloads can cross app versions, so readers of persisted hand-off keys must fail safe
// on unexpected or changed formats.
export const ACCOUNT_HANDOFF_KEY = "machloket.sessionAccounts";
/** The overlay's base store, carried beside the handoff across a navigation: it knew which of
 * the handoff view's accounts were stored then, which boot-time raw can't say. */
export const ACCOUNT_HANDOFF_BASE_KEY = "machloket.sessionAccountsBase";
export const ACCOUNT_HANDOFF_AT_KEY = "machloket.sessionAccountsAt";
export const ACCOUNT_NOTIFIED_KEY = "machloket.sessionAccountNotified";
/** Maximum age of an app-reload marker (10 s covers a normal same-origin reload while expiring
 * quickly if the reload lands on a page that never imports this module, so a later user reload of
 * the same URL cannot inherit the leftover marker). */
export const APP_RELOAD_TTL_MS = 10_000;
/** Maximum age of a navigation hand-off (tied to APP_RELOAD_TTL_MS). Owner ruling (2026-12-26):
 * consuming at load leaves zero tokens at rest in sessionStorage while a page is open (closing
 * Duplicate Tab and crash restore); measuring this 10 s TTL from `performance.timeOrigin` prevents
 * slow loads from dropping a live account while bfcache keeps this page's own untouched carry.
 * Trade-offs accepted: a non-bfcached return (by Back or link) after an off-app detour longer than
 * 10 s signs out, an immediate Ctrl+Shift+T reopen within 10 s still restores a session-only
 * account, and tokens written by `pagehide` remain in the browser's on-disk session-restore data
 * after tab close until the tab is restored or browser session data is cleared (after 10 s any
 * restore drops them on load). */
export const HANDOFF_TTL_MS = APP_RELOAD_TTL_MS;
const HANDOFF_BASE_NULL = "n";
const HANDOFF_BASE_PREFIX = "s:";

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
let loadedFromHandoff = false;
let lastCarryFailed = false;
let lastCarryAt: string | undefined = undefined;
let carryFromPageHide = false;
let awaitingLateCarry = false;
let lateCarryArmedAt: number | undefined = undefined;
let clearedAccountNotifiedOnPageShow = false;
let carryCleanupTimer: ReturnType<typeof setTimeout> | undefined = undefined;
const notifiedThisSession = new Set<"setting" | "account">();
let accountNotifyInFlight = false;
const pendingPersistedAccountUids = new Set<string>();
// Bumped only by resetSettingOverlayForTests: a Dialog still loading from an earlier test
// must not open into the next one. In the app it never changes.
let sessionGeneration = 0;

function clearCarryCleanupTimer(): void {
	if (carryCleanupTimer !== undefined) {
		clearTimeout(carryCleanupTimer);
		carryCleanupTimer = undefined;
	}
}

function scheduleCarryCleanup(at: string): void {
	clearCarryCleanupTimer();
	carryCleanupTimer = setTimeout(() => {
		carryCleanupTimer = undefined;
		if (lastCarryAt !== at) return;
		try {
			if (sessionStorage.getItem(ACCOUNT_HANDOFF_AT_KEY) === at) {
				clearHandoffKeys();
			}
		} catch {
			// Where storage is blocked, reaching sessionStorage throws.
		}
		lastCarryAt = undefined;
	}, HANDOFF_TTL_MS);
}

function readRawLocal(key: string): string | null {
	try {
		return localStorage.getItem(key);
	} catch {
		return null;
	}
}

function clearHandoffKeys(): void {
	clearCarryCleanupTimer();
	carryFromPageHide = false;
	try {
		if (sessionStorage.getItem(ACCOUNT_HANDOFF_KEY) !== null) {
			sessionStorage.removeItem(ACCOUNT_HANDOFF_KEY);
		}
		if (sessionStorage.getItem(ACCOUNT_HANDOFF_BASE_KEY) !== null) {
			sessionStorage.removeItem(ACCOUNT_HANDOFF_BASE_KEY);
		}
		if (sessionStorage.getItem(ACCOUNT_HANDOFF_AT_KEY) !== null) {
			sessionStorage.removeItem(ACCOUNT_HANDOFF_AT_KEY);
		}
	} catch {
		// Where storage is blocked, reaching sessionStorage throws.
	}
}

function syncPendingHandoff(value: string, base: string | null | undefined): void {
	try {
		if (sessionStorage.getItem(ACCOUNT_HANDOFF_KEY) === null) {
			carryFromPageHide = false;
			return;
		}
		const at = String(Date.now());
		sessionStorage.setItem(ACCOUNT_HANDOFF_KEY, value);
		sessionStorage.setItem(ACCOUNT_HANDOFF_BASE_KEY, encodeHandoffBase(base));
		sessionStorage.setItem(ACCOUNT_HANDOFF_AT_KEY, at);
		lastCarryAt = at;
		if (!carryFromPageHide) scheduleCarryCleanup(at);
	} catch (handoffError) {
		lastCarryAt = undefined;
		clearHandoffKeys();
		console.error(handoffError);
	}
}

function endSessionOnlyHandoff(): void {
	clearHandoffKeys();
	try {
		if (sessionStorage.getItem(ACCOUNT_NOTIFIED_KEY) !== null) {
			sessionStorage.removeItem(ACCOUNT_NOTIFIED_KEY);
		}
	} catch {
		// Where storage is blocked, reaching sessionStorage throws.
	}
	loadedFromHandoff = false;
	lastCarryFailed = false;
	lastCarryAt = undefined;
	carryFromPageHide = false;
	awaitingLateCarry = false;
	lateCarryArmedAt = undefined;
	clearedAccountNotifiedOnPageShow = false;
}

function getNavigationStartMs(now: number): number {
	const origin = typeof performance !== "undefined" ? performance.timeOrigin : NaN;
	return Number.isFinite(origin) && origin <= now ? origin : now;
}

function isFreshStamp(at: number, ttlMs: number, now: number, floorNow = now): boolean {
	if (!Number.isFinite(at)) return false;
	return at <= now && floorNow - at <= ttlMs;
}

function isFreshHandoff(rawAt: string | null, now = Date.now(), floorNow = now): boolean {
	// One-time rolling-deploy rollout window: legacy hand-offs lack a timestamp and are adopted
	// once at any age.
	if (rawAt === null) return true;
	if (rawAt.trim() === "") return false;
	return isFreshStamp(Number(rawAt), HANDOFF_TTL_MS, now, floorNow);
}

function adoptHandoff(handoff: string, rawBase: string | null): void {
	const decodedBase = decodeHandoffBase(rawBase);
	accountsOverlay = handoff;
	// A handoff without our base companion (e.g. legacy or test-seeded handoff) falls back
	// to the current raw store; an explicit null-base marker stays `null` so foreign
	// accounts written before load survive rebase instead of being overwritten.
	accountOverlayBase = decodedBase !== undefined ? decodedBase : readRawLocal("userinfos");
	loadedFromHandoff = true;
}

function readNotifiedAccountUids(): Set<string> {
	try {
		const raw = sessionStorage.getItem(ACCOUNT_NOTIFIED_KEY);
		if (!raw) return new Set();
		const parsed: unknown = JSON.parse(raw);
		if (!Array.isArray(parsed)) return new Set();
		return new Set(parsed.filter((u): u is string => typeof u === "string"));
	} catch {
		return new Set();
	}
}

function writeNotifiedAccountUids(uids: Set<string>): void {
	try {
		if (uids.size === 0) {
			sessionStorage.removeItem(ACCOUNT_NOTIFIED_KEY);
		} else {
			sessionStorage.setItem(ACCOUNT_NOTIFIED_KEY, JSON.stringify([...uids]));
		}
	} catch {
		// Where storage is blocked, reaching sessionStorage throws.
	}
}

function addNotifiedAccountUid(uid: string): void {
	const uids = readNotifiedAccountUids();
	uids.add(uid);
	writeNotifiedAccountUids(uids);
}

function removeNotifiedAccountUids(toRemove: Iterable<string>): void {
	const uids = readNotifiedAccountUids();
	let changed = false;
	for (const uid of toRemove) {
		if (uids.delete(uid)) changed = true;
	}
	if (changed) writeNotifiedAccountUids(uids);
}

/** Whether this page was loaded by a reload, not a navigation. A navigation to the URL already
 * open (the switcher's logout) still reads as "navigate". */
function pageWasReloaded(): boolean {
	const [entry] = performance.getEntriesByType("navigation") as PerformanceNavigationTiming[];
	return entry?.type === "reload";
}

/** Set by pageNav.reload to `{href, at}` for the URL it reloads: that one reload is the app's,
 * not the user's, and keeps the hand-off when it lands within APP_RELOAD_TTL_MS. Read and
 * cleared by the next page load that evaluates this module. Update reloads can cross app versions,
 * so readers must fail safe on format changes. */
export const APP_RELOAD_KEY = "machloket.appReload";

/** Marks `href` as an app-initiated reload with a timestamp bounded by APP_RELOAD_TTL_MS. */
export function writeAppReloadMarker(href: string): void {
	sessionStorage.setItem(APP_RELOAD_KEY, JSON.stringify({href, at: Date.now()}));
}

function isFreshAppReload(
	raw: string | null,
	href: string,
	now = Date.now(),
	floorNow = now,
): boolean {
	if (!raw) return false;
	try {
		const parsed: unknown = JSON.parse(raw);
		if (!parsed || typeof parsed !== "object") return false;
		const {href: markedHref, at} = parsed as {href?: unknown; at?: unknown};
		if (markedHref !== href) return false;
		if (typeof at !== "number") return false;
		return isFreshStamp(at, APP_RELOAD_TTL_MS, now, floorNow);
	} catch {
		return false;
	}
}

/** Reads and immediately consumes the accounts the previous page handed off, leaving no tokens
 * at rest in sessionStorage while this page is open. `pagehide` carries the active overlay for
 * Back/Forward and same-tab navigations within HANDOFF_TTL_MS (measured from navigation start so
 * slow loads do not expire a live hand-off). A reload drops the hand-off on every page (including
 * after a failed boot): session-only accounts end at a reload, as their Dialog says. The app's own
 * reload of this URL within APP_RELOAD_TTL_MS (APP_RELOAD_KEY) is the exception. */
export function loadAccountHandoff(): void {
	try {
		const now = Date.now();
		const navStart = getNavigationStartMs(now);
		const appReloadRaw = sessionStorage.getItem(APP_RELOAD_KEY);
		sessionStorage.removeItem(APP_RELOAD_KEY);
		if (pageWasReloaded() && !isFreshAppReload(appReloadRaw, window.location.href, now, navStart)) {
			endSessionOnlyHandoff();
			return;
		}
		const handoff = sessionStorage.getItem(ACCOUNT_HANDOFF_KEY);
		const handoffBase = sessionStorage.getItem(ACCOUNT_HANDOFF_BASE_KEY);
		const handoffAt = sessionStorage.getItem(ACCOUNT_HANDOFF_AT_KEY);
		if (handoff === null) return;
		clearHandoffKeys();
		if (!isFreshHandoff(handoffAt, now, navStart)) {
			endSessionOnlyHandoff();
			return;
		}
		adoptHandoff(handoff, handoffBase);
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
			endSessionOnlyHandoff();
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

function notifyOnce(kind: "setting" | "account"): boolean {
	if (notifiedThisSession.has(kind)) return false;
	notifiedThisSession.add(kind);
	if (kind === "account") accountNotifyInFlight = true;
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
				if (kind === "account") accountNotifyInFlight = false;
				const copy = kind === "account" ? I18n.accountNotSaved() : I18n.settingNotSaved();
				new Dialog(copy).show();
				if (kind === "account") pendingPersistedAccountUids.clear();
			},
			(error: unknown) => {
				// A chunk that can't load (offline, or a deploy swapped the chunks): the user hasn't
				// been told yet, so the next refused write tries again.
				console.error(error);
				if (generation === sessionGeneration) {
					notifiedThisSession.delete(kind);
					if (kind === "account") {
						accountNotifyInFlight = false;
						if (pendingPersistedAccountUids.size > 0) {
							removeNotifiedAccountUids(pendingPersistedAccountUids);
							pendingPersistedAccountUids.clear();
						}
					}
				}
			},
		)
		.catch((error: unknown) => {
			console.error(error);
		});
	return true;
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
		awaitingLateCarry = false;
		lateCarryArmedAt = undefined;
		clearedAccountNotifiedOnPageShow = false;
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
		endSessionOnlyHandoff();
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
			endSessionOnlyHandoff();
			return false;
		}
		toWrite = res.value;
		accountOverlayBase = currentRaw;
	}
	try {
		localStorage.setItem("userinfos", toWrite);
		accountsOverlay = undefined;
		accountOverlayBase = undefined;
		endSessionOnlyHandoff();
		return true;
	} catch (error) {
		if (!isStoreRefusal(error)) throw error;
		awaitingLateCarry = false;
		lateCarryArmedAt = undefined;
		clearedAccountNotifiedOnPageShow = false;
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

function writeAccountHandoff(): string | undefined {
	const value = accountsOverlay;
	if (value === undefined) {
		clearCarryCleanupTimer();
		lastCarryFailed = false;
		lastCarryAt = undefined;
		return undefined;
	}
	try {
		const at = String(Date.now());
		sessionStorage.setItem(ACCOUNT_HANDOFF_KEY, value);
		sessionStorage.setItem(ACCOUNT_HANDOFF_BASE_KEY, encodeHandoffBase(accountOverlayBase));
		sessionStorage.setItem(ACCOUNT_HANDOFF_AT_KEY, at);
		lastCarryFailed = false;
		lastCarryAt = at;
		return at;
	} catch (error) {
		lastCarryFailed = true;
		lastCarryAt = undefined;
		clearHandoffKeys();
		console.error(error);
		return undefined;
	}
}

/** Stages the active in-memory account overlay into `sessionStorage` before a scripted navigation
 * (`pageNav.go` / `pageNav.reload`). If the navigation does not unload the document (fragment-only
 * URL, 204/download, cancelled `beforeunload`, or a >HANDOFF_TTL_MS server stall before unload),
 * a bounded `HANDOFF_TTL_MS` timer clears the untouched carry so tokens do not remain at rest
 * while the page stays open (`onPageHide` still writes a fresh carry if unload happens later). */
export function carryAccountsAcrossNavigation(): void {
	carryFromPageHide = false;
	const at = writeAccountHandoff();
	if (at !== undefined) scheduleCarryCleanup(at);
}

/** Whether this page loaded its overlay from a navigation hand-off (`loadAccountHandoff()`
 * already consumed the hand-off keys from sessionStorage at module load). */
export function hasAccountHandoff(): boolean {
	return loadedFromHandoff;
}

/** The "signed in for this session only" Dialog, once per account across navigations: for the
 * boot, once the account a handoff carried has started. */
export function notifyAccountKeptForSession(uid: string): void {
	if (readNotifiedAccountUids().has(uid)) return;
	addNotifiedAccountUid(uid);
	if (notifyOnce("account") || accountNotifyInFlight) {
		pendingPersistedAccountUids.add(uid);
	}
}

/** Persists the session-only notice for `uid` after an inline sign-in on `/channels` already
 * triggered `notifyOnce("account")`, so a Back/Forward navigation does not show it again. */
export function markAccountSessionNotified(uid: string): void {
	if (!notifiedThisSession.has("account")) return;
	addNotifiedAccountUid(uid);
	if (accountNotifyInFlight) pendingPersistedAccountUids.add(uid);
}

function onPageShow(event: PageTransitionEvent): void {
	if (!event.persisted) return;
	clearCarryCleanupTimer();
	carryFromPageHide = false;
	awaitingLateCarry = false;
	lateCarryArmedAt = undefined;
	clearedAccountNotifiedOnPageShow = false;
	try {
		const handoff = sessionStorage.getItem(ACCOUNT_HANDOFF_KEY);
		const handoffBase = sessionStorage.getItem(ACCOUNT_HANDOFF_BASE_KEY);
		const handoffAt = sessionStorage.getItem(ACCOUNT_HANDOFF_AT_KEY);
		if (handoff === null) {
			if (lastCarryFailed) {
				// Known narrow gap: when sessionStorage is full or blocked and this page's own
				// carry failed, a bfcache restore cannot tell a remote reload drop apart from its
				// own failed carry, so it keeps the live overlay.
				lastCarryFailed = false;
				return;
			}
			accountsOverlay = undefined;
			accountOverlayBase = undefined;
			loadedFromHandoff = false;
			lastCarryAt = undefined;
			awaitingLateCarry = true;
			lateCarryArmedAt = Date.now();
			clearedAccountNotifiedOnPageShow = notifiedThisSession.delete("account");
			return;
		}
		const isOwnCarry =
			lastCarryAt !== undefined && handoffAt === lastCarryAt && handoff === accountsOverlay;
		lastCarryFailed = false;
		lastCarryAt = undefined;
		if (isOwnCarry) {
			clearHandoffKeys();
			return;
		}
		if (!isFreshHandoff(handoffAt)) {
			accountsOverlay = undefined;
			accountOverlayBase = undefined;
			notifiedThisSession.delete("account");
			endSessionOnlyHandoff();
			return;
		}
		clearHandoffKeys();
		adoptHandoff(handoff, handoffBase);
	} catch {
		// Where storage is blocked, reaching sessionStorage throws.
	}
}

function onPageHide(): void {
	clearCarryCleanupTimer();
	awaitingLateCarry = false;
	lateCarryArmedAt = undefined;
	clearedAccountNotifiedOnPageShow = false;
	carryFromPageHide = writeAccountHandoff() !== undefined;
}

/** Adopts a leaving page's late `pagehide` hand-off when Chromium restores a bfcached page
 * (`pageshow` persisted) before the outgoing document's `pagehide` runs. Only runs while
 * `awaitingLateCarry` is armed by `onPageShow` within `HANDOFF_TTL_MS` and no new
 * `accountsOverlay` exists, so expired arms and newer sign-ins in the task gap are ignored.
 * Ignored-event branches intentionally leave `sessionStorage` keys untouched so a newer sign-in,
 * malformed out-of-band write, or same-origin frame's carry is not clobbered. Triggering on
 * `ACCOUNT_HANDOFF_AT_KEY` (written last by `writeAccountHandoff` / `syncPendingHandoff`)
 * ensures all three hand-off keys are present; reading live `sessionStorage` makes queued
 * events from earlier navigations harmless no-ops once already consumed. */
function onSessionStorage(event: StorageEvent): void {
	if (event.key !== ACCOUNT_HANDOFF_AT_KEY || event.newValue === null) return;
	try {
		if (event.storageArea !== sessionStorage) return;
		if (!awaitingLateCarry) return;
		const now = Date.now();
		if (lateCarryArmedAt === undefined || !isFreshStamp(lateCarryArmedAt, HANDOFF_TTL_MS, now)) {
			awaitingLateCarry = false;
			lateCarryArmedAt = undefined;
			clearedAccountNotifiedOnPageShow = false;
			return;
		}
		if (accountsOverlay !== undefined) {
			awaitingLateCarry = false;
			lateCarryArmedAt = undefined;
			clearedAccountNotifiedOnPageShow = false;
			return;
		}
		const handoff = sessionStorage.getItem(ACCOUNT_HANDOFF_KEY);
		const handoffAt = sessionStorage.getItem(ACCOUNT_HANDOFF_AT_KEY);
		if (handoff === null || handoffAt === null) return;
		const handoffBase = sessionStorage.getItem(ACCOUNT_HANDOFF_BASE_KEY);
		awaitingLateCarry = false;
		lateCarryArmedAt = undefined;
		if (!isFreshHandoff(handoffAt, now)) {
			clearedAccountNotifiedOnPageShow = false;
			notifiedThisSession.delete("account");
			endSessionOnlyHandoff();
			return;
		}
		if (clearedAccountNotifiedOnPageShow) {
			notifiedThisSession.add("account");
			clearedAccountNotifiedOnPageShow = false;
		}
		lastCarryFailed = false;
		lastCarryAt = undefined;
		clearHandoffKeys();
		adoptHandoff(handoff, handoffBase);
	} catch {
		// Where storage is blocked, reaching sessionStorage throws.
	}
}

if (typeof window !== "undefined") {
	window.addEventListener("pageshow", onPageShow);
	window.addEventListener("pagehide", onPageHide);
	window.addEventListener("storage", onSessionStorage);
}

/** Whether the browser's store itself holds an active session for the account (not only this
 * session's overlay, and not a signed-out `loggedin: false` or non-object entry): a hand-off
 * can carry a stored account beside a session-only one, and only a session-only account is
 * lost on reload. An unreadable store holds none. */
export function isAccountStored(uid: string): boolean {
	try {
		const raw = localStorage.getItem("userinfos");
		if (!raw) return false;
		const users = (JSON.parse(raw) as {users?: unknown} | null)?.users;
		if (!users || typeof users !== "object" || !Object.hasOwn(users, uid)) return false;
		const entry = (users as Record<string, unknown>)[uid];
		// A signed-out account left in the list (loggedin: false) is not an active stored session.
		return Boolean(
			entry && typeof entry === "object" && (entry as {loggedin?: unknown}).loggedin !== false,
		);
	} catch {
		return false;
	}
}

/** Replaces the session-only copies of `userinfos` (the overlay and a pending navigation
 * handoff) where they exist, without writing the store: an account kept for the session
 * stays session-only. */
export function replaceSessionAccounts(value: string): void {
	if (accountsOverlay !== undefined) {
		accountsOverlay = value;
		syncPendingHandoff(value, accountOverlayBase);
		return;
	}
	try {
		if (sessionStorage.getItem(ACCOUNT_HANDOFF_KEY) !== null) {
			sessionStorage.setItem(ACCOUNT_HANDOFF_KEY, value);
		}
	} catch (handoffError) {
		console.error(handoffError);
	}
}

/** The overlay's own copy of `key`, when it holds one; undefined when a read through readItem
 * comes from the store. */
export function peekOverlay(key: string): string | undefined {
	if (key === "userinfos") return accountsOverlay;
	return overlay.get(key);
}

/** True when the overlay shadows `userinfos` and `uid` was stored when the overlay took it but
 * is gone from the store now: another tab removed the account, and this tab's shadowed view
 * still lists it. A save of such an account must not write it back (Specialuser.updateLocal
 * consults this before storing). An account the base store never held is session-only from
 * birth (a refused sign-in this tab keeps) and saves as usual. */
export function overlayShadowsRemovedAccount(uid: string): boolean {
	if (accountsOverlay === undefined || accountOverlayBase === undefined) return false;
	if (!storedHasUser(accountOverlayBase, uid)) return false;
	let raw: string | null;
	try {
		raw = localStorage.getItem("userinfos");
	} catch {
		// Storage blocked: nothing to compare against, so nothing counts as removed.
		return false;
	}
	return !storedHasUser(raw, uid);
}

/** The other half of the same predicate: an account the overlay's base never held is
 * session-only (a refused sign-in this tab keeps), absent from the raw store by design — an
 * ordinary cross-tab write is not its logout, and nothing may treat it as removed. */
export function overlaySessionOnly(uid: string): boolean {
	if (accountsOverlay === undefined || accountOverlayBase === undefined) return false;
	return storedHasUser(accountsOverlay, uid) && !storedHasUser(accountOverlayBase, uid);
}

/** Whether a raw `userinfos` value holds `uid` in its users map. Anything unreadable holds
 * nothing. */
function storedHasUser(raw: string | null, uid: string): boolean {
	if (!raw) return false;
	let parsed: unknown;
	try {
		parsed = JSON.parse(raw);
	} catch {
		return false;
	}
	const users = (parsed as {users?: unknown} | null)?.users;
	return !!users && typeof users === "object" && !Array.isArray(users) && Object.hasOwn(users, uid);
}

/** Resets only in-memory overlay state (preserving `sessionStorage` keys) to simulate a fresh
 * document load in the same tab after `pageNav.go` / `pageNav.reload`. */
export function resetSettingOverlayMemoryForTests(): void {
	clearCarryCleanupTimer();
	overlay.clear();
	accountsOverlay = undefined;
	accountOverlayBase = undefined;
	loadedFromHandoff = false;
	lastCarryFailed = false;
	lastCarryAt = undefined;
	carryFromPageHide = false;
	awaitingLateCarry = false;
	lateCarryArmedAt = undefined;
	clearedAccountNotifiedOnPageShow = false;
	notifiedThisSession.clear();
	accountNotifyInFlight = false;
	pendingPersistedAccountUids.clear();
	sessionGeneration++;
}

/** Full test reset: clears both in-memory overlay state and all `sessionStorage` keys owned by
 * this module so state cannot leak between tests. */
export function resetSettingOverlayForTests(): void {
	resetSettingOverlayMemoryForTests();
	clearHandoffKeys();
	try {
		sessionStorage.removeItem(ACCOUNT_NOTIFIED_KEY);
		sessionStorage.removeItem(APP_RELOAD_KEY);
	} catch {
		// ignore
	}
}
