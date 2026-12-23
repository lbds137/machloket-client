import {afterEach, expect, it, vi} from "vitest";

// The app's modules import each other in cycles that evaluate correctly only in the entry's
// order (index.ts imports localuser first).
await import("./localuser");
const {Channel} = await import("./channel");
const {Guild} = await import("./guild");
await (
	await import("./i18n")
).I18n.done;

const API = "http://forum-archive.test/api/v9";
type Post = {id: string; name: string; applied_tags: string[]};

afterEach(() => {
	vi.restoreAllMocks();
	document.body.replaceChildren();
});

const post = (i: number, name: string, tags: string[] = []): Post => ({
	id: String(1553128655016763450n + BigInt(i)),
	name,
	applied_tags: tags,
});

/** Forum "f1", none of its posts loaded, on a server holding these archived ones. The server
 * filters by name and tag, sorts by id and pages by offset, as the fork's thread search does.
 * `delay` holds back the answer to a search by its text. */
function forumOnServer(archived: Post[], delay: (name: string) => Promise<void> = async () => {}) {
	const asked: URLSearchParams[] = [];
	vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
		const {pathname, searchParams} = new URL(String(input));
		expect(pathname).toBe("/api/v9/channels/f1/threads/search");
		asked.push(searchParams);
		const name = searchParams.get("name") ?? "";
		const tags = (searchParams.get("tag") || "").split(",").filter(Boolean);
		const every = searchParams.get("tag_setting") === "match_all";
		const offset = Number(searchParams.get("offset"));
		const sign = searchParams.get("sort_order") === "asc" ? 1 : -1;
		const found = archived
			.filter((p) => p.name.toLowerCase().includes(name.toLowerCase()))
			.filter(
				(p) => !tags.length || tags[every ? "every" : "some"]((t) => p.applied_tags.includes(t)),
			)
			.sort((a, b) => sign * (BigInt(a.id) < BigInt(b.id) ? -1 : 1));
		await delay(name);
		const threads = found.slice(offset, offset + 25);
		return Response.json({
			threads: threads.map((p) => ({
				...p,
				type: 11,
				guild_id: "g1",
				parent_id: "f1",
				thread_metadata: {archived: true},
			})),
			members: [],
			messages: [],
			total_results: found.length,
			has_more: found.length > offset + threads.length,
		});
	});
	const localuser = {
		channelids: new Map(),
		messages: new Map(),
		takeKeptFiles: () => undefined,
		info: {api: API},
		perminfo: {guilds: {g1: {channels: {}}}},
		unknownRead: new Map(),
	};
	const guild = Object.assign(Object.create(Guild.prototype), {
		id: "g1",
		owner: localuser,
		headers: {},
		channels: [],
		headchannels: [],
	});
	const forum = new Channel({id: "f1", type: 15, guild_id: "g1", name: "forum"} as never, guild);
	forum.hasFetchedForForum = true;
	vi.spyOn(Channel.prototype, "renderThread").mockImplementation(async function (
		this: InstanceType<typeof Channel>,
	) {
		return Object.assign(document.createElement("div"), {
			className: "postProbe",
			textContent: this.name,
		});
	} as never);
	const view = document.createElement("div");
	document.body.append(view);
	const shown = () => [...view.querySelectorAll(".postProbe")].map((e) => e.textContent);
	const next = () => view.querySelector(".forumButtonRow")!.lastElementChild as HTMLButtonElement;
	return {forum, guild, view, asked, shown, next};
}

const many = (n: number, name: string, from = 0, tags: string[] = []) =>
	Array.from({length: n}, (_, i) => post(from + i, `${name} ${i}`, tags));

it("typing asks the server by name and pages through every archived match", async () => {
	// The matches are the oldest: the first unfiltered page holds none of them.
	const {forum, view, asked, shown, next} = forumOnServer([
		...many(30, "apple"),
		...many(30, "pear", 100),
	]);

	await forum.forumSearch("Apple", view);

	expect(shown()).toHaveLength(25);
	expect(next().disabled).toBe(false);
	next().click();
	await vi.waitFor(() => expect(shown()).toHaveLength(5));
	expect(next().disabled).toBe(true);
	expect(asked.map((q) => [q.get("name"), q.get("offset")])).toEqual([
		["Apple", "0"],
		["Apple", "25"],
	]);
});

