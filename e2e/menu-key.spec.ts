import {expect, type Locator, type Page} from "@playwright/test";
import {
	DESKTOP,
	EN,
	MOCK_CHANNEL,
	MOCK_MEMBER,
	MOCK_USER_ID,
	openMockChannel,
	permissionBits,
	authedTest as test,
} from "./fixtures";
import type {rolesjson} from "../src/webpage/jsontypes";

// The menu key and Shift+F10 open the menu of what has the focus, and the focus goes into it.

const role = (id: string, name: string, position: number, permissions: string): rolesjson => ({
	id,
	name,
	color: 0,
	colors: {primary_color: 0},
	description: null,
	hoist: false,
	position,
	permissions,
	managed: false,
	mentionable: false,
	icon: "",
	unicode_emoji: "",
	flags: 0,
});
const MODERATOR = role("1200000000000000401", "Moderator", 2, permissionBits(["MANAGE_ROLES"]));

test.use({
	...DESKTOP,
	mockInstanceOptions: {
		extraRoles: [MODERATOR, role("1200000000000000402", "Knights", 1, "0")],
		members: [{...MOCK_MEMBER, id: MOCK_USER_ID, roles: [MODERATOR.id]}],
	},
});

test.beforeEach(async ({page, mockInstance}) => {
	void mockInstance;
	await openMockChannel(page);
});

const menu = (page: Page) => page.locator(".contextmenu:not(.removeElm)");

const places: [string, (page: Page) => Locator][] = [
	["a member", (page) => page.locator("#sideDiv .memberListStyle").first()],
	["a channel", (page) => page.locator("#channels .channelbutton").first()],
	["a server", (page) => page.locator("#servers").getByRole("button", {name: "Mock Guild"})],
	["your own name", (page) => page.locator("#userinfo")],
];

for (const [name, find] of places) {
	test(`the menu of ${name} takes the focus and gives it back`, async ({page}) => {
		const place = find(page);
		await expect(place).toBeVisible();
		for (const key of ["ContextMenu", "Shift+F10"]) {
			// A member's menu is bound once the member is known.
			await expect(async () => {
				await place.focus();
				await page.keyboard.press(key);
				await expect(menu(page)).toHaveCount(1, {timeout: 500});
			}).toPass();
			await expect(menu(page)).toBeFocused();
			await expect(menu(page)).toHaveRole("dialog");
			await expect(menu(page)).toHaveAccessibleName(/\S/);
			await page.keyboard.press("Tab");
			await expect(menu(page).getByRole("button").first()).toBeFocused();
			await page.keyboard.press("Escape");
			await expect(menu(page)).toHaveCount(0);
			await expect(place).toBeFocused();
		}
	});
}

test("a right click leaves the focus out of the menu, also right after the menu key", async ({
	page,
}) => {
	const channel = page.locator("#channels .channelbutton").first();
	await channel.focus();
	await page.keyboard.press("ContextMenu");
	await expect(menu(page)).toBeFocused();
	const byKey = await menu(page).elementHandle();
	await page.locator("#userinfo").click({button: "right"});
	await expect.poll(() => byKey!.evaluate((el) => el.isConnected)).toBe(false);
	await expect(menu(page)).toHaveCount(1);
	expect(await menu(page).evaluate((el) => el.contains(document.activeElement))).toBe(false);
});

test("a channel drawn anew under its menu still gets the focus back", async ({
	page,
	mockInstance,
}) => {
	const channel = page.locator("#channels .channelbutton", {hasText: MOCK_CHANNEL.name}).first();
	await channel.focus();
	const before = await channel.elementHandle();
	await page.keyboard.press("ContextMenu");
	await expect(menu(page)).toBeFocused();
	mockInstance.sendGatewayEvent({
		op: 0,
		t: "CHANNEL_UPDATE",
		s: 90,
		d: {...MOCK_CHANNEL, name: "renamed"},
	});
	const renamed = page.locator("#channels .channelbutton", {hasText: "renamed"});
	await expect(renamed).toBeVisible();
	expect(await before!.evaluate((el) => el.isConnected)).toBe(false);
	await page.keyboard.press("Escape");
	await expect(renamed).toBeFocused();
});

test("over the server's settings, Escape closes the menu first and the settings next", async ({
	page,
}) => {
	await places[2][1](page).click({button: "right"});
	await menu(page).getByRole("button", {name: "Settings", exact: true}).click();
	const settings = page.locator(".background:not(.bgRemove)");
	await page.locator(".SettingsButton.cardLink", {hasText: EN.guild.roles}).click();
	const knights = settings.getByRole("button", {name: "Knights"});
	await knights.focus();
	await page.keyboard.press("ContextMenu");
	await expect(menu(page)).toBeFocused();
	await page.keyboard.press("Escape");
	await expect(menu(page)).toHaveCount(0);
	await expect(knights).toBeFocused();
	await expect(settings).toHaveCount(1);
	await page.keyboard.press("Escape");
	await expect(settings).toHaveCount(0);
});
