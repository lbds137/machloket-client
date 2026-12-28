import {readFileSync} from "fs";
import {expect, type Page} from "@playwright/test";
import {
	EN,
	MOCK_EXPORT_FILENAME,
	MOCK_EXPORT_PASSWORD,
	MOCK_USER_EXPORT,
	MOCK_USER_ID,
	openMockChannel,
	authedTest as test,
} from "./fixtures";

test.use({viewport: {width: 1280, height: 800}});

async function openSettings(page: Page): Promise<void> {
	await openMockChannel(page);
	await page.locator("#settings").click();
	await expect(page.locator(".settingbuttons")).toBeVisible();
}

async function openPrivacyCard(page: Page) {
	await openSettings(page);
	const nav = page.locator(".settingbuttons");
	const privacyLink = nav.locator('.cardLink[data-section="Your account"]', {
		hasText: "Privacy",
	});
	await privacyLink.click();
	const card = page.locator("#card-privacy");
	await expect(card).toBeVisible();
	return card;
}

async function openExportDialog(page: Page) {
	const card = await openPrivacyCard(page);
	await card.getByRole("button", {name: "Download your data"}).click();
	const dialog = page.getByRole("dialog", {name: "Download your data"});
	await expect(dialog).toBeVisible();
	return dialog;
}

test("the nav shows each section header with its leaves in order", async ({page, mockInstance}) => {
	void mockInstance;
	await openSettings(page);

	const nav = page.locator(".settingbuttons");
	const appSettingsHeader = nav.locator('.sectionHeader[data-section="App settings"]');
	await expect(appSettingsHeader).toBeVisible();
	await expect(nav.locator('.cardLink[data-section="App settings"]')).toHaveText([
		"Appearance",
		"Notifications",
		"Chat",
		"Voice & video",
		"Accessibility",
		"Language",
	]);

	const accountHeader = nav.locator('.sectionHeader[data-section="Your account"]');
	await expect(accountHeader).toBeVisible();
	await expect(nav.locator('.cardLink[data-section="Your account"]')).toHaveText([
		"Your public profile",
		"Account settings",
		"Privacy",
		"Connections",
		"Authorized Apps",
		"Manage sessions",
		"Account deletion",
	]);
});

test("Download your data prompts for password and saves the exported JSON", async ({
	page,
	mockInstance,
}) => {
	void mockInstance;
	const dialog = await openExportDialog(page);
	await dialog.getByLabel(EN.localuser["password:"], {exact: true}).fill(MOCK_EXPORT_PASSWORD);

	const downloadPromise = page.waitForEvent("download");
	await dialog.getByRole("button", {name: "Download your data"}).click();
	const download = await downloadPromise;

	expect(download.suggestedFilename()).toBe(MOCK_EXPORT_FILENAME);
	const filePath = await download.path();
	expect(filePath).not.toBeNull();
	const parsed = JSON.parse(readFileSync(filePath!, "utf-8"));
	expect(parsed).toEqual(MOCK_USER_EXPORT);
	await expect(dialog).toBeHidden();
});

test("missing or wrong password shows an inline field error and keeps the export dialog open", async ({
	page,
	mockInstance,
}) => {
	void mockInstance;
	const dialog = await openExportDialog(page);

	let downloaded = false;
	page.on("download", () => {
		downloaded = true;
	});

	await dialog.getByRole("button", {name: "Download your data"}).click();
	await expect(dialog.locator(".suberrora")).toContainText("This field is required");
	expect(downloaded).toBe(false);

	await dialog.getByLabel(EN.localuser["password:"], {exact: true}).fill("wrong-password");
	await dialog.getByRole("button", {name: "Download your data"}).click();
	await expect(dialog.locator(".suberrora")).toContainText("Password does not match.");
	await expect(dialog).toBeVisible();
	expect(downloaded).toBe(false);
});

test("a 60003 export challenge opens the second-factor prompt and retries with the header", async ({
	page,
	mockInstance,
}) => {
	void mockInstance;
	let exportCalls = 0;
	let sawMfaHeader = "";
	await page.route("**/api/v9/users/@me/export", (route) => {
		exportCalls++;
		const auth = route.request().headers()["x-discord-mfa-authorization"] ?? "";
		if (!auth) {
			return route.fulfill({
				status: 400,
				contentType: "application/json",
				body: JSON.stringify({code: 60003, message: "Multi-factor authentication required"}),
			});
		}
		sawMfaHeader = auth;
		return route.fulfill({
			status: 200,
			contentType: "application/json",
			headers: {"Content-Disposition": `attachment; filename="${MOCK_EXPORT_FILENAME}"`},
			body: JSON.stringify(MOCK_USER_EXPORT),
		});
	});
	await page.route("**/api/v9/users/@me/mfa/totp", (route) =>
		route.fulfill({
			status: 200,
			contentType: "application/json",
			body: JSON.stringify({token: "mfa-proof-export"}),
		}),
	);

	// Default mock starts with mfa_enabled: false; flip it on so mfaRetry prompts for TOTP.
	const card = await openPrivacyCard(page);
	mockInstance.sendGatewayEvent({
		op: 0,
		t: "USER_UPDATE",
		d: {id: MOCK_USER_ID, mfa_enabled: true},
	});
	await card.getByRole("button", {name: "Download your data"}).click();
	const dialog = page.getByRole("dialog", {name: "Download your data"});
	await expect(dialog).toBeVisible();
	await dialog.getByLabel(EN.localuser["password:"], {exact: true}).fill(MOCK_EXPORT_PASSWORD);
	await dialog.getByRole("button", {name: "Download your data"}).click();

	const totpDialog = page.locator(".aboveOverlay[role='dialog']");
	await expect(totpDialog).toBeVisible();
	await totpDialog.locator("input").fill("123456");

	const downloadPromise = page.waitForEvent("download");
	await totpDialog.getByRole("button", {name: String(EN.submit)}).click();
	const download = await downloadPromise;

	expect(exportCalls).toBe(2);
	expect(sawMfaHeader).toBe("mfa-proof-export");
	expect(download.suggestedFilename()).toBe(MOCK_EXPORT_FILENAME);
	await expect(dialog).toBeHidden();
});

