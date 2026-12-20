import {expect} from "@playwright/test";
import {EN, openMockChannel, authedTest as test} from "./fixtures";
import {MOCK_AUTHORIZED_APPS, MOCK_OAUTH2_APP_NAME, MOCK_OAUTH2_CLIENT_ID} from "./mock";

const OAUTH2_STRINGS = EN.oauth2 as unknown as {
	authorizedAppsTitle: string;
	authorizedAppsEmpty: string;
	deauthorize: string;
	scopes: Record<string, {title: string; desc: string}>;
};

test.use({
	viewport: {width: 1280, height: 800},
	mockInstanceOptions: {authorizedApps: MOCK_AUTHORIZED_APPS},
});

test("Authorized Apps loads lazily in User Settings, lists scopes, and deauthorizes into empty state", async ({
	page,
	mockInstance,
}) => {
	await openMockChannel(page);
	await page.locator("#settings").click();
	await expect(page.locator(".settingbuttons")).toBeVisible();

	// Opening Settings lands on App settings; /oauth2/tokens must not fetch until Your account opens.
	expect(
		mockInstance.capturedRequests.filter((r) => r.pathname === "/api/v9/oauth2/tokens"),
	).toHaveLength(0);

	await page
		.locator('.settingbuttons .cardLink[data-section="Your account"]', {
			hasText: OAUTH2_STRINGS.authorizedAppsTitle,
		})
		.click();

	const card = page.locator("#card-authorized-apps");
	await expect(card).toBeVisible();
	const appCard = card.locator(".oauthAuthAppCard");
	await expect(appCard).toHaveCount(1);
	await expect(appCard.locator(".oauthAuthAppName")).toHaveText(MOCK_OAUTH2_APP_NAME);
	await expect(appCard.locator(".oauthAuthAppDesc")).toHaveText(
		"Playwright mock OAuth2 application",
	);
	await expect(appCard.locator(".oauthAuthAppScopeChip")).toHaveText([
		OAUTH2_STRINGS.scopes.identify.title,
		OAUTH2_STRINGS.scopes.email.title,
	]);
	await expect(appCard.locator(".oauthAuthAppExpires")).toContainText("2027");

	// Deauthorize asks for confirmation first; cancelling leaves the app intact without DELETE.
	const deauthBtn = appCard.getByRole("button", {name: new RegExp(MOCK_OAUTH2_APP_NAME)});
	await deauthBtn.click();
	const confirmDialog = page.locator(".oauthDeauthorizeDialog");
	await expect(confirmDialog).toBeVisible();
	await expect(confirmDialog).toContainText(MOCK_OAUTH2_APP_NAME);
	await confirmDialog.locator(".oauthDeauthorizeCancelButton").click();
	await expect(confirmDialog).toHaveCount(0);
	await expect(appCard).toHaveCount(1);
	expect(
		mockInstance.capturedRequests.filter(
			(r) =>
				r.method === "DELETE" && r.pathname === `/api/v9/oauth2/tokens/${MOCK_OAUTH2_CLIENT_ID}`,
		),
	).toHaveLength(0);

	// Confirming sends DELETE /api/v9/oauth2/tokens/:id and transitions to empty state.
	await deauthBtn.click();
	await expect(confirmDialog).toBeVisible();
	await confirmDialog.locator(".oauthDeauthorizeConfirmButton").click();

	await expect(appCard).toHaveCount(0);
	await expect(card.locator(".oauthAuthAppsStatus")).toHaveText(OAUTH2_STRINGS.authorizedAppsEmpty);
	expect(
		mockInstance.capturedRequests.filter(
			(r) =>
				r.method === "DELETE" && r.pathname === `/api/v9/oauth2/tokens/${MOCK_OAUTH2_CLIENT_ID}`,
		),
	).toHaveLength(1);
});

test("deauthorize server refusal renders inline alert and keeps the app card actionable", async ({
	page,
	mockInstance,
}) => {
	void mockInstance;
	await page.route(`**/api/v9/oauth2/tokens/${MOCK_OAUTH2_CLIENT_ID}`, (route) => {
		if (route.request().method() === "DELETE") {
			return route.fulfill({
				status: 500,
				contentType: "application/json; charset=utf-8",
				body: JSON.stringify({message: "Cannot revoke right now"}),
			});
		}
		return route.fallback();
	});

	await openMockChannel(page);
	await page.locator("#settings").click();
	await page
		.locator('.settingbuttons .cardLink[data-section="Your account"]', {
			hasText: OAUTH2_STRINGS.authorizedAppsTitle,
		})
		.click();

	const card = page.locator("#card-authorized-apps");
	const appCard = card.locator(".oauthAuthAppCard");
	await expect(appCard).toHaveCount(1);

	const deauthBtn = appCard.getByRole("button", {name: new RegExp(MOCK_OAUTH2_APP_NAME)});
	await deauthBtn.click();
	await page.locator(".oauthDeauthorizeDialog .oauthDeauthorizeConfirmButton").click();

	const alert = card.locator(".oauthAuthAppsError");
	await expect(alert).toBeVisible();
	await expect(alert).toContainText("Cannot revoke right now");
	await expect(appCard).toHaveCount(1);
	await expect(deauthBtn).toBeEnabled();
	await expect(deauthBtn).toHaveText(OAUTH2_STRINGS.deauthorize);
});
