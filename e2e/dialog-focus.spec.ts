import {expect} from "@playwright/test";
import {DESKTOP, openMockChannel, authedTest as test} from "./fixtures";

// Closing a dialog hands focus back to what opened it, and the rest of that key press must not reach
// what is behind: real presses here, as the browser pairs and targets keydown and keyup itself. The
// cases are in src/webpage/dialogFocus.test.ts.
test.use(DESKTOP);

test("Escape closes a dialog, then the settings page on a second press", async ({
	page,
	mockInstance,
}) => {
	void mockInstance;
	await openMockChannel(page);
	await page.locator("#settings").click();
	await page.locator(".settingbuttons .cardLink", {hasText: "Notifications"}).first().click();
	const opener = page.getByRole("button", {name: /^Add (a )?new sound$/});
	await opener.focus();
	await page.keyboard.press("Enter");

	const dialog = page.getByRole("dialog", {name: /^Add (a )?new sound$/});
	await expect(dialog).toBeFocused();
	await page.keyboard.press("Escape");

	await expect(dialog).toHaveCount(0);
	await expect(opener).toBeFocused();
	await expect(page.locator(".settingbuttons")).toBeVisible();
	await page.keyboard.press("Escape");
	await expect(page.locator(".settingbuttons")).toHaveCount(0);
});
