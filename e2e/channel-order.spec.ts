import {expect} from "@playwright/test";
import {DESKTOP, openMockChannel, authedTest as test} from "./fixtures";
import {MOCK_CHANNEL} from "./mock";

// The server may send a guild's channels in any order; their positions say how they are listed.
// A category's channels have positions of their own, counted from 0 again.

const channel = (id: string, name: string, more: Partial<typeof MOCK_CHANNEL>) => ({
	...MOCK_CHANNEL,
	id,
	name,
	...more,
});
const CATEGORY = channel("1200000000000000310", "projects", {type: 4, position: 3});
const inCategory = {parent_id: CATEGORY.id};

test.use({
	...DESKTOP,
	mockInstanceOptions: {
		extraChannels: [
			CATEGORY,
			channel("1200000000000000313", "third", {...inCategory, position: 1}),
			channel("1200000000000000312", "second", {...inCategory, position: 0}),
			channel("1200000000000000314", "epilogue", {position: 4}),
			// Listed right after the first channel, though it comes last.
			channel("1200000000000000311", "next-door", {position: 1}),
		],
	},
});
test.beforeEach(({mockInstance}) => void mockInstance);

const LISTED = ["general", "next-door", "after-dark", "second", "third", "epilogue"];

test("channels are listed by position, in a category too", async ({page}) => {
	await openMockChannel(page);
	await expect(page.locator("#channels button.channelbutton")).toHaveText(LISTED);
});

test("Alt and an arrow go through the channels as they are listed", async ({page}) => {
	await openMockChannel(page);
	const open = page.locator("#channelname");
	await expect(open).toHaveText("#" + LISTED[0]);
	for (const name of LISTED.slice(1)) {
		await page.keyboard.press("Alt+ArrowDown");
		await expect(open).toHaveText("#" + name);
	}
	for (const name of LISTED.slice(0, -1).reverse()) {
		await page.keyboard.press("Alt+ArrowUp");
		await expect(open).toHaveText("#" + name);
	}
});
