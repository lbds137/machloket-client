import {expect, type Locator, type Page} from "@playwright/test";
import {
	DESKTOP,
	joinOtherServer,
	MOCK_CHANNEL,
	MOCK_GUILD,
	MOCK_GUILD_ID,
	type MockInstanceHandle,
	OTHER_CHANNEL_ID,
	openMockChannel,
	authedTest as test,
} from "./fixtures";
import {MOCK_BOT_USER, MOCK_MESSAGES} from "./mock";

// The server list, the panel under the channel list and the add buttons from the keyboard. Folders
// are in src/webpage/serverListKeys.test.ts.

const CATEGORY = {...MOCK_CHANNEL, id: "1200000000000000401", name: "Drawer", type: 4};

test.use({
	...DESKTOP,
	mockInstanceOptions: {
		extraChannels: [CATEGORY],
		extraEveryonePermissions: ["MANAGE_CHANNELS"],
		policiesConfig: {guild_discovery_enabled: true, voice_enabled: true},
	},
});

const rail = (page: Page, name: string | RegExp) =>
	page.locator("#servers").getByRole("button", {name, exact: true});
const dock = (page: Page, name: string | RegExp) =>
	page.locator("#userdock").getByRole("button", {name, exact: true});
const profile = (page: Page) => page.locator(".profile:not(.removeElm)");

/** The focus on `target` is there to see: it has the ring, no box around it cuts the ring off, and no
 * mask of its own does. */
async function hasRing(target: Locator) {
	await target.focus();
	await expect(target).toBeFocused();
	await expect(target).toHaveCSS("outline-style", "solid");
	await expect(target).toHaveCSS("outline-width", "2px");
	await expect(target).toHaveCSS("mask-image", "none");
	const cut = await target.evaluate((element) => {
		const {outlineWidth, outlineOffset} = getComputedStyle(element);
		const reach = parseFloat(outlineWidth) + parseFloat(outlineOffset);
		const ring = element.getBoundingClientRect();
		for (let box = element.parentElement; box; box = box.parentElement) {
			if (getComputedStyle(box).overflow === "visible") continue;
			const {left, right, top, bottom} = box.getBoundingClientRect();
			if (ring.left - reach < left || ring.right + reach > right) return box.id || box.className;
			if (ring.top - reach < top || ring.bottom + reach > bottom) return box.id || box.className;
		}
		return "";
	});
	expect(cut, "the box that cuts the ring off").toBe("");
}

async function bigEnough(target: Locator) {
	const box = (await target.boundingBox())!;
	expect(box.width).toBeGreaterThanOrEqual(24);
	expect(box.height).toBeGreaterThanOrEqual(24);
}

const DM_ID = "1200000000000000299";

/** A direct message from someone new, which puts them at the top of the server list. */
async function directMessage(page: Page, mockInstance: MockInstanceHandle) {
	mockInstance.sendGatewayEvent({
		op: 0,
		t: "CHANNEL_CREATE",
		d: {id: DM_ID, type: 1, recipients: [MOCK_BOT_USER], last_message_id: null},
	});
	const send = (id: string) =>
		mockInstance.sendGatewayEvent({
			op: 0,
			t: "MESSAGE_CREATE",
			d: {
				...MOCK_MESSAGES.find((m) => m.type === 0 && m.author.id === MOCK_BOT_USER.id)!,
				id,
				channel_id: DM_ID,
				guild_id: undefined,
				member: undefined,
				content: "hello there",
				embeds: [],
				components: [],
			},
		});
	send("1553128651016763901");
	await expect(page.locator("#sentdms .unread")).toHaveText("1");
	return send;
}

test("the server list's icons are named buttons with a ring", async ({page, mockInstance}) => {
	await openMockChannel(page);
	await joinOtherServer(page, mockInstance);
	for (const name of [
		"Direct Messages",
		"Mock Guild",
		"Other Place",
		"Add a server",
		"Discovery",
	]) {
		const target = rail(page, name);
		await expect(target).toHaveCount(1);
		await bigEnough(target);
		await hasRing(target);
	}
});