it("the list with nothing typed pages past its first 25 archived posts, asking for no name", async () => {
	const {forum, view, asked, shown, next} = forumOnServer(many(60, "post"));

	await forum.forumSearch("", view);
	expect(shown()).toHaveLength(25);
	expect(next().disabled).toBe(false);
	next().click();
	await vi.waitFor(() => expect(shown()[0]).toBe("post 34"));
	next().click();
	await vi.waitFor(() => expect(shown()).toHaveLength(10));

	expect(next().disabled).toBe(true);
	expect(asked.some((q) => q.has("name"))).toBe(false);
});

it("a server page of posts already loaded doesn't end the list", async () => {
	const posts = many(60, "post");
	const {forum, guild, view, shown, next} = forumOnServer(posts);
	// The newest 26, opened one by one from links before the forum was.
	for (const p of posts.slice(-26)) {
		new Channel({...p, type: 11, guild_id: "g1", parent_id: "f1"} as never, guild).resolveparent();
	}

	await forum.forumSearch("", view);
	next().click();
	await vi.waitFor(() => expect(shown()[0]).toBe("post 34"));

	expect(shown()).toHaveLength(25);
	expect(next().disabled).toBe(false);
});

// A pin, not red-first.
it.each([
	["any", false, ["both 1", "both 0", "one 1", "one 0"]],
	["all", true, ["both 1", "both 0"]],
])("posts with %s of the tags picked are asked for and shown", async (_, tagMatchAll, names) => {
	const {forum, view, asked, shown} = forumOnServer([
		...many(2, "one", 0, ["t1"]),
		...many(2, "both", 100, ["t1", "t2"]),
	]);
	Object.assign(forum.forumFilters, {tagMatchAll, tags: ["t1", "t2"]});

	await forum.forumSearch("", view);

	expect(asked[0].get("tag_setting")).toBe(tagMatchAll ? "match_all" : "match_some");
	expect(shown()).toEqual(names);
});

it("reaching the end of one tag's posts doesn't count as having them all", async () => {
	const {forum, view, shown} = forumOnServer([
		...many(3, "tagged", 0, ["t1"]),
		...many(4, "plain", 100),
	]);
	forum.forumFilters.tags = ["t1"];
	await forum.forumSearch("", view);
	expect(shown()).toHaveLength(3);

	forum.forumFilters.tags = [];
	await forum.forumSearch("", view);

	expect(shown()).toHaveLength(7);
});

it("a server that repeats its first page for ever isn't asked for ever", async () => {
	const {forum, view, shown} = forumOnServer([]);
	const page = many(3, "post").map((p) => ({...p, type: 11, guild_id: "g1", parent_id: "f1"}));
	let asked = 0;
	vi.mocked(fetch).mockImplementation(async () => {
		if (++asked > 20) throw new Error("asked for ever");
		return Response.json({threads: page, members: [], messages: [], has_more: true});
	});

	await forum.forumSearch("", view);

	expect(shown()).toHaveLength(3);
	expect(asked).toBeLessThan(5);
});

it("a second tap on Next while the page is on its way doesn't skip one", async () => {
	const {forum, view, shown, next} = forumOnServer(many(80, "post"));
	await forum.forumSearch("", view);

	const button = next();
	button.click();
	button.click();
	await vi.waitFor(() => expect(next()).not.toBe(button));

	expect(shown()[0]).toBe("post 54");
});

it("an earlier search's slow answer doesn't replace the later one's list", async () => {
	let release = () => {};
	const held = new Promise<void>((res) => (release = res));
	const {forum, view, shown} = forumOnServer([post(1, "apple"), post(2, "apricot")], (name) =>
		name === "a" ? held : Promise.resolve(),
	);

	const slow = forum.forumSearch("a", view);
	await forum.forumSearch("apr", view);
	release();
	await slow;

	expect(shown()).toEqual(["apricot"]);
});

