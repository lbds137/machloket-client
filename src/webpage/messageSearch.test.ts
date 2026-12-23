import {afterEach, expect, it, onTestFinished, vi} from "vitest";
import {captureRequests, drain} from "./test/setup";

// The app's modules import each other in cycles that evaluate correctly only in the entry's
// order (index.ts imports localuser first).
const {Localuser} = await import("./localuser");
const {Guild} = await import("./guild");
const {I18n} = await import("./i18n");
await I18n.done;

const API = "http://search.test/api/v9";
const SEARCH = API + "/guilds/g1/messages/search/";

afterEach(() => {
	document.body.replaceChildren();
});

it("an answer with no message list says so instead of keeping the last results", async () => {
	captureRequests(SEARCH, () => Response.json({}));
	const {localuser, sideDiv} = searcher("hit from the last search");

	localuser.mSearch("hello");

	await vi.waitFor(() => expect(sideDiv.textContent).toBe(I18n.requestFailed("HTTP 200")));
});

/** A user looking at guild g1, with the search panel in the page; the panel holds `shown`. */
function searcher(shown = "") {
	const sideContainDiv = Object.assign(document.createElement("div"), {id: "sideContainDiv"});
	const sideDiv = Object.assign(document.createElement("div"), {id: "sideDiv"});
	sideDiv.textContent = shown;
	sideContainDiv.append(sideDiv);
	document.body.append(sideContainDiv);
	const localuser = Object.assign(Object.create(Localuser.prototype), {
		info: {api: API},
		headers: {Authorization: "t"},
		channelids: new Map(),
		messages: new Map(),
		// What a new channel reads of its account.
		takeKeptFiles: () => undefined,
		userinfo: {localuserStore: {guilds: {g1: {channels: {}}}}},
		unknownRead: new Map(),
	}) as InstanceType<typeof Localuser>;
	localuser.lookingguild = Object.assign(Object.create(Guild.prototype), {
		id: "g1",
		owner: localuser,
		headers: {Authorization: "t"},
	});
	return {localuser, sideDiv};
}

it("a refused re-sort says why inside the panel, keeping its sort bar and page buttons", async () => {
	const answers = [
		Response.json({messages: [], total_results: 0}),
		Response.json({code: 50001, message: "Missing Access"}, {status: 403}),
	];
	captureRequests(SEARCH, () => answers.shift()!);
	const {localuser, sideDiv} = searcher();
	localuser.mSearch("hello");
	await vi.waitFor(() => expect(sideDiv.querySelector(".sortBar")).not.toBeNull());
	sideDiv.scrollTop = 0;

	(sideDiv.querySelector(".sortBar button:last-child") as HTMLButtonElement).click();

	await vi.waitFor(() =>
		expect(sideDiv.querySelector("h3.searchRefusal")?.textContent).toBe(
			I18n.requestFailed("Missing Access"),
		),
	);
	expect(sideDiv.querySelector(".sortBar")).not.toBeNull();
	expect(sideDiv.querySelector(".searchNavButtons")).not.toBeNull();
	expect(sideDiv.textContent).not.toContain(I18n.search.nofind());
});

/** Channel c1 holding message m1, which renders as "old hit". */
function channelWithHit(localuser: InstanceType<typeof Localuser>) {
	const channel = {name: "general", messages: new Map()};
	const hit = {
		channel,
		buildhtml: () => Object.assign(document.createElement("div"), {textContent: "old hit"}),
		spokenText: () => "someone: old hit",
	};
	channel.messages.set("m1", hit);
	localuser.channelids.set("c1", channel as never);
	return {messages: [[{id: "m1", channel_id: "c1"}]], total_results: 1};
}

it("a refused filter change drops the old filter's results", async () => {
	const refused = Response.json({code: 50001, message: "Missing Access"}, {status: 403});
	const {localuser, sideDiv} = searcher();
	const answers = [Response.json(channelWithHit(localuser)), refused];
	captureRequests(SEARCH, () => answers.shift()!);
	localuser.mSearch("hello");
	await vi.waitFor(() => expect(sideDiv.textContent).toContain("old hit"));

	(sideDiv.querySelector(".sortBar button") as HTMLButtonElement).click();
	(document.querySelector(".background") as HTMLElement).click();

	await vi.waitFor(() => expect(sideDiv.querySelector("h3.searchRefusal")).not.toBeNull());
	expect(sideDiv.textContent).not.toContain("old hit");
	expect(sideDiv.querySelector(".sortBar")).not.toBeNull();
});

