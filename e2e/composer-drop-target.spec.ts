import {writeFileSync} from "node:fs";
import {expect, type Locator, type Page} from "@playwright/test";
import {DESKTOP, MOCK_FORUM_CHANNEL, openMockChannel, authedTest as test} from "./fixtures";
import {
	MOCK_CHANNEL,
	MOCK_COMMAND_INDEX,
	MOCK_GUILD_ID,
	MOCK_NSFW_CHANNEL,
	MOCK_VOICE_CHANNEL,
	permissionBits,
} from "./mock";

// A dropped or pasted file joins the open channel's draft only when that draft can be sent and
// nothing is open over it. The drags are the browser's own (over CDP), so a drop that nothing
// takes does what it would for a user: a file field gets the file, a bare page opens it.

const READ_ONLY_CHANNEL: typeof MOCK_CHANNEL = {
	...MOCK_CHANNEL,
	id: "1200000000000000299",
	name: "readonly",
	topic: "",
	position: 9,
	// SEND_MESSAGES (1 << 11) denied to @everyone.
	permission_overwrites: [{id: MOCK_GUILD_ID, type: 0, allow: "0", deny: "2048"}],
};

const NO_FILES_CHANNEL: typeof MOCK_CHANNEL = {
	...READ_ONLY_CHANNEL,
	id: "1200000000000000300",
	name: "nofiles",
	position: 10,
	permission_overwrites: [
		{
			id: MOCK_GUILD_ID,
			type: 0,
			allow: permissionBits(["SEND_POLLS"]),
			deny: permissionBits(["ATTACH_FILES"]),
		},
	],
};
const TEXT_ONLY_CHANNEL: typeof MOCK_CHANNEL = {
	...READ_ONLY_CHANNEL,
	id: "1200000000000000301",
	name: "textonly",
	position: 11,
	permission_overwrites: [
		{id: MOCK_GUILD_ID, type: 0, allow: "0", deny: permissionBits(["ATTACH_FILES", "SEND_POLLS"])},
	],
};

test.use({
	...DESKTOP,
	mockInstanceOptions: {
		extraChannels: [
			MOCK_FORUM_CHANNEL,
			READ_ONLY_CHANNEL,
			NO_FILES_CHANNEL,
			TEXT_ONLY_CHANNEL,
			MOCK_VOICE_CHANNEL,
		],
	},
});

test.beforeEach(async ({page, mockInstance}) => {
	void mockInstance;
	await openMockChannel(page);
});

const thumbnails = (page: Page) => page.locator("#pasteimage .containedFile");
/** Read at once where it must stay hidden: it also hides by itself, a second after the drag. */
const overlay = (page: Page) => page.locator("#gimmefile");
const typebox = (page: Page) => page.locator("#typebox");

/** Holds a file from the desktop over the middle of `target`; the result lets go of it there. */
async function dragFileOver(page: Page, target: Locator) {
	const file = test.info().outputPath("shot.txt");
	writeFileSync(file, "x");
	const box = await target.boundingBox();
	if (!box) throw new Error("nothing to drag over");
	const cdp = await page.context().newCDPSession(page);
	const send = (type: "dragEnter" | "dragOver" | "drop") =>
		cdp.send("Input.dispatchDragEvent", {
			type,
			x: box.x + box.width / 2,
			y: box.y + box.height / 2,
			data: {items: [], files: [file], dragOperationsMask: 1},
		});
	await send("dragEnter");
	await send("dragOver");
	await send("dragOver");
	return async () => {
		await send("drop");
		await cdp.detach();
	};
}

async function pasteFile(page: Page, text?: string) {
	await page.evaluate((text) => {
		const data = new DataTransfer();
		data.items.add(new File(["x"], "shot.png", {type: "image/png"}));
		if (text !== undefined) data.setData("text/plain", text);
		document.body.dispatchEvent(
			new ClipboardEvent("paste", {clipboardData: data, bubbles: true, cancelable: true}),
		);
	}, text);
}

const openChannel = (page: Page, name: string) =>
	page.locator("#channels button.channelbutton", {hasText: name}).click();

