import {afterEach, expect, it, vi} from "vitest";
import {dragAt} from "./test/dragEvents";
import {captureRequests} from "./test/setup";

// The app's modules import each other in cycles that evaluate correctly only in the entry's
// order (index.ts imports localuser first).
await import("./localuser");
const {Localuser} = await import("./localuser");
const {Guild} = await import("./guild");
const {Channel} = await import("./channel");
const {Member} = await import("./member");
const {Permissions} = await import("./permissions");
const {I18n} = await import("./i18n");
await I18n.done;

const API = "http://drag.test/api/v9";
const CHANNELS = API + "/guilds/g1/channels";

afterEach(() => {
	Channel.dragged = [];
	document.body.replaceChildren();
});

function localuser() {
	return Object.assign(Object.create(Localuser.prototype), {
		info: {api: API},
		headers: {Authorization: "t"},
		guildids: new Map(),
		lookingguild: undefined,
		searching: false,
		// Channel.perminfo walks userinfo.localuserStore; perminfo itself is accessor-only.
		userinfo: {localuserStore: {guilds: {}, channels: {}}},
	}) as InstanceType<typeof Localuser>;
}

function guild(lu = localuser()) {
	const g = Object.assign(Object.create(Guild.prototype), {
		id: "g1",
		headers: {Authorization: "t"},
		channels: [],
		headchannels: [],
		owner: lu,
		properties: {name: "g"},
		html: document.createElement("div"),
	}) as InstanceType<typeof Guild>;
	// The real constructor seeds this; Channel's constructor reads it.
	g.perminfo = {channels: {}};
	lu.guildids.set("g1", g);
	// The restore only rebuilds the guild the user is looking at.
	lu.lookingguild = g;
	return g;
}

function chan(
	g: InstanceType<typeof Guild>,
	id: string,
	{
		type = 0,
		position = 0,
		parent = undefined as InstanceType<typeof Channel> | undefined,
		real = false,
	} = {},
) {
	const c = Object.assign(Object.create(Channel.prototype), {
		id,
		name: "chan-" + id,
		headers: {Authorization: "t"},
		owner: g,
		type,
		position,
		parent,
		parent_id: parent ? parent.id : null,
		children: [],
		permission_overwrites: new Map(),
		// Class fields don't initialize on Object.create; the real row builder derefs this.
		iconElm: new WeakRef(document.createElement("span")),
	}) as InstanceType<typeof Channel>;
	if (!real) {
		// The row DOM is not what these tests vary; the id is all the rebuild assertions need.
		c.createguildHTML = () => {
			const d = document.createElement("div");
			d.textContent = id;
			return d;
		};
	}
	return c;
}

/** A guild member holding VIEW_CHANNEL and MANAGE_CHANNELS so real channel rows coat drops. */
function manager(g: InstanceType<typeof Guild>) {
	const bits = (["VIEW_CHANNEL", "MANAGE_CHANNELS"] as const).reduce((total, name) => {
		const idx = Permissions.permisions.indexOf(name);
		if (idx < 0) throw new Error(`Unknown permission: ${name}`);
		return total | (1n << BigInt(idx));
	}, 0n);
	const member = Object.assign(Object.create(Member.prototype), {
		id: "u1",
		owner: g,
		user: {id: "u1"},
	});
	Object.defineProperty(member, "roles", {
		value: [{id: "r1", position: 1, permissions: new Permissions(String(bits))}],
	});
	return member as NonNullable<typeof g.member>;
}

/** A drop event over the top half of the row (above every row here, so also one of height 0). */
const dropTopHalf = () => new DragEvent("drop", {clientY: -5});

