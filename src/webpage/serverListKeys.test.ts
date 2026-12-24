import {afterEach, expect, it, vi} from "vitest";

// The app's modules import each other in cycles that evaluate correctly only in the entry's
// order (index.ts imports localuser first).
const {Localuser} = await import("./localuser");
const {Guild} = await import("./guild");
const {I18n} = await import("./i18n");

const CDN = "http://serverlist.test";

afterEach(() => {
	vi.restoreAllMocks();
	document.body.replaceChildren();
});

/** A folder of one server, in the page. */
async function folder(name: string, closed = false) {
	await I18n.done;
	const user = Object.assign(Object.create(Localuser.prototype), {
		info: {api: CDN, cdn: CDN},
		guildhtml: new Map(),
		dragMap: new WeakMap(),
		userinfo: {localuserStore: {folderStates: {5: {state: closed}}}},
	}) as InstanceType<typeof Localuser>;
	const guild = Object.assign(Object.create(Guild.prototype), {
		id: "g1",
		properties: {name: "Inside", icon: null},
		owner: user,
	}) as InstanceType<typeof Guild>;
	const saved = vi.spyOn(user, "saveGuildOrder").mockResolvedValue();
	const div = user.makeFolder({id: 5, name, color: null, guilds: [guild]});
	document.body.append(div);
	const icon = div.querySelector<HTMLElement>(".folder-icon-div")!;
	const server = div.querySelector<HTMLElement>(".servericon")!;
	return {icon, server, saved};
}

const press = (element: HTMLElement, key: string) =>
	element.dispatchEvent(new KeyboardEvent("keydown", {key, bubbles: true, cancelable: true}));

const canFocus = (element: HTMLElement) => {
	element.focus();
	return document.activeElement === element;
};

it("a folder opens and closes from the keyboard, and closed keeps Tab out", async () => {
	const {icon, server} = await folder("Games");
	expect(icon.getAttribute("role")).toBe("button");
	expect(icon.getAttribute("aria-label")).toBe("Games");
	expect(icon.getAttribute("aria-expanded")).toBe("true");
	expect(canFocus(icon)).toBe(true);
	expect(canFocus(server)).toBe(true);

	press(icon, "Enter");
	expect(icon.getAttribute("aria-expanded")).toBe("false");
	icon.focus();
	expect(canFocus(server)).toBe(false);

	await vi.waitFor(() =>
		expect(server.closest<HTMLElement>(".guilds-div-folder")!.style.height).toBe("0px"),
	);
	press(icon, " ");
	expect(icon.getAttribute("aria-expanded")).toBe("true");
	expect(canFocus(server)).toBe(true);
});

it("a folder left closed starts out of reach", async () => {
	const {icon, server} = await folder("Games", true);
	expect(icon.getAttribute("aria-expanded")).toBe("false");
	expect(canFocus(server)).toBe(false);
});

it("a folder without a name still has one to read out", async () => {
	const {icon} = await folder("");
	expect(icon.getAttribute("aria-label")).toBe("Server folder");
});

it("renaming a folder renames its button", async () => {
	const {icon, saved} = await folder("Games");
	icon.dispatchEvent(new MouseEvent("contextmenu", {bubbles: true, cancelable: true}));
	await vi.waitFor(() => document.querySelector<HTMLElement>(".contextmenu button")!.click());
	const dialog = document.querySelector("[role=dialog]")!;
	const name = dialog.querySelector<HTMLInputElement>('input[type="text"]')!;
	name.value = "Work";
	name.dispatchEvent(new Event("input", {bubbles: true}));
	name.dispatchEvent(new Event("change", {bubbles: true}));
	[...dialog.querySelectorAll("button")].at(-1)!.click();
	await vi.waitFor(() => expect(saved).toHaveBeenCalled());
	expect(icon.getAttribute("aria-label")).toBe("Work");
});

it("a server's name says how many mentions wait there", async () => {
	const {server} = await folder("Games");
	const guild = Object.assign(Object.create(Guild.prototype), {
		id: "g2",
		properties: {name: "Busy", icon: null},
		owner: {info: {cdn: CDN}, guildhtml: new Map()},
		channels: [],
	}) as InstanceType<typeof Guild>;
	Object.assign(guild, {showMuteState: () => {}});
	const mentions = vi.spyOn(guild, "mentions", "get").mockReturnValue(3);
	const html = guild.generateGuildIcon();
	const icon = html.querySelector(".servericon")!;
	guild.unreads(html);
	expect(icon.getAttribute("aria-label")).toBe("Busy, 3 mentions");
	mentions.mockReturnValue(0);
	guild.unreads(html);
	expect(icon.getAttribute("aria-label")).toBe("Busy");
	expect(server.getAttribute("aria-label")).toBe("Inside");
});

it("opening a folder and closing it again at once leaves it closed", async () => {
	const {icon, server} = await folder("Games", true);
	const inside = server.closest<HTMLElement>(".guilds-div-folder")!;
	await vi.waitFor(() => expect(inside.style.height).toBe("0px"));
	icon.click();
	await new Promise((res) => setTimeout(res, 100));
	icon.click();
	await new Promise((res) => setTimeout(res, 350));
	expect(icon.getAttribute("aria-expanded")).toBe("false");
	expect(inside.style.height).toBe("0px");
	icon.click();
	await vi.waitFor(() => expect(inside.style.height).toBe("unset"));
	expect(icon.getAttribute("aria-expanded")).toBe("true");
	expect(inside.inert).toBe(false);
});

it("the direct messages button counts friend requests as what they are", async () => {
	await I18n.done;
	const {Direct} = await import("./direct");
	const direct = Object.assign(Object.create(Direct.prototype), {
		id: "@me",
		properties: {name: "Direct Messages"},
		channels: [],
		owner: {inrelation: new Set([{relationshipType: 3}])},
	}) as InstanceType<typeof Direct>;
	const html = document.createElement("div");
	html.innerHTML = '<div class="unread"></div><button class="servericon"></button>';
	direct.unreads(html);
	const button = html.querySelector("button")!;
	expect(button.getAttribute("aria-label")).toBe("Direct Messages, 1 friend request");
});