test("a file dropped on the chat is attached", async ({page, browserName}) => {
	test.skip(browserName !== "chromium", "requires Chromium CDP Input.dispatchDragEvent");
	const drop = await dragFileOver(page, page.locator("#channelw"));
	await expect(overlay(page)).toBeVisible();
	await drop();
	await expect(thumbnails(page)).toHaveCount(1);
	await expect(overlay(page)).toBeHidden();
});

test("a file dropped on a dialog isn't attached behind it", async ({page, browserName}) => {
	test.skip(browserName !== "chromium", "requires Chromium CDP Input.dispatchDragEvent");
	await page.locator("#settings").click();
	const settings = page.locator(".background");
	await expect(settings).toBeVisible();
	const url = page.url();
	const drop = await dragFileOver(page, settings);
	expect(await overlay(page).isHidden()).toBe(true);
	await drop();
	await expect(settings).toBeVisible();
	await expect(thumbnails(page)).toHaveCount(0);
	expect(page.url()).toBe(url);
});

test("a file field in a dialog takes the file dropped on it", async ({page, browserName}) => {
	test.skip(browserName !== "chromium", "requires Chromium CDP Input.dispatchDragEvent");
	await page.locator("#settings").click();
	const settings = page.locator(".background");
	await expect(settings).toBeVisible();
	// The rule is for any file field: which settings page has one isn't the point.
	await settings.evaluate((dialog) => {
		const input = document.createElement("input");
		input.type = "file";
		input.id = "dialogFile";
		input.style.cssText = "position:fixed;top:100px;left:100px;width:300px;height:40px;z-index:9";
		dialog.append(input);
	});
	const field = page.locator("#dialogFile");
	const drop = await dragFileOver(page, field);
	await drop();
	await expect
		.poll(() => field.evaluate((input: HTMLInputElement) => input.files?.[0]?.name))
		.toBe("shot.txt");
	await expect(thumbnails(page)).toHaveCount(0);
});

test("a command's file option takes the file dropped on it", async ({page, browserName}) => {
	test.skip(browserName !== "chromium", "requires Chromium CDP Input.dispatchDragEvent");
	const [command] = MOCK_COMMAND_INDEX.application_commands;
	const option = {type: 11, name: "picture", description: "A file", required: true};
	await page.route(/application-command-index/, (route) =>
		route.fulfill({
			json: {...MOCK_COMMAND_INDEX, application_commands: [{...command, options: [option]}]},
		}),
	);
	const uploads: string[] = [];
	await page.route(/\/channels\/\d+\/attachments$/, (route) => {
		uploads.push(route.request().postData() ?? "");
		return route.fulfill({status: 400, json: {code: 0, message: "not in this test"}});
	});
	await typebox(page).click();
	await typebox(page).pressSequentially("/e2e");
	await page.locator("#searchOptions").getByText("e2evisible").first().click();
	const field = typebox(page).locator('input[type="file"]');
	await expect(field).toBeVisible();

	const drop = await dragFileOver(page, field);
	await drop();
	await expect.poll(() => uploads.join()).toContain("shot.txt");
	// Beside the field, it isn't put in the draft either: the command goes without it.
	const dropBeside = await dragFileOver(page, page.locator("#channelw"));
	expect(await overlay(page).isHidden()).toBe(true);
	await dropBeside();
	await expect(thumbnails(page)).toHaveCount(0);
	// Pasting a file while focused on the file option input is not refused as a draft paste.
	await field.focus();
	await field.evaluate((input) => {
		const data = new DataTransfer();
		data.items.add(new File(["x"], "shot.png", {type: "image/png"}));
		input.dispatchEvent(
			new ClipboardEvent("paste", {bubbles: true, cancelable: true, clipboardData: data}),
		);
	});
	await expect(page.locator("#realbox .sendError")).toHaveCount(0);
});

