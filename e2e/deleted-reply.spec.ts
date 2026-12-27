import {expect} from "@playwright/test";
import {MOCK_CHANNEL_ID, MOCK_GUILD_ID, openMockChannel, authedTest as test} from "./fixtures";
import {MOCK_MEMBER, MOCK_PUBLIC_USER} from "./mock";
import type {messagejson} from "../src/webpage/jsontypes";

const DELETED_TARGET_ID = "1300000000000000001";
const NEIGHBOR_ID = "1300000000000000002";
const REPLY_TO_DELETED_ID = "1300000000000000003";

const LIVE_TARGET_ID = "1300000000000000010";
const LIVE_NEIGHBOR_ID = "1300000000000000011";
const LIVE_REPLY_ID = "1300000000000000012";

function makeMessage(overrides: Partial<messagejson> & {id: string; content: string}): messagejson {
	return {
		channel_id: MOCK_CHANNEL_ID,
		guild_id: MOCK_GUILD_ID,
		author: MOCK_PUBLIC_USER,
		member: MOCK_MEMBER,
		timestamp: "2025-01-01T12:00:00.000Z",
		edited_timestamp: null,
		tts: false,
		mention_everyone: false,
		mentions: [],
		mention_roles: [],
		attachments: [],
		embeds: [],
		reactions: [],
		nonce: `e2e-delreply-${overrides.id}`,
		pinned: false,
		type: 0,
		...overrides,
	};
}

// WebKit logs a console error for the Chromium-only viewport meta key `interactive-widget`
// (same filter as e2e/full-storage-boot.spec.ts).
function isIgnoredConsoleError(text: string): boolean {
	return (
		text.includes("Failed to load resource") ||
		text === 'Viewport argument key "interactive-widget" not recognized and ignored.'
	);
}

test.describe("reply to an already-deleted message", () => {
	test.use({
		mockInstanceOptions: {
			messages: [
				makeMessage({
					id: REPLY_TO_DELETED_ID,
					type: 19,
					content: "Replying to a deleted message",
					timestamp: "2025-01-01T12:02:00.000Z",
					message_reference: {
						message_id: DELETED_TARGET_ID,
						channel_id: MOCK_CHANNEL_ID,
						guild_id: MOCK_GUILD_ID,
					},
					referenced_message: null,
				}),
				makeMessage({
					id: NEIGHBOR_ID,
					content: "Neighbor content that must never appear in the reply chip",
					timestamp: "2025-01-01T12:01:00.000Z",
				}),
			],
		},
	});

	test("renders Deleted message instead of a neighbor and tapping it does not crash or replace it", async ({
		page,
		mockInstance,
	}) => {
		void mockInstance;
		const errors: string[] = [];
		page.on("pageerror", (err) => errors.push(err.message));
		page.on("console", (msg) => {
			if (msg.type() === "error" && !isIgnoredConsoleError(msg.text())) {
				errors.push(msg.text());
			}
		});

		await openMockChannel(page);

		const replyMessage = page.locator(".messagediv", {hasText: "Replying to a deleted message"});
		const replyHeader = replyMessage.locator(".replyflex");
		await expect(replyHeader).toBeVisible();
		await expect(replyHeader).toContainText("Deleted message");
		await expect(replyHeader).not.toContainText("Neighbor content");

		// For an already-deleted target, .replytext is detached so tapping .replyflex is a
		// rendering/no-op check (the live-delete test below exercises Channel.focus()).
		await replyHeader.tap();
		await expect(replyHeader).toContainText("Deleted message");
		await expect(replyHeader).not.toContainText("Neighbor content");
		await expect(
			page.locator(".messagediv", {
				hasText: "Neighbor content that must never appear in the reply chip",
			}),
		).toBeVisible();
		await expect(replyMessage).toBeVisible();
		expect(errors).toEqual([]);
	});
});

test.describe("reply whose target is deleted while the channel is open", () => {
	const liveTarget = makeMessage({
		id: LIVE_TARGET_ID,
		content: "Target message before deletion",
		timestamp: "2025-01-01T12:00:00.000Z",
	});

	test.use({
		mockInstanceOptions: {
			messages: [
				makeMessage({
					id: LIVE_REPLY_ID,
					type: 19,
					content: "Reply to target that gets deleted",
					timestamp: "2025-01-01T12:02:00.000Z",
					message_reference: {
						message_id: LIVE_TARGET_ID,
						channel_id: MOCK_CHANNEL_ID,
						guild_id: MOCK_GUILD_ID,
					},
					referenced_message: liveTarget,
				}),
				makeMessage({
					id: LIVE_NEIGHBOR_ID,
					content: "Neighbor message that must stay visible",
					timestamp: "2025-01-01T12:01:00.000Z",
				}),
				liveTarget,
			],
		},
	});

	test("tapping the reply chip after the target is deleted keeps the channel messages intact", async ({
		page,
		mockInstance,
	}) => {
		const errors: string[] = [];
		page.on("pageerror", (err) => errors.push(err.message));
		page.on("console", (msg) => {
			if (msg.type() === "error" && !isIgnoredConsoleError(msg.text())) {
				errors.push(msg.text());
			}
		});

		await openMockChannel(page);

		const replyMessage = page.locator(".messagediv", {
			hasText: "Reply to target that gets deleted",
		});
		const replyChip = replyMessage.locator(".replytext");
		await expect(replyChip).toContainText("Target message before deletion");

		// Simulate the server deleting the referenced message while the user is viewing the channel.
		const missingTargetUrl = new RegExp(
			`/api/v9/channels/${MOCK_CHANNEL_ID}/messages/${LIVE_TARGET_ID}$`,
		);
		await page.route(missingTargetUrl, (route) =>
			route.fulfill({status: 404, json: {code: 10008, message: "Unknown Message"}}),
		);
		mockInstance.sendGatewayEvent({
			op: 0,
			t: "MESSAGE_DELETE",
			d: {id: LIVE_TARGET_ID, channel_id: MOCK_CHANNEL_ID, guild_id: MOCK_GUILD_ID},
		});
		await expect(
			page.locator(".messagediv .commentrow", {hasText: "Target message before deletion"}),
		).toHaveCount(0);

		// Tapping the reply chip now targets a deleted message: focus must bail out cleanly
		// without clearing the scroller, removing the existing DOM nodes, or logging "<id> not found".
		await replyMessage.evaluate((el) => el.setAttribute("data-kept", "1"));
		const missingGet = page.waitForResponse(
			(res) => missingTargetUrl.test(res.url()) && res.status() === 404,
		);
		await replyChip.tap();
		await missingGet;
		// Let the microtask continuation after the 404 response settle.
		await page.evaluate(() => new Promise((r) => setTimeout(r, 0)));

		await expect(
			page.locator(".messagediv", {hasText: "Neighbor message that must stay visible"}),
		).toBeVisible();
		await expect(replyMessage).toBeVisible();
		await expect(replyMessage).toHaveAttribute("data-kept", "1");
		expect(errors).toEqual([]);
	});
});
