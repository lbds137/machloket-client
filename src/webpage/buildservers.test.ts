import {afterEach, expect, it, vi} from "vitest";
import {captureRequests} from "./test/setup";

// The app's modules import each other in cycles that evaluate correctly only in the entry's
// order (index.ts imports localuser first).
const {Localuser} = await import("./localuser");
const {Guild} = await import("./guild");
const {Direct} = await import("./direct");
const {Dialog} = await import("./settings");
const {I18n} = await import("./i18n");

const API = "http://buildservers.test/api/v9";

afterEach(() => {
	vi.restoreAllMocks();
	for (const el of document.querySelectorAll(".background")) {
		for (const a of el.getAnimations()) a.finish();
		el.remove();
	}
	document.body.replaceChildren();
	window.dispatchEvent(
		new KeyboardEvent("keydown", {key: "Escape", bubbles: true, cancelable: true}),
	);
});

/** A session holding the DMs and one guild, and the empty pillar it builds into. */
function session() {
	const servers = document.createElement("div");
	servers.id = "servers";
	document.body.append(servers);

	const direct = Object.assign(Object.create(Direct.prototype), {id: "@me"});
	vi.spyOn(direct, "unreaddms").mockImplementation(() => {});
	const guild = Object.assign(Object.create(Guild.prototype), {id: "g1"});
	const user = Object.assign(Object.create(Localuser.prototype), {
		info: {api: API, cdn: API},
		headers: {},
		guilds: [direct, guild],
		guildids: new Map<string, unknown>([
			["@me", direct],
			["g1", guild],
		]),
		guildFolders: [],
		acceptedFolders: [],
		guildOrder: [guild],
	}) as InstanceType<typeof Localuser>;
	vi.spyOn(user, "unreads").mockImplementation(() => {});
	vi.spyOn(user, "makeGuildIcon").mockImplementation((forGuild) => {
		const icon = document.createElement("div");
		icon.classList.add("testGuildIcon");
		forGuild.html = icon;
		return icon as never;
	});
	return {user, servers, direct, guild};
}

function pillarCounts(servers: HTMLElement) {
	return {
		home: servers.querySelectorAll(".svg-home").length,
		dms: servers.querySelectorAll("#sentdms").length,
		guilds: servers.querySelectorAll(".testGuildIcon").length,
		separators: servers.querySelectorAll("#bottomseparator").length,
	};
}

const ONE_PILLAR = {home: 1, dms: 1, guilds: 1, separators: 1};

// A session-less reconnect identifies and runs init() again without unload() having emptied
// the pillar: op 9 drops the session, and the close that follows takes the quick retry.
it("building the pillar a second time replaces the first one", () => {
	const {user, servers} = session();

	user.buildservers();
	expect(pillarCounts(servers)).toEqual(ONE_PILLAR);

	user.buildservers();
	expect(pillarCounts(servers), "the rebuild leaves one of everything").toEqual(ONE_PILLAR);
});

// A guild opened before the rebuild stays open after it, and loadGuild won't mark it again:
// it returns early for the guild already being looked at.
it.each(["a guild", "the DMs"])("the rebuild keeps %s marked as open", (open) => {
	const {user, direct, guild} = session();
	const looking = open === "the DMs" ? direct : guild;
	user.buildservers();
	const before = looking.html;
	user.lookingguild = looking;

	user.buildservers();

	expect(looking.html, "the rebuild draws a new element").not.toBe(before);
	expect(looking.html.classList.contains("serveropen")).toBe(true);
});

it("a refused reorder rebuilds into one pillar, with the open guild still marked", async () => {
	await I18n.done;
	const {user, servers, guild} = session();
	vi.spyOn(Dialog.prototype, "show").mockImplementation(() => document.createElement("div"));
	captureRequests(API + "/users/@me/settings", () => new Response(null, {status: 403}));
	user.buildservers();
	user.lookingguild = guild;

	await user.saveGuildOrder();

	expect(pillarCounts(servers)).toEqual(ONE_PILLAR);
	expect(guild.html.classList.contains("serveropen")).toBe(true);
});

