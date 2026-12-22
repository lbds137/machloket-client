import {afterEach, beforeAll, expect, it, vi} from "vitest";
import {captureRequests} from "./test/setup";

// The app's modules import each other in cycles that evaluate correctly only in the entry's
// order (index.ts imports localuser first).
await import("./localuser");
const {Guild} = await import("./guild");
const {Channel} = await import("./channel");
const {Permissions} = await import("./permissions");
const {Role, RoleList} = await import("./role");
const {User} = await import("./user");
const {I18n} = await import("./i18n");
const {isolate} = await import("./utils/bidi");
const {Contextmenu} = await import("./contextmenu");

const API = "http://missing-overwrite.test/api/v9";

beforeAll(() => I18n.done);
afterEach(() => {
	vi.restoreAllMocks();
	document.querySelectorAll(".Buttons").forEach((e) => e.remove());
});

/** An overwrite in a channel's list: its id, and the type the server gives it (0 role, 1 member). */
type Entry = [id: string, type?: 0 | 1 | 2];

const named = (unknown: string, id: string) => `${unknown} (${isolate(id)})`;

const userNamed = (id: string) =>
	Object.assign(Object.create(User.prototype), {id, username: id, webhook: true}) as InstanceType<
		typeof User
	>;

/** A channel of a guild whose one role is r1, with `entries` as its overwrites. A looked-up id is
 * answered by `getUser`; by default as User.resolve answers an unknown one, with a stand-in whose
 * id is "0". */
function makeChannel(entries: Entry[], getUser = vi.fn(async (_: string) => userNamed("0"))) {
	const guild = Object.assign(Object.create(Guild.prototype), {
		id: "g1",
		headers: {},
		roles: [],
		roleids: new Map(),
		owner: {info: {api: API}, channelids: new Map(), userMap: new Map(), getUser},
	}) as InstanceType<typeof Guild>;
	const role = Object.assign(Object.create(Role.prototype), {
		id: "r1",
		name: "Mods",
		position: 1,
		color: 0,
		permissions: new Permissions("0"),
		owner: guild,
	}) as InstanceType<typeof Role>;
	guild.roles.push(role);
	guild.roleids.set("r1", role);
	const channel = Object.assign(Object.create(Channel.prototype), {
		id: "c1",
		headers: {},
		permission_overwrites: new Map(),
		permission_overwritesar: [],
		overwriteTypes: new Map(),
		nameSpan: {deref: () => undefined},
		owner: guild,
		renderIcon: () => {},
		slowmode: () => {},
		refreshComposerLock: () => {},
		fireEvents: () => {},
		croleUpdate: () => {},
		hasPermission: () => true,
	}) as InstanceType<typeof Channel>;
	const update = (next: Entry[]) =>
		channel.updateChannel({
			type: 0,
			name: "general",
			position: 0,
			permission_overwrites: next.map(([id, type]) => ({id, type, allow: "1024", deny: "0"})),
		} as never);
	update(entries);
	getUser.mockClear();
	return {channel, guild, update, getUser};
}

/** The channel's permission list, on the page. */
async function openList(entries: Entry[], getUser?: Parameters<typeof makeChannel>[1]) {
	const made = makeChannel(entries, getUser);
	const {channel, guild} = made;
	const list = new RoleList(
		await channel.getOverwrites(),
		guild,
		channel.updateRolePermissions.bind(channel),
		channel,
	);
	const html = list.generateHTML();
	document.body.append(html);
	made.getUser.mockClear();
	return {
		...made,
		list,
		rows: () =>
			[...html.querySelectorAll<HTMLButtonElement>(".settingbuttons button")].map((b) => ({
				text: b.textContent,
				open: () => b.click(),
				current: b.getAttribute("aria-current") === "true" && b.classList.contains("activeSetting"),
				/** The items its right-click menu offers. */
				menu: async () => {
					b.dispatchEvent(new MouseEvent("contextmenu", {bubbles: true, cancelable: true}));
					await Promise.resolve();
					const menu = Contextmenu.currentmenu;
					Contextmenu.currentmenu = "";
					if (!menu) return [];
					menu.remove();
					return [...menu.querySelectorAll("button")].map((e) => e.textContent);
				},
			})),
		area: html.querySelector<HTMLElement>(".settingsHTMLArea")!,
	};
}

it("a deleted role's overwrite keeps its own id and isn't looked up as a user", async () => {
	const {channel, getUser} = makeChannel([
		["r-gone", 0],
		["r1", 0],
	]);

	const listed = await channel.getOverwrites();

	expect(listed.map(([target]) => target.id)).toEqual(["r-gone", "r1"]);
	expect(getUser).not.toHaveBeenCalled();
});

it("a member nobody can find keeps the overwrite's id, not the stand-in user's", async () => {
	const {channel} = makeChannel([
		["u-gone", 1],
		["u-gone-too", 1],
	]);

	const listed = await channel.getOverwrites();

	expect(listed.map(([target]) => target.id)).toEqual(["u-gone", "u-gone-too"]);
});

