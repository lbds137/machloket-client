import {afterEach, expect, it, onTestFinished, vi} from "vitest";
import {captureRequests, drain} from "./test/setup";

// The app's modules import each other in cycles that evaluate correctly only in the entry's
// order (index.ts imports localuser first).
await import("./localuser");
const {Guild} = await import("./guild");
const {Channel} = await import("./channel");
const {Dialog, Options} = await import("./settings");
const {I18n} = await import("./i18n");

const API = "http://refusals.test/api/v9";

afterEach(() => {
	vi.restoreAllMocks();
	document.querySelectorAll("dialog, .PopUp, .background").forEach((e) => e.remove());
});

function makeGuild(extra: Record<string, unknown> = {}) {
	return Object.assign(
		Object.create(Guild.prototype),
		{
			id: "g1",
			headers: {},
			owner: {info: {api: API}, lookingguild: null},
		},
		extra,
	);
}

it("a refused leave in confirmleave shows the refusal dialog; a 204 opens none", async () => {
	await I18n.done;
	const guild = makeGuild();

	captureRequests(API + "/users/@me/guilds/g1", () => new Response(null, {status: 403}));
	const addButton = vi.spyOn(Options.prototype, "addButtonInput");
	guild.confirmleave();
	const shown = vi.spyOn(Dialog.prototype, "show");
	await (addButton.mock.calls[0][2] as () => Promise<void>)();
	expect(shown).toHaveBeenCalledOnce();

	shown.mockClear();
	addButton.mockClear();
	captureRequests(API + "/users/@me/guilds/g1", () => new Response(null, {status: 204}));
	guild.confirmleave();
	shown.mockClear();
	await (addButton.mock.calls[0][2] as () => Promise<void>)();
	expect(shown).not.toHaveBeenCalled();
});

it("recalcRoles restores the previous role order and shows a dialog when refused, and keeps the new order when accepted", async () => {
	const r1 = {id: "r1", position: 1};
	const r2 = {id: "r2", position: 2};
	const previous = [r1, r2];
	const guild = makeGuild({roles: [r2, r1]});
	const shown = vi.spyOn(Dialog.prototype, "show");

	captureRequests(API + "/guilds/g1/roles", () => new Response(null, {status: 403}));
	expect(await guild.recalcRoles(previous)).toBe(false);
	expect(guild.roles).toEqual([r1, r2]);
	expect(shown).toHaveBeenCalledOnce();

	shown.mockClear();
	guild.roles = [r2, r1];
	captureRequests(API + "/guilds/g1/roles", () => new Response(null, {status: 204}));
	expect(await guild.recalcRoles(previous)).toBe(true);
	expect(guild.roles).toEqual([r2, r1]);
	expect(shown).not.toHaveBeenCalled();
});

it("calculateReorder calls restore and shows a dialog when refused with restore, and stays silent without restore", async () => {
	const guild = makeGuild();
	const c1 = Object.assign(Object.create(Channel.prototype), {
		id: "c1",
		name: "general",
		position: 1,
		children: [],
		type: 0,
		owner: guild,
	});
	const c2 = Object.assign(Object.create(Channel.prototype), {
		id: "c2",
		name: "random",
		position: 0,
		children: [],
		type: 0,
		owner: guild,
	});
	guild.channels = [c1, c2];
	guild.headchannels = [c1, c2];

	captureRequests(API + "/guilds/g1/channels", () => new Response(null, {status: 403}));
	const shown = vi.spyOn(Dialog.prototype, "show");
	const restore = vi.fn();

	await guild.calculateReorder("c1", restore);
	expect(restore).toHaveBeenCalledOnce();
	expect(shown).toHaveBeenCalledOnce();

	shown.mockClear();
	await guild.calculateReorder("c1");
	expect(shown).not.toHaveBeenCalled();
});

