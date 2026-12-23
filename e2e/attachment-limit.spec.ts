import {expect, type Page} from "@playwright/test";
import {DESKTOP, openMockChannel, authedTest as test} from "./fixtures";

// A file over the instance's size limit is refused when it's picked, whichever way it comes in,
// rather than after the whole upload.
test.use({
	...DESKTOP,
	mockInstanceOptions: {policiesConfig: {limits_message_maxAttachmentSize: 100}},
});

test.beforeEach(async ({page, mockInstance}) => {
	void mockInstance;
	const config = page.waitForResponse((r) => r.url().endsWith("/policies/instance/config"));
	await openMockChannel(page);
	await config;
});

/** Hands the page a file at the limit and one over it, as a paste or a drop. */
async function handOver(page: Page, how: "paste" | "drop") {
	await page.evaluate((how) => {
		const data = new DataTransfer();
		data.items.add(new File(["x".repeat(100)], "fits.txt", {type: "text/plain"}));
		data.items.add(new File(["x".repeat(101)], "huge.txt", {type: "text/plain"}));
		document.dispatchEvent(
			how === "paste"
				? new ClipboardEvent("paste", {clipboardData: data, cancelable: true})
				: new DragEvent("drop", {dataTransfer: data, cancelable: true}),
		);
	}, how);
}

async function upload(page: Page) {
	const chooser = page.waitForEvent("filechooser");
	await page.locator("#upload").click();
	await page.locator(".contextmenu button", {hasText: "Upload"}).click();
	const file = (name: string, size: number) => ({
		name,
		mimeType: "text/plain",
		buffer: Buffer.alloc(size, "x"),
	});
	await (await chooser).setFiles([file("fits.txt", 100), file("huge.txt", 101)]);
}

for (const how of ["paste", "drop", "upload"] as const) {
	test(`a file over the size limit is left out and named (${how})`, async ({page}) => {
		if (how === "upload") await upload(page);
		else await handOver(page, how);

		await expect(page.locator("#realbox").getByRole("alert")).toHaveText(
			"Too big to send (the limit is 100 bytes per file): huge.txt",
		);
		await expect(page.locator("#pasteimage .containedFile")).toHaveCount(1);
		await expect(page.locator("#pasteimage")).toContainText("fits.txt");
	});
}

/** Pastes files of these sizes into the message box, with text beside them. */
async function pasteWithText(page: Page, ...sizes: number[]) {
	await page.locator("#typebox").click();
	await page.locator("#typebox").evaluate((box, sizes) => {
		const data = new DataTransfer();
		for (const size of sizes) data.items.add(new File(["x".repeat(size)], `${size}.txt`));
		data.setData("text/plain", "a table cell");
		box.dispatchEvent(
			new ClipboardEvent("paste", {clipboardData: data, bubbles: true, cancelable: true}),
		);
	}, sizes);
}

test("text pasted beside a file that is too big still goes in", async ({page}) => {
	await pasteWithText(page, 101);
	await expect(page.locator("#realbox").getByRole("alert")).toContainText("101.txt");
	await expect(page.locator("#pasteimage .containedFile")).toHaveCount(0);
	await expect(page.locator("#typebox")).toHaveText("a table cell");
});

test("text pasted beside a file that fits stays out, as with any file", async ({page}) => {
	await pasteWithText(page, 100, 101);
	await expect(page.locator("#pasteimage .containedFile")).toHaveCount(1);
	await expect(page.locator("#typebox")).toHaveText("");
});