it("a refused re-sort leaves the picked order highlighted, the order a retry uses", async () => {
	const answers = [
		Response.json({messages: [], total_results: 0}),
		Response.json({code: 50001, message: "Missing Access"}, {status: 403}),
	];
	captureRequests(SEARCH, () => answers.shift()!);
	const {localuser, sideDiv} = searcher();
	localuser.mSearch("hello");
	await vi.waitFor(() => expect(sideDiv.querySelector(".sortBar")).not.toBeNull());
	const [newest, oldest] = [...sideDiv.querySelectorAll(".sortBar button")].slice(-2);
	const pressed = () => [newest, oldest].map((b) => b.getAttribute("aria-pressed"));
	expect(pressed()).toEqual(["true", "false"]);

	(oldest as HTMLButtonElement).click();

	await vi.waitFor(() => expect(sideDiv.querySelector("h3.searchRefusal")).not.toBeNull());
	expect(oldest.classList.contains("selectedB")).toBe(true);
	expect(newest.classList.contains("selectedB")).toBe(false);
	expect(pressed()).toEqual(["false", "true"]);
});

it("a page that comes back empty, then refused on the page before, keeps the sort bar", async () => {
	const {localuser, sideDiv} = searcher();
	const fifty = channelWithHit(localuser);
	fifty.messages = Array.from({length: 50}, () => [{id: "m1", channel_id: "c1"}]);
	const answers = [
		Response.json(fifty),
		Response.json({messages: [], total_results: 50}),
		Response.json({code: 50001, message: "Missing Access"}, {status: 403}),
	];
	captureRequests(SEARCH, () => answers.shift()!);
	localuser.mSearch("hello");
	await vi.waitFor(() => expect(sideDiv.querySelector(".searchNavButtons")).not.toBeNull());

	(sideDiv.querySelector(".searchNavButtons button:last-child") as HTMLButtonElement).click();

	await vi.waitFor(() => expect(sideDiv.querySelector("h3.searchRefusal")).not.toBeNull());
	expect(sideDiv.querySelector(".sortBar")).not.toBeNull();
});

it("a DM search with no channel open clears the last search's results", async () => {
	const {localuser, sideDiv} = searcher("hit from the last search");
	Object.assign(localuser, {lookingguild: {id: "@me"}, channelfocus: undefined});

	localuser.mSearch("hello");

	expect(sideDiv.textContent).toBe("");
});

it.each([
	{where: "a server", lookingguild: {id: "g1", members: new Set(), channels: []}, offered: true},
	{where: "a DM", lookingguild: {id: "@me"}, offered: false},
])("$where search's filters offer Mentions: $offered", async ({lookingguild, offered}) => {
	for (const url of [SEARCH, API + "/channels/dm1/messages/search/"]) {
		captureRequests(url, () => Response.json({messages: [], total_results: 0}));
	}
	const {localuser, sideDiv} = searcher();
	Object.assign(localuser, {
		lookingguild,
		channelfocus: {id: "dm1", users: []},
		userMap: new Map(),
	});
	localuser.mSearch("hello");
	await vi.waitFor(() => expect(sideDiv.querySelector(".sortBar")).not.toBeNull());

	(sideDiv.querySelector(".sortBar button") as HTMLButtonElement).click();

	const dialog = document.querySelector(".background")!.textContent;
	expect(dialog).toContain(I18n.search.authors());
	if (offered) expect(dialog).toContain(I18n.search.mentions());
	else expect(dialog).not.toContain(I18n.search.mentions());
});

it("a new search's refused first page doesn't keep the last search's sort bar", async () => {
	const answers = [
		Response.json({messages: [], total_results: 0}),
		Response.json({code: 50001, message: "Missing Access"}, {status: 403}),
	];
	captureRequests(SEARCH, () => answers.shift()!);
	const {localuser, sideDiv} = searcher();
	localuser.mSearch("hello");
	await vi.waitFor(() => expect(sideDiv.querySelector(".sortBar")).not.toBeNull());

	localuser.mSearch("goodbye");

	await vi.waitFor(() => expect(sideDiv.querySelector("h3.searchRefusal")).not.toBeNull());
	expect(sideDiv.querySelector(".sortBar")).toBeNull();
});

