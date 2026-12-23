import {expect, type Locator, type Page} from "@playwright/test";
import {DESKTOP, MOCK_FORUM_CHANNEL, openMockChannel, authedTest as test} from "./fixtures";

// A pasted file joins the open channel's draft only when the paste is meant for the message box:
// the caret is in it, or nowhere that takes text and no dialog is open.

test.use({...DESKTOP, mockInstanceOptions: {extraChannels: [MOCK_FORUM_CHANNEL]}});

test.beforeEach(async ({page, mockInstance}) => {
	void mockInstance;
	await openMockChannel(page);
});

const thumbnails = (page: Page) => page.locator("#pasteimage .containedFile");

/** Pastes a file, and any text given, where the browser would: at the element holding the caret. */
async function pasteFile(page: Page, text?: string) {
	await page.evaluate((text) => {
		const data = new DataTransfer();
		data.items.add(new File(["x"], "shot.png", {type: "image/png"}));
		if (text) data.setData("text/plain", text);
		const active = document.activeElement ?? document.body;
		const caret = getSelection()?.anchorNode;
		const holder = caret instanceof Element ? caret : caret?.parentElement;
		const target = holder && active.contains(holder) ? holder : active;
		target.dispatchEvent(
			new ClipboardEvent("paste", {clipboardData: data, bubbles: true, cancelable: true}),
		);
	}, text);
}

async function openEdit(page: Page): Promise<Locator> {
	const message = page.locator(".messagediv", {hasText: "Welcome to the mock guild!"});
	await message.hover();
	await message.locator(".messageButtons .svg-edit").click();
	const box = page.locator(".messageEditContainer .editMessage");
	await expect(box).toBeFocused();
	return box;
}

test("a file pasted into the search box isn't attached", async ({page}) => {
	await page.locator("#searchBox").click();
	await page.keyboard.type("zebra");
	await pasteFile(page);
	await expect(thumbnails(page)).toHaveCount(0);
});

test("a file pasted into a message being edited isn't attached", async ({page}) => {
	await openEdit(page);
	await pasteFile(page);
	await expect(thumbnails(page)).toHaveCount(0);
});

test("a file pasted while a dialog is open isn't attached behind it", async ({page}) => {
	await page.locator("#settings").click();
	await expect(page.locator(".background")).toBeVisible();
	await pasteFile(page);
	await expect(thumbnails(page)).toHaveCount(0);
});

test("text copied along with a picture is pasted where no file can go", async ({page}) => {
	const box = await openEdit(page);
	await box.fill("");
	await pasteFile(page, "a table cell");
	await expect(box).toHaveText("a table cell");
	await expect(thumbnails(page)).toHaveCount(0);
});

test("a file pasted into the message box is attached, text beside it or not", async ({page}) => {
	await page.locator("#typebox").click();
	await page.keyboard.type("look **here**");
	await pasteFile(page, "shot.png");
	await expect(thumbnails(page)).toHaveCount(1);
	await expect(page.locator("#typebox")).toHaveText("look **here**");
});

test("a file pasted with nothing focused is attached", async ({page}) => {
	await page.evaluate(() => {
		(document.activeElement as HTMLElement | null)?.blur();
		getSelection()?.removeAllRanges();
	});
	await pasteFile(page);
	await expect(thumbnails(page)).toHaveCount(1);
});

test("a dialog open over the message box keeps the file even with the caret left there", async ({
	page,
}) => {
	await page.locator("#typebox").click();
	await page.keyboard.type("half a thought");
	// Opened without a click, which would move the caret.
	await page.locator("#settings").evaluate((button: HTMLElement) => button.click());
	await expect(page.locator(".background")).toBeVisible();
	await page.locator("#typebox").evaluate((box) => {
		const data = new DataTransfer();
		data.items.add(new File(["x"], "shot.png", {type: "image/png"}));
		box.dispatchEvent(
			new ClipboardEvent("paste", {clipboardData: data, bubbles: true, cancelable: true}),
		);
	});
	await expect(thumbnails(page)).toHaveCount(0);
});

test("a file pasted into a forum's new post isn't attached", async ({page}) => {
	await page.locator("#channels button.channelbutton", {hasText: MOCK_FORUM_CHANNEL.name}).click();
	await page.locator(".forumSearch").fill("A title");
	await page.locator(".newPostForumButton").click();
	await page.locator(".forumBody .editMessage").click();
	await pasteFile(page);
	await expect(thumbnails(page)).toHaveCount(0);
});
