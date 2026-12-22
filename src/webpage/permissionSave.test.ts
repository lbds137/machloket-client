import {afterEach, expect, it, vi} from "vitest";
import {captureRequests, drain} from "./test/setup";

// The app's modules import each other in cycles that evaluate correctly only in the entry's
// order (index.ts imports localuser first).
await import("./localuser");
const {Guild} = await import("./guild");
const {Channel} = await import("./channel");
const {Permissions} = await import("./permissions");
const {Dialog} = await import("./settings");
const {PermissionToggle, RoleList} = await import("./role");
const {MissingTarget} = await import("./overwriteTarget");
const {Contextmenu} = await import("./contextmenu");

const API = "http://perms.test/api/v9";

afterEach(() => {
	vi.restoreAllMocks();
	Contextmenu.declareMenu();
	document.querySelectorAll("dialog, .PopUp, .fixedsearch").forEach((e) => e.remove());
});

/** A guild holding role r1 (permissions 1, an icon) as the role editor saves it. */
function guildWithRole() {
	const role = {
		id: "r1",
		name: "Mods",
		icon: "iconhash",
		color: 0,
		permissions: new Permissions("1"),
	};
	const guild = Object.assign(Object.create(Guild.prototype), {
		id: "g1",
		headers: {},
		roleids: new Map([["r1", role]]),
		owner: {info: {api: API}},
	}) as InstanceType<typeof Guild>;
	return {guild, role};
}

it("a role's permissions save sends only the permissions", async () => {
	const sent = captureRequests(API + "/guilds/g1/roles/r1", () => Response.json({}));
	const {guild, role} = guildWithRole();

	await guild.updateRolePermissions("r1", new Permissions("8"));

	// Not the icon's hash (the server would take it for an upload) nor the other fields.
	expect(sent).toEqual([{permissions: "8"}]);
	expect(role.permissions.allow).toBe(8n);
});

it("a refused role permissions save says so and keeps the role as it was", async () => {
	captureRequests(API + "/guilds/g1/roles/r1", () => new Response(null, {status: 403}));
	const shown = vi.spyOn(Dialog.prototype, "show");
	const {guild, role} = guildWithRole();

	await guild.updateRolePermissions("r1", new Permissions("8"));

	expect(role.permissions.allow).toBe(1n);
	expect(shown).toHaveBeenCalled();
});

it("a refused channel overwrite save says so and keeps the overwrite as it was", async () => {
	captureRequests(API + "/channels/c1/permissions/r1", () => new Response(null, {status: 403}));
	const shown = vi.spyOn(Dialog.prototype, "show");
	const overwrite = new Permissions("1", "2");
	const channel = Object.assign(Object.create(Channel.prototype), {
		id: "c1",
		headers: {},
		permission_overwrites: new Map([["r1", overwrite]]),
		overwriteTypes: new Map([["r1", 0]]),
		owner: {info: {api: API}},
	}) as InstanceType<typeof Channel>;

	await channel.updateRolePermissions("r1", new Permissions("8", "4"));

	expect([overwrite.allow, overwrite.deny]).toEqual([1n, 2n]);
	expect(shown).toHaveBeenCalled();
});

it("a member's overwrite saves as a member's even when that user isn't loaded", async () => {
	const sent = captureRequests(API + "/channels/c1/permissions/u9");
	const channel = Object.assign(Object.create(Channel.prototype), {
		id: "c1",
		headers: {},
		permission_overwrites: new Map([["u9", new Permissions("0", "0")]]),
		// The server sent this overwrite as a member's (type 1); u9's user isn't loaded.
		overwriteTypes: new Map([["u9", 1]]),
		owner: {info: {api: API}, roleids: new Map()},
	}) as InstanceType<typeof Channel>;

	expect(await channel.updateRolePermissions("u9", new Permissions("1024", "0"))).toBe(true);

	expect(sent).toEqual([{allow: "1024", deny: "0", id: "u9", type: 1}]);
});

it("a new overwrite saves as a role's for a role and as a member's for anyone else", async () => {
	const toRole = captureRequests(API + "/channels/c1/permissions/r1");
	const toMember = captureRequests(API + "/channels/c1/permissions/u9");
	const channel = Object.assign(Object.create(Channel.prototype), {
		id: "c1",
		headers: {},
		permission_overwrites: new Map(),
		overwriteTypes: new Map(),
		owner: {info: {api: API}, roleids: new Map([["r1", {}]])},
	}) as InstanceType<typeof Channel>;

	await channel.updateRolePermissions("r1", new Permissions("0", "0"));
	await channel.updateRolePermissions("u9", new Permissions("0", "0"));

	expect(toRole).toMatchObject([{type: 0}]);
	expect(toMember).toMatchObject([{type: 1}]);
});

