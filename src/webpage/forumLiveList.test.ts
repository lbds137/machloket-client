import {afterEach, expect, it, vi} from "vitest";
import {userEvent} from "vitest/browser";

// The app's modules import each other in cycles that evaluate correctly only in the entry's
// order (index.ts imports localuser first).
const {Localuser} = await import("./localuser");
const {Channel} = await import("./channel");
const {Guild} = await import("./guild");
const {Form, Options} = await import("./settings");
const {I18n} = await import("./i18n");
await I18n.done;

type C = InstanceType<typeof Channel>;

afterEach(() => {
	vi.restoreAllMocks();
	document.body.replaceChildren();
});

const id = (i: number) => String(1553128655016763450n + BigInt(i));
const post = (i: number, name = "post " + i, tags: string[] = []) => ({
	id: id(i),
	name,
	type: 11,
	guild_id: "g1",
	parent_id: "f1",
	owner_id: "u1",
	applied_tags: tags,
});

/** Forum "f1" on show with these posts, every archived one read, in a session taking gateway
 * events. Only what draws outside the list is stubbed. */
async function openForum(posts: ReturnType<typeof post>[], text = "", tags: string[] = []) {
	const lu = Object.assign(Object.create(Localuser.prototype), {
		initialized: true,
		info: {api: "http://forum-live.test/api/v9"},
		channelids: new Map(),
		guildids: new Map(),
		messages: new Map(),
		userinfo: {localuserStore: {guilds: {g1: {channels: {}}}}},
		unknownRead: new Map(),
		takeKeptFiles: () => undefined,
		getMember: vi.fn(async () => ({name: "Ann"})),
		unreads: () => {},
		generateFavicon: () => {},
		refreshInboxBadge: () => {},
		refreshInboxMenu: () => {},
	}) as InstanceType<typeof Localuser>;
	const guild = Object.assign(Object.create(Guild.prototype), {
		id: "g1",
		owner: lu,
		headers: {},
		channels: [],
		headchannels: [],
		sortchannels: () => {},
		redrawChannelList: () => {},
	}) as InstanceType<typeof Guild>;
	lu.guildids.set("g1", guild);
	lu.lookingguild = guild;
	vi.spyOn(Channel.prototype, "slowmode").mockResolvedValue(undefined as never);
	const forum = new Channel(
		{
			id: "f1",
			type: 15,
			guild_id: "g1",
			name: "forum",
			available_tags: [{id: "t1", name: "Bug"}],
		} as never,
		guild,
	);
	lu.channelids.set("f1", forum);
	lu.channelfocus = forum;
	for (const json of posts) guild.createChannelpac(json as never);
	forum.hasFetchedForForum = true;
	forum.hasAllThreads = true;
	forum.forumFilters.tags = tags;
	const view = document.createElement("div");
	view.style.cssText = "height: 200px; overflow-y: scroll; overflow-anchor: none";
	document.body.append(view);
	await forum.forumSearch(text, view);
	return {
		lu,
		forum,
		view,
		titles: () => [...view.querySelectorAll("h3")].map((e) => e.textContent),
		send: (t: string, d: unknown) => lu.handleEvent({op: 0, t, d} as never),
		buttons: () => [...view.querySelectorAll<HTMLButtonElement>(".forumButtonRow button")],
	};
}
/** Long enough for a redraw that shouldn't happen to have happened. */
const settle = () => new Promise((res) => setTimeout(res, 300));

it("a post someone else creates joins the open list", async () => {
	const {send, titles} = await openForum([post(1)]);
	await send("THREAD_CREATE", post(2, "new"));
	await vi.waitFor(() => expect(titles()).toEqual(["new", "post 1"]));
});

it("a post deleted elsewhere leaves the open list", async () => {
	const {send, titles} = await openForum([post(1), post(2)]);
	await send("THREAD_DELETE", {id: id(2), guild_id: "g1", parent_id: "f1", type: 11});
	await vi.waitFor(() => expect(titles()).toEqual(["post 1"]));
});

it("a post renamed elsewhere joins or leaves the list by the typed text", async () => {
	const {send, titles} = await openForum([post(1, "apple"), post(2, "pear")], "app");
	expect(titles()).toEqual(["apple"]);

	await send("CHANNEL_UPDATE", post(2, "apple pear"));
	await vi.waitFor(() => expect(titles()).toEqual(["apple pear", "apple"]));

	await send("CHANNEL_UPDATE", post(1, "plum"));
	await vi.waitFor(() => expect(titles()).toEqual(["apple pear"]));
});

it("a post retagged elsewhere joins or leaves the list by the tags picked", async () => {
	const {send, titles} = await openForum([post(1, "one", ["t1"]), post(2, "two")], "", ["t1"]);
	expect(titles()).toEqual(["one"]);

	await send("CHANNEL_UPDATE", post(2, "two", ["t1"]));
	await vi.waitFor(() => expect(titles()).toEqual(["two", "one"]));

	await send("CHANNEL_UPDATE", post(1, "one", []));
	await vi.waitFor(() => expect(titles()).toEqual(["two"]));
});

