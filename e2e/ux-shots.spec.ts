import {mkdirSync} from "node:fs";
import path from "node:path";
import {fileURLToPath} from "node:url";
import {expect, type Page} from "@playwright/test";
import {EN, openMockChannel, authedTest as test} from "./fixtures";
import {
	MOCK_CHANNEL,
	MOCK_CHANNEL_ID,
	MOCK_GUILD_ID,
	MOCK_USER_ID,
	type MockInstanceOptions,
} from "./mock";
import type {
	channeljson,
	memberjson,
	messagejson,
	presencejson,
	rolesjson,
} from "../src/webpage/jsontypes";

// Documentation captures for the emoji/composer comparison rows (scope doc:
// docs/local/ux-compare/emoji-composer-scope.md, screenshot pass). NOT regression
// pins: no baselines — the PNGs land in docs/local/ux-compare/shots/ for the
// Discord-truth comparison. Every capture asserts its surface actually mounted
// before shooting, so a half-built or crashed menu can't masquerade as a shot.
// Skipped unless E2E_SHOTS=1 (run a spec directly with that env) so the CI tier
// pays nothing for them.
test.skip(!process.env.E2E_SHOTS, "documentation captures — run with E2E_SHOTS=1");

// Anchored to this file, not the invocation cwd, so the shots always land inside
// the git-ignored docs/local tree.
const SHOTS = path.join(
	path.dirname(fileURLToPath(import.meta.url)),
	"..",
	"docs",
	"local",
	"ux-compare",
	"shots",
);

async function shot(page: Page, name: string): Promise<void> {
	mkdirSync(SHOTS, {recursive: true});
	// Let entry animations/transitions settle; documentation, not pixel pins.
	await page.waitForTimeout(400);
	await page.screenshot({path: path.join(SHOTS, name)});
}

// The mockInstance fixture arms the mock (Playwright fixtures are lazy — without
// destructuring it, the instance list never populates). openMockChannel itself
// proves the boot worked; no extra assert needed here.
test("capture: floating emoji picker + bare rows (phone)", async ({page, mockInstance}) => {
	await openMockChannel(page);
	void mockInstance;

	await page.locator("#typebox").click();
	await page.keyboard.type("hello");
	await page.locator("#emojiTB").click();
	await expect(page.locator(".emojiPicker")).toBeVisible();
	await shot(page, "picker-open-phone.png");

	// Row E evidence: the hovered row carries only a Hover tooltip, no :name: footer.
	await page.locator(".emojiPicker .emojiBody .emojiSelect").first().hover();
	await shot(page, "emoji-row-hover-phone.png");
});

// A REAL desktop run, not a wide phone: the Pixel 7 profile's Android UA and
// touch flags survive a viewport override, and the app's `mobile` check keys on
// exactly those (utils/utils.ts) — override all three.
test.describe("desktop", () => {
	test.use({
		viewport: {width: 1280, height: 800},
		userAgent:
			"Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36",
		isMobile: false,
		hasTouch: false,
	});

	test("capture: floating emoji picker (desktop)", async ({page, mockInstance}) => {
		await openMockChannel(page);
		void mockInstance;

		await page.locator("#typebox").click();
		await page.keyboard.type("hello");
		await page.locator("#emojiTB").click();
		await expect(page.locator(".emojiPicker")).toBeVisible();
		await shot(page, "picker-open-desktop.png");
	});
});

// The landing page's "Simple Yet Professional" image (public/features/settings-design.webp,
// index.html): settings on a desktop window the old image's size, converted to WebP via:
// `cwebp -q 85 <input.png> -o src/webpage/public/features/settings-design.webp`
// (or `magick <input.png> -quality 85 src/webpage/public/features/settings-design.webp`).
function avatarSvg(initials: string, bg: string): string {
	return `<svg xmlns="http://www.w3.org/2000/svg" width="128" height="128" viewBox="0 0 128 128"><circle cx="64" cy="64" r="64" fill="${bg}"/><text x="64" y="76" font-family="sans-serif" font-size="46" font-weight="700" fill="#ffffff" text-anchor="middle">${initials}</text></svg>`;
}

function guildIconSvg(label: string, bg: string): string {
	return `<svg xmlns="http://www.w3.org/2000/svg" width="128" height="128" viewBox="0 0 128 128"><rect width="128" height="128" rx="32" fill="${bg}"/><text x="64" y="78" font-family="sans-serif" font-size="52" font-weight="700" fill="#f8fafc" text-anchor="middle">${label}</text></svg>`;
}

