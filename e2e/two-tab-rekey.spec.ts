import {expect} from "@playwright/test";
import {
	loginAndOpenChannel,
	MOCK_CHANNEL,
	MOCK_CHANNEL_ID,
	MOCK_INSTANCE_ORIGIN,
	MOCK_WELL_KNOWN,
	mountMockInstance,
	test,
} from "./fixtures";

// The re-key theme's phase-6 proof (docs/design/account-rekey-convergence.md): a second tab,
// opened before an account's bad-domain recovery converges, follows the move WITHOUT a
// reload — its switcher entry reads the new wellknown, its drafts live at the new uid
// prefix, and the store holds exactly one record plus the ledger entry. The one
// user-reachable uid-moving flow is the socket-close recovery ladder's case 4, which
// re-resolves the wellknown's ORIGIN: a record whose wellknown carries a path
// (…:4173/oldpath) re-resolves to the bare origin and the uid moves. The page-2 convergence
// is the D3 storage follower's entry pass: page 1's adoption write is the hint, page 2's
// live instance follows it from the store (heal pass no-ops — no in-memory moves here).
// The attribution is sound because page 2 performs no account save, so the save-path guard
// (D2) cannot be what converged it — the only save-less convergence path is the entry
// pass, and the scratch-neuter red (see the commit message) proves it necessary.

const EMAIL = "testuser@example.test";
// A wellknown with a PATH: case 4 re-resolves its origin, so the record's key moves.
const OLD_WELLKNOWN = "http://localhost:4173/oldpath";
// The login-built record keys at email + the instance list's url (the origin); case 4
// resolves that origin, so this is the moved-to key too.
const UID1 = EMAIL + MOCK_INSTANCE_ORIGIN;
const UID2 = EMAIL + OLD_WELLKNOWN;
const PRE_MOVE_DRAFT = "pre-move draft from page one";
const PAGE_TWO_DRAFT = "page two typed after convergence";

const draftsOf = (page: import("@playwright/test").Page) =>
	page.evaluate(
		() =>
			JSON.parse(localStorage.getItem("channelDraftsV1") ?? "{}") as Record<string, string>,
	);

// Desktop width: the dock sits in the sidebar, which the phone profile keeps under the
// open main area (user-dock.spec.ts reached the dock the same way), and the spec's last
// step opens the switcher through the dock's profile popout. The convergence under test
// is viewport-independent — the store, the ladder and the follower never read the layout.
test.use({viewport: {width: 1280, height: 800}});