// A pin, not red-first: a drawn post already followed its own name and tags.
it("a post on show takes its new name and tags", async () => {
	const {send, titles, view} = await openForum([post(1)]);
	await send("CHANNEL_UPDATE", post(1, "renamed", ["t1"]));
	await vi.waitFor(() => expect(titles()).toEqual(["renamed"]));
	expect(view.querySelector(".tagDiv")!.textContent).toContain("Bug");
});

/** The forum's own update, with these tags to pick from. */
const forumTags = (...tags: [string, string][]) => ({
	id: "f1",
	type: 15,
	guild_id: "g1",
	name: "forum",
	available_tags: tags.map(([id, name]) => ({id, name})),
});
const tagRow = (view: HTMLElement) =>
	[...view.querySelectorAll(".forumTagSelect .forumTag")].map((e) => e.textContent);

it("the forum's tags added, renamed or removed elsewhere show in the open list", async () => {
	const {send, view} = await openForum([post(1, "one", ["t1"])]);
	expect(tagRow(view)).toEqual(["Bug"]);

	await send("CHANNEL_UPDATE", forumTags(["t1", "Fault"], ["t2", "Idea"]));
	await vi.waitFor(() => expect(tagRow(view)).toEqual(["Fault", "Idea"]));
	expect(view.querySelector(".tagDiv")!.textContent).toContain("Fault");

	await send("CHANNEL_UPDATE", forumTags(["t2", "Idea"]));
	await vi.waitFor(() => expect(tagRow(view)).toEqual(["Idea"]));
});

it("a picked tag removed elsewhere no longer filters the list; the others picked still do", async () => {
	const posts = [post(1, "one", ["t2"]), post(2, "two", ["t1"]), post(3, "three")];
	const {forum, send, titles} = await openForum(posts, "", ["t1", "t2"]);
	await send("CHANNEL_UPDATE", forumTags(["t1", "Bug"], ["t2", "Idea"]));
	expect(forum.forumFilters.tags).toEqual(["t1", "t2"]);

	await send("CHANNEL_UPDATE", forumTags(["t2", "Idea"]));
	expect(forum.forumFilters.tags).toEqual(["t2"]);
	await vi.waitFor(() => expect(titles()).toEqual(["one"]));

	await send("CHANNEL_UPDATE", forumTags());
	await vi.waitFor(() => expect(titles()).toEqual(["three", "two", "one"]));
});

// A pin, not red-first.
it("a forum update that says nothing of tags keeps them and the picks", async () => {
	const posts = [post(1, "one", ["t1"]), post(2, "two")];
	const {forum, send, titles, view} = await openForum(posts, "", ["t1"]);
	await send("CHANNEL_UPDATE", {...forumTags(), available_tags: undefined, name: "renamed"});
	await settle();
	expect(forum.name).toBe("renamed");
	expect(forum.forumFilters.tags).toEqual(["t1"]);
	expect(tagRow(view)).toEqual(["Bug"]);
	expect(titles()).toEqual(["one"]);
});

it("a removed tag tapped before its button goes isn't picked again", async () => {
	const posts = [post(1, "one", ["t1"]), post(2, "two")];
	const {forum, send, titles, view} = await openForum(posts, "", ["t1"]);
	await send("CHANNEL_UPDATE", forumTags());
	view.querySelector<HTMLElement>(".forumTagSelect .forumTag")!.click();
	expect(forum.forumFilters.tags).toEqual([]);
	await vi.waitFor(() => expect(titles()).toEqual(["two", "one"]));
});

it("a picked tag removed on a later page starts the wider list at its first page", async () => {
	const tagged = Array.from({length: 30}, (_, i) => post(i + 1, undefined, ["t1"]));
	const untagged = Array.from({length: 30}, (_, i) => post(i + 31));
	const {buttons, send, titles} = await openForum([...tagged, ...untagged], "", ["t1"]);
	buttons()[1].click();
	await vi.waitFor(() => expect(titles()[0]).toBe("post 5"));

	await send("CHANNEL_UPDATE", forumTags());
	await vi.waitFor(() => expect(titles()).toHaveLength(25));
	expect(titles()[0]).toBe("post 60");
});

it("a new post that doesn't match the typed text stays out of the list", async () => {
	const {send, titles} = await openForum([post(1, "apple")], "app");
	await send("THREAD_CREATE", post(2, "pear"));
	await send("THREAD_CREATE", post(3, "apple pie"));
	await vi.waitFor(() => expect(titles()).toEqual(["apple pie", "apple"]));
});

