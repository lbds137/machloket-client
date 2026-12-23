import {expect} from "@playwright/test";
import {DESKTOP, MOCK_CHANNEL, authedTest as test, openMockChannel} from "./fixtures";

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
