import {expect, type Locator, type Page} from "@playwright/test";
import type {channeljson} from "../src/webpage/jsontypes";
import {DESKTOP, openMockChannel, authedTest as test} from "./fixtures";
import {
	MOCK_CHANNEL,
	MOCK_CHANNEL_ID,
	MOCK_GUILD,
	MOCK_GUILD_ID,
	type MockInstanceHandle,
} from "./mock";

// The files waiting in the composer belong to a channel: they leave with it and come back with it,
// and each thumbnail's own controls keep acting on the list that gets sent.
const OTHER_CHANNEL: channeljson & {name: string} = {
	...MOCK_CHANNEL,
	id: "1200000000000000205",
	name: "elsewhere",
	topic: "",
	position: 5,
	// It has no messages: #general's newest here would open it at a message it doesn't have.
	last_message_id: null,
};

test.use({...DESKTOP, mockInstanceOptions: {extraChannels: [OTHER_CHANNEL]}});

test.beforeEach(({mockInstance}) => {
	// mount the mock's routes; the handle stays unread
	void mockInstance;
});

const channelRow = (page: Page, name: string) =>
	page.locator("#channels button.channelbutton", {hasText: name});
const thumbnails = (page: Page) => page.locator("#pasteimage .containedFile");
/** The mock's own server in the server list, by its icon. */
const mockServer = (page: Page) =>
	page.locator(`#servers img.servericon[src*="/icons/${MOCK_GUILD_ID}/"]`).filter({visible: true});

/** Pastes files into the composer the way the browser hands them over. */
async function attach(page: Page, ...names: string[]) {
	await page.evaluate((names) => {
		const data = new DataTransfer();
		for (const name of names) data.items.add(new File([name], name, {type: "text/plain"}));
		document.dispatchEvent(new ClipboardEvent("paste", {clipboardData: data, cancelable: true}));
	}, names);
}

/** Pastes plain text into the composer via markdown.ts's onpaste handler, which updates the box
 * via boxupdate() without firing an input event — leaving draft persistence to collectBox(). */
async function pasteText(page: Page, text: string) {
	await page.locator("#typebox").click();
	await page.evaluate((text) => {
		const box = document.getElementById("typebox")!;
		const data = new DataTransfer();
		data.setData("text/plain", text);
		box.dispatchEvent(
			new ClipboardEvent("paste", {clipboardData: data, bubbles: true, cancelable: true}),
		);
	}, text);
	await expect(page.locator("#typebox")).toHaveText(text);
}

async function awayAndBack(page: Page) {
	await channelRow(page, OTHER_CHANNEL.name).click();
	await expect(page.locator("#channelname")).toHaveText("#" + OTHER_CHANNEL.name);
	await expect(thumbnails(page)).toHaveCount(0);
	await channelRow(page, MOCK_CHANNEL.name).click();
	await expect(page.locator("#channelname")).toHaveText("#" + MOCK_CHANNEL.name);
}

/** Sends the composer and answers with the file names in the request, in order. */
async function sendAndReadFiles(page: Page) {
	const request = page.waitForRequest(
		(r) =>
			r.method() === "POST" &&
			new URL(r.url()).pathname === `/api/v9/channels/${MOCK_CHANNEL_ID}/messages`,
	);
	await page.locator("#typebox").click();
	await page.keyboard.press("Enter");
	const body = (await request).postDataBuffer()?.toString("latin1") ?? "";
	return [...body.matchAll(/filename="([^"]*)"/g)].map((match) => match[1]);
}

test("two files waiting in the composer both come back after a channel switch, and both send", async ({
	page,
}) => {
	await openMockChannel(page);
	await attach(page, "one.txt", "two.txt");
	await expect(thumbnails(page)).toHaveCount(2);

	await awayAndBack(page);

	await expect(thumbnails(page)).toHaveCount(2);
	expect(await sendAndReadFiles(page)).toEqual(["one.txt", "two.txt"]);
});