it("a refused drag's layout restore rebuilds the channels and keeps the search panel", () => {
	const g = guild();
	g.localuser.searching = true;
	const side = document.createElement("div");
	side.id = "sideContainDiv";
	side.classList.add("searchDiv");
	const searchBox = document.createElement("div");
	searchBox.id = "searchBox";
	searchBox.textContent = "stale";
	const serverName = document.createElement("div");
	serverName.id = "serverName";
	const servertd = document.createElement("div");
	servertd.id = "servertd";
	const channels = document.createElement("div");
	channels.id = "channels";
	document.body.append(side, searchBox, serverName, servertd, channels);

	const a = chan(g, "a", {position: 0});
	const b = chan(g, "b", {position: 1});
	g.headchannels = [a, b];
	// The drag's optimistic move, on screen.
	channels.append(b.createguildHTML(), a.createguildHTML());

	const restore = g.snapshotLayout();
	g.headchannels = [b, a];
	restore();

	expect(g.headchannels.map((c) => c.id)).toEqual(["a", "b"]);
	// Both rebuild paths append one wrapper div: the row order is what it must restore.
	expect(channels.textContent).toBe("ab");
	// The refusal must not cost the user their open search.
	expect(g.localuser.searching).toBe(true);
	expect(side.classList.contains("searchDiv")).toBe(true);
	expect(searchBox.textContent).toBe("stale");
});

it("a drop whose row lacks its wrappers changes nothing", () => {
	const sent = captureRequests(CHANNELS, () => new Response(null, {status: 204}));
	const g = guild();
	const cat1 = chan(g, "cat1", {type: 4, position: 0});
	const cat2 = chan(g, "cat2", {type: 4, position: 1});
	const kid = chan(g, "kid", {position: 0, parent: cat1});
	cat1.children = [kid];
	g.headchannels = [cat1, cat2];
	g.channels = [cat1, cat2, kid];

	// Deliberately detached: the drop handler's wrapper lookups come up empty.
	const div = document.createElement("div");
	kid.coatDropDiv(div);
	Channel.dragged = [cat2, document.createElement("div")];
	div.dispatchEvent(dropTopHalf());
	Channel.dragged = [];

	expect(sent).toEqual([]);
	expect(g.headchannels.map((c) => c.id)).toEqual(["cat1", "cat2"]);
});

it("a category dropped onto a child row lands beside the child's category and PATCHes", async () => {
	const sent = captureRequests(CHANNELS, () => new Response(null, {status: 204}));
	const g = guild();
	const cat1 = chan(g, "cat1", {type: 4, position: 0});
	const cat2 = chan(g, "cat2", {type: 4, position: 1});
	const kid = chan(g, "kid", {position: 0, parent: cat1});
	cat1.children = [kid];
	g.headchannels = [cat1, cat2];
	g.channels = [cat1, cat2, kid];

	const wrap = document.createElement("div");
	const outer = document.createElement("div");
	const div = document.createElement("div");
	wrap.append(div);
	outer.append(wrap);
	document.body.append(outer);
	kid.coatDropDiv(div);
	const ghost = document.createElement("div");
	Channel.dragged = [cat2, ghost];
	div.dispatchEvent(dropTopHalf());
	Channel.dragged = [];

	await vi.waitFor(() => expect(sent).toHaveLength(1));
	expect(g.headchannels.map((c) => c.id)).toEqual(["cat2", "cat1"]);
	// The dragged row now sits just before the child's category block.
	expect(ghost.parentElement).toBe(document.body);
	const bodyKids = [...document.body.children];
	expect(bodyKids.indexOf(ghost)).toBeLessThan(bodyKids.indexOf(outer));
});

it("a channel dropped onto a sibling lands before it and PATCHes", async () => {
	const sent = captureRequests(CHANNELS, () => new Response(null, {status: 204}));
	const g = guild();
	const a = chan(g, "a", {position: 0});
	const b = chan(g, "b", {position: 1});
	const c = chan(g, "c", {position: 2});
	g.headchannels = [a, b, c];
	g.channels = [a, b, c];

	const wrap = document.createElement("div");
	const div = document.createElement("div");
	wrap.append(div);
	document.body.append(wrap);
	b.coatDropDiv(div);
	const ghost = document.createElement("div");
	Channel.dragged = [c, ghost];
	div.dispatchEvent(dropTopHalf());
	Channel.dragged = [];

	await vi.waitFor(() => expect(sent).toHaveLength(1));
	expect(g.headchannels.map((ch) => ch.id)).toEqual(["a", "c", "b"]);
	// The dragged row is inserted before the row it was dropped on.
	expect(ghost.parentElement).toBe(wrap);
	expect([...wrap.children].indexOf(ghost)).toBeLessThan([...wrap.children].indexOf(div));
});

