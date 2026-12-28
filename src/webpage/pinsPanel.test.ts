import {afterEach, expect, it, vi} from "vitest";

// The app's modules import each other in cycles that evaluate correctly only in the entry's
// order (index.ts imports localuser first).
await import("./localuser");
const {Localuser} = await import("./localuser");
const {Channel} = await import("./channel");
const {Contextmenu} = await import("./contextmenu");
const {I18n} = await import("./i18n");
const {resetHeldKeyForTests} = await import("./utils/heldKey");
const {closeMenuInFront, enterMenu} = await import("./utils/panelFocus");
await I18n.done;

const API = "https://pins.test/api/v9";

/** Just enough of a channel for the pins panel, which fetches `${api}/channels/${id}/pins`. */
function fakeChannel() {
	return Object.assign(Object.create(Channel.prototype), {
		id: "42",
		owner: {info: {api: API}, headers: {}},
		messages: new Map(),
		headers: {},
	});
}

const panel = () => document.querySelector(".pinnedMessages") as HTMLElement;
const settle = () => new Promise((res) => setTimeout(res, 0));

afterEach(() => {
	while (Contextmenu.currentmenu) Contextmenu.declareMenu();
	document
		.querySelectorAll(".pinnedMessages, .inboxMenu, .contextmenu, #pinnedMDiv, #inboxMDiv")
		.forEach((el) => el.remove());
	resetHeldKeyForTests();
	vi.restoreAllMocks();
});

// The instance can take seconds to answer (5 s measured on a phone); an empty box
// meanwhile looked broken.
it("says it's loading while the pins request is in flight", async () => {
	vi.spyOn(globalThis, "fetch").mockImplementation(() => new Promise(() => {}));
	void fakeChannel().pinnedClick(new DOMRect(0, 0, 10, 10));
	await settle();

	expect(panel().textContent).toBe(I18n.pinsLoading());
});

it("says so when the pins can't be loaded, and loads them on the next open", async () => {
	const fetchMock = vi
		.spyOn(globalThis, "fetch")
		.mockResolvedValueOnce(new Response("nope", {status: 500}))
		.mockResolvedValueOnce(Response.json([]));
	const channel = fakeChannel();

	await channel.pinnedClick(new DOMRect(0, 0, 10, 10));
	expect(panel().textContent).toBe(I18n.pinsLoadFailed());

	panel().remove();
	await channel.pinnedClick(new DOMRect(0, 0, 10, 10));
	expect(fetchMock).toHaveBeenCalledTimes(2);
	expect(panel().textContent).toBe(I18n.noPins());
});

it("stops listening once a click outside closes it", async () => {
	const added = vi.spyOn(document, "addEventListener");
	const removed = vi.spyOn(document, "removeEventListener");
	const channel = Object.assign(fakeChannel(), {pinnedMessages: []});

	await channel.pinnedClick(new DOMRect(0, 0, 10, 10));
	const [, listener] = added.mock.calls.find(([type]) => type === "mouseup")!;
	document.body.dispatchEvent(new MouseEvent("mouseup", {bubbles: true}));

	expect(panel()).toBeNull();
	expect(removed).toHaveBeenCalledWith("mouseup", listener);
});

it("pins opened with the mouse, then menu key on a pinned message: Escape returns focus to the pins button", async () => {
	const pinsButton = document.createElement("button");
	pinsButton.id = "pinnedMDiv";
	pinsButton.textContent = "Pins";
	document.body.append(pinsButton);

	const channel = Object.assign(fakeChannel(), {
		owner: {
			id: "@me",
			info: {api: API},
			headers: {},
			cachedContextCommands: () => [],
		},
		hasPermission: () => false,
		pinnedMessages: [
			{
				id: "m-pin-1",
				pinned: true,
				ephemeral: false,
				loading: false,
				type: 0,
				reactions: [],
				channel: null as unknown,
				canEdit: () => false,
				canReply: () => false,
				canAddReaction: () => false,
				canDelete: () => false,
				author: {id: "u1", username: "Alice"},
				localuser: {user: {id: "me"}},
				spokenText: () => "Alice: pinned note",
				buildhtml: () => {
					const row = document.createElement("div");
					row.textContent = "pinned note";
					return row;
				},
			},
		],
	});
	channel.pinnedMessages[0].channel = channel;

	// Opened with the mouse: no opener argument passed.
	await channel.pinnedClick(new DOMRect(0, 0, 10, 10));
	const row = panel().querySelector<HTMLElement>(".pinnedRow")!;
	row.focus();
	row.dispatchEvent(new KeyboardEvent("keydown", {key: "ContextMenu", bubbles: true}));
	row.dispatchEvent(
		new PointerEvent("contextmenu", {
			bubbles: true,
			cancelable: true,
			button: -1,
			clientX: 9,
			clientY: 9,
		}),
	);
	await Promise.resolve();

	const menu = document.querySelector<HTMLElement>(".contextmenu:not(.removeElm)");
	expect(menu).not.toBeNull();
	expect(document.activeElement).toBe(menu);

	document.dispatchEvent(
		new KeyboardEvent("keydown", {key: "Escape", bubbles: true, cancelable: true}),
	);
	expect(document.activeElement).toBe(pinsButton);
});

it("inbox opened with the mouse records #inboxMDiv via notePanelOpener for Escape / submenu return", async () => {
	const inboxButton = document.createElement("button");
	inboxButton.id = "inboxMDiv";
	inboxButton.textContent = "Inbox";
	document.body.append(inboxButton);

	const lu = Object.assign(Object.create(Localuser.prototype), {
		inboxTab: "unread",
		inboxBuildToken: 0,
		inboxMenu: undefined,
		guilds: [],
		guildids: new Map(),
		channelids: new Map(),
		direct: {channels: []},
		user: {id: "me"},
		info: {api: API},
		headers: {},
		inboxKey: () => "k",
		unreads: () => {},
		generateFavicon: () => {},
	}) as InstanceType<typeof Localuser>;

	// 1. Opened with the mouse: closing the panel in front hands focus back to #inboxMDiv.
	await lu.inboxClick(new DOMRect(0, 0, 10, 10));
	const menu = document.querySelector<HTMLElement>(".inboxMenu")!;
	expect(menu).not.toBeNull();
	const tab = menu.querySelector<HTMLButtonElement>(".inboxTab")!;
	tab.focus();
	expect(closeMenuInFront()).toBe(true);
	expect(document.activeElement).toBe(inboxButton);

	// 2. Opened with the mouse, then a submenu opened by key inside it replaces Inbox: Escape returns to #inboxMDiv.
	await lu.inboxClick(new DOMRect(0, 0, 10, 10));
	const menu2 = document.querySelector<HTMLElement>(".inboxMenu:not(.removeElm)")!;
	expect(menu2).not.toBeNull();
	expect(menu2).not.toBe(menu);
	const tab2 = menu2.querySelector<HTMLButtonElement>(".inboxTab")!;
	tab2.focus();
	const sub = document.createElement("div");
	sub.classList.add("contextmenu");
	document.body.append(sub);
	Contextmenu.declareMenu(sub);
	enterMenu(sub, tab2);
	expect(document.activeElement).toBe(sub);

	document.dispatchEvent(
		new KeyboardEvent("keydown", {key: "Escape", bubbles: true, cancelable: true}),
	);
	expect(document.activeElement).toBe(inboxButton);
});