it("a first-page refusal is a heading", async () => {
	captureRequests(SEARCH, () =>
		Response.json({code: 50001, message: "Missing Access"}, {status: 403}),
	);
	const {localuser, sideDiv} = searcher();

	localuser.mSearch("hello");

	await vi.waitFor(() =>
		expect(sideDiv.querySelector("h3.searchRefusal")?.textContent).toBe(
			I18n.requestFailed("Missing Access"),
		),
	);
});

it("a DM search with no channel open asks nothing", async () => {
	const sent = captureRequests(API + "/channels/undefined/messages/search/", () =>
		Response.json({messages: []}),
	);
	const {localuser} = searcher();
	Object.assign(localuser, {lookingguild: {id: "@me"}, channelfocus: undefined});

	localuser.mSearch("hello");
	await new Promise((r) => setTimeout(r, 50));

	expect(sent).toEqual([]);
});

it("a refused search says why instead of keeping the last search's results", async () => {
	captureRequests(SEARCH, () =>
		Response.json({code: 50001, message: "Missing Access"}, {status: 403}),
	);
	const {localuser, sideDiv} = searcher("hit from the last search");

	localuser.mSearch("hello");

	await vi.waitFor(() => expect(sideDiv.textContent).toBe(I18n.requestFailed("Missing Access")));
});

it("a search that never reached the server says it's offline", async () => {
	captureRequests(SEARCH, () => Promise.reject(new TypeError("Failed to fetch")));
	const {localuser, sideDiv} = searcher("hit from the last search");

	localuser.mSearch("hello");

	await vi.waitFor(() => expect(sideDiv.textContent).toBe(I18n.requestFailed("offline")));
});

it("a rate-limited search asks again once the server's window is over", async () => {
	const answers = [
		Response.json({message: "You are being rate limited.", retry_after: 0.01}, {status: 429}),
		Response.json({messages: [], total_results: 0}),
	];
	const sent = captureRequests(SEARCH, () => answers.shift()!);
	const {localuser, sideDiv} = searcher();

	localuser.mSearch("hello");

	await vi.waitFor(() => expect(sideDiv.textContent).toContain(I18n.search.nofind()));
	expect(sent).toHaveLength(2);
});

it("an answer to a search the user has replaced is dropped, refusal or not", async () => {
	let answer: (res: Response) => void = () => {};
	captureRequests(SEARCH, () => new Promise<Response>((r) => (answer = r)));
	const {localuser, sideDiv} = searcher();

	localuser.mSearch("first");
	localuser.curSearch = Symbol("a newer search");
	answer(Response.json({code: 50001, message: "Missing Access"}, {status: 403}));
	await new Promise((r) => setTimeout(r, 50));

	expect(sideDiv.textContent).toBe("");
});

/** Runs a search answered with these pages, as [hits, how many of them are in a channel this
 * client doesn't know, the server's total]; returns the Next button of the page on show. */
async function paged(...pages: [hits: number, unknown: number, total: number][]) {
	const {localuser, sideDiv} = searcher();
	channelWithHit(localuser);
	captureRequests(API + "/channels/archived", () => new Response(null, {status: 404}));
	const asked = captureRequests(SEARCH, () => {
		const [hits, unknown, total_results] = pages.shift()!;
		const messages = Array.from({length: hits}, (_, i) => [
			{id: "m1", channel_id: i < unknown ? "archived" : "c1"},
		]);
		return Response.json({messages, total_results});
	});
	const next = () =>
		sideDiv.querySelector<HTMLButtonElement>(".searchNavButtons button:last-child")!;
	localuser.mSearch("hello");
	await vi.waitFor(() => expect(next()).not.toBeNull());
	return {next, asked, sideDiv};
}

it("a hit in a channel this client doesn't know doesn't end the search early", async () => {
	const {next} = await paged([50, 1, 120]);
	expect(next().disabled).toBe(false);
});