test("while a command is being filled in, pasting a file says why it was refused and upload hides it", async ({
	page,
}) => {
	const [command] = MOCK_COMMAND_INDEX.application_commands;
	const option = {type: 3, name: "note", description: "A note", required: true};
	await page.route(/application-command-index/, (route) =>
		route.fulfill({
			json: {...MOCK_COMMAND_INDEX, application_commands: [{...command, options: [option]}]},
		}),
	);
	await typebox(page).click();
	await typebox(page).pressSequentially("/e2e");
	await page.locator("#searchOptions").getByText("e2evisible").first().click();

	const optInput = typebox(page).locator("input").first();
	await expect(optInput).toBeVisible();
	await optInput.focus();

	// File-only paste while focused in a command option input surfaces the command refusal.
	await optInput.evaluate((input) => {
		const data = new DataTransfer();
		data.items.add(new File(["x"], "shot.png", {type: "image/png"}));
		input.dispatchEvent(
			new ClipboardEvent("paste", {clipboardData: data, bubbles: true, cancelable: true}),
		);
	});
	await expect(page.getByRole("alert")).toHaveText(
		"You can't attach files while filling in a command.",
	);
	await expect(thumbnails(page)).toHaveCount(0);
	await expect(page.locator("#upload")).toBeHidden();

	// Text+file paste into the command option input is left to the input (not hijacked by box.onpaste).
	const prevented = await optInput.evaluate((input) => {
		const data = new DataTransfer();
		data.items.add(new File(["x"], "shot.png", {type: "image/png"}));
		data.setData("text/plain", "a note");
		const ev = new ClipboardEvent("paste", {clipboardData: data, bubbles: true, cancelable: true});
		input.dispatchEvent(ev);
		return ev.defaultPrevented;
	});
	expect(prevented).toBe(false);
	await expect(thumbnails(page)).toHaveCount(0);

	// Leaving command mode restores #upload and clears the lingering refusal alert.
	await typebox(page).click();
	await page.keyboard.press("Escape");
	await expect(page.getByRole("alert")).toHaveCount(0);
	await expect(page.locator("#upload")).toBeVisible();
	await page.locator("#upload").click();
	await expect(page.getByText("Upload files")).toBeVisible();
});

test("while a command is active in a channel without ATTACH_FILES, pasting a file says files aren't allowed here", async ({
	page,
}) => {
	await openChannel(page, TEXT_ONLY_CHANNEL.name);
	await expect(page.locator("#channelname")).toContainText(TEXT_ONLY_CHANNEL.name);
	await typebox(page).click();
	await typebox(page).pressSequentially("/e2e");
	await page.locator("#searchOptions").getByText("e2evisible").first().click();

	await pasteFile(page);
	await expect(page.getByRole("alert")).toHaveText("You can't attach files in this channel.");
	await expect(thumbnails(page)).toHaveCount(0);
});

test("files picked via the upload picker after command mode starts show the command refusal", async ({
	page,
}) => {
	const [command] = MOCK_COMMAND_INDEX.application_commands;
	const option = {type: 3, name: "note", description: "A note", required: true};
	await page.route(/application-command-index/, (route) =>
		route.fulfill({
			json: {...MOCK_COMMAND_INDEX, application_commands: [{...command, options: [option]}]},
		}),
	);

	// Open the upload picker before command mode starts.
	const chooser = page.waitForEvent("filechooser");
	await page.locator("#upload").click();
	await page.locator(".contextmenu button", {hasText: "Upload"}).click();
	const picker = await chooser;

	// Enter command mode while the file picker is still open.
	await typebox(page).click();
	await typebox(page).pressSequentially("/e2e");
	await page.locator("#searchOptions").getByText("e2evisible").first().click();
	await expect(typebox(page).locator("input").first()).toBeVisible();

	await picker.setFiles([{name: "late.txt", mimeType: "text/plain", buffer: Buffer.from("x")}]);
	await expect(page.locator("#realbox").getByRole("alert")).toHaveText(
		"You can't attach files while filling in a command.",
	);
	await expect(thumbnails(page)).toHaveCount(0);
});

test("an open channel that turns NSFW locks its composer and refuses files until it turns back", async ({
	page,
	mockInstance,
	browserName,
}) => {
	test.skip(browserName !== "chromium", "requires Chromium CDP Input.dispatchDragEvent");
	await expect(typebox(page)).toHaveAttribute("contenteditable", "plaintext-only");
	await expect(page.locator("#upload")).toBeVisible();

	mockInstance.sendGatewayEvent({
		op: 0,
		t: "CHANNEL_UPDATE",
		d: {...MOCK_CHANNEL, nsfw: true},
	});
	await expect(typebox(page)).toHaveAttribute("contenteditable", "false");
	await expect(page.locator("#upload")).toBeHidden();

	await pasteFile(page);
	const drop = await dragFileOver(page, page.locator("#channelw"));
	expect(await overlay(page).isHidden()).toBe(true);
	await drop();
	await expect(thumbnails(page)).toHaveCount(0);

	mockInstance.sendGatewayEvent({
		op: 0,
		t: "CHANNEL_UPDATE",
		d: {...MOCK_CHANNEL, nsfw: false},
	});
	await expect(typebox(page)).toHaveAttribute("contenteditable", "plaintext-only");
	await expect(page.locator("#upload")).toBeVisible();
});

