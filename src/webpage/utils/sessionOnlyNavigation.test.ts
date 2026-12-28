import {afterEach, beforeEach, expect, it, vi} from "vitest";
import {snapshotUserinfos} from "../test/setup.js";

// An account signed in for this session only (the store refused it) lives in the session
// overlay. The app's own full navigations hand it to the next page; a reload drops it.
// The app's modules import each other in cycles that evaluate correctly only in the entry's
// order (index.ts imports localuser first).
await import("../localuser.js");
const {I18n} = await import("../i18n.js");
const {adduser} = await import("./utils.js");
const {AccountSwitcher} = await import("./switcher.js");
const {pageNav} = await import("./netUtils.js");
const {
	ACCOUNT_HANDOFF_AT_KEY,
	ACCOUNT_HANDOFF_BASE_KEY,
	ACCOUNT_HANDOFF_KEY,
	ACCOUNT_NOTIFIED_KEY,
	APP_RELOAD_KEY,
	APP_RELOAD_TTL_MS,
	HANDOFF_TTL_MS,
	isAccountStored,
	loadAccountHandoff,
	readItem,
	resetSettingOverlayForTests,
	resetSettingOverlayMemoryForTests,
} = await import("./storage/settingOverlay.js");
await I18n.done;

const quota = () => new DOMException("The quota has been exceeded.", "QuotaExceededError");

function account(email: string) {
	const base = "http://session-nav.test";
	return {
		serverurls: {
			api: base + "/api/v9",
			cdn: base,
			gateway: "ws://session-nav.test",
			wellknown: base,
		},
		email,
		token: "fixture-token",
	};
}

function stubFullLocalStorage() {
	vi.spyOn(console, "error").mockImplementation(() => {});
	const realSetItem = Storage.prototype.setItem;
	return vi.spyOn(Storage.prototype, "setItem").mockImplementation(function (
		this: Storage,
		key: string,
		value: string,
	) {
		if (this === localStorage) throw quota();
		return realSetItem.call(this, key, value);
	});
}

/** Mocks both `Date.now` and `performance.timeOrigin` so TTL/bfcache tests never depend on real
 * wall-clock `timeOrigin` (defaulting `timeOrigin` to track `now` until `setOrigin()` overrides
 * it for slow-load scenarios). */
function mockClock(start = 1_700_000_000_000) {
	let now = start;
	let origin: number | undefined;
	vi.spyOn(Date, "now").mockImplementation(() => now);
	vi.spyOn(performance, "timeOrigin", "get").mockImplementation(() => origin ?? now);
	return {
		start,
		now: () => now,
		set: (ms: number) => {
			now = ms;
		},
		advance: (ms: number) => {
			now += ms;
		},
		setOrigin: (ms: number) => {
			origin = ms;
		},
	};
}

const restoreUserinfos = snapshotUserinfos();
function reset() {
	// Clear any pending fake carry cleanup timer on the active fake clock before restoring real timers.
	resetSettingOverlayForTests();
	vi.useRealTimers();
	vi.restoreAllMocks();
	restoreUserinfos();
	sessionStorage.removeItem("currentuser");
	document.querySelectorAll(".accountSwitcher, .background").forEach((el) => el.remove());
}
beforeEach(reset);
afterEach(reset);

it("add-account from a session-only account keeps it", () => {
	stubFullLocalStorage();
	const u = adduser(account("session@session-nav.test"));
	expect(sessionStorage.getItem(ACCOUNT_HANDOFF_KEY)).toBeNull();
	const load = vi.spyOn(pageNav, "load").mockImplementation(() => {});

	void new AccountSwitcher().show();
	const add = [...document.querySelectorAll<HTMLElement>(".accountSwitcher .switchtable")].find(
		(el) => el.textContent === I18n.addAccount(),
	);
	add!.click();

	expect(load).toHaveBeenCalledWith("/login");
	// The login page boots from this hand-off; without it the account is gone.
	const handoff = sessionStorage.getItem(ACCOUNT_HANDOFF_KEY);
	expect(handoff).toBe(readItem("userinfos"));
	expect(JSON.parse(handoff!).users[u.uid]).toBeDefined();
});

it("a navigation with no session-only account writes no hand-off", () => {
	const load = vi.spyOn(pageNav, "load").mockImplementation(() => {});
	pageNav.go("/login");
	expect(load).toHaveBeenCalledWith("/login");
	expect(sessionStorage.getItem(ACCOUNT_HANDOFF_KEY)).toBeNull();
});

it("an account is stored only when the browser's store itself holds it", () => {
	const u = adduser(account("stored@session-nav.test"));
	expect(isAccountStored(u.uid)).toBe(true);

	stubFullLocalStorage();
	const s = adduser(account("overlay@session-nav.test"));
	// Readable for this session (the overlay), but a reload loses it.
	expect(JSON.parse(readItem("userinfos")!).users[s.uid]).toBeDefined();
	expect(isAccountStored(s.uid)).toBe(false);
});

it("an unreadable store holds no account", () => {
	localStorage.setItem("userinfos", "{not json");
	expect(isAccountStored("anyone")).toBe(false);
});

