import {expect, type Locator, type Page} from "@playwright/test";
import {
	MOCK_BOT_MEMBER,
	MOCK_BOT_USER,
	MOCK_MESSAGES,
	openMockChannel,
	authedTest as test,
} from "./fixtures";
import type {rolesjson} from "../src/webpage/jsontypes";

// The user popout on a phone (src/webpage/user.ts buildprofile): the phone stylesheet makes it a
// bottom sheet whatever the tap position (style.css, `.profile`); a member's bio renders its
// role mention against the guild, and a guild nick is the name shown.
//
// The role id is digits only: the markdown mention reads `<@&digits>` (popoutRoles.test.ts).
const KNIGHTS_ID = "1200000000000000402";
const KNIGHTS: rolesjson = {
	id: KNIGHTS_ID,
	name: "Knights",
	color: 0xaa0000,
	colors: {primary_color: 0xaa0000},
	description: null,
	hoist: false,
	position: 1,
	permissions: "0",
	managed: false,
	mentionable: true,
	icon: "",
	unicode_emoji: "",
	flags: 0,
};

test.use({
	mockInstanceOptions: {
		extraRoles: [KNIGHTS],
		members: [
			{
				...MOCK_BOT_MEMBER,
				nick: "Helper Nick",
				bio: `Ask <@&${KNIGHTS_ID}> for help`,
				roles: [KNIGHTS_ID],
			},
		],
	},
});

test.beforeEach(async ({mockInstance}) => {
	// mount the mock's routes; the handle stays unread. No third-party route: a bot popout asks
	// no one but the instance (the harness fails any off-origin request).
	void mockInstance;
});

/** The avatar of the message group whose text is `text`. */
const avatarOf = (page: Page, text: string) =>
	page.locator(".messagediv", {hasText: text}).locator(".pfprow img.pfp").first();

/** Taps `avatar` and returns the popout once its async rows (roles, bio) have landed. */
async function openPopout(page: Page, avatar: Locator): Promise<Locator> {
	await avatar.scrollIntoViewIfNeeded();
	await avatar.tap();
	const popout = page.locator(".profile");
	await expect(popout).toBeVisible();
	await expect(popout.locator(".rolesbox")).toBeAttached();
	return popout;
}

test("the popout is a bottom sheet spanning a phone, wherever the avatar was", async ({page}) => {
	await openMockChannel(page);
	const viewport = page.viewportSize()!;
	// Phone sheet layout activates at <= 600px (style.css); Pixel 7 is 412px, iPhone 15 is 393px.
	expect(viewport.width).toBeLessThanOrEqual(600);

	const popout = await openPopout(page, avatarOf(page, "Choose a notification role:"));
	// Polled: the popout's rows land after it opened, and the box settles last.
	await expect
		.poll(async () => {
			const box = (await popout.boundingBox())!;
			return {
				left: Math.round(box.x),
				width: Math.round(box.width),
				bottom: Math.round(box.y + box.height),
				topOnScreen: box.y >= 0,
			};
		}, "the sheet's edges")
		.toEqual({left: 0, width: viewport.width, bottom: viewport.height, topOnScreen: true});
});

test("a member's bio shows its role mention as @RoleName, and the nick is the name shown", async ({
	page,
}) => {
	await openMockChannel(page);
	const popout = await openPopout(page, avatarOf(page, "Choose a notification role:"));

	await expect(popout.locator(".mentionMD")).toHaveText("@Knights");
	await expect(popout.locator(".rolediv")).toHaveText("Knights");
	await expect(popout.locator("h2")).toContainText("Helper Nick");
	await expect(popout.locator("h2")).not.toContainText("HelperBot");
});

const OVERFLOW_ROLE_NAMES = [
	"Community Moderators",
	"Event Organisers",
	"Translation Maintainers",
	"Documentation Contributors",
	"Accessibility Reviewers",
	"Release Coordinators",
	"Weekend Raid Captains",
	"SuperLongUnbrokenRoleChipNameForOverflowCheckAtFourTwelvePixels",
];

const OVERFLOW_ROLES: rolesjson[] = OVERFLOW_ROLE_NAMES.map((name, idx) => ({
	...KNIGHTS,
	id: `120000000000000050${idx}`,
	name,
	position: idx + 1,
}));