async function installLandingArtRoutes(page: Page): Promise<void> {
	const avatarByKey: Record<string, string> = {
		maya: avatarSvg("ML", "#4f46e5"),
		tariq: avatarSvg("TH", "#0f766e"),
		nora: avatarSvg("NV", "#b45309"),
		devon: avatarSvg("DK", "#7c3aed"),
	};
	await page.route("**/avatars/**/*.png*", (route) => {
		const url = route.request().url();
		const key = Object.keys(avatarByKey).find((k) => url.includes(`/${k}.png`));
		return route.fulfill({
			status: 200,
			contentType: "image/svg+xml",
			body: key ? avatarByKey[key] : avatarSvg("BC", "#475569"),
		});
	});
	await page.route("**/embed/avatars/*.png*", (route) => {
		return route.fulfill({
			status: 200,
			contentType: "image/svg+xml",
			body: avatarSvg("BC", "#475569"),
		});
	});
	await page.route("**/icons/**/*.png*", (route) => {
		return route.fulfill({
			status: 200,
			contentType: "image/svg+xml",
			body: guildIconSvg("BC", "#1e3a5f"),
		});
	});
}

const LANDING_ROLES: rolesjson[] = [
	{
		id: "1300000000000000011",
		name: "Moderator",
		color: 0x60a5fa,
		hoist: true,
		position: 4,
		permissions: "1099511627775", // (1n << 40n) - 1n: bits 0–39 enabled for SS3 role-toggles screenshot
		managed: false,
		mentionable: true,
		icon: null,
		unicode_emoji: null,
	},
	{
		id: "1300000000000000012",
		name: "Events",
		color: 0x34d399,
		hoist: true,
		position: 3,
		permissions: "2147483648", // 1n << 31n: USE_APPLICATION_COMMANDS
		managed: false,
		mentionable: true,
		icon: null,
		unicode_emoji: null,
	},
	{
		id: "1300000000000000013",
		name: "Book Club",
		color: 0xfbbf24,
		hoist: false,
		position: 2,
		permissions: "2147483648", // 1n << 31n: USE_APPLICATION_COMMANDS
		managed: false,
		mentionable: true,
		icon: null,
		unicode_emoji: null,
	},
	{
		id: "1300000000000000014",
		name: "Members",
		color: 0xc084fc,
		hoist: false,
		position: 1,
		permissions: "2147483648", // 1n << 31n: USE_APPLICATION_COMMANDS
		managed: false,
		mentionable: false,
		icon: null,
		unicode_emoji: null,
	},
];

const LANDING_CHANNELS: channeljson[] = [
	{
		...MOCK_CHANNEL,
		id: "1300000000000000201",
		name: "announcements",
		topic: "Community updates and meetup dates",
		position: 1,
		last_message_id: null,
	},
	{
		...MOCK_CHANNEL,
		id: "1300000000000000202",
		name: "book-club",
		topic: "Monthly reading picks and discussion",
		position: 2,
		last_message_id: null,
	},
	{
		...MOCK_CHANNEL,
		id: "1300000000000000203",
		name: "recipes",
		topic: "Weeknight meals and sourdough notes",
		position: 3,
		last_message_id: null,
	},
	{
		...MOCK_CHANNEL,
		id: "1300000000000000204",
		name: "weekend-walks",
		topic: "Saturday park trails and coffee stops",
		position: 4,
		last_message_id: null,
	},
];

const LANDING_USERS = {
	maya: {
		id: MOCK_USER_ID,
		username: "maya_lin",
		discriminator: "0001",
		avatar: "maya",
		bot: false,
		public_flags: 0,
		accent_color: 0x4f46e5,
		pronouns: "she/her",
		bio: "Book club organizer & weekend hiker. Say hi in #general!",
	},
	tariq: {
		id: "1300000000000000102",
		username: "tariq_h",
		discriminator: "0001",
		avatar: "tariq",
		bot: false,
		public_flags: 0,
		accent_color: 0x0f766e,
		pronouns: "he/him",
	},
	nora: {
		id: "1300000000000000103",
		username: "nora_v",
		discriminator: "0001",
		avatar: "nora",
		bot: false,
		public_flags: 0,
		accent_color: 0xb45309,
		pronouns: "she/they",
	},
	devon: {
		id: "1300000000000000104",
		username: "devon_k",
		discriminator: "0001",
		avatar: "devon",
		bot: false,
		public_flags: 0,
		accent_color: 0x7c3aed,
		pronouns: "they/them",
	},
};