it.each([
	["last", "upper", 15, "dragTopView", ["a", "c", "b"]],
	["first", "lower", 25, "dragBottomView", ["b", "a", "c"]],
])(
	"the %s channel dropped on the %s half of a row's name lands on that side",
	async (from, _, below, line, order) => {
		const sent = captureRequests(CHANNELS, () => new Response(null, {status: 204}));
		const g = guild();
		const [a, b, c] = ["a", "b", "c"].map((id, position) => chan(g, id, {position}));
		g.headchannels = [a, b, c];
		g.channels = [a, b, c];
		const row = document.createElement("div");
		row.style.cssText = "box-sizing: border-box; height: 40px; padding: 10px";
		const name = document.createElement("div");
		name.style.height = "20px";
		row.append(name);
		document.body.append(row);
		b.coatDropDiv(row);

		Channel.dragged = [from === "first" ? a : c, document.createElement("div")];
		dragAt("dragover", row, below, name);
		expect(row.classList.contains(line), "the line shows where it will go").toBe(true);

		dragAt("drop", row, below, name);
		await vi.waitFor(() => expect(sent).toHaveLength(1));
		expect(g.headchannels.map(({id}) => id)).toEqual(order);
	},
);

it.each([
	["upper half of the label", 10, "label", "dragTopView", ["a", "c", "b"]],
	["lower half of the label", 24, "label", "dragBottomView", ["b", "a", "c"]],
	["upper thread under the label", 45, "thread", "dragBottomView", ["b", "a", "c"]],
	["lower thread under the label", 120, "thread", "dragBottomView", ["b", "a", "c"]],
])(
	"a channel with threads dropped on %s lands on that side",
	async (_, below, target, line, order) => {
		const sent = captureRequests(CHANNELS, () => new Response(null, {status: 204}));
		const g = guild();
		g.member = manager(g);
		const [a, c] = [chan(g, "a", {position: 0}), chan(g, "c", {position: 2})];
		const b = chan(g, "b", {position: 1, real: true});
		const thread = chan(g, "t1", {type: 11, parent: b, real: true});
		// threadVis() requires a member entry on an unarchived thread.
		thread.member = {} as typeof thread.member;
		b.children = [thread];
		g.headchannels = [a, b, c];
		g.channels = [a, b, c, thread];

		const wrap = document.createElement("div");
		// Build via createguildHTML so this locks coatDropDiv's selector to the real row DOM.
		const row = b.createguildHTML();
		const button = row.querySelector<HTMLElement>(":scope > .channelbutton")!;
		const threadButton = row.querySelector<HTMLElement>(".threads .channelbutton")!;
		expect(button, "the channel row has its own button").not.toBeNull();
		expect(threadButton, "the thread sits inside .threads").not.toBeNull();
		button.style.cssText = "display: block; height: 32px; width: 100%; border: 0; padding: 0";
		threadButton.style.cssText = "display: block; height: 96px; width: 100%; border: 0; padding: 0";
		wrap.append(row);
		document.body.append(wrap);

		const ghost = document.createElement("div");
		const dragged = line === "dragTopView" ? c : a;
		const hit = target === "label" ? button : threadButton;
		Channel.dragged = [dragged, ghost];
		dragAt("dragover", row, below, hit);
		expect(row.classList.contains(line), "the line shows where it will go").toBe(true);
		expect(
			row.classList.contains(line === "dragTopView" ? "dragBottomView" : "dragTopView"),
			"the opposite side's line is absent",
		).toBe(false);

		dragAt("drop", row, below, hit);
		await vi.waitFor(() => expect(sent).toHaveLength(1));
		expect(g.headchannels.map(({id}) => id)).toEqual(order);
		const kids = [...wrap.children];
		if (line === "dragTopView") {
			expect(kids.indexOf(ghost)).toBeLessThan(kids.indexOf(row));
		} else {
			expect(kids.indexOf(ghost)).toBeGreaterThan(kids.indexOf(row));
		}
	},
);