it("a stored account marked loggedin: false does not count as stored", () => {
	const u = adduser(account("signedout@session-nav.test"));
	expect(isAccountStored(u.uid)).toBe(true);

	const info = JSON.parse(localStorage.getItem("userinfos")!);
	info.users[u.uid].loggedin = false;
	localStorage.setItem("userinfos", JSON.stringify(info));
	expect(isAccountStored(u.uid)).toBe(false);

	info.users[u.uid].loggedin = true;
	localStorage.setItem("userinfos", JSON.stringify(info));
	expect(isAccountStored(u.uid)).toBe(true);
});

// The app's own reloads (the 404 page's recovery) keep session-only accounts: a navigation to a
// URL with a #fragment only scrolls, so recovery has to be a real reload.
it("an app reload hands the accounts to the reloaded page, marked for its URL with a timestamp", () => {
	stubFullLocalStorage();
	const u = adduser(account("reload@session-nav.test"));
	const reloadPage = vi.spyOn(pageNav, "reloadPage").mockImplementation(() => {});
	const now = 1_700_000_000_000;
	vi.spyOn(Date, "now").mockReturnValue(now);

	pageNav.reload();

	expect(reloadPage).toHaveBeenCalledOnce();
	expect(JSON.parse(sessionStorage.getItem(ACCOUNT_HANDOFF_KEY)!).users[u.uid]).toBeDefined();
	expect(JSON.parse(sessionStorage.getItem(APP_RELOAD_KEY)!)).toEqual({
		href: window.location.href,
		at: now,
	});
});

function stubReloadNavigation() {
	vi.spyOn(pageNav, "reloadPage").mockImplementation(() => {});
	vi.spyOn(performance, "getEntriesByType").mockImplementation((type: string) =>
		type === "navigation"
			? ([{type: "reload"} as PerformanceNavigationTiming] as PerformanceEntryList)
			: [],
	);
}

it("a fresh app-reload marker keeps the hand-off on reload", () => {
	stubFullLocalStorage();
	const u = adduser(account("ttl-fresh@session-nav.test"));
	stubReloadNavigation();
	const clock = mockClock();

	pageNav.reload();
	resetSettingOverlayMemoryForTests();
	clock.advance(5_000);
	loadAccountHandoff();
	expect(JSON.parse(readItem("userinfos")!).users[u.uid]).toBeDefined();
	expect(sessionStorage.getItem(APP_RELOAD_KEY)).toBeNull();
});

it("an app-reload marker at the exact TTL boundary still keeps the hand-off", () => {
	stubFullLocalStorage();
	const u = adduser(account("ttl-boundary@session-nav.test"));
	stubReloadNavigation();
	const clock = mockClock();

	pageNav.reload();
	resetSettingOverlayMemoryForTests();
	clock.advance(APP_RELOAD_TTL_MS);
	loadAccountHandoff();
	expect(JSON.parse(readItem("userinfos")!).users[u.uid]).toBeDefined();
	expect(sessionStorage.getItem(APP_RELOAD_KEY)).toBeNull();
});

it("an expired app-reload marker (1 ms past TTL) drops the hand-off on reload", () => {
	stubFullLocalStorage();
	adduser(account("ttl-expired@session-nav.test"));
	stubReloadNavigation();
	const clock = mockClock();

	// E.g. reload landed on a page that never imported settingOverlay.ts, then the user reloaded
	// the same URL later.
	pageNav.reload();
	resetSettingOverlayMemoryForTests();
	clock.advance(APP_RELOAD_TTL_MS + 1);
	loadAccountHandoff();
	expect(sessionStorage.getItem(ACCOUNT_HANDOFF_KEY)).toBeNull();
	expect(sessionStorage.getItem(APP_RELOAD_KEY)).toBeNull();
	expect(readItem("userinfos")).toBe(localStorage.getItem("userinfos"));
});

it("a plain-string or future-dated app-reload marker drops the hand-off on reload", () => {
	stubFullLocalStorage();
	adduser(account("malformed@session-nav.test"));
	stubReloadNavigation();
	const clock = mockClock();

	// Legacy plain URL string (un-timestamped) must not bypass the TTL.
	pageNav.reload();
	sessionStorage.setItem(APP_RELOAD_KEY, window.location.href);
	resetSettingOverlayMemoryForTests();
	loadAccountHandoff();
	expect(sessionStorage.getItem(ACCOUNT_HANDOFF_KEY)).toBeNull();
	expect(sessionStorage.getItem(APP_RELOAD_KEY)).toBeNull();

	// Future timestamp must not keep the hand-off.
	adduser(account("future@session-nav.test"));
	pageNav.reload();
	sessionStorage.setItem(
		APP_RELOAD_KEY,
		JSON.stringify({href: window.location.href, at: clock.now() + 5_000}),
	);
	resetSettingOverlayMemoryForTests();
	loadAccountHandoff();
	expect(sessionStorage.getItem(ACCOUNT_HANDOFF_KEY)).toBeNull();
	expect(sessionStorage.getItem(APP_RELOAD_KEY)).toBeNull();

	// Non-number timestamp must not keep the hand-off.
	adduser(account("nonnum@session-nav.test"));
	pageNav.reload();
	sessionStorage.setItem(APP_RELOAD_KEY, JSON.stringify({href: window.location.href, at: null}));
	resetSettingOverlayMemoryForTests();
	loadAccountHandoff();
	expect(sessionStorage.getItem(ACCOUNT_HANDOFF_KEY)).toBeNull();
	expect(sessionStorage.getItem(APP_RELOAD_KEY)).toBeNull();
});