it("each missing target gets a row naming its id", async () => {
	const {rows} = await openList([
		["r-gone", 0],
		["u-gone", 1],
		["r1", 0],
	]);

	expect(rows().map((r) => r.text)).toEqual([
		named(I18n.guild.unknownRole(), "r-gone"),
		named(I18n.userping.unknown(), "u-gone"),
		"Mods",
	]);
});

it("a missing role's page has no switches, and its Remove deletes that overwrite", async () => {
	const deleted = captureRequests(
		API + "/channels/c1/permissions/r-gone",
		() => new Response(null, {status: 204}),
	);
	const {rows, area, update} = await openList([
		["r1", 0],
		["r-gone", 0],
	]);
	expect(area.querySelectorAll(".permRow").length).toBeGreaterThan(0);

	rows()
		.find((r) => r.text?.includes("r-gone"))!
		.open();

	expect(area.querySelectorAll(".permRow")).toHaveLength(0);
	expect(area.textContent).toContain(I18n.role.missingRole());
	const remove = [...area.querySelectorAll("button")].find(
		(b) => b.textContent === I18n.role.remove(),
	)!;
	remove.click();
	await vi.waitFor(() => expect(deleted).toHaveLength(1));

	// The server's answer takes the row away; the page moves to one that still exists.
	update([["r1", 0]]);
	expect(rows().map((r) => r.text)).toEqual(["Mods"]);
	expect(area.querySelectorAll(".permRow").length).toBeGreaterThan(0);
});

it("removing the only overwrite leaves an empty page, not the removed one's", async () => {
	const {rows, area, update} = await openList([["r-gone", 0]]);
	expect(area.textContent).toContain(I18n.role.missingRole());

	update([]);

	expect(rows()).toHaveLength(0);
	expect(area.childElementCount).toBe(0);
});

it("a member's overwrite removed elsewhere leaves the open list, without a lookup", async () => {
	const {rows, update, getUser} = await openList([
		["r1", 0],
		["u-gone", 1],
	]);
	expect(rows()).toHaveLength(2);

	update([["r1", 0]]);

	expect(rows().map((r) => r.text)).toEqual(["Mods"]);
	expect(getUser).not.toHaveBeenCalled();
});

it("an overwrite added and removed before its member is found leaves no row", async () => {
	let found!: (user: InstanceType<typeof User>) => void;
	const lookup = vi.fn(
		() => new Promise<InstanceType<typeof User>>((res) => (found = res)),
	) as unknown as Parameters<typeof makeChannel>[1];
	const {rows, update} = await openList([["r1", 0]], lookup);

	update([
		["r1", 0],
		["u1", 1],
	]);
	update([["r1", 0]]);
	found(userNamed("u1"));
	await new Promise((res) => setTimeout(res));

	expect(rows().map((r) => r.text)).toEqual(["Mods"]);
});

it("an added overwrite whose member can't be looked up still gets its row", async () => {
	vi.spyOn(console, "error").mockImplementation(() => {});
	const failing = vi.fn(async (): Promise<InstanceType<typeof User>> => {
		throw new Error("HTTP 500");
	}) as unknown as Parameters<typeof makeChannel>[1];
	const {rows, update} = await openList([["r1", 0]], failing);

	update([
		["r1", 0],
		["u-bad", 1],
	]);

	await vi.waitFor(() => expect(rows()).toHaveLength(2));
	expect(rows().map((r) => r.text)).toContain(named(I18n.userping.unknown(), "u-bad"));
});

it("a missing member's page says they couldn't be loaded, and removes their overwrite", async () => {
	const deleted = captureRequests(
		API + "/channels/c1/permissions/u-gone",
		() => new Response(null, {status: 204}),
	);
	const {area} = await openList([["u-gone", 1]]);

	expect(area.querySelectorAll(".permRow")).toHaveLength(0);
	expect(area.textContent).toContain(I18n.role.missingMember());
	[...area.querySelectorAll("button")].find((b) => b.textContent === I18n.user.remove())!.click();
	await vi.waitFor(() => expect(deleted).toHaveLength(1));
});

it("one update removing several overwrites opens one that is left", async () => {
	const {area, list, rows, update} = await openList([
		["r-gone", 0],
		["u-gone", 1],
		["r1", 0],
	]);

	update([["r1", 0]]);

	expect(rows().map((r) => r.text)).toEqual(["Mods"]);
	expect(list.curid).toBe("r1");
	expect(area.querySelectorAll(".permRow").length).toBeGreaterThan(0);
});

it("one update removing the open entry and the role after it opens neither", async () => {
	const {list, guild, update} = await openList([["r-gone", 0]]);
	const everyone = Object.assign(Object.create(Role.prototype), {
		id: "g1",
		name: "@everyone",
		position: 0,
		color: 0,
		permissions: new Permissions("0"),
		owner: guild,
	}) as InstanceType<typeof Role>;
	guild.roles.push(everyone);
	guild.roleids.set("g1", everyone);
	update([
		["r-gone", 0],
		["r1", 0],
		["g1", 0],
	]);
	expect(list.curid).toBe("r-gone");

	update([["g1", 0]]);

	expect(list.curid).toBe("g1");
});

