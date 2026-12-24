import {expect, type Page} from "@playwright/test";
import {DESKTOP, authedTest as test, openMockChannel} from "./fixtures";
import type {MockClosedChat} from "./mock";

const closedChat = (n: number, username: string, discriminator: string): MockClosedChat => ({
	id: `120000000000000030${n}`,
	type: 1,
	icon: null,
	name: null,
	origin_channel_id: null,
	last_message_id: `140000000000000030${n}`,
	recipients: [
		{id: `120000000000000040${n}`, username, discriminator, avatar: null, public_flags: 0},
	],
});
const CLOSED = [closedChat(2, "Deleted User", "0000"), closedChat(1, "sam", "0001")];

const entry = (page: Page) => page.getByRole("button", {name: "Closed chats"});
const list = (page: Page) => page.getByRole("dialog", {name: "Closed chats"});

// The fixture mounts the server only for a test that names it.
test.beforeEach(({mockInstance: _}) => {});

async function openDms(page: Page) {
	await openMockChannel(page);
	await page.locator("#servers .home").first().dispatchEvent("click");
	await expect(page.locator("#channels .dmline")).toBeAttached();
	// The phone layout has the chat in front.
	const back = page.locator("#maintoggleicon");
	if (await back.isVisible()) await back.click();
}

for (const viewport of [
	{width: 412, height: 915},
	{width: 1280, height: 800},
]) {
	test.describe(`at ${viewport.width}px`, () => {
		test.use({viewport, mockInstanceOptions: {closedChats: CLOSED}});

		test("a closed chat with a deleted account opens again from the list", async ({page}, info) => {
			await openDms(page);
			await entry(page).click();
			await expect(list(page).getByRole("listitem")).toHaveText([/Deleted User/, /sam/]);
			await expect(page.getByRole("dialog")).toHaveCount(1);
			await page.screenshot({path: info.outputPath("list.png")});

			await list(page)
				.getByRole("button", {name: /Deleted User/})
				.click();
			await expect(list(page)).toHaveCount(0);
			await expect(page.locator("#channelname")).toHaveText("Deleted User");
			await expect(page.locator("#composerClosedReason")).toBeInViewport({ratio: 1});
			await expect(page.locator("#channels .liststyle", {hasText: "Deleted User"})).toHaveCount(1);
		});
	});
}

for (const [layout, device] of [
	["a phone", {}],
	["a narrow window on a computer", {...DESKTOP, viewport: {width: 500, height: 800}}],
	["a wide window on a computer", DESKTOP],
] as const) {
	test.describe(`from the keyboard on ${layout}`, () => {
		test.use({...device, mockInstanceOptions: {closedChats: CLOSED}});

		for (const [name, focused] of [
			["Deleted User", "composerClosedReason"],
			["sam", "typebox"],
		]) {
			test(`the focus follows the chat with ${name}`, async ({page}) => {
				await openDms(page);
				await entry(page).press("Enter");
				await list(page)
					.getByRole("button", {name: new RegExp(name)})
					.press("Enter");
				await expect(page.locator("#channelname")).toHaveText(name);
				await expect(list(page)).toHaveCount(0);
				await expect(page.locator(`#${focused}`)).toBeFocused();
				if (layout !== "a narrow window on a computer") return;

				await page.locator("#maintoggleicon").press("Enter");
				await page.locator("#channels").getByRole("button", {name, exact: true}).press("Space");
				await expect(page.locator(`#${focused}`)).toBeFocused();
			});
		}
	});
}

test.describe("on a server that can't list closed chats", () => {
	test.use({mockInstanceOptions: {closedChats: "unsupported"}});

	test("the header has no entry for them", async ({page, mockInstance}) => {
		const answered = page.waitForResponse((res) => res.url().includes("/channels/closed"));
		await openDms(page);
		expect((await answered).status()).toBe(404);
		await expect(page.getByRole("button", {name: "New direct message"})).toBeVisible();
		await expect(page.locator(".closedChatsBtn")).toBeHidden();
		expect(
			mockInstance.capturedRequests.filter((r) => r.pathname.endsWith("/channels/closed")),
		).toHaveLength(1);
	});
});
