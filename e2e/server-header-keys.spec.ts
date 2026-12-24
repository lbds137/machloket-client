import {expect, type Page} from "@playwright/test";
import {
	DESKTOP,
	MOCK_GUILD,
	MOCK_GUILD_ID,
	type MockInstanceHandle,
	openMockChannel,
	authedTest as test,
} from "./fixtures";

// The open server's name over the channel list opens the server's menu, from the keyboard too.

test.use({
	...DESKTOP,
	mockInstanceOptions: {policiesConfig: {guild_discovery_enabled: true}},
});

const header = (page: Page) => page.locator("#servertd");
const menu = (page: Page) => page.locator(".contextmenu:not(.removeElm)");
const rail = (page: Page, name: string) =>
	page.locator("#servers").getByRole("button", {name, exact: true});

function updateGuild(mockInstance: MockInstanceHandle, name: string) {
	mockInstance.sendGatewayEvent({
		op: 0,
		t: "GUILD_UPDATE",
		d: {
			...MOCK_GUILD.properties,
			id: MOCK_GUILD_ID,
			name,
			emojis: [],
			roles: MOCK_GUILD.roles,
		},
	});
}

test("Enter and Space open the server's menu, and Escape goes back to the header", async ({
	page,
	mockInstance,
}) => {
	void mockInstance;
	await openMockChannel(page);
	await expect(header(page)).toHaveRole("button");
	await expect(header(page)).toHaveAccessibleName("Mock Guild");
	for (const key of ["Enter", "Space"]) {
		await header(page).focus();
		await page.keyboard.press(key);
		await expect(menu(page)).toHaveCount(1);
		await expect(menu(page)).toBeFocused();
		await expect(menu(page)).toHaveRole("dialog");
		await expect(menu(page)).toHaveAccessibleName("Mock Guild");
		await page.keyboard.press("Tab");
		await expect(menu(page).getByRole("button").first()).toBeFocused();
		await page.keyboard.press("Escape");
		await expect(menu(page)).toHaveCount(0);
		await expect(header(page)).toBeFocused();
	}
});

test("a dialog opened from the menu by key gives the focus back to the header", async ({
	page,
	mockInstance,
}) => {
	void mockInstance;
	await openMockChannel(page);
	await header(page).focus();
	await page.keyboard.press("Enter");
	await menu(page).getByRole("button", {name: "Mute server", exact: true}).focus();
	await page.keyboard.press("Enter");
	await expect(menu(page)).toHaveCount(0);
	const dialog = page.getByRole("dialog", {name: "Mute server", exact: true});
	await expect(dialog).toBeVisible();
	await page.keyboard.press("Escape");
	await expect(dialog).toHaveCount(0);
	await expect(header(page)).toBeFocused();
});

test("closing the server profile page gives the focus back to the header", async ({
	page,
	mockInstance,
}) => {
	void mockInstance;
	await openMockChannel(page);
	await header(page).focus();
	await page.keyboard.press("Enter");
	await menu(page).getByRole("button", {name: "Edit server profile", exact: true}).focus();
	await page.keyboard.press("Enter");
	const settings = page.locator(".menu.background:not(.bgRemove)");
	await expect(settings).toBeFocused();
	await page.keyboard.press("Escape");
	await expect(settings).toHaveCount(0);
	await expect(header(page)).toBeFocused();
});

test("a click opens the menu and leaves the focus out of it", async ({page, mockInstance}) => {
	void mockInstance;
	await openMockChannel(page);
	await header(page).click();
	await expect(menu(page)).toHaveCount(1);
	expect(await menu(page).evaluate((el) => el.contains(document.activeElement))).toBe(false);
});

test("the header is a button only while a server is open", async ({page, mockInstance}) => {
	await page.route("**/api/v9/discoverable-guilds?*", (route) =>
		route.fulfill({json: {guilds: [], total: 0}}),
	);
	await openMockChannel(page);
	const name = page.locator("#serverName");
	for (const place of ["Direct Messages", "Discovery"]) {
		await rail(page, "Mock Guild").press("Enter");
		await expect(header(page)).toHaveAttribute("tabindex", "0");
		await rail(page, place).press("Enter");
		await expect(name).not.toHaveText("Mock Guild");
		for (const attribute of ["role", "tabindex", "aria-haspopup"])
			await expect(header(page)).not.toHaveAttribute(attribute);
		await header(page).click();
		await expect(menu(page)).toHaveCount(0);
	}
	await rail(page, "Mock Guild").press("Enter");
	await expect(name).toHaveText("Mock Guild");
	updateGuild(mockInstance, "Renamed Guild");
	await expect(header(page)).toHaveAccessibleName("Renamed Guild");
	await header(page).press("Enter");
	await expect(menu(page)).toHaveCount(1);
	await expect(menu(page)).toHaveAccessibleName("Renamed Guild");
});

test("the header's focus ring shows whole, on a banner too", async ({page, mockInstance}) => {
	void mockInstance;
	await openMockChannel(page);
	await page.keyboard.press("Tab");
	for (const banner of [false, true]) {
		await header(page).evaluate((el, on) => el.classList.toggle("Banner", on), banner);
		await header(page).focus();
		await expect(header(page)).toHaveCSS("outline-style", "solid");
		// Inside the box, where the edge of the window can't cut it off.
		await expect(header(page)).toHaveCSS("outline-offset", "-2px");
		// A line of the header's own colour keeps the ring apart from the picture.
		await expect(header(page)).toHaveCSS("box-shadow", /inset/);
	}
});