it("a role deleted while the list is open keeps a row to remove its overwrite from", async () => {
	const {rows, area, guild, list, update} = await openList([["r1", 0]]);
	Object.assign(guild, {redrawForRoles: () => {}});
	expect(area.querySelectorAll(".permRow").length).toBeGreaterThan(0);

	guild.deleteRole("r1");

	expect(rows().map((r) => r.text)).toEqual([named(I18n.guild.unknownRole(), "r1")]);
	expect(area.querySelectorAll(".permRow")).toHaveLength(0);
	expect(area.textContent).toContain(I18n.role.missingRole());

	update([]);
	expect(rows()).toHaveLength(0);
	expect(list.curid).toBeUndefined();
});

it("a deleted role whose overwrite went with it leaves the list", async () => {
	const {rows, guild, update} = await openList([
		["r1", 0],
		["r-gone", 0],
	]);
	Object.assign(guild, {redrawForRoles: () => {}});
	update([["r-gone", 0]]);

	guild.deleteRole("r1");

	expect(rows().map((r) => r.text)).toEqual([named(I18n.guild.unknownRole(), "r-gone")]);
});

it("overwrites that come and go during the first lookups are listed as they are now", async () => {
	let found!: () => void;
	const lookup = vi.fn(
		(id: string) =>
			new Promise<InstanceType<typeof User>>((res) => {
				if (id === "u1") found = () => res(userNamed(id));
				else res(userNamed(id));
			}),
	);
	const {channel, update} = makeChannel(
		[
			["r1", 0],
			["u1", 1],
		],
		lookup,
	);

	const listing = channel.getOverwrites();
	update([
		["r1", 0],
		["u2", 1],
	]);
	found();
	const listed = await listing;

	expect(listed.map(([target]) => target.id)).toEqual(["r1", "u2"]);
	expect(listed[0][1]).toBe(channel.permission_overwrites.get("r1"));
});

it.each([undefined, 2] as const)(
	"an entry of type %s that nobody is found for isn't called a role or a user",
	async (type) => {
		const {rows, area} = await openList([["x1", type]]);

		expect(rows().map((r) => r.text)).toEqual([named(I18n.role.unknownTarget(), "x1")]);
		expect(area.textContent).toContain(I18n.role.missingTarget());
		expect([...area.querySelectorAll("button")].map((b) => b.textContent)).toContain(I18n.remove());
		expect(await rows()[0].menu()).toEqual([I18n.remove(), I18n.role.copyUnknownId()]);
	},
);

it("without Manage Roles, every row's menu copies its ID and none removes it", async () => {
	const {rows, channel} = await openList(
		[
			["r1", 0],
			["u1", 1],
			["u-gone", 1],
		],
		vi.fn(async (id: string) => userNamed(id === "u1" ? id : "0")),
	);
	expect(rows()).toHaveLength(3);
	const menus = async () => {
		const all = [];
		for (const row of rows()) all.push(await row.menu());
		return all;
	};
	expect(await menus()).toEqual([
		[I18n.role.remove(), I18n.role.copyId()],
		[I18n.user.remove(), I18n.user.copyId()],
		[I18n.user.remove(), I18n.user.copyId()],
	]);

	channel.hasPermission = () => false;

	expect(await menus()).toEqual([[I18n.role.copyId()], [I18n.user.copyId()], [I18n.user.copyId()]]);
});

it("the open row is marked, also after the list redraws, and only that one", async () => {
	const {rows, update} = await openList([
		["r-gone", 0],
		["u-gone", 1],
		["r1", 0],
	]);
	const current = () => rows().map((r) => r.current);
	expect(current()).toEqual([true, false, false]);

	rows()[2].open();
	expect(current()).toEqual([false, false, true]);

	update([
		["u-gone", 1],
		["r1", 0],
	]);
	expect(current()).toEqual([false, true]);
});

it("a role deleted during the first lookups is listed as missing", async () => {
	let found!: () => void;
	const lookup = vi.fn(
		(id: string) =>
			new Promise<InstanceType<typeof User>>((res) => (found = () => res(userNamed(id)))),
	);
	const {channel, guild} = makeChannel(
		[
			["r1", 0],
			["u1", 1],
		],
		lookup,
	);

	const listing = channel.getOverwrites();
	guild.roleids.delete("r1");
	found();
	const listed = await listing;

	expect(listed.map(([target]) => target.name)).toEqual([
		named(I18n.guild.unknownRole(), "r1"),
		"u1",
	]);
});

it("without Manage Roles, a missing target's page has no Remove", async () => {
	const {rows, area, channel} = await openList([["r-gone", 0]]);
	const buttons = () => [...area.querySelectorAll("button")].map((b) => b.textContent);
	expect(buttons()).toEqual([I18n.role.remove()]);

	channel.hasPermission = () => false;
	rows()[0].open();

	expect(area.textContent).toContain(I18n.role.missingRole());
	expect(buttons()).toEqual([]);
});
