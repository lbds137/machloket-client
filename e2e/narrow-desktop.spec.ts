import {expect, type Page} from "@playwright/test";
import {
	DESKTOP,
	MOCK_CHANNEL,
	authedTest as test,
	openMockChannel,
	panelSettled,
	drain,
} from "./fixtures";
import {MOCK_BOT_USER, MOCK_CHANNEL_ID, MOCK_GUILD_ID, type MockInstanceHandle} from "./mock";

// A narrow window on a computer gets the phone layout (style.css), so it needs that layout's ways
// to open and close each view as well.

const NARROW = {width: 500, height: 800};

test.use({...DESKTOP, viewport: NARROW});

test.beforeEach(({mockInstance}) => {
	void mockInstance;
});

test("the chat opens with nothing over it", async ({page}) => {
	await openMockChannel(page);
	await expect(page.locator("#typebox")).toBeInViewport();
	await expect(page.locator("#sideContainDiv")).not.toBeInViewport();
});

test("the channel's name opens the member list, and the arrow closes it", async ({page}) => {
	await openMockChannel(page);
	const panel = page.locator("#sideContainDiv");
	await page.locator("#channelname").click();
	await expect(panel).toBeInViewport({ratio: 0.9});
	await page.locator("#maintoggleicon").click();
	await expect(panel).not.toBeInViewport();
	await expect(page.locator("#typebox")).toBeInViewport();
});

test("the magnifier opens the search view", async ({page}) => {
	await openMockChannel(page);
	await page.locator("#searchX").click();
	await expect(page.locator(".searchViewRow #searchBox")).toBeFocused();
	await page.locator(".searchBack").click();
	await expect(page.locator(".searchViewRow")).toHaveCount(0);
	await expect(page.locator("#typebox")).toBeInViewport();
});

test("the member list open in a wide window comes back when the window is wide again", async ({
	page,
}) => {
	await page.setViewportSize(DESKTOP.viewport);
	await openMockChannel(page);
	const panel = page.locator("#sideContainDiv");
	await expect(panel).toBeInViewport();
	await page.setViewportSize(NARROW);
	await expect(page.locator("#typebox")).toBeInViewport();
	await expect(panel).not.toBeInViewport();
	await page.setViewportSize(DESKTOP.viewport);
	await expect(panel).toBeInViewport();

	await page.locator("#memberlisttoggleicon").click();
	await expect(panel).not.toBeInViewport();
	await page.setViewportSize(NARROW);
	await page.setViewportSize(DESKTOP.viewport);
	await expect(page.locator("#memberlisttoggle")).not.toBeChecked();
	await expect(panel).not.toBeInViewport();
});

test("the header's arrow goes back to the channels, and a channel opens its chat", async ({
	page,
}) => {
	await openMockChannel(page);
	const composer = page.locator("#typebox");
	await page.locator("#maintoggleicon").click();
	await expect(composer).not.toBeInViewport();
	await page.locator("#channels button.channelbutton", {hasText: MOCK_CHANNEL.name}).click();
	await expect(composer).toBeInViewport();
});

test("Enter sends the message, and Shift+Enter starts a new line", async ({page}) => {
	await openMockChannel(page);
	const composer = page.locator("#typebox");
	await composer.click();
	await page.keyboard.type("first line");
	await page.keyboard.press("Shift+Enter");
	await page.keyboard.type("second line");
	await expect(composer).toContainText("second line");
	await page.keyboard.press("Enter");
	await expect(composer).toHaveText("");
	await expect(page.locator(".messagediv", {hasText: "second line"})).toContainText("first line");
});

const inside = (page: Page, selector: string) =>
	page.evaluate((selector) => !!document.activeElement?.closest(selector), selector);

/** Presses Tab until the focus is in `selector`. */
async function tabTo(page: Page, selector: string, key: "Tab" | "Shift+Tab" = "Tab") {
	for (let i = 0; i < 40; i++) {
		if (await inside(page, selector)) return;
		await page.keyboard.press(key);
	}
	throw new Error(`${key} doesn't reach ${selector}`);
}

