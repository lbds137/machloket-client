import {expect, type Page} from "@playwright/test";
import {DESKTOP, openMockChannel, authedTest as test} from "./fixtures";
import {MOCK_CHANNEL, MOCK_NSFW_CHANNEL} from "./mock";

// In the phone layout the member list and the search view each keep an entry of their own in the
// browser's history, for Back to close them. Neither Back nor Forward may stop at one.

test.use({...DESKTOP, viewport: {width: 500, height: 800}});
test.beforeEach(({mockInstance}) => void mockInstance);

async function expectChannel(page: Page, channel: {id: string; name: string}) {
	await expect(page.locator("#channelname")).toHaveText("#" + channel.name);
	await expect(page).toHaveURL(new RegExp(`/${channel.id}$`));
}

for (const {view, opener, shown} of [
	{view: "member list", opener: "#channelname", shown: "#page.mobileMembersOpen"},
	{view: "search", opener: "#searchX", shown: ".searchViewRow"},
]) {
	test(`Back and Forward go past the ${view}'s entry between two channels`, async ({page}) => {
		await openMockChannel(page);
		await page.locator(opener).click();
		await expect(page.locator(shown)).toHaveCount(1);
		// With the view still up, so its entry stays below the new channel's.
		await page.keyboard.press("Alt+ArrowDown");
		await expectChannel(page, MOCK_NSFW_CHANNEL);
		await expect(page.locator(shown)).toHaveCount(0);

		for (let i = 0; i < 2; i++) {
			await page.evaluate(() => history.back());
			await expectChannel(page, MOCK_CHANNEL);
			await page.evaluate(() => history.forward());
			await expectChannel(page, MOCK_NSFW_CHANNEL);
		}
	});

	test(`Forward after closing the ${view} stays in the channel, and Back still works`, async ({
		page,
	}) => {
		await openMockChannel(page);
		await page.keyboard.press("Alt+ArrowDown");
		await expectChannel(page, MOCK_NSFW_CHANNEL);
		await page.locator(opener).click();
		await expect(page.locator(shown)).toHaveCount(1);
		await page.keyboard.press("Escape");
		await expect(page.locator(shown)).toHaveCount(0);

		await page.evaluate(() => history.forward());
		// Long enough for the page to have come back from the closed view's entry.
		await page.waitForTimeout(500);
		await expectChannel(page, MOCK_NSFW_CHANNEL);
		await expect(page.locator(shown)).toHaveCount(0);
		await page.evaluate(() => history.back());
		await expectChannel(page, MOCK_CHANNEL);
	});
}
