import {expect} from "@playwright/test";
import {
	type CapturedRequest,
	EN,
	expectRequests,
	openMockChannel,
	MOCK_INSTANCE_ORIGIN,
	MOCK_OAUTH2_APP_NAME,
	MOCK_OAUTH2_CLIENT_ID,
	MOCK_OAUTH2_REDIRECT_URI,
	MOCK_TOKEN,
	authedTest,
	test,
} from "./fixtures";

const OAUTH2_STRINGS = EN.oauth2 as unknown as {
	signInButton: string;
	scopes: Record<string, {title: string; desc: string}>;
};

function buildAuthorizeUrl(overrides?: {redirectUri?: string; state?: string; scope?: string}) {
	const params = new URLSearchParams({
		response_type: "code",
		client_id: MOCK_OAUTH2_CLIENT_ID,
		redirect_uri: overrides?.redirectUri ?? MOCK_OAUTH2_REDIRECT_URI,
		scope: overrides?.scope ?? "identify email",
		instance: MOCK_INSTANCE_ORIGIN,
	});
	if (overrides?.state) params.set("state", overrides.state);
	return `/oauth2/authorize?${params.toString()}`;
}

test("signed-out visitor logs in through goback, reviews scopes, and approves into the callback", async ({
	page,
	mockInstance,
}) => {
	await page.route(`${MOCK_OAUTH2_REDIRECT_URI}*`, (route) =>
		route.fulfill({
			status: 200,
			contentType: "text/html; charset=utf-8",
			body: "<!doctype html><html><body><p id='cb'>OAuth2 callback landed</p></body></html>",
		}),
	);

	const authPath = buildAuthorizeUrl({state: "state-approve"});
	await page.goto(authPath);

	// Signed-out state: prompts for login and does not hit /oauth2/authorize yet.
	await expect(page.locator("#AcceptInvite")).toHaveText(OAUTH2_STRINGS.signInButton);
	expect(
		mockInstance.capturedRequests.filter((r) => r.pathname === "/api/v9/oauth2/authorize"),
	).toHaveLength(0);

	// Clicking Sign in carries goback + instance to /login.
	await page.locator("#AcceptInvite").click();
	await expect(page).toHaveURL(/\/login\?/);
	const loginUrl = new URL(page.url());
	expect(loginUrl.searchParams.get("instance")).toBe(MOCK_INSTANCE_ORIGIN);
	expect(loginUrl.searchParams.get("goback")).toContain("/oauth2/authorize?");

	// Complete login; goback returns straight to /oauth2/authorize without gateway READY.
	const loginForm = page.locator(".FormSettings", {
		has: page.getByRole("button", {name: "Login", exact: true}),
	});
	const loginSubmit = loginForm.getByRole("button", {name: "Login", exact: true});
	await expect(loginSubmit).toBeEnabled();
	await loginForm
		.locator(".optionElement", {has: page.getByText("Email:", {exact: true})})
		.locator("input")
		.fill("testuser@example.test");
	await loginForm
		.locator(".optionElement", {has: page.getByText("Password:", {exact: true})})
		.locator("input")
		.fill("e2e-mock-password");
	await loginSubmit.click();

	// Consent screen loads with server-validated app, scopes, redirect notice, and account.
	await expect(page).toHaveURL(/\/oauth2\/authorize\?/);
	await expect(page.locator("#invitename")).toContainText(MOCK_OAUTH2_APP_NAME);
	await expect(page.locator("#invitedescription")).toHaveText("A test OAuth2 application.");
	await expect(page.locator(".oauthAccountName")).toHaveText("testuser");
	await expect(page.locator(".oauthScopeList")).toContainText(OAUTH2_STRINGS.scopes.identify.title);
	await expect(page.locator(".oauthScopeList")).toContainText(OAUTH2_STRINGS.scopes.email.title);
	await expect(page.locator(".oauthRedirectInfo")).toContainText(MOCK_OAUTH2_REDIRECT_URI);

	const isApprovePost = (req: CapturedRequest) =>
		req.method === "POST" && req.pathname === "/api/v9/oauth2/authorize";
	await page.locator("#AcceptInvite").click();

	const [post] = await expectRequests(mockInstance, isApprovePost, 1);
	expect(post.authorization).toBe(MOCK_TOKEN);
	expect(post.body).toEqual({authorize: true});
	expect(new URL(post.url).searchParams.has("instance")).toBe(false);

	await expect(page).toHaveURL(/\/oauth2-e2e-callback\?/);
	const landed = new URL(page.url());
	expect(landed.searchParams.get("code")).toBe("e2e-mock-code");
	expect(landed.searchParams.get("state")).toBe("state-approve");
	await expect(page.locator("#cb")).toHaveText("OAuth2 callback landed");
});

authedTest(
	"signed-in Cancel redirects with access_denied, and unregistered redirect_uri errors inline",
	async ({page, mockInstance}) => {
		await page.route(`${MOCK_OAUTH2_REDIRECT_URI}*`, (route) =>
			route.fulfill({
				status: 200,
				contentType: "text/html; charset=utf-8",
				body: "<!doctype html><html><body><p id='cb'>OAuth2 callback landed</p></body></html>",
			}),
		);

		await openMockChannel(page);

		// 1. Cancel sends authorize:false and follows the server's access_denied redirect.
		await page.goto(buildAuthorizeUrl({state: "state-deny"}));
		await expect(page.locator("#invitename")).toContainText(MOCK_OAUTH2_APP_NAME);
		await expect(page.locator("#DenyOAuth")).toBeVisible();

		const isDecisionPost = (req: CapturedRequest) =>
			req.method === "POST" && req.pathname === "/api/v9/oauth2/authorize";
		await page.locator("#DenyOAuth").click();

		const [denyPost] = await expectRequests(mockInstance, isDecisionPost, 1);
		expect(denyPost.authorization).toBe(MOCK_TOKEN);
		expect(denyPost.body).toEqual({authorize: false});

		await expect(page).toHaveURL(/\/oauth2-e2e-callback\?/);
		const deniedUrl = new URL(page.url());
		expect(deniedUrl.searchParams.get("error")).toBe("access_denied");
		expect(deniedUrl.searchParams.get("state")).toBe("state-deny");

		// 2. Unregistered redirect_uri renders an inline alert without leaving /oauth2/authorize.
		await page.goto(
			buildAuthorizeUrl({redirectUri: "https://evil.example/steal", state: "state-bad"}),
		);
		const alert = page.locator(".oauthError");
		await expect(alert).toBeVisible();
		await expect(alert).toContainText("Unregistered redirect_uri");
		await expect(page.locator("#AcceptInvite")).toBeHidden();
		await expect(page.locator("#DenyOAuth")).toBeHidden();
		await expect(page).toHaveURL(/\/oauth2\/authorize\?/);
	},
);
