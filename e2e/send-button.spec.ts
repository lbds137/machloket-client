import {expect} from "@playwright/test";
import {openMockChannel, authedTest as test} from "./fixtures";
import {MOCK_CHANNEL} from "./mock";

test("the send button is reached with Tab, sends on Enter, and gives the box its focus back", async ({
	page,
	mockInstance,
}) => {
	// mount the mock's routes; the handle stays unread
	void mockInstance;
	await openMockChannel(page);
	const typebox = page.locator("#typebox");
	const send = page.getByRole("button", {name: "Send message", exact: true});
	await expect(send, "nothing to send yet").toHaveCount(0);

	await typebox.click();
	await page.keyboard.type("sent from the keyboard");
	await expect(send).toBeVisible();
	await page.locator("#emojiTB").focus();
	await page.keyboard.press("Tab");
	await expect(send).toBeFocused();
	await page.keyboard.press("Enter");

	await expect(page.locator("#channelw").getByText("sent from the keyboard")).toBeVisible();
	await expect(typebox).toHaveText("");
	await expect(send, "gone with the text").toHaveCount(0);
	await expect(typebox).toBeFocused();
});

test("a press slow mode refuses leaves the focus on the button", async ({page, mockInstance}) => {
	await openMockChannel(page);
	const typebox = page.locator("#typebox");
	const send = page.locator("#mobileSend");
	await typebox.click();
	await page.keyboard.type("the first one goes out");
	await send.tap();
	await expect(page.locator("#channelw").getByText("the first one goes out")).toBeVisible();

	mockInstance.sendGatewayEvent({
		op: 0,
		t: "CHANNEL_UPDATE",
		s: 90,
		d: {...MOCK_CHANNEL, rate_limit_per_user: 600},
	});
	await expect(page.locator(".slowmodeTimer")).toBeVisible();
	await typebox.click();
	await page.keyboard.type("too soon");
	await send.focus();
	await page.keyboard.press("Enter");

	await expect(typebox).toHaveText("too soon");
	await expect(send).toBeFocused();
});

test("a tap on it leaves the phone's keyboard as it was: up while the box has focus, down if not", async ({
	page,
	mockInstance,
}) => {
	// mount the mock's routes; the handle stays unread
	void mockInstance;
	await openMockChannel(page);
	const typebox = page.locator("#typebox");
	const send = page.locator("#mobileSend");
	await typebox.tap();
	await page.keyboard.type("first");
	await send.tap();
	await expect(page.locator("#channelw").getByText("first", {exact: true})).toBeVisible();
	await expect(typebox).toBeFocused();

	// Straight on to the next one, with no tap on the box.
	await page.keyboard.type("second");
	await expect(typebox).toHaveText("second");
	await typebox.blur();
	await send.tap();
	await expect(page.locator("#channelw").getByText("second", {exact: true})).toBeVisible();
	await expect(typebox).toHaveText("");
	await expect(typebox).not.toBeFocused();
});

// Phone keyboards compose every word, so a tap on send usually lands inside one.
test("a tap while a word is being composed sends it whole, and the box is empty for the next", async ({
	page,
	mockInstance,
	browserName,
}) => {
	test.skip(browserName !== "chromium", "requires Chromium CDP Input.imeSetComposition");
	await openMockChannel(page);
	const contents = () =>
		mockInstance.capturedRequests
			.filter((req) => req.method === "POST" && req.pathname.endsWith("/messages"))
			.map((req) => (req.body as {content: string}).content);
	const typebox = page.locator("#typebox");
	const send = page.locator("#mobileSend");
	const cdp = await page.context().newCDPSession(page);
	const compose = (text: string) =>
		cdp.send("Input.imeSetComposition", {
			text,
			selectionStart: text.length,
			selectionEnd: text.length,
		});

	await typebox.tap();
	await page.keyboard.type("hello ");
	await compose("wor");
	await compose("world");
	await send.tap();
	await expect.poll(contents).toEqual(["hello world"]);
	await expect(typebox).toHaveText("");
	await expect(typebox).toBeFocused();
	await expect(send, "nothing left to send").toHaveCSS("visibility", "hidden");

	await compose("nex");
	await compose("next");
	await cdp.send("Input.insertText", {text: "next "});
	await expect(typebox).toHaveText("next ");
	await send.tap();
	await expect.poll(contents).toEqual(["hello world", "next "]);
});

test("one short word can be sent while the keyboard is still composing it", async ({
	page,
	mockInstance,
	browserName,
}) => {
	test.skip(browserName !== "chromium", "requires Chromium CDP Input.imeSetComposition");
	await openMockChannel(page);
	const typebox = page.locator("#typebox");
	const cdp = await page.context().newCDPSession(page);
	const send = page.locator("#mobileSend");
	await typebox.tap();
	await cdp.send("Input.imeSetComposition", {text: "o", selectionStart: 1, selectionEnd: 1});
	await expect(send).toBeVisible();
	await cdp.send("Input.imeSetComposition", {text: "", selectionStart: 0, selectionEnd: 0});
	await expect(send, "the word was dropped").toHaveCSS("visibility", "hidden");
	await cdp.send("Input.imeSetComposition", {text: "ok", selectionStart: 2, selectionEnd: 2});
	await send.tap();

	await expect
		.poll(() =>
			mockInstance.capturedRequests
				.filter((req) => req.method === "POST" && req.pathname.endsWith("/messages"))
				.map((req) => (req.body as {content: string}).content),
		)
		.toEqual(["ok"]);
	await expect(typebox).toHaveText("");
	await expect(typebox).toBeFocused();
	await expect(send).toHaveCSS("visibility", "hidden");
});