it("TASK-130: bfcache pageshow clears stale in-memory overlay when another page dropped the hand-off", () => {
	stubFullLocalStorage();
	const u = adduser(account("bfcache-drop@session-nav.test"));
	const load = vi.spyOn(pageNav, "load").mockImplementation(() => {});
	pageNav.go("/login");
	expect(JSON.parse(sessionStorage.getItem(ACCOUNT_HANDOFF_KEY)!).users[u.uid]).toBeDefined();

	// Another page reloaded and dropped the hand-off from sessionStorage.
	sessionStorage.removeItem(ACCOUNT_HANDOFF_KEY);

	// Browser restores this page from bfcache.
	window.dispatchEvent(new PageTransitionEvent("pageshow", {persisted: true}));

	expect(readItem("userinfos")).toBe(localStorage.getItem("userinfos"));
	// A subsequent navigation from the restored page must not resurrect the dropped account.
	pageNav.go("/channels/@me");
	expect(load).toHaveBeenCalledWith("/channels/@me");
	expect(sessionStorage.getItem(ACCOUNT_HANDOFF_KEY)).toBeNull();
});

it("TASK-130: bfcache pageshow syncs an updated hand-off from sessionStorage and ignores non-persisted pageshow", () => {
	stubFullLocalStorage();
	const u1 = adduser(account("bfcache-first@session-nav.test"));
	// Non-persisted pageshow on initial load must not clear an uncarried in-memory overlay.
	window.dispatchEvent(new PageTransitionEvent("pageshow", {persisted: false}));
	expect(JSON.parse(readItem("userinfos")!).users[u1.uid]).toBeDefined();

	// Persisted pageshow picks up a hand-off updated on another page.
	const updated = JSON.stringify({
		currentuser: "other@session-nav.testhttp://session-nav.test",
		users: {
			"other@session-nav.testhttp://session-nav.test": account("other@session-nav.test"),
		},
	});
	sessionStorage.setItem(ACCOUNT_HANDOFF_KEY, updated);
	window.dispatchEvent(new PageTransitionEvent("pageshow", {persisted: true}));
	expect(readItem("userinfos")).toBe(updated);
});

it("TASK-130: pagehide carries an active in-memory overlay so Back/Forward to a non-bfcached page keeps it", () => {
	stubFullLocalStorage();
	const u = adduser(account("pagehide-carry@session-nav.test"));
	expect(sessionStorage.getItem(ACCOUNT_HANDOFF_KEY)).toBeNull();

	window.dispatchEvent(new PageTransitionEvent("pagehide", {persisted: false}));

	const handoff = sessionStorage.getItem(ACCOUNT_HANDOFF_KEY);
	expect(handoff).not.toBeNull();
	expect(JSON.parse(handoff!).users[u.uid]).toBeDefined();
});

it("TASK-130: bfcache pageshow preserves a null hand-off base so foreign accounts survive rebase", () => {
	localStorage.removeItem("userinfos");
	const setItemSpy = stubFullLocalStorage();
	const sessionUser = adduser(account("nullbase-session@session-nav.test"));
	const load = vi.spyOn(pageNav, "load").mockImplementation(() => {});
	pageNav.go("/login");
	expect(load).toHaveBeenCalledWith("/login");
	setItemSpy.mockRestore();

	// Another tab writes a foreign account to localStorage while this page is in bfcache.
	const foreign = account("nullbase-foreign@session-nav.test");
	const foreignUid = "nullbase-foreign@session-nav.testhttp://session-nav.test";
	localStorage.setItem(
		"userinfos",
		JSON.stringify({currentuser: foreignUid, users: {[foreignUid]: foreign}}),
	);

	window.dispatchEvent(new PageTransitionEvent("pageshow", {persisted: true}));

	const merged = JSON.parse(readItem("userinfos")!) as {users: Record<string, unknown>};
	expect(merged.users[sessionUser.uid]).toBeDefined();
	expect(merged.users[foreignUid]).toBeDefined();
});