it("snapshotLayout restores headchannels order, position, parent, move_id, and children", () => {
	const guild = makeGuild();
	const cat = Object.assign(Object.create(Channel.prototype), {
		id: "cat",
		position: 0,
		parent: undefined,
		parent_id: undefined,
		move_id: undefined,
		children: [],
		type: 4,
		owner: guild,
	});
	const c1 = Object.assign(Object.create(Channel.prototype), {
		id: "c1",
		position: 1,
		parent: undefined,
		parent_id: undefined,
		move_id: undefined,
		children: [],
		type: 0,
		owner: guild,
	});
	const c2 = Object.assign(Object.create(Channel.prototype), {
		id: "c2",
		position: 2,
		parent: undefined,
		parent_id: undefined,
		move_id: undefined,
		children: [],
		type: 0,
		owner: guild,
	});
	guild.channels = [cat, c1, c2];
	guild.headchannels = [cat, c1, c2];

	const restore = guild.snapshotLayout();

	guild.headchannels = [c2, cat];
	c1.position = 99;
	c1.parent = cat;
	c1.parent_id = "cat";
	c1.move_id = "cat";
	cat.children.push(c1);

	restore();

	expect(guild.headchannels).toEqual([cat, c1, c2]);
	expect(c1.position).toBe(1);
	expect(c1.parent).toBeUndefined();
	expect(c1.parent_id).toBeUndefined();
	expect(c1.move_id).toBeUndefined();
	expect(cat.children).toEqual([]);
});

it("saveWelcomeScreen returns false and opens a dialog when refused, and returns true with no dialog on 204", async () => {
	const guild = makeGuild();
	const shown = vi.spyOn(Dialog.prototype, "show");

	captureRequests(API + "/guilds/g1/welcome-screen", () => new Response(null, {status: 403}));
	expect(await guild.saveWelcomeScreen({enabled: false})).toBe(false);
	expect(shown).toHaveBeenCalledOnce();

	shown.mockClear();
	captureRequests(API + "/guilds/g1/welcome-screen", () => new Response(null, {status: 204}));
	expect(await guild.saveWelcomeScreen({enabled: false})).toBe(true);
	expect(shown).not.toHaveBeenCalled();
});

it("a refused welcome screen save puts its description back, so a later save won't carry it", async () => {
	const guild = makeGuild();
	captureRequests(API + "/guilds/g1/welcome-screen", () => new Response(null, {status: 403}));
	const screen = {enabled: true, description: "edited", welcome_channels: []};

	expect(await guild.saveWelcomeEdits(screen, "saved", new Map())).toBe("saved");
	expect(screen.description).toBe("saved");

	captureRequests(API + "/guilds/g1/welcome-screen", () => new Response(null, {status: 204}));
	screen.description = "edited again";
	expect(await guild.saveWelcomeEdits(screen, "saved", new Map())).toBe("edited again");
	expect(screen.description).toBe("edited again");
});

/** Opens guild settings onto the onboarding section with the welcome-screen endpoint stubbed. */
function openOnboard(screen: unknown) {
	const bodies = captureRequests(API + "/guilds/g1/welcome-screen", () => Response.json(screen));
	captureRequests(API + "/guilds/g1/invites", () => Response.json([]));
	captureRequests(API + "/guilds/g1/widget", () =>
		Response.json({enabled: false, channel_id: null}),
	);
	captureRequests(API + "/guilds/g1/templates", () => Response.json([]));
	const guild = makeGuild({
		channels: [],
		properties: {name: "G", features: []},
		member: {hasPermission: (perm: string) => perm === "MANAGE_GUILD"},
	});
	guild.generateSettings();
	const rail = [...document.querySelectorAll("button")].find(
		(b) => b.textContent === I18n.onboarding.name(),
	);
	expect(rail).not.toBeUndefined();
	rail!.click();
	return {bodies, guild};
}

it("re-enabling a welcome screen prefills its description and omits welcome_channels from the PATCH", async () => {
	await I18n.done;
	const {bodies} = openOnboard({
		enabled: false,
		description: "hi",
		welcome_channels: [{channel_id: "c1", description: "d"}],
	});
	const enable = await vi.waitFor(() => {
		const b = [...document.querySelectorAll("button")].find(
			(el) => el.textContent === I18n.onboarding.enable(),
		);
		expect(b).not.toBeUndefined();
		return b!;
	});

	enable.click();
	const dialog = document.querySelector(".dialogModal")!;
	const input = dialog.querySelector("input")!;
	expect(input.value).toBe("hi");

	[...dialog.querySelectorAll("button")].find((b) => b.textContent === I18n.submit())!.click();
	const patch = await vi.waitFor(() => {
		const p = bodies.find((b) => b !== undefined);
		expect(p).toBeDefined();
		return p as Record<string, unknown>;
	});
	expect(patch).toEqual({enabled: true, description: "hi"});
	expect(patch).not.toHaveProperty("welcome_channels");
});