const LOCKED = [
	{
		what: "a channel you can't send in",
		name: READ_ONLY_CHANNEL.name,
		arrived: (page: Page) => expect(typebox(page)).toHaveAttribute("contenteditable", "false"),
	},
	{
		what: "a forum",
		name: MOCK_FORUM_CHANNEL.name,
		arrived: (page: Page) => expect(page.locator(".forumSearch")).toBeVisible(),
	},
	{
		what: "a channel behind the NSFW gate",
		name: MOCK_NSFW_CHANNEL.name,
		arrived: (page: Page) => expect(page.getByRole("button", {name: "Yes"})).toBeVisible(),
	},
];
for (const {what, name, arrived} of LOCKED) {
	test(`no file is attached in ${what}`, async ({page, browserName}) => {
		test.skip(browserName !== "chromium", "requires Chromium CDP Input.dispatchDragEvent");
		await openChannel(page, name);
		await expect(page.locator("#channelname")).toContainText(name);
		await arrived(page);
		await pasteFile(page);
		const drop = await dragFileOver(page, page.locator("#channelw"));
		expect(await overlay(page).isHidden()).toBe(true);
		const url = page.url();
		await drop();
		expect(page.url()).toBe(url);
		await expect(thumbnails(page)).toHaveCount(0);

		await openChannel(page, MOCK_CHANNEL.name);
		await expect(typebox(page)).toHaveAttribute("contenteditable", "plaintext-only");
		await (
			await dragFileOver(page, page.locator("#channelw"))
		)();
		await expect(thumbnails(page)).toHaveCount(1);
	});
}

for (const {what, channel, polls} of [
	{what: "you may send polls", channel: NO_FILES_CHANNEL, polls: true},
	{what: "you may not send polls either", channel: TEXT_ONLY_CHANNEL, polls: false},
]) {
	test(`no file is attached where you may only write, and ${what}`, async ({page, browserName}) => {
		test.skip(browserName !== "chromium", "requires Chromium CDP Input.dispatchDragEvent");
		await openChannel(page, channel.name);
		await expect(page.locator("#channelname")).toContainText(channel.name);
		await expect(typebox(page)).toHaveAttribute("contenteditable", "plaintext-only");

		const drop = await dragFileOver(page, page.locator("#channelw"));
		expect(await overlay(page).isHidden()).toBe(true);
		const url = page.url();
		await drop();
		expect(page.url()).toBe(url);
		await expect(thumbnails(page)).toHaveCount(0);

		// A paste shows no sign beforehand that it won't be taken.
		await pasteFile(page);
		await expect(page.getByRole("alert")).toHaveText("You can't attach files in this channel.");
		await expect(thumbnails(page)).toHaveCount(0);

		const upload = page.locator("#upload");
		if (polls) {
			await upload.click();
			await expect(page.getByText("Make poll")).toBeVisible();
			await expect(page.getByText("Upload files")).toHaveCount(0);
		} else {
			await expect(upload).toBeHidden();
		}
	});
}

test("where files aren't taken, text copied with one is still pasted", async ({page}) => {
	await openChannel(page, TEXT_ONLY_CHANNEL.name);
	await expect(page.locator("#channelname")).toContainText(TEXT_ONLY_CHANNEL.name);
	await typebox(page).click();
	await typebox(page).evaluate((box) => {
		const data = new DataTransfer();
		data.items.add(new File(["x"], "shot.png", {type: "image/png"}));
		data.setData("text/plain", "a table cell");
		box.dispatchEvent(
			new ClipboardEvent("paste", {clipboardData: data, bubbles: true, cancelable: true}),
		);
	});
	await expect(typebox(page)).toHaveText("a table cell");
	await expect(page.getByRole("alert")).toHaveCount(0);
	await expect(thumbnails(page)).toHaveCount(0);
});