test("Tab goes through the server list, and Enter and Space open what it is on", async ({
	page,
	mockInstance,
}) => {
	await openMockChannel(page);
	await joinOtherServer(page, mockInstance);
	await page.route("**/api/v9/discoverable-guilds?*", (route) =>
		route.fulfill({json: {guilds: [], total: 0}}),
	);
	const name = page.locator("#serverName");
	await rail(page, "Direct Messages").focus();
	await page.keyboard.press("Enter");
	await expect(name).toHaveText("Direct Messages");
	await page.keyboard.press("Tab");
	await expect(rail(page, "Mock Guild")).toBeFocused();
	await page.keyboard.press("Enter");
	await expect(name).toHaveText("Mock Guild");
	// Its channel opens with it, and an opened channel is there to write in.
	await expect(page.locator("#typebox")).toBeFocused();
	await rail(page, "Other Place").focus();
	await page.keyboard.press("Space");
	await expect(name).toHaveText("Other Place");
	// Wait for its channel to take the focus before moving back to the rail: Other Place was just
	// joined, so its member lookup settles asynchronously and would otherwise yank focus mid-Tab.
	await expect(page.locator("#typebox")).toBeFocused();
	await rail(page, "Other Place").focus();
	await page.keyboard.press("Tab");
	await page.keyboard.press("Tab");
	await expect(rail(page, "Discovery")).toBeFocused();
	await page.keyboard.press("Enter");
	await expect(page).toHaveURL(/\/channels\/@me\/discover$/);
	await page.keyboard.press("Shift+Tab");
	await expect(rail(page, "Add a server")).toBeFocused();
	await page.keyboard.press("Enter");
	await expect(page.getByRole("button", {name: "Join a server using an invite"})).toBeVisible();
	await expect(page.getByRole("dialog")).toBeFocused();
	await page.keyboard.press("Escape");
	await expect(rail(page, "Add a server")).toBeFocused();
});

test("leaving a channel while its message focus fetch is in flight does not hijack Discovery", async ({
	page,
	mockInstance,
}) => {
	await openMockChannel(page);
	await joinOtherServer(page, mockInstance);
	await page.route("**/api/v9/discoverable-guilds?*", (route) =>
		route.fulfill({json: {guilds: [], total: 0}}),
	);
	// Hold Other Place's follow-up grabAfter fetch (triggered inside Channel.focus during
	// tryfocusinfinate) until after Discovery has opened, reproducing the rail-keys race.
	let releaseAfter!: () => void;
	const holdAfter = new Promise<void>((res) => (releaseAfter = res));
	let heldOnce = false;
	await page.route(`**/api/v9/channels/${OTHER_CHANNEL_ID}/messages?*after=*`, async (route) => {
		if (!heldOnce) {
			heldOnce = true;
			await holdAfter;
		}
		await route.fallback();
	});

	try {
		await rail(page, "Other Place").focus();
		await page.keyboard.press("Space");
		await expect(page.locator("#serverName")).toHaveText("Other Place");
		await expect(page.locator("#typebox")).toBeFocused();
		await expect
			.poll(() => heldOnce, {
				timeout: 10_000,
				message: "expected Other Place follow-up after= messages fetch to start before leaving",
			})
			.toBe(true);

		await rail(page, "Other Place").focus();
		await page.keyboard.press("Tab");
		await page.keyboard.press("Tab");
		await expect(rail(page, "Discovery")).toBeFocused();
		await page.keyboard.press("Enter");
		await expect(page).toHaveURL(/\/channels\/@me\/discover$/);

		// Release the stale fetch now that Discovery is on screen and wait for its response to land;
		// it must not pull the page back to Other Place or steal focus from the rail/dialog.
		const afterResponse = page.waitForResponse(
			(res) =>
				res.url().includes(`/api/v9/channels/${OTHER_CHANNEL_ID}/messages`) &&
				res.url().includes("after="),
		);
		releaseAfter();
		await afterResponse;
	} finally {
		releaseAfter();
	}
	await expect(page.locator("#loadingdiv")).not.toHaveClass(/\bloading\b/);
	await page.keyboard.press("Shift+Tab");
	await expect(rail(page, "Add a server")).toBeFocused();
	await page.keyboard.press("Enter");
	await expect(page.getByRole("button", {name: "Join a server using an invite"})).toBeVisible();
	await expect(page.getByRole("dialog")).toBeFocused();
	await page.keyboard.press("Escape");
	await expect(rail(page, "Add a server")).toBeFocused();
	await expect(page).toHaveURL(/\/channels\/@me\/discover$/);
});

