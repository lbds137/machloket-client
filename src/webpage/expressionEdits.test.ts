import {afterEach, expect, it, vi} from "vitest";
import {captureRequests, drain} from "./test/setup";

// The app's modules import each other in cycles that evaluate correctly only in the entry's
// order (index.ts imports localuser first).
const {Localuser} = await import("./localuser");
const {Guild} = await import("./guild");
const {Sticker} = await import("./sticker");
const {I18n} = await import("./i18n");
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
	document.querySelector<HTMLElement>(".exitsettings.svg-x")!.click();
	stickers(["s1", "one"], ["s2", "renamed"]);
	expect(guild.onStickerUpdate).not.toBe(follow);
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
