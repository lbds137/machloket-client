import {afterAll, expect, it, vi} from "vitest";
import {mountServedPage} from "./test/servedPage";
// @ts-expect-error Vite's ?raw import; its vite/client types aren't loaded here
import appHtml from "./app.html?raw";

// Design doc D8 (review r2 finding 6): on /channels boot, if the booting account is logged out in
// another tab while startCookieMigration().beforeStart awaits the network (before new Localuser
// registers activeAccountUid), boot routes to /login instead of constructing Localuser on an
// ended account.
const WELLKNOWN = "http://bootended.test";
const API = WELLKNOWN + "/api/v9";
const UID = "ann@bootended.test" + WELLKNOWN;
history.replaceState(null, "", "/channels/@me");
sessionStorage.removeItem("currentuser");
localStorage.setItem(
	"userinfos",
	JSON.stringify({
		users: {
			[UID]: {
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
			},
		},
		currentuser: UID,
	}),
);

// The app's modules import each other in cycles that evaluate correctly only in the entry's
// order (index.ts imports localuser first).
const {Localuser} = await import("./localuser");
const {handleRekeyStorageEvent, SW} = await import("./utils/utils");
const {pageNav} = await import("./utils/netUtils");
const {resetUnauthorizedNavForTests} = await import("./utils/apiFetch");
mountServedPage(appHtml);

const realFetch = globalThis.fetch;
let domainsRequested = false;
globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
	const url = String(input instanceof Request ? input.url : input);
	if (url === `${API}/policies/instance/domains`) {
		domainsRequested = true;
		// Another tab logs the booting account out while startCookieMigration awaits discovery,
		// before new Localuser registers activeAccountUid.
		localStorage.setItem(
			"userinfos",
			JSON.stringify({users: {}, currentuser: null, removals: {[UID]: {at: 1}}}),
		);
		handleRekeyStorageEvent(new StorageEvent("storage", {key: "userinfos", newValue: "{}"}));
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

it("an account logged out during startCookieMigration routes to /login instead of constructing Localuser (D8)", async () => {
	resetUnauthorizedNavForTests();
	vi.spyOn(SW, "postMessage").mockResolvedValue();
	const initWs = vi
		.spyOn(Localuser.prototype, "initwebsocket")
		.mockReturnValue(new Promise(() => {}));
	const go = vi.spyOn(pageNav, "go").mockImplementation(() => {});
	vi.spyOn(console, "warn").mockImplementation(() => {});
	vi.spyOn(console, "error").mockImplementation(() => {});

	await import("./index");

	expect(domainsRequested).toBe(true);
	expect(go).toHaveBeenCalledWith("/login");
	expect(initWs).not.toHaveBeenCalled();
});
