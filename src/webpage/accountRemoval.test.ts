import {afterEach, beforeEach, expect, it, vi} from "vitest";

// The app's modules import each other in cycles that evaluate correctly only in the entry's
// order (index.ts imports localuser first) — same bootstrap as the other suites.
const {Localuser} = await import("./localuser");
const {SW, Specialuser, getBulkUsers, setDefaults} = await import("./utils/utils");
const {I18n} = await import("./i18n");
const {captureRequests} = await import("./test/setup");
const {FakeWebSocket} = await import("./test/gateway");
await I18n.done;

/** A signed-in account on the instance at `origin`, as stored. */
function stored(origin: string, email = "me@" + new URL(origin).host) {
	return {
		serverurls: {
			api: origin + "/api/v9",
			cdn: origin,
			gateway: origin.replace(/^http/, "ws"),
			wellknown: origin,
		},
		email,
		token: "token-" + origin,
	};
}
const uidOf = (json: ReturnType<typeof stored>) => json.email + json.serverurls.wellknown;

/** Stores `accounts` (the first one in use) and loads them the way the app does at boot. */
function signIn(...accounts: ReturnType<typeof stored>[]) {
	localStorage.setItem(
		"userinfos",
		JSON.stringify({
			currentuser: uidOf(accounts[0]),
			users: Object.fromEntries(accounts.map((a) => [uidOf(a), a])),
		}),
	);
	setDefaults();
	Localuser.users = getBulkUsers();
	sessionStorage.setItem("currentuser", uidOf(accounts[0]));
	return accounts.map((a) => Localuser.users.users[uidOf(a)] as InstanceType<typeof Specialuser>);
}
const storedUids = () => Object.keys(JSON.parse(localStorage.getItem("userinfos")!).users);

/** The page's elements an account writes into when it loads (hints) and unloads (lists), and
 * the loading screen an account switch shows. */
const pageIds = ["searchBox", "servers", "channels", "loading", "load-desc"];
const realWebSocket = globalThis.WebSocket;
beforeEach(() => {
	for (const id of pageIds) {
		const div = document.createElement("div");
		div.id = id;
		document.body.append(div);
	}
	globalThis.WebSocket = FakeWebSocket as unknown as typeof WebSocket;
});
afterEach(async () => {
	globalThis.WebSocket = realWebSocket;
	vi.restoreAllMocks();
	SW.eventListeners.clear();
	for (const id of pageIds) document.getElementById(id)?.remove();
	for (const el of document.querySelectorAll(".accountSwitcher, .background")) el.remove();
	localStorage.removeItem("userinfos");
	localStorage.removeItem("channelDraftsV1");
	sessionStorage.removeItem("currentuser");
	sessionStorage.removeItem("cstatus");
	await caches.delete("cdn");
	await caches.delete("save");
});

/** Logs `account` out with the instance refusing every try, then picks "Continue anyways":
 * the account is removed from this device only. */
async function logOutLocally(account: InstanceType<typeof Specialuser>) {
	captureRequests(account.serverurls.api + "/auth/logout", () => new Response(null, {status: 500}));
	const done = account.logout();
	const cont = await vi.waitFor(() => {
		const button = [...document.querySelectorAll("button")].find(
			(b) => b.textContent === I18n.logout.error.cont(),
		);
		if (!button) throw new Error("no dialog yet");
		return button;
	});
	cont.click();
	expect(await done).toBe(true);
}

it("logging out of the account in use on this device only ends its session on this page", async () => {
	const [a] = signIn(stored("https://a.test"), stored("https://b.test"));
	const session = new Localuser(a);
	const socket = new FakeWebSocket("wss://a.test");
	session.ws = socket as unknown as WebSocket;

	await logOutLocally(a);

	// The socket closes and the session stops answering for the account (E4's link refreshes
	// key on `swapped`).
	expect(socket.closed).toBe(4040);
	expect(session.swapped).toBe(true);
	expect(storedUids()).toEqual([uidOf(stored("https://b.test"))]);
});

it("an account logged out doesn't write itself back into the store", async () => {
	const [a] = signIn(stored("https://a.test"), stored("https://b.test"));
	await logOutLocally(a);

	// What a session still holding the account saves (an avatar, a guild's settings).
	a.pfpsrc = "https://a.test/avatars/1/x.png";

	expect(storedUids()).toEqual([uidOf(stored("https://b.test"))]);
});

it("an account logged out is neither offered again nor saved back by the next account switch", async () => {
	const [, b] = signIn(stored("https://a.test"), stored("https://b.test"));
	captureRequests(b.serverurls.api + "/auth/logout");
	await b.logout();

	// The switcher's list, as it opens next in the same page.
	const switching = Localuser.showAccountSwitcher();
	const rows = await vi.waitFor(() => {
		const found = [...document.querySelectorAll<HTMLElement>(".accountSwitcher .switchtable")];
		if (!found.length) throw new Error("no switcher yet");
		return found;
	});
	const names = rows.map((r) => r.querySelector(".serverURL")?.textContent).filter(Boolean);
	expect(names).toEqual(["a.test"]);

	rows.find((r) => r.querySelector(".serverURL")?.textContent === "a.test")!.click();
	await switching;
	expect(storedUids()).toEqual([uidOf(stored("https://a.test"))]);
});

