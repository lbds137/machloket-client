import {afterAll, expect, it, vi} from "vitest";
import {mountServedPage} from "./test/servedPage";
// @ts-expect-error Vite's ?raw import; its vite/client types aren't loaded here
import pageHtml from "./invite.html?raw";

// Design doc D8 item 4: a logout in another tab that lands while the join request is in flight
// refuses the switch after the join, and the page does not land in the ended account.
// invite.ts runs its page code when it is imported, and only on an /invite path; the URL, the
// stored account and the page elements are set before the imports below (as in
// inviteAcceptQuotaFull.test.ts).
const WELLKNOWN = "http://racedinvite.test";
const API = WELLKNOWN + "/api/v9";
const CODE = "raced";
const UID = "ann@racedinvite.test" + WELLKNOWN;
history.replaceState(null, "", `/invite/${CODE}?instance=${encodeURIComponent(WELLKNOWN)}`);
localStorage.setItem(
	"userinfos",
	JSON.stringify({
		users: {
			[UID]: {
				email: "ann@racedinvite.test",
				username: "Ann",
				token: "tok",
				serverurls: {
					wellknown: WELLKNOWN,
					api: API,
					cdn: WELLKNOWN + "/cdn",
					gateway: "ws://racedinvite.test/gateway",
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

const posts: string[] = [];
const realFetch = globalThis.fetch;
globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
	const url = String(input instanceof Request ? input.url : input);
	if (url === `${API}/invites/${CODE}`) {
		if ((init?.method ?? "GET") === "POST") {
			posts.push(url);
			// Another tab's logout lands while the join is in flight.
			localStorage.setItem(
				"userinfos",
				JSON.stringify({users: {}, currentuser: null, removals: {[UID]: {at: 1}}}),
			);
			return new Response(JSON.stringify({guild: {id: "700"}}), {
				headers: {"Content-Type": "application/json"},
			});
		}
		return new Response(JSON.stringify({code: CODE, guild: {id: "700", name: "Guild"}}), {
			headers: {"Content-Type": "application/json"},
		});
	}
	return realFetch(input, init);
}) as typeof fetch;

afterAll(() => {
	globalThis.fetch = realFetch;
	vi.restoreAllMocks();
	localStorage.removeItem("userinfos");
	sessionStorage.removeItem("currentuser");
});

const {pageNav} = await import("./invite");
await I18n.done;

it("a logout elsewhere during the join refuses the switch: the notice, no landing, nothing written", async () => {
	const alert = vi.spyOn(window, "alert").mockImplementation(() => {});
	vi.spyOn(console, "warn").mockImplementation(() => {});
	vi.spyOn(console, "error").mockImplementation(() => {});
	const go = vi.spyOn(pageNav, "go").mockImplementation(() => {});
	await vi.waitFor(() => expect(document.getElementById("invitename")?.textContent).toBe("Guild"));

	document.getElementById("AcceptInvite")!.click();
	await vi.waitFor(() =>
		expect(document.querySelector(".accountSwitcher .switchtable")).not.toBeNull(),
	);
	(document.querySelector(".accountSwitcher .switchtable") as HTMLElement).click();
	await vi.waitFor(() => expect(posts).toHaveLength(1));
	await vi.waitFor(() => expect(alert).toHaveBeenCalled());
	await new Promise((resolve) => setTimeout(resolve, 20));

	expect(alert).toHaveBeenCalledWith(I18n.accountEndedElsewhere("Ann"));
	expect(go).not.toHaveBeenCalled();
	expect(JSON.parse(localStorage.getItem("userinfos")!).users).toEqual({});
	expect(sessionStorage.getItem("currentuser")).toBeNull();
});