test("a server's name shows beside its icon while the keyboard is on it", async ({
	page,
	mockInstance,
}) => {
	void mockInstance;
	await openMockChannel(page);
	const hint = page.locator(".hoverthing", {hasText: "Mock Guild"});
	await rail(page, "Direct Messages").focus();
	await page.keyboard.press("Tab");
	await expect(hint).toBeVisible();
	await page.keyboard.press("Tab");
	await expect(hint).toHaveCount(0);
});

test("a server that changes its icon stays open, movable and under the keyboard", async ({
	page,
	mockInstance,
}) => {
	await openMockChannel(page);
	await rail(page, "Mock Guild").focus();
	mockInstance.sendGatewayEvent({
		op: 0,
		t: "GUILD_UPDATE",
		d: {
			...MOCK_GUILD.properties,
			id: MOCK_GUILD_ID,
			name: "Renamed Guild",
			icon: null,
			emojis: [],
			roles: MOCK_GUILD.roles,
		},
	});
	const icon = rail(page, "Renamed Guild");
	await expect(icon).toHaveText("RG");
	await expect(icon).toBeFocused();
	await expect(page.locator("#servers .serveropen")).toHaveText("RG");
	await expect(page.locator("#servers .serveropen")).toHaveAttribute("draggable", "true");
});

test("an unread direct message is a button that says how many, and opens the chat", async ({
	page,
	mockInstance,
}) => {
	await openMockChannel(page);
	const send = await directMessage(page, mockInstance);
	const badge = rail(page, `${MOCK_BOT_USER.username}, 1 mention`);
	await hasRing(badge);
	send("1553128655016763902");
	const two = rail(page, `${MOCK_BOT_USER.username}, 2 mentions`);
	await expect(two).toBeFocused();
	await page.keyboard.press("Enter");
	await expect(page.locator("#channelname")).toHaveText(MOCK_BOT_USER.username);
	await expect(page.locator("#typebox")).toBeFocused();
	await expect(page.locator("#sentdms [role=button]")).toHaveCount(0);
});

test("the panel under the channels: profile, microphone and settings", async ({
	page,
	mockInstance,
}) => {
	void mockInstance;
	await openMockChannel(page);
	const me = page.locator("#userinfo");
	await expect(me).toHaveRole("button");
	await expect(me).toHaveAccessibleName(/^\S/);
	await hasRing(me);
	await page.keyboard.press("Enter");
	await expect(profile(page)).toBeFocused();
	await page.keyboard.press("Escape");
	await expect(profile(page)).toHaveCount(0);
	await expect(me).toBeFocused();

	await page.keyboard.press("Tab");
	const mic = dock(page, "Mute microphone");
	await expect(mic).toBeFocused();
	await bigEnough(mic);
	await hasRing(mic);
	const before = await mic.getAttribute("aria-pressed");
	expect(["true", "false"]).toContain(before);
	await page.keyboard.press("Enter");
	await expect(mic).toHaveAttribute("aria-pressed", before === "true" ? "false" : "true");

	await page.keyboard.press("Tab");
	const settings = dock(page, "Settings");
	await expect(settings).toBeFocused();
	await bigEnough(settings);
	await hasRing(settings);
	await page.keyboard.press("Enter");
	await expect(page.locator(".SettingsButton").first()).toBeVisible();
});

test("the plus beside a category and the one for direct messages", async ({page, mockInstance}) => {
	void mockInstance;
	await openMockChannel(page);
	const channels = page.locator("#channels");
	const add = channels.getByRole("button", {name: "Create channel", exact: true});
	await expect(add).toHaveCount(1);
	await bigEnough(add);
	await hasRing(add);
	await page.keyboard.press("Enter");
	await expect(page.getByRole("dialog")).toBeVisible();
	await page.keyboard.press("Escape");
	await expect(add).toBeFocused();

	await rail(page, "Direct Messages").press("Enter");
	const dm = channels.getByRole("button", {name: "New direct message", exact: true});
	await expect(dm).toHaveCount(1);
	await bigEnough(dm);
	await hasRing(dm);
	await page.keyboard.press("Enter");
	await expect(page.getByRole("dialog").getByText("Select friends")).toBeVisible();
	await expect(page.getByRole("dialog")).toHaveCount(1);
});