it("a channel dropped onto a category header lands inside it, wrappers or not", async () => {
	const sent = captureRequests(CHANNELS, () => new Response(null, {status: 204}));
	const g = guild();
	const cat = chan(g, "cat", {type: 4, position: 0});
	const kid = chan(g, "kid", {position: 0, parent: cat});
	cat.children = [kid];
	const c = chan(g, "c", {position: 1});
	g.headchannels = [cat, c];
	g.channels = [cat, c, kid];

	// No wrapper structure at all: the container branch must not need the anchors.
	const div = document.createElement("div");
	const containerDiv = document.createElement("div");
	cat.coatDropDiv(div, containerDiv);
	Channel.dragged = [c, document.createElement("div")];
	div.dispatchEvent(new DragEvent("drop", {clientY: 5})); // bottom half: after, not before
	Channel.dragged = [];

	expect(cat.children.map((ch) => ch.id)).toEqual(["c", "kid"]);
	await vi.waitFor(() => expect(sent).toHaveLength(1));
});

it("a refused PATCH after a sibling drop restores the order and keeps the search panel", async () => {
	captureRequests(CHANNELS, () =>
		Response.json({code: 50013, message: "Missing Permissions"}, {status: 403}),
	);
	const g = guild();
	g.localuser.searching = true;
	const side = document.createElement("div");
	side.id = "sideContainDiv";
	side.classList.add("searchDiv");
	const channels = document.createElement("div");
	channels.id = "channels";
	document.body.append(side, channels);

	const a = chan(g, "a", {position: 0});
	const b = chan(g, "b", {position: 1});
	const c = chan(g, "c", {position: 2});
	g.headchannels = [a, b, c];
	g.channels = [a, b, c];

	const wrap = document.createElement("div");
	const div = document.createElement("div");
	wrap.append(div);
	document.body.append(wrap);
	b.coatDropDiv(div);
	Channel.dragged = [c, document.createElement("div")];
	div.dispatchEvent(dropTopHalf());
	Channel.dragged = [];

	// The optimistic move, then the refusal puts it back.
	await vi.waitFor(() =>
		expect(document.body.textContent).toContain(I18n.requestFailed("Missing Permissions")),
	);
	expect(g.headchannels.map((ch) => ch.id)).toEqual(["a", "b", "c"]);
	expect(channels.textContent).toBe("abc");
	// The restore must not cost the user their open search.
	expect(g.localuser.searching).toBe(true);
	expect(side.classList.contains("searchDiv")).toBe(true);
});

function deferred() {
	let resolve!: (value: Response | PromiseLike<Response>) => void;
	const promise = new Promise<Response>((r) => (resolve = r));
	return {promise, resolve};
}

const ok = () => new Response(null, {status: 204});
const refused = () => Response.json({code: 50013, message: "Missing Permissions"}, {status: 403});
const gets = (bodies: unknown[]) => bodies.filter((b) => b === undefined).length;

function reorderFixture(
	getResponse: () => Response | Promise<Response> = () =>
		Response.json([
			{id: "a", position: 0},
			{id: "b", position: 1},
			{id: "c", position: 2},
		]),
) {
	const patches: ReturnType<typeof deferred>[] = [];
	const bodies = captureRequests(CHANNELS, () => {
		if (bodies.at(-1) === undefined) return getResponse();
		const d = deferred();
		patches.push(d);
		return d.promise;
	});
	const g = guild();
	const channels = document.createElement("div");
	channels.id = "channels";
	document.body.append(channels);
	const a = chan(g, "a", {position: 0});
	const b = chan(g, "b", {position: 1});
	const c = chan(g, "c", {position: 2});
	g.headchannels = [a, b, c];
	g.channels = [a, b, c];
	const update = vi.spyOn(g, "updateChannel").mockImplementation(() => {});
	return {g, a, b, c, patches, bodies, update};
}