it("a channel the server sent keeps each overwrite's type for its saves", async () => {
	const toRole = captureRequests(API + "/channels/c1/permissions/r-gone");
	const toMember = captureRequests(API + "/channels/c1/permissions/u9");
	// What updateChannel reads. Neither id is a current role and u9's user isn't loaded, so only
	// the server's type tells them apart.
	const channel = Object.assign(Object.create(Channel.prototype), {
		id: "c1",
		headers: {},
		permission_overwrites: new Map(),
		permission_overwritesar: [],
		nameSpan: {deref: () => undefined},
		owner: {
			info: {api: API},
			roleids: new Map(),
			localuser: {channelids: new Map(), getUser: async () => undefined},
		},
		renderIcon: () => {},
		slowmode: () => {},
		fireEvents: () => {},
		croleUpdate: () => {},
	}) as InstanceType<typeof Channel>;

	channel.updateChannel({
		type: 0,
		name: "general",
		position: 0,
		permission_overwrites: [
			{id: "r-gone", type: 0, allow: "0", deny: "0"},
			{id: "u9", type: 1, allow: "0", deny: "0"},
		],
	} as never);
	await channel.updateRolePermissions("r-gone", new Permissions("1024", "0"));
	await channel.updateRolePermissions("u9", new Permissions("1024", "0"));

	expect(toRole).toMatchObject([{type: 0}]);
	expect(toMember).toMatchObject([{type: 1}]);
});

it("opening another role while a save is in flight doesn't give the saved role its bits", async () => {
	let answer!: () => void;
	captureRequests(
		API + "/guilds/g1/roles/r1",
		() => new Promise<Response>((res) => (answer = () => res(Response.json({})))),
	);
	const {guild, role} = guildWithRole();
	// The editor's one permissions object, reloaded when another role is opened.
	const editing = new Permissions("8");

	const saving = guild.updateRolePermissions("r1", editing);
	await vi.waitFor(() => expect(answer).toBeDefined());
	editing.allow = 64n;
	answer();
	await saving;

	expect(role.permissions.allow).toBe(8n);
});

/** A RoleList-shaped editor over one stored role pair, with a real toggle row attached. */
function editorOf(
	stored: InstanceType<typeof Permissions>,
	editing: InstanceType<typeof Permissions>,
) {
	const list = Object.assign(Object.create(RoleList.prototype), {
		curid: "r1",
		permission: editing,
		base: {allow: stored.allow, deny: stored.deny},
		kept: 0n,
		seen: {allow: 0n, deny: 0n},
		moved: 0n,
		pending: [],
		landing: [],
		permissions: [[{id: "r1", name: "Mods"}, stored]],
		onchange: () => undefined,
		options: {subOptions: undefined, haschanged: true, changed: () => {}},
		permToggles: [],
	}) as InstanceType<typeof RoleList>;
	const toggle = new PermissionToggle(
		{name: "VIEW_CHANNEL", readableName: "View channel", description: ""},
		editing,
		list.options,
	);
	list.permToggles.push(toggle);
	const button = toggle.generateHTML().querySelector("button")!;
	return {list, toggle, button};
}

it("a refused save puts the editor back on the stored bits", async () => {
	captureRequests(API + "/guilds/g1/roles/r1", () => new Response(null, {status: 403}));
	const {guild} = guildWithRole();
	const stored = new Permissions("1");
	const editing = new Permissions("1");
	const {list, button} = editorOf(stored, editing);
	list.onchange = guild.updateRolePermissions.bind(guild);

	button.click();
	expect(editing.getPermission("VIEW_CHANNEL")).toBe(1);

	await list.save();

	expect(editing.getPermission("VIEW_CHANNEL")).toBe(0);
	expect(editing.allow).toBe(1n);
	expect(button.classList.contains("active")).toBe(false);
	expect(list.options.haschanged).toBe(false);
});

