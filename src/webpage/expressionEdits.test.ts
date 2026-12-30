import {afterEach, describe, expect, it, vi} from "vitest";
import {captureRequests, drain} from "./test/setup";

// The app's modules import each other in cycles that evaluate correctly only in the entry's
// order (index.ts imports localuser first).
const {Localuser} = await import("./localuser");
const {Guild} = await import("./guild");
const {Sticker} = await import("./sticker");
const {I18n} = await import("./i18n");
const {isolate} = await import("./utils/bidi");
await I18n.done;

const API = "http://expressions.test/api/v9";

afterEach(() => document.body.replaceChildren());

const emoji = (id: string, name: string) => ({id, name, animated: false}) as never;

/** Opens the settings page called `title`. */
const goTo = (title: string) =>
	[...document.querySelectorAll<HTMLElement>(".SettingsButton")]
		.find((b) => b.textContent === title)!
		.click();

/** The server's settings, open on the emoji or sticker page, with two of each. */
async function open(page: "emoji" | "sticker") {
	captureRequests(API + "/guilds/g1/invites", () => Response.json([]));
	const lu = Object.assign(Object.create(Localuser.prototype), {
		info: {api: API, cdn: location.origin},
		headers: {},
		userinfo: {localuserStore: {guilds: {}}},
		guilds: [],
		guildids: new Map(),
	}) as InstanceType<typeof Localuser>;
	const g = Object.assign(Object.create(Guild.prototype), {
		id: "g1",
		owner: lu,
		properties: {id: "g1", name: "g", features: []},
		channels: [],
		headchannels: [],
		roles: [],
		roleids: new Map(),
		members: new Set(),
		member: {id: "u1", hasPermission: (p: string) => p === "MANAGE_GUILD_EXPRESSIONS"},
		emojis: [emoji("e1", "one"), emoji("e2", "two")],
	}) as InstanceType<typeof Guild>;
	const sticker = (id: string, name: string) =>
		new Sticker({id, name, description: "", tags: "😀", type: 2, format_type: 1} as never, g);
	g.stickers = [sticker("s1", "one"), sticker("s2", "two")];
	g.perminfo = {channels: {}};
	lu.guildids.set("g1", g);
	g.generateSettings();
	await drain();
	goTo(I18n[page].title());
	return {
		guild: g,
		emojis: (...emojis: never[]) => {
			g.emojis = emojis;
			g.onEmojiUpdate(g.emojis);
		},
		stickers: (...of: [string, string][]) => {
			g.stickers = of.map(([id, name]) => sticker(id, name));
			g.onStickerUpdate(g.stickers);
		},
	};
}

const emojiNames = () => [...document.querySelectorAll(".emojiGridName")].map((e) => e.textContent);
const renaming = () => document.querySelector<HTMLInputElement>(".emojiNameInput");
const stickerNames = () =>
	[...document.querySelectorAll(".stickerOption > span:last-child")].map((e) => e.textContent);
const nameField = () => document.querySelector<HTMLInputElement>(".FormSettings input[type=text]");

it("someone else's new emoji waits for your rename to finish", async () => {
	const saves = captureRequests(API + "/guilds/g1/emojis/e1", () => Response.json({}));
	const {emojis} = await open("emoji");
	document.querySelector<HTMLElement>(".emojiGridName")!.click();
	renaming()!.value = "half";

	emojis(emoji("e1", "one"), emoji("e2", "two"), emoji("e3", "three"));

	expect(renaming()?.value).toBe("half");
	expect(renaming()!.isConnected).toBe(true);
	expect(saves).toEqual([]);

	renaming()!.value = "one";
	renaming()!.blur();
	expect(emojiNames()).toEqual(["one", "two", "three"]);
	expect(saves).toEqual([]);
});

it("the emoji you're renaming being deleted ends the rename without saving it", async () => {
	const saves = captureRequests(API + "/guilds/g1/emojis/e1", () => Response.json({}));
	const {emojis} = await open("emoji");
	document.querySelector<HTMLElement>(".emojiGridName")!.click();
	renaming()!.value = "half";

	emojis(emoji("e2", "two"));

	expect(renaming()).toBeNull();
	expect(emojiNames()).toEqual(["two"]);
	await drain();
	expect(saves).toEqual([]);
});