test("the member list opens and closes from the keyboard", async ({page}) => {
	await openMockChannel(page);
	const panel = page.locator("#sideContainDiv");
	const title = page.getByRole("button", {name: "#" + MOCK_CHANNEL.name, exact: true});
	await page.locator("#typebox").focus();
	await tabTo(page, "#channelname", "Shift+Tab");
	await expect(title.and(page.locator("#channelname"))).toHaveAttribute("aria-expanded", "false");
	await page.keyboard.press("Enter");
	await expect(panel).toBeInViewport({ratio: 0.9});
	await expect(page.locator("#channelname")).toHaveAttribute("aria-expanded", "true");
	await page.keyboard.press("Escape");
	await expect(panel).not.toBeInViewport();
	await expect(page.locator("#channelname")).toBeFocused();

	await page.keyboard.press("Space");
	await expect(panel).toBeInViewport({ratio: 0.9});
	await page.keyboard.press("Enter");
	await expect(panel).not.toBeInViewport();
	await page.keyboard.press("Enter");
	await expect(panel).toBeInViewport({ratio: 0.9});
	await page.keyboard.press("Shift+Tab");
	await expect(page.locator("#maintoggleicon")).toBeFocused();
	await page.keyboard.press("Enter");
	await expect(panel).not.toBeInViewport();
	await expect(page.locator("#typebox")).toBeInViewport();
});

test("the header's arrow goes to the channels, and the open one's row back", async ({page}) => {
	await openMockChannel(page);
	await tabTo(page, "#maintoggleicon");
	await page.keyboard.press("Enter");
	await expect(page.locator("#typebox")).not.toBeInViewport();
	await expect(row(page)).toBeFocused();
	await page.keyboard.press("Space");
	await expect(page.locator("#typebox")).toBeInViewport();
});

test("the search view opens and closes from the keyboard", async ({page}) => {
	await openMockChannel(page);
	const row = page.locator(".searchViewRow");
	const box = page.locator("#searchBox");
	await tabTo(page, "#searchX");
	await expect(page.locator("#searchX")).toHaveAccessibleName("Search");
	await page.keyboard.press("Enter");
	await expect(box).toBeFocused();
	await expect(box).toHaveText("");
	await page.keyboard.press("Escape");
	await expect(row).toHaveCount(0);
	await expect(page.locator("#searchX")).toBeFocused();

	await page.keyboard.press("Space");
	await expect(box).toBeFocused();
	await page.keyboard.type("query");
	await page.keyboard.press("Tab");
	await expect(row.getByRole("button", {name: "Clear"})).toBeFocused();
	await page.keyboard.press("Enter");
	await expect(box).toHaveText("");
	await expect(box).toBeFocused();
	await page.keyboard.press("Shift+Tab");
	await expect(row.getByRole("button", {name: "Back"})).toBeFocused();
	await page.keyboard.press("Enter");
	await expect(row).toHaveCount(0);
	await expect(page.locator("#searchX")).toBeFocused();
	await expect(page.locator("#typebox")).toBeInViewport();
});

