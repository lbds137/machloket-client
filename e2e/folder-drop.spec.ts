import {expect, type Locator, type Page} from "@playwright/test";
import {
	DESKTOP,
	joinOtherServer,
	MOCK_GUILD,
	MOCK_GUILD_ID,
	openMockChannel,
	OTHER_GUILD_ID,
	authedTest as test,
} from "./fixtures";

// Real pointer drags in the server list. The drop's other cases are in src/webpage/folderDrop.test.ts.

test.use(DESKTOP);

const THIRD_GUILD_ID = "1200000000000000701";

/** Drags `from` to `below` pixels under the top of `row`. The row shows `highlight` before the
 * release, so a release that never started a drag can't pass. */
async function dragTo(page: Page, from: Locator, row: Locator, below: number, highlight: RegExp) {
	const start = (await from.boundingBox())!;
	const end = (await row.boundingBox())!;
	await page.mouse.move(start.x + start.width / 2, start.y + start.height / 2);
	await page.mouse.down();
	await page.mouse.move(end.x + end.width / 2, end.y + below, {steps: 8});
	await expect(row).toHaveClass(highlight);
	await page.mouse.up();
}

test("a server dropped near the top of a folder's picture goes into the folder", async ({
	page,
	mockInstance,
}) => {
	const saved: {id: number | null; guild_ids: string[]}[][] = [];
	await page.route("**/api/v9/users/@me/settings", async (route) => {
		saved.push(route.request().postDataJSON().guild_folders);
		await route.fulfill({json: {}});
	});
	await openMockChannel(page);
	const other = await joinOtherServer(page, mockInstance);
	mockInstance.sendGatewayEvent({
		op: 0,
		t: "GUILD_CREATE",
		d: {
			...MOCK_GUILD,
			id: THIRD_GUILD_ID,
			properties: {...MOCK_GUILD.properties, id: THIRD_GUILD_ID, name: "Third Place", icon: null},
			channels: [],
		},
	});
	const third = page.locator("#servers .blankserver", {hasText: "TP"});
	await expect(third).toBeVisible();

	// Two servers make the folder.
	const first = page.locator("#servers > .servernoti", {has: page.locator("img.servericon")});
	await dragTo(page, other, first, 24, /dragFolderView/);
	await page.getByRole("button", {name: "Submit"}).click();
	const folder = page.locator("#servers .folder-div");
	await expect(folder).toBeVisible();

	// The picture starts 9px down the row, and the row's edge zone ends at 14px.
	await dragTo(page, third, folder, 18, /dragFolderView/);
	await expect.poll(() => saved.length).toBe(2);
	expect(saved[1].filter(({id}) => id !== null).map(({guild_ids}) => guild_ids)).toEqual([
		[MOCK_GUILD_ID, OTHER_GUILD_ID, THIRD_GUILD_ID],
	]);
	await expect(folder.locator(".blankserver", {hasText: "TP"})).toBeVisible();
});
