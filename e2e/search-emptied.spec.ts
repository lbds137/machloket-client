import {expect, type Page} from "@playwright/test";
import {DESKTOP, MOCK_GUILD_ID, openMockChannel, authedTest as test} from "./fixtures";
import {MOCK_CHANNEL_ID, MOCK_SINGLE_MESSAGE} from "./mock";

// Deleting a search's text by hand leaves no button to clear it with.

const box = (page: Page) => page.locator("#searchBox");
const noResults = (page: Page) => page.locator("#sideDiv .searchNoResults");

async function search(page: Page) {
	await page.route(`**/api/v9/guilds/${MOCK_GUILD_ID}/messages/search/?*`, (route) =>
		route.fulfill({json: {messages: [], total_results: 0}}),
	);
	await openMockChannel(page);
	if (!(await box(page).isVisible())) await page.locator("#searchX").click();
	await box(page).pressSequentially("ab");
	await box(page).press("Enter");
	await expect(noResults(page)).toBeVisible();
}

async function emptyBox(page: Page) {
	await box(page).press("End");
	await box(page).press("Backspace");
	await box(page).press("Backspace");
	await expect(box(page)).toHaveText("");
}

test.describe("in the header", () => {
	test.use(DESKTOP);

	test("the results close once the text is deleted, and not before", async ({
		page,
		mockInstance,
	}) => {
		void mockInstance; // mount the mock's routes; the handle stays unread
		await search(page);

		await box(page).press("Backspace");
		await expect(box(page)).toHaveText("a");
		await expect(noResults(page)).toBeVisible();

		await box(page).press("Backspace");
		await expect(noResults(page)).toHaveCount(0);
		await expect(page.locator("#sideContainDiv")).not.toHaveClass(/searchDiv/);
		await expect(page.locator("#sideDiv .memberList").first()).toBeAttached();
		await expect(box(page)).toBeFocused();
	});

	test.describe("with a link to the open channel", () => {
		const link = {...MOCK_SINGLE_MESSAGE, content: `see <#${MOCK_CHANNEL_ID}>`};
		test.use({mockInstanceOptions: {messages: [link]}});

		test("they close after that link was followed", async ({page, mockInstance}) => {
			void mockInstance; // mount the mock's routes; the handle stays unread
			await search(page);
			await page.locator("#channelw").getByText("#general", {exact: true}).click();
			await expect(noResults(page)).toBeVisible();

			await emptyBox(page);
			await expect(noResults(page)).toHaveCount(0);
		});
	});
});

test("the phone's search view keeps its results, as its clear button does", async ({
	page,
	mockInstance,
}) => {
	void mockInstance; // mount the mock's routes; the handle stays unread
	await search(page);

	await emptyBox(page);
	await expect(noResults(page)).toBeVisible();

	// Widened, the header has neither the back arrow nor any text to clear.
	await page.setViewportSize(DESKTOP.viewport);
	await expect(page.locator(".searchMeta #searchBox")).toBeVisible();
	await expect(noResults(page)).toHaveCount(0);
});
