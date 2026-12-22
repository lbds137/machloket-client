import {afterEach, beforeEach, expect, it, vi} from "vitest";
import type {channeljson} from "./jsontypes";

// The app's modules import each other in cycles that evaluate correctly only in the entry's
// order (index.ts imports localuser first).
const {Localuser} = await import("./localuser");
const {Guild} = await import("./guild");
const {Direct, Group} = await import("./direct");
const {Channel} = await import("./channel");
const {I18n} = await import("./i18n");
await I18n.done;

type G = InstanceType<typeof Guild>;

beforeEach(() => {
	document.body.innerHTML = `
		<div id="servertd"></div><h2 id="serverName"></h2>
		<div id="channels"></div>
		<div id="voiceArea"><i>in a call</i></div>
		<div id="searchBox" contenteditable>cats</div>
		<div id="sideContainDiv" class="searchDiv"><div id="sideDiv">3 results</div></div>`;
});

afterEach(() => {
	vi.restoreAllMocks();
	document.body.replaceChildren();
});

/** A session with a search open in `kind`, looking at channel "a" of its channels "a" and "b". */
function searching(kind: "guild" | "dms") {
	const lu = Object.assign(Object.create(Localuser.prototype), {
		info: {api: "http://search.test/api/v9"},
		headers: {},
		guildids: new Map(),
		channelids: new Map(),
		searching: true,
		userinfo: {localuserStore: {guilds: {}, channels: {}}},
		memberListQue: vi.fn(),
	}) as InstanceType<typeof Localuser>;
	const id = kind === "guild" ? "g1" : "@me";
	const g = Object.assign(Object.create((kind === "guild" ? Guild : Direct).prototype), {
		id,
		headers: {},
		channels: [],
		headchannels: [],
		owner: lu,
		properties: {name: "g"},
		html: document.createElement("div"),
		members: new Set(),
	}) as G;
	if (kind === "dms") g.headchannels = g.channels;
	lu.guildids.set(id, g);
	lu.lookingguild = g;

	const row = (id: string) => {
		const c = Object.assign(Object.create((kind === "guild" ? Channel : Group).prototype), {
			id,
			name: id,
			owner: g,
			type: kind === "guild" ? 0 : 3,
			position: 0,
			children: [],
		}) as InstanceType<typeof Channel>;
		// The rows' contents aren't under test. As in the real builders, a guild channel keeps its
		// row and a DM gets a new one.
		c.createguildHTML = () => {
			const div = (kind === "guild" && c.myhtml) || document.createElement("div");
			div.textContent = id;
			Object.defineProperty(c, "myhtml", {value: div, configurable: true});
			return div;
		};
		return c;
	};
	const add = (id: string) => {
		const c = row(id);
		g.channels.push(c);
		if (g.headchannels !== g.channels) g.headchannels.push(c);
		lu.channelids.set(id, c);
		return c;
	};
	g.createChannelpac = ((json: channeljson) => add(json.id)) as never;
	g.sortchannels = () => {};
	const open = add("a");
	add("b");
	lu.loadGuild(id, true);
	// Loading the guild reset the search; open it again.
	lu.searching = true;
	document.getElementById("searchBox")!.textContent = "cats";
	document.getElementById("sideContainDiv")!.classList.add("searchDiv");
	document.getElementById("voiceArea")!.innerHTML = "<i>in a call</i>";
	lu.channelfocus = open;
	open.myhtml!.classList.add("viewChannel");
	return {lu, g, open};
}

function expectSearchOpen(lu: InstanceType<typeof Localuser>) {
	expect(document.getElementById("searchBox")!.textContent).toBe("cats");
	expect(document.getElementById("sideContainDiv")!.className).toBe("searchDiv");
	expect(lu.searching).toBe(true);
}
const listed = () => document.getElementById("channels")!.textContent;
const highlighted = () =>
	[...document.querySelectorAll("#channels .viewChannel")].map((e) => e.textContent);

it("someone adding a channel leaves an open search alone", () => {
	const {lu} = searching("guild");
	lu.createChannel({id: "c", guild_id: "g1"} as never);
	expect(listed()).toBe("abc");
	expectSearchOpen(lu);
});

it("someone editing a channel leaves an open search alone", () => {
	const {lu, g} = searching("guild");
	g.updateChannel = () => void g.headchannels.reverse();
	lu.updateChannel({id: "b", guild_id: "g1"} as never);
	expect(listed()).toBe("ba");
	expectSearchOpen(lu);
});

it("someone deleting a channel leaves an open search alone", () => {
	const {lu, g} = searching("guild");
	const go = vi.spyOn(g, "loadChannel").mockResolvedValue(undefined as never);
	lu.delChannel({id: "b", guild_id: "g1"} as never);
	expect(listed()).toBe("a");
	expect(go).not.toHaveBeenCalled();
	expectSearchOpen(lu);
});

it("the open channel being deleted moves on without closing a server-wide search", () => {
	const {lu, g} = searching("guild");
	const go = vi.spyOn(g, "loadChannel").mockResolvedValue(undefined as never);
	lu.delChannel({id: "a", guild_id: "g1"} as never);
	expect(listed()).toBe("b");
	expect(go).toHaveBeenCalledWith();
	expectSearchOpen(lu);
});

it("a change to your own roles leaves an open search alone", () => {
	const {lu, g} = searching("guild");
	const me = {id: "me", update: vi.fn(() => g.headchannels.pop())};
	Object.assign(g, {member: me, members: new Set([me])});
	g.memberupdate({user: {id: "me"}, roles: ["r1"]} as never);
	expect(listed()).toBe("a");
	expectSearchOpen(lu);
});

it("a new DM leaves an open search and the voice area alone, and keeps the top rows", () => {
	const {lu} = searching("dms");
	lu.createChannel({id: "c"} as never);
	expect(listed()).toContain("abc");
	expect(document.querySelectorAll("#channels .friendsbutton, #channels .dmline").length).toBe(2);
	expect(document.getElementById("voiceArea")!.textContent).toBe("in a call");
	expectSearchOpen(lu);
});

// A DM search asks about the open channel alone, so its results go with it.
it("the open DM going away closes its search", () => {
	const {lu, g} = searching("dms");
	vi.spyOn(g, "delChannel").mockImplementation(() => {});
	vi.spyOn(g, "loadChannel").mockResolvedValue(undefined as never);
	lu.delChannel({id: "a"} as never);
	expect(document.getElementById("searchBox")!.textContent).toBe("");
	expect(lu.searching).toBe(false);
});

it.each(["guild", "dms"] as const)("the open channel stays highlighted (%s)", (kind) => {
	const {lu, g} = searching(kind);
	lu.createChannel({id: "c", guild_id: g.id} as never);
	expect(highlighted()).toEqual(["a"]);
});

it("Friends stays highlighted when a new DM arrives, and only while it's what's open", () => {
	const {lu, g} = searching("dms");
	const direct = g as InstanceType<typeof Direct>;
	lu.channelfocus = undefined;
	document.querySelector("#channels .viewChannel")!.classList.remove("viewChannel");
	direct.freindDiv!.classList.add("viewChannel");

	lu.createChannel({id: "c"} as never);
	expect(highlighted()).toEqual([I18n.friends.friends()]);

	// Coming back from another server opens a channel, not the row left highlighted before.
	lu.loadGuild("@me", true);
	expect(highlighted()).toEqual([]);
});