test("tapping the open channel again keeps both files", async ({page}) => {
	await openMockChannel(page);
	await attach(page, "one.txt", "two.txt");

	await channelRow(page, MOCK_CHANNEL.name).click();

	await expect(thumbnails(page)).toHaveCount(2);
	expect(await sendAndReadFiles(page)).toEqual(["one.txt", "two.txt"]);
});

test("a file already sent doesn't come back after a channel switch", async ({page}) => {
	await openMockChannel(page);
	await attach(page, "one.txt");
	expect(await sendAndReadFiles(page)).toEqual(["one.txt"]);
	await expect(thumbnails(page)).toHaveCount(0);

	await awayAndBack(page);

	await expect(thumbnails(page)).toHaveCount(0);
});

test("a file cleared with Escape doesn't come back after a channel switch", async ({page}) => {
	await openMockChannel(page);
	await attach(page, "one.txt");
	await page.locator("#typebox").click();
	await page.keyboard.press("Escape");
	await expect(thumbnails(page)).toHaveCount(0);

	await awayAndBack(page);

	await expect(thumbnails(page)).toHaveCount(0);
});

test("a spoiler marked after a channel switch is the one that sends", async ({page}) => {
	await openMockChannel(page);
	await attach(page, "one.txt");
	await awayAndBack(page);

	await thumbnails(page).locator(".svg-spoiler").click();

	expect(await sendAndReadFiles(page)).toEqual(["SPOILER_one.txt"]);
});

test("a file removed after a channel switch stays out of the send", async ({page}) => {
	await openMockChannel(page);
	await attach(page, "one.txt", "two.txt");
	await awayAndBack(page);

	await thumbnails(page).first().locator(".svg-delete").click();

	await expect(thumbnails(page)).toHaveCount(1);
	expect(await sendAndReadFiles(page)).toEqual(["two.txt"]);
});

/** Sends the composer once, refused, and waits for its files to come back. */
async function refuseSend(page: Page, files: number) {
	let refused = false;
	await page.route("**/api/v9/channels/*/messages", (route) => {
		// The first send only: a history read on the way must not use the refusal up.
		if (refused || route.request().method() !== "POST") return route.fallback();
		refused = true;
		return route.fulfill({status: 403, json: {code: 50013, message: "Missing Permissions"}});
	});
	await page.locator("#typebox").click();
	await page.keyboard.press("Enter");
	await expect(page.getByRole("alert")).toContainText("Missing Permissions");
	await expect(thumbnails(page)).toHaveCount(files);
}

test("a spoiler marked on a file a refused send gave back is the one that resends", async ({
	page,
}) => {
	await openMockChannel(page);
	await attach(page, "one.txt");
	await refuseSend(page, 1);

	await thumbnails(page).locator(".svg-spoiler").click();

	expect(await sendAndReadFiles(page)).toEqual(["SPOILER_one.txt"]);
});

/** Holds the next message POST until the returned function refuses it. */
async function holdSend(page: Page) {
	let refuse = () => {};
	const released = new Promise<void>((resolve) => {
		refuse = resolve;
	});
	let held = false;
	await page.route("**/api/v9/channels/*/messages", async (route) => {
		// The first send only: a history read on the way must not use the hold up.
		if (held || route.request().method() !== "POST") return route.fallback();
		held = true;
		await released;
		await route.fulfill({status: 403, json: {code: 50013, message: "Missing Permissions"}});
	});
	return refuse;
}

/** Sends the composer and holds the send, once it's left the client, until the returned function
 * refuses it. */
async function sendHeld(page: Page) {
	const refuse = await holdSend(page);
	const sent = page.waitForRequest((r) => r.method() === "POST" && r.url().endsWith("/messages"));
	await page.locator("#typebox").click();
	await page.keyboard.press("Enter");
	await sent;
	await expect(thumbnails(page)).toHaveCount(0);
	return refuse;
}