it("someone else's new post leaves the reader on the page and at the post they were at", async () => {
	const {send, titles, view, buttons} = await openForum(
		Array.from({length: 60}, (_, i) => post(i)),
	);
	buttons()[1].click();
	await vi.waitFor(() => expect(titles()[0]).toBe("post 34"));
	view.scrollTop = 300;
	expect(view.scrollTop).toBe(300);
	const place = (name: string) =>
		[...view.querySelectorAll("h3")].find((e) => e.textContent === name)!.getBoundingClientRect()
			.top;
	const edge = view.getBoundingClientRect().top;
	const reading = titles().find((name) => place(name!) >= edge)!;
	const before = place(reading);

	await send("THREAD_CREATE", post(100, "new"));

	// The new post is on page one, so page two starts one post earlier.
	await vi.waitFor(() => expect(titles()[0]).toBe("post 35"));
	expect(titles()).toHaveLength(25);
	expect(Math.abs(place(reading) - before)).toBeLessThan(2);
	expect(buttons()[0].disabled).toBe(false);
});

it("a reader at the top sees the new post arrive there", async () => {
	const {send, titles, view} = await openForum(Array.from({length: 20}, (_, i) => post(i)));
	await send("THREAD_CREATE", post(100, "new"));
	await vi.waitFor(() => expect(titles()[0]).toBe("new"));
	expect(view.scrollTop).toBe(0);
});

it("a redraw keeps the keyboard on the button it was on", async () => {
	const {send, titles, buttons} = await openForum(Array.from({length: 30}, (_, i) => post(i)));
	buttons()[1].focus();
	const was = document.activeElement;
	expect(was).toBe(buttons()[1]);

	await send("THREAD_CREATE", post(100, "new"));
	await vi.waitFor(() => expect(titles()[0]).toBe("new"));

	expect(document.activeElement).not.toBe(was);
	expect(document.activeElement).toBe(buttons()[1]);
});

it("a redraw that disables the button the keyboard was on moves it to the one beside it", async () => {
	const {send, titles, buttons} = await openForum(Array.from({length: 51}, (_, i) => post(i)));
	buttons()[1].click();
	await vi.waitFor(() => expect(titles()[0]).toBe("post 25"));
	buttons()[1].focus();

	await send("THREAD_DELETE", {id: id(50), guild_id: "g1", parent_id: "f1", type: 11});

	await vi.waitFor(() => expect(buttons().map((b) => b.disabled)).toEqual([false, true]));
	expect(document.activeElement).toBe(buttons()[0]);
});

it("deleting the last page's only post steps back a page", async () => {
	const {send, titles, buttons} = await openForum(Array.from({length: 26}, (_, i) => post(i)));
	buttons()[1].click();
	await vi.waitFor(() => expect(titles()).toEqual(["post 0"]));

	await send("THREAD_DELETE", {id: id(0), guild_id: "g1", parent_id: "f1", type: 11});

	await vi.waitFor(() => expect(titles()).toHaveLength(25));
	expect(buttons().map((b) => b.disabled)).toEqual([true, true]);
});

it("a new post's first message shows, even when it lands while the list is being drawn", async () => {
	const {lu, send, titles, view} = await openForum([post(1)]);
	// As the real one does, minus unreads and typing: stores the message, then says so.
	vi.spyOn(Channel.prototype, "messageCreate").mockImplementation(async function (
		this: C,
		{d}: {d: {id: string; content: string}},
	) {
		const content = {rawString: d.content, everyoneChips: () => false};
		lu.messages.set(d.id, {channel: this, content} as never);
		this.fireEvents();
	} as never);
	let release = () => {};
	const held = new Promise<void>((res) => (release = res));
	const member = vi.mocked(lu.getMember).mockImplementation(async () => {
		await held;
		return {name: "Ann"} as never;
	});
	member.mockClear();

	await send("THREAD_CREATE", post(2, "new"));
	await vi.waitFor(() => expect(member).toHaveBeenCalled());
	await send("MESSAGE_CREATE", {id: id(2), channel_id: id(2), guild_id: "g1", content: "hello"});
	release();

	await vi.waitFor(() => expect(titles()).toEqual(["new", "post 1"]));
	await vi.waitFor(() =>
		expect(view.querySelector(".messageForumContent")!.textContent).toBe("hello"),
	);
});

it("a burst of new posts is drawn a few times, not once each", async () => {
	const {forum, send, titles} = await openForum([post(1)]);
	const reads = vi.spyOn(forum, "findMatches");
	for (let i = 2; i < 22; i++) await send("THREAD_CREATE", post(i));
	await vi.waitFor(() => expect(titles()).toHaveLength(21));
	// Once or twice, but for a machine slow enough to spread the 20 over several redraws.
	expect(reads.mock.calls.length).toBeLessThan(10);
});

it("a closed forum's list isn't read or drawn again", async () => {
	const {forum, view, send} = await openForum([post(1)]);
	const reads = vi.spyOn(forum, "findMatches");
	view.remove();
	await send("THREAD_CREATE", post(2, "new"));
	await settle();
	expect(reads).not.toHaveBeenCalled();
});

