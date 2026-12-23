import type {Locator, Page} from "@playwright/test";
import {
	DESKTOP,
	expect,
	instanceSql,
	logIn,
	newAccount,
	openOnlyGuildChannel,
	rest,
	test,
} from "./fixtures";

test.use(DESKTOP);

// The server owns the menus, the address a report is posted to, and which path through a menu it
// accepts, so only a real one can say that a report sent from the app is stored.

interface StoredReport {
	id: string;
	reporter_id: string;
	report_type: string;
	target_user_id: string | null;
	guild_id: string | null;
	channel_id: string | null;
	message_id: string | null;
	application_id: string | null;
	description: string | null;
}

/** Right-clicks `target` and opens the report menu its row starts. */
async function openReport(page: Page, target: Locator, row: string): Promise<void> {
	// The last report's screens leave after an animation.
	await expect(page.locator(".contextmenu, .reportMenu")).toHaveCount(0);
	await target.click({button: "right"});
	await page.locator(".contextmenu").getByRole("button", {name: row, exact: true}).click();
	await expect(page.locator(".reportMenu")).toBeVisible();
}

/** Answers screen after screen with the first choice (`first` names the first one) up to Submit,
 * writes `words` there, then checks that the server took it and closes the menu. */
async function finishReport(page: Page, first?: string, words?: string): Promise<void> {
	const screen = page.locator(".reportElm:not(.removeElm)");
	const press = (name: string) => screen.getByRole("button", {name, exact: true});
	for (let step = 0; ; step++) {
		if (step > 12) throw new Error("the report menu never reached Submit");
		await expect(screen).toHaveCount(1);
		if (await press("Submit").count()) break;
		const shown = await screen.elementHandle();
		if (await press("Next").count()) {
			const checks = screen.locator(".checkCard");
			if (await checks.count()) await checks.first().click();
			await press("Next").click();
		} else {
			const choice = step === 0 && first ? press(first) : screen.locator(".reportChildren button");
			await choice.first().click();
		}
		await shown!.waitForElementState("hidden");
	}
	if (words) await screen.getByLabel("Anything else we should know?").fill(words);
	await press("Submit").click();

	await expect(screen.getByRole("heading", {name: "Report Submitted"})).toBeVisible();
	await expect(screen).not.toContainText(/settings_upsells|_message|_guild|_app/);
	await press("Done").click();
	await expect(page.locator(".reportMenu")).toHaveCount(0);
}

test("a report on a message, a user, a bot, a server and a discovery entry is stored", async ({
	page,
}) => {
	const owner = await newAccount("reported");
	const reporter = await newAccount("reporter");
	const operator = await newAccount("operator");
	// Rights.FLAGS.OPERATOR; no route grants it.
	instanceSql(`UPDATE users SET rights = 1 WHERE id = ${operator.id}`);

	const guild = await rest<{id: string}>(owner.token, "POST", "/guilds", {name: "Reported"});
	const channels = await rest<{id: string; name: string; type: number}[]>(
		owner.token,
		"GET",
		`/guilds/${guild.id}/channels`,
	);
	const channel = channels.find((c) => c.type === 0)!;
	const invite = await rest<{code: string}>(
		owner.token,
		"POST",
		`/channels/${channel.id}/invites`,
		{},
	);
	await rest(reporter.token, "POST", `/invites/${invite.code}`, {});
	const app = await rest<{id: string}>(owner.token, "POST", "/applications", {
		name: `Bot ${reporter.username}`,
	});
	const {token} = await rest<{token: string}>(
		owner.token,
		"POST",
		`/applications/${app.id}/bot`,
		{},
	);
	await rest(owner.token, "POST", `/oauth2/authorize?client_id=${app.id}&scope=bot`, {
		authorize: true,
		guild_id: guild.id,
		permissions: "0",
	});
	const path = `/channels/${channel.id}/messages`;
	const spam = await rest<{id: string}>(owner.token, "POST", path, {content: "buy my spam"});
	await rest(`Bot ${token}`, "POST", path, {content: "beep boop"});
	const listedName = `Listed ${reporter.username}`;
	const listed = await rest<{id: string}>(owner.token, "POST", "/guilds", {name: listedName});

	await logIn(page, reporter);
	await openOnlyGuildChannel(page, channel.name);
	const message = (text: string) => page.locator(".messagediv", {hasText: text});

	await openReport(page, message("buy my spam").locator(".commentrow, p").last(), "Report message");
	await finishReport(page, "Spam", "  The third time today.\nPlease look.  ");

	await openReport(page, message("buy my spam").locator(".username"), "Report user");
	await finishReport(page);

	await openReport(page, message("beep boop").locator(".username"), "Report application");
	await finishReport(page);

	await openReport(
		page,
		page.locator("#servers .servernoti.serveropen .servericon"),
		"Report server",
	);
	await finishReport(page);

	// The throwaway instance has discovery off, so its switch and its list are stood in for. The
	// report on the entry, a real server, still goes to the instance.
	await page.route("**/policies/instance/config", async (route) => {
		const response = await route.fetch();
		await route.fulfill({
			response,
			json: {...(await response.json()), guild_discovery_enabled: true},
		});
	});
	await page.route("**/discoverable-guilds?*", (route) =>
		route.fulfill({json: {guilds: [listed], total: 1, offset: 0, limit: 50}}),
	);
	await page.goto("/channels/@me/discover");
	const card = page.locator(".discovery-guild", {hasText: listedName});
	await openReport(page, card, "Report server");
	await finishReport(page, "Promoting or encouraging spam");

	const all = await rest<StoredReport[]>(operator.token, "GET", "/reporting/reports?limit=100");
	const mine = all.filter((r) => r.reporter_id === reporter.id).reverse();
	expect(mine).toEqual([
		expect.objectContaining({
			report_type: "message",
			channel_id: channel.id,
			message_id: spam.id,
			description: "The third time today.\nPlease look.",
		}),
		expect.objectContaining({
			report_type: "user",
			target_user_id: owner.id,
			description: null,
			guild_id: guild.id,
		}),
		expect.objectContaining({report_type: "application", application_id: app.id}),
		expect.objectContaining({report_type: "guild", guild_id: guild.id}),
		expect.objectContaining({report_type: "guild_discovery", guild_id: listed.id}),
	]);
});
