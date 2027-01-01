import {expect, type Page} from "@playwright/test";
import {MOCK_CHANNEL_ID, MOCK_GUILD_ID, openMockChannel, authedTest as test} from "./fixtures";

test.use({viewport: {width: 1280, height: 800}});

test.beforeEach(({mockInstance}) => {
	// mount the mock's routes; the handle stays unread
	void mockInstance;
});

async function openSettingsCard(page: Page, section: string, cardLabel: string, cardId: string) {
	await page.locator("#settings").click();
	await expect(page.locator(".settingbuttons")).toBeVisible();
	await page
		.locator(`.settingbuttons .cardLink[data-section="${section}"]`, {hasText: cardLabel})
		.click();
	const card = page.locator(cardId);
	await expect(card).toBeVisible();
	return card;
}

test("theme change in Appearance updates body theme class and persists across a reboot", async ({
	page,
}) => {
	await openMockChannel(page);
	await expect(page.locator("body")).toHaveClass(/\bBetMidrash-theme\b/);

	const appearance = await openSettingsCard(page, "App settings", "Appearance", "#card-appearance");
	const themeSelect = appearance
		.locator(".optionElement")
		.filter({has: page.locator("span", {hasText: /^Theme$/})})
		.locator("select");
	await expect(themeSelect).toHaveValue("BetMidrash");

	await themeSelect.selectOption({label: "Light"});
	await page.locator(".savediv button").click();
	await expect(page.locator("body")).toHaveClass(/\bLight-theme\b/);
	await expect(page.locator("body")).not.toHaveClass(/\bBetMidrash-theme\b/);

	// Re-boot through a channel deep link: a plain reload keeps the settings URL and parks the
	// guild view half-booted (settings-content-controls.spec.ts).
	await page.goto(`/channels/${MOCK_GUILD_ID}/${MOCK_CHANNEL_ID}`);
	await expect(page.locator("#loading")).toHaveClass(/doneloading/, {timeout: 15_000});
	await expect(page.locator("body")).toHaveClass(/\bLight-theme\b/);
	await expect(page.locator("body")).not.toHaveClass(/\bBetMidrash-theme\b/);
});

test("fresh boot with light OS scheme defaults to BetMidrash-Light without overwriting saved choices", async ({
	page,
}) => {
	await page.emulateMedia({colorScheme: "light"});
	await openMockChannel(page);
	await expect(page.locator("body")).toHaveClass(/\bBetMidrash-Light-theme\b/);

	await page.evaluate(() => {
		localStorage.setItem("userPreferences", JSON.stringify({version: 2, theme: "Onyx"}));
	});
	await page.goto(`/channels/${MOCK_GUILD_ID}/${MOCK_CHANNEL_ID}`);
	await expect(page.locator("#loading")).toHaveClass(/doneloading/, {timeout: 15_000});
	await expect(page.locator("body")).toHaveClass(/\bOnyx-theme\b/);
	await expect(page.locator("body")).not.toHaveClass(/\bBetMidrash-Light-theme\b/);
});

test("Privacy spoiler Block selection survives a subsequent preference write and reload", async ({
	page,
}) => {
	await openMockChannel(page);

	const privacy = await openSettingsCard(page, "Your account", "Privacy", "#card-privacy");
	const spoilersSelect = privacy
		.locator(".optionElement", {hasText: "Spoiler-tagged content"})
		.locator("select");
	await spoilersSelect.selectOption({label: "Block"});
	await expect(spoilersSelect).toHaveValue("Block");

	await page
		.locator('.settingbuttons .cardLink[data-section="App settings"]', {hasText: "Appearance"})
		.click();
	const appearance = page.locator("#card-appearance");
	await expect(appearance).toBeVisible();
	const accentInput = appearance
		.locator(".optionElement", {hasText: "Primary accent color:"})
		.locator('input[type="color"]');
	await accentInput.fill("#123456");
	const secondaryInput = appearance
		.locator(".optionElement", {hasText: "Secondary accent color:"})
		.locator('input[type="color"]');
	await secondaryInput.fill("#abcdef");
	await page.locator(".savediv button").click();
	await expect(page.locator("html")).toHaveAttribute("style", /--accent-color:\s*#123456/);
	await expect(page.locator("html")).toHaveAttribute("style", /--accent-secondary:\s*#abcdef/);

	// Re-boot through a channel deep link: a plain reload keeps the settings URL and parks the
	// guild view half-booted (settings-content-controls.spec.ts).
	await page.goto(`/channels/${MOCK_GUILD_ID}/${MOCK_CHANNEL_ID}`);
	await expect(page.locator("#loading")).toHaveClass(/doneloading/, {timeout: 15_000});
	await expect(page.locator("html")).toHaveAttribute("style", /--accent-color:\s*#123456/);
	await expect(page.locator("html")).toHaveAttribute("style", /--accent-secondary:\s*#abcdef/);

	const reloadedPrivacy = await openSettingsCard(page, "Your account", "Privacy", "#card-privacy");
	const reloadedSpoilers = reloadedPrivacy
		.locator(".optionElement", {hasText: "Spoiler-tagged content"})
		.locator("select");
	await expect(reloadedSpoilers).toHaveValue("Block");
});
