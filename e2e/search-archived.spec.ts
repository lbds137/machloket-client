import {expect} from "@playwright/test";
import {
	DESKTOP,
	MOCK_ARCHIVED_THREAD,
	MOCK_GUILD_ID,
	openMockChannel,
	authedTest as test,
} from "./fixtures";

test.use({...DESKTOP, mockInstanceOptions: {archivedThread: true}});

test("a search hit in an archived thread shows under the thread's name and opens it", async ({
	page,
	mockInstance,
}) => {
	void mockInstance; // mount the mock's routes; the handle stays unread
	const hit = {
		id: "1553128655016763999",
		type: 0,
		content: "zebra in the archive",
		channel_id: MOCK_ARCHIVED_THREAD.id,
		author: {id: "1553128655016763998", username: "archivist", discriminator: "0000"},
		attachments: [],
		embeds: [],
		mentions: [],
		mention_roles: [],
		mention_everyone: false,
		pinned: false,
		tts: false,
		timestamp: "2025-01-01T12:00:00.000Z",
		edited_timestamp: null,
		flags: 0,
		components: [],
	};
	await page.route(`**/api/v9/guilds/${MOCK_GUILD_ID}/messages/search/?*`, (route) =>
		route.fulfill({json: {messages: [[hit]], total_results: 1}}),
	);
	// The jump to a message that isn't in the loaded history asks for it by id.
	await page.route(`**/api/v9/channels/${hit.channel_id}/messages/${hit.id}`, (route) =>
		route.fulfill({json: hit}),
	);
	await openMockChannel(page);

	await page.locator("#searchBox").fill("zebra");
	await page.locator("#searchBox").press("Enter");

	const panel = page.locator("#sideDiv");
	await expect(panel.locator(".channelSTitle")).toHaveText(MOCK_ARCHIVED_THREAD.name);
	await panel.getByText("zebra in the archive").click();
	await expect(page.locator("#channelname")).toHaveText("#" + MOCK_ARCHIVED_THREAD.name);
	await expect(page).toHaveURL(new RegExp(`/channels/${MOCK_GUILD_ID}/${MOCK_ARCHIVED_THREAD.id}`));
});