test("a 405 on POST export falls back to GET and saves the JSON", async ({page, mockInstance}) => {
	void mockInstance;
	const methods: string[] = [];
	await page.route("**/api/v9/users/@me/export", (route) => {
		const method = route.request().method();
		methods.push(method);
		if (method === "POST") {
			return route.fulfill({
				status: 405,
				contentType: "application/json",
				body: JSON.stringify({message: "Method Not Allowed"}),
			});
		}
		return route.fulfill({
			status: 200,
			contentType: "application/json",
			headers: {"Content-Disposition": `attachment; filename="${MOCK_EXPORT_FILENAME}"`},
			body: JSON.stringify(MOCK_USER_EXPORT),
		});
	});

	const dialog = await openExportDialog(page);
	const downloadPromise = page.waitForEvent("download");
	await dialog.getByRole("button", {name: "Download your data"}).click();
	const download = await downloadPromise;

	expect(methods).toEqual(["POST", "GET"]);
	expect(download.suggestedFilename()).toBe(MOCK_EXPORT_FILENAME);
	await expect(dialog).toBeHidden();
});

test("a 500 on export shows the refusal line and triggers no download", async ({
	page,
	mockInstance,
}) => {
	void mockInstance;
	const dialog = await openExportDialog(page);

	await page.route("**/api/v9/users/@me/export", (route) =>
		route.fulfill({
			status: 500,
			contentType: "application/json",
			body: JSON.stringify({message: "boom"}),
		}),
	);

	let downloaded = false;
	page.on("download", () => {
		downloaded = true;
	});

	await dialog.getByLabel(EN.localuser["password:"], {exact: true}).fill(MOCK_EXPORT_PASSWORD);
	await dialog.getByRole("button", {name: "Download your data"}).click();
	const refusal = dialog.locator(".dataExportRefusal");
	await expect(refusal).toBeVisible();
	await expect(refusal).toContainText("That didn't go through (boom). Try again in a moment.");
	expect(downloaded).toBe(false);
});

test("an aborted export request shows the offline refusal line and triggers no download", async ({
	page,
	mockInstance,
}) => {
	void mockInstance;
	const dialog = await openExportDialog(page);

	await page.route("**/api/v9/users/@me/export", (route) => route.abort("failed"));

	let downloaded = false;
	page.on("download", () => {
		downloaded = true;
	});

	await dialog.getByLabel(EN.localuser["password:"], {exact: true}).fill(MOCK_EXPORT_PASSWORD);
	await dialog.getByRole("button", {name: "Download your data"}).click();
	const refusal = dialog.locator(".dataExportRefusal");
	await expect(refusal).toBeVisible();
	await expect(refusal).toContainText("That didn't go through (offline). Try again in a moment.");
	expect(downloaded).toBe(false);
});

test("sensitive-content selects persist across page reload", async ({page, mockInstance}) => {
	void mockInstance;
	const card = await openPrivacyCard(page);

	const spoilersSelect = card
		.locator(".optionElement", {hasText: "Spoiler-tagged content"})
		.locator("select");
	const nsfwSelect = card.locator(".optionElement", {hasText: "NSFW content"}).locator("select");

	await expect(spoilersSelect).toHaveValue("Blur");
	await expect(nsfwSelect).toHaveValue("Blur");

	await spoilersSelect.selectOption({label: "Blur"});
	await nsfwSelect.selectOption({label: "Blur"});
	await expect(spoilersSelect).toHaveValue("Blur");
	await expect(nsfwSelect).toHaveValue("Blur");

	await page.reload();
	await expect(page.locator("#loading")).toHaveClass(/doneloading/, {timeout: 15_000});
	await page.locator("#settings").click();
	await page
		.locator('.settingbuttons .cardLink[data-section="Your account"]', {hasText: "Privacy"})
		.click();

	const reloadedCard = page.locator("#card-privacy");
	await expect(
		reloadedCard.locator(".optionElement", {hasText: "Spoiler-tagged content"}).locator("select"),
	).toHaveValue("Blur");
	await expect(
		reloadedCard.locator(".optionElement", {hasText: "NSFW content"}).locator("select"),
	).toHaveValue("Blur");
});

test("searching a query that matches only the Privacy leaf keeps the Your account header visible", async ({
	page,
	mockInstance,
}) => {
	void mockInstance;
	await openSettings(page);

	const nav = page.locator(".settingbuttons");
	const search = nav.getByPlaceholder("Search settings");
	const accountHeader = nav.locator('.sectionHeader[data-section="Your account"]');
	const appSettingsHeader = nav.locator('.sectionHeader[data-section="App settings"]');
	const privacyLink = nav.locator('.cardLink[data-section="Your account"]', {
		hasText: "Privacy",
	});
	const accountSettingsLink = nav.locator('.cardLink[data-section="Your account"]', {
		hasText: "Account settings",
	});

	await search.fill("download");
	await expect(privacyLink).toBeVisible();
	await expect(accountHeader).toBeVisible();
	await expect(accountSettingsLink).toBeHidden();
	await expect(appSettingsHeader).toBeHidden();
});