it("someone else's sticker change leaves the sticker form you have open alone", async () => {
	const {stickers} = await open("sticker");
	document.querySelector<HTMLElement>(".stickerOption")!.click();
	nameField()!.value = "half";

	stickers(["s1", "one"], ["s2", "renamed"], ["s3", "three"]);

	expect(nameField()?.value).toBe("half");
	expect(stickerNames()).toEqual([]);
});

it("a sticker edit closes once it's saved, onto an up-to-date list", async () => {
	const saves = captureRequests(API + "/guilds/g1/stickers/s1", () =>
		Response.json({id: "s1", name: "mine", description: "", tags: "😀"}),
	);
	const {stickers} = await open("sticker");
	document.querySelector<HTMLElement>(".stickerOption")!.click();
	const field = nameField()!;
	field.value = "mine";
	field.dispatchEvent(new Event("input", {bubbles: true}));
	field.dispatchEvent(new Event("change", {bubbles: true}));
	stickers(["s1", "one"], ["s2", "renamed"]);

	[...document.querySelectorAll("button")]
		.find((b) => b.textContent === I18n.settings.save())!
		.click();
	await drain();

	expect(saves).toMatchObject([{name: "mine"}]);
	expect(stickerNames()).toEqual(["mine", "renamed"]);
	document.querySelector<HTMLElement>(".stickerOption")!.click();
	stickers(["s1", "mine"], ["s2", "renamed"]);
	// Opened again before the save's own event came: that event isn't someone else's change.
	expect(nameField()?.value).toBe("mine");
});

it("the sticker you're editing being changed elsewhere closes its form, rather than undo that", async () => {
	const {stickers} = await open("sticker");
	document.querySelector<HTMLElement>(".stickerOption")!.click();
	stickers(["s1", "theirs"], ["s2", "two"]);
	expect(stickerNames()).toEqual(["theirs", "two"]);
});

it("the sticker you're editing being deleted closes its form", async () => {
	const {stickers} = await open("sticker");
	document.querySelector<HTMLElement>(".stickerOption")!.click();
	stickers(["s2", "two"]);
	expect(stickerNames()).toEqual(["two"]);
});

it("emojis and stickers that change while you're on another settings page are there when you come back", async () => {
	const {emojis, stickers} = await open("sticker");
	document.querySelector<HTMLElement>(".SettingsButton")!.click();
	expect(document.querySelector(".emojiGrid, .stickerOption")).toBeNull();
	emojis(emoji("e1", "one"), emoji("e3", "three"));
	stickers(["s1", "one"], ["s3", "three"]);
	goTo(I18n.emoji.title());
	expect(emojiNames()).toEqual(["one", "three"]);
	expect(stickerNames()).toEqual(["one", "three"]);
});

it("closing the settings with a sticker form open stops following sticker changes", async () => {
	const {guild, stickers} = await open("sticker");
	document.querySelector<HTMLElement>(".stickerOption")!.click();
	const follow = guild.onStickerUpdate;
	const field = nameField()!;
	const page = field.closest(".settingsHTMLArea")!;
	document
		.querySelector<HTMLElement>(".settingsHeaderBtns .exitsettings:not(.settingsback)")!
		.click();
	stickers(["s1", "theirs"], ["s2", "renamed"]);
	await drain();
	expect(guild.onStickerUpdate).not.toBe(follow);
	expect(page.contains(field)).toBe(true);
	expect(document.querySelectorAll("[role=alertdialog]")).toHaveLength(0);
});

it("a rename finished after someone else's change is still saved, onto an up-to-date grid", async () => {
	const saves = captureRequests(API + "/guilds/g1/emojis/e1", () => Response.json({}));
	const {emojis} = await open("emoji");
	document.querySelector<HTMLElement>(".emojiGridName")!.click();
	emojis(emoji("e1", "one"), emoji("e3", "three"));
	renaming()!.value = "mine";
	renaming()!.blur();
	await vi.waitFor(() => expect(saves).toEqual([{name: "mine"}]));
	expect(emojiNames()).toEqual(["one", "three"]);
});