it("PR #499: loadAccountHandoff consumes keys immediately and enforces HANDOFF_TTL_MS", () => {
	stubFullLocalStorage();
	const clock = mockClock();
	vi.spyOn(pageNav, "load").mockImplementation(() => {});

	const u = adduser(account("fresh-handoff@session-nav.test"));
	pageNav.go("/login");
	expect(sessionStorage.getItem(ACCOUNT_HANDOFF_AT_KEY)).toBe(String(clock.start));

	// Fresh carry within HANDOFF_TTL_MS is adopted and consumed from sessionStorage.
	resetSettingOverlayMemoryForTests();
	clock.set(clock.start + HANDOFF_TTL_MS);
	loadAccountHandoff();
	expect(JSON.parse(readItem("userinfos")!).users[u.uid]).toBeDefined();
	expect(sessionStorage.getItem(ACCOUNT_HANDOFF_KEY)).toBeNull();
	expect(sessionStorage.getItem(ACCOUNT_HANDOFF_AT_KEY)).toBeNull();

	// Expired carry (1 ms past HANDOFF_TTL_MS) is dropped along with ACCOUNT_NOTIFIED_KEY.
	const expired = adduser(account("expired-handoff@session-nav.test"));
	pageNav.go("/login");
	resetSettingOverlayMemoryForTests();
	sessionStorage.setItem(ACCOUNT_NOTIFIED_KEY, JSON.stringify([expired.uid]));
	clock.set(clock.start + HANDOFF_TTL_MS + HANDOFF_TTL_MS + 1);
	loadAccountHandoff();
	expect(sessionStorage.getItem(ACCOUNT_HANDOFF_KEY)).toBeNull();
	expect(sessionStorage.getItem(ACCOUNT_HANDOFF_AT_KEY)).toBeNull();
	expect(sessionStorage.getItem(ACCOUNT_NOTIFIED_KEY)).toBeNull();
	expect(readItem("userinfos")).toBe(localStorage.getItem("userinfos"));

	// Future-dated or malformed timestamp drops the hand-off.
	adduser(account("future-handoff@session-nav.test"));
	pageNav.go("/login");
	sessionStorage.setItem(ACCOUNT_HANDOFF_AT_KEY, String(clock.now() + 5_000));
	resetSettingOverlayMemoryForTests();
	loadAccountHandoff();
	expect(readItem("userinfos")).toBe(localStorage.getItem("userinfos"));
	expect(sessionStorage.getItem(ACCOUNT_HANDOFF_KEY)).toBeNull();

	adduser(account("bad-ts-handoff@session-nav.test"));
	pageNav.go("/login");
	sessionStorage.setItem(ACCOUNT_HANDOFF_AT_KEY, "not-a-timestamp");
	resetSettingOverlayMemoryForTests();
	loadAccountHandoff();
	expect(readItem("userinfos")).toBe(localStorage.getItem("userinfos"));
	expect(sessionStorage.getItem(ACCOUNT_HANDOFF_KEY)).toBeNull();
});

it("PR #499: persisted pageshow preserves live overlay when this page's own pagehide carry failed", () => {
	stubFullLocalStorage();
	const u = adduser(account("carry-fail@session-nav.test"));

	const realSetItem = Storage.prototype.setItem;
	const sessionFail = vi.spyOn(Storage.prototype, "setItem").mockImplementation(function (
		this: Storage,
		key: string,
		value: string,
	) {
		if (this === sessionStorage && key === ACCOUNT_HANDOFF_KEY) throw quota();
		return realSetItem.call(this, key, value);
	});
	window.dispatchEvent(new PageTransitionEvent("pagehide", {persisted: true}));
	expect(sessionStorage.getItem(ACCOUNT_HANDOFF_KEY)).toBeNull();
	sessionFail.mockRestore();

	// Restoring this page from bfcache must not treat its own failed carry as a remote drop.
	window.dispatchEvent(new PageTransitionEvent("pageshow", {persisted: true}));
	expect(JSON.parse(readItem("userinfos")!).users[u.uid]).toBeDefined();
});

it("PR #499 r3: persisted pageshow keeps this page's own stale carry past HANDOFF_TTL_MS", () => {
	stubFullLocalStorage();
	const clock = mockClock();
	const u = adduser(account("own-stale-bfcache@session-nav.test"));

	window.dispatchEvent(new PageTransitionEvent("pagehide", {persisted: true}));
	expect(sessionStorage.getItem(ACCOUNT_HANDOFF_KEY)).not.toBeNull();

	clock.set(clock.start + HANDOFF_TTL_MS + 60_000);
	window.dispatchEvent(new PageTransitionEvent("pageshow", {persisted: true}));

	expect(JSON.parse(readItem("userinfos")!).users[u.uid]).toBeDefined();
	expect(sessionStorage.getItem(ACCOUNT_HANDOFF_KEY)).toBeNull();
});

it("PR #499 r3: slow load past HANDOFF_TTL_MS keeps the hand-off when navigation start is within TTL", () => {
	stubFullLocalStorage();
	const clock = mockClock();
	vi.spyOn(pageNav, "load").mockImplementation(() => {});

	const u = adduser(account("slow-load@session-nav.test"));
	pageNav.go("/login");
	resetSettingOverlayMemoryForTests();

	clock.setOrigin(clock.start + 50);
	clock.set(clock.start + HANDOFF_TTL_MS + 30_000);
	loadAccountHandoff();

	expect(JSON.parse(readItem("userinfos")!).users[u.uid]).toBeDefined();
	expect(sessionStorage.getItem(ACCOUNT_HANDOFF_KEY)).toBeNull();
});