it("an edit made while a refused save is in flight isn't reverted", async () => {
	let release!: (v: boolean) => void;
	const stored = new Permissions("1");
	const editing = new Permissions("1");
	const {list, button} = editorOf(stored, editing);
	list.onchange = () =>
		new Promise<boolean>((res) => {
			release = res;
		});

	button.click();
	const saving = list.save();
	// Newer than the refused save: the revert must not stomp it.
	editing.setPermission("SEND_MESSAGES", 1);
	release(false);
	await saving;

	expect(editing.getPermission("SEND_MESSAGES")).toBe(1);
	expect(editing.getPermission("VIEW_CHANNEL")).toBe(1);
	expect(list.options.haschanged).toBe(true);
});

it("a save whose role vanished is not a success", async () => {
	const {guild} = guildWithRole();
	// Nothing was sent: the caller must not record the editor's bits as accepted.
	expect(await guild.updateRolePermissions("missing", new Permissions("8"))).toBe(false);
});

it("opening another role while a save is in flight leaves that role's stored pair alone", async () => {
	let answer!: () => void;
	captureRequests(
		API + "/guilds/g1/roles/r1",
		() => new Promise<Response>((res) => (answer = () => res(Response.json({})))),
	);
	const {guild, role} = guildWithRole();
	const storedB = new Permissions("2");
	const editing = new Permissions("8");
	const list = Object.assign(Object.create(RoleList.prototype), {
		curid: "r1",
		permission: editing,
		base: {allow: 1n, deny: 0n},
		kept: 0n,
		seen: {allow: 0n, deny: 0n},
		moved: 0n,
		pending: [],
		landing: [],
		permissions: [
			[{id: "r1", name: "Mods"}, role.permissions],
			[{id: "r2", name: "Admins"}, storedB],
		],
		onchange: guild.updateRolePermissions.bind(guild),
		options: {subOptions: undefined, haschanged: true, changed: () => {}},
		permToggles: [],
	}) as InstanceType<typeof RoleList>;

	const saving = list.save();
	await vi.waitFor(() => expect(answer).toBeDefined());
	list.curid = "r2"; // the user opened role B while A's save was still in flight
	answer();
	await saving;

	// A's save belongs to A: B's stored pair must not take A's bits.
	expect([storedB.allow, storedB.deny]).toEqual([2n, 0n]);
	expect(role.permissions.allow).toBe(8n);
});

it("a refusal that lands after a role switch leaves the editor on the role now shown", async () => {
	let answer!: (r: Response) => void;
	captureRequests(
		API + "/guilds/g1/roles/r1",
		() => new Promise<Response>((res) => (answer = res)),
	);
	const {guild, role} = guildWithRole(); // A's stored pair
	// B stores what A's save is sending, so the untouched-editor check can't tell the switch.
	const storedB = new Permissions("8");
	const editing = new Permissions("8");
	const list = Object.assign(Object.create(RoleList.prototype), {
		curid: "r1",
		permission: editing,
		base: {allow: 1n, deny: 0n},
		kept: 0n,
		seen: {allow: 0n, deny: 0n},
		moved: 0n,
		pending: [],
		landing: [],
		permissions: [
			[{id: "r1", name: "Mods"}, role.permissions],
			[{id: "r2", name: "Admins"}, storedB],
		],
		onchange: guild.updateRolePermissions.bind(guild),
		options: {subOptions: undefined, haschanged: true, changed: () => {}},
		permToggles: [],
	}) as InstanceType<typeof RoleList>;

	const saving = list.save();
	await vi.waitFor(() => expect(answer).toBeDefined());
	list.curid = "r2"; // B opened mid-save; the editor re-classes to B's stored bits
	editing.allow = 8n;
	editing.deny = 0n;
	answer(new Response(null, {status: 403}));
	await saving;

	// The refusal belongs to A: nothing reverts onto the editor now showing B.
	expect(editing.allow).toBe(8n);
	expect(list.options.haschanged).toBe(true);
	expect(role.permissions.allow).toBe(1n);
});