it("a sticker save whose own event beats its answer closes the form once", async () => {
	let answer!: (r: Response) => void;
	const saves = captureRequests(
		API + "/guilds/g1/stickers/s1",
		() => new Promise<Response>((resolve) => (answer = resolve)) as never,
	);
	const {stickers} = await open("sticker");
	document.querySelector<HTMLElement>(".stickerOption")!.click();
	const field = nameField()!;
	field.value = "mine";
	field.dispatchEvent(new Event("input", {bubbles: true}));
	field.dispatchEvent(new Event("change", {bubbles: true}));
	[...document.querySelectorAll("button")]
		.find((b) => b.textContent === I18n.settings.save())!
		.click();
	await vi.waitFor(() => expect(saves).toHaveLength(1));

	stickers(["s1", "mine"], ["s2", "two"]);
	expect(stickerNames()).toEqual(["mine", "two"]);
	// The other sticker's form, opened before the answer arrives, isn't the one it closes.
	document.querySelectorAll<HTMLElement>(".stickerOption")[1].click();
	answer(Response.json({id: "s1", name: "mine", description: "", tags: "😀"}));
	await drain();
	expect(nameField()?.value).toBe("two");
});

it("the list behind an open sticker form is up to date when you go back to it", async () => {
	const {stickers} = await open("sticker");
	document.querySelector<HTMLElement>(".stickerOption")!.click();
	stickers(["s1", "one"], ["s2", "renamed"], ["s3", "three"]);
	[...document.querySelectorAll<HTMLElement>(".settingstitle .clickable")]
		.find((e) => e.textContent === I18n.sticker.title())!
		.click();
	expect(stickerNames()).toEqual(["one", "renamed", "three"]);
});