// First 20 bits of badgeIdsFromFlags (src/webpage/user.ts): 20 badges force multiple rows at 412 px.
const TWENTY_BADGE_IDS = [
	"staff",
	"partner",
	"certified_moderator",
	"hypesquad",
	"hypesquad_house_1",
	"hypesquad_house_2",
	"hypesquad_house_3",
	"bug_hunter_level_1",
	"bug_hunter_level_2",
	"active_developer",
	"verified_developer",
	"early_supporter",
	"premium",
	"guild_booster_lvl1",
	"guild_booster_lvl2",
	"guild_booster_lvl3",
	"guild_booster_lvl4",
	"guild_booster_lvl5",
	"guild_booster_lvl6",
	"guild_booster_lvl7",
];

const BADGED_BOT_USER = {
	...MOCK_BOT_USER,
	public_flags: (1 << TWENTY_BADGE_IDS.length) - 1,
};

const BADGED_BOT_MEMBER = {
	...MOCK_BOT_MEMBER,
	user: BADGED_BOT_USER,
	nick: "Badge & Role Member",
	bio: "Overflow check",
	roles: OVERFLOW_ROLES.map((r) => r.id),
};

test.describe("many role chips and badges at phone width", () => {
	test.use({
		mockInstanceOptions: {
			extraRoles: OVERFLOW_ROLES,
			members: [BADGED_BOT_MEMBER],
			messages: MOCK_MESSAGES.map((m) =>
				m.author.id === MOCK_BOT_USER.id
					? {...m, author: BADGED_BOT_USER, member: BADGED_BOT_MEMBER}
					: m,
			),
		},
	});

	test("role chips and badges wrap inside the phone popout without horizontal overflow", async ({
		page,
	}) => {
		const profileBadges = TWENTY_BADGE_IDS.map((id) => ({
			id,
			description: id,
			icon: id,
		}));
		await page.route(/\/api\/v9\/users\/[^/]+\/profile(\?|$)/, (route) =>
			route.fulfill({
				json: {
					user: BADGED_BOT_USER,
					connected_accounts: [],
					premium_guild_since: null,
					premium_since: null,
					mutual_guilds: [],
					mutual_friends: [],
					application: null,
					badges: profileBadges,
				},
			}),
		);

		await openMockChannel(page);
		const popout = await openPopout(page, avatarOf(page, "Choose a notification role:"));

		const badges = popout.locator(".badges .badge");
		await expect(badges).toHaveCount(TWENTY_BADGE_IDS.length);
		const chips = popout.locator(".rolesbox .rolediv");
		await expect(chips).toHaveCount(OVERFLOW_ROLES.length);

		const popoutBox = (await popout.boundingBox())!;
		expect(popoutBox.width).toBeLessThanOrEqual(page.viewportSize()!.width + 1);

		const badgeTops = new Set<number>();
		for (let i = 0; i < TWENTY_BADGE_IDS.length; i++) {
			const box = (await badges.nth(i).boundingBox())!;
			expect(box.x, `badge ${i} left`).toBeGreaterThanOrEqual(popoutBox.x - 1);
			expect(box.x + box.width, `badge ${i} right`).toBeLessThanOrEqual(
				popoutBox.x + popoutBox.width + 1,
			);
			badgeTops.add(Math.round(box.y));
		}
		expect(badgeTops.size, "badges wrap onto multiple rows").toBeGreaterThan(1);

		const chipTops = new Set<number>();
		for (let i = 0; i < OVERFLOW_ROLES.length; i++) {
			const chip = chips.nth(i);
			const box = (await chip.boundingBox())!;
			expect(box.x, `chip ${i} left`).toBeGreaterThanOrEqual(popoutBox.x - 1);
			expect(box.x + box.width, `chip ${i} right`).toBeLessThanOrEqual(
				popoutBox.x + popoutBox.width + 1,
			);
			const dotBox = (await chip.locator(".colorrolediv").boundingBox())!;
			expect(dotBox.width, `chip ${i} color dot width`).toBeGreaterThanOrEqual(11);
			chipTops.add(Math.round(box.y));
		}
		expect(chipTops.size, "role chips wrap onto multiple rows").toBeGreaterThan(1);

		const overflow = await popout.evaluate((el) => {
			const info = el.querySelector(".infosection") as HTMLElement | null;
			return {
				popoutOverflow: el.scrollWidth - el.clientWidth,
				infoOverflow: info ? info.scrollWidth - info.clientWidth : 0,
			};
		});
		expect(overflow.popoutOverflow, ".profile horizontal overflow").toBeLessThanOrEqual(1);
		expect(overflow.infoOverflow, ".infosection horizontal overflow").toBeLessThanOrEqual(1);
	});
});