it("PR #499 r3: pagehide written after navigation start during commit keeps the hand-off on slow load", () => {
	stubFullLocalStorage();
	const clock = mockClock();
	vi.spyOn(pageNav, "load").mockImplementation(() => {});

	const u = adduser(account("commit-pagehide@session-nav.test"));
	pageNav.go("/login");
	resetSettingOverlayMemoryForTests();

	clock.setOrigin(clock.start - 2_000);
	clock.set(clock.start + HANDOFF_TTL_MS + 15_000);
	loadAccountHandoff();

	expect(JSON.parse(readItem("userinfos")!).users[u.uid]).toBeDefined();
	expect(sessionStorage.getItem(ACCOUNT_HANDOFF_KEY)).toBeNull();
});

it("TASK-364: persisted pageshow adopts a stamped fresh non-own hand-off and consumes keys", () => {
	stubFullLocalStorage();
	const clock = mockClock();

	const own = adduser(account("own-bfcache@session-nav.test"));
	window.dispatchEvent(new PageTransitionEvent("pagehide", {persisted: true}));

	const otherUid = "fresh-nonown@session-nav.testhttp://session-nav.test";
	const nonOwn = JSON.stringify({
		currentuser: otherUid,
		users: {[otherUid]: account("fresh-nonown@session-nav.test")},
	});
	// Model a foreign writer: replace the carry and clear this page's own base key.
	sessionStorage.removeItem(ACCOUNT_HANDOFF_BASE_KEY);
	sessionStorage.setItem(ACCOUNT_HANDOFF_KEY, nonOwn);
	sessionStorage.setItem(ACCOUNT_HANDOFF_AT_KEY, String(clock.start + 1_000));

	clock.set(clock.start + 1_000 + HANDOFF_TTL_MS);
	window.dispatchEvent(new PageTransitionEvent("pageshow", {persisted: true}));

	const adopted = JSON.parse(readItem("userinfos")!) as {users: Record<string, unknown>};
	expect(adopted.users[otherUid]).toBeDefined();
	expect(adopted.users[own.uid]).toBeUndefined();
	expect(sessionStorage.getItem(ACCOUNT_HANDOFF_KEY)).toBeNull();
	expect(sessionStorage.getItem(ACCOUNT_HANDOFF_BASE_KEY)).toBeNull();
	expect(sessionStorage.getItem(ACCOUNT_HANDOFF_AT_KEY)).toBeNull();
});

it("TASK-364: persisted pageshow drops a stamped stale non-own hand-off and clears notified uids", () => {
	stubFullLocalStorage();
	const clock = mockClock();

	const own = adduser(account("own-stale-nonown@session-nav.test"));
	window.dispatchEvent(new PageTransitionEvent("pagehide", {persisted: true}));

	const otherUid = "stale-nonown@session-nav.testhttp://session-nav.test";
	const nonOwn = JSON.stringify({
		currentuser: otherUid,
		users: {[otherUid]: account("stale-nonown@session-nav.test")},
	});
	sessionStorage.removeItem(ACCOUNT_HANDOFF_BASE_KEY);
	sessionStorage.setItem(ACCOUNT_HANDOFF_KEY, nonOwn);
	sessionStorage.setItem(ACCOUNT_HANDOFF_AT_KEY, String(clock.start + 1_000));
	sessionStorage.setItem(ACCOUNT_NOTIFIED_KEY, JSON.stringify([own.uid]));

	clock.set(clock.start + 1_000 + HANDOFF_TTL_MS + 1);
	window.dispatchEvent(new PageTransitionEvent("pageshow", {persisted: true}));

	expect(readItem("userinfos")).toBe(localStorage.getItem("userinfos"));
	expect(sessionStorage.getItem(ACCOUNT_HANDOFF_KEY)).toBeNull();
	expect(sessionStorage.getItem(ACCOUNT_HANDOFF_BASE_KEY)).toBeNull();
	expect(sessionStorage.getItem(ACCOUNT_HANDOFF_AT_KEY)).toBeNull();
	expect(sessionStorage.getItem(ACCOUNT_NOTIFIED_KEY)).toBeNull();
});

it("TASK-364: non-unloading pageNav.go clears its untouched carry after HANDOFF_TTL_MS", () => {
	vi.useFakeTimers({toFake: ["setTimeout", "clearTimeout"]});
	stubFullLocalStorage();
	vi.spyOn(pageNav, "load").mockImplementation(() => {});

	const u = adduser(account("no-unload@session-nav.test"));
	pageNav.go("/channels/@me#fragment");
	expect(sessionStorage.getItem(ACCOUNT_HANDOFF_KEY)).not.toBeNull();
	expect(sessionStorage.getItem(ACCOUNT_HANDOFF_AT_KEY)).not.toBeNull();

	vi.advanceTimersByTime(HANDOFF_TTL_MS - 1);
	expect(sessionStorage.getItem(ACCOUNT_HANDOFF_KEY)).not.toBeNull();

	vi.advanceTimersByTime(1);
	expect(sessionStorage.getItem(ACCOUNT_HANDOFF_KEY)).toBeNull();
	expect(sessionStorage.getItem(ACCOUNT_HANDOFF_AT_KEY)).toBeNull();
	// The live in-memory overlay stays intact so a later unload can still carry it.
	expect(JSON.parse(readItem("userinfos")!).users[u.uid]).toBeDefined();
});

