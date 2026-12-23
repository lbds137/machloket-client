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
		const offset = Number(searchParams.get("offset"));
		const sign = searchParams.get("sort_order") === "asc" ? 1 : -1;
		const found = archived
			.filter((p) => p.name.toLowerCase().includes(name.toLowerCase()))
			.filter((p) => !tags.length || tags.some((t) => p.applied_tags.includes(t)))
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