test("a file refused after a switch away and back comes back, and its controls still work", async ({
	page,
}) => {
	await openMockChannel(page);
	await attach(page, "one.txt");
	const refuse = await sendHeld(page);

	await awayAndBack(page);
	refuse();

	await expect(page.getByRole("alert")).toContainText("Missing Permissions");
	await expect(thumbnails(page)).toHaveCount(1);
	await thumbnails(page).locator(".svg-spoiler").click();
	expect(await sendAndReadFiles(page)).toEqual(["SPOILER_one.txt"]);
});

/** Adds a second server to the session, with OTHER_CHANNEL as its one channel. */
async function addOtherServer(page: Page, mockInstance: MockInstanceHandle) {
	const guild = "1200000000000000105";
	mockInstance.sendGatewayEvent({
		op: 0,
		t: "GUILD_CREATE",
		d: {
			...MOCK_GUILD,
			id: guild,
			properties: {...MOCK_GUILD.properties, id: guild, name: "Other Place", icon: null},
			// @everyone's role has the guild's id, and it's what lets the member see the channel.
			roles: MOCK_GUILD.roles.map((role) => ({...role, id: guild, guild_id: guild})),
			channels: [{...OTHER_CHANNEL, guild_id: guild}],
		},
	});
	const otherServer = page.locator("#servers .blankserver", {hasText: "OP"});
	await expect(otherServer).toBeVisible();
	return otherServer;
}

async function otherServerAndBack(page: Page, otherServer: Locator) {
	await otherServer.click();
	await expect(page.locator("#channelname")).toHaveText("#" + OTHER_CHANNEL.name);
	await expect(thumbnails(page)).toHaveCount(0);
	await expect(page.locator("#typebox")).toHaveText("");
	await mockServer(page).click();
	await expect(page.locator("#channelname")).toHaveText("#" + MOCK_CHANNEL.name);
}

test("a file a refused send gave back survives a trip to another server", async ({
	page,
	mockInstance,
}) => {
	await openMockChannel(page);
	const otherServer = await addOtherServer(page, mockInstance);
	await attach(page, "one.txt");
	await refuseSend(page, 1);

	await otherServerAndBack(page, otherServer);

	await expect(thumbnails(page)).toHaveCount(1);
	expect(await sendAndReadFiles(page)).toEqual(["one.txt"]);
});

test("files and text waiting in the composer survive a trip to another server", async ({
	page,
	mockInstance,
}) => {
	await openMockChannel(page);
	const otherServer = await addOtherServer(page, mockInstance);
	await attach(page, "one.txt");
	await page.locator("#typebox").click();
	await page.keyboard.type("a draft");

	await otherServerAndBack(page, otherServer);

	await expect(page.locator("#typebox")).toHaveText("a draft");
	await expect(thumbnails(page)).toHaveCount(1);
	expect(await sendAndReadFiles(page)).toEqual(["one.txt"]);
});

test("files and text waiting in the composer survive the home page and then another server", async ({
	page,
	mockInstance,
}) => {
	await openMockChannel(page);
	const otherServer = await addOtherServer(page, mockInstance);
	await attach(page, "one.txt");
	await page.locator("#typebox").click();
	await page.keyboard.type("a draft");

	// The home page leaves no channel open, so the next channel takes over the composer from it.
	await page.locator("#servers .home").first().click();
	await expect(page).toHaveURL(/\/channels\/@me/);
	await otherServerAndBack(page, otherServer);

	await expect(page.locator("#typebox")).toHaveText("a draft");
	await expect(thumbnails(page)).toHaveCount(1);
	expect(await sendAndReadFiles(page)).toEqual(["one.txt"]);
});

