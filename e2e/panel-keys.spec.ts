import {expect, type Locator, type Page} from "@playwright/test";
import {
	DESKTOP,
	drain,
	marked,
	MOCK_CHANNEL,
	MOCK_CHANNEL_ID,
	MOCK_GUILD_ID,
	openMockChannel,
	authedTest as test,
} from "./fixtures";
import {MOCK_BOT_USER, MOCK_MESSAGES, MOCK_TEXT_MESSAGE_ID} from "./mock";

// The header's pins and inbox, the member list and the rows of all three lists from the keyboard: a
// panel a key press opens takes the focus, closes on Escape and hands the focus back.

test.use(DESKTOP);

const message = (id: string, content: string, channel_id = MOCK_CHANNEL_ID) => ({
	...MOCK_MESSAGES.find((m) => m.type === 0 && m.author.id === MOCK_BOT_USER.id)!,
	id,
	content,
	channel_id,
	embeds: [],
	components: [],
});
// A second apart: unread goes by the time in the id.
const FIRST = "1553128651016763901";
const SECOND = "1553128655016763902";

const UNREAD = {
	...MOCK_CHANNEL,
	id: "1200000000000000403",
	name: "busy",
	last_message_id: SECOND,
};
const READ_ONLY: typeof MOCK_CHANNEL = {
	...UNREAD,
	id: "1200000000000000404",
	name: "notices",
	// SEND_MESSAGES, for @everyone.
	permission_overwrites: [{id: MOCK_GUILD_ID, type: 0, allow: "0", deny: "2048"}],
};

test.use({
	mockInstanceOptions: {
		extraChannels: [UNREAD, READ_ONLY],
		messages: [
			...MOCK_MESSAGES,
			...[UNREAD, READ_ONLY].flatMap(({id}) => [
				message(SECOND, "newest", id),
				message(FIRST, "older", id),
			]),
		],
		readState: [UNREAD, READ_ONLY].map(({id}) => ({
			id,
			channel_id: id,
			last_message_id: FIRST,
			mention_count: 0,
		})),
	},
});

const button = (page: Page, name: string | RegExp) =>
	page.locator(".channelnamediv").getByRole("button", {name});
const pins = (page: Page) => page.locator(".pinnedMessages:not(.removeElm)");
const inbox = (page: Page) => page.locator(".inboxMenu:not(.removeElm)");
const profile = (page: Page) => page.locator(".profile:not(.removeElm)");

async function pinned(page: Page) {
	await page.route(`**/api/v9/channels/${MOCK_CHANNEL_ID}/pins`, (route) =>
		route.fulfill({
			json: [message(SECOND, "keep [this](https://example.com/page)"), message(FIRST, "and that")],
		}),
	);
}

/** The focus on `target` is there to see. */
async function hasRing(target: Locator) {
	await target.focus();
	await expect(target).toBeFocused();
	await expect(target).toHaveCSS("outline-style", "solid");
	await expect(target).toHaveCSS("outline-width", "2px");
}

/** Tab, until the focus is on `target`. */
async function tabTo(page: Page, target: Locator) {
	for (let i = 0; i < 20; i++) {
		await page.keyboard.press("Tab");
		if (await target.evaluate((element) => element === document.activeElement)) return;
	}
	await expect(target).toBeFocused();
}

test("the header's icons are named buttons, big enough to hit", async ({page, mockInstance}) => {
	void mockInstance;
	await openMockChannel(page);
	for (const name of ["Pinned messages", "Inbox", "Member list"]) {
		const target = button(page, name);
		await expect(target).toBeVisible();
		const box = (await target.boundingBox())!;
		expect(box.width).toBeGreaterThanOrEqual(24);
		expect(box.height).toBeGreaterThanOrEqual(24);
	}
});

test("the pins open, close and open again from the keyboard", async ({page, mockInstance}) => {
	void mockInstance;
	await pinned(page);
	await openMockChannel(page);
	const pin = button(page, /^Pinned messages/);
	await pin.focus();
	await page.keyboard.press("Enter");
	await expect(pins(page)).toBeFocused();
	await expect(pins(page).getByRole("article")).toHaveCount(2);

	await page.keyboard.press("Escape");
	await expect(pins(page)).toHaveCount(0);
	await expect(pin).toBeFocused();
	await page.keyboard.press("Enter");
	await expect(pins(page)).toBeFocused();
});