it("a DM search leaves out a hit in a channel this client doesn't know", async () => {
	const {localuser, sideDiv} = searcher();
	channelWithHit(localuser);
	Object.assign(localuser, {lookingguild: {id: "@me"}, channelfocus: {id: "dm1", users: []}});
	const looked = captureRequests(API + "/channels/gone", () => new Response(null, {status: 404}));
	captureRequests(API + "/channels/dm1/messages/search/", () =>
		Response.json({
			messages: [[{id: "m2", channel_id: "gone"}], [{id: "m1", channel_id: "c1"}]],
			total_results: 2,
		}),
	);

	localuser.mSearch("hello");

	await vi.waitFor(() => expect(sideDiv.textContent).toContain("old hit"));
	expect(sideDiv.textContent!.split("old hit")).toHaveLength(2);
	// Only a server has threads to look up.
	expect(looked).toHaveLength(0);
});

it("the server's total ends the search on a full last page", async () => {
	const {next, asked} = await paged([50, 0, 100], [50, 0, 100]);
	const first = next();
	first.click();
	await vi.waitFor(() => expect(next()).not.toBe(first));
	expect(asked).toHaveLength(2);
	expect(next().disabled).toBe(true);
});

it("a page with no hit this client can place isn't taken for the end", async () => {
	const {next, asked} = await paged([50, 0, 120], [50, 50, 120], [20, 0, 120]);
	const first = next();
	first.click();
	await vi.waitFor(() => expect(next()).not.toBe(first));
	expect(asked).toHaveLength(2);
	expect(next().disabled).toBe(false);
});

it("a total that only counts the page (stock Spacebar) still offers the next one", async () => {
	const {next} = await paged([50, 0, 50]);
	expect(next().disabled).toBe(false);
});

it("a short page is the last one", async () => {
	const {next} = await paged([20, 0, 20]);
	expect(next().disabled).toBe(true);
});

it("lifting a filter that left one page offers the next page again", async () => {
	const {next, asked, sideDiv} = await paged([20, 0, 20], [50, 0, 120]);
	const first = next();
	expect(first.disabled).toBe(true);
	[...sideDiv.querySelectorAll("button")]
		.find((b) => b.textContent === I18n.search.settings())!
		.click();
	document.querySelector<HTMLElement>(".background")!.click();
	await vi.waitFor(() => expect(next()).not.toBe(first));
	expect(asked).toHaveLength(2);
	expect(next().disabled).toBe(false);
});

it("a slow answer to the old order doesn't replace the new order's results", async () => {
	const {localuser, sideDiv} = searcher();
	channelWithHit(localuser);
	const hits = (n: number) =>
		Response.json({
			messages: Array.from({length: n}, () => [{id: "m1", channel_id: "c1"}]),
			total_results: n,
		});
	let slow!: (r: Response) => void;
	const answers: (Response | Promise<Response>)[] = [
		hits(1),
		new Promise<Response>((resolve) => (slow = resolve)),
		hits(3),
	];
	vi.spyOn(globalThis, "fetch").mockImplementation(async () => answers.shift()!);
	onTestFinished(() => void vi.restoreAllMocks());
	const shown = () => sideDiv.textContent!.split("old hit").length - 1;
	localuser.mSearch("hello");
	await vi.waitFor(() => expect(shown()).toBe(1));
	const [newest, oldest] = [...sideDiv.querySelectorAll<HTMLElement>(".sortBar button")].slice(-2);

	oldest.click();
	newest.click();
	await vi.waitFor(() => expect(shown()).toBe(3));
	slow(hits(2));
	await drain();

	expect(shown()).toBe(3);
});

/** Answers a search with `each` hits in every one of these threads, none of them loaded here; a
 * hit renders as "hit <thread>-<n>;". `answer` is what the server says when asked for a thread. */
function hitsInThreads(
	localuser: InstanceType<typeof Localuser>,
	ids: string[],
	answer: (id: string) => Response | Promise<Response>,
	each = 1,
) {
	const asked: string[] = [];
	const messages = ids.flatMap((id) => {
		captureRequests(API + "/channels/" + id, () => {
			asked.push(id);
			return answer(id);
		});
		return Array.from({length: each}, (_, i) => {
			const m = `${id}-${i}`;
			localuser.messages.set(m, {
				get channel() {
					return localuser.channelids.get(id);
				},
				buildhtml: () => Object.assign(document.createElement("div"), {textContent: `hit ${m};`}),
				spokenText: () => `someone: hit ${m}`,
			} as never);
			return [{id: m, channel_id: id}];
		});
	});
	captureRequests(SEARCH, () => Response.json({messages, total_results: messages.length}));
	return asked;
}

