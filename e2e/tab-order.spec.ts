import {expect, type Page} from "@playwright/test";
import {
	DESKTOP,
	MOCK_CHANNEL,
	MOCK_CHANNEL_ID,
	MOCK_GUILD_ID,
	openMockChannel,
	authedTest as test,
} from "./fixtures";

// Tab goes to what shows and to nothing else, at the three widths the page is laid out for: one
// view at a time (600px and less), the search box folded into its icon (1000px and less), and wide.

const PHONE = {width: 500, height: 800};
const MIDDLING = {width: 800, height: 800};
const WIDE = DESKTOP.viewport;

test.use(DESKTOP);

test.beforeEach(async ({page, mockInstance}) => {
	void mockInstance;
	const hit = {
		id: "1553128655016763999",
		type: 0,
		content: "zebra in the channel",
		channel_id: MOCK_CHANNEL_ID,
		author: {id: "1553128655016763998", username: "finder", discriminator: "0000"},
		attachments: [],
		embeds: [],
		mentions: [],
		mention_roles: [],
		mention_everyone: false,
		pinned: false,
		tts: false,
		timestamp: "2025-01-01T12:00:00.000Z",
		edited_timestamp: null,
		flags: 0,
		components: [],
	};
	await page.route(`**/api/v9/guilds/${MOCK_GUILD_ID}/messages/search/?*`, (route) =>
		route.fulfill({json: {messages: [[hit]], total_results: 1}}),
	);
});

/** Resizes the window and waits until the page has changed its layout: two sizes set within one frame
 * can arrive as one change. */
async function resize(page: Page, size: typeof PHONE) {
	await page.setViewportSize(size);
	const name = page.locator("#channelname");
	if (size === PHONE) await expect(name).toHaveAttribute("role", "button");
	else await expect(name).not.toHaveAttribute("role");
}

async function open(page: Page, size: {width: number; height: number}) {
	await page.setViewportSize(size);
	await openMockChannel(page);
}

const PANES = [
	"servers",
	"servertd",
	"channels",
	"channelname",
	"searchBox",
	"searchX",
	"typebox",
	"sideDiv",
];

/** The panes that 60 presses of Tab stop in. */
async function stops(page: Page) {
	const found = new Set<string>();
	for (let i = 0; i < 60; i++) {
		await page.keyboard.press("Tab");
		const inside = await page.evaluate(
			(panes) => panes.filter((id) => document.activeElement?.closest("#" + id)),
			PANES,
		);
		for (const id of inside) found.add(id);
	}
	return PANES.filter((id) => found.has(id));
}

const members = (page: Page) => page.locator("#sideDiv .memberListStyle").first();
const results = (page: Page) => page.locator("#sideDiv .searchViewResult").first();
const opacity = (page: Page) =>
	page.locator("#sideContainDiv").evaluate((panel) => getComputedStyle(panel).opacity);

for (const [name, size] of [
	["middling", MIDDLING],
	["wide", WIDE],
] as const) {
	test(`a closed member list is out of reach in a ${name} window`, async ({page}) => {
		await open(page, size);
		await expect(members(page)).toBeVisible();
		await page.locator("#memberlisttoggleicon").click();
		await expect(members(page)).toBeHidden();
		expect(await stops(page)).not.toContain("sideDiv");
		await page.locator("#memberlisttoggleicon").click();
		await expect(members(page)).toBeVisible();
	});

	test(`search results show in a ${name} window with the member list closed`, async ({page}) => {
		await open(page, size);
		await page.locator("#memberlisttoggleicon").click();
		await page.locator("#searchX").click({position: {x: 2, y: 2}});
		await page.locator("#searchBox").pressSequentially("zebra");
		await page.keyboard.press("Enter");
		await expect(results(page)).toBeVisible();
		await expect.poll(() => opacity(page)).toBe("1");
	});
}

test("on a phone's layout the closed member list is out of reach", async ({page}) => {
	await open(page, PHONE);
	await expect(members(page)).toBeAttached();
	await expect(members(page)).toBeHidden();
	await page.locator("#channelname").click();
	await expect(members(page)).toBeVisible();
	await page.keyboard.press("Escape");
	await expect(members(page)).toBeHidden();
});