it("redraws don't pile up on a post that stays on the list", async () => {
	const {lu, send, titles} = await openForum([post(1)]);
	for (let i = 2; i < 5; i++) {
		await send("THREAD_CREATE", post(i));
		await vi.waitFor(() => expect(titles()).toHaveLength(i));
	}
	expect(lu.channelids.get(id(1))!.updateEvents.size).toBe(1);
});

it("a redraw still waiting when another text is typed doesn't bring the old list back", async () => {
	const {forum, send, titles, view} = await openForum([post(1, "apple"), post(2, "pear")]);
	await send("THREAD_CREATE", post(3, "plum"));
	await forum.forumSearch("app", view);
	expect(titles()).toEqual(["apple"]);
	await settle();
	expect(titles()).toEqual(["apple"]);
});

it("a post answered while the list is being drawn shows its new message count", async () => {
	const {lu, send, titles, view} = await openForum([post(1)]);
	vi.spyOn(Channel.prototype, "messageCreate").mockImplementation(async function (this: C) {
		this.messageCount = (this.messageCount ?? 0) + 1;
		this.fireEvents();
	} as never);
	let release = () => {};
	const held = new Promise<void>((res) => (release = res));
	// Only the new post's author has to be looked up, so the other row is done long before.
	const member = vi.mocked(lu.getMember).mockImplementation((async (user: string) => {
		if (user === "u2") await held;
		return {name: "Ann"};
	}) as never);
	const answers = () =>
		view.querySelector(`[data-post="${id(1)}"] .forumMessageRow span:nth-child(2)`)!.textContent;
	const was = Number(lu.channelids.get(id(1))!.messageCount ?? 0);

	await send("THREAD_CREATE", {...post(2, "new"), owner_id: "u2"});
	await vi.waitFor(() => expect(member).toHaveBeenCalledWith("u2", "g1"));
	await settle();
	await send("MESSAGE_CREATE", {id: id(50), channel_id: id(1), guild_id: "g1"});
	release();

	await vi.waitFor(() => expect(titles()).toEqual(["new", "post 1"]));
	await vi.waitFor(() => expect(answers()).toBe(String(was + 1)));

	await send("MESSAGE_CREATE", {id: id(51), channel_id: id(1), guild_id: "g1"});
	await vi.waitFor(() => expect(answers()).toBe(String(was + 2)));
});

/** The forum's page with its New post form open: a title, a text and the picks given. */
async function openNewPost(...picks: string[]) {
	const page = await openForum([]);
	for (const id of ["typediv", "scrollWrap"]) {
		const el = document.createElement("div");
		el.id = id;
		document.body.append(el);
	}
	await page.send("CHANNEL_UPDATE", forumTags(["t1", "Bug"], ["t2", "Idea"]));
	page.forum.renderForum();
	const post = document.querySelector<HTMLButtonElement>(".newPostForumButton")!;
	post.click(); // opens the form
	const head = document.querySelector<HTMLElement>(".forumHead")!;
	head.querySelector<HTMLInputElement>(".forumSearch")!.value = "A title";
	const area = head.querySelector<HTMLElement>(".editMessage")!;
	area.textContent = "Hello";
	area.dispatchEvent(new InputEvent("input", {bubbles: true}));
	const names = (css: string) => [...head.querySelectorAll(css)].map((e) => e.textContent);
	const tap = (name: string) =>
		[...head.querySelectorAll<HTMLElement>(".forumTag")]
			.find((e) => e.textContent === name)!
			.click();
	picks.forEach(tap);
	return {
		...page,
		tap,
		row: () => names(".forumTag"),
		picked: () => names(".forumTag.selected"),
		text: () => area.textContent,
		/** Posts, and gives what was sent. */
		async sent() {
			const fetched = vi
				.spyOn(globalThis, "fetch")
				.mockResolvedValue(Response.json({message: "no"}, {status: 403}));
			post.click();
			await vi.waitFor(() => expect(fetched).toHaveBeenCalled());
			return JSON.parse(fetched.mock.lastCall![1]!.body as string);
		},
	};
}

it("an open New post form follows the forum's tags, keeping its text and picks", async () => {
	const {picked, row, send, sent, tap, text} = await openNewPost("Idea");

	await send("CHANNEL_UPDATE", forumTags(["t1", "Fault"], ["t2", "Plan"], ["t3", "Help"]));
	expect(row()).toEqual(["Fault", "Plan", "Help"]);
	expect(picked()).toEqual(["Plan"]);
	expect(text()).toBe("Hello");

	tap("Help");
	expect(await sent()).toEqual({
		name: "A title",
		applied_tags: ["t2", "t3"],
		message: {content: "Hello"},
	});
});

it("a picked tag removed elsewhere isn't sent with the new post", async () => {
	const {picked, row, send, sent} = await openNewPost("Bug", "Idea");

	await send("CHANNEL_UPDATE", forumTags(["t2", "Idea"]));
	expect((await sent()).applied_tags).toEqual(["t2"]);
	expect(row()).toEqual(["Idea"]);
	expect(picked()).toEqual(["Idea"]);
});

