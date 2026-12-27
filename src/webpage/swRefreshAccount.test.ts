import {afterEach, beforeEach, expect, it, vi} from "vitest";

// The app's modules import each other in cycles that evaluate correctly only in the entry's
// order (index.ts imports localuser first) — same bootstrap as the other suites.
const {Localuser} = await import("./localuser");
const {SW, Specialuser} = await import("./utils/utils");
const {captureRequests, snapshotUserinfos} = await import("./test/setup");

/** A signed-in account on the instance at `origin`, stored as adduser leaves it: a session
 * only ever runs on an account the store (or the overlay) holds, and a save refuses to store
 * an account that isn't there. */
function account(origin: string, token: string) {
	const json = {
		serverurls: {
			api: origin + "/api/v9",
			cdn: origin,
			gateway: origin.replace(/^http/, "ws"),
			wellknown: origin,
		},
		email: "me@" + new URL(origin).host,
		token,
	};
	const info = JSON.parse(localStorage.getItem("userinfos") ?? "{}") as {
		currentuser?: string | null;
		users?: Record<string, unknown>;
	};
	info.users ??= {};
	info.users[json.email + json.serverurls.wellknown] = json;
	localStorage.setItem(
		"userinfos",
		JSON.stringify({currentuser: info.currentuser ?? null, users: info.users}),
	);
	return new Specialuser(json);
}

/** The page's elements an account writes into when it loads (hints) and unloads (lists). */
const pageIds = ["searchBox", "servers", "channels"];
const restoreUserinfos = snapshotUserinfos();
let swRefreshBefore: Set<unknown>;
const constructed: InstanceType<typeof Localuser>[] = [];

beforeEach(() => {
	for (const id of pageIds) {
		if (!document.getElementById(id)) {
			const div = document.createElement("div");
			div.id = id;
			document.body.append(div);
		}
	}
	swRefreshBefore = new Set(SW.eventListeners.get("refreshURL"));
});

afterEach(() => {
	vi.useRealTimers();
	vi.restoreAllMocks();
	for (const u of constructed.splice(0)) u.uncaptureRefreshURL();
	const listeners = SW.eventListeners.get("refreshURL");
	for (const listener of listeners ?? []) {
		if (!swRefreshBefore.has(listener)) listeners?.delete(listener);
	}
	localStorage.removeItem("userinfos");
	for (const id of pageIds) document.getElementById(id)?.remove();
	restoreUserinfos();
});

it("the active account refreshes its own CDN's links with its own instance", async () => {
	vi.useFakeTimers();
	const replies: unknown[] = [];
	vi.spyOn(SW, "postMessage").mockImplementation(async (m) => void replies.push(m));
	const refresh = captureRequests("https://home.test/api/v9/attachments/refresh-urls", () =>
		Response.json({refreshed_urls: ["https://home.test/attachments/1/2/b.png?ex=ff"]}),
	);
	constructed.push(new Localuser(account("https://home.test", "home-token")));
	replies.length = 0;

	await SW.handleMessage({code: "refreshURL", url: "https://home.test/attachments/1/2/b.png"});
	// The batching timer, then the response's body (real async work) before the reply.
	await vi.advanceTimersByTimeAsync(200);
	vi.useRealTimers();
	await vi.waitFor(() => expect(replies).toHaveLength(1));

	expect(refresh).toEqual([{attachment_urls: ["https://home.test/attachments/1/2/b.png"]}]);
	expect(replies).toEqual([
		{
			code: "refreshedUrl",
			url: "https://home.test/attachments/1/2/b.png?ex=ff",
			oldurl: "https://home.test/attachments/1/2/b.png",
		},
	]);
});

it("a switched-away account stops answering refreshes and the active account skips foreign CDN hosts", async () => {
	vi.useFakeTimers();
	const replies: unknown[] = [];
	vi.spyOn(SW, "postMessage").mockImplementation(async (m) => void replies.push(m));
	const oldRefresh = captureRequests("https://old.test/api/v9/attachments/refresh-urls", () =>
		Response.json({refreshed_urls: ["https://old.test/attachments/1/2/a.png?ex=ff"]}),
	);
	const newRefresh = captureRequests("https://new.test/api/v9/attachments/refresh-urls", () =>
		Response.json({refreshed_urls: []}),
	);
	const oldUser = new Localuser(account("https://old.test", "old-token"));
	constructed.push(oldUser);
	oldUser.unload();
	oldUser.swapped = true;
	constructed.push(new Localuser(account("https://new.test", "new-token")));
	replies.length = 0;

	await SW.handleMessage({code: "refreshURL", url: "https://old.test/attachments/1/2/a.png"});
	await vi.advanceTimersByTimeAsync(200);

	expect(oldRefresh).toHaveLength(0);
	expect(newRefresh).toHaveLength(0);
	expect(replies).toEqual([
		{
			code: "refreshedUrl",
			url: "https://old.test/attachments/1/2/a.png",
			oldurl: "https://old.test/attachments/1/2/a.png",
		},
	]);
});