describe("a sticker form closed by someone else's change", () => {
	const notices = () =>
		[...document.querySelectorAll("[role=alertdialog]")].map((d) => d.textContent);
	const type = (name: string) => {
		const field = nameField()!;
		field.value = name;
		field.dispatchEvent(new Event("input", {bubbles: true}));
		field.dispatchEvent(new Event("change", {bubbles: true}));
	};
	const press = (text: string) =>
		[...document.querySelectorAll("button")].find((b) => b.textContent === text)!.click();
	const openForm = async () => {
		const page = await open("sticker");
		document.querySelector<HTMLElement>(".stickerOption")!.click();
		return page;
	};

	it("says the sticker was changed", async () => {
		const {stickers} = await openForm();
		stickers(["s1", "theirs"], ["s2", "two"]);
		await drain();
		expect(notices()).toEqual([I18n.sticker.changedElsewhere(isolate("one"))]);
	});

	it("says the sticker was deleted", async () => {
		const {stickers} = await openForm();
		stickers(["s2", "two"]);
		await drain();
		expect(notices()).toEqual([I18n.sticker.deletedElsewhere(isolate("one"))]);
	});

	it.each<[string, [string, string][], "changedElsewhereUnsaved" | "deletedElsewhereUnsaved"]>([
		["changed", [["s1", "theirs"]], "changedElsewhereUnsaved"],
		["deleted", [["s2", "two"]], "deletedElsewhereUnsaved"],
	])("%s: says what you typed is gone, and takes the save bar away", async (_, now, key) => {
		const {stickers} = await openForm();
		type("half");
		expect(document.querySelector(".savediv")).not.toBeNull();
		stickers(...now);
		await drain();
		expect(notices()).toEqual([I18n.sticker[key](isolate("one"))]);
		expect(document.querySelector(".savediv")).toBeNull();
	});

	it("on another settings page it says nothing: leaving the form already gave it up", async () => {
		const {stickers} = await openForm();
		type("half");
		document.querySelector<HTMLElement>(".SettingsButton")!.click();
		stickers(["s1", "theirs"], ["s2", "two"]);
		await drain();
		expect(notices()).toEqual([]);
	});

	it("behind the settings list of a phone, only lost edits are worth a message", async () => {
		const {stickers} = await openForm();
		const cover = () =>
			(document.querySelector<HTMLElement>(".settingsHTMLArea")!.style.display = "none");
		cover();
		stickers(["s1", "theirs"], ["s2", "two"]);
		await drain();
		expect(notices()).toEqual([]);

		document.querySelector<HTMLElement>(".stickerOption")!.click();
		type("half");
		cover();
		stickers(["s1", "again"], ["s2", "two"]);
		await drain();
		expect(notices()).toEqual([I18n.sticker.changedElsewhereUnsaved(isolate("theirs"))]);
	});

	it("your own save says nothing, whether its event or its answer comes first", async () => {
		let answer!: (r: Response) => void;
		const saves = captureRequests(
			API + "/guilds/g1/stickers/s1",
			() => new Promise<Response>((resolve) => (answer = resolve)) as never,
		);
		const {stickers} = await openForm();
		type("mine");
		press(I18n.settings.save());
		await vi.waitFor(() => expect(saves).toHaveLength(1));
		stickers(["s1", "mine"], ["s2", "two"]);
		answer(Response.json({id: "s1", name: "mine", description: "", tags: "😀"}));
		await drain();
		expect(notices()).toEqual([]);

		document.querySelector<HTMLElement>(".stickerOption")!.click();
		type("mine too");
		press(I18n.settings.save());
		await vi.waitFor(() => expect(saves).toHaveLength(2));
		answer(Response.json({id: "s1", name: "mine too", description: "", tags: "😀"}));
		await drain();
		stickers(["s1", "mine too"], ["s2", "two"]);
		await drain();
		expect(notices()).toEqual([]);
	});

	it("a save that is refused after someone else's change says so", async () => {
		let answer!: (r: Response) => void;
		const saves = captureRequests(
			API + "/guilds/g1/stickers/s1",
			() => new Promise<Response>((resolve) => (answer = resolve)) as never,
		);
		const {stickers} = await openForm();
		type("mine");
		press(I18n.settings.save());
		await vi.waitFor(() => expect(saves).toHaveLength(1));
		stickers(["s2", "two"]);
		await drain();
		// Not known yet whose change it was.
		expect(notices()).toEqual([]);
		answer(Response.json({message: "Unknown Sticker", code: 10060}, {status: 404}));
		await drain();
		expect(notices()).toEqual([I18n.sticker.deletedElsewhereUnsaved(isolate("one"))]);
	});

	it("your own deletion says nothing", async () => {
		const deletes = captureRequests(API + "/guilds/g1/stickers/s1");
		const {stickers} = await openForm();
		press(I18n.sticker.del());
		press(I18n.yes());
		await vi.waitFor(() => expect(deletes).toHaveLength(1));
		stickers(["s2", "two"]);
		await drain();
		expect(stickerNames()).toEqual(["two"]);
		expect(notices()).toEqual([]);
	});

	it("a deletion of yours that was refused doesn't hide a later one by someone else", async () => {
		const deletes = captureRequests(API + "/guilds/g1/stickers/s1", () =>
			Response.json({message: "Missing Permissions", code: 50013}, {status: 403}),
		);
		const {stickers} = await openForm();
		press(I18n.sticker.del());
		press(I18n.yes());
		await vi.waitFor(() => expect(deletes).toHaveLength(1));
		await drain();
		stickers(["s2", "two"]);
		await drain();
		expect(notices()).toContain(I18n.sticker.deletedElsewhere(isolate("one")));
	});

	it("someone else's deletion while yours is refused is still explained", async () => {
		let answer!: (r: Response) => void;
		const deletes = captureRequests(
			API + "/guilds/g1/stickers/s1",
			() => new Promise<Response>((resolve) => (answer = resolve)) as never,
		);
		const {stickers} = await openForm();
		type("half");
		press(I18n.sticker.del());
		press(I18n.yes());
		await vi.waitFor(() => expect(deletes).toHaveLength(1));
		stickers(["s2", "two"]);
		await drain();
		expect(notices()).toEqual([]);
		answer(Response.json({message: "Unknown Sticker", code: 10060}, {status: 404}));
		await drain();
		expect(notices()).toContain(I18n.sticker.deletedElsewhereUnsaved(isolate("one")));
	});

	it("a deletion right after your save landed is explained", async () => {
		let answer!: (r: Response) => void;
		const saves = captureRequests(
			API + "/guilds/g1/stickers/s1",
			() => new Promise<Response>((resolve) => (answer = resolve)) as never,
		);
		const {stickers} = await openForm();
		type("mine");
		press(I18n.settings.save());
		await vi.waitFor(() => expect(saves).toHaveLength(1));
		stickers(["s2", "two"]);
		answer(Response.json({id: "s1", name: "mine", description: "", tags: "😀"}));
		await drain();
		expect(notices()).toEqual([I18n.sticker.deletedElsewhere(isolate("one"))]);
	});
});