test("files and text waiting in the composer survive a reconnect that starts a new session", async ({
	page,
	mockInstance,
}) => {
	await openMockChannel(page);
	await attach(page, "one.txt");
	await page.locator("#typebox").click();
	await page.keyboard.type("a draft");

	// op 9 can't resume: the client unloads, identifies again and rebuilds from a fresh READY.
	const identifies = () =>
		mockInstance.gatewayFrames.fromApp.filter((f) => (f as {op?: number}).op === 2).length;
	const before = identifies();
	mockInstance.sendGatewayEvent({op: 9, d: false});
	await expect.poll(identifies, {timeout: 15_000}).toBeGreaterThan(before);
	await expect(page.locator("#loading")).toHaveClass(/doneloading/);
	await expect(page.locator("#channelname")).toHaveText("#" + MOCK_CHANNEL.name);

	await expect(page.locator("#typebox")).toHaveText("a draft");
	await expect(thumbnails(page)).toHaveCount(1);
	expect(await sendAndReadFiles(page)).toEqual(["one.txt"]);
});

test("a file left in a channel that isn't open survives a new session, and its controls still work", async ({
	page,
	mockInstance,
}) => {
	await openMockChannel(page);
	await attach(page, "one.txt");
	await channelRow(page, OTHER_CHANNEL.name).click();
	await expect(page.locator("#channelname")).toHaveText("#" + OTHER_CHANNEL.name);

	const identifies = () =>
		mockInstance.gatewayFrames.fromApp.filter((f) => (f as {op?: number}).op === 2).length;
	const before = identifies();
	mockInstance.sendGatewayEvent({op: 9, d: false});
	await expect.poll(identifies, {timeout: 15_000}).toBeGreaterThan(before);
	await expect(page.locator("#loading")).toHaveClass(/doneloading/);
	await channelRow(page, MOCK_CHANNEL.name).click();
	await expect(page.locator("#channelname")).toHaveText("#" + MOCK_CHANNEL.name);

	await expect(thumbnails(page)).toHaveCount(1);
	await thumbnails(page).locator(".svg-spoiler").click();
	expect(await sendAndReadFiles(page)).toEqual(["SPOILER_one.txt"]);
});

test("files and text waiting in the composer survive a trip to the home page", async ({page}) => {
	await openMockChannel(page);
	await attach(page, "one.txt");
	await page.locator("#typebox").click();
	await page.keyboard.type("a draft");

	await page.locator("#servers .home").first().click();
	await expect(page).toHaveURL(/\/channels\/@me/);
	await mockServer(page).click();
	await expect(page.locator("#channelname")).toHaveText("#" + MOCK_CHANNEL.name);

	await expect(page.locator("#typebox")).toHaveText("a draft");
	await expect(thumbnails(page)).toHaveCount(1);
	expect(await sendAndReadFiles(page)).toEqual(["one.txt"]);
});

/** Adds a second server with no channels, so clicking it runs loadGuild + removePrevChannel + noChannel. */
async function addEmptyServer(page: Page, mockInstance: MockInstanceHandle) {
	const guild = "1200000000000000106";
	mockInstance.sendGatewayEvent({
		op: 0,
		t: "GUILD_CREATE",
		d: {
			...MOCK_GUILD,
			id: guild,
			properties: {...MOCK_GUILD.properties, id: guild, name: "Empty Place", icon: null},
			roles: MOCK_GUILD.roles.map((role) => ({...role, id: guild, guild_id: guild})),
			channels: [],
		},
	});
	const emptyServer = page.locator("#servers .blankserver", {hasText: "EP"});
	await expect(emptyServer).toBeVisible();
	return {guild, locator: emptyServer};
}

test("leaving to the home page clears the attachment strip and keeps a pasted draft (loadGuild + removePrevChannel)", async ({
	page,
}) => {
	await openMockChannel(page);
	await attach(page, "one.txt");
	await pasteText(page, "pasted draft");

	await page.locator("#servers .home").first().click();
	await expect(page).toHaveURL(/\/channels\/@me/);
	await expect(thumbnails(page)).toHaveCount(0);
	await expect(page.locator("#typebox")).toHaveText("");

	await mockServer(page).click();
	await expect(page.locator("#channelname")).toHaveText("#" + MOCK_CHANNEL.name);
	await expect(page.locator("#typebox")).toHaveText("pasted draft");
	await expect(thumbnails(page)).toHaveCount(1);
	expect(await sendAndReadFiles(page)).toEqual(["one.txt"]);
});

