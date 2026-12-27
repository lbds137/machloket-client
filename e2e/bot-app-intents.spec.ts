import {expect, type Locator, type Page} from "@playwright/test";
import {openMockChannel, authedTest as test} from "./fixtures";

test.use({viewport: {width: 1280, height: 800}});

const BROKEN_APP_ID = "1000000000000000301";
const CLEAN_APP_ID = "1000000000000000302";
// Presence limited bit (1 << 13) + Message Content limited bit (1 << 19).
const VALID_FLAGS = (1 << 13) | (1 << 19);

const INTENTS_HINT_SNIPPET = "Privileged gateway intents the bot may ask for.";
const INTENTS_UNREADABLE_SNIPPET = "The bot's current intents couldn't be loaded";

async function openDeveloperPortal(page: Page) {
	await page.locator("#settings").click();
	const nav = page.locator(".settingbuttons");
	await expect(nav).toBeVisible();
	const devPortalRow = nav.getByText("Developer portal", {exact: true});
	await devPortalRow.scrollIntoViewIfNeeded();
	await devPortalRow.click();
	await expect(page.locator(".settingsHTMLArea")).toContainText("Clean Intents Bot");
}

async function intentRowGap(area: Locator): Promise<number> {
	const hintRow = area.locator(".optionElement", {hasText: INTENTS_HINT_SNIPPET}).first();
	const presenceRow = area.locator(".optionElement", {hasText: "Presence Intent"}).first();
	await expect(hintRow).toBeVisible();
	await expect(presenceRow).toBeVisible();
	const hintBox = (await hintRow.boundingBox())!;
	const presenceBox = (await presenceRow.boundingBox())!;
	return presenceBox.y - (hintBox.y + hintBox.height);
}

test("saving a bot app whose intents were unreadable leaves no blank gap where the notice was", async ({
	page,
	mockInstance,
}) => {
	void mockInstance;

	let brokenName = "Broken Intents Bot";
	let brokenFlags = -1;

	await page.route(/\/api\/v9\/applications$/, (route) =>
		route.fulfill({
			json: [
				{id: BROKEN_APP_ID, name: brokenName, icon: null, cover_image: null, bot: true},
				{id: CLEAN_APP_ID, name: "Clean Intents Bot", icon: null, cover_image: null, bot: true},
			],
		}),
	);

	await page.route(new RegExp(`/api/v9/applications/${CLEAN_APP_ID}$`), (route) =>
		route.fulfill({
			json: {
				id: CLEAN_APP_ID,
				name: "Clean Intents Bot",
				description: "",
				icon: null,
				privacy_policy_url: "",
				terms_of_service_url: "",
				bot_public: true,
				bot_require_code_grant: false,
				bot: false,
				verify_key: "clean-key",
				flags: VALID_FLAGS,
			},
		}),
	);

	let patchCount = 0;
	await page.route(new RegExp(`/api/v9/applications/${BROKEN_APP_ID}$`), (route) => {
		if (route.request().method() === "PATCH") {
			patchCount++;
			const body = route.request().postDataJSON() as {name?: string};
			if (typeof body.name === "string") brokenName = body.name;
			brokenFlags = VALID_FLAGS;
		}
		return route.fulfill({
			json: {
				id: BROKEN_APP_ID,
				name: brokenName,
				description: "",
				icon: null,
				privacy_policy_url: "",
				terms_of_service_url: "",
				bot_public: true,
				bot_require_code_grant: false,
				bot: false,
				verify_key: "broken-key",
				flags: brokenFlags,
			},
		});
	});

	await openMockChannel(page);
	await openDeveloperPortal(page);

	const area = page.locator(".settingsHTMLArea");

	// Baseline: a clean bot form whose intents loaded on open.
	await area.getByRole("heading", {name: /Clean Intents Bot/}).click();
	const cleanGap = await intentRowGap(area);

	// Return to the Developer portal list via the breadcrumb.
	await area.locator(".settingstitle .clickable", {hasText: "Developer portal"}).click();
	await expect(area).toContainText("Broken Intents Bot");

	// Open the unreadable-intents form: warning is shown and all three toggles are locked.
	await area.getByRole("heading", {name: /Broken Intents Bot/}).click();
	await expect(area).toContainText(INTENTS_UNREADABLE_SNIPPET);
	const presenceCheckbox = area
		.locator(".optionElement", {hasText: "Presence Intent"})
		.locator('input[type="checkbox"]');
	await expect(presenceCheckbox).toBeDisabled();

	// Edit the app name and save: PATCH returns valid flags, clearing the unreadable notice.
	const nameInput = area
		.locator(".optionElement", {hasText: "Application name:"})
		.locator('input[type="text"]');
	await nameInput.fill("Recovered Intents Bot");
	await area.getByRole("button", {name: "Submit"}).click();

	await expect.poll(() => patchCount).toBe(1);
	await expect(presenceCheckbox).toBeEnabled();
	await expect(presenceCheckbox).toBeChecked();
	await expect(area).not.toContainText(INTENTS_UNREADABLE_SNIPPET);

	// The cleared notice must not leave a blank vertical gap between the hint and first checkbox.
	const afterSaveGap = await intentRowGap(area);
	expect(
		Math.abs(afterSaveGap - cleanGap),
		`gap after save (${afterSaveGap}px) should match clean form (${cleanGap}px)`,
	).toBeLessThanOrEqual(1);
});
