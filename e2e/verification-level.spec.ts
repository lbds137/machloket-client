import {expect, type Page} from "@playwright/test";
import {
	DESKTOP,
	EN,
	MOCK_CHANNEL_ID,
	MOCK_GUILD,
	MOCK_GUILD_ID,
	openMockChannel,
	authedTest as test,
} from "./fixtures";

test.use({
	...DESKTOP,
	mockInstanceOptions: {extraEveryonePermissions: ["MANAGE_GUILD"]},
});

async function stubGuildSettingsReads(page: Page) {
	await page.route(`**/api/v9/guilds/${MOCK_GUILD_ID}/widget`, (route) =>
		route.request().method() === "GET"
			? route.fulfill({status: 200, json: {enabled: false, channel_id: null}})
			: route.continue(),
	);
	await page.route(`**/api/v9/guilds/${MOCK_GUILD_ID}/templates`, (route) =>
		route.request().method() === "GET" ? route.fulfill({status: 200, json: []}) : route.continue(),
	);
}

async function openServerVerification(page: Page) {
	await expect(page.locator(".contextmenu")).toHaveCount(0);
	await page.locator("#servers .servernoti.serveropen img.servericon").click({button: "right"});
	await expect(page.locator(".contextmenu")).toBeVisible();
	await page
		.locator(".contextmenu")
		.getByRole("button", {name: EN.guild.settings, exact: true})
		.click();
	const tab = page.locator(".SettingsButton", {hasText: EN.guild.verification});
	await expect(tab).toBeVisible();
	await tab.click();
}

test("verification level picker saves only changed 0..3 values and explains the role exemption", async ({
	page,
	mockInstance,
}) => {
	void mockInstance;
	await stubGuildSettingsReads(page);
	const patches: Record<string, unknown>[] = [];
	await page.route(`**/api/v9/guilds/${MOCK_GUILD_ID}`, async (route) => {
		if (route.request().method() !== "PATCH") return route.continue();
		const body = route.request().postDataJSON() as Record<string, unknown>;
		patches.push(body);
		await route.fulfill({
			status: 200,
			json: {id: MOCK_GUILD_ID, verification_level: body.verification_level ?? 0},
		});
	});

	await openMockChannel(page);
	await openServerVerification(page);

	const area = page.locator(".settingsHTMLArea");
	await expect(area).toContainText(EN.guild.verificationExplain);
	const radios = area.locator('input[type="radio"]');
	await expect(radios).toHaveCount(4);
	await expect(radios.nth(0)).toBeChecked();

	// Unchanged form shows no save bar and sends no PATCH request.
	await expect(page.locator(".savediv")).toHaveCount(0);
	expect(patches).toEqual([]);

	// Selecting Medium (2) brings up the save bar and sends only {verification_level: 2}.
	await radios.nth(2).check();
	await page.locator(".savediv button").click();
	await expect.poll(() => patches).toEqual([{verification_level: 2}]);
});

test("old stored verification_level 4 displays as 3 and 50009 keeps unsent text in the composer", async ({
	page,
	mockInstance,
}) => {
	await stubGuildSettingsReads(page);
	const patches: Record<string, unknown>[] = [];
	await page.route(`**/api/v9/guilds/${MOCK_GUILD_ID}`, async (route) => {
		if (route.request().method() !== "PATCH") return route.continue();
		patches.push(route.request().postDataJSON() as Record<string, unknown>);
		await route.fulfill({status: 200, json: {id: MOCK_GUILD_ID, verification_level: 3}});
	});
	await page.route(`**/api/v9/channels/${MOCK_CHANNEL_ID}/messages`, async (route) => {
		if (route.request().method() !== "POST") return route.continue();
		await route.fulfill({
			status: 403,
			json: {
				code: 50009,
				message: "Channel verification level is too high for you to gain access",
			},
		});
	});

	await openMockChannel(page);
	// Update the live guild to an old stored verification_level: 4 via GUILD_UPDATE.
	mockInstance.sendGatewayEvent({
		op: 0,
		t: "GUILD_UPDATE",
		d: {
			...MOCK_GUILD.properties,
			id: MOCK_GUILD_ID,
			name: "Strict Guild",
			verification_level: 4,
			emojis: [],
			roles: MOCK_GUILD.roles,
		},
	});
	await expect(page.locator("#servertd")).toHaveAccessibleName("Strict Guild");

	// Verification settings show level 4 as High (3), never offering phone, and keep save hidden if unchanged.
	await openServerVerification(page);
	const area = page.locator(".settingsHTMLArea");
	const radios = area.locator('input[type="radio"]');
	await expect(radios).toHaveCount(4);
	await expect(radios.nth(3)).toBeChecked();
	await expect(page.locator(".savediv")).toHaveCount(0);
	expect(patches).toEqual([]);
	await page.keyboard.press("Escape");
	await expect(area).toHaveCount(0);

	// Sending a message that answers 403 50009 shows the plain level-3 sentence and keeps the draft.
	const composer = page.locator("#typebox");
	await composer.click();
	await composer.pressSequentially("unsent draft text");
	await composer.press("Enter");

	const sendError = page.locator("#realbox .sendError");
	await expect(sendError).toBeVisible();
	await expect(sendError).toHaveText(EN.guild.verificationBlocked3);
	await expect(composer).toHaveText("unsent draft text");
});
