import {expect, type Page} from "@playwright/test";
import {
	DESKTOP,
	MOCK_CHANNEL,
	MOCK_GUILD_ID,
	MOCK_VOICE_CHANNEL,
	type MockInstanceHandle,
	openMockChannel,
	authedTest as test,
} from "./fixtures";

test.use({...DESKTOP, mockInstanceOptions: {extraChannels: [MOCK_VOICE_CHANNEL]}});

const handle = (page: Page) => page.getByRole("separator", {name: "Resize call and chat"});
const width = async (page: Page, id: string) => (await page.locator(id).boundingBox())!.width;
const row = (page: Page, name: string) =>
	page.locator("#channels button.channelbutton", {hasText: name});

async function openVoiceChat(page: Page, mockInstance: MockInstanceHandle) {
	// A voice channel opens as voice only once READY_SUPPLEMENTAL says voice is on here.
	mockInstance.sendGatewayEvent({
		op: 0,
		t: "READY_SUPPLEMENTAL",
		s: 90,
		d: {guilds: [{voice_states: []}], merged_presences: {friends: []}},
	});
	await expect(page.locator("#scrollWrap .messagediv").first()).toBeVisible();
	await row(page, MOCK_VOICE_CHANNEL.name).click();
	const chatButton = page.locator("#voiceArea .callVoiceIcon:has(.svg-frmessage)");
	await expect(chatButton).toBeVisible();
	await expect(handle(page)).toBeHidden();
	await chatButton.click();
	await expect(handle(page)).toBeVisible();
	// The member list closes for a call, and the edge moves until it has.
	await expect.poll(() => width(page, "#sideContainDiv")).toBe(0);
	return chatButton;
}

/** The side panel changes its width over a third of a second, moving the rest with it. */
const panelSettled = (page: Page) =>
	page.locator("#sideContainDiv").evaluate(async (panel) => {
		await Promise.allSettled(panel.getAnimations().map((animation) => animation.finished));
	});

/** Drags the edge by `dx`, grabbing the handle away from its middle. */
async function drag(page: Page, dx: number) {
	const box = (await handle(page).boundingBox())!;
	const x = box.x + 4;
	const y = box.y + box.height / 3;
	await page.mouse.move(x, y);
	await page.mouse.down();
	await page.mouse.move(x + dx, y, {steps: 4});
	await page.mouse.up();
}

test("dragging the edge resizes a call's chat, and the width is kept", async ({
	page,
	mockInstance,
}) => {
	await openMockChannel(page);
	const chatButton = await openVoiceChat(page, mockInstance);
	const chat = await width(page, "#chatArea");
	const call = await width(page, "#voiceArea");

	await drag(page, 60);
	expect(Math.abs((await width(page, "#chatArea")) - (chat - 60))).toBeLessThanOrEqual(1);
	expect(Math.abs((await width(page, "#voiceArea")) - (call + 60))).toBeLessThanOrEqual(1);
	const kept = await width(page, "#chatArea");

	// Closing the chat gives the call the whole row, and the handle goes with it.
	await chatButton.click();
	await expect(handle(page)).toBeHidden();
	expect(Math.abs((await width(page, "#voiceArea")) - (chat + call))).toBeLessThanOrEqual(1);
	await chatButton.click();
	expect(await width(page, "#chatArea")).toBe(kept);

	// A text channel has the whole row too.
	await row(page, MOCK_CHANNEL.name!).click();
	await expect(page.locator("#voiceArea")).toBeHidden();
	await expect(handle(page)).toBeHidden();
	const text = await page.locator("#chatArea").evaluate((e) => ({
		chat: e.getBoundingClientRect().width,
		row: e.parentElement!.getBoundingClientRect().width,
	}));
	expect(text.chat).toBeGreaterThan(kept + 320);
	expect(text.chat).toBe(text.row);

	await openMockChannel(page);
	await openVoiceChat(page, mockInstance);
	expect(await width(page, "#chatArea")).toBe(kept);
});