test("leaving to an empty server clears the attachment strip and keeps a pasted draft (loadGuild + removePrevChannel)", async ({
	page,
	mockInstance,
}) => {
	await openMockChannel(page);
	const emptyServer = await addEmptyServer(page, mockInstance);
	await attach(page, "one.txt");
	await pasteText(page, "pasted draft");

	await emptyServer.locator.click();
	await expect(page).toHaveURL(new RegExp(`/channels/${emptyServer.guild}$`));
	await expect(thumbnails(page)).toHaveCount(0);
	await expect(page.locator("#typebox")).toHaveText("");

	await mockServer(page).click();
	await expect(page.locator("#channelname")).toHaveText("#" + MOCK_CHANNEL.name);
	await expect(page.locator("#typebox")).toHaveText("pasted draft");
	await expect(thumbnails(page)).toHaveCount(1);
	expect(await sendAndReadFiles(page)).toEqual(["one.txt"]);
});

test("leaving a DM for the Friends list clears the attachment strip and keeps a pasted draft (same-guild removePrevChannel)", async ({
	page,
	mockInstance,
}) => {
	await openMockChannel(page);
	const dmId = "1200000000000000299";
	mockInstance.sendGatewayEvent({
		op: 0,
		t: "CHANNEL_CREATE",
		d: {
			id: dmId,
			type: 1,
			recipients: [
				{
					id: "1200000000000000099",
					username: "peer",
					discriminator: "0001",
					avatar: null,
				},
			],
			last_message_id: null,
		},
	});
	await page.locator("#servers .home").first().click();
	await expect(page).toHaveURL(/\/channels\/@me/);
	const dmRow = page.locator("#channels .liststyle", {hasText: "peer"});
	await dmRow.click();
	await expect(page.locator("#channelname")).toHaveText("peer");

	await attach(page, "dm.txt");
	await pasteText(page, "dm pasted draft");

	await page.locator("#channels .friendsbutton").click();
	await expect(page).toHaveURL(/\/channels\/@me$/);
	await expect(thumbnails(page)).toHaveCount(0);
	await expect(page.locator("#typebox")).toHaveText("");

	await dmRow.click();
	await expect(page.locator("#channelname")).toHaveText("peer");
	await expect(page.locator("#typebox")).toHaveText("dm pasted draft");
	await expect(thumbnails(page)).toHaveCount(1);
});

test("switching to another server keeps a pasted draft (Localuser.loadGuild)", async ({
	page,
	mockInstance,
}) => {
	await openMockChannel(page);
	const otherServer = await addOtherServer(page, mockInstance);
	await attach(page, "one.txt");
	await pasteText(page, "pasted draft");

	await otherServerAndBack(page, otherServer);

	await expect(page.locator("#typebox")).toHaveText("pasted draft");
	await expect(thumbnails(page)).toHaveCount(1);
	expect(await sendAndReadFiles(page)).toEqual(["one.txt"]);
});

test("a fast-retry session-drop reconnect keeps waiting files and a pasted draft (Localuser.gottenReady)", async ({
	page,
	mockInstance,
}) => {
	await openMockChannel(page);
	await attach(page, "one.txt");
	await pasteText(page, "pasted draft");

	// 4009 drops the session on the fast-retry path (no unload()), entering gottenReady() directly.
	const identifies = () =>
		mockInstance.gatewayFrames.fromApp.filter((f) => (f as {op?: number}).op === 2).length;
	const before = identifies();
	mockInstance.closeGateway(4009);
	await expect.poll(identifies, {timeout: 15_000}).toBeGreaterThan(before);
	await expect(page.locator("#loading")).toHaveClass(/doneloading/);
	await expect(page.locator("#channelname")).toHaveText("#" + MOCK_CHANNEL.name);

	await expect(page.locator("#typebox")).toHaveText("pasted draft");
	await expect(thumbnails(page)).toHaveCount(1);
	expect(await sendAndReadFiles(page)).toEqual(["one.txt"]);
});

