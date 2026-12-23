import {expect, type Page} from "@playwright/test";
import {DESKTOP, openMockChannel, authedTest as test} from "./fixtures";
import {MOCK_CHANNEL} from "./mock";

// Alt+Up and Alt+Down go to the channel above or below, unless something is open over the chat.

const OTHER_CHANNEL: typeof MOCK_CHANNEL = {
	...MOCK_CHANNEL,
	id: "1200000000000000298",
	name: "next-door",
	position: 9,
};

test.use({...DESKTOP, mockInstanceOptions: {extraChannels: [OTHER_CHANNEL]}});

/** Presses Alt and an arrow; says whether the page kept the press from the browser. */
async function altArrow(page: Page, key: "ArrowUp" | "ArrowDown") {
	await page.evaluate(() => {
		// On the window, so after the page's own handler on the document.
		window.addEventListener("keydown", function seen(e) {
			if (!e.key.startsWith("Arrow")) return;
			window.removeEventListener("keydown", seen);
			document.documentElement.dataset.kept = String(e.defaultPrevented);
		});
	});
	await page.keyboard.press(`Alt+${key}`);
	const kept = await page.evaluate(() => {
		const {dataset} = document.documentElement;
		const {kept} = dataset;
		delete dataset.kept;
		return kept;
	});
	expect(kept).toMatch(/true|false/);
	return kept === "true";
}

test("Alt and an arrow change the channel, but not behind a dialog", async ({
	page,
	mockInstance,
}) => {
	void mockInstance;
	await openMockChannel(page);
	const channel = () => new URL(page.url()).pathname;
	const start = channel();

	await page.locator("#settings").click();
	const settings = page.locator(".background");
	await expect(settings).toBeVisible();
	// The rule is for any field in a dialog: which settings page has one isn't the point.
	await settings.evaluate((dialog) => {
		const box = document.createElement("textarea");
		dialog.append(box);
		box.focus();
	});
	for (const key of ["ArrowDown", "ArrowUp"] as const) {
		// On macOS the browser moves the caret with these.
		expect(await altArrow(page, key), key).toBe(false);
	}
	expect(channel()).toBe(start);

	await page.keyboard.press("Escape");
	await expect(settings).toHaveCount(0);
	expect(await altArrow(page, "ArrowDown")).toBe(true);
	await expect.poll(channel).not.toBe(start);
});

test("Alt and an arrow still change the channel with a picker open", async ({
	page,
	mockInstance,
}) => {
	void mockInstance;
	await openMockChannel(page);
	const channel = () => new URL(page.url()).pathname;
	const start = channel();

	await page.locator("#emojiTB").click();
	await expect(page.locator(".emojiPicker")).toBeVisible();
	expect(await altArrow(page, "ArrowDown")).toBe(true);
	await expect.poll(channel).not.toBe(start);
});
