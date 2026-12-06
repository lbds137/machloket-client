import type {Page} from "@playwright/test";
import {DESKTOP, expect, expectLoggedIn, gatewayOrigin, logIn, newAccount, test} from "./fixtures";

test.use(DESKTOP);

const INSTANCE_NAME = "Throwaway";

function instanceOrigin(): string {
	return gatewayOrigin().replace(/^ws/, "http");
}

async function openSwitcher(page: Page): Promise<void> {
	await page.locator("#userinfo").click({button: "right"});
	await page.locator(".contextmenu").getByText("Switch accounts", {exact: false}).click();
	await expect(page.locator(".accountSwitcher")).toBeVisible();
}

async function openSiblingTab(page: Page): Promise<Page> {
	const tab = await page.context().newPage();
	await tab.route("**/instances.json", (route) =>
		route.fulfill({json: [{name: INSTANCE_NAME, description: "e2e", url: instanceOrigin()}]}),
	);
	await tab.goto("/channels/@me");
	await expectLoggedIn(tab);
	return tab;
}

// Design doc D8 (TASK-199, slice 3): logging out in one tab ends the session everywhere —
// revoking the token on the real server, routing a sibling tab running that account to /login
// via the storage event, and preventing any resurrection in localStorage.
test("logging out in one tab ends the session in a sibling tab, revokes the token on the server, and leaves no resurrected record", async ({
	page,
}) => {
	const who = await newAccount("xlogout");
	await logIn(page, who);
	await expect(page.locator("#username")).toHaveText(who.username);

	const before = await page.evaluate(() => {
		const info = JSON.parse(localStorage.getItem("userinfos") ?? "{}") as {
			users?: Record<string, {token?: string}>;
		};
		const [[uid, record]] = Object.entries(info.users ?? {});
		return {uid, token: record?.token ?? ""};
	});
	expect(before.token).toBeTruthy();

	const tab2 = await openSiblingTab(page);
	try {
		await expect(tab2.locator("#username")).toHaveText(who.username);

		// Tab 1 logs out through the real Account Switcher UI.
		await openSwitcher(page);
		await page
			.locator(".accountSwitcher .switchtable", {hasText: who.username})
			.locator(".logoutButton")
			.click();

		// Both the removing tab and the sibling tab route to /login.
		await expect(page).toHaveURL(/\/login/, {timeout: 30_000});
		await expect(tab2).toHaveURL(/\/login/, {timeout: 30_000});

		// The store holds no resurrected record and carries the tombstone for the removed uid.
		const after = await page.evaluate(() => JSON.parse(localStorage.getItem("userinfos") ?? "{}"));
		expect(Object.keys(after.users ?? {})).toEqual([]);
		expect(after.removals?.[before.uid]).toBeDefined();

		// The real server revoked the logged-in session's token (`did`).
		const meRes = await fetch(`${instanceOrigin()}/api/v9/users/@me`, {
			headers: {Authorization: before.token},
			signal: AbortSignal.timeout(30_000),
		});
		expect(meRes.status).toBe(401);
	} finally {
		await tab2.close();
	}
});

// Design doc D8 item 4 (TASK-199): when a sibling tab logs out an inactive account, picking its
// stale row in this tab's Account Switcher refuses before tearing down the active session, shows
// the notice, and does not resurrect the logged-out account.
test("switching to an account logged out in a sibling tab is refused without tearing down the active session", async ({
	page,
}) => {
	const a = await newAccount("xswa");
	const b = await newAccount("xswb");
	await logIn(page, a);
	await logIn(page, b);
	await expect(page.locator("#username")).toHaveText(b.username);

	const aUid = await page.evaluate((email) => {
		const info = JSON.parse(localStorage.getItem("userinfos") ?? "{}") as {
			users?: Record<string, {email?: string}>;
		};
		return Object.entries(info.users ?? {}).find(([, r]) => r.email === email)?.[0] ?? "";
	}, a.email);
	expect(aUid).toBeTruthy();

	const tab2 = await openSiblingTab(page);
	try {
		await expect(tab2.locator("#username")).toHaveText(b.username);

		// Tab 2 logs account A out through the switcher while Tab 1 keeps running B.
		await openSwitcher(tab2);
		await tab2
			.locator(".accountSwitcher .switchtable", {hasText: a.username})
			.locator(".logoutButton")
			.click();

		await expect
			.poll(
				async () =>
					page.evaluate((uid) => {
						const info = JSON.parse(localStorage.getItem("userinfos") ?? "{}");
						return {
							present: uid in (info.users ?? {}),
							tombstoned: uid in (info.removals ?? {}),
						};
					}, aUid),
				{timeout: 30_000},
			)
			.toEqual({present: false, tombstoned: true});

		// Tab 1's switcher still lists stale A from its in-memory snapshot: picking A refuses
		// before unloading B, names A in a dialog, and leaves localStorage untouched.
		await openSwitcher(page);
		await page.locator(".accountSwitcher .switchtable", {hasText: a.username}).click();

		await expect(page.locator(".dialogModal")).toContainText(a.username, {timeout: 15_000});
		await expect(page).toHaveURL(/\/channels\/@me$/);
		await expect(page.locator("#username")).toHaveText(b.username);

		const after = await page.evaluate(() => JSON.parse(localStorage.getItem("userinfos") ?? "{}"));
		expect(after.users?.[aUid]).toBeUndefined();
		expect(Object.keys(after.users ?? {})).toHaveLength(1);
	} finally {
		await tab2.close();
	}
});