test("Enter on a pin opens it and goes to the message box", async ({page, mockInstance}) => {
	void mockInstance;
	await pinned(page);
	await openMockChannel(page);
	await button(page, /^Pinned messages/).focus();
	await page.keyboard.press("Enter");
	const row = pins(page).getByRole("article").first();
	// They load after the panel has taken the focus: a Tab before that leaves it.
	await expect(row).toBeVisible();
	await tabTo(page, row);
	await expect(row).toHaveAccessibleName(/: keep this$/);

	await page.keyboard.press("Enter");
	await expect(pins(page)).toHaveCount(0);
	await expect(page.locator("#typebox")).toBeFocused();
});

test("the inbox closes with Escape and opens again at once", async ({page, mockInstance}) => {
	void mockInstance;
	await openMockChannel(page);
	const icon = button(page, "Inbox");
	await icon.focus();
	await page.keyboard.press("Enter");
	await expect(inbox(page)).toBeFocused();
	await expect(inbox(page).locator(".inboxItem")).toHaveCount(2);
	// In one go, while the closing panel still fades.
	await page.keyboard.press("Escape");
	await page.keyboard.press("Enter");
	await expect(inbox(page)).toBeFocused();
	await expect(icon).not.toBeFocused();
});

test("the inbox marks its open tab", async ({page, mockInstance}) => {
	void mockInstance;
	await openMockChannel(page);
	await button(page, "Inbox").click();
	const tabs = inbox(page).locator(".inboxTabRow").getByRole("button");
	await expect(inbox(page).locator(".inboxItem")).toHaveCount(2);
	expect(await marked(tabs)).toEqual({current: ["Unread"], barred: ["Unread"]});

	await tabs.filter({hasText: "Mentions"}).click();
	await expect(inbox(page).locator(".inboxEmpty")).toHaveText("No unread mentions");
	expect(await marked(tabs)).toEqual({current: ["Mentions"], barred: ["Mentions"]});
});