it("a picked tag made moderators-only elsewhere isn't sent by someone else", async () => {
	const {forum, row, send, sent} = await openNewPost("Bug", "Idea");
	vi.spyOn(forum, "hasPermission").mockReturnValue(false);

	const update = forumTags(["t1", "Bug"], ["t2", "Idea"]);
	Object.assign(update.available_tags[0], {moderated: true});
	await send("CHANNEL_UPDATE", update);
	expect((await sent()).applied_tags).toEqual(["t2"]);
	expect(row()).toEqual(["Idea"]);
});

it("a forum update with the same tags doesn't draw the list again", async () => {
	const {forum, send} = await openForum([post(1)]);
	const reads = vi.spyOn(forum, "findMatches");
	await send("CHANNEL_UPDATE", forumTags(["t1", "Bug"]));
	await settle();
	expect(reads).not.toHaveBeenCalled();
});

// A pin, not red-first.
it("a tag picked in the menu of all tags filters the list", async () => {
	const {titles, view} = await openForum([post(1, "one", ["t1"]), post(2, "two")]);
	view.querySelector<HTMLElement>(".allTagButton")!.click();
	const entry = [...document.querySelectorAll<HTMLElement>(".contextmenu button")].find((e) =>
		e.textContent!.includes("Bug"),
	);
	entry!.click();
	await vi.waitFor(() => expect(titles()).toEqual(["one"]));
});

it("the menus over the list take the focus from the keyboard and give it back", async () => {
	const {view} = await openForum([post(1)]);
	const allTags = view.querySelector<HTMLElement>(".allTagButton")!;
	const sort = allTags.parentElement!.querySelector("button")!;
	for (const button of [sort, allTags]) {
		button.focus();
		button.click();
		const menu = document.activeElement!;
		expect(menu.matches(".contextmenu")).toBe(true);
		expect(menu.getAttribute("aria-label")).toBe(button.textContent);
		const escape = {key: "Escape", bubbles: true, cancelable: true};
		menu.dispatchEvent(new KeyboardEvent("keydown", escape));
		expect(document.activeElement).toBe(button);
	}
});

it("a tag filter picked by keyboard keeps the focus on that tag, and says it's picked", async () => {
	const {send, titles, view} = await openForum([post(1, "one", ["t2"]), post(2, "two")]);
	await send("CHANNEL_UPDATE", forumTags(["t1", "Bug"], ["t2", "Idea"]));
	await vi.waitFor(() => expect(tagRow(view)).toEqual(["Bug", "Idea"]));
	const idea = () => view.querySelectorAll<HTMLElement>(".forumTagSelect .forumTag")[1];
	expect(idea().getAttribute("aria-pressed")).toBe("false");

	idea().focus();
	await userEvent.keyboard("{Enter}");
	await vi.waitFor(() => expect(titles()).toEqual(["one"]));
	expect(idea().getAttribute("aria-pressed")).toBe("true");
	expect(document.activeElement).toBe(idea());

	await userEvent.keyboard("{Enter}");
	await vi.waitFor(() => expect(titles()).toEqual(["two", "one"]));
	expect(document.activeElement).toBe(idea());
});

it("Next and Back keep the keyboard, or pass it to the other one at the list's ends", async () => {
	const {titles, buttons, view} = await openForum(Array.from({length: 60}, (_, i) => post(i)));
	const [back, next] = [0, 1];
	const press = async (first: string) => {
		await userEvent.keyboard("{Enter}");
		await vi.waitFor(() => expect(titles()[0]).toBe(first));
		expect(view.scrollTop).toBe(0);
	};

	buttons()[next].focus();
	await press("post 34");
	expect(document.activeElement).toBe(buttons()[next]);
	await press("post 9"); // The last page: Next is off.
	expect(document.activeElement).toBe(buttons()[back]);
	await press("post 34");
	expect(document.activeElement).toBe(buttons()[back]);
	await press("post 59"); // The first page: Back is off.
	expect(document.activeElement).toBe(buttons()[next]);
});

it("Enter held down on Next turns one page", async () => {
	const {titles, buttons} = await openForum(Array.from({length: 80}, (_, i) => post(i)));
	buttons()[1].focus();
	await userEvent.keyboard("{Enter>20}"); // One press and its repeats.
	await settle();
	expect(titles()[0]).toBe("post 54");
	expect(document.activeElement).toBe(buttons()[1]);

	await userEvent.keyboard("{/Enter}{Enter}");
	await vi.waitFor(() => expect(titles()[0]).toBe("post 29"));
});

it("Next pressed as the other pages' posts go leaves the keyboard on the sort button", async () => {
	const {forum, titles, buttons, view} = await openForum(
		Array.from({length: 26}, (_, i) => post(i)),
	);
	buttons()[1].focus();
	forum.children = forum.children.filter(({id: child}) => child !== id(0));
	await userEvent.keyboard("{Enter}");
	await vi.waitFor(() => expect(buttons().map((b) => b.disabled)).toEqual([true, true]));
	await vi.waitFor(() => expect(titles()).toHaveLength(25));
	expect(document.activeElement).toBe(view.querySelector(".forumSortRow button"));
});

