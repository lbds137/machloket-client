import {expect, type Page} from "@playwright/test";
import {authedTest as test, openMockChannel} from "./fixtures";
import {MOCK_CHANNEL} from "./mock";

// A tablet, or a phone held sideways: a touch device whose window is too wide for the phone
// layout. The phone's full-screen views are styled for that layout only.

const WIDE = {width: 1280, height: 720};
const PHONE = {width: 412, height: 839};
/** How long drawerSwipe.ts takes any click after a swipe for the swipe's own. */
const SWIPE_CLICK_MS = 250;

const OTHER_CHANNEL: typeof MOCK_CHANNEL = {
	...MOCK_CHANNEL,
	id: "1200000000000000310",
	name: "second",
	position: 12,
	last_message_id: undefined,
};
test.use({mockInstanceOptions: {extraChannels: [OTHER_CHANNEL]}});

test.beforeEach(({mockInstance}) => {
	void mockInstance;
});

async function open(page: Page, size: typeof WIDE) {
	await page.setViewportSize(size);
	await openMockChannel(page);
}
const searchBox = (page: Page) => page.locator("#searchBox");
const memberToggle = (page: Page) => page.locator("#memberlisttoggle");
const onMarker = (page: Page) =>
	page.evaluate(
		() => !!(history.state?.machloketSearchView || history.state?.machloketMembersView),
	);

test("in a wide window the magnifier opens the search box in the header", async ({page}) => {
	await open(page, WIDE);
	await page.locator("#searchX").click();
	await expect(page.locator(".searchMeta #searchBox")).toBeVisible();
	await expect(searchBox(page)).toBeInViewport();
	expect(await onMarker(page)).toBe(false);
});

test("in a window of middling width the magnifier unfolds the box, ready to type in", async ({
	page,
}) => {
	await open(page, {width: 900, height: 420});
	await page.locator("#searchX").click();
	await expect(searchBox(page)).toBeFocused();
	await page.keyboard.type("hello");
	await expect(searchBox(page)).toHaveText("hello");
	await expect(page.locator(".searchMeta #searchBox")).toBeInViewport();
});

test("a search open on a phone goes to the header when the window turns wide", async ({page}) => {
	await open(page, PHONE);
	await page.locator("#searchX").click();
	await expect(searchBox(page)).toBeFocused();
	await page.keyboard.type("hello");
	expect(await onMarker(page)).toBe(true);

	await page.setViewportSize({width: 839, height: 412});
	await expect(page.locator(".searchMeta #searchBox")).toBeInViewport();
	await expect(searchBox(page)).toHaveText("hello");
	await expect(page.locator(".searchViewRow")).toHaveCount(0);
	await expect.poll(() => onMarker(page)).toBe(false);
});

test("in a wide window the channel's name opens no member view", async ({page}) => {
	await open(page, WIDE);
	await page.locator("#channelname").click();
	expect(await onMarker(page)).toBe(false);
});

test("in a wide window Back leaves the channel with the member list open", async ({page}) => {
	await open(page, WIDE);

	await page.locator("#channels button.channelbutton", {hasText: OTHER_CHANNEL.name}).click();
	await expect(page.locator("#channelname")).toContainText(OTHER_CHANNEL.name);
	await page.locator("#memberlisttoggleicon").click();
	await expect(memberToggle(page)).toBeChecked();
	await page.goBack();
	await expect(page.locator("#channelname")).toContainText(MOCK_CHANNEL.name);
	await expect(memberToggle(page)).toBeChecked();
});

test("a member list open in a wide window doesn't cover the chat on a phone's", async ({page}) => {
	await open(page, WIDE);
	await page.locator("#memberlisttoggleicon").click();
	const panel = page.locator("#sideContainDiv");
	await expect(panel).toBeInViewport();
	await page.setViewportSize(PHONE);
	await expect(panel).not.toBeInViewport();

	// The phone's own view still opens, and closes when the window turns wide again.
	await page.locator("#channelname").click();
	await expect(panel).toBeInViewport();
	expect(await onMarker(page)).toBe(true);
	await page.setViewportSize(WIDE);
	await expect.poll(() => onMarker(page)).toBe(false);
	await expect(page.locator("#page")).not.toHaveClass(/mobileMembersOpen/);
});

/** Drags one finger 200px to the right across the open chat. */
async function swipeRight(page: Page) {
	const cdp = await page.context().newCDPSession(page);
	const box = (await page.locator("#scrollWrap").boundingBox())!;
	const [x, y] = [box.x + 60, box.y + box.height / 2];
	await cdp.send("Input.dispatchTouchEvent", {type: "touchStart", touchPoints: [{x, y}]});
	for (let moved = 40; moved <= 200; moved += 40) {
		await cdp.send("Input.dispatchTouchEvent", {
			type: "touchMove",
			touchPoints: [{x: x + moved, y}],
		});
	}
	const dragged = await page.locator("#mainarea").evaluate((chat) => chat.style.transform);
	await cdp.send("Input.dispatchTouchEvent", {type: "touchEnd", touchPoints: []});
	return dragged;
}

test("in a wide window a right swipe leaves the chat where it is", async ({page, browserName}) => {
	test.skip(browserName !== "chromium", "requires Chromium CDP Input.dispatchTouchEvent");
	await open(page, WIDE);
	expect(await swipeRight(page)).toBe("");
	await expect(page.locator("#maintoggle")).toBeChecked();
});

test("a chat put away on a phone takes taps again once the window is wide", async ({
	page,
	browserName,
}) => {
	test.skip(browserName !== "chromium", "requires Chromium CDP Input.dispatchTouchEvent");
	await open(page, PHONE);
	expect(await swipeRight(page)).not.toBe("");
	await expect(page.locator("#maintoggle")).not.toBeChecked();

	await page.setViewportSize(WIDE);
	// One click and no retry: the bug this guards against ate only the first.
	await page.waitForTimeout(SWIPE_CLICK_MS + 50);
	await page.locator(".messagediv .username").first().click();
	await expect(page.locator(".profile, .hypoprofile").first()).toBeVisible();
});

test("in a wide window the member list starts as it was left", async ({page}) => {
	await open(page, WIDE);
	const reopen = async () => {
		await page.reload();
		await expect(page.locator("#channelname")).toContainText(MOCK_CHANNEL.name);
	};
	await expect(memberToggle(page)).not.toBeChecked();

	await page.locator("#memberlisttoggleicon").click();
	await reopen();
	await expect(memberToggle(page)).toBeChecked();

	await page.locator("#memberlisttoggleicon").click();
	await reopen();
	await expect(memberToggle(page)).not.toBeChecked();
});
