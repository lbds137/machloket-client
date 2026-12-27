import {expect} from "@playwright/test";
import {MOCK_CHANNEL_ID, MOCK_GUILD_ID, authedTest as test} from "./fixtures";
import {MOCK_USER} from "./mock";

test.use({
	mockInstanceOptions: {
		readyRequiredAction: "REQUIRE_VERIFIED_EMAIL",
	},
});

test("Confirm your email screen opens on READY required_action and closes on USER_UPDATE verified: true without reload", async ({
	page,
	mockInstance,
}) => {
	await page.goto(`/channels/${MOCK_GUILD_ID}/${MOCK_CHANNEL_ID}`);

	const screen = page.locator("#verifyEmailScreen");
	await expect(screen).toBeVisible({timeout: 15_000});
	await expect(screen.getByRole("heading", {name: "Confirm your email"})).toBeVisible();
	await expect(screen.getByRole("button", {name: "Resend email"})).toBeVisible();
	await expect(page.locator("#page")).toHaveJSProperty("inert", true);

	// Mark the document so a full page reload would wipe the flag.
	await page.evaluate(() => {
		(window as unknown as {__noReload?: boolean}).__noReload = true;
	});

	mockInstance.sendGatewayEvent({
		op: 0,
		t: "USER_UPDATE",
		d: {...MOCK_USER, verified: true},
	});

	await expect(screen).toBeHidden();
	await expect(page.locator("#page")).toHaveJSProperty("inert", false);
	await expect(page.locator(".messagediv").first()).toBeVisible();
	expect(
		await page.evaluate(() => (window as unknown as {__noReload?: boolean}).__noReload === true),
	).toBe(true);
});