test("Tab doesn't stop at what a view covers", async ({page}) => {
	await openMockChannel(page);
	const targets = ["typebox", "channelname", "searchBox", "channels"];
	/** Where 40 presses of Tab stop. */
	const stops = async () => {
		const found = new Set<string>();
		for (let i = 0; i < 40; i++) {
			await page.keyboard.press("Tab");
			// Batch all 4 containment checks into one IPC round-trip so WebKit stays well under 30 s (TASK-371).
			const hits = await page.evaluate(
				(ids) => ids.filter((id) => !!document.activeElement?.closest("#" + id)),
				targets,
			);
			for (const id of hits) found.add(id);
		}
		return [...found].sort();
	};
	// The search box has no width in the closed header, and the chat covers the channels.
	expect(await stops()).toEqual(["channelname", "typebox"]);
	await page.locator("#channelname").click();
	expect(await stops()).toEqual(["channelname"]);
	await page.keyboard.press("Escape");
	await page.locator("#searchX").click();
	expect(await stops()).toEqual(["searchBox"]);
	await page.keyboard.press("Escape");
	const trace: string[] = [];
	const found = new Set<string>();
	for (let i = 0; i < 40; i++) {
		await page.keyboard.press("Tab");
		const step = await page.evaluate((ids) => {
			const a = document.activeElement as HTMLElement | null;
			const hits = ids.filter((id) => !!a?.closest("#" + id));
			const side = document.getElementById("sideContainDiv");
			const pageEl = document.getElementById("page");
			const cn = document.getElementById("channelname");
			return {
				hits,
				tag: a?.tagName ?? "null",
				id: a?.id ?? "",
				cls: a?.className ?? "",
				inSide: !!a?.closest("#sideContainDiv"),
				sideVis: side ? getComputedStyle(side).visibility : "",
				sideCls: side?.className ?? "",
				pageCls: pageEl?.className ?? "",
				cnInert: !!cn?.closest("[inert]"),
				cnTab: cn?.getAttribute("tabindex") ?? "",
			};
		}, targets);
		for (const id of step.hits) found.add(id);
		trace.push(
			`${i}:${step.tag}#${step.id}.${String(step.cls).slice(0, 20)}[side=${step.inSide}/${step.sideVis}/${step.sideCls}][page=${step.pageCls}][cn=${step.cnInert}/${step.cnTab}]`,
		);
	}
	const result = [...found].sort();
	if (JSON.stringify(result) !== JSON.stringify(["channelname", "typebox"])) {
		console.log("TASK383_FAIL_TRACE:\n" + trace.join("\n"));
	} else {
		console.log("TASK383_PASS_SAMPLE:\n" + trace.join("\n"));
	}
	expect(result).toEqual(["channelname", "typebox"]);
});

test("Escape with a view open keeps the reply the composer holds", async ({page}) => {
	await openMockChannel(page);
	await page
		.locator(".messagediv", {hasText: "Welcome to the mock guild!"})
		.click({button: "right"});
	await page.locator(".contextmenu").getByText("Reply", {exact: true}).click();
	const reply = page.locator("#replybox");
	await expect(reply).not.toHaveClass(/hideReplyBox/);
	await page.locator("#channelname").click();
	await page.keyboard.press("Escape");
	await expect(page.locator("#sideContainDiv")).not.toBeInViewport();
	await expect(reply).not.toHaveClass(/hideReplyBox/);
});

test("in a wide window the channel's name is no button", async ({page}) => {
	await openMockChannel(page);
	const name = page.locator("#channelname");
	await expect(name).toHaveAttribute("role", "button");
	await page.setViewportSize(DESKTOP.viewport);
	await expect(name).not.toHaveAttribute("role");
	await expect(name).not.toHaveAttribute("tabindex");
	await expect(page.locator("#searchX")).not.toHaveAttribute("role");
	await expect(page.locator("#searchBox")).not.toHaveAttribute("tabindex");
	await page.locator("#searchBox").focus();
	await page.keyboard.type("query");
	await expect(page.locator("#searchBox")).toHaveText("query");
});

test("Enter held down on the magnifier doesn't reach the search box", async ({page}) => {
	await openMockChannel(page);
	await tabTo(page, "#searchX");
	for (let i = 0; i < 4; i++) await page.keyboard.down("Enter");
	await page.keyboard.up("Enter");
	const box = page.locator("#searchBox");
	await expect(box).toBeFocused();
	expect(await box.innerHTML()).toBe("");
	await page.keyboard.type("query");
	expect(await box.textContent()).toBe("query");
});

test("a search open when the window turns wide leaves the page usable", async ({page}) => {
	await openMockChannel(page);
	await page.locator("#searchX").click();
	await expect(page.locator("#callAndChat")).toHaveAttribute("inert");
	await page.setViewportSize(DESKTOP.viewport);
	await expect(page.locator("[inert]")).toHaveCount(0);
	await page.locator("#typebox").click();
	await expect(page.locator("#typebox")).toBeFocused();
});