test("a second tab opened before the recovery follows the re-key without a reload", async ({
	page: page1,
	mockInstance: handle1,
}) => {
	test.setTimeout(120_000);

	// 1. The login-built record keys at UID1 (email + the instance list's url).
	await loginAndOpenChannel(page1);

	// 2. Rewrite the landed store to the path shape: the same login-built record, only
	// re-keyed, its wellknown carrying the dead path. Every URL the app CONNECTS to stays
	// origin-rooted (the mock answers everything) — only the wellknown STRING changes.
	await page1.evaluate(
		([originUid, pathUid, pathWellknown]) => {
			const info = JSON.parse(localStorage.getItem("userinfos")!) as {
				users: Record<string, unknown>;
				currentuser: string;
			};
			const record = info.users[originUid] as {
				serverurls: {wellknown: string};
			};
			record.serverurls.wellknown = pathWellknown;
			delete info.users[originUid];
			info.users[pathUid] = record;
			info.currentuser = pathUid;
			localStorage.setItem("userinfos", JSON.stringify(info));
		},
		[UID1, UID2, OLD_WELLKNOWN] as const,
	);

	// 3. Boots signed-in at UID2 (bootAccountId takes the store's currentuser pick; the
	// rewritten record is the login-built one, only re-keyed).
	await page1.reload();
	await expect(page1.locator("#loading")).toHaveClass(/doneloading/, {timeout: 15_000});

	// 4. Page 2 joins before the recovery: the mock binds per PAGE, so the spec mounts it
	// manually and owns its unmocked teardown assertion below. A stored account boots
	// straight in — the tail of loginAndOpenChannel.
	const page2 = await page1.context().newPage();
	const handle2 = await mountMockInstance(page2);
	await page2.goto("/channels/@me");
	await expect(page2.locator("#loading")).toHaveClass(/doneloading/, {timeout: 15_000});
	const guildIcon = page2.locator("#servers img.servericon").filter({visible: true}).first();
	await expect(guildIcon).toBeVisible();
	await guildIcon.click();
	const channelButton = page2.locator("#channels button.channelbutton", {
		hasText: MOCK_CHANNEL.name,
	});
	await expect(channelButton).toBeVisible();
	await channelButton.click();
	await expect(page2.locator("#channelname")).toHaveText("#" + MOCK_CHANNEL.name);

	// 5. Page 2 plants a marker any reload would drop: the convergence must happen without one.
	await page2.evaluate(() => {
		(window as {s6NoReload?: boolean}).s6NoReload = true;
	});

	// 6. The pre-move draft: page 1 saves it under its LIVE uid's prefix — UID2, the path key.
	await page1.locator("#typebox").click();
	await page1.locator("#typebox").fill(PRE_MOVE_DRAFT);
	await expect
		.poll(
			async () => (await draftsOf(page1))[`${UID2}:${MOCK_CHANNEL_ID}`],
			"page 1's draft lands under its live (path-keyed) uid",
		)
		.toBe(PRE_MOVE_DRAFT);

	// 7. Case-3 answer override: the ladder's backoff-3 probe re-resolves the wellknown
	// STRING (the path). Without this the fetch lands in handle1.unmocked and fails the spec
	// at teardown; with it the answer carries wellknown = the path itself — same key, no
	// move, and the ladder advances to case 4. The pattern never matches the origin's own
	// /.well-known/spacebar/client, which the mock answers for case 4.
	await page1.route("**/oldpath/.well-known/spacebar/client", (route) =>
		route.fulfill({
			status: 200,
			contentType: "application/json",
			body: JSON.stringify(MOCK_WELL_KNOWN),
		}),
	);

	// 8+9. Refuse every reconnect's IDENTIFY until the adoption has landed, then trigger the
	// ladder: op 7 makes the app close its own socket with 4000 (a retryable code), and each
	// refused reconnect walks the backoff branch — case 3 (the override above), then case 4,
	// which re-resolves the ORIGIN. The mock's own wellknown route answers, urls' wellknown =
	// origin ≠ path → adoptMovedInstanceUrls re-keys the record, moves currentuser and
	// inserts the ledger entry in one atomic write. ≈15–29s of real backoff timers (the
	// first rung is 3.0s on the usual resume path, 0.2s after a stale-ACK resume). The
	// count captured here pins case 4 itself: the origin well-known fetch below is the only
	// one that can appear after op 7 (case 3's probe answers at the spec's own route and
	// never reaches the mock).
	const wellknownFetchesBefore = handle1.capturedRequests.filter(
		(req) => req.method === "GET" && req.pathname === "/.well-known/spacebar/client",
	).length;
	handle1.identifyCloses = 4000;
	handle1.sendGatewayEvent({op: 7, d: {}});

	// 10. The adoption write re-keyed the record; stop refusing IDENTIFYs so the pending
	// retry identifies successfully and page 1 settles back in.
	await expect
		.poll(
			() =>
				page1.evaluate(() =>
					Object.keys(JSON.parse(localStorage.getItem("userinfos")!).users),
				),
			{timeout: 60_000, message: "the adoption write re-keyed the record to the origin key"},
		)
		.toEqual([UID1]);
	handle1.identifyCloses = undefined;
	await expect(page1.locator("#loading")).toHaveClass(/doneloading/, {timeout: 30_000});
	// Case 4 ran: exactly one origin well-known fetch beyond the boot's (the ladder's
	// uid-moving resolution).
	expect(
		handle1.capturedRequests.filter(
			(req) => req.method === "GET" && req.pathname === "/.well-known/spacebar/client",
		),
	).toHaveLength(wellknownFetchesBefore + 1);

	// 11. Page 2 converged, without a reload — asserted before ANY page-2 reload. The
	// marker survived: no reload happened. The next two reads are SHARED-storage facts
	// (page 1's adoption moved the records and page 1's hooks moved the drafts); page 2's
	// OWN convergence proof is the typing and the switcher further down, on top of this
	// state.
	expect(await page2.evaluate(() => (window as {s6NoReload?: boolean}).s6NoReload)).toBe(true);

	// The store (read fresh in page 2): exactly one record, at the moved-to key; the ledger
	// names the move, keyed by the from-uid.
	const store = await page2.evaluate(() =>
		JSON.parse(localStorage.getItem("userinfos")!) as {
			users: Record<string, {serverurls: {wellknown: string}}>;
			rekeys?: Record<string, {to?: string}>;
		},
	);
	expect(Object.keys(store.users), "exactly one record, at the moved-to key").toEqual([UID1]);
	expect(store.users[UID1].serverurls.wellknown).toBe(MOCK_INSTANCE_ORIGIN);
	expect(store.rekeys?.[UID2]?.to, "the ledger entry names the move (keyed by the from-uid)").toBe(
		UID1,
	);

	// The drafts moved with the identity: every key at the new prefix, none at the old, and
	// page 1's text intact under the moved key.
	const drafts = await draftsOf(page2);
	const draftKeys = Object.keys(drafts);
	expect(draftKeys.length, "the pre-move draft exists to move").toBeGreaterThan(0);
	for (const key of draftKeys) {
		expect(key.startsWith(`${UID1}:`), `draft key ${key} follows the new uid`).toBe(true);
	}
	expect(drafts[`${UID1}:${MOCK_CHANNEL_ID}`], "the pre-move text survives the move").toBe(
		PRE_MOVE_DRAFT,
	);

	// Page 2 types after convergence: its channel keys the draft by its instance's LIVE uid —
	// the entry pass moved that identity in memory — so the text lands at the new prefix and
	// the old prefix never reappears.
	await page2.locator("#typebox").click();
	await page2.locator("#typebox").fill(PAGE_TWO_DRAFT);
	await expect
		.poll(
			async () => (await draftsOf(page2))[`${UID1}:${MOCK_CHANNEL_ID}`],
			"page 2's post-convergence draft keys at the new uid",
		)
		.toBe(PAGE_TWO_DRAFT);
	for (const key of Object.keys(await draftsOf(page2))) {
		expect(key.startsWith(`${UID2}:`), `stale draft key ${key} must not reappear`).toBe(false);
	}

	// The switcher: page 2's one account row reads the moved wellknown, and no "oldpath"
	// survives anywhere in it. The splash-resident #switchaccounts button is unusable here —
	// it lives inside #loading and the splash hides on doneloading (style.css, pinned by
	// splash.test.ts) — so the switcher opens the way a settled page does: the dock's self
	// profile popout carries the real "Switch accounts" action. (No row is clicked — that
	// switches accounts; no close is needed — the next step reloads.)
	await page2.locator("#userinfo").click();
	const profile = page2.locator(".profile");
	await expect(profile).toBeVisible();
	await profile.getByRole("button", {name: "Switch accounts"}).click();
	const switcher = page2.locator(".accountSwitcher");
	await expect(switcher).toBeVisible();
	// Account rows are the .switchtable divs that contain .userinfo; the add-account row is
	// a bare .switchtable and must not count.
	const accountRows = switcher.locator(".switchtable", {has: page2.locator(".userinfo")});
	await expect(accountRows).toHaveCount(1);
	await expect(accountRows.locator(".serverURL")).toHaveText("localhost:4173");
	await expect(switcher).not.toContainText("oldpath");

	// 12. The no-resurrection pin, then the reload boot. Nothing in page 2's activity saves
	// the account (drafts are a different storage key; the switcher's show() only reads),
	// and page 1's adoption was the last write — so a stale save that resurrected the old
	// key (the original bug's shape) would show in the RAW store here, after ALL of page 2's
	// post-convergence activity. The marker is re-asserted to cover the typing and switcher
	// steps as well.
	expect(await page2.evaluate(() => (window as {s6NoReload?: boolean}).s6NoReload)).toBe(true);
	const rawStore = await page2.evaluate(
		() =>
			JSON.parse(localStorage.getItem("userinfos")!) as {
				users: Record<string, unknown>;
				currentuser: string;
			},
	);
	expect(Object.keys(rawStore.users), "no resurrection after all page-2 activity").toEqual([
		UID1,
	]);
	expect(rawStore.currentuser, "the pick follows the move").toBe(UID1);

	// The reload itself cannot reveal a resurrection — the boot's fold sweep drops a
	// ledgered arrival silently — so it proves two other things: the boot shows one account,
	// and the draft is literally REACHABLE, the reopened channel restoring it into the
	// composer from the new prefix.
	await page2.reload();
	await expect(page2.locator("#loading")).toHaveClass(/doneloading/, {timeout: 15_000});
	await expect(page2.locator("#channelname")).toHaveText("#" + MOCK_CHANNEL.name);
	await expect(page2.locator("#typebox")).toHaveText(PAGE_TWO_DRAFT);
	await page2.locator("#userinfo").click();
	const profileAfterReload = page2.locator(".profile");
	await expect(profileAfterReload).toBeVisible();
	await profileAfterReload.getByRole("button", {name: "Switch accounts"}).click();
	const switcherAfterReload = page2.locator(".accountSwitcher");
	await expect(switcherAfterReload).toBeVisible();
	const accountRowsAfterReload = switcherAfterReload.locator(".switchtable", {
		has: page2.locator(".userinfo"),
	});
	await expect(accountRowsAfterReload).toHaveCount(1);
	await expect(accountRowsAfterReload.locator(".serverURL")).toHaveText("localhost:4173");

	// 13. Page 2's own net: nothing it asked for went unanswered (page 1's is the shared
	// fixture's teardown assertion).
	expect(handle2.unmocked).toEqual([]);
});
