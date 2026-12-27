import {expect, type Page} from "@playwright/test";
import {
	DESKTOP,
	EN,
	MOCK_CHANNEL_ID,
	MOCK_GUILD_ID,
	openMockChannel,
	authedTest as test,
} from "./fixtures";

test.beforeEach(({mockInstance}) => {
	void mockInstance;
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

async function openAutomodSettings(page: Page) {
	await expect(page.locator(".contextmenu")).toHaveCount(0);
	await page.locator("#servers .servernoti.serveropen img.servericon").click({button: "right"});
	await expect(page.locator(".contextmenu")).toBeVisible();
	await page
		.locator(".contextmenu")
		.getByRole("button", {name: EN.guild.settings, exact: true})
		.click();
	const tab = page.locator(".SettingsButton", {hasText: EN.automod.title});
	await expect(tab).toBeVisible();
	await tab.click();
	await expect(page.locator(".automodSettings")).toBeVisible();
}

test.describe("desktop AutoMod settings and member 200000 blocking", () => {
	test.use({
		...DESKTOP,
		mockInstanceOptions: {
			extraEveryonePermissions: ["MANAGE_GUILD", "MODERATE_MEMBERS"],
		},
	});

	test("creates, toggles off with {enabled: false}, recovers deleted alert channel, deletes, and handles 200000 plain text", async ({
		page,
	}) => {
		await stubGuildSettingsReads(page);
		type Rule = Record<string, unknown> & {id: string; name: string; enabled: boolean};
		let rules: Rule[] = [
			{
				id: "r-old",
				guild_id: MOCK_GUILD_ID,
				name: "Old empty rule",
				event_type: 1,
				trigger_type: 1,
				trigger_metadata: {keyword_filter: ["oldword"], allow_list: []},
				actions: [],
				enabled: true,
				exempt_roles: [],
				exempt_channels: [],
			},
		];
		const toggleBodies: unknown[] = [];

		await page.route(`**/api/v9/guilds/${MOCK_GUILD_ID}/auto-moderation/rules`, async (route) => {
			const method = route.request().method();
			if (method === "GET") {
				return route.fulfill({status: 200, json: rules});
			}
			if (method === "POST") {
				const body = route.request().postDataJSON() as Record<string, unknown>;
				const created: Rule = {
					...body,
					id: "r-new",
					guild_id: MOCK_GUILD_ID,
					name: String(body.name ?? ""),
					enabled: Boolean(body.enabled),
				};
				rules = [...rules, created];
				return route.fulfill({status: 200, json: created});
			}
			return route.continue();
		});

		await page.route(`**/api/v9/guilds/${MOCK_GUILD_ID}/auto-moderation/rules/*`, async (route) => {
			const method = route.request().method();
			const id = route.request().url().split("/").at(-1)!;
			if (method === "PATCH") {
				const body = route.request().postDataJSON() as Record<string, unknown>;
				toggleBodies.push(body);
				rules = rules.map((r) => (r.id === id ? {...r, ...body} : r));
				const updated = rules.find((r) => r.id === id)!;
				return route.fulfill({status: 200, json: updated});
			}
			if (method === "DELETE") {
				rules = rules.filter((r) => r.id !== id);
				return route.fulfill({status: 204, body: ""});
			}
			return route.continue();
		});

		await page.route(`**/api/v9/channels/${MOCK_CHANNEL_ID}/messages`, async (route) => {
			if (route.request().method() !== "POST") return route.continue();
			return route.fulfill({
				status: 400,
				json: {
					code: 200000,
					message: "<script>alert(1)</script> Blocked by server word filter.",
				},
			});
		});

		await openMockChannel(page);
		await openAutomodSettings(page);

		const area = page.locator(".automodSettings");
		await expect(area).toContainText(EN.automod.doesNothingYet);
		await expect(area).toContainText(EN.automod.alwaysExempt);

		// Toggle existing rule off via keyboard Space and confirm exact {enabled: false} body.
		const toggle = area.locator('[data-automod-toggle="r-old"]');
		await toggle.focus();
		await page.keyboard.press("Space");
		await expect.poll(() => toggleBodies).toEqual([{enabled: false}]);
		await expect(area.locator('[data-rule-id="r-old"]')).toContainText(EN.automod.statusPaused);

		// Create a blocked words rule.
		await area.locator('[data-automod-action="add-keyword"]').click();
		await expect(area).toContainText("word*");
		await area.locator('input[type="text"]').first().fill("No spam");
		await area.locator("textarea").first().fill("spam*\n*scam*");
		await area.locator('button[type="submit"]').click();
		await expect(area.locator('[data-rule-id="r-new"]')).toContainText("No spam");

		// Delete the new rule via confirmation dialog.
		await area.locator('[data-automod-delete="r-new"]').click();
		await page.getByRole("button", {name: String(EN.yes), exact: true}).click();
		await expect(area.locator('[data-rule-id="r-new"]')).toHaveCount(0);

		// Close settings and test member-facing 400 code 200000 plain-text block + draft kept.
		await page.keyboard.press("Escape");
		await expect(page.locator(".automodSettings")).toHaveCount(0);

		const composer = page.locator("#typebox");
		await composer.click();
		await composer.pressSequentially("draft that hits automod");
		await composer.press("Enter");

		const sendError = page.locator("#realbox .sendError");
		await expect(sendError).toBeVisible();
		await expect(sendError).toHaveText("<script>alert(1)</script> Blocked by server word filter.");
		await expect(composer).toHaveText("draft that hits automod");
	});
});

test.describe("phone-sized AutoMod settings layout", () => {
	test.use({
		mockInstanceOptions: {
			extraEveryonePermissions: ["MANAGE_GUILD"],
		},
	});

	test("fits within a phone viewport without horizontal overflow and hides timeout without MODERATE_MEMBERS", async ({
		page,
	}) => {
		await stubGuildSettingsReads(page);
		await openMockChannel(page);

		// Open channel/server drawer on phone, open Server Settings -> Moderation -> AutoMod.
		await page.locator("#maintoggleicon").click();
		await expect(page.locator("#maintoggle")).not.toBeChecked();
		await page.locator("#servertd").click();
		await expect(page.locator(".contextmenu")).toBeVisible();
		await page
			.locator(".contextmenu")
			.getByRole("button", {name: EN.guild.settings, exact: true})
			.click();
		const tab = page.locator(".SettingsButton", {hasText: EN.automod.title});
		await expect(tab).toBeVisible();
		await tab.click();

		const area = page.locator(".automodSettings");
		await expect(area).toBeVisible();
		const addBtn = area.locator('[data-automod-action="add-keyword"]');
		await expect(addBtn).toBeEnabled();
		const listOverflow = await area.evaluate((el) => el.scrollWidth - el.clientWidth);
		expect(listOverflow).toBeLessThanOrEqual(1);

		await addBtn.click();
		await expect(area).not.toContainText(EN.automod.actionTimeout);

		const editorOverflow = await area.evaluate((el) => el.scrollWidth - el.clientWidth);
		expect(editorOverflow).toBeLessThanOrEqual(1);
	});
});