it("logging out forgets the account's drafts, and only its own", async () => {
	// An account on another port of the same host: its uid starts with the first one's.
	const [a] = signIn(
		stored("https://a.test"),
		stored("https://b.test"),
		stored("https://a.test:8080", "me@a.test"),
	);
	const a1 = `${uidOf(stored("https://a.test"))}:111`;
	const b1 = `${uidOf(stored("https://b.test"))}:111`;
	const port1 = `${uidOf(stored("https://a.test:8080", "me@a.test"))}:111`;
	localStorage.setItem(
		"channelDraftsV1",
		JSON.stringify({[a1]: "half a secret", [b1]: "b's draft", [port1]: "the port's draft"}),
	);

	await logOutLocally(a);

	expect(JSON.parse(localStorage.getItem("channelDraftsV1")!)).toEqual({
		[b1]: "b's draft",
		[port1]: "the port's draft",
	});
});

it("logging out clears the attachments cached on this device and the list of them", async () => {
	const [a] = signIn(stored("https://a.test"), stored("https://b.test"));
	const file = "https://a.test/attachments/1/2/a.png";
	await (await caches.open("cdn")).put(file, new Response("picture"));
	await (await caches.open("save")).put("/save", new Response(JSON.stringify({[file]: 1})));

	await logOutLocally(a);

	expect(await caches.has("cdn")).toBe(false);
	const index = await (await (await caches.open("save")).match("/save"))?.text();
	expect(index ?? "{}").not.toContain(file);
});

it("a cache that can't be cleared doesn't fail the logout: the account is gone, the rest is cleared", async () => {
	const [a] = signIn(stored("https://a.test"), stored("https://b.test"));
	const file = "https://a.test/attachments/1/2/a.png";
	await (await caches.open("save")).put("/save", new Response(JSON.stringify({[file]: 1})));
	const refused = new DOMException("The operation is insecure.", "SecurityError");
	vi.spyOn(CacheStorage.prototype, "delete").mockRejectedValue(refused);
	const logged = vi.spyOn(console, "error").mockImplementation(() => {});

	await logOutLocally(a);

	expect(storedUids()).toEqual([uidOf(stored("https://b.test"))]);
	expect(logged.mock.calls.some((call) => call.includes(refused))).toBe(true);
	// The list of cached files is its own step: it goes although the files' cache didn't.
	const index = await (await (await caches.open("save")).match("/save"))?.text();
	expect(index ?? "{}").not.toContain(file);
});

it("a custom status is sent to the instance and kept nowhere on this device", async () => {
	const [a] = signIn(stored("https://a.test"));
	const session = new Localuser(a);
	const patch = captureRequests("https://a.test/api/v9/users/@me/settings", () =>
		Response.json({}),
	);
	Localuser.userMenu.makemenu(0, 0, session);
	[...document.querySelectorAll<HTMLElement>(".contextbutton, button")]
		.find((b) => b.textContent === I18n.localuser.addStatus())!
		.click();
	const input = await vi.waitFor(() => {
		const found = document.querySelector<HTMLInputElement>(".dialogModal input");
		if (!found) throw new Error("no status dialog yet");
		return found;
	});
	input.value = "out to lunch";
	input.dispatchEvent(new Event("input"));
	[...document.querySelectorAll<HTMLButtonElement>(".dialogModal button")]
		.find((b) => b.textContent === I18n.submit())!
		.click();

	await vi.waitFor(() => expect(patch).toHaveLength(1));
	expect(patch[0]).toEqual({custom_status: {text: "out to lunch"}});
	await new Promise((res) => setTimeout(res, 50));
	expect(sessionStorage.getItem("cstatus")).toBeNull();
});

it("logging out from the switcher's menu does what its button does", async () => {
	const [, b] = signIn(stored("https://a.test"), stored("https://b.test"));
	captureRequests(b.serverurls.api + "/auth/logout");
	const {AccountSwitcher} = await import("./utils/switcher");
	void new AccountSwitcher().show();
	const rowOf = (host: string) =>
		[...document.querySelectorAll<HTMLElement>(".accountSwitcher .switchtable")].find(
			(r) => r.querySelector(".serverURL")?.textContent === host,
		);
	const row = await vi.waitFor(() => rowOf("b.test") ?? Promise.reject(new Error("no row yet")));
	document.body.append(row.closest(".accountSwitcher")!);

	row.dispatchEvent(new MouseEvent("contextmenu", {bubbles: true, cancelable: true}));
	[...document.querySelectorAll<HTMLElement>("button")]
		.find((el) => el.textContent === I18n.logout.logoutOfAccount())!
		.click();

	await vi.waitFor(() => expect(rowOf("b.test")).toBeUndefined());
	expect(b.removed).toBe(true);
	expect(storedUids()).toEqual([uidOf(stored("https://a.test"))]);
});