const LANDING_MEMBER_ROLES: Record<string, string[]> = {
	[LANDING_USERS.maya.id]: [LANDING_ROLES[0].id, LANDING_ROLES[2].id],
	[LANDING_USERS.tariq.id]: [LANDING_ROLES[1].id, LANDING_ROLES[3].id],
	[LANDING_USERS.nora.id]: [LANDING_ROLES[2].id, LANDING_ROLES[3].id],
	[LANDING_USERS.devon.id]: [LANDING_ROLES[3].id],
};

function makeLandingMember(user: (typeof LANDING_USERS)[keyof typeof LANDING_USERS]): memberjson {
	return {
		id: user.id,
		guild_id: MOCK_GUILD_ID,
		user,
		nick: null,
		avatar: null,
		roles: LANDING_MEMBER_ROLES[user.id] ?? [],
		joined_at: "2026-09-01T12:00:00.000Z",
		deaf: false,
		mute: false,
		pending: false,
		premium_since: null,
	};
}

function makeLandingPresence(
	user: (typeof LANDING_USERS)[keyof typeof LANDING_USERS],
	status: "online" | "idle" | "dnd" | "offline",
): presencejson {
	return {
		status,
		since: null,
		activities: [],
		afk: status === "idle",
		user: {
			id: user.id,
			username: user.username,
			discriminator: user.discriminator,
			avatar: user.avatar,
			bot: user.bot,
			public_flags: user.public_flags,
			accent_color: user.accent_color,
		},
	};
}

function makeLandingMsg(
	id: string,
	author: (typeof LANDING_USERS)[keyof typeof LANDING_USERS],
	content: string,
	timestamp: string,
	reactions: messagejson["reactions"] = [],
): messagejson {
	return {
		id,
		channel_id: MOCK_CHANNEL_ID,
		guild_id: MOCK_GUILD_ID,
		author,
		content,
		timestamp,
		edited_timestamp: null,
		tts: false,
		mention_everyone: false,
		mentions: [],
		mention_roles: [],
		attachments: [],
		embeds: [],
		reactions,
		pinned: false,
		type: 0,
		flags: 0,
		components: [],
		sticker_items: [],
		member: {
			id: author.id,
			guild_id: MOCK_GUILD_ID,
			roles: LANDING_MEMBER_ROLES[author.id] ?? [],
			nick: null,
			avatar: null,
			joined_at: "2026-09-01T12:00:00.000Z",
			deaf: false,
			mute: false,
			pending: false,
			premium_since: null,
		},
	};
}

const LANDING_MOCK_OPTIONS: MockInstanceOptions = {
	guildName: "Birchwood Commons",
	userOverrides: LANDING_USERS.maya,
	extraRoles: LANDING_ROLES,
	channels: [MOCK_CHANNEL, ...LANDING_CHANNELS],
	extraEveryonePermissions: ["MANAGE_GUILD", "MANAGE_ROLES"],
	members: [
		makeLandingMember(LANDING_USERS.maya),
		makeLandingMember(LANDING_USERS.tariq),
		makeLandingMember(LANDING_USERS.nora),
		makeLandingMember(LANDING_USERS.devon),
	],
	presences: [
		makeLandingPresence(LANDING_USERS.maya, "online"),
		makeLandingPresence(LANDING_USERS.tariq, "online"),
		makeLandingPresence(LANDING_USERS.nora, "online"),
		makeLandingPresence(LANDING_USERS.devon, "idle"),
	],
	messages: [
		makeLandingMsg(
			"1300000000000000905",
			LANDING_USERS.devon,
			"I'll bring a thermos of cardamom tea and extra trail maps.",
			"2026-12-27T18:16:00.000Z",
			[{emoji: {id: undefined, name: "🎉"}, count: 3, me: false}],
		),
		makeLandingMsg(
			"1300000000000000904",
			LANDING_USERS.nora,
			"Count me in for Saturday! Meeting by the **north gate at 9:30** works great.",
			"2026-12-27T18:12:00.000Z",
			[{emoji: {id: undefined, name: "👋"}, count: 4, me: true}],
		),
		makeLandingMsg(
			"1300000000000000903",
			LANDING_USERS.tariq,
			"Updated <#1300000000000000204> with the river loop route — flat, shaded, and about 5 km.",
			"2026-12-27T18:08:00.000Z",
		),
		makeLandingMsg(
			"1300000000000000902",
			LANDING_USERS.maya,
			"Welcome to **Birchwood Commons**! Drop your January pick in <#1300000000000000202> before Friday evening.",
			"2026-12-27T18:02:00.000Z",
			[{emoji: {id: undefined, name: "📚"}, count: 5, me: true}],
		),
		makeLandingMsg(
			"1300000000000000901",
			LANDING_USERS.tariq,
			"Just shared the roasted squash soup recipe in <#1300000000000000203> — great after a chilly walk.",
			"2026-12-27T17:55:00.000Z",
		),
		makeLandingMsg(
			"1300000000000000900",
			LANDING_USERS.maya,
			"Reminder: **January book club** meets next Thursday at 7 PM. Feel free to bring a friend!",
			"2026-12-27T17:50:00.000Z",
		),
	],
};

