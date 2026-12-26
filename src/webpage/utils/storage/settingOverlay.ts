import {isNewerLoginRecord, mintLoginGen, rebaseAccountsOverlay} from "./accountsRebase.js";
import {isStoreRefusal} from "./trySetItem.js";

export {isNewerLoginRecord, mintLoginGen};

export const ACCOUNT_HANDOFF_KEY = "machloket.sessionAccounts";
const ACCOUNT_HANDOFF_BASE_KEY = "machloket.sessionAccountsBase";
export const ACCOUNT_NOTIFIED_KEY = "machloket.sessionAccountNotified";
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
		if (sessionStorage.getItem(ACCOUNT_NOTIFIED_KEY) !== null) {
			sessionStorage.removeItem(ACCOUNT_NOTIFIED_KEY);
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

/** Set by pageNav.reload to `{href, at}` for the URL it reloads: that one reload is the app's,
 * not the user's, and keeps the hand-off when it lands within APP_RELOAD_TTL_MS. Read and
 * cleared by the next page load that evaluates this module. */
export const APP_RELOAD_KEY = "machloket.appReload";

/** Maximum age of an app-reload marker (10 s covers a normal same-origin reload while expiring
 * quickly if the reload lands on a page that never imports this module, so a later user reload of
 * the same URL cannot inherit the leftover marker). */
export const APP_RELOAD_TTL_MS = 10_000;

/** Marks `href` as an app-initiated reload with a timestamp bounded by APP_RELOAD_TTL_MS. */
export function writeAppReloadMarker(href: string): void {
	sessionStorage.setItem(APP_RELOAD_KEY, JSON.stringify({href, at: Date.now()}));
}

function isFreshAppReload(raw: string | null, href: string, now = Date.now()): boolean {
	if (!raw) return false;
	try {
		const parsed: unknown = JSON.parse(raw);
		if (!parsed || typeof parsed !== "object") return false;
		const {href: markedHref, at} = parsed as {href?: unknown; at?: unknown};
		if (markedHref !== href) return false;
		if (typeof at !== "number" || !Number.isFinite(at)) return false;
		const age = now - at;
		return age >= 0 && age <= APP_RELOAD_TTL_MS;
	} catch {
		return false;
	}
}

/** Reads the accounts the previous page handed off. Boot keeps the hand-off in sessionStorage
 * so Back/Forward stays signed in; a reload drops it instead, on every page (including after a
 * failed boot): session-only accounts end at a reload, as their Dialog says. The app's own reload
 * of this URL within APP_RELOAD_TTL_MS (APP_RELOAD_KEY) is the exception. */
export function loadAccountHandoff(): void {
	try {
		const appReloadRaw = sessionStorage.getItem(APP_RELOAD_KEY);
		sessionStorage.removeItem(APP_RELOAD_KEY);
		if (pageWasReloaded() && !isFreshAppReload(appReloadRaw, window.location.href)) {
			sessionStorage.removeItem(ACCOUNT_HANDOFF_KEY);
			sessionStorage.removeItem(ACCOUNT_HANDOFF_BASE_KEY);
			sessionStorage.removeItem(ACCOUNT_NOTIFIED_KEY);
			return;
		}
		const handoff = sessionStorage.getItem(ACCOUNT_HANDOFF_KEY);
		const handoffBase = sessionStorage.getItem(ACCOUNT_HANDOFF_BASE_KEY);
		if (handoff === null) return;
		const decodedBase = decodeHandoffBase(handoffBase);
		accountsOverlay = handoff;
		// A handoff without our base companion (e.g. legacy or test-seeded handoff) falls back
		// to the current raw store; an explicit null-base marker stays `null` so foreign
		// accounts written before load survive rebase instead of being overwritten.
		accountOverlayBase = decodedBase !== undefined ? decodedBase : readRawLocal("userinfos");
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

function notifyOnce(kind: "setting" | "account", opts?: {clearNotifiedKeyOnFail?: boolean}): void {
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
				if (generation === sessionGeneration) {
					notifiedThisSession.delete(kind);
					if (opts?.clearNotifiedKeyOnFail) {
						try {
							sessionStorage.removeItem(ACCOUNT_NOTIFIED_KEY);
						} catch {
							// ignore
						}
					}
				}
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

/** Whether a navigation hand-off is present in sessionStorage. Kept intact across boot so
 * Back/Forward preserves session-only accounts; `loadAccountHandoff()` drops it on reload. */
export function hasAccountHandoff(): boolean {
	try {
		return sessionStorage.getItem(ACCOUNT_HANDOFF_KEY) !== null;
	} catch (error) {
		console.error(error);
		return false;
	}
}

/** The "signed in for this session only" Dialog, once per session across navigations: for the
 * boot, once the account a handoff carried has started. */
export function notifyAccountKeptForSession(): void {
	try {
		if (sessionStorage.getItem(ACCOUNT_NOTIFIED_KEY) === "1") return;
		sessionStorage.setItem(ACCOUNT_NOTIFIED_KEY, "1");
	} catch {
		// Where storage is blocked, reaching sessionStorage throws.
	}
	notifyOnce("account", {clearNotifiedKeyOnFail: true});
}

/** Persists the session-only notice flag after an inline sign-in on `/channels` already
 * triggered `notifyOnce("account")`, so a Back/Forward navigation does not show it again. */
export function markAccountSessionNotified(): void {
	if (!notifiedThisSession.has("account")) return;
	try {
		sessionStorage.setItem(ACCOUNT_NOTIFIED_KEY, "1");
	} catch {
		// Where storage is blocked, reaching sessionStorage throws.
	}
}

function onPageShow(event: PageTransitionEvent): void {
	if (!event.persisted) return;
	try {
		const handoff = sessionStorage.getItem(ACCOUNT_HANDOFF_KEY);
		if (handoff === null) {
			accountsOverlay = undefined;
			accountOverlayBase = undefined;
			notifiedThisSession.delete("account");
			return;
		}
		const decodedBase = decodeHandoffBase(sessionStorage.getItem(ACCOUNT_HANDOFF_BASE_KEY));
		accountsOverlay = handoff;
		accountOverlayBase = decodedBase !== undefined ? decodedBase : readRawLocal("userinfos");
	} catch {
		// Where storage is blocked, reaching sessionStorage throws.
	}
}

function onPageHide(): void {
	carryAccountsAcrossNavigation();
}

if (typeof window !== "undefined") {
	window.addEventListener("pageshow", onPageShow);
	window.addEventListener("pagehide", onPageHide);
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
		sessionStorage.removeItem(ACCOUNT_NOTIFIED_KEY);
	} catch {
		// ignore
	}
}