it("a welcome screen with no description still enables (the control)", async () => {
	await I18n.done;
	const {bodies} = openOnboard({enabled: false, welcome_channels: []});
	const enable = await vi.waitFor(() => {
		const b = [...document.querySelectorAll("button")].find(
			(el) => el.textContent === I18n.onboarding.enable(),
		);
		expect(b).not.toBeUndefined();
		return b!;
	});

	enable.click();
	const dialog = document.querySelector(".dialogModal")!;
	expect(dialog.querySelector("input")!.value).toBe("");

	[...dialog.querySelectorAll("button")].find((b) => b.textContent === I18n.submit())!.click();
	const patch = await vi.waitFor(() => {
		const p = bodies.find((b) => b !== undefined);
		expect(p).toBeDefined();
		return p as Record<string, unknown>;
	});
	expect(patch).toMatchObject({enabled: true, description: ""});
});

it("an enabled welcome screen with no welcome_channels renders its Disable button with no unhandled rejection", async () => {
	await I18n.done;
	const {guild} = openOnboard({enabled: true, description: "x"});
	await vi.waitFor(() => {
		const b = [...document.querySelectorAll("button")].find(
			(el) => el.textContent === I18n.onboarding.disable(),
		);
		expect(b).not.toBeUndefined();
	});
	expect(guild.welcomeScreen?.welcome_channels).toEqual([]);
});

it("a welcome screen answer that isn't an object still offers Enable, with no unhandled rejection", async () => {
	await I18n.done;
	const unhandled = vi.fn((e: PromiseRejectionEvent) => e.preventDefault());
	window.addEventListener("unhandledrejection", unhandled);
	onTestFinished(() => window.removeEventListener("unhandledrejection", unhandled));
	openOnboard(5);

	await vi.waitFor(() => {
		const b = [...document.querySelectorAll("button")].find(
			(el) => el.textContent === I18n.onboarding.enable(),
		);
		expect(b).not.toBeUndefined();
	});
	expect(unhandled).not.toHaveBeenCalled();
});

it("a second onboarding failure replaces the first note", async () => {
	await I18n.done;
	openOnboard({enabled: true, description: "", welcome_channels: []});
	const disable = await vi.waitFor(() => {
		const b = [...document.querySelectorAll("button")].find(
			(el) => el.textContent === I18n.onboarding.disable(),
		);
		expect(b).not.toBeUndefined();
		return b!;
	});
	const queue = [
		new Response(null, {status: 204}), // disable PATCH (reuses state locally, no GET)
		new Response(null, {status: 204}), // enable PATCH #1 (no body -> falls back to GET)
		Response.json({message: "first"}, {status: 500}),
		new Response(null, {status: 204}), // enable PATCH #2 (no body -> falls back to GET)
		Response.json({message: "second"}, {status: 500}),
	];
	captureRequests(API + "/guilds/g1/welcome-screen", () => queue.shift()!);

	const clickByText = (text: string, root: ParentNode = document) => {
		const b = [...root.querySelectorAll("button")].find((el) => el.textContent === text);
		expect(b, `button ${text} renders`).not.toBeUndefined();
		b!.click();
	};
	const submitEnable = () => {
		clickByText(I18n.onboarding.enable());
		const dialog = [...document.querySelectorAll(".dialogModal")].at(-1)!;
		clickByText(I18n.submit(), dialog);
	};

	disable.click();
	await vi.waitFor(() =>
		expect(
			[...document.querySelectorAll("button")].some(
				(el) => el.textContent === I18n.onboarding.enable(),
			),
		).toBe(true),
	);

	submitEnable();
	await vi.waitFor(() => expect(document.body.textContent).toContain(I18n.requestFailed("first")));

	submitEnable();
	await vi.waitFor(() => expect(document.body.textContent).toContain(I18n.requestFailed("second")));
	expect(document.body.textContent).not.toContain(I18n.requestFailed("first"));
});

/** A guild with top-level text channels `ids`, positioned in that order. */
function guildWithChannels(...ids: string[]) {
	const guild = makeGuild();
	const channels = ids.map((id, position) =>
		Object.assign(Object.create(Channel.prototype), {
			id,
			position,
			children: [],
			type: 0,
			owner: guild,
		}),
	);
	guild.channels = [...channels];
	guild.headchannels = [...channels];
	return {guild, channels};
}

it("an older drag's restore leaves the layout alone once a newer drag has started", () => {
	const {
		guild,
		channels: [c1],
	} = guildWithChannels("c1", "c2");
	const restoreFirst = guild.snapshotLayout();
	c1.position = 5;
	guild.snapshotLayout();

	restoreFirst();

	expect(c1.position).toBe(5);
});

