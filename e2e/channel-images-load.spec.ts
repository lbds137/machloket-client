import {expect, type Page} from "@playwright/test";
import {
	DESKTOP,
	MOCK_CHANNEL_ID,
	MOCK_EMBED_POSTER_URL,
	MOCK_SINGLE_SELECT_MESSAGE_ID,
	openMockChannel,
	authedTest as test,
} from "./fixtures";

// An image that arrives after the channel has opened makes its message taller. What the
// viewer was looking at stays where it was.

test.use({...DESKTOP});

const view = (page: Page) =>
	page
		.locator("#scrollWrap .messagediv")
		.first()
		.evaluate((row) => {
			let root = row.parentElement!;
			while (!/auto|scroll/.test(getComputedStyle(root).overflowY)) root = root.parentElement!;
			return {
				top: root.scrollTop,
				height: root.scrollHeight,
				fromBottom: root.scrollHeight - root.scrollTop - root.clientHeight,
			};
		});

/** Keeps a message's image from arriving until the returned function is called, which resolves
 * once the message has grown and the scroller has had its say. */
async function holdImage(page: Page) {
	let release!: () => void;
	const held = new Promise<void>((resolve) => (release = resolve));
	await page.route(MOCK_EMBED_POSTER_URL, async (route) => {
		await held;
		await route.fallback();
	});
	return async () => {
		// The poster is on another host than the account's, so it is asked for only once its Load
		// button is pressed (utils/mediaGate.ts). Pressed from script: a pointer would scroll to it
		// first, and where the list sits is what these tests measure.
		const gate = page.locator("div:has(> img.bigembedimg) > .mediaGate");
		await gate.getByRole("button", {name: "Load"}).evaluate((b: HTMLButtonElement) => b.click());
		await expect(gate).toHaveCount(0);
		const before = (await view(page)).height;
		release();
		// Its embed says 480x360, and that room is held before it loads. The file is square, so
		// the message still grows by the difference: about 96 px.
		await expect.poll(async () => (await view(page)).height).toBeGreaterThan(before + 50);
		// Size observers report in the frame that lays the image out, before it is painted.
		await page.evaluate(
			() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))),
		);
	};
}

test("a reader at the top of the list isn't moved by an image loading below", async ({
	page,
	mockInstance,
}) => {
	void mockInstance;
	const imageArrives = await holdImage(page);
	// Nothing here has been read, so the channel opens at the first of its messages.
	await openMockChannel(page);
	expect((await view(page)).top).toBe(0);
	await imageArrives();
	expect((await view(page)).top).toBe(0);
});

test.describe("a channel read up to its newest message", () => {
	test.use({
		mockInstanceOptions: {
			readState: [
				{
					id: MOCK_CHANNEL_ID,
					channel_id: MOCK_CHANNEL_ID,
					last_message_id: MOCK_SINGLE_SELECT_MESSAGE_ID,
					mention_count: 0,
				},
			],
		},
	});

	test("opens there, and stays there when an image loads late", async ({page, mockInstance}) => {
		void mockInstance;
		const imageArrives = await holdImage(page);
		await openMockChannel(page);
		expect((await view(page)).fromBottom).toBeLessThan(4);
		await imageArrives();
		expect((await view(page)).fromBottom).toBeLessThan(4);
	});
});
