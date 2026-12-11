import {afterAll, expect, it, vi} from "vitest";
import {mountServedPage} from "./test/servedPage";
// @ts-expect-error Vite's ?raw import; its vite/client types aren't loaded here
import pageHtml from "./invite.html?raw";

// The stored account's wellknown DIFFERS from the invite's instance; only the api matches.
// invite.ts resolves the fallback at import time, so this seed must be the only account.
const WELLKNOWN = "http://apionlyinvite.test";
const API = WELLKNOWN + "/api/v9";
const CODE = "apionly";
const BOB_WELLKNOWN = "http://bobhost.test";
const UID = "bob@bobhost.test" + BOB_WELLKNOWN;
history.replaceState(null, "", `/invite/${CODE}?instance=${encodeURIComponent(WELLKNOWN)}`);
localStorage.setItem(
	"userinfos",
	JSON.stringify({
		users: {
			[UID]: {
				email: "bob@bobhost.test",
				username: "bob",
				token: "tok",
				serverurls: {
					wellknown: BOB_WELLKNOWN,
					api: API,
					cdn: BOB_WELLKNOWN + "/cdn",
					gateway: "ws://bobhost.test/gateway",
				},
			},
		},
		currentuser: null,
	}),
);

// The app's modules import each other in cycles that evaluate correctly only in the entry's
// order (index.ts imports localuser first).
await import("./localuser");
const {I18n} = await import("./i18n");
mountServedPage(pageHtml);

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
				gateway: {baseUrl: "ws://apionlyinvite.test/gateway"},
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

afterAll(() => {
	globalThis.fetch = realFetch;
	localStorage.removeItem("userinfos");
});

await import("./invite");
await I18n.done;

it("the switcher offers the account that joined the fallback's sameApi match", async () => {
	await vi.waitFor(() => expect(document.getElementById("invitename")?.textContent).toBe("Guild"));
	(document.getElementById("AcceptInvite") as HTMLElement).click();
	// Exactly one account row (the switchtable sections are account + login + create), and
	// it is bob's — a sameInstance-only predicate would offer none.
	await vi.waitFor(() =>
		expect(document.querySelectorAll(".accountSwitcher .userinfo")).toHaveLength(1),
	);
	expect(document.querySelector(".accountSwitcher .userinfo")?.textContent).toContain("bob");
});