test("neither the call nor its chat can be dragged away", async ({page, mockInstance}) => {
	await openMockChannel(page);
	await openVoiceChat(page, mockInstance);

	await drag(page, 2000);
	expect(await width(page, "#chatArea")).toBe(240);
	await drag(page, -2000);
	expect(Math.round(await width(page, "#voiceArea"))).toBe(320);
	// The buttons still fit in the narrowest call.
	const fits = await page.locator("#voiceArea .buttonRow").evaluate((buttons) => {
		const area = buttons.parentElement!.getBoundingClientRect();
		return Array.from(buttons.children).every((button) => {
			const box = button.getBoundingClientRect();
			return box.left >= area.left && box.right <= area.right;
		});
	});
	expect(fits).toBe(true);
});

test("the edge moves with the keyboard, says where it is, and is kept", async ({
	page,
	mockInstance,
}) => {
	await openMockChannel(page);
	await openVoiceChat(page, mockInstance);
	const chat = await width(page, "#chatArea");
	const edge = handle(page);
	await edge.focus();

	await page.keyboard.press("ArrowRight");
	await page.keyboard.press("ArrowRight");
	await page.keyboard.press("ArrowLeft");
	expect(Math.abs((await width(page, "#chatArea")) - (chat - 24))).toBeLessThanOrEqual(1.5);

	await page.keyboard.press("End");
	expect(await width(page, "#chatArea")).toBe(240);
	const max = await edge.getAttribute("aria-valuemax");
	expect(Number(max)).toBeGreaterThan(50);
	await expect(edge).toHaveAttribute("aria-valuenow", max!);

	await page.keyboard.press("Home");
	expect(Math.round(await width(page, "#voiceArea"))).toBe(320);
	await expect(edge).toHaveAttribute("aria-valuenow", (await edge.getAttribute("aria-valuemin"))!);
	const kept = await width(page, "#chatArea");

	await openMockChannel(page);
	await openVoiceChat(page, mockInstance);
	expect(await width(page, "#chatArea")).toBe(kept);
});

test("a width kept from a wide window leaves the call its room in a narrow one", async ({
	page,
	mockInstance,
}) => {
	await openMockChannel(page);
	await openVoiceChat(page, mockInstance);
	await handle(page).focus();
	await page.keyboard.press("Home");

	await page.setViewportSize({width: 900, height: 800});

	const total = await page.locator("#chatArea").evaluate((e) => e.parentElement!.clientWidth);
	await expect
		.poll(async () => Math.round(await width(page, "#voiceArea")))
		.toBe(Math.round(Math.min(320, total * 0.6)));
	await panelSettled(page);
	const chat = (await page.locator("#chatArea").boundingBox())!;
	expect(Math.round(chat.x + chat.width)).toBe(900);
	// A wider window leaves a sized chat as it is: the share the call has still follows.
	await page.setViewportSize({width: 1280, height: 800});
	await page.keyboard.press("End");
	const share = await handle(page).getAttribute("aria-valuenow");
	await page.setViewportSize({width: 1600, height: 800});
	await expect.poll(() => width(page, "#chatArea")).toBe(240);
	await expect
		.poll(async () => Number(await handle(page).getAttribute("aria-valuenow")))
		.toBeGreaterThan(Number(share));
});

test("a search opened beside a call and its chat is on screen", async ({page, mockInstance}) => {
	await page.route(`**/api/v9/guilds/${MOCK_GUILD_ID}/messages/search/?*`, (route) =>
		route.fulfill({json: {messages: [], total_results: 0}}),
	);
	const viewport = {width: 1600, height: 800};
	await page.setViewportSize(viewport);
	await openMockChannel(page);
	await openVoiceChat(page, mockInstance);
	const panel = page.locator("#sideContainDiv");
	const inView = async () => {
		const box = (await panel.boundingBox())!;
		return {wide: box.width >= 300, onScreen: box.x + box.width <= viewport.width};
	};
	// With nothing in it, the panel takes no room from the call.
	await expect.poll(async () => (await panel.boundingBox())!.width).toBe(0);

	await page.locator("#searchBox").fill("zebra");
	await page.locator("#searchBox").press("Enter");

	await expect.poll(inView).toEqual({wide: true, onScreen: true});
	const chat = await width(page, "#chatArea");
	await drag(page, 40);
	expect(Math.abs((await width(page, "#chatArea")) - (chat - 40))).toBeLessThanOrEqual(1);
});
