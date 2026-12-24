import {expect, type Page} from "@playwright/test";
import {
	type CapturedRequest,
	DESKTOP,
	EN,
	expectRequests,
	MOCK_INSTANCE_ORIGIN,
	MOCK_INVITE_CODE,
	MOCK_MEMBER,
	MOCK_USER_ID,
	openMockChannel,
	authedTest as test,
} from "./fixtures";

// The account switcher from the keyboard: opened with a key it takes the focus, an account is picked
// with Enter, and Escape hands the focus back.

test.use(DESKTOP);

const OTHER_TOKEN = "e2e-other-token";
const SWITCH_ACCOUNTS = String(EN.switchAccounts);
const ADD_ACCOUNT = String(EN.addAccount);

test.beforeEach(async ({page, mockInstance}) => {
	void mockInstance;
	await openMockChannel(page);
	await page.evaluate((token) => {
		const info = JSON.parse(localStorage.getItem("userinfos")!);
		const current = info.users[info.currentuser];
		const email = "other@example.test";
		info.users[email + current.serverurls.wellknown] = {
			...current,
			email,
			username: "Other",
			token,
			loggedin: true,
		};
		localStorage.setItem("userinfos", JSON.stringify(info));
	}, OTHER_TOKEN);
	await page.reload();
	await expect(page.locator("#loading")).toHaveClass(/doneloading/, {timeout: 15_000});
});

const switcher = (page: Page) => page.locator(".accountSwitcher:not(.removeElm)");
const menu = (page: Page) => page.locator(".contextmenu:not(.removeElm)");
const account = (page: Page, name: string) =>
	switcher(page).getByRole("button", {name: new RegExp("^" + name)});

const openers: [string, (page: Page) => Promise<void>][] = [
	[
		"your profile",
		async (page) => {
			await page.locator("#userinfo").focus();
			await page.keyboard.press("Enter");
			const button = page.locator(".profile").getByRole("button", {name: SWITCH_ACCOUNTS});
			await button.focus();
			await page.keyboard.press("Enter");
		},
	],
	[
		"the menu of your name",
		async (page) => {
			await page.locator("#userinfo").focus();
			await page.keyboard.press("ContextMenu");
			await expect(menu(page)).toBeFocused();
			await menu(page).getByRole("button", {name: SWITCH_ACCOUNTS}).focus();
			await page.keyboard.press("Enter");
		},
	],
];

for (const [name, open] of openers) {
	test(`opened by key from ${name}, it takes the focus and gives it back`, async ({page}) => {
		await open(page);
		await expect(switcher(page)).toBeFocused();
		await expect(switcher(page)).toHaveRole("dialog");
		await expect(switcher(page)).toHaveAccessibleName(EN.oauth2.pickAccount);
		await page.keyboard.press("Escape");
		await expect(switcher(page)).toHaveCount(0);
		await expect(page.locator("#userinfo")).toBeFocused();
	});
}

test("Tab reaches every account and its log-out button, and Enter picks one", async ({
	page,
	mockInstance,
}) => {
	await openers[0][1](page);
	await expect(switcher(page)).toBeFocused();
	await page.keyboard.press("Tab");
	await expect(account(page, "testuser")).toBeFocused();
	expect((await account(page, "testuser").boundingBox())!.height).toBeGreaterThanOrEqual(24);
	await page.keyboard.press("Tab");
	await expect(
		switcher(page)
			.getByRole("group", {name: "testuser"})
			.getByRole("button", {name: EN.logout.logout, exact: true}),
	).toBeFocused();
	await page.keyboard.press("Tab");
	await expect(account(page, "Other")).toBeFocused();
	await page.keyboard.press("Enter");
	await expect(switcher(page)).toHaveCount(0);
	const identifies = () =>
		mockInstance.gatewayFrames.fromApp
			.filter((f) => (f as {op?: number}).op === 2)
			.map((f) => (f as {d: {token: string}}).d.token);
	await expect.poll(() => identifies().at(-1)).toBe(OTHER_TOKEN);
	await expect(page.locator("#loading")).toHaveClass(/doneloading/, {timeout: 15_000});
	// The channel that opens takes it, as it does at a start.
	await expect(page.locator("#typebox")).toBeFocused();
});

test("the menu key on an account opens its menu, and Escape closes that first", async ({page}) => {
	await openers[0][1](page);
	await expect(switcher(page)).toBeFocused();
	await account(page, "Other").focus();
	await page.keyboard.press("ContextMenu");
	await expect(menu(page)).toBeFocused();
	await page.keyboard.press("Escape");
	await expect(menu(page)).toHaveCount(0);
	await expect(switcher(page)).toHaveCount(1);
	await expect(account(page, "Other")).toBeFocused();
	await page.keyboard.press("Escape");
	await expect(switcher(page)).toHaveCount(0);
	await expect(page.locator("#userinfo")).toBeFocused();
});

test("Space on the add-account row opens the login page", async ({page}) => {
	await openers[0][1](page);
	await expect(switcher(page)).toBeFocused();
	await switcher(page).getByRole("button", {name: ADD_ACCOUNT}).focus();
	await page.keyboard.press("Space");
	await expect(page).toHaveURL(/\/login/);
});

test("opened with the mouse, it leaves the focus alone", async ({page}) => {
	await page.locator("#userinfo").click();
	await page.locator(".profile").getByRole("button", {name: SWITCH_ACCOUNTS}).click();
	await expect(switcher(page)).toBeVisible();
	expect(await switcher(page).evaluate((el) => el.contains(document.activeElement))).toBe(false);
});

test("an invite can be accepted with the keyboard alone", async ({page, mockInstance}) => {
	await page.goto(`/invite/${MOCK_INVITE_CODE}?instance=${MOCK_INSTANCE_ORIGIN}`);
	await expect(page.locator("#invitename")).toHaveText("Mock Guild");
	await page.locator("#AcceptInvite").focus();
	await page.keyboard.press("Enter");
	await expect(switcher(page)).toBeFocused();
	await page.keyboard.press("Escape");
	await expect(switcher(page)).toHaveCount(0);
	await expect(page.locator("#AcceptInvite")).toBeFocused();
	await page.keyboard.press("Enter");
	await expect(switcher(page)).toBeFocused();
	await page.keyboard.press("Tab");
	await expect(account(page, "testuser")).toBeFocused();
	await page.keyboard.press("Enter");
	const isJoin = (req: CapturedRequest) =>
		req.method === "POST" && req.pathname === `/api/v9/invites/${MOCK_INVITE_CODE}`;
	await expectRequests(mockInstance, isJoin, 1);
});

test.describe("with your own row in the member list", () => {
	test.use({
		mockInstanceOptions: {members: [{...MOCK_MEMBER, id: MOCK_USER_ID, roles: []}]},
	});

	test("opened from the profile of your row, it gives the focus back to the row", async ({
		page,
	}) => {
		const row = page.locator("#sideDiv .memberListStyle", {hasText: "testuser"});
		const button = page.locator(".profile").getByRole("button", {name: SWITCH_ACCOUNTS});
		await row.focus();
		await page.keyboard.press("Enter");
		await button.focus();
		await page.keyboard.press("Enter");
		await expect(switcher(page)).toBeFocused();
		await page.keyboard.press("Escape");
		await expect(switcher(page)).toHaveCount(0);
		await expect(row).toBeFocused();
	});
});
