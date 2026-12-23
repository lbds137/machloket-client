import {expect, it} from "vitest";

// The app's modules import each other in cycles that evaluate correctly only in the entry's
// order (index.ts imports localuser first).
await import("./localuser");
const {User} = await import("./user");
const {Guild} = await import("./guild");
const {Member} = await import("./member");
const {Role} = await import("./role");
const {I18n} = await import("./i18n");
await I18n.done;

type Part = {
	text?: unknown;
	isVisible?: (self: unknown, arg: unknown) => boolean;
};

/** Whether the menu entry with this label shows. */
function shows(menu: unknown, label: string, self: unknown, arg?: unknown) {
	const part = (menu as {buttons: Part[]}).buttons.find(
		(b) => typeof b.text === "function" && (b.text as () => string)() === label,
	);
	return part!.isVisible!(self, arg);
}

/** A server whose own-member request failed, or answered with every permission. */
function makeGuild(loaded: boolean) {
	return Object.assign(Object.create(Guild.prototype), {
		id: "g1",
		owner: {user: {id: "me"}},
		properties: {owner_id: "someone"},
		member: loaded ? {id: "me", hasPermission: () => true, canActOn: () => true} : undefined,
	});
}

/** Another member of that server, timed out or not. */
function makeMember(guild: unknown, timedOut = false) {
	const member = Object.assign(Object.create(Member.prototype), {
		id: "u1",
		hasPermission: () => false,
		commuicationDisabledLeft: () => (timedOut ? 1000 : 0),
	});
	Object.defineProperty(member, "guild", {value: guild});
	return member;
}

// Label, and whether the entry is for a member who is timed out.
const moderation: [string, boolean][] = [
	[I18n.user.editNick(), false],
	[I18n.user.timeout(), false],
	[I18n.user.unTimeout(), true],
	[I18n.user.kick(), false],
	[I18n.user.ban(), false],
	[I18n.user.addRole(), false],
	[I18n.user.removeRole(), false],
];

it.each(moderation)("%s needs your own membership to be loaded", (label, timedOut) => {
	const user = {id: "u1", localuser: {user: {id: "me"}}};
	const entry = (loaded: boolean) =>
		shows(User.contextmenu, label, user, makeMember(makeGuild(loaded), timedOut));

	expect(entry(true), "with it").toBe(true);
	expect(entry(false), "without it").toBe(false);
});

it.each([
	I18n.user.editServerProfile(),
	I18n.guild.settings(),
	I18n.channel.createChannel(),
	I18n.channel.createCatagory(),
])("the server menu's %s needs your own membership to be loaded", (label) => {
	expect(shows(Guild.contextmenu, label, makeGuild(true)), "with it").toBe(true);
	expect(shows(Guild.contextmenu, label, makeGuild(false)), "without it").toBe(false);
});

it("a server can still be left while your own membership is missing", () => {
	const guild = makeGuild(false);

	expect(shows(Guild.contextmenu, I18n.guild.leave(), guild)).toBe(true);
	expect(shows(Guild.contextmenu, I18n.guild.delete(), guild)).toBe(false);
});

it("no role can be managed while your own membership is missing", () => {
	const role = Object.assign(Object.create(Role.prototype), {id: "r1", position: 1});
	Object.defineProperty(role, "guild", {value: makeGuild(false)});

	expect(role.canManage()).toBe(false);
});

it("the owner is offered Delete, not Leave, with or without their own membership", () => {
	for (const loaded of [true, false]) {
		const guild = makeGuild(loaded);
		guild.properties.owner_id = "me";

		expect(shows(Guild.contextmenu, I18n.guild.leave(), guild)).toBe(false);
		expect(shows(Guild.contextmenu, I18n.guild.delete(), guild)).toBe(true);
	}
});