// A pin, not red-first.
it("turning the page doesn't take the focus back from where the reader went meanwhile", async () => {
	const {forum, titles, buttons, view} = await openForum(
		Array.from({length: 60}, (_, i) => post(i)),
	);
	const elsewhere = document.createElement("button");
	document.body.append(elsewhere);
	const find = forum.findMatches.bind(forum);
	let answer!: () => void;
	const answered = new Promise<void>((res) => (answer = res));
	vi.spyOn(forum, "findMatches").mockImplementation(async (...args) => {
		await answered;
		return find(...args);
	});

	buttons()[1].focus();
	await userEvent.keyboard("{Enter}");
	elsewhere.focus();
	answer();
	await vi.waitFor(() => expect(titles()[0]).toBe("post 34"));
	expect(view.querySelector(".forumButtonRow")).not.toBeNull();
	expect(document.activeElement).toBe(elsewhere);
});

it("a new post arriving while the page turns leaves the keyboard on Next", async () => {
	const {forum, send, titles, buttons} = await openForum(
		Array.from({length: 60}, (_, i) => post(i)),
	);
	const find = forum.findMatches.bind(forum);
	const answers: (() => void)[] = [];
	vi.spyOn(forum, "findMatches").mockImplementation(async (...args) => {
		await new Promise<void>((res) => answers.push(res));
		return find(...args);
	});

	buttons()[1].focus();
	await userEvent.keyboard("{Enter}");
	await send("THREAD_CREATE", post(100, "new"));
	// The redraw for the new post takes over from the turn of the page.
	await vi.waitFor(() => expect(answers).toHaveLength(2));
	for (const answer of answers) answer();
	await vi.waitFor(() => expect(titles()[0]).toBe("post 35"));
	expect(document.activeElement).toBe(buttons()[1]);
});

it("a pick in the sort menu or the menu of all tags leaves the keyboard on its button", async () => {
	const {titles, view} = await openForum([post(1, "one", ["t1"]), post(2, "two")]);
	const allTags = () => view.querySelector<HTMLElement>(".allTagButton")!;
	const sort = () => view.querySelector<HTMLElement>(".forumSortRow button")!;
	const pick = async (button: () => HTMLElement, name: string, shown: string[]) => {
		const was = button();
		was.focus();
		await userEvent.keyboard("{Enter}");
		const entry = [
			...document.querySelectorAll<HTMLElement>(".contextmenu:not(.removeElm) button"),
		].find((e) => e.textContent === name)!;
		entry.focus();
		await userEvent.keyboard("{Enter}");
		await vi.waitFor(() => expect(titles()).toEqual(shown));
		expect(button()).not.toBe(was);
		expect(document.activeElement).toBe(button());
	};
	await pick(sort, I18n.forum.sortOptions.sortOrder.old(), ["one", "two"]);
	await pick(allTags, "Bug", ["one"]);
});

it("closing the sort or all-tags menu after a live redraw returns focus to the rebuilt button", async () => {
	const {send, titles, view} = await openForum([post(1, "one", ["t1"]), post(2, "two")]);
	const sort = () => view.querySelector<HTMLElement>('[data-filter="sort"]')!;
	const allTags = () => view.querySelector<HTMLElement>('[data-filter="allTags"]')!;

	for (const [button, postId, title] of [
		[sort, 100, "live-1"],
		[allTags, 101, "live-2"],
	] as const) {
		const before = button();
		before.focus();
		await userEvent.keyboard("{Enter}");
		await vi.waitFor(() =>
			expect(document.querySelector(".contextmenu:not(.removeElm)")).not.toBeNull(),
		);
		await send("THREAD_CREATE", post(postId, title));
		await vi.waitFor(() => expect(titles()[0]).toBe(title));
		expect(button()).not.toBe(before);

		await userEvent.keyboard("{Escape}");
		expect(document.querySelector(".contextmenu:not(.removeElm)")).toBeNull();
		expect(document.activeElement).toBe(button());
	}
});