test.describe("landing", () => {
	test.use({
		viewport: {width: 1208, height: 1002},
		userAgent:
			"Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36",
		isMobile: false,
		hasTouch: false,
	});

	test("capture: settings (landing feature image)", async ({page, mockInstance}) => {
		await openMockChannel(page);
		void mockInstance;

		await page.locator("#settings").click();
		await page
			.locator('.settingbuttons .cardLink[data-section="App settings"]', {hasText: "Appearance"})
			.click();
		await expect(page.locator("#card-appearance")).toBeVisible();
		await shot(page, "landing-settings.png");
	});
});

test.describe("landing hero slides (TASK-128)", () => {
	test.use({
		viewport: {width: 1520, height: 800},
		userAgent:
			"Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36",
		isMobile: false,
		hasTouch: false,
		mockInstanceOptions: LANDING_MOCK_OPTIONS,
	});

	test("capture: landing SS1 chat view", async ({page, mockInstance}) => {
		void mockInstance;
		await installLandingArtRoutes(page);
		await openMockChannel(page);
		await expect(page.getByText("Birchwood Commons", {exact: true}).first()).toBeVisible();
		await expect(page.getByText("Cardamom", {exact: false}).first()).toBeVisible();
		const memberList = page.locator("#sideDiv");
		await expect(memberList).toContainText("Moderator");
		await expect(memberList).toContainText("Events");
		await expect(memberList).toContainText("Online");
		for (const name of ["maya_lin", "tariq_h", "nora_v", "devon_k"]) {
			await expect(memberList).toContainText(name);
		}
		await expect(memberList).not.toContainText("Offline");
		await shot(page, "landing-ss1.png");
	});

	test("capture: landing SS2 public profile settings", async ({page, mockInstance}) => {
		void mockInstance;
		await installLandingArtRoutes(page);
		await openMockChannel(page);
		await page.locator("#settings").click();
		await page
			.locator('.settingbuttons .cardLink[data-section="Your account"]', {
				hasText: EN.localuser.userSettings,
			})
			.click();
		await expect(page.getByText("maya_lin", {exact: false}).first()).toBeVisible();
		await shot(page, "landing-ss2.png");
	});

	test("capture: landing SS3 server roles settings", async ({page, mockInstance}) => {
		void mockInstance;
		await installLandingArtRoutes(page);
		for (const ep of ["invites", "bans", "widget", "templates"]) {
			await page.route(`**/api/v9/guilds/${MOCK_GUILD_ID}/${ep}`, (route) =>
				route.request().method() === "GET"
					? route.fulfill({
							status: 200,
							json: ep === "widget" ? {enabled: false, channel_id: null} : [],
						})
					: route.continue(),
			);
		}
		await openMockChannel(page);
		await expect(page.locator(".contextmenu")).toHaveCount(0);
		await page.locator("#servers .servernoti.serveropen img.servericon").click({button: "right"});
		await expect(page.locator(".contextmenu")).toBeVisible();
		await page
			.locator(".contextmenu")
			.getByRole("button", {name: EN.guild.settings, exact: true})
			.click();
		const rolesTab = page.locator('.SettingsButton.cardLink[data-section="Roles"]', {
			hasText: EN.guild.roles,
		});
		await expect(rolesTab).toBeVisible();
		await rolesTab.click();
		await expect(page.getByText("Moderator", {exact: true}).first()).toBeVisible();
		await page.getByText("Moderator", {exact: true}).first().click();
		const manageChannelsLabel = (EN.permissions.readableNames as unknown as Record<string, string>)
			.MANAGE_CHANNELS;
		await expect(page.getByText(manageChannelsLabel, {exact: true}).first()).toBeVisible();
		await shot(page, "landing-ss3.png");
	});
});