/** A message from someone else in the open channel, and the requests that mark it read. */
async function receive(page: Page, mockInstance: MockInstanceHandle, id: string) {
	mockInstance.sendGatewayEvent({
		op: 0,
		t: "MESSAGE_CREATE",
		d: {
			id,
			channel_id: MOCK_CHANNEL_ID,
			guild_id: MOCK_GUILD_ID,
			author: MOCK_BOT_USER,
			content: "news " + id,
			timestamp: new Date().toISOString(),
			edited_timestamp: null,
			mentions: [],
			mention_roles: [],
			mention_everyone: false,
			attachments: [],
			embeds: [],
			reactions: [],
			tts: false,
			pinned: false,
			type: 0,
		},
	});
	await expect(page.locator(".messagediv", {hasText: "news " + id})).toBeAttached();
	return () =>
		mockInstance.capturedRequests.filter((req) => req.pathname.endsWith(`/messages/${id}/ack`))
			.length;
}

const row = (page: Page) =>
	page.locator("#channels .channelbutton", {hasText: MOCK_CHANNEL.name}).first();
const unreadRow = (page: Page) => page.locator("#channels .cunread", {hasText: MOCK_CHANNEL.name});

/** Drags one finger 300px to the left across the channel list. */
async function swipeLeft(page: Page) {
	const cdp = await page.context().newCDPSession(page);
	const drag = (type: "touchStart" | "touchMove" | "touchEnd", x?: number) =>
		cdp.send("Input.dispatchTouchEvent", {type, touchPoints: x ? [{x, y: 500}] : []});
	await drag("touchStart", 420);
	for (let x = 360; x >= 120; x -= 60) await drag("touchMove", x);
	await drag("touchEnd");
}

const waysBack: [string, (page: Page) => Promise<void>][] = [
	["its row in the list", (page) => row(page).click()],
	[
		"its row, from the keyboard,",
		async (page) => {
			await row(page).focus();
			await page.keyboard.press("Enter");
		},
	],
	["a wider window", (page) => page.setViewportSize(DESKTOP.viewport)],
	["a swipe to the left", swipeLeft],
];
test.describe("a message that came while the channel list was showing", () => {
	test.use({
		mockInstanceOptions: {
			readState: [
				{
					id: MOCK_CHANNEL_ID,
					channel_id: MOCK_CHANNEL_ID,
					last_message_id: MOCK_CHANNEL.last_message_id!,
					mention_count: 0,
				},
			],
		},
	});
	for (const [name, back] of waysBack) {
		test(`is read once ${name} shows the chat`, async ({page, mockInstance, browserName}) => {
			test.skip(
				back === swipeLeft && browserName !== "chromium",
				"requires Chromium CDP Input.dispatchTouchEvent",
			);
			await openMockChannel(page);
			await page.locator("#maintoggleicon").click();
			await expect(page.locator("#typebox")).not.toBeInViewport();
			const acks = await receive(page, mockInstance, "1500000000000000001");
			await expect(unreadRow(page)).toHaveCount(1);
			expect(acks()).toBe(0);

			await back(page);
			await expect(page.locator("#typebox")).toBeInViewport();
			await expect(unreadRow(page)).toHaveCount(0);
			await expect.poll(acks).toBe(1);
		});
	}

	test("stays unread for someone scrolled up", async ({page, mockInstance}) => {
		await openMockChannel(page);
		await page.locator("#maintoggleicon").click();
		const acks = await receive(page, mockInstance, "1500000000000000001");
		await expect(unreadRow(page)).toHaveCount(1);
		await page
			.locator(".scroller", {has: page.locator(".messagediv")})
			.evaluate((list) => (list.scrollTop -= 200));
		await page.setViewportSize({...DESKTOP.viewport, height: 300});
		await expect(page.locator("#typebox")).toBeInViewport();
		await panelSettled(page);
		await drain(page);
		await expect(unreadRow(page)).toHaveCount(1);
		expect(acks()).toBe(0);
	});
});