it("TASK-373: rebasing via syncPendingHandoff re-arms the cleanup timer without the old timer clearing the new carry", () => {
	vi.useFakeTimers({toFake: ["setTimeout", "clearTimeout"]});
	const full = stubFullLocalStorage();
	vi.spyOn(pageNav, "load").mockImplementation(() => {});
	const clock = mockClock();

	const u = adduser(account("rebase-timer@session-nav.test"));
	pageNav.go("/channels/@me#fragment");
	const firstAt = sessionStorage.getItem(ACCOUNT_HANDOFF_AT_KEY);
	expect(firstAt).not.toBeNull();

	// Advance halfway through the first TTL, then simulate a sibling tab updating localStorage so
	// readAccounts() rebases and calls syncPendingHandoff() with a newer timestamp.
	const half = HANDOFF_TTL_MS / 2;
	clock.advance(half);
	vi.advanceTimersByTime(half);
	full.mockRestore();
	const raw = JSON.parse(localStorage.getItem("userinfos") ?? '{"users":{}}') as {
		users: Record<string, unknown>;
	};
	raw.users["other@session-nav.testhttp://session-nav.test"] = account("other@session-nav.test");
	localStorage.setItem("userinfos", JSON.stringify(raw));

	expect(JSON.parse(readItem("userinfos")!).users[u.uid]).toBeDefined();
	const secondAt = sessionStorage.getItem(ACCOUNT_HANDOFF_AT_KEY);
	expect(secondAt).not.toBeNull();
	expect(secondAt).not.toBe(firstAt);

	// Past the first timer's deadline (but still inside the second timer's TTL), the rebased carry stays.
	vi.advanceTimersByTime(half + 1);
	expect(sessionStorage.getItem(ACCOUNT_HANDOFF_KEY)).not.toBeNull();
	expect(sessionStorage.getItem(ACCOUNT_HANDOFF_AT_KEY)).toBe(secondAt);

	// Once the second timer expires, the carry is cleared.
	vi.advanceTimersByTime(half - 1);
	expect(sessionStorage.getItem(ACCOUNT_HANDOFF_KEY)).toBeNull();
	expect(sessionStorage.getItem(ACCOUNT_HANDOFF_AT_KEY)).toBeNull();
});

it("TASK-373: onPageHide leaves zero cleanup timers even if a later syncPendingHandoff rebases the carry", () => {
	vi.useFakeTimers({toFake: ["setTimeout", "clearTimeout"]});
	const full = stubFullLocalStorage();
	const clock = mockClock();

	adduser(account("pagehide-no-timer@session-nav.test"));
	window.dispatchEvent(new PageTransitionEvent("pagehide", {persisted: true}));
	const firstAt = sessionStorage.getItem(ACCOUNT_HANDOFF_AT_KEY);
	expect(sessionStorage.getItem(ACCOUNT_HANDOFF_KEY)).not.toBeNull();
	expect(firstAt).not.toBeNull();
	expect(vi.getTimerCount()).toBe(0);

	// A rebase after pagehide updates the carry without re-arming a cleanup timer.
	clock.advance(100);
	full.mockRestore();
	localStorage.setItem(
		"userinfos",
		JSON.stringify({
			currentuser: null,
			users: {
				"sibling@session-nav.testhttp://session-nav.test": account("sibling@session-nav.test"),
			},
		}),
	);
	const merged = JSON.parse(readItem("userinfos")!) as {users: Record<string, unknown>};
	expect(merged.users["sibling@session-nav.testhttp://session-nav.test"]).toBeDefined();
	const secondAt = sessionStorage.getItem(ACCOUNT_HANDOFF_AT_KEY);
	expect(sessionStorage.getItem(ACCOUNT_HANDOFF_KEY)).not.toBeNull();
	expect(secondAt).not.toBeNull();
	expect(secondAt).not.toBe(firstAt);
	expect(vi.getTimerCount()).toBe(0);
});