test("the inbox keeps the keyboard's place while its rows change", async ({page, mockInstance}) => {
	void mockInstance;
	await openMockChannel(page);
	await button(page, "Inbox").focus();
	await page.keyboard.press("Enter");
	const rows = inbox(page).locator(".inboxItem");
	await expect(rows).toHaveCount(2);

	const mentions = inbox(page).getByRole("button", {name: "Mentions"});
	await tabTo(page, mentions);
	await page.keyboard.press("Enter");
	await expect(inbox(page).locator(".inboxEmpty")).toHaveText("No unread mentions");
	await expect(mentions).toBeFocused();
	await page.keyboard.press("Shift+Tab");
	await page.keyboard.press("Enter");
	await expect(rows).toHaveCount(2);

	// Its button goes away with the row: the keyboard stays in the panel.
	const mark = rows.filter({hasText: READ_ONLY.name}).getByRole("button");
	await tabTo(page, mark);
	await page.keyboard.press("Enter");
	await expect(rows).toHaveCount(1);
	await expect(inbox(page)).toBeFocused();

	const left = rows.first();
	const name = (await left.locator(".inboxTitle").textContent())!.replace(/^#\s*/, "");
	await tabTo(page, left);
	await page.keyboard.press("Enter");
	await expect(page.locator("#channelname")).toContainText(name);
	await expect(inbox(page)).toHaveCount(0);
	await expect(page.locator("#typebox")).toBeFocused();
});

for (const by of ["key", "mouse"])
	test(`marking all as read keeps the keyboard in an inbox opened by ${by}`, async ({
		page,
		mockInstance,
	}) => {
		void mockInstance;
		await openMockChannel(page);
		const icon = button(page, "Inbox");
		if (by === "mouse") await icon.click();
		else await icon.press("Enter");
		await expect(inbox(page).locator(".inboxItem")).toHaveCount(2);
		const all = inbox(page).getByRole("button", {name: "Mark all as read"});
		await all.press("Enter");
		await expect(all).toBeDisabled();
		await expect(inbox(page)).toBeFocused();
		if (by === "mouse") return;
		await page.keyboard.press("Escape");
		await expect(inbox(page)).toHaveCount(0);
		await expect(icon).toBeFocused();
	});

test("a channel one can't write in sends the focus to the inbox's button", async ({
	page,
	mockInstance,
}) => {
	void mockInstance;
	await openMockChannel(page);
	// Opened with the mouse, so closing alone hands nothing back.
	await button(page, "Inbox").click();
	await inbox(page).locator(".inboxItem", {hasText: READ_ONLY.name}).focus();
	await page.keyboard.press("Enter");
	await expect(page.locator("#channelname")).toContainText(READ_ONLY.name);
	await expect(inbox(page)).toHaveCount(0);
	await expect(button(page, "Inbox")).toBeFocused();
});

test("a page of results that comes late leaves the keyboard where it went", async ({
	page,
	mockInstance,
}) => {
	void mockInstance;
	let answer = () => {};
	const held = new Promise<void>((resolve) => (answer = resolve));
	await page.route(`**/api/v9/guilds/${MOCK_GUILD_ID}/messages/search/?*`, async (route) => {
		const second = new URL(route.request().url()).searchParams.get("offset") !== "0";
		if (second) await held;
		const hit = message(second ? SECOND : FIRST, second ? "late" : "zebra");
		return route.fulfill({json: {messages: [[hit]], total_results: 51}});
	});
	await openMockChannel(page);
	await page.locator("#searchBox").pressSequentially("zebra");
	await page.keyboard.press("Enter");
	await page.locator(".searchNavButtons").getByRole("button", {name: "Next"}).focus();
	await page.keyboard.press("Enter");
	await page.locator("#typebox").focus();
	answer();
	await expect(page.locator("#sideDiv .searchViewResult")).toContainText("late");
	await expect(page.locator("#typebox")).toBeFocused();
});

test("a member's profile opens at the row and gives the focus back", async ({
	page,
	mockInstance,
}) => {
	void mockInstance;
	await openMockChannel(page);
	const row = page.locator(".memberListStyle").first();
	await expect(row).toHaveRole("button");
	await row.focus();
	const at = (await row.boundingBox())!;
	await page.keyboard.press("Enter");
	await expect(profile(page)).toBeFocused();
	const box = (await profile(page).boundingBox())!;
	expect(box.x).toBeGreaterThan(at.x - box.width);
	await page.keyboard.press("Escape");
	await expect(profile(page)).toHaveCount(0);
	await expect(row).toBeFocused();
});

test("a member row keeps the focus when it moves in the list", async ({page, mockInstance}) => {
	await openMockChannel(page);
	const row = page.locator(`.memberListStyle`, {hasText: MOCK_BOT_USER.username});
	const presence = (status: string) =>
		mockInstance.sendGatewayEvent({
			op: 0,
			t: "PRESENCE_UPDATE",
			d: {
				user: MOCK_BOT_USER,
				guild_id: MOCK_GUILD_ID,
				status,
				activities: [],
				client_status: {},
			},
		});
	const offline = page.locator(".memberList.offline .memberListStyle", {
		hasText: MOCK_BOT_USER.username,
	});
	await expect(row).toBeVisible();
	const from = (await offline.count()) > 0;
	await row.focus();
	presence(from ? "online" : "offline");
	await expect(offline).toHaveCount(from ? 0 : 1);
	await expect(row).toBeFocused();

	// Rebuilt under an open profile, it still gets the focus back.
	await page.keyboard.press("Enter");
	await expect(profile(page)).toBeFocused();
	presence(from ? "offline" : "online");
	await expect(offline).toHaveCount(from ? 1 : 0);
	await page.keyboard.press("Escape");
	await expect(row).toBeFocused();
});

test("over the phone layout's member list, Escape closes the profile first", async ({
	page,
	mockInstance,
}) => {
	void mockInstance;
	await page.setViewportSize({width: 500, height: 800});
	await openMockChannel(page);
	await page.locator("#channelname").focus();
	await page.keyboard.press("Enter");
	const row = page.locator(".memberListStyle").first();
	// For a frame after it opens, its rows can't take the focus yet.
	await expect(row).toBeVisible();
	await row.focus();
	await page.keyboard.press("Enter");
	await expect(profile(page)).toBeFocused();
	await page.keyboard.press("Escape");
	await expect(profile(page)).toHaveCount(0);
	await expect(row).toBeFocused();
	await expect(row).toBeVisible();
	await page.keyboard.press("Escape");
	await expect(row).toBeHidden();
	await expect(page.locator("#channelname")).toBeFocused();
});

test("search results open with Enter and turn the page without losing the keyboard", async ({
	page,
	mockInstance,
}) => {
	void mockInstance;
	await page.route(`**/api/v9/guilds/${MOCK_GUILD_ID}/messages/search/?*`, (route) => {
		const second = new URL(route.request().url()).searchParams.get("offset") !== "0";
		// The one that gets opened is in the channel.
		const hit = second
			? MOCK_MESSAGES.find(({id}) => id === MOCK_TEXT_MESSAGE_ID)!
			: message(FIRST, "zebra");
		return route.fulfill({json: {messages: [[hit]], total_results: 51}});
	});
	await openMockChannel(page);
	await page.locator("#searchBox").pressSequentially("zebra");
	await page.keyboard.press("Enter");
	const result = page.locator("#sideDiv .searchViewResult");
	await expect(result).toContainText("zebra");
	await expect(result).toHaveRole("article");
	await page.locator(".searchNavButtons").getByRole("button", {name: "Next"}).focus();
	await page.keyboard.press("Enter");
	await expect(result).toContainText("Welcome to the mock guild!");
	await expect(result).toBeFocused();
	await page.keyboard.press("Enter");
	await expect(page.locator("#typebox")).toBeFocused();
});

test("the member list's icon says whether the list is open", async ({page, mockInstance}) => {
	void mockInstance;
	await openMockChannel(page);
	const icon = button(page, "Member list");
	await expect(icon).toHaveAttribute("aria-expanded", "true");
	await icon.focus();
	await page.keyboard.press("Enter");
	await expect(icon).toHaveAttribute("aria-expanded", "false");
	await expect(page.locator("#sideDiv .memberListStyle").first()).toBeHidden();
});

test("each stop shows the focus", async ({page, mockInstance}) => {
	void mockInstance;
	await pinned(page);
	await page.route(`**/api/v9/guilds/${MOCK_GUILD_ID}/messages/search/?*`, (route) =>
		route.fulfill({json: {messages: [[message(FIRST, "zebra")]], total_results: 1}}),
	);
	await openMockChannel(page);
	await page.keyboard.press("Tab");
	for (const name of ["Pinned messages", "Inbox", "Member list"]) await hasRing(button(page, name));
	await hasRing(page.locator(".memberListStyle").first());

	await button(page, "Pinned messages").focus();
	await page.keyboard.press("Enter");
	await hasRing(pins(page).getByRole("article").first());
	await page.keyboard.press("Escape");
	await button(page, "Inbox").focus();
	await page.keyboard.press("Enter");
	await hasRing(inbox(page).locator(".inboxItem").first());
	await page.keyboard.press("Escape");
	await page.locator("#searchBox").pressSequentially("zebra");
	await page.keyboard.press("Enter");
	await hasRing(page.locator("#sideDiv .searchViewResult"));
});

test("only a new pin in the open channel marks the pin icon", async ({page, mockInstance}) => {
	await openMockChannel(page);
	const newPin = (channel_id: string) =>
		mockInstance.sendGatewayEvent({
			op: 0,
			t: "CHANNEL_PINS_UPDATE",
			d: {guild_id: MOCK_GUILD_ID, channel_id, last_pin_timestamp: "2026-12-01T00:00:00.000Z"},
		});
	const icon = page.locator("#pinnedMDiv");
	newPin(UNREAD.id);
	await drain(page);
	await expect(icon).toHaveAccessibleName("Pinned messages");
	newPin(MOCK_CHANNEL_ID);
	await expect(icon).toHaveAccessibleName("Pinned messages, new pins");
});