it("a restore keeps a channel created since the snapshot and drops one deleted since", () => {
	const {
		guild,
		channels: [c1, c2],
	} = guildWithChannels("c1", "c2");
	const restore = guild.snapshotLayout();
	const c3 = Object.assign(Object.create(Channel.prototype), {
		id: "c3",
		position: 2,
		children: [],
		type: 0,
		owner: guild,
	});
	guild.channels = [c1, c3];
	guild.headchannels = [c3, c1];

	restore();

	expect(guild.headchannels).toEqual([c1, c3]);
	expect(guild.headchannels).not.toContain(c2);
});

it("a restore redraws the channel list when its guild is on screen", () => {
	const {
		guild,
		channels: [c1],
	} = guildWithChannels("c1");
	Object.assign(guild.owner, {lookingguild: guild});
	const channelsDiv = document.createElement("div");
	channelsDiv.id = "channels";
	channelsDiv.textContent = "stale";
	document.body.append(channelsDiv);
	c1.createguildHTML = () => {
		const d = document.createElement("div");
		d.textContent = c1.id;
		return d;
	};

	try {
		guild.snapshotLayout()();

		expect(channelsDiv.textContent).toBe("c1");
	} finally {
		channelsDiv.remove();
	}
});

/** A guild whose admin listing has two roles to ask member ids of (everyone grants nothing). */
function adminGuild() {
	const role = (id: string, grants: boolean) => ({
		id,
		permissions: {hasPermission: () => grants, getPermission: () => (grants ? 1 : 0)},
	});
	const resolvemember = vi.fn<(_id: string, _gid: string) => Promise<unknown>>(
		async () => undefined,
	);
	const guild = makeGuild({
		roleids: new Map([["g1", role("g1", false)]]),
		roles: [role("r1", true), role("r2", true)],
		properties: {owner_id: "owner"},
		owner: {info: {api: API}, lookingguild: null, resolvemember},
	});
	return {guild, resolvemember};
}

/** The admins dialog's text: what the user reads while, or after, the listing loads. */
const adminsText = () => document.body.textContent;

it("a refused member-counts GET in the admins menu says why instead of listing anyone", async () => {
	await I18n.done;
	captureRequests(API + "/guilds/g1/roles/member-counts/", () =>
		Response.json({message: "boom"}, {status: 500}),
	);
	const {guild} = adminGuild();

	await guild.findAdmin().catch(() => {});

	expect(adminsText()).toContain(I18n.requestFailed("boom"));
	expect(adminsText()).not.toContain(I18n.loading());
});

it("a member-counts GET that never arrived says the network failed in the admins menu", async () => {
	await I18n.done;
	captureRequests(API + "/guilds/g1/roles/member-counts/", () =>
		Promise.reject(new TypeError("offline")),
	);
	const {guild} = adminGuild();

	await guild.findAdmin().catch(() => {});

	expect(adminsText()).toContain(I18n.requestFailed("offline"));
	expect(adminsText()).not.toContain(I18n.loading());
});

it("a member-counts answer that isn't JSON says why in the admins menu", async () => {
	await I18n.done;
	captureRequests(API + "/guilds/g1/roles/member-counts/", () => new Response("<html>"));
	const {guild} = adminGuild();

	await guild.findAdmin().catch(() => {});

	// Not JSON, so refusalText gives the status.
	expect(adminsText()).toContain(I18n.requestFailed("HTTP 200"));
	expect(adminsText()).not.toContain(I18n.loading());
});

it("a member-counts 200 carrying an error message says that message in the admins menu", async () => {
	await I18n.done;
	captureRequests(API + "/guilds/g1/roles/member-counts/", () =>
		Response.json({message: "capped"}),
	);
	const {guild} = adminGuild();

	await guild.findAdmin().catch(() => {});

	expect(adminsText()).toContain(I18n.requestFailed("capped"));
	expect(adminsText()).not.toContain(I18n.loading());
});

it("one refused role member-ids GET says why instead of listing a partial set of admins", async () => {
	await I18n.done;
	captureRequests(API + "/guilds/g1/roles/member-counts/", () => Response.json({}));
	captureRequests(API + "/guilds/g1/roles/r1/member-ids", () => Response.json(["u1"]));
	captureRequests(API + "/guilds/g1/roles/r2/member-ids", () =>
		Response.json({message: "boom"}, {status: 500}),
	);
	const {guild, resolvemember} = adminGuild();

	await guild.findAdmin();

	await vi.waitFor(() => expect(adminsText()).toContain(I18n.requestFailed("boom")));
	expect(adminsText()).not.toContain(I18n.guild.adminMenu.finding());
	expect(resolvemember).not.toHaveBeenCalled();
});