it("an overtaken answer doesn't send the next page back over posts already read", async () => {
	let release = () => {};
	const held = new Promise<void>((res) => (release = res));
	let calls = 0;
	const {forum, view, asked, shown, next} = forumOnServer(many(80, "apple"), () =>
		calls++ ? Promise.resolve() : held,
	);
	const slow = forum.forumSearch("apple", view);
	await forum.forumSearch("apple", view);
	release();
	await slow;

	next().click();
	await vi.waitFor(() => expect(shown()[0]).toBe("apple 54"));

	expect(asked.map((q) => q.get("offset"))).toEqual(["0", "0", "25", "50"]);
});

it("closing the forum stops it reading on through the archive", async () => {
	const {forum, view, asked} = forumOnServer(many(200, "post"), async () => view.remove());
	// No page read is ever enough, so only the closing ends it.
	vi.spyOn(forum as never as {forumMatches: () => unknown[]}, "forumMatches").mockReturnValue([]);

	await forum.forumSearch("", view);

	expect(asked).toHaveLength(1);
});

const deleted = (guild: InstanceType<typeof Guild>, {id}: Post) =>
	guild.delChannel({id, guild_id: "g1", parent_id: "f1", type: 11} as never);

it.each(["", "post"])(
	"a deleted post doesn't make the next page skip one (typed: '%s')",
	async (text) => {
		const posts = many(60, "post");
		const {forum, guild, view, shown, next} = forumOnServer(posts);
		await forum.forumSearch(text, view);

		// Two of the page on show, gone from the server's list as well.
		for (const gone of posts.splice(-2)) deleted(guild, gone);
		next().click();
		await vi.waitFor(() => expect(shown()[0]).toBe("post 32"));
		next().click();
		await vi.waitFor(() => expect(shown()).toHaveLength(8));

		expect(forum.children.map(({name}) => name).sort()).toEqual(posts.map((p) => p.name).sort());
	},
);

// A pin, not red-first: nothing stepped back before.
it("a post that isn't archived doesn't send the next page back when it's deleted", async () => {
	const {forum, guild, view, asked, next} = forumOnServer(many(60, "post"));
	const active = {...post(100, "active"), type: 11, guild_id: "g1", parent_id: "f1"};
	guild.localuser.channelids.set("f1", forum);
	guild.localuser.channelids.set(active.id, new Channel(active as never, guild));
	guild.localuser.channelids.get(active.id)!.resolveparent();
	await forum.forumSearch("", view);

	deleted(guild, active);
	next().click();
	await vi.waitFor(() => expect(asked).toHaveLength(3));

	expect(asked.map((q) => q.get("offset"))).toEqual(["0", "25", "50"]);
});

it("a post deleted while the page holding it is on its way doesn't come back", async () => {
	let release = () => {};
	const held = new Promise<void>((res) => (release = res));
	const posts = many(60, "post");
	const {forum, guild, view, asked, shown, next} = forumOnServer(posts, () => held);
	guild.localuser.channelids.set("f1", forum);
	const search = forum.forumSearch("", view);
	await vi.waitFor(() => expect(asked).toHaveLength(1));

	deleted(guild, posts.pop()!);
	release();
	await search;

	expect(shown()[0]).toBe("post 58");
	next().click();
	await vi.waitFor(() => expect(shown()[0]).toBe("post 33"));
	expect(shown()).toHaveLength(25);
	// An answer from around the deletion may have a gap: the same page was asked for again.
	expect(asked.map((q) => q.get("offset"))).toEqual(["0", "0", "25", "50"]);
});

it("a post deleted while the next page is on its way doesn't leave a gap in that page", async () => {
	let release = () => {};
	let held = Promise.resolve();
	const posts = many(51, "post");
	const {forum, guild, view, asked, shown, next} = forumOnServer(posts, () => held);
	await forum.forumSearch("", view);
	held = new Promise<void>((res) => (release = res));

	// The server deletes it before it answers; its event overtakes the answer.
	const gone = posts.pop()!;
	next().click();
	await vi.waitFor(() => expect(asked).toHaveLength(3));
	deleted(guild, gone);
	release();

	await vi.waitFor(() => expect(shown()[0]).toBe("post 24"));
	expect(shown().at(-1)).toBe("post 0");
});

