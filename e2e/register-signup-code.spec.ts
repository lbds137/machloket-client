import {expect, type Page} from "@playwright/test";
import {test} from "./fixtures";

test.use({viewport: {width: 1280, height: 800}});

async function openRegisterForm(page: Page, url = "/register.html") {
	await page.goto(url);
	const registerForm = page.locator(".FormSettings", {
		has: page.getByRole("button", {name: "Create account", exact: true}),
	});
	await expect(
		registerForm.getByRole("button", {name: "Create account", exact: true}),
	).toBeEnabled();
	await expect(
		registerForm.locator("label", {has: page.locator('input[type="checkbox"]')}),
	).toContainText(/\S/);
	return registerForm;
}

async function fillCommonFields(page: Page, registerForm: ReturnType<Page["locator"]>) {
	await registerForm
		.locator(".optionElement", {has: page.getByText("Email:", {exact: true})})
		.locator("input")
		.fill("newuser@example.test");
	await registerForm
		.locator(".optionElement", {has: page.getByText("Username:", {exact: true})})
		.locator("input")
		.fill("newuser");
	await registerForm
		.locator(".optionElement", {has: page.getByText("Password:", {exact: true})})
		.locator("input")
		.fill("e2e-mock-password");
	await registerForm
		.locator(".optionElement", {has: page.getByText("Enter password again:", {exact: true})})
		.locator("input")
		.fill("e2e-mock-password");
	await registerForm.locator('input[type="checkbox"]').check();
}

test("default config keeps the signup-code field hidden and omits Referrer", async ({
	page,
	mockInstance,
}) => {
	void mockInstance;
	const seen: {headers: Record<string, string>; body: unknown}[] = [];
	await page.route("**/api/v9/auth/register", async (route) => {
		seen.push({headers: route.request().headers(), body: route.request().postDataJSON()});
		await route.fulfill({status: 204, body: ""});
	});

	const registerForm = await openRegisterForm(page);
	const codeField = registerForm.locator(".optionElement", {
		has: page.getByText("Signup code:", {exact: true}),
	});
	await expect(codeField).toBeHidden();

	await fillCommonFields(page, registerForm);
	await registerForm.getByRole("button", {name: "Create account", exact: true}).click();

	await expect.poll(() => seen.length).toBe(1);
	expect(seen[0].headers["referrer"]).toBeUndefined();
});

test("?token= pre-fills and shows the signup-code field and sends Referrer", async ({
	page,
	mockInstance,
}) => {
	void mockInstance;
	const seen: {headers: Record<string, string>; body: unknown}[] = [];
	await page.route("**/api/v9/auth/register", async (route) => {
		seen.push({headers: route.request().headers(), body: route.request().postDataJSON()});
		// Return 204 intentionally so the spec checks the outbound request without navigating to /channels/@me.
		await route.fulfill({status: 204, body: ""});
	});

	const registerForm = await openRegisterForm(page, "/register.html?token=E2ETOKEN99");
	const codeInput = registerForm
		.locator(".optionElement", {has: page.getByText("Signup code:", {exact: true})})
		.locator("input");
	await expect(codeInput).toBeVisible();
	await expect(codeInput).toHaveValue("E2ETOKEN99");

	await fillCommonFields(page, registerForm);
	await registerForm.getByRole("button", {name: "Create account", exact: true}).click();

	await expect.poll(() => seen.length).toBe(1);
	const origin = new URL(page.url()).origin;
	expect(seen[0].headers["referrer"]).toBe(`${origin}/register?token=E2ETOKEN99`);
	expect(JSON.stringify(seen[0].body)).not.toContain("E2ETOKEN99");
});

test("?token=&invite= sends both signup token in Referrer and invite code in request body", async ({
	page,
	mockInstance,
}) => {
	void mockInstance;
	const seen: {headers: Record<string, string>; body: unknown}[] = [];
	await page.route("**/api/v9/auth/register", async (route) => {
		seen.push({headers: route.request().headers(), body: route.request().postDataJSON()});
		await route.fulfill({status: 204, body: ""});
	});

	const registerForm = await openRegisterForm(
		page,
		"/register.html?token=E2ETOKEN99&invite=E2EINVITE77",
	);
	const codeInput = registerForm
		.locator(".optionElement", {has: page.getByText("Signup code:", {exact: true})})
		.locator("input");
	await expect(codeInput).toBeVisible();
	await expect(codeInput).toHaveValue("E2ETOKEN99");

	await fillCommonFields(page, registerForm);
	await registerForm.getByRole("button", {name: "Create account", exact: true}).click();

	await expect.poll(() => seen.length).toBe(1);
	const origin = new URL(page.url()).origin;
	expect(seen[0].headers["referrer"]).toBe(`${origin}/register?token=E2ETOKEN99`);
	const body = seen[0].body as {invite?: unknown};
	expect(body.invite).toBe("E2EINVITE77");
	expect(JSON.stringify(body)).not.toContain("E2ETOKEN99");
});

test.describe("when register_allowNewRegistration is false", () => {
	test.use({mockInstanceOptions: {policiesConfig: {register_allowNewRegistration: false}}});

	test("shows the signup-code field and sends Referrer only when non-empty", async ({
		page,
		mockInstance,
	}) => {
		void mockInstance;
		const seen: {headers: Record<string, string>; body: unknown}[] = [];
		await page.route("**/api/v9/auth/register", async (route) => {
			seen.push({headers: route.request().headers(), body: route.request().postDataJSON()});
			if (seen.length === 1) {
				await route.fulfill({
					status: 400,
					contentType: "application/json",
					body: JSON.stringify({
						code: 50035,
						message: "Invalid Form Body",
						errors: {
							email: {
								_errors: [
									{
										code: "REGISTRATION_DISABLED",
										message: "Registration is currently disabled",
									},
								],
							},
						},
					}),
				});
				return;
			}
			await route.fulfill({status: 204, body: ""});
		});

		const registerForm = await openRegisterForm(page);
		const codeInput = registerForm
			.locator(".optionElement", {has: page.getByText("Signup code:", {exact: true})})
			.locator("input");
		await expect(codeInput).toBeVisible();

		await fillCommonFields(page, registerForm);
		await registerForm.getByRole("button", {name: "Create account", exact: true}).click();
		await expect.poll(() => seen.length).toBe(1);
		expect(seen[0].headers["referrer"]).toBeUndefined();
		await expect(
			registerForm.locator(".suberror", {hasText: "Registration is currently disabled"}),
		).toBeVisible();

		await codeInput.fill("MANUALCODE");
		await registerForm.getByRole("button", {name: "Create account", exact: true}).click();
		await expect.poll(() => seen.length).toBe(2);
		const origin = new URL(page.url()).origin;
		expect(seen[1].headers["referrer"]).toBe(`${origin}/register?token=MANUALCODE`);
	});
});