it("a channel with no overwrites: a refused second save keeps the first save's bit", async () => {
	let n = 0;
	captureRequests(API + "/channels/c1/permissions/g1", () =>
		++n === 1 ? Response.json({}) : new Response(null, {status: 403}),
	);
	const channel = Object.assign(Object.create(Channel.prototype), {
		id: "c1",
		headers: {},
		permission_overwrites: new Map(), // no overwrites yet
		overwriteTypes: new Map(),
		// @everyone's role id is the guild's.
		owner: {info: {api: API}, roleids: new Map([["g1", {}]])},
	}) as InstanceType<typeof Channel>;
	// What channel.ts's settings build for an overwrite-less channel: @everyone with a fresh pair.
	const stored = new Permissions("0", "0");
	const editing = new Permissions("0", "0");
	const list = Object.assign(Object.create(RoleList.prototype), {
		curid: "g1",
		permission: editing,
		base: {allow: 0n, deny: 0n},
		kept: 0n,
		seen: {allow: 0n, deny: 0n},
		moved: 0n,
		pending: [],
		landing: [],
		permissions: [[{id: "g1", name: "@everyone"}, stored]],
		onchange: channel.updateRolePermissions.bind(channel),
		options: {subOptions: undefined, haschanged: true, changed: () => {}},
		permToggles: [],
	}) as InstanceType<typeof RoleList>;

	editing.setPermission("VIEW_CHANNEL", 1);
	await list.save(); // 200: the server now holds VIEW_CHANNEL allowed
	expect(n).toBe(1);

	editing.setPermission("SEND_MESSAGES", 1);
	await list.save(); // 403
	expect(n).toBe(2);

	// The server holds VIEW_CHANNEL; the editor should still show it after the refusal.
	expect(editing.getPermission("VIEW_CHANNEL")).toBe(1);
});

it("saving a new role overwrite records its type so a follow-up save after role deletion still sends type 0", async () => {
	const sent = captureRequests(API + "/channels/c1/permissions/r1");
	const roleids = new Map([["r1", {}]]);
	const channel = Object.assign(Object.create(Channel.prototype), {
		id: "c1",
		headers: {},
		permission_overwrites: new Map(),
		overwriteTypes: new Map(),
		owner: {info: {api: API}, roleids},
	}) as InstanceType<typeof Channel>;

	expect(await channel.updateRolePermissions("r1", new Permissions("1024", "0"))).toBe(true);
	// Role deleted before CHANNEL_UPDATE arrives; the recorded type must still win over the fallback.
	roleids.delete("r1");
	expect(await channel.updateRolePermissions("r1", new Permissions("2048", "0"))).toBe(true);

	expect(sent).toMatchObject([{type: 0}, {type: 0}]);
});

it("creating a role from the role list shows a refusal dialog on error and none on success", async () => {
	const shown = vi.spyOn(Dialog.prototype, "show");
	const list = Object.assign(Object.create(RoleList.prototype), {
		guild: {
			id: "g1",
			info: {api: API},
			headers: {},
			roles: [],
			roleids: new Map(),
			localuser: {userMap: new Map()},
		},
		channel: false,
		buttons: [],
		permissions: [],
		buttonMap: new Map(),
	}) as InstanceType<typeof RoleList>;

	const triggerCreate = (name: string) => {
		const table = list.buttonListGen(document.createElement("div"));
		table.querySelector<HTMLElement>(".addrole")!.click();
		const input = document.body.querySelector<HTMLInputElement>(".fixedsearch input")!;
		input.value = name;
		input.dispatchEvent(new Event("change"));
	};

	captureRequests(API + "/guilds/g1/roles", () => new Response(null, {status: 403}));
	triggerCreate("Mods");
	await vi.waitFor(() => expect(shown).toHaveBeenCalledOnce());

	shown.mockClear();
	const sent = captureRequests(API + "/guilds/g1/roles", () =>
		Response.json({id: "r2", name: "Mods"}),
	);
	triggerCreate("Mods");
	await vi.waitFor(() => expect(sent).toHaveLength(1));
	await drain();
	expect(shown).not.toHaveBeenCalled();
});

it("getOverwrites keeps every overwrite when one user lookup rejects, that one as missing", async () => {
	vi.spyOn(console, "error").mockImplementation(() => {});
	const role = {id: "r1", name: "Mods"};
	const alice = {id: "u1", name: "Alice"};
	const pRole = new Permissions("1", "0");
	const pGood = new Permissions("2", "0");
	const pBad = new Permissions("4", "0");
	const channel = Object.assign(Object.create(Channel.prototype), {
		permission_overwritesar: [
			["r1", pRole],
			["u1", pGood],
			["u-bad", pBad],
		],
		overwriteTypes: new Map([
			["r1", 0],
			["u1", 1],
			["u-bad", 1],
		]),
		owner: {
			roleids: new Map([["r1", role]]),
			localuser: {
				getUser: vi.fn(async (id: string) => {
					if (id === "u1") return alice;
					throw new Error("500");
				}),
			},
		},
	}) as InstanceType<typeof Channel>;

	const result = await channel.getOverwrites();

	expect(result).toEqual([
		[role, pRole],
		[alice, pGood],
		[new MissingTarget("u-bad", "member"), pBad],
	]);
});