test("an op 9 invalid-session reconnect keeps waiting files and a pasted draft (Localuser.outoffocus)", async ({
	page,
	mockInstance,
}) => {
	await openMockChannel(page);
	await attach(page, "one.txt");
	await pasteText(page, "pasted draft");

	const identifies = () =>
		mockInstance.gatewayFrames.fromApp.filter((f) => (f as {op?: number}).op === 2).length;
	const before = identifies();
	mockInstance.sendGatewayEvent({op: 9, d: false});
	await expect.poll(identifies, {timeout: 15_000}).toBeGreaterThan(before);
	await expect(page.locator("#loading")).toHaveClass(/doneloading/);
	await expect(page.locator("#channelname")).toHaveText("#" + MOCK_CHANNEL.name);

	await expect(page.locator("#typebox")).toHaveText("pasted draft");
	await expect(thumbnails(page)).toHaveCount(1);
	expect(await sendAndReadFiles(page)).toEqual(["one.txt"]);
});

/** Opens the upload picker in the open channel, then goes to the other channel. The returned
 * function picks a file in it. */
async function pickThenLeave(page: Page) {
	const chooser = page.waitForEvent("filechooser");
	await page.locator("#upload").click();
	await page.locator(".contextmenu button", {hasText: "Upload"}).click();
	const picker = await chooser;
	await channelRow(page, OTHER_CHANNEL.name).click();
	await expect(page).toHaveURL(new RegExp(`/${OTHER_CHANNEL.id}$`));
	return () =>
		picker.setFiles([{name: "late.txt", mimeType: "text/plain", buffer: Buffer.from("x")}]);
}

test("files picked for a channel join its draft when another one is open by then", async ({
	page,
}) => {
	await openMockChannel(page);
	const pick = await pickThenLeave(page);
	await pick();
	// Its own file, so the strip is known to have settled.
	await attach(page, "here.txt");
	await expect(thumbnails(page)).toHaveText([/here\.txt/]);

	await channelRow(page, MOCK_CHANNEL.name).click();
	await expect(thumbnails(page)).toHaveText([/late\.txt/]);
});

test("files picked before a new session still join their channel's draft", async ({
	page,
	mockInstance,
}) => {
	await openMockChannel(page);
	const pick = await pickThenLeave(page);
	const identifies = () =>
		mockInstance.gatewayFrames.fromApp.filter((f) => (f as {op?: number}).op === 2).length;
	const before = identifies();
	mockInstance.closeGateway(4009);
	await expect.poll(identifies, {timeout: 15_000}).toBeGreaterThan(before);
	await expect(page.locator("#loading")).toHaveClass(/doneloading/);
	await expect(page.locator("#channelname")).toHaveText("#" + OTHER_CHANNEL.name);

	await pick();
	await channelRow(page, MOCK_CHANNEL.name).click();
	await expect(thumbnails(page)).toHaveText([/late\.txt/]);
});

test("files picked for a channel deleted meanwhile are left out, and the page says so", async ({
	page,
	mockInstance,
}) => {
	await openMockChannel(page);
	const pick = await pickThenLeave(page);
	mockInstance.sendGatewayEvent({op: 0, t: "CHANNEL_DELETE", d: MOCK_CHANNEL});
	await expect(channelRow(page, MOCK_CHANNEL.name)).toHaveCount(0);

	await pick();
	await expect(page.locator("#realbox").getByRole("alert")).toHaveText(
		"Your files weren't attached: the channel you picked them for doesn't take them now.",
	);
	await expect(thumbnails(page)).toHaveCount(0);
});
