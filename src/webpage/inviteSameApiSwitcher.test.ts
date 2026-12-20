import {afterAll, expect, it, vi} from "vitest";
import {mountServedPage} from "./test/servedPage";
// @ts-expect-error Vite's ?raw import; its vite/client types aren't loaded here
import pageHtml from "./invite.html?raw";

// Neither seeded account's wellknown matches the invite's instance, so invite.ts enters the
// api-only fallback at import time. Only bob's api matches; alice's api is unrelated, so a
// widened predicate (e.g. () => true) fails the length-1 check below.
const WELLKNOWN = "http://apionlyinvite.test";
const API = WELLKNOWN + "/api/v9";
const CODE = "apionly";
const BOB_WELLKNOWN = "http://bobhost.test";
const UID = "bob@bobhost.test" + BOB_WELLKNOWN;
const OTHER_WELLKNOWN = "http://otherhost.test";
const OTHER_UID = "alice@otherhost.test" + OTHER_WELLKNOWN;
const beforeUrl = location.href;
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
			[OTHER_UID]: {
				email: "alice@otherhost.test",
				username: "alice",
				token: "tok-other",
				serverurls: {
					wellknown: OTHER_WELLKNOWN,
					api: OTHER_WELLKNOWN + "/api/v9",
					cdn: OTHER_WELLKNOWN + "/cdn",
					gateway: "ws://otherhost.test/gateway",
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
	history.replaceState(history.state, "", beforeUrl);
	document.body.replaceChildren();
	localStorage.removeItem("userinfos");
});

await import("./invite");
await I18n.done;

it("the switcher offers the account that joined the fallback's sameApi match", async () => {
	await vi.waitFor(() => expect(document.getElementById("invitename")?.textContent).toBe("Guild"));
	(document.getElementById("AcceptInvite") as HTMLElement).click();
	// Exactly one account row (the switchtable sections are account + login + create), and
	// it is bob's — a sameInstance-only predicate would offer none, and a widened predicate
	// would include the unrelated alice account.
	await vi.waitFor(() =>
		expect(document.querySelectorAll(".accountSwitcher .userinfo")).toHaveLength(1),
	);
	expect(document.querySelector(".accountSwitcher .userinfo")?.textContent).toContain("bob");
	expect(document.querySelector(".accountSwitcher")?.textContent).not.toContain("alice");
});