const threadAnswer = (id: string) =>
	Response.json({id, type: 11, guild_id: "g1", parent_id: "c1", name: "thread " + id});

it("hits in a thread this client hasn't loaded are shown under its name, asking for it once", async () => {
	const {localuser, sideDiv} = searcher();
	const asked = hitsInThreads(localuser, ["t1"], threadAnswer, 3);

	localuser.mSearch("hello");

	await vi.waitFor(() => expect(sideDiv.querySelector(".sortBar")).not.toBeNull());
	expect(sideDiv.querySelector("h3.channelSTitle")?.textContent).toBe("thread t1");
	expect(sideDiv.textContent).toContain("hit t1-0;hit t1-1;hit t1-2;");
	expect(sideDiv.querySelector(".searchUnplaced")).toBeNull();
	expect(asked).toEqual(["t1"]);
});

it("hits whose thread won't load are counted, not reported as nothing found", async () => {
	const {localuser, sideDiv} = searcher();
	const gone = () => Response.json({code: 10003, message: "Unknown Channel"}, {status: 404});
	hitsInThreads(localuser, ["t1"], gone, 2);

	localuser.mSearch("hello");

	await vi.waitFor(() => expect(sideDiv.querySelector(".sortBar")).not.toBeNull());
	expect(sideDiv.textContent).not.toContain(I18n.search.nofind());
	expect(sideDiv.querySelector(".searchUnplaced")?.textContent).toBe(I18n.search.unplaced("2"));
});

it("one thread that won't load leaves the other hits on show", async () => {
	const {localuser, sideDiv} = searcher();
	hitsInThreads(localuser, ["t1", "t2"], (id) =>
		id === "t1" ? Promise.reject(new TypeError("Failed to fetch")) : threadAnswer(id),
	);

	localuser.mSearch("hello");

	await vi.waitFor(() => expect(sideDiv.querySelector(".sortBar")).not.toBeNull());
	expect(sideDiv.textContent).toContain("hit t2-0;");
	expect(sideDiv.querySelector(".searchUnplaced")?.textContent).toBe(I18n.search.unplaced("1"));
});

it("a rate-limited thread is asked for again once the server's window is over", async () => {
	const {localuser, sideDiv} = searcher();
	const limited = Response.json(
		{message: "You are being rate limited.", retry_after: 0.01},
		{status: 429},
	);
	const answers = [limited, threadAnswer("t1")];
	hitsInThreads(localuser, ["t1"], () => answers.shift()!);

	localuser.mSearch("hello");

	await vi.waitFor(() => expect(sideDiv.textContent).toContain("hit t1-0;"));
	expect(sideDiv.querySelector(".searchUnplaced")).toBeNull();
});

it("a page of hits in many unloaded threads asks for a few at a time", async () => {
	const {localuser, sideDiv} = searcher();
	let out = 0;
	let most = 0;
	const ids = Array.from({length: 20}, (_, i) => "t" + i);
	const asked = hitsInThreads(localuser, ids, async (id) => {
		most = Math.max(most, ++out);
		await new Promise((r) => setTimeout(r, 5));
		out--;
		return threadAnswer(id);
	});

	localuser.mSearch("hello");

	await vi.waitFor(() => expect(sideDiv.querySelectorAll("h3.channelSTitle")).toHaveLength(20));
	expect(asked).toHaveLength(20);
	expect(most).toBeLessThanOrEqual(5);
});

it("a search replaced while its threads load draws nothing", async () => {
	const {localuser, sideDiv} = searcher();
	let answer: (res: Response) => void = () => {};
	const held = () => new Promise<Response>((res) => (answer = res));
	const asked = hitsInThreads(localuser, ["t1"], held);

	localuser.mSearch("first");
	await vi.waitFor(() => expect(asked).toHaveLength(1));
	localuser.curSearch = Symbol("a newer search");
	answer(threadAnswer("t1"));
	await drain();

	expect(sideDiv.textContent).toBe("");
});