it("re-reads the guild's channels once after a superseded refusal and an accepted move settle", async () => {
	const serverChannels = [
		{id: "a", position: 0},
		{id: "b", position: 1},
		{id: "c", position: 2},
	];
	const {g, a, b, c, patches, bodies, update} = reorderFixture(() => Response.json(serverChannels));

	const restoreA = g.snapshotLayout();
	g.headchannels = [b, a, c];
	const moveA = g.calculateReorder("a", restoreA);

	const restoreB = g.snapshotLayout();
	g.headchannels = [b, c, a];
	const moveB = g.calculateReorder("c", restoreB);

	patches[0].resolve(refused());
	await moveA;
	patches[1].resolve(ok());
	await moveB;

	expect(gets(bodies)).toBe(1);
	expect(bodies.indexOf(undefined)).toBe(2);
	expect(update.mock.calls.map(([json]) => json)).toEqual(serverChannels);
});

it("re-reads the guild's channels once when both moves are refused out of order", async () => {
	const {g, a, b, c, patches, bodies} = reorderFixture();

	const restoreA = g.snapshotLayout();
	g.headchannels = [b, a, c];
	const moveA = g.calculateReorder("a", restoreA);

	const restoreB = g.snapshotLayout();
	g.headchannels = [b, c, a];
	const moveB = g.calculateReorder("c", restoreB);

	patches[1].resolve(refused());
	await moveB;
	expect(g.headchannels.map((ch) => ch.id)).toEqual(["b", "a", "c"]);
	expect(gets(bodies)).toBe(0);

	patches[0].resolve(refused());
	await moveA;

	expect(gets(bodies)).toBe(1);
});

it("waits for the in-flight move to settle before re-reading after a superseded refusal", async () => {
	const {g, a, b, c, patches, bodies} = reorderFixture();

	const restoreA = g.snapshotLayout();
	g.headchannels = [b, a, c];
	const moveA = g.calculateReorder("a", restoreA);

	const restoreB = g.snapshotLayout();
	g.headchannels = [b, c, a];
	const moveB = g.calculateReorder("c", restoreB);

	patches[0].resolve(refused());
	await moveA;
	expect(gets(bodies)).toBe(0);

	patches[1].resolve(ok());
	await moveB;
	expect(gets(bodies)).toBe(1);
});

it("restores without re-reading when the first move succeeds and the second is refused", async () => {
	const {g, a, b, c, patches, bodies} = reorderFixture();

	const restoreA = g.snapshotLayout();
	g.headchannels = [b, a, c];
	const moveA = g.calculateReorder("a", restoreA);

	const restoreB = g.snapshotLayout();
	g.headchannels = [b, c, a];
	const moveB = g.calculateReorder("c", restoreB);

	patches[0].resolve(ok());
	await moveA;
	patches[1].resolve(refused());
	await moveB;

	expect(g.headchannels.map((ch) => ch.id)).toEqual(["b", "a", "c"]);
	expect(gets(bodies)).toBe(0);
});

it("restores without re-reading when a single move is refused", async () => {
	const {g, a, b, c, patches, bodies} = reorderFixture();

	const restoreA = g.snapshotLayout();
	g.headchannels = [b, a, c];
	const moveA = g.calculateReorder("a", restoreA);

	patches[0].resolve(refused());
	await moveA;

	expect(g.headchannels.map((ch) => ch.id)).toEqual(["a", "b", "c"]);
	expect(gets(bodies)).toBe(0);
});

