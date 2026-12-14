import {expect, it, vi} from "vitest";
import {mountServedPage} from "../test/servedPage";
// @ts-expect-error Vite's ?raw import; its vite/client types aren't loaded here
import pageHtml from "./authorize.html?raw";

// auth.ts acts once at its first import on an /oauth2 path. Here the only stored account on the
// target instance is marked logged out (`loggedin: false`): per TASK-2(f) it must be ignored so
// the page does not try to authorize with a dead account.
const WELLKNOWN = "http://loggedout-oauth.test";
const API = WELLKNOWN + "/api/v9";
const UID = "dead@loggedout-oauth.test" + WELLKNOWN;
history.replaceState(
	null,
	"",
	`/oauth2/authorize?client_id=9&instance=${encodeURIComponent(WELLKNOWN)}`,
);
localStorage.setItem(
	"userinfos",
	JSON.stringify({
		users: {
			[UID]: {
				email: "dead@loggedout-oauth.test",
				token: "dead-tok",
				loggedin: false,
				serverurls: {
					wellknown: WELLKNOWN,
					api: API,
					cdn: WELLKNOWN + "/cdn",
					gateway: "ws://loggedout-oauth.test/gateway",
				},
			},
		},
		currentuser: UID,
	}),
);

await import("../localuser");
const {I18n} = await import("../i18n");
const {addInstance, captureRequests} = await import("../test/setup");
addInstance(WELLKNOWN);
const authorizeCalls = captureRequests(API + "/oauth2/authorize/", () =>
	Response.json({code: 0, message: "401: Unauthorized"}, {status: 401}),
);
mountServedPage(pageHtml);
await import("./auth");
await I18n.done;

it("filters out accounts marked logged out on /oauth2/authorize (TASK-2(f))", async () => {
	await vi.waitFor(() => expect(document.getElementById("AcceptInvite")?.textContent).not.toBe(""));
	expect(document.getElementById("AcceptInvite")?.textContent).toBe(I18n.invite.botNoAccount());
	expect(authorizeCalls).toHaveLength(0);
});
