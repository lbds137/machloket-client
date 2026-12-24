import {expect} from "@playwright/test";
import {openMockChannel, authedTest as test} from "./fixtures";
import {MOCK_CHANNEL, MOCK_GUILD_ID} from "./mock";

// The server refuses a message to a deleted account (400, 50007), so its chat has no message box.
const DM_ID = "1200000000000000298";

for (const viewport of [
	{width: 412, height: 915},
	{width: 1280, height: 800},
]) {
	test.describe(`at ${viewport.width}px`, () => {
		test.use({viewport});

		test("a chat with a deleted account shows why it takes no messages, and only that chat", async ({
			page,
			mockInstance,
		}, info) => {
			await openMockChannel(page);
			await expect(page.locator(".outerTypeBox")).toBeVisible();
			mockInstance.sendGatewayEvent({
				op: 0,
				t: "CHANNEL_CREATE",
				d: {
					id: DM_ID,
					type: 1,
					recipients: [
						{
							id: "1200000000000000098",
							username: "Deleted User",
							discriminator: "0000",
							avatar: null,
						},
					],
					last_message_id: null,
				},
			});
			// The row is under the chat on a phone, where a click by position can't reach it.
			await page.locator("#servers .home").first().dispatchEvent("click");
			await page.locator("#channels .liststyle", {hasText: "Deleted User"}).dispatchEvent("click");
			await expect(page.locator("#channelname")).toHaveText("Deleted User");

			const reason = page.getByText(
				"You can't send messages here because this account was deleted.",
			);
			await expect(reason).toBeInViewport({ratio: 1});
			await expect(page.locator(".outerTypeBox")).toBeHidden();
			await page.screenshot({path: info.outputPath("deleted-dm.png")});

			await page
				.locator(`#servers img.servericon[src*="/icons/${MOCK_GUILD_ID}/"]`)
				.filter({visible: true})
				.dispatchEvent("click");
			await expect(page.locator("#channelname")).toContainText(MOCK_CHANNEL.name);
			await expect(page.locator(".outerTypeBox")).toBeVisible();
			await expect(reason).toHaveCount(0);
		});
	});
}
