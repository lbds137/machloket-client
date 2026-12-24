import {expect, type Locator, type Page} from "@playwright/test";
import {DESKTOP, authedTest as test} from "./fixtures";
import {MOCK_CHANNEL, MOCK_GUILD_ID} from "./mock";

// The friends page has its tabs in a row or, in the phone layout, behind one button. The window's
// width decides, not the device, and it can change while the page is open.

const NARROW = {width: 500, height: 800};
const WIDE = {width: 1280, height: 720};
const TABS = ["Online", "All", "Pending", "Blocked", "Add friend"];

test.beforeEach(({mockInstance}) => void mockInstance);

const topic = (page: Page) => page.locator("#channelTopic");
const shown = (page: Page) => topic(page).getByRole("button").filter({visible: true});
const nameField = (page: Page) =>
	page.getByText("Add friends by username:").locator("xpath=following-sibling::input");
const dialog = (page: Page) => page.getByRole("dialog");
const blockedRow = (page: Page) =>
	page.locator(".friendcontainer .liststyle", {hasText: "Blocked user"});

// The tabs marked as open, by the attribute and by the bar under the label.
const marked = (buttons: Locator) =>
	buttons.evaluateAll((all) => {
		const open = (button: Element) => button.getAttribute("aria-current") === "true";
		const bar = (button: Element) => {
			const style = getComputedStyle(button, "::after");
			return style.content !== "none" && parseFloat(style.borderBottomWidth) >= 2;
		};
		const labels = (has: (button: Element) => boolean) =>
			all.filter(has).map((button) => button.textContent);
		return {current: labels(open), barred: labels(bar)};
	});

async function openFriends(page: Page, viewport: typeof WIDE) {
	await page.setViewportSize(viewport);
	await page.goto("/channels/@me");
	// By its row, which also puts the page in front of the channels in the phone layout.
	await page.locator("#channels").getByText("Friends", {exact: true}).click();
	await expect(shown(page).first()).toBeVisible();
}

async function pickFromMenu(page: Page, tab: string) {
	// The last one fades out first.
	await expect(dialog(page)).toHaveCount(0);
	await shown(page).click();
	await dialog(page).getByRole("button", {name: tab, exact: true}).click();
}

test.describe("on a computer", () => {
	test.use({...DESKTOP});

	test("a narrow window has one button for the tabs", async ({page}) => {
		await openFriends(page, NARROW);
		await expect(shown(page)).toHaveText(["Online"]);
		await pickFromMenu(page, "Blocked");
		await expect(shown(page)).toHaveText(["Blocked"]);
		await expect(blockedRow(page)).toBeVisible();
	});

	test("the open tab stays open as the window changes width", async ({page}) => {
		await openFriends(page, WIDE);
		await expect(shown(page)).toHaveText(TABS);
		await shown(page).filter({hasText: "Blocked"}).click();
		await page.setViewportSize(NARROW);
		await expect(shown(page)).toHaveText(["Blocked"]);
		await expect(blockedRow(page)).toBeVisible();
		await page.setViewportSize(WIDE);
		await expect(shown(page)).toHaveText(TABS);
		await expect(blockedRow(page)).toBeVisible();
	});

	test("the row marks the open tab", async ({page}) => {
		await openFriends(page, WIDE);
		expect(await marked(shown(page))).toEqual({current: ["Online"], barred: ["Online"]});
		await shown(page).filter({hasText: "Blocked"}).click();
		expect(await marked(shown(page))).toEqual({current: ["Blocked"], barred: ["Blocked"]});
	});

	test("the menu button says what it opens, and its menu marks the open tab", async ({page}) => {
		await openFriends(page, NARROW);
		await expect(shown(page)).toHaveAccessibleName("Online, Friend list");
		await pickFromMenu(page, "Blocked");
		await expect(shown(page)).toHaveAccessibleName("Blocked, Friend list");
		await expect(dialog(page)).toHaveCount(0);
		await shown(page).click();
		const choices = dialog(page).getByRole("button");
		await expect(choices.filter({hasText: "Pending"})).toBeVisible();
		expect(await marked(choices)).toEqual({current: ["Blocked"], barred: ["Blocked"]});
	});

	test("a name being typed to add a friend survives a change of width", async ({page}) => {
		await openFriends(page, WIDE);
		await shown(page).filter({hasText: "Add friend"}).click();
		await expect(dialog(page)).toHaveCount(0);
		await nameField(page).fill("someone#0001");
		await page.setViewportSize(NARROW);
		await expect(shown(page)).toHaveText(["Add friend"]);
		await expect(nameField(page)).toHaveValue("someone#0001");
		await pickFromMenu(page, "Add friend");
		await expect(dialog(page)).toHaveCount(0);
		await expect(nameField(page)).toHaveValue("someone#0001");
	});

	// Wider than the phone layout, but the search box and the channels leave the tabs no room.
	test("a window with no room for the row has the button, and no tab is cut off", async ({
		page,
	}) => {
		await openFriends(page, WIDE);
		for (const width of [610, 768, 839]) {
			await page.setViewportSize({width, height: 600});
			await expect(shown(page)).toHaveText(["Online"]);
		}
		await pickFromMenu(page, "Blocked");
		await expect(blockedRow(page)).toBeVisible();
		await page.setViewportSize(WIDE);
		await expect(shown(page)).toHaveText(TABS);
		const right = (element: Element) => element.getBoundingClientRect().right;
		const edge = await topic(page).evaluate(right);
		for (const tab of await shown(page).all()) {
			// First, as the click scrolls a tab that is cut off into view.
			expect(await tab.evaluate(right)).toBeLessThanOrEqual(edge + 0.5);
			await tab.click({trial: true});
		}
	});

	test("a channel opened from the friends page has no tabs at any width", async ({page}) => {
		await openFriends(page, WIDE);
		await page
			.locator(`#servers img.servericon[src*="/icons/${MOCK_GUILD_ID}/"]`)
			.filter({visible: true})
			.click();
		await expect(page.locator("#channelname")).toContainText(MOCK_CHANNEL.name);
		await page.setViewportSize(NARROW);
		await expect(topic(page).locator("button")).toHaveCount(0);
	});
});

test("a touch device with room for the tabs has them in a row", async ({page}) => {
	await openFriends(page, WIDE);
	await expect(shown(page)).toHaveText(TABS);
	await shown(page).filter({hasText: "Add friend"}).click();
	await expect(page.locator(".friendcontainer").locator(nameField(page))).toBeVisible();
	await expect(dialog(page)).toHaveCount(0);
});

test("on a phone, closing the add-friend dialog leaves the open list", async ({page}) => {
	await openFriends(page, NARROW);
	await pickFromMenu(page, "Blocked");
	await pickFromMenu(page, "Add friend");
	await expect(dialog(page).locator(nameField(page))).toBeVisible();
	await page.keyboard.press("Escape");
	await expect(dialog(page)).toHaveCount(0);
	await expect(shown(page)).toHaveText(["Blocked"]);
	await expect(blockedRow(page)).toBeVisible();
});