it("TASK-375: late sessionStorage hand-off from outgoing page's pagehide is adopted and cleared", () => {
	const full = stubFullLocalStorage();
	const clock = mockClock();

	adduser(account("late-carry@session-nav.test"));
	// Outgoing page consumed the carry before bfcache restore, so pageshow saw null and dropped.
	window.dispatchEvent(new PageTransitionEvent("pageshow", {persisted: true}));
	expect(readItem("userinfos")).toBe(localStorage.getItem("userinfos"));

	const otherUid = "late-carry@session-nav.testhttp://session-nav.test";
	const payload = JSON.stringify({
		currentuser: otherUid,
		users: {[otherUid]: account("late-carry@session-nav.test")},
	});
	const at = String(clock.start + 10);
	sessionStorage.setItem(ACCOUNT_HANDOFF_KEY, payload);
	sessionStorage.setItem(ACCOUNT_HANDOFF_BASE_KEY, "n");
	sessionStorage.setItem(ACCOUNT_HANDOFF_AT_KEY, at);
	clock.set(clock.start + 20);
	window.dispatchEvent(
		new StorageEvent("storage", {
			key: ACCOUNT_HANDOFF_AT_KEY,
			newValue: at,
			storageArea: sessionStorage,
		}),
	);

	// Keys cleared immediately so zero tokens remain at rest in sessionStorage.
	expect(sessionStorage.getItem(ACCOUNT_HANDOFF_KEY)).toBeNull();
	expect(sessionStorage.getItem(ACCOUNT_HANDOFF_BASE_KEY)).toBeNull();
	expect(sessionStorage.getItem(ACCOUNT_HANDOFF_AT_KEY)).toBeNull();
	// Adopted with explicit null base so a foreign localStorage account survives rebase.
	full.mockRestore();
	localStorage.setItem(
		"userinfos",
		JSON.stringify({
			currentuser: null,
			users: {
				"foreign@session-nav.testhttp://session-nav.test": account("foreign@session-nav.test"),
			},
		}),
	);
	const merged = JSON.parse(readItem("userinfos")!) as {users: Record<string, unknown>};
	expect(merged.users[otherUid]).toBeDefined();
	expect(merged.users["foreign@session-nav.testhttp://session-nav.test"]).toBeDefined();
});

it("TASK-375: storage event ignores localStorage, unrelated keys, and null newValue", () => {
	stubFullLocalStorage();
	const clock = mockClock();

	const own = adduser(account("ignore-ev@session-nav.test"));
	const at = String(clock.start + 10);
	const otherUid = "other@session-nav.testhttp://session-nav.test";
	const payload = JSON.stringify({
		currentuser: otherUid,
		users: {[otherUid]: account("other@session-nav.test")},
	});
	sessionStorage.setItem(ACCOUNT_HANDOFF_KEY, payload);
	sessionStorage.setItem(ACCOUNT_HANDOFF_AT_KEY, at);

	window.dispatchEvent(
		new StorageEvent("storage", {
			key: ACCOUNT_HANDOFF_AT_KEY,
			newValue: at,
			storageArea: localStorage,
		}),
	);
	window.dispatchEvent(
		new StorageEvent("storage", {
			key: "unrelated-key",
			newValue: at,
			storageArea: sessionStorage,
		}),
	);
	window.dispatchEvent(
		new StorageEvent("storage", {
			key: ACCOUNT_HANDOFF_AT_KEY,
			newValue: null,
			storageArea: sessionStorage,
		}),
	);

	expect(sessionStorage.getItem(ACCOUNT_HANDOFF_KEY)).toBe(payload);
	const active = JSON.parse(readItem("userinfos")!) as {users: Record<string, unknown>};
	expect(active.users[own.uid]).toBeDefined();
	expect(active.users[otherUid]).toBeUndefined();
});

it("TASK-375: expired late sessionStorage hand-off clears keys when awaiting carry and ignores events when not awaiting or live", () => {
	stubFullLocalStorage();
	const clock = mockClock();

	const expiredUid = "expired@session-nav.testhttp://session-nav.test";
	const expiredPayload = JSON.stringify({
		currentuser: expiredUid,
		users: {[expiredUid]: account("expired@session-nav.test")},
	});
	// Subcase 1: awaiting late carry (arm still within HANDOFF_TTL_MS) with an already-expired
	// hand-off timestamp -> clears handoff keys and notified uids.
	const staleAt = String(clock.start - HANDOFF_TTL_MS - 1);
	window.dispatchEvent(new PageTransitionEvent("pageshow", {persisted: true}));
	sessionStorage.setItem(ACCOUNT_HANDOFF_KEY, expiredPayload);
	sessionStorage.setItem(ACCOUNT_HANDOFF_BASE_KEY, "n");
	sessionStorage.setItem(ACCOUNT_HANDOFF_AT_KEY, staleAt);
	sessionStorage.setItem(ACCOUNT_NOTIFIED_KEY, JSON.stringify([expiredUid]));
	clock.set(clock.start + 10);
	window.dispatchEvent(
		new StorageEvent("storage", {
			key: ACCOUNT_HANDOFF_AT_KEY,
			newValue: staleAt,
			storageArea: sessionStorage,
		}),
	);
	expect(readItem("userinfos")).toBe(localStorage.getItem("userinfos"));
	expect(sessionStorage.getItem(ACCOUNT_HANDOFF_KEY)).toBeNull();
	expect(sessionStorage.getItem(ACCOUNT_HANDOFF_BASE_KEY)).toBeNull();
	expect(sessionStorage.getItem(ACCOUNT_HANDOFF_AT_KEY)).toBeNull();
	expect(sessionStorage.getItem(ACCOUNT_NOTIFIED_KEY)).toBeNull();

	// Subcase 2: live overlay active (not awaiting late carry, e.g. same-origin iframe write or
	// newer sign-in during task gap) -> never overwrites live overlay or clears the other frame's carry.
	const live = adduser(account("still-live@session-nav.test"));
	const freshAt = String(clock.start + 10);
	sessionStorage.setItem(ACCOUNT_HANDOFF_KEY, expiredPayload);
	sessionStorage.setItem(ACCOUNT_HANDOFF_BASE_KEY, "n");
	sessionStorage.setItem(ACCOUNT_HANDOFF_AT_KEY, freshAt);
	window.dispatchEvent(
		new StorageEvent("storage", {
			key: ACCOUNT_HANDOFF_AT_KEY,
			newValue: freshAt,
			storageArea: sessionStorage,
		}),
	);
	expect(sessionStorage.getItem(ACCOUNT_HANDOFF_KEY)).toBe(expiredPayload);
	const stillActive = JSON.parse(readItem("userinfos")!) as {users: Record<string, unknown>};
	expect(stillActive.users[live.uid]).toBeDefined();
	expect(stillActive.users[expiredUid]).toBeUndefined();
});