test.describe("landing mobile (TASK-128)", () => {
	test.use({
		viewport: {width: 390, height: 780},
		deviceScaleFactor: 2,
		isMobile: true,
		hasTouch: true,
		mockInstanceOptions: LANDING_MOCK_OPTIONS,
	});

	test("capture: landing mobile chat view", async ({page, mockInstance}) => {
		void mockInstance;
		await installLandingArtRoutes(page);
		await openMockChannel(page);
		await expect(page.getByText("Cardamom", {exact: false}).first()).toBeVisible();
		await shot(page, "landing-mobile.png");
	});
});

test.describe("landing page verify", () => {
	test.use({
		viewport: {width: 1280, height: 900},
		userAgent:
			"Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36",
		isMobile: false,
		hasTouch: false,
	});

	test("verify: landing page desktop + phone width", async ({page, mockInstance}) => {
		void mockInstance;
		await page.goto("/");
		await page.waitForFunction(() => {
			const imgs = [...document.querySelectorAll("img")];
			return imgs.length > 0 && imgs.every((img) => img.complete);
		});
		const desktopImgs = await page.evaluate(() =>
			[...document.querySelectorAll("img")].map((img) => ({
				src: img.getAttribute("src"),
				complete: img.complete,
				naturalWidth: img.naturalWidth,
			})),
		);
		for (const info of desktopImgs) {
			expect(info.complete && info.naturalWidth > 0, `loaded ${info.src}`).toBe(true);
		}
		await shot(page, "landing-desktop.png");

		await page.setViewportSize({width: 390, height: 844});
		await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(resolve)));
		const overflow = await page.evaluate(
			() => document.documentElement.scrollWidth <= window.innerWidth,
		);
		expect(overflow, "no horizontal overflow at 390px phone width").toBe(true);
		await shot(page, "landing-phone.png");
	});
});

test("capture: GIF picker (phone)", async ({page, mockInstance}) => {
	void mockInstance;

	// The mock advertises no GIF providers and returns 404 for the KLIPY key by default;
	// answer both routes and api.klipy.com before boot so the picker renders its search box.
	await page.route("**/_spacebar/api/v1/integrations/gif", (route) =>
		route.fulfill({
			status: 200,
			contentType: "application/json",
			body: JSON.stringify({providers: {klipy: {available: true}}}),
		}),
	);
	await page.route("**/_spacebar/api/v1/integrations/gif/klipy", (route) =>
		route.fulfill({
			status: 200,
			contentType: "application/json",
			body: JSON.stringify({api_key: "shot-klipy-key"}),
		}),
	);
	await page.route("https://api.klipy.com/api/v1/**", (route) => {
		const isCategories = route.request().url().includes("/gifs/categories");
		return route.fulfill({
			status: 200,
			contentType: "application/json",
			body: JSON.stringify(
				isCategories ? {result: true, data: {categories: []}} : {result: true, data: {data: []}},
			),
		});
	});
	await openMockChannel(page);

	await page.locator("#gifTB").click();
	// The search box is only added after trending parses — proving the picker
	// built fully, not just that a menu div mounted.
	await expect(page.locator(".gifmenu input")).toBeVisible();
	await shot(page, "gif-picker-phone.png");
});

test("capture: sticker picker (phone)", async ({page, mockInstance}) => {
	await openMockChannel(page);
	void mockInstance;

	await page.locator("#stickerTB").click();
	// The root mounts even when no guild carries stickers (a "no stickers" title,
	// then a never-settling promise — scope row J); the shot documents whichever
	// state the mock produces.
	await expect(page.locator(".stickerPicker")).toBeVisible();
	await shot(page, "sticker-picker-phone.png");
});
