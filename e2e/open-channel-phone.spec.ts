import {expect, type Page} from "@playwright/test";
import {DESKTOP, openMockChannel, authedTest as test} from "./fixtures";
import {MOCK_CHANNEL, MOCK_GUILD_ID, MOCK_NSFW_CHANNEL} from "./mock";

// The phone layout shows the channel list or the chat. Asking for a channel shows the chat, however
// it was asked for; a server's icon only changes which list is shown.

const OTHER_CHANNEL: typeof MOCK_CHANNEL = {
	...MOCK_CHANNEL,
	id: "1200000000000000298",
	name: "next-door",
	position: 9,
};

test.use({mockInstanceOptions: {extraChannels: [OTHER_CHANNEL]}});
test.beforeEach(({mockInstance}) => void mockInstance);

const chatInFront = (page: Page) => page.locator("#maintoggle");

async function backToList(page: Page) {
	await page.locator("#maintoggleicon").click();
	await expect(chatInFront(page)).not.toBeChecked();
	await expect(page.locator("#typebox")).not.toBeInViewport();
}

async function expectChatShown(page: Page) {
	await expect(chatInFront(page)).toBeChecked();
	await expect(page.locator("#typebox")).toBeInViewport();
}

/** The mock's own server in the server list, by its icon. */
const mockServer = (page: Page) =>
	page.locator(`#servers img.servericon[src*="/icons/${MOCK_GUILD_ID}/"]`).filter({visible: true});

test("a tapped notification shows its channel's chat", async ({page}) => {
	await openMockChannel(page);
	await backToList(page);
	await page.evaluate((channelId) => {
		navigator.serviceWorker.dispatchEvent(
			new MessageEvent("message", {data: {code: "notificationClick", tag: "old", channelId}}),
		);
	}, OTHER_CHANNEL.id);
	await expect(page).toHaveURL(new RegExp(`/${OTHER_CHANNEL.id}$`));
	await expectChatShown(page);
});

test("the Friends row shows the friends list", async ({page}) => {
	await openMockChannel(page);
	await backToList(page);
	await page.locator("#servers .svg-home").click();
	await expect(page).toHaveURL(/@me/);
	await expect(chatInFront(page)).not.toBeChecked();
	await page.locator("#channels", {hasText: "Friends"}).getByText("Friends", {exact: true}).click();
	await expect(chatInFront(page)).toBeChecked();
	await expect(page.locator(".friendListMenuBtn")).toBeInViewport();
});

test("a server's icon stays on the channel list", async ({page}) => {
	await openMockChannel(page);
	await backToList(page);
	await page.locator("#servers .svg-home").click();
	await expect(page).toHaveURL(/@me/);
	await mockServer(page).click();
	await expect(page).toHaveURL(new RegExp(`/${MOCK_CHANNEL.id}$`));
	await expect(chatInFront(page)).not.toBeChecked();
});

test.describe("in a narrow window on a computer", () => {
	test.use({...DESKTOP, viewport: {width: 500, height: 800}});

	test("Alt and an arrow show the chat, ready to type in", async ({page}) => {
		await openMockChannel(page);
		await backToList(page);
		await page.locator("#channels button.channelbutton", {hasText: MOCK_NSFW_CHANNEL.name}).click();
		await expect(page).toHaveURL(new RegExp(`/${MOCK_NSFW_CHANNEL.id}$`));
		await backToList(page);
		await page.keyboard.press("Alt+ArrowDown");
		await expect(page).toHaveURL(new RegExp(`/${OTHER_CHANNEL.id}$`));
		await expectChatShown(page);
		await expect(page.locator("#typebox")).toBeFocused();
	});

	test("a channel's row still leaves the message box ready to type in", async ({page}) => {
		await openMockChannel(page);
		await backToList(page);
		await page.locator("#channels button.channelbutton", {hasText: OTHER_CHANNEL.name}).click();
		await expect(page).toHaveURL(new RegExp(`/${OTHER_CHANNEL.id}$`));
		await expectChatShown(page);
		await expect(page.locator("#typebox")).toBeFocused();
	});

	test("a server's icon doesn't put the cursor in a message box out of sight", async ({page}) => {
		await openMockChannel(page);
		await backToList(page);
		await page.locator("#servers .svg-home").click();
		await expect(page).toHaveURL(/@me/);
		await mockServer(page).click();
		await expect(page).toHaveURL(new RegExp(`/${MOCK_CHANNEL.id}$`));
		// The composer is live by now, so a focus would have landed.
		await expect(page.locator("#typebox")).toHaveAttribute("contenteditable", /true|plaintext/);
		await expect(page.locator("#typebox")).not.toBeFocused();
	});
});