it("a role member-ids GET that never arrived says the network failed in the admins menu", async () => {
	await I18n.done;
	captureRequests(API + "/guilds/g1/roles/member-counts/", () => Response.json({}));
	captureRequests(API + "/guilds/g1/roles/r1/member-ids", () => Response.json(["u1"]));
	captureRequests(API + "/guilds/g1/roles/r2/member-ids", () =>
		Promise.reject(new TypeError("offline")),
	);
	const {guild, resolvemember} = adminGuild();

	await guild.findAdmin();

	await vi.waitFor(() => expect(adminsText()).toContain(I18n.requestFailed("offline")));
	expect(resolvemember).not.toHaveBeenCalled();
});

it("a role member-ids answer that isn't an id list says why in the admins menu", async () => {
	await I18n.done;
	captureRequests(API + "/guilds/g1/roles/member-counts/", () => Response.json({}));
	captureRequests(API + "/guilds/g1/roles/r1/member-ids", () => Response.json(["u1"]));
	captureRequests(API + "/guilds/g1/roles/r2/member-ids", () => new Response("<html>"));
	const {guild, resolvemember} = adminGuild();

	await guild.findAdmin();

	// Not JSON, so refusalText gives the status.
	await vi.waitFor(() => expect(adminsText()).toContain(I18n.requestFailed("HTTP 200")));
	expect(resolvemember).not.toHaveBeenCalled();
});

it("a role member-ids 200 carrying an error message says that message in the admins menu", async () => {
	await I18n.done;
	captureRequests(API + "/guilds/g1/roles/member-counts/", () => Response.json({}));
	captureRequests(API + "/guilds/g1/roles/r1/member-ids", () => Response.json(["u1"]));
	captureRequests(API + "/guilds/g1/roles/r2/member-ids", () => Response.json({message: "capped"}));
	const {guild, resolvemember} = adminGuild();

	await guild.findAdmin();

	await vi.waitFor(() => expect(adminsText()).toContain(I18n.requestFailed("capped")));
	expect(resolvemember).not.toHaveBeenCalled();
});

it("accepted member-ids answers resolve each listed admin (the control)", async () => {
	await I18n.done;
	captureRequests(API + "/guilds/g1/roles/member-counts/", () => Response.json({}));
	captureRequests(API + "/guilds/g1/roles/r1/member-ids", () => Response.json(["u1"]));
	captureRequests(API + "/guilds/g1/roles/r2/member-ids", () => Response.json(["u2"]));
	const {guild, resolvemember} = adminGuild();

	await guild.findAdmin();

	await vi.waitFor(() => expect(resolvemember).toHaveBeenCalledTimes(3));
	expect(resolvemember.mock.calls.map((c) => (c as unknown[])[0]).sort()).toEqual([
		"owner",
		"u1",
		"u2",
	]);
});

it("one member Member.new refuses does not drop the remaining admins or leave Finding up", async () => {
	await I18n.done;
	vi.spyOn(console, "error").mockImplementation(() => {});
	const unhandled = vi.fn((e: PromiseRejectionEvent) => e.preventDefault());
	window.addEventListener("unhandledrejection", unhandled);
	onTestFinished(() => window.removeEventListener("unhandledrejection", unhandled));

	captureRequests(API + "/guilds/g1/roles/member-counts/", () => Response.json({}));
	captureRequests(API + "/guilds/g1/roles/r1/member-ids", () => Response.json(["u1"]));
	captureRequests(API + "/guilds/g1/roles/r2/member-ids", () => Response.json(["u2"]));

	const {guild, resolvemember} = adminGuild();
	const userMap = new Map<string, unknown>();
	const localuser = Object.assign(guild.owner, {
		user: {id: "me"},
		userMap,
		memberListUpdate: () => {},
	});
	guild.members = new Set();
	userMap.set("u1", {
		id: "u1",
		name: "Alice",
		members: new WeakMap(),
		localuser,
		buildpfp: () => document.createElement("div"),
		bind: () => {},
	});
	resolvemember.mockImplementation(async (id: string) => {
		if (id === "u1") return {id: "u1", roles: ["r1"]} as never;
		// Neither a user object nor a known user: real Member.new throws.
		if (id === "u2") return {id: "u2", roles: ["r2"]} as never;
		return undefined;
	});

	await guild.findAdmin();

	await vi.waitFor(() => expect(adminsText()).toContain("Alice"));
	expect(adminsText()).not.toContain(I18n.guild.adminMenu.finding());
	await drain();
	expect(unhandled).not.toHaveBeenCalled();
});