it("stays silent and skips updateChannel when the re-read GET answers 500", async () => {
	const {g, a, b, c, patches, update} = reorderFixture(
		() => new Response("Internal Server Error", {status: 500}),
	);

	const restoreA = g.snapshotLayout();
	g.headchannels = [b, a, c];
	const moveA = g.calculateReorder("a", restoreA);

	const restoreB = g.snapshotLayout();
	g.headchannels = [b, c, a];
	const moveB = g.calculateReorder("c", restoreB);

	patches[0].resolve(refused());
	await moveA;
	patches[1].resolve(ok());
	await expect(moveB).resolves.toBeUndefined();

	expect(document.querySelectorAll(".dialogModal")).toHaveLength(1);
	expect(update).not.toHaveBeenCalled();
});

it("discards the re-read when a new drag snapshots the layout before the GET answers", async () => {
	const getAnswer = deferred();
	const server = [{id: "a", position: 0}];
	let getCount = 0;
	const {g, a, b, c, patches, bodies, update} = reorderFixture(() => {
		if (++getCount > 1) return Response.json(server);
		g.snapshotLayout();
		return getAnswer.promise;
	});

	const restoreA = g.snapshotLayout();
	g.headchannels = [b, a, c];
	const moveA = g.calculateReorder("a", restoreA);

	const restoreB = g.snapshotLayout();
	g.headchannels = [b, c, a];
	const moveB = g.calculateReorder("c", restoreB);

	patches[0].resolve(refused());
	await moveA;
	patches[1].resolve(ok());
	getAnswer.resolve(Response.json([{id: "stale", position: 0}]));
	await moveB;

	// The discarded answer applies nothing, and the lost move still gets a read.
	expect(gets(bodies)).toBe(2);
	expect(update.mock.calls.map(([json]) => json.id)).toEqual(["a"]);
});

it("a re-read discarded while the newer drag is in flight reads again once it settles", async () => {
	const getAnswer = deferred();
	let getCount = 0;
	const {g, a, b, c, patches, bodies} = reorderFixture(() =>
		++getCount === 1 ? getAnswer.promise : Response.json([]),
	);

	const restoreA = g.snapshotLayout();
	g.headchannels = [b, a, c];
	const moveA = g.calculateReorder("a", restoreA);
	const restoreB = g.snapshotLayout();
	g.headchannels = [b, c, a];
	const moveB = g.calculateReorder("c", restoreB);
	patches[0].resolve(refused());
	patches[1].resolve(ok());
	await vi.waitFor(() => expect(gets(bodies)).toBe(1));

	const restoreC = g.snapshotLayout();
	g.headchannels = [a, b, c];
	const moveC = g.calculateReorder("a", restoreC);
	getAnswer.resolve(Response.json([]));
	await Promise.all([moveA, moveB]);
	expect(gets(bodies)).toBe(1);

	patches[2].resolve(ok());
	await moveC;
	expect(gets(bodies)).toBe(2);
});

it("a re-read puts the channels in the server's order, on screen", async () => {
	const server = ["c", "a", "b"].map((id, position) => ({
		id,
		position,
		type: 0,
		name: id,
		parent_id: null,
		guild_id: "g1",
		permission_overwrites: [],
	}));
	const {g, a, b, c, patches, update} = reorderFixture(() => Response.json(server));
	update.mockRestore();
	g.localuser.channelids = new Map([a, b, c].map((x) => [x.id, x]));
	for (const x of [a, b, c]) {
		Object.assign(x, {
			renderIcon: () => {},
			slowmode: () => {},
			refreshComposerLock: () => {},
			nameSpan: {deref: () => undefined},
			permission_overwrites: new Map(),
			updateEvents: new Set(),
		});
	}

	const restoreA = g.snapshotLayout();
	g.headchannels = [b, a, c];
	const moveA = g.calculateReorder("a", restoreA);
	const restoreB = g.snapshotLayout();
	g.headchannels = [b, c, a];
	const moveB = g.calculateReorder("c", restoreB);
	patches[0].resolve(refused());
	patches[1].resolve(ok());
	await Promise.all([moveA, moveB]);

	await vi.waitFor(() => expect(g.headchannels.map((x) => x.id)).toEqual(["c", "a", "b"]));
	expect(document.getElementById("channels")!.textContent).toBe("cab");
});