const archivedNow = (guild: InstanceType<typeof Guild>, p: Post, archived: boolean) =>
	guild.updateChannel({
		...p,
		type: 11,
		guild_id: "g1",
		parent_id: "f1",
		thread_metadata: {archived},
	} as never);

it.each(["", "post"])(
	"a reopened post doesn't make the next page skip one (typed: '%s')",
	async (text) => {
		const posts = many(60, "post");
		const names = posts.map((p) => p.name).sort();
		const {forum, guild, view, shown, next} = forumOnServer(posts);
		await forum.forumSearch(text, view);

		// Two of the page on show: open posts now, so gone from the server's archived list.
		for (const open of posts.splice(-2)) archivedNow(guild, open, false);
		next().click();
		await vi.waitFor(() => expect(shown()[0]).toBe("post 34"));
		next().click();
		await vi.waitFor(() => expect(shown()).toHaveLength(10));

		expect(forum.children.map(({name}) => name).sort()).toEqual(names);
	},
);

it("a post reopened while the next page is on its way doesn't leave a gap in that page", async () => {
	let release = () => {};
	let held = Promise.resolve();
	const posts = many(60, "post");
	const names = posts.map((p) => p.name).sort();
	const {forum, guild, view, asked, shown, next} = forumOnServer(posts, () => held);
	await forum.forumSearch("", view);
	held = new Promise<void>((res) => (release = res));

	// The server reopens it before it answers; its event overtakes the answer.
	const open = posts.pop()!;
	next().click();
	await vi.waitFor(() => expect(asked).toHaveLength(3));
	archivedNow(guild, open, false);
	release();
	await vi.waitFor(() => expect(shown()[0]).toBe("post 34"));
	next().click();
	await vi.waitFor(() => expect(shown()).toHaveLength(10));

	expect(forum.children.map(({name}) => name).sort()).toEqual(names);
});

it("a post reopened before the page holding it arrives doesn't make the next one skip any", async () => {
	const posts = many(60, "post");
	const names = posts.map((p) => p.name).sort();
	const {forum, guild, view, shown, next} = forumOnServer(posts);
	guild.localuser.channelids.set("f1", forum);
	// The server answers with the post still archived, then reopens it; the event comes first.
	const answer = vi.mocked(fetch).getMockImplementation()!;
	vi.mocked(fetch).mockImplementationOnce(async (...args) => {
		const page = await answer(...args);
		archivedNow(guild, posts.pop()!, false);
		return page;
	});
	await forum.forumSearch("", view);

	next().click();
	await vi.waitFor(() => expect(shown()[0]).toBe("post 34"));
	next().click();
	await vi.waitFor(() => expect(shown()).toHaveLength(10));

	expect(forum.children.map(({name}) => name).sort()).toEqual(names);
});

// A pin, not red-first: a longer list only repeats posts already read.
it("a post archived between pages doesn't make the next one skip any", async () => {
	const posts = many(60, "post");
	const {forum, guild, view, shown, next} = forumOnServer(posts);
	const active = {...post(100, "active"), type: 11, guild_id: "g1", parent_id: "f1"};
	guild.localuser.channelids.set(active.id, new Channel(active as never, guild));
	guild.localuser.channelids.get(active.id)!.resolveparent();
	await forum.forumSearch("", view);

	posts.push(post(100, "active"));
	archivedNow(guild, posts.at(-1)!, true);
	next().click();
	await vi.waitFor(() => expect(shown()[0]).toBe("post 35"));
	next().click();
	await vi.waitFor(() => expect(shown()).toHaveLength(11));

	expect(forum.children.map(({name}) => name).sort()).toEqual(posts.map((p) => p.name).sort());
});