it("TASK-375: late sessionStorage event with missing live timestamp does not bypass TTL", () => {
	stubFullLocalStorage();
	const clock = mockClock();

	window.dispatchEvent(new PageTransitionEvent("pageshow", {persisted: true}));
	const uid = "no-ts@session-nav.testhttp://session-nav.test";
	const payload = JSON.stringify({
		currentuser: uid,
		users: {[uid]: account("no-ts@session-nav.test")},
	});
	sessionStorage.setItem(ACCOUNT_HANDOFF_KEY, payload);
	sessionStorage.setItem(ACCOUNT_HANDOFF_BASE_KEY, "n");
	sessionStorage.removeItem(ACCOUNT_HANDOFF_AT_KEY);
	window.dispatchEvent(
		new StorageEvent("storage", {
			key: ACCOUNT_HANDOFF_AT_KEY,
			newValue: String(clock.start),
			storageArea: sessionStorage,
		}),
	);

	expect(readItem("userinfos")).toBe(localStorage.getItem("userinfos"));
	expect(sessionStorage.getItem(ACCOUNT_HANDOFF_KEY)).toBe(payload);
});

it("TASK-375: fresh late carry does not overwrite a newer session-only sign-in in the bfcache task gap", () => {
	stubFullLocalStorage();
	const clock = mockClock();

	// Restore sees null and arms awaitingLateCarry, then user signs in as newer account B before
	// the outgoing page's late storage event delivers older account A.
	window.dispatchEvent(new PageTransitionEvent("pageshow", {persisted: true}));
	const newer = adduser(account("newer@session-nav.test"));
	const olderUid = "older@session-nav.testhttp://session-nav.test";
	const olderPayload = JSON.stringify({
		currentuser: olderUid,
		users: {[olderUid]: account("older@session-nav.test")},
	});
	const at = String(clock.start + 10);
	sessionStorage.setItem(ACCOUNT_HANDOFF_KEY, olderPayload);
	sessionStorage.setItem(ACCOUNT_HANDOFF_BASE_KEY, "n");
	sessionStorage.setItem(ACCOUNT_HANDOFF_AT_KEY, at);
	clock.set(clock.start + 20);
	window.dispatchEvent(
		new StorageEvent("storage", {
			key: ACCOUNT_HANDOFF_AT_KEY,
			newValue: at,
			storageArea: sessionStorage,
		}),
	);

	const active = JSON.parse(readItem("userinfos")!) as {users: Record<string, unknown>};
	expect(active.users[newer.uid]).toBeDefined();
	expect(active.users[olderUid]).toBeUndefined();
});

it("TASK-399: awaitingLateCarry expires after HANDOFF_TTL_MS even if a later storage event carries a fresh timestamp", () => {
	stubFullLocalStorage();
	const clock = mockClock();

	// Restore sees null and arms awaitingLateCarry at clock.start.
	window.dispatchEvent(new PageTransitionEvent("pageshow", {persisted: true}));

	// Advance past HANDOFF_TTL_MS; another same-origin frame writes a fresh carry.
	const lateTime = clock.start + HANDOFF_TTL_MS + 1;
	clock.set(lateTime);
	const otherUid = "iframe@session-nav.testhttp://session-nav.test";
	const otherPayload = JSON.stringify({
		currentuser: otherUid,
		users: {[otherUid]: account("iframe@session-nav.test")},
	});
	const freshAt = String(lateTime);
	sessionStorage.setItem(ACCOUNT_HANDOFF_KEY, otherPayload);
	sessionStorage.setItem(ACCOUNT_HANDOFF_BASE_KEY, "n");
	sessionStorage.setItem(ACCOUNT_HANDOFF_AT_KEY, freshAt);
	window.dispatchEvent(
		new StorageEvent("storage", {
			key: ACCOUNT_HANDOFF_AT_KEY,
			newValue: freshAt,
			storageArea: sessionStorage,
		}),
	);

	// The arm expired: overlay stays empty and the other frame's carry keys stay untouched.
	expect(readItem("userinfos")).toBe(localStorage.getItem("userinfos"));
	expect(sessionStorage.getItem(ACCOUNT_HANDOFF_KEY)).toBe(otherPayload);
	expect(sessionStorage.getItem(ACCOUNT_HANDOFF_AT_KEY)).toBe(freshAt);
});