/** Mounts two draggable guild icons and invokes the drop listener directly so tests can await its promise. */
function dropGuildOntoGuild() {
	const servers = document.createElement("div");
	servers.id = "servers";
	document.body.append(servers);

	const g1 = Object.assign(Object.create(Guild.prototype), {id: "g1"}) as InstanceType<
		typeof Guild
	>;
	const g2 = Object.assign(Object.create(Guild.prototype), {id: "g2"}) as InstanceType<
		typeof Guild
	>;
	const elm1 = document.createElement("div");
	const elm2 = document.createElement("div");
	servers.append(elm1, elm2);
	vi.spyOn(elm2, "getBoundingClientRect").mockReturnValue(new DOMRect(0, 0, 48, 48));

	const user = Object.assign(Object.create(Localuser.prototype), {
		info: {api: API, cdn: API},
		headers: {},
		guilds: [g1, g2],
		guildids: new Map<string, unknown>([
			["g1", g1],
			["g2", g2],
		]),
		guildFolders: [],
		acceptedFolders: [],
		guildOrder: [g1, g2],
		dragMap: new WeakMap(),
	}) as InstanceType<typeof Localuser>;
	const save = vi.spyOn(user, "saveGuildOrder").mockResolvedValue();
	const makeFolder = vi
		.spyOn(user, "makeFolder")
		.mockImplementation(() => document.createElement("div"));

	const addSpy = vi.spyOn(elm2, "addEventListener");
	user.makeGuildDragable(elm1, g1);
	user.makeGuildDragable(elm2, g2);
	const dropEntry = addSpy.mock.calls.find(([type]) => type === "drop");
	const onDrop = dropEntry![1] as unknown as (event: DragEvent) => Promise<void>;

	user.dragged = elm1;
	const event = new DragEvent("drop", {clientY: 24, bubbles: true, cancelable: true});
	const done = onDrop(event);
	return {user, g1, g2, save, makeFolder, done};
}

it.each([
	[
		"Escape",
		(bg: HTMLElement) =>
			bg.dispatchEvent(
				new KeyboardEvent("keydown", {key: "Escape", bubbles: true, cancelable: true}),
			),
	],
	["a backdrop click", (bg: HTMLElement) => bg.click()],
])(
	"dismissing the folder-create dialog with %s settles the drop handler without saving",
	async (_, dismiss) => {
		await I18n.done;
		const {user, g1, g2, save, makeFolder, done} = dropGuildOntoGuild();
		const bg = document.querySelector<HTMLElement>(".background:not(.removeElm, .bgRemove)")!;
		expect(bg).not.toBeNull();

		dismiss(bg);

		const outcome = await Promise.race([
			done.then(() => "settled"),
			new Promise<string>((r) => setTimeout(() => r("pending"), 100)),
		]);
		expect(outcome).toBe("settled");
		expect(save).not.toHaveBeenCalled();
		expect(makeFolder).not.toHaveBeenCalled();
		expect(user.guildOrder).toEqual([g1, g2]);
	},
);

it("submitting the folder-create dialog creates the folder, settles the drop handler, and saves", async () => {
	await I18n.done;
	const {user, g1, g2, save, makeFolder, done} = dropGuildOntoGuild();
	const bg = document.querySelector<HTMLElement>(".background:not(.removeElm, .bgRemove)")!;
	const submit = [
		...bg.querySelectorAll<HTMLButtonElement | HTMLInputElement>("button, input"),
	].find((el) => (el.value || el.textContent) === I18n.submit())!;

	submit.click();

	const outcome = await Promise.race([
		done.then(() => "settled"),
		new Promise<string>((r) => setTimeout(() => r("pending"), 100)),
	]);
	expect(outcome).toBe("settled");
	expect(makeFolder).toHaveBeenCalledOnce();
	expect(save).toHaveBeenCalledOnce();
	expect(user.guildOrder).toHaveLength(1);
	expect(user.guildOrder[0]).toMatchObject({guilds: [g2, g1]});
});

it("double-clicking submit or clicking submit after dismissal does not create duplicate folders", async () => {
	await I18n.done;
	const first = dropGuildOntoGuild();
	const bg1 = document.querySelector<HTMLElement>(".background:not(.removeElm, .bgRemove)")!;
	const submit1 = [
		...bg1.querySelectorAll<HTMLButtonElement | HTMLInputElement>("button, input"),
	].find((el) => (el.value || el.textContent) === I18n.submit())!;

	submit1.click();
	submit1.click();
	await first.done;
	expect(first.makeFolder).toHaveBeenCalledOnce();
	expect(first.save).toHaveBeenCalledOnce();

	const second = dropGuildOntoGuild();
	const bg2 = document.querySelector<HTMLElement>(".background:not(.removeElm, .bgRemove)")!;
	const submit2 = [
		...bg2.querySelectorAll<HTMLButtonElement | HTMLInputElement>("button, input"),
	].find((el) => (el.value || el.textContent) === I18n.submit())!;
	bg2.click();
	submit2.click();
	await second.done;
	expect(second.makeFolder).not.toHaveBeenCalled();
	expect(second.save).not.toHaveBeenCalled();
	expect(second.user.guildOrder).toEqual([second.g1, second.g2]);
});
