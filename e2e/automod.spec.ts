import {expect, type Page} from "@playwright/test";
import {
	DESKTOP,
	EN,
	MOCK_CHANNEL_ID,
	MOCK_GUILD_ID,
	openMockChannel,
	authedTest as test,
} from "./fixtures";
import {MOCK_USER} from "./mock";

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

	test("creates, toggles off with {enabled: false}, and deletes an AutoMod rule", async ({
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

		// Close settings.
		await page.keyboard.press("Escape");
		await expect(page.locator(".automodSettings")).toHaveCount(0);
	});

	test("shows plain-text 400 code 200000 AutoMod refusal and keeps composer draft", async ({
		page,
	}) => {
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

function automodAlertMessages() {
	const offendingUser = {
		id: "1200000000000000099",
		username: "noisyuser",
		discriminator: "0001",
		avatar: null,
		bot: false,
		public_flags: 0,
	};
	const ts = "2026-12-27T18:00:00.000Z";
	// Newest-first, matching GET /channels/:id/messages and MOCK_MESSAGES.
	return [
		{
			id: "1300000000000000002",
			type: 24,
			channel_id: MOCK_CHANNEL_ID,
			author: {
				id: MOCK_USER.id,
				username: MOCK_USER.username,
				discriminator: MOCK_USER.discriminator,
				avatar: MOCK_USER.avatar,
				bot: MOCK_USER.bot,
				public_flags: MOCK_USER.public_flags,
			},
			content: "",
			timestamp: "2026-12-27T18:01:00.000Z",
			edited_timestamp: null,
			tts: false,
			mention_everyone: false,
			mentions: [],
			mention_roles: [],
			attachments: [],
			embeds: [
				{
					type: "auto_moderation_message",
					description: "badword <img src=x onerror=alert(1)>",
					fields: [
						{name: "rule_name", value: "Block bad words"},
						{name: "channel_id", value: MOCK_CHANNEL_ID},
						{name: "decision_id", value: "dec-999"},
						{name: "keyword", value: "badword"},
						{name: "keyword_matched_content", value: "badword"},
						{name: "timeout_duration", value: "300"},
						{name: "decision_outcome", value: "blocked"},
					],
				},
			],
			pinned: false,
		},
		{
			id: "1300000000000000001",
			type: 0,
			channel_id: MOCK_CHANNEL_ID,
			author: offendingUser,
			content: "spoof attempt",
			timestamp: ts,
			edited_timestamp: null,
			tts: false,
			mention_everyone: false,
			mentions: [],
			mention_roles: [],
			attachments: [],
			embeds: [
				{
					type: "auto_moderation_message",
					description: "Fake blocked message",
					fields: [
						{name: "rule_name", value: "Fake Rule"},
						{name: "channel_id", value: MOCK_CHANNEL_ID},
						{name: "decision_outcome", value: "blocked"},
					],
				},
			],
			pinned: false,
		},
	];
}

test.describe("AutoMod alert notice (type 24) permissions and spoof resistance", () => {
	test.use({
		...DESKTOP,
		mockInstanceOptions: {
			messages: automodAlertMessages(),
		},
	});

	test("renders only type 24 as a notice, hides Delete from the author without MANAGE_MESSAGES, and rejects spoofed type 0 embeds", async ({
		page,
	}) => {
		await openMockChannel(page);
		const notices = page.locator(".automodNotice");
		await expect(notices).toHaveCount(1);
		const notice = notices.first();
		await expect(notice).toHaveAttribute("data-outcome", "blocked");
		await expect(notice).toContainText(EN.automod.title);
		await expect(notice).toContainText(EN.automod.alertOutcomeBlocked);
		await expect(notice).toContainText("Block bad words");
		await expect(notice).toContainText("badword <img src=x onerror=alert(1)>");
		await expect(notice.locator("img")).toHaveCount(0);
		await expect(notice).toContainText("dec-999");

		// Author without MANAGE_MESSAGES sees no Delete button on the notice or in its context menu.
		await expect(notice.locator(".automodNoticeBtnDanger")).toHaveCount(0);
		await notice.click({button: "right"});
		await expect(page.locator(".contextmenu")).toBeVisible();
		await expect(
			page.locator(".contextmenu").getByRole("button", {name: EN.message.edit, exact: true}),
		).toHaveCount(0);
		await expect(
			page.locator(".contextmenu").getByRole("button", {name: EN.message.delete, exact: true}),
		).toHaveCount(0);
	});
});

test.describe("AutoMod alert notice (type 24) moderator delete and phone layout", () => {
	test.use({
		mockInstanceOptions: {
			extraEveryonePermissions: ["MANAGE_MESSAGES"],
			messages: automodAlertMessages(),
		},
	});

	test("fits a phone viewport without horizontal overflow and exposes keyboard-accessible Delete with MANAGE_MESSAGES", async ({
		page,
	}) => {
		await openMockChannel(page);
		const notice = page.locator(".automodNotice");
		await expect(notice).toHaveCount(1);

		const overflow = await notice.evaluate((el) => {
			const pane = document.getElementById("channelw");
			return {
				notice: el.scrollWidth - el.clientWidth,
				pane: pane ? pane.scrollWidth - pane.clientWidth : null,
				doc: document.documentElement.scrollWidth - window.innerWidth,
			};
		});
		expect(overflow.notice).toBeLessThanOrEqual(1);
		expect(overflow.pane, "#channelw pane missing").not.toBeNull();
		expect(overflow.pane!).toBeLessThanOrEqual(1);
		expect(overflow.doc).toBeLessThanOrEqual(1);

		const deleteBtn = notice.getByRole("button", {name: EN.automod.alertDelete, exact: true});
		await expect(deleteBtn).toBeVisible();
		const box = await deleteBtn.boundingBox();
		expect(box).not.toBeNull();
		expect(box!.height).toBeGreaterThanOrEqual(44);

		// Keyboard activation opens the delete confirmation dialog.
		await deleteBtn.focus();
		await expect(deleteBtn).toBeFocused();
		await page.keyboard.press("Enter");
		await expect(page.getByRole("button", {name: String(EN.yes), exact: true})).toBeVisible();
	});
});