test("on a phone's layout Tab stays in the pane that shows", async ({page}) => {
	await open(page, PHONE);
	expect(await stops(page)).toEqual(["channelname", "searchX", "typebox"]);

	await page.locator("#maintoggleicon").focus();
	await page.keyboard.press("Enter");
	await expect(page.locator("#typebox")).not.toBeInViewport();
	// The arrow went away with the chat: the keyboard goes on from the open channel.
	const row = page.locator("#channels .channelbutton", {hasText: MOCK_CHANNEL.name}).first();
	await expect(row).toBeFocused();
	const inList = await stops(page);
	expect(inList).toEqual(expect.arrayContaining(["servertd", "channels"]));
	for (const id of ["channelname", "searchX", "typebox"]) expect(inList).not.toContain(id);

	await row.focus();
	await page.keyboard.press("Enter");
	await expect(page.locator("#typebox")).toBeInViewport();
	expect(await stops(page)).toEqual(["channelname", "searchX", "typebox"]);
});

test("on a phone's layout the list of direct messages opens the chat from the keyboard", async ({
	page,
}) => {
	await page.setViewportSize(PHONE);
	await page.goto("/channels/@me");
	const chat = page.locator("#chatArea");
	const friends = page.getByRole("button", {name: "Friends", exact: true});
	await expect(page.locator("#channels").getByText("Friends", {exact: true})).toBeVisible();
	await expect(chat).not.toBeInViewport();
	await friends.focus();
	await page.keyboard.press("Enter");
	await expect(chat).toBeInViewport();
	await page.locator("#maintoggleicon").focus();
	await page.keyboard.press("Enter");
	await expect(chat).not.toBeInViewport();
	await expect(friends).toBeFocused();
});

test("closing a view leaves the pane behind the chat out of reach", async ({page}) => {
	await open(page, PHONE);
	await page.locator("#searchX").click();
	await page.keyboard.press("Escape");
	await page.locator("#channelname").click();
	await page.keyboard.press("Escape");
	// It can be reached until it has slid out. Asked of the panel: its rows may just be being rebuilt.
	await expect(page.locator("#sideContainDiv")).toHaveCSS("visibility", "hidden");
	expect(await stops(page)).toEqual(["channelname", "searchX", "typebox"]);
	await resize(page, WIDE);
	await expect(page.locator("[inert]")).toHaveCount(0);
});

test("a search kept while the window narrows works with the channel list in front", async ({
	page,
}) => {
	await open(page, PHONE);
	await page.locator("#maintoggleicon").click();
	await resize(page, WIDE);
	await page.locator("#searchBox").pressSequentially("zebra");
	await resize(page, PHONE);
	const box = page.locator(".searchViewRow #searchBox");
	await expect(box).toBeFocused();
	await page.keyboard.press("Enter");
	await expect(results(page)).toBeVisible();
	await page.locator(".searchBack").click();
	await expect(page.locator(".searchViewRow")).toHaveCount(0);
	for (const id of ["channelname", "typebox"]) expect(await stops(page)).not.toContain(id);
});

test("in a middling window the magnifier is a button and the folded box no stop", async ({
	page,
}) => {
	await open(page, MIDDLING);
	const icon = page.locator("#searchX");
	const box = page.locator("#searchBox");
	expect(await stops(page)).not.toContain("searchBox");
	await expect(icon).toHaveRole("button");
	await expect(icon).toHaveAccessibleName("Search");

	await icon.focus();
	await page.keyboard.press("Enter");
	await expect(box).toBeFocused();
	await page.keyboard.type("query");
	await expect(box).toHaveText("query");
	await page.keyboard.press("Tab");
	await expect(icon).toBeFocused();
	await expect(icon).toHaveAccessibleName("Clear");
	await page.keyboard.press("Enter");
	await expect(box).toHaveText("");
	await expect(box).toBeFocused();
	await page.keyboard.type("again");
	await expect(box).toHaveText("again");

	// Emptied by hand it folds, and still takes what is typed next.
	for (let i = 0; i < 5; i++) await page.keyboard.press("Backspace");
	await expect(icon).toHaveAccessibleName("Search");
	await page.keyboard.type("once more");
	await expect(box).toHaveText("once more");
});

