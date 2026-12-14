import {afterEach, expect, it, onTestFinished, vi} from "vitest";
import {mountServedPage} from "./test/servedPage";
// @ts-expect-error Vite's ?raw import; its vite/client types aren't loaded here
import pageHtml from "./invite.html?raw";

const WELLKNOWN = "http://loggedoutinvite.test";
const API = WELLKNOWN + "/api/v9";
const CODE = "filterme";

await import("./localuser");
const {Localuser} = await import("./localuser");
const {getBulkUsers} = await import("./utils/utils");
const {I18n} = await import("./i18n");
await I18n.done;

const before = location.href;
let runs = 0;

function seedAccount(email: string, username: string, loggedin: boolean) {
	return {
		[email + WELLKNOWN]: {
			email,
			username,
			token: "tok-" + username,
			loggedin,
			serverurls: {
				wellknown: WELLKNOWN,
				api: API,
				cdn: WELLKNOWN + "/cdn",
				gateway: "ws://loggedoutinvite.test/gateway",
			},
		},
	};
}

function stubInviteNetwork() {
	const realFetch = globalThis.fetch;
	globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
		const url = String(input instanceof Request ? input.url : input);
		if (url === `${API}/invites/${CODE}`) {
			return new Response(JSON.stringify({code: CODE, guild: {id: "700", name: "Guild"}}), {
				headers: {"Content-Type": "application/json"},
			});
		}
		if (url === `${WELLKNOWN}/.well-known/spacebar/client`) {
			return new Response(
				JSON.stringify({
					api: {baseUrl: WELLKNOWN},
					gateway: {baseUrl: "ws://loggedoutinvite.test/gateway"},
					cdn: {baseUrl: WELLKNOWN + "/cdn"},
				}),
				{headers: {"Content-Type": "application/json"}},
			);
		}
		if (url === `${API}/ping`) {
			return new Response("{}", {status: 200});
		}
		return realFetch(input, init);
	}) as typeof fetch;
	onTestFinished(() => {
		globalThis.fetch = realFetch;
	});
}

afterEach(() => {
	history.replaceState(history.state, "", before);
	document.body.replaceChildren();
	localStorage.removeItem("userinfos");
	Localuser.users = {users: {}, currentuser: null};
});

it("an invite page with only a logged-out account offers noAccount() and hides it from the switcher", async () => {
	stubInviteNetwork();
	localStorage.setItem(
		"userinfos",
		JSON.stringify({
			users: seedAccount("ghost@loggedoutinvite.test", "ghost", false),
			currentuser: null,
		}),
	);
	Localuser.users = getBulkUsers();
	history.replaceState(null, "", `/invite/${CODE}?instance=${encodeURIComponent(WELLKNOWN)}`);
	mountServedPage(pageHtml);

	await import(/* @vite-ignore */ "./invite.ts?run=" + ++runs);

	await vi.waitFor(() => expect(document.getElementById("invitename")?.textContent).toBe("Guild"));
	const accept = document.getElementById("AcceptInvite")!;
	expect(accept.textContent).toBe(I18n.htmlPages.noAccount());

	accept.click();
	await vi.waitFor(() =>
		expect(document.querySelector(".accountSwitcher .switchtable")).not.toBeNull(),
	);
	expect(document.querySelectorAll(".accountSwitcher .userinfo")).toHaveLength(0);
});

it("an invite page with a live and a logged-out account shows only the live account in the switcher", async () => {
	stubInviteNetwork();
	localStorage.setItem(
		"userinfos",
		JSON.stringify({
			users: {
				...seedAccount("ghost@loggedoutinvite.test", "ghost", false),
				...seedAccount("live@loggedoutinvite.test", "liveuser", true),
			},
			currentuser: null,
		}),
	);
	Localuser.users = getBulkUsers();
	history.replaceState(null, "", `/invite/${CODE}?instance=${encodeURIComponent(WELLKNOWN)}`);
	mountServedPage(pageHtml);

	await import(/* @vite-ignore */ "./invite.ts?run=" + ++runs);

	await vi.waitFor(() => expect(document.getElementById("invitename")?.textContent).toBe("Guild"));
	const accept = document.getElementById("AcceptInvite")!;
	expect(accept.textContent).toBe(I18n.invite.acceptInvite());

	accept.click();
	await vi.waitFor(() =>
		expect(document.querySelectorAll(".accountSwitcher .userinfo")).toHaveLength(1),
	);
	expect(document.querySelector(".accountSwitcher .userinfo")?.textContent).toContain("liveuser");
	expect(document.querySelector(".accountSwitcher")?.textContent).not.toContain("ghost");
});