test("where files aren't taken, a file pasted outside the box says so, text or not", async ({
	page,
}) => {
	await openChannel(page, TEXT_ONLY_CHANNEL.name);
	await expect(page.locator("#channelname")).toContainText(TEXT_ONLY_CHANNEL.name);
	await pasteFile(page, "a table cell");
	await expect(page.getByRole("alert")).toHaveText("You can't attach files in this channel.");
	await expect(thumbnails(page)).toHaveCount(0);
});

test("the upload button lists uploads where files are taken", async ({page}) => {
	await page.locator("#upload").click();
	await expect(page.getByText("Upload files")).toBeVisible();
});

test("a file held over a server or channel row is not that row's to take", async ({
	page,
	browserName,
}) => {
	test.skip(browserName !== "chromium", "requires Chromium CDP Input.dispatchDragEvent");
	await openChannel(page, READ_ONLY_CHANNEL.name);
	await expect(typebox(page)).toHaveAttribute("contenteditable", "false");
	const url = page.url();
	const row = page.locator("#channels button.channelbutton", {hasText: READ_ONLY_CHANNEL.name});
	const dropOnRow = await dragFileOver(page, row);
	await expect(page.locator(".dragTopView, .dragBottomView")).toHaveCount(0);
	await dropOnRow();

	const icon = page.locator("#servers img.servericon").filter({visible: true}).first();
	await (
		await dragFileOver(page, icon)
	)();
	// The browser would leave the app to show the file. That it did not leaves nothing to wait for;
	// a file from this machine opens well within this.
	await page.waitForTimeout(500);
	expect(page.url()).toBe(url);
	expect(page.context().pages()).toHaveLength(1);
	await expect(page.locator("#channels")).toBeVisible();
});

test("typing with the chat focused goes to the message box, unless it's locked", async ({page}) => {
	const box = typebox(page);
	// Focus somewhere in the chat that takes no text.
	const focusChat = () =>
		page.locator("#scrollWrap").evaluate((chat) => {
			const spot = document.createElement("button");
			spot.id = "spot";
			spot.onclick = () => (spot.dataset.clicks = String(+(spot.dataset.clicks ?? 0) + 1));
			chat.append(spot);
			spot.focus();
		});
	await focusChat();
	await page.keyboard.press("Space");
	await expect(page.locator("#spot")).toHaveAttribute("data-clicks", "1");
	await expect(box).toHaveText("");
	await page.keyboard.type("hello");
	await expect(box).toHaveText("hello");

	await openChannel(page, READ_ONLY_CHANNEL.name);
	await expect(box).toHaveAttribute("contenteditable", "false");
	await focusChat();
	const spot = page.locator("#spot").last();
	await spot.evaluate((spot) => getSelection()!.selectAllChildren(spot.parentElement!));
	await page.keyboard.type("x");
	await expect(spot).toBeFocused();
	// What is selected in the chat stays selected.
	expect(await box.evaluate((box) => box.contains(getSelection()!.anchorNode))).toBe(false);
});

test("no file is attached while a voice channel's chat is hidden", async ({
	page,
	mockInstance,
	browserName,
}) => {
	test.skip(browserName !== "chromium", "requires Chromium CDP Input.dispatchDragEvent");
	// A voice channel opens as voice only once READY_SUPPLEMENTAL says voice is on here.
	mockInstance.sendGatewayEvent({
		op: 0,
		t: "READY_SUPPLEMENTAL",
		s: 90,
		d: {guilds: [{voice_states: []}], merged_presences: {friends: []}},
	});
	await openChannel(page, MOCK_VOICE_CHANNEL.name);
	const chatButton = page.locator("#voiceArea .callVoiceIcon:has(.svg-frmessage)");
	await expect(chatButton).toBeVisible();
	await expect(page.locator("#chatArea")).toBeHidden();
	const drop = await dragFileOver(page, page.locator("#voiceArea"));
	expect(await overlay(page).isHidden()).toBe(true);
	await drop();
	await pasteFile(page);
	await expect(thumbnails(page)).toHaveCount(0);

	await chatButton.click();
	const dropOnChat = await dragFileOver(page, page.locator("#channelw"));
	await dropOnChat();
	await expect(thumbnails(page)).toHaveCount(1);
});