it("a live redraw that steps back a page keeps focus on Back or moves to Sort when both are disabled", async () => {
	// Stepping back from page 3 -> page 2 keeps focus on Back (still enabled).
	const three = await openForum(Array.from({length: 51}, (_, i) => post(i)));
	three.buttons()[1].click();
	await vi.waitFor(() => expect(three.titles()[0]).toBe("post 25"));
	three.buttons()[1].click();
	await vi.waitFor(() => expect(three.titles()).toEqual(["post 0"]));

	three.buttons()[0].focus();
	expect(document.activeElement).toBe(three.buttons()[0]);
	await three.send("THREAD_DELETE", {id: id(0), guild_id: "g1", parent_id: "f1", type: 11});
	await vi.waitFor(() => expect(three.titles()[0]).toBe("post 25"));
	expect(document.activeElement).toBe(three.buttons()[0]);

	// Stepping back from page 2 -> page 1 disables both paging buttons and falls back to Sort.
	three.view.remove();
	const two = await openForum(Array.from({length: 26}, (_, i) => post(i)));
	two.buttons()[1].click();
	await vi.waitFor(() => expect(two.titles()).toEqual(["post 0"]));

	two.buttons()[0].focus();
	expect(document.activeElement).toBe(two.buttons()[0]);
	await two.send("THREAD_DELETE", {id: id(0), guild_id: "g1", parent_id: "f1", type: 11});
	await vi.waitFor(() => expect(two.titles()).toHaveLength(25));
	expect(two.buttons().map((b) => b.disabled)).toEqual([true, true]);
	expect(document.activeElement).toBe(two.view.querySelector('[data-filter="sort"]'));
});

it("a rejected page turn rolls back offset, re-enables paging, returns focus, and clears pressed", async () => {
	const {forum, send, titles, buttons} = await openForum(
		Array.from({length: 60}, (_, i) => post(i)),
	);
	let rejectFetch!: (err: Error) => void;
	const findSpy = vi.spyOn(forum, "findMatches").mockImplementationOnce(
		() =>
			new Promise((_, rej) => {
				rejectFetch = rej;
			}),
	);

	buttons()[1].focus();
	await userEvent.keyboard("{Enter}");
	await vi.waitFor(() => expect(findSpy).toHaveBeenCalledOnce());
	expect(buttons().map((b) => b.disabled)).toEqual([true, true]);
	await vi.waitFor(() => expect(document.activeElement).toBe(document.body));

	rejectFetch(new Error("boom"));
	await vi.waitFor(() => expect(buttons().map((b) => b.disabled)).toEqual([true, false]));
	expect(document.activeElement).toBe(buttons()[1]);

	// Focus on body is what a stale `pressed` would take over; blurring here verifies `pressed`
	// was cleared, and the rolled-back offset (0) puts the new post on page 1.
	(document.activeElement as HTMLElement).blur();
	expect(document.activeElement).toBe(document.body);
	await send("THREAD_CREATE", post(100, "new"));
	await vi.waitFor(() => expect(titles()[0]).toBe("new"));
	expect(document.activeElement).toBe(document.body);

	// If the reader moves focus elsewhere while the turn is in flight, rejection keeps focus there.
	const elsewhere = document.createElement("button");
	document.body.append(elsewhere);
	let rejectSecond!: (err: Error) => void;
	findSpy.mockImplementationOnce(
		() =>
			new Promise((_, rej) => {
				rejectSecond = rej;
			}),
	);
	buttons()[1].focus();
	await userEvent.keyboard("{Enter}");
	await vi.waitFor(() => expect(buttons().map((b) => b.disabled)).toEqual([true, true]));
	elsewhere.focus();
	rejectSecond(new Error("boom 2"));
	await vi.waitFor(() => expect(buttons().map((b) => b.disabled)).toEqual([true, false]));
	expect(document.activeElement).toBe(elsewhere);
});

it("a rejected recursive step-back rolls back offset, re-enables paging, and returns focus", async () => {
	const {forum, send, titles, buttons} = await openForum(
		Array.from({length: 60}, (_, i) => post(i)),
	);
	buttons()[1].click();
	await vi.waitFor(() => expect(titles()[0]).toBe("post 34"));
	expect(buttons().map((b) => b.disabled)).toEqual([false, false]);

	let rejectStepBack!: (err: Error) => void;
	const findSpy = vi
		.spyOn(forum, "findMatches")
		.mockResolvedValueOnce([[], false])
		.mockImplementationOnce(
			() =>
				new Promise((_, rej) => {
					rejectStepBack = rej;
				}),
		);

	buttons()[1].focus();
	await userEvent.keyboard("{Enter}");
	await vi.waitFor(() => expect(findSpy).toHaveBeenCalledTimes(2));
	expect(buttons().map((b) => b.disabled)).toEqual([true, true]);

	rejectStepBack(new Error("step-back boom"));
	await vi.waitFor(() => expect(buttons().map((b) => b.disabled)).toEqual([false, false]));
	expect(document.activeElement).toBe(buttons()[1]);

	// Offset rolled back all the way to page 2 (25), so a new post on page 1 shifts page 2 to post 35.
	await send("THREAD_CREATE", post(100, "new"));
	await vi.waitFor(() => expect(titles()[0]).toBe("post 35"));
});

it("the New post form's tags are picked by keyboard and say so", async () => {
	const {picked} = await openNewPost();
	const [bug, idea] = document.querySelectorAll<HTMLElement>(".forumHead .forumTag");
	// The form takes the focus to its text a moment after it opens.
	const area = document.querySelector(".forumHead .editMessage");
	await vi.waitFor(() => expect(document.activeElement).toBe(area));
	idea.focus();
	expect(document.activeElement).toBe(idea);
	await userEvent.keyboard("{Enter}");
	expect(picked()).toEqual(["Idea"]);
	expect([bug, idea].map((tag) => tag.getAttribute("aria-pressed"))).toEqual(["false", "true"]);
	await userEvent.keyboard(" ");
	expect(idea.getAttribute("aria-pressed")).toBe("false");
});

