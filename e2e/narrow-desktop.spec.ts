import {expect} from "@playwright/test";
import {DESKTOP, authedTest as test, openMockChannel} from "./fixtures";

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
});
