import {expect} from "@playwright/test";
import {openMockChannel, authedTest as test} from "./fixtures";
import {MOCK_COMMAND_INDEX, MOCK_INSTANCE_ORIGIN} from "./mock";

// Minimal 1x1 PNG so the uploaded payload has real image bytes.
const SAMPLE_PNG = Buffer.from(
	"iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=",
	"base64",
);

test("a slash command with an attachment option uploads the file and pairs it in POST /interactions", async ({
	page,
	mockInstance,
	browserName,
}) => {
	const [command] = MOCK_COMMAND_INDEX.application_commands;
	const option = {type: 11, name: "picture", description: "A file", required: true};
	await page.route(/application-command-index/, (route) =>
		route.fulfill({
			json: {
				...MOCK_COMMAND_INDEX,
				application_commands: [{...command, options: [option]}],
			},
		}),
	);

	const slotRequests: {files?: {filename: string; file_size: number; id: string}[]}[] = [];
	let uploadedRefId = "";
	await page.route(/\/api\/v9\/channels\/\d+\/attachments$/, (route) => {
		const body = route.request().postDataJSON() as {
			files?: {filename: string; file_size: number; id: string}[];
		};
		slotRequests.push(body);
		uploadedRefId = String(body.files?.[0]?.id ?? "0");
		return route.fulfill({
			json: {
				attachments: [
					{
						id: uploadedRefId,
						upload_url: `${MOCK_INSTANCE_ORIGIN}/up/0`,
						upload_filename: "77/0/shot.png",
					},
				],
			},
		});
	});

	const putRequests: {method: string; bodyLength: number | null}[] = [];
	await page.route(`${MOCK_INSTANCE_ORIGIN}/up/0`, (route) => {
		const req = route.request();
		putRequests.push({
			method: req.method(),
			bodyLength: req.postDataBuffer()?.byteLength ?? null,
		});
		return route.fulfill({status: 200, body: ""});
	});

	const interactionBodies: Record<string, any>[] = [];
	mockInstance.onInteractions = (route, body) => {
		interactionBodies.push(body as Record<string, any>);
		return route.fulfill({status: 204, body: ""});
	};

	await openMockChannel(page);

	const typebox = page.locator("#typebox");
	await typebox.click();
	await typebox.pressSequentially("/e2e");
	await page.locator("#searchOptions").getByText("e2evisible").first().click();

	const fileInput = typebox.locator('input[type="file"]');
	await expect(fileInput).toBeVisible();

	await fileInput.setInputFiles({
		name: "shot.png",
		mimeType: "image/png",
		buffer: SAMPLE_PNG,
	});

	// Wait for the upload PUT to finish and the option's status span to reflect the filename.
	await expect(typebox.locator(".commandinput")).toContainText("shot.png");
	expect(slotRequests).toHaveLength(1);
	expect(slotRequests[0].files).toEqual([
		{filename: "shot.png", file_size: SAMPLE_PNG.byteLength, id: uploadedRefId},
	]);
	expect(putRequests).toHaveLength(1);
	expect(putRequests[0].method).toBe("PUT");
	// Playwright WebKit returns null for postDataBuffer() on fetch() PUT with a File body;
	// verify the exact uploaded byte count on Chromium.
	if (browserName !== "webkit") {
		expect(putRequests[0].bodyLength).toBe(SAMPLE_PNG.byteLength);
	}

	// On phone, Enter inserts a newline and #mobileSend submits the active command.
	const sendButton = page.locator("#mobileSend");
	await expect(sendButton).toBeVisible();
	await sendButton.click();

	await expect.poll(() => interactionBodies.length).toBe(1);
	const interactionBody = interactionBodies[0];
	expect(interactionBody.type).toBe(2);
	expect(interactionBody.data.name).toBe("e2evisible");
	expect(interactionBody.data.options).toEqual([{name: "picture", type: 11, value: uploadedRefId}]);
	expect(interactionBody.data.attachments).toEqual([
		{id: uploadedRefId, filename: "shot.png", uploaded_filename: "77/0/shot.png"},
	]);

	// Successful submit tears down command mode cleanly.
	await expect(typebox.locator(".commandinput")).toHaveCount(0);
});