it("a post reopened before it was read joins the list, however often it's updated", async () => {
	const posts = many(60, "post");
	const {forum, guild, view, asked, shown, next} = forumOnServer(posts);
	guild.localuser.channelids.set("f1", forum);
	await forum.forumSearch("", view);
	expect(forum.children.map(({name}) => name)).not.toContain("post 5");

	const open = posts.splice(5, 1)[0];
	archivedNow(guild, open, false);
	// Each message sent in it updates it again: here while every further page is on its way.
	const answer = vi.mocked(fetch).getMockImplementation()!;
	vi.mocked(fetch).mockImplementation(async (...args) => {
		const page = await answer(...args);
		if (asked.length < 20) archivedNow(guild, open, false);
		return page;
	});
	next().click();
	await vi.waitFor(() => expect(shown()[0]).toBe("post 34"));
	next().click();
	await vi.waitFor(() => expect(shown()).toHaveLength(10));

	expect(shown()).toContain("post 5");
	expect(asked.map((q) => q.get("offset"))).toEqual(["0", "25", "50"]);
});

it("deleting an open post while a page is on its way doesn't ask for that page again", async () => {
	let release = () => {};
	let held = Promise.resolve();
	const {forum, guild, view, asked, shown, next} = forumOnServer(many(60, "post"), () => held);
	guild.localuser.channelids.set("f1", forum);
	const active = post(100, "active");
	archivedNow(guild, active, false);
	await forum.forumSearch("", view);
	held = new Promise<void>((res) => (release = res));

	next().click();
	await vi.waitFor(() => expect(asked).toHaveLength(2));
	deleted(guild, active);
	release();
	await vi.waitFor(() => expect(shown()[0]).toBe("post 34"));

	expect(asked.map((q) => q.get("offset"))).toEqual(["0", "25", "50"]);
});

it.each([
	["new", true, ["0", "25", "50"]],
	// Reopening a post by answering in it announces it this way to whoever joins it by that.
	["reopened", false, ["0", "25", "50", "50"]],
	// Not said to be new, so it may have been reopened.
	["just joined", undefined, ["0", "25", "50", "50"]],
])("a %s post announced while a page is on its way", async (_, newly_created, offsets) => {
	let release = () => {};
	let held = Promise.resolve();
	const {forum, guild, view, asked, next} = forumOnServer(many(80, "post"), () => held);
	guild.localuser.channelids.set("f1", forum);
	// The announced post, newest of all, comes last: it moves no archived one.
	forum.forumFilters.recentFirst = false;
	await forum.forumSearch("", view);
	held = new Promise<void>((res) => (release = res));

	next().click();
	await vi.waitFor(() => expect(asked).toHaveLength(3));
	const json = {...post(200, "other"), type: 11, guild_id: "g1", parent_id: "f1", newly_created};
	guild.createChannelpac(json as never);
	release();
	await vi.waitFor(() => expect(next().disabled).toBe(false));

	expect(asked.map((q) => q.get("offset"))).toEqual(offsets);
});

it("an update that comes after a post's deletion doesn't bring it back", async () => {
	const posts = many(3, "post");
	const {forum, guild, view} = forumOnServer(posts);
	guild.localuser.channelids.set("f1", forum);
	await forum.forumSearch("", view);

	const gone = posts.pop()!;
	deleted(guild, gone);
	archivedNow(guild, gone, false);

	expect(forum.children.map(({name}) => name).sort()).toEqual(["post 0", "post 1"]);
});

it("oldest activity first, answering in the last post read doesn't end the reading", async () => {
	const posts = many(80, "post");
	const {forum, guild, view, shown, next} = forumOnServer(posts);
	guild.localuser.channelids.set("f1", forum);
	Object.assign(forum.forumFilters, {recentFirst: false, sortActive: true});
	// Open posts, all with later activity than the archived ones.
	for (const open of many(40, "open", 200)) archivedNow(guild, open, false);
	await forum.forumSearch("", view);
	expect(shown().at(-1)).toBe("post 24");

	// Its new message makes it the last of the list, after the posts not read yet.
	next().click();
	await vi.waitFor(() => expect(shown().at(-1)).toBe("post 49"));
	const read = forum.children.filter((c) => c.threadData?.archived).length;
	const [open] = posts.splice(read - 1, 1);
	archivedNow(guild, open, false);
	guild.localuser.channelids.get(open.id)!.lastmessageid = post(500, "").id;
	next().click();
	await vi.waitFor(() => expect(shown()[0]).toBe("post 50"));

	expect(shown().filter((name) => name?.startsWith("open"))).toEqual([]);
});
