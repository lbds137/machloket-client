import {afterAll, expect, it, vi} from "vitest";
import {mountServedPage} from "./test/servedPage";
// @ts-expect-error Vite's ?raw import; its vite/client types aren't loaded here
import appHtml from "./app.html?raw";

// Design doc D8 (PR #268 low 2): on /channels boot, either an external logout (tombstone alone,
// with no storage event delivered yet) or migration's own 401 invalidation (`booting.loggedin`
// flipped false with no tombstone) routes to /login instead of constructing Localuser, and shares
// the page's single /login navigation mark (`routeToLoginOnce`).
const WELLKNOWN = "http://bootended.test";
const API = WELLKNOWN + "/api/v9";
const UID = "ann@bootended.test" + WELLKNOWN;
const ACCOUNT_RECORD = () => ({
	email: "ann@bootended.test",
	username: "Ann",
	token: "tok-boot",
	loggedin: true,
	serverurls: {
		wellknown: WELLKNOWN,
		api: API,
		cdn: WELLKNOWN + "/cdn",
		gateway: "ws://bootended.test/gateway",
	},
});

history.replaceState(null, "", "/channels/@me");
sessionStorage.removeItem("currentuser");
localStorage.setItem(
	"userinfos",
	JSON.stringify({users: {[UID]: ACCOUNT_RECORD()}, currentuser: UID}),
);

// The app's modules import each other in cycles that evaluate correctly only in the entry's
// order (index.ts imports localuser first).
const {Localuser} = await import("./localuser");
const {accountEndedElsewhere, Specialuser, SW} = await import("./utils/utils");
const {pageNav} = await import("./utils/netUtils");
const {resetUnauthorizedNavForTests, routeToLoginOnce} = await import("./utils/apiFetch");

const realFetch = globalThis.fetch;
let domainsRequested = false;
let onDomains: () => void = () => {};
globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
	const url = String(input instanceof Request ? input.url : input);
	if (url === `${API}/policies/instance/domains`) {
		domainsRequested = true;
		onDomains();
		return new Response(
			JSON.stringify({
				api: API,
				cdn: WELLKNOWN + "/cdn",
				gateway: "ws://bootended.test/gateway",
			}),
			{headers: {"Content-Type": "application/json"}},
		);
	}
	if (url === `${API}/auth/logout`) {
		return new Response(null, {status: 204});
	}
	return realFetch(input, init);
}) as typeof fetch;

afterAll(() => {
	globalThis.fetch = realFetch;
	vi.restoreAllMocks();
	resetUnauthorizedNavForTests();
	localStorage.removeItem("userinfos");
	sessionStorage.removeItem("currentuser");
});

let initChannelsPage: (() => Promise<void>) | undefined;

function resetBootFixture() {
	vi.restoreAllMocks();
	resetUnauthorizedNavForTests();
	mountServedPage(appHtml);
	domainsRequested = false;
	const fresh = new Specialuser(ACCOUNT_RECORD());
	localStorage.setItem(
		"userinfos",
		JSON.stringify({users: {[UID]: ACCOUNT_RECORD()}, currentuser: UID}),
	);
	Localuser.users.users = {[UID]: fresh};
	Localuser.users.currentuser = UID;
	vi.spyOn(SW, "postMessage").mockResolvedValue();
	const initWs = vi
		.spyOn(Localuser.prototype, "initwebsocket")
		.mockReturnValue(new Promise(() => {}));
	const go = vi.spyOn(pageNav, "go").mockImplementation(() => {});
	vi.spyOn(console, "warn").mockImplementation(() => {});
	vi.spyOn(console, "error").mockImplementation(() => {});
	return {booting: fresh, initWs, go};
}

it("tombstone with no storage event routes to /login via accountEndedElsewhere alone (D8)", async () => {
	const {booting, initWs, go} = resetBootFixture();
	onDomains = () => {
		// Another tab logs the booting account out while startCookieMigration awaits discovery,
		// with no storage event delivered yet: booting.loggedin is still true.
		localStorage.setItem(
			"userinfos",
			JSON.stringify({users: {}, currentuser: null, removals: {[UID]: {at: 1}}}),
		);
	};

	const mod = await import("./index");
	initChannelsPage = mod.initChannelsPage;

	expect(domainsRequested).toBe(true);
	expect(booting.loggedin).toBe(true);
	expect(go).toHaveBeenCalledWith("/login");
	expect(initWs).not.toHaveBeenCalled();
});

it("booting.loggedin === false with no tombstone (migration 401 invalidation) routes to /login alone (D8)", async () => {
	const {booting, initWs, go} = resetBootFixture();
	onDomains = () => {
		// Migration's own 401 invalidation flips loggedin to false with no tombstone written.
		booting.json.loggedin = false;
	};

	await initChannelsPage!();

	expect(domainsRequested).toBe(true);
	expect(accountEndedElsewhere(booting)).toBe(false);
	expect(go).toHaveBeenCalledWith("/login");
	expect(initWs).not.toHaveBeenCalled();
});

it("boot refusal shares the page's single /login navigation mark (PR #268 low 1)", async () => {
	const {initWs, go} = resetBootFixture();
	onDomains = () => {
		// Another path (401 or ended-account route) already scheduled /login during the await.
		routeToLoginOnce();
		localStorage.setItem(
			"userinfos",
			JSON.stringify({users: {}, currentuser: null, removals: {[UID]: {at: 1}}}),
		);
	};

	await initChannelsPage!();

	expect(domainsRequested).toBe(true);
	expect(go).toHaveBeenCalledTimes(1);
	expect(go).toHaveBeenCalledWith("/login");
	expect(initWs).not.toHaveBeenCalled();
});
