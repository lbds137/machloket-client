import {expect, it} from "vitest";

// The app's modules import each other in cycles that evaluate correctly only in the entry's
// order (index.ts imports localuser first).
await import("./localuser");
const {Discovery} = await import("./discovery");
const {Guild} = await import("./guild");
const {Message} = await import("./message");
const {User} = await import("./user");
const {DeveloperSettings} = await import("./utils/storage/devSettings");
const {I18n} = await import("./i18n");
await I18n.done;

type Entry = {text: string | (() => string); isVisible(target: unknown, arg?: unknown): boolean};

const ME = "100";
const THEM = "300";
const localuser = {
	user: {id: ME},
	guildids: new Map([
		["mine", {properties: {owner_id: ME}}],
		["joined", {properties: {owner_id: THEM}}],
	]),
};

function entry(menu: unknown, label: string): Entry {
	const found = (menu as {buttons: Entry[]}).buttons.find(
		(b) => (typeof b.text === "function" ? b.text() : b.text) === label,
	);
	if (!found) throw new Error(`no "${label}" row`);
	return found;
}

const user = (id: string, bot = false) =>
	Object.assign(Object.create(User.prototype), {id, bot, owner: localuser});
const message = (authorId: string) =>
	Object.assign(Object.create(Message.prototype), {
		flags: 0,
		author: {id: authorId},
		owner: {localuser},
	});
const guild = (ownerId: string) =>
	Object.assign(Object.create(Guild.prototype), {
		properties: {owner_id: ownerId},
		owner: localuser,
	});

// Nobody has to turn anything on to report: these run with the settings a new user has.
it("Report is offered on another person's message, not on yours", () => {
	const report = entry(Message.contextmenu, I18n.message.report());
	expect(report.isVisible(message(THEM))).toBe(true);
	expect(report.isVisible(message(ME))).toBe(false);
});

it("Report is offered on another user, not on you", () => {
	const report = entry(User.contextmenu, I18n.user.report());
	expect(report.isVisible(user(THEM))).toBe(true);
	expect(report.isVisible(user(ME))).toBe(false);
});

it("Report application is offered on a bot, not on a person or on yourself", () => {
	const report = entry(User.contextmenu, I18n.user.reportApp());
	expect(report.isVisible(user(THEM, true))).toBe(true);
	expect(report.isVisible(user(THEM))).toBe(false);
	expect(report.isVisible(user(ME, true))).toBe(false);
});

it("Report is offered on a server you don't own, not on yours", () => {
	const report = entry(Guild.contextmenu, I18n.guild.report());
	expect(report.isVisible(guild(THEM))).toBe(true);
	expect(report.isVisible(guild(ME))).toBe(false);
});

it("Report is offered on a discovery entry unless it's your own server", () => {
	const report = entry(new Discovery({localuser} as never).context, I18n.guild.report());
	expect(report.isVisible("stranger")).toBe(true);
	expect(report.isVisible("joined")).toBe(true);
	expect(report.isVisible("mine")).toBe(false);
});

it("there is no developer setting for reports", () => {
	expect(new DeveloperSettings()).not.toHaveProperty("reportSystem");
});