/** Shared searchMembers fixture: records sent nonces and builds an Alice user fixture with an empty userMap. */
function makeSearchHarness(getUser?: (id: string) => Promise<unknown>) {
	const searchMap = new Map<string, (e: unknown) => Promise<unknown>>();
	const sentNonces: string[] = [];
	const userMap = new Map<string, unknown>();
	const localuser: Record<string, unknown> = {
		info: {api: API},
		user: {id: "me"},
		lookingguild: null,
		ws: {
			send: (raw: string) => {
				sentNonces.push(JSON.parse(raw).d.nonce);
			},
		},
		searchMap,
		userMap,
		memberListUpdate: () => {},
		presences: new Map(),
	};
	if (getUser) localuser.getUser = getUser;
	const alice = {
		id: "u1",
		name: "Alice",
		members: new WeakMap(),
		localuser,
		userupdate: () => {},
	};
	const guild = makeGuild({
		owner: localuser,
		members: new Set(),
		roles: [],
	});
	return {guild, alice, searchMap, sentNonces, userMap};
}

it("searchMembers still resolves valid members when one entry in a chunk fails Member.new or getUser", async () => {
	vi.spyOn(console, "error").mockImplementation(() => {});
	const unhandled = vi.fn((e: PromiseRejectionEvent) => e.preventDefault());
	window.addEventListener("unhandledrejection", unhandled);
	onTestFinished(() => window.removeEventListener("unhandledrejection", unhandled));

	const getUser = vi.fn(async (id: string) => {
		if (id === "u1") {
			userMap.set("u1", alice);
			return alice;
		}
		throw new Error("user lookup failed");
	});
	const {guild, alice, searchMap, sentNonces, userMap} = makeSearchHarness(getUser);

	// Case 1: neither entry carries .user and neither is cached — getUser succeeds for u1 and rejects for u2.
	const p1 = guild.searchMembers(5, "a");
	const cb1 = searchMap.get(sentNonces[0])!;
	void cb1({
		chunk_index: 0,
		chunk_count: 1,
		nonce: sentNonces[0],
		members: [
			{id: "u1", roles: [], user: undefined},
			{id: "u2", roles: []},
		],
		presences: [],
	});
	const r1 = (await p1) as {id: string}[];
	expect(r1.map((m) => m.id)).toEqual(["u1"]);
	expect(getUser).toHaveBeenCalledWith("u1");
	expect(getUser).toHaveBeenCalledWith("u2");

	// Case 2: mixed chunk carrying a valid member with .user, an unbuildable member without .user,
	// and a nullish entry.
	userMap.clear();
	userMap.set("u1", alice);
	const p2 = guild.searchMembers(5, "b");
	const cb2 = searchMap.get(sentNonces[1])!;
	void cb2({
		chunk_index: 0,
		chunk_count: 1,
		nonce: sentNonces[1],
		members: [
			{id: "u1", roles: [], user: {id: "u1", username: "Alice", discriminator: "0001"}},
			{id: "u2", roles: []},
			null,
		],
		presences: [],
	});
	const r2 = (await p2) as {id: string}[];
	expect(r2.map((m) => m.id)).toEqual(["u1"]);
	await drain();
	expect(unhandled).not.toHaveBeenCalled();
});

it("searchMembers resolves a valid member after a leading null entry and [] for an all-null chunk", async () => {
	const {guild, alice, searchMap, sentNonces, userMap} = makeSearchHarness();
	userMap.set("u1", alice);

	const search = guild.searchMembers(5, "a");
	const cb = searchMap.get(sentNonces[0])!;
	await cb({
		chunk_index: 0,
		chunk_count: 1,
		nonce: sentNonces[0],
		members: [
			null,
			{id: "u1", roles: [], user: {id: "u1", username: "Alice", discriminator: "0001"}},
		],
		presences: [],
	});

	const result = (await search) as {id: string}[];
	expect(result.map((m) => m.id)).toEqual(["u1"]);

	// All-null chunk resolves cleanly to an empty list.
	const emptySearch = guild.searchMembers(5, "z");
	const cbEmpty = searchMap.get(sentNonces[1])!;
	await cbEmpty({
		chunk_index: 0,
		chunk_count: 1,
		nonce: sentNonces[1],
		members: [null],
		presences: [],
	});
	expect(await emptySearch).toEqual([]);
});
