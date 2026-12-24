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
	// A tap must not bring the phone keyboard back up.
	await expect(typebox).not.toBeFocused();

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