it("the New post form's tag buttons stay as they are when its tags didn't change", async () => {
	const {send} = await openNewPost("Bug");
	const button = document.querySelector(".forumHead .forumTag.selected");
	await send("CHANNEL_UPDATE", forumTags(["t1", "Bug"], ["t2", "Idea"]));
	expect(document.querySelector(".forumHead .forumTag.selected")).toBe(button);
});

// A pin, not red-first.
it("a forum update that says nothing of tags leaves the New post form's picks alone", async () => {
	const {picked, send, sent} = await openNewPost("Idea");
	await send("CHANNEL_UPDATE", {...forumTags(), available_tags: undefined, name: "renamed"});
	expect(picked()).toEqual(["Idea"]);
	expect((await sent()).applied_tags).toEqual(["t2"]);
});

it.each(["your roles", "the forum's overwrites"])(
	"a picked moderators-only tag goes once %s no longer allow it",
	async (by) => {
		const {forum, lu, row, send, sent, tap} = await openNewPost();
		const may = vi.spyOn(forum, "hasPermission").mockReturnValue(true);
		const update = forumTags(["t1", "Bug"], ["t2", "Idea"]);
		Object.assign(update.available_tags[0], {moderated: true});
		await send("CHANNEL_UPDATE", update);
		["Bug", "Idea"].forEach(tap);

		if (by === "your roles") {
			may.mockReturnValue(false);
			lu.guildids.get("g1")!.recalcPrivate();
		} else {
			may.mockImplementation(() => !forum.permission_overwrites.has("r1"));
			Object.assign(forum.guild, {roleids: new Map([["r1", {}]])});
			const permission_overwrites = [{id: "r1", type: 0, allow: "0", deny: "17179869184"}];
			await send("CHANNEL_UPDATE", {
				...forumTags(),
				available_tags: undefined,
				permission_overwrites,
			});
		}

		expect(row()).toEqual(["Idea"]);
		expect((await sent()).applied_tags).toEqual(["t2"]);
	},
);

it("a closed forum lets go of its list at the next change", async () => {
	const {forum, send, view} = await openForum([post(1)]);
	view.remove();

	await send("THREAD_CREATE", post(2));

	await vi.waitFor(() => expect(forum.postsChanged).toBeUndefined());
});

it("a late THREAD_CREATE doesn't bring back a deleted post", async () => {
	const {forum, send} = await openForum([post(1), post(2)]);
	await send("THREAD_DELETE", {id: id(2), guild_id: "g1", parent_id: "f1", type: 11});
	await send("THREAD_CREATE", {...post(2), newly_created: false});
	expect(forum.children.map(({name}) => name)).toEqual(["post 1"]);
});

it("a tag renamed in the forum's settings shows in the open list, its emoji kept", async () => {
	const {forum, send, view} = await openForum([post(1, "one", ["t1"])]);
	const update = forumTags(["t1", "Bug"]);
	Object.assign(update.available_tags[0], {emoji_name: "🐛"});
	await send("CHANNEL_UPDATE", update);
	await vi.waitFor(() => expect(tagRow(view)).toEqual(["🐛Bug"]));

	Object.assign(forum.guild, {roleids: new Map()});
	vi.spyOn(forum, "sortPerms").mockImplementation(() => {});
	vi.spyOn(globalThis, "fetch").mockImplementation(async () => Response.json({}));
	const forms: InstanceType<typeof Form>[] = [];
	const real = Options.prototype.addForm;
	vi.spyOn(Options.prototype, "addForm").mockImplementation(function (
		this: InstanceType<typeof Options>,
		...args
	) {
		const form = real.apply(this, args);
		forms.push(form);
		return form;
	});
	forum.generateSettings();
	const inSettings = () =>
		[...document.querySelectorAll<HTMLElement>(".forumTagSelect .forumTag")].filter(
			(e) => !view.contains(e),
		);
	const chip = inSettings()[0];
	chip.click();
	const form = forms.at(-1)!;
	(form.names.get("name") as {value: string}).value = "Fault";
	await form.submit();
	expect(inSettings().map((e) => e.textContent)).toEqual(["🐛Fault"]);
	// The dialog gives the focus back to the button that opened it: that one has to stay.
	expect(inSettings()[0]).toBe(chip);
	expect(chip.matches("button:not([aria-pressed])")).toBe(true);

	// The gateway's word can come after the answer.
	update.available_tags[0].name = "Fault";
	await send("CHANNEL_UPDATE", update);
	await vi.waitFor(() => expect(tagRow(view)).toEqual(["🐛Fault"]));
});