test("letters typed right after the search box is emptied stay", async ({page}) => {
	await open(page, WIDE);
	const box = page.locator("#searchBox");
	await box.pressSequentially("q");
	// In one go: on a busy page the next letters come before its timers.
	await page.evaluate(async () => {
		document.execCommand("delete");
		document.execCommand("insertText", false, "once");
		await new Promise((resolve) => setTimeout(resolve, 50));
	});
	await expect(box).toHaveText("once");
});

test("in a wide window the box's icon is a button while there is text to clear", async ({page}) => {
	await open(page, WIDE);
	const icon = page.locator("#searchX");
	const box = page.locator("#searchBox");
	await expect(icon).not.toHaveAttribute("role");
	await box.focus();
	await page.keyboard.type("query");
	await page.keyboard.press("Tab");
	await expect(icon).toBeFocused();
	await expect(icon).toHaveAccessibleName("Clear");
	const ring = await icon.evaluate((el) => {
		const {outlineStyle, outlineWidth} = getComputedStyle(el.parentElement!, "::after");
		return `${outlineStyle} ${outlineWidth}`;
	});
	expect(ring).toBe("solid 2px");
	await page.keyboard.press("Enter");
	await expect(box).toHaveText("");
	await expect(box).toBeFocused();
	await expect(icon).not.toHaveAttribute("role");
});

test("a search closed or widened over the channel list keeps the keyboard's place", async ({
	page,
}) => {
	await open(page, PHONE);
	await page.locator("#maintoggleicon").click();
	await resize(page, WIDE);
	await page.locator("#searchBox").pressSequentially("zebra");
	await resize(page, PHONE);
	await expect(page.locator(".searchViewRow #searchBox")).toBeFocused();
	await resize(page, WIDE);
	await expect(page.locator(".searchMeta #searchBox")).toBeFocused();

	await resize(page, PHONE);
	await expect(page.locator(".searchViewRow #searchBox")).toBeFocused();
	await page.keyboard.press("Escape");
	const row = page.locator("#channels .channelbutton", {hasText: MOCK_CHANNEL.name}).first();
	await expect(row).toBeFocused();
});

test("the arrow clicked with a mouse leaves the focus off the channel rows", async ({page}) => {
	await open(page, PHONE);
	await page.locator("#maintoggleicon").click();
	await expect(page.locator("#typebox")).not.toBeInViewport();
	await expect(page.locator("#channels :focus")).toHaveCount(0);
});

test.describe("a category", () => {
	const category = {...MOCK_CHANNEL, id: "1200000000000000401", name: "Drawer", type: 4};
	const inside = {
		...MOCK_CHANNEL,
		id: "1200000000000000402",
		name: "tucked-away",
		parent_id: category.id,
	};
	test.use({mockInstanceOptions: {extraChannels: [category, inside]}});

	test("opens and closes from the keyboard, and closed keeps Tab out", async ({page}) => {
		await open(page, WIDE);
		const header = page.getByRole("button", {name: "Drawer", exact: true});
		const row = page.locator("#channels .channelbutton", {hasText: "tucked-away"});
		await expect(header).toHaveAttribute("aria-expanded", "true");
		await header.focus();
		await page.keyboard.press("Enter");
		await expect(header).toHaveAttribute("aria-expanded", "false");
		await row.focus();
		await expect(row).not.toBeFocused();
		await header.focus();
		await page.keyboard.press("Space");
		await expect(header).toHaveAttribute("aria-expanded", "true");
		await row.focus();
		await expect(row).toBeFocused();
	});

	test("closed over the open channel, it takes the focus the arrow gives up", async ({page}) => {
		await open(page, WIDE);
		await page.locator("#channels .channelbutton", {hasText: "tucked-away"}).click();
		await expect(page.locator("#channelname")).toContainText("tucked-away");
		await page.locator("#channels").getByText("Drawer", {exact: true}).click();
		await resize(page, PHONE);
		// Opening the channel in the wide window left the phone layout's chat in front.
		await page.locator("#maintoggleicon").focus();
		await page.keyboard.press("Enter");
		await expect(page.getByRole("button", {name: "Drawer", exact: true})).toBeFocused();
	});
});
