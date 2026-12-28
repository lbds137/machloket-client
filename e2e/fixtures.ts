import {readFileSync} from "node:fs";
import {
	test as base,
	expect,
	type Browser,
	type BrowserContext,
	type Locator,
	type Page,
	type WorkerInfo,
} from "@playwright/test";
import type {ModalCreateEvent} from "../src/webpage/interactions/modal";
import type {channeljson} from "../src/webpage/jsontypes";
import {
	type CapturedRequest,
	type MockInstanceHandle,
	type MockInstanceOptions,
	MOCK_CHANNEL,
	MOCK_CHANNEL_ID,
	MOCK_GUILD,
	MOCK_GUILD_ID,
	MOCK_INSTANCE_NAME,
	MOCK_INSTANCE_ORIGIN,
	OTHER_GUILD_ID,
	PREVIEW_HOST,
	mountMockInstance,
} from "./mock";
import {CSP_VIOLATIONS, type CspViolation, watchCspViolations} from "./cspNet";

// The shared e2e test: every spec imports this, not @playwright/test directly, so the
// network net is inherited. Anything that leaves the preview server (http(s) to any other
// host or port, any WebSocket) is aborted AND fails the test at teardown, as does a
// same-origin API request the mock doesn't answer - the app's fetch handling can swallow
// an aborted request, so a log line alone would leave a spec green over a missing route.
// A spec that genuinely needs one of these answers it with its own page-level route,
// which takes precedence over the context-level net. e2e/harness.spec.ts pins the net.

/** The app's English strings (translations/en.json), for assertions on rendered labels. Read
 * from disk: Playwright's ESM loader refuses a bare JSON import. */
export const EN = JSON.parse(
	readFileSync(new URL("../translations/en.json", import.meta.url), "utf8"),
) as Record<string, Record<string, string>>;

const PREVIEW = PREVIEW_HOST;
const OFF_PREVIEW = new RegExp(`^https?://(?!${PREVIEW_HOST.replaceAll(".", "\\.")}(?=/|$))`);

export const INTERACTIONS_PATH = "/api/v9/interactions";

export function isInteractionPost(req: Pick<CapturedRequest, "method" | "pathname">): boolean {
	return req.method === "POST" && req.pathname === INTERACTIONS_PATH;
}

export function interactionPosts(mockInstance: Pick<MockInstanceHandle, "capturedRequests">) {
	return mockInstance.capturedRequests.filter(isInteractionPost);
}

/** Stubs `localStorage.setItem` to throw `QuotaExceededError` (leaving `sessionStorage` writable).
 * Defaults to `page.addInitScript` (before load); pass `timing: "now"` to stub the current page
 * via `page.evaluate`, and `includeStack: true` to append stack frames to the error message. */
export async function stubFullLocalStorage(
	page: Page,
	opts?: {timing?: "init" | "now"; includeStack?: boolean},
): Promise<void> {
	const includeStack = opts?.includeStack ?? false;
	const install = (withStack: boolean) => {
		const realSetItem = Storage.prototype.setItem;
		Storage.prototype.setItem = function (key: string, value: string) {
			if (this === window.localStorage) {
				const detail = withStack
					? ` at ${String(new Error().stack).split("\n").slice(2, 6).join(" | ")}`
					: "";
				throw new DOMException(`Quota exceeded writing ${key}${detail}`, "QuotaExceededError");
			}
			return realSetItem.call(this, key, value);
		};
	};
	if (opts?.timing === "now") {
		await page.evaluate(install, includeStack);
	} else {
		await page.addInitScript(install, includeStack);
	}
}

type CachedStorageState = Awaited<ReturnType<BrowserContext["storageState"]>>;

const authedContexts = new WeakSet<BrowserContext>();

async function loginViaUI(page: Page): Promise<void> {
	await page.goto("/");

	const instanceHeading = page.getByRole("heading", {name: MOCK_INSTANCE_NAME, exact: true});
	await expect(instanceHeading).toBeVisible();
	await instanceHeading.click();

	await page.getByText("Already have an account?", {exact: true}).click();

	const loginForm = page.locator(".FormSettings", {
		has: page.getByRole("button", {name: "Login", exact: true}),
	});
	const loginSubmit = loginForm.getByRole("button", {name: "Login", exact: true});
	await expect(loginSubmit).toBeEnabled();

	await loginForm
		.locator(".optionElement", {has: page.getByText("Email:", {exact: true})})
		.locator("input")
		.fill("testuser@example.test");
	await loginForm
		.locator(".optionElement", {has: page.getByText("Password:", {exact: true})})
		.locator("input")
		.fill("e2e-mock-password");
	await loginSubmit.click();

	await expect(page).toHaveURL(/\/channels\/@me$/);
	// A run's first test boots against a cold preview server and browser cache: the default
	// 5s budget has run out there (two sightings, each the run's first test, green on
	// repeat). The boot itself isn't under test here.
	await expect(page.locator("#loading")).toHaveClass(/doneloading/, {timeout: 15_000});
}

/** Builds BrowserContext / launchPersistentContext options mirroring the active project's
 * device profile, keeping service workers blocked unless overridden by the caller. */
export function projectContextOptions(
	projectUse: WorkerInfo["project"]["use"],
	overrides?: {serviceWorkers?: "allow" | "block"},
) {
	// Playwright rejects deviceScaleFactor and isMobile when viewport is explicitly null.
	const hasViewport = projectUse?.viewport !== null;
	return {
		baseURL: projectUse?.baseURL ?? MOCK_INSTANCE_ORIGIN,
		serviceWorkers: overrides?.serviceWorkers ?? projectUse?.serviceWorkers ?? "block",
		locale: projectUse?.locale ?? "en-US",
		timezoneId: projectUse?.timezoneId ?? "UTC",
		...(projectUse?.userAgent !== undefined ? {userAgent: projectUse.userAgent} : {}),
		...(projectUse?.screen !== undefined ? {screen: projectUse.screen} : {}),
		...(projectUse?.viewport !== undefined ? {viewport: projectUse.viewport} : {}),
		...(projectUse?.deviceScaleFactor !== undefined && hasViewport
			? {deviceScaleFactor: projectUse.deviceScaleFactor}
			: {}),
		...(projectUse?.isMobile !== undefined && hasViewport ? {isMobile: projectUse.isMobile} : {}),
		...(projectUse?.hasTouch !== undefined ? {hasTouch: projectUse.hasTouch} : {}),
	};
}

export const OFF_PREVIEW_MESSAGE = `requests that left ${PREVIEW}`;

/** Installs the harness's off-preview HTTP and WebSocket abort net on a BrowserContext and
 * returns the live list of escaped URLs for teardown assertions. */
export async function watchOffPreviewNetwork(context: BrowserContext): Promise<string[]> {
	const escaped: string[] = [];
	await context.route(OFF_PREVIEW, (route) => {
		escaped.push(route.request().url());
		return route.abort();
	});
	// Registered at context level, so the mock's page-level gateway route wins for its
	// own socket; every other socket lands here.
	await context.routeWebSocket(/.*/, (ws) => {
		escaped.push(ws.url());
		ws.close().catch(() => {});
	});
	return escaped;
}

/** Runs the real UI login once per Playwright worker against the default mock and captures
 * its storageState so deep-link specs reuse the exact localStorage written by the built app.
 * Mirrors the active project's device profile so any UA/viewport-dependent storage matches. */
async function captureMockAuthState(
	browser: Browser,
	projectUse: WorkerInfo["project"]["use"],
): Promise<CachedStorageState> {
	const context = await browser.newContext(projectContextOptions(projectUse));
	try {
		const escaped = await watchOffPreviewNetwork(context);
		const violations = await watchCspViolations(context);
		const page = await context.newPage();
		const handle = await mountMockInstance(page);
		await loginViaUI(page);
		// Wait for fire-and-forget pingEndpoint() (gottenReady -> GET /api/v9/ping -> saveAccounts)
		// and post-doneloading init work to settle before snapshotting localStorage and checking nets.
		await expect
			.poll(
				() =>
					page.evaluate((origin) => {
						const raw = localStorage.getItem("userinfos");
						if (!raw) return false;
						const parsed = JSON.parse(raw) as {instances?: Record<string, unknown>};
						return Boolean(parsed.instances?.[origin]);
					}, MOCK_INSTANCE_ORIGIN),
				"shared login pingEndpoint() should persist instance metadata before storageState capture",
			)
			.toBe(true);
		await drain(page);
		assertContextGuards({escaped, violations, handle, label: "during shared login"});
		return await context.storageState();
	} finally {
		await context.close();
	}
}

export function assertContextGuards({
	escaped,
	violations,
	handle,
	label,
}: {
	escaped?: string[];
	violations?: CspViolation[];
	handle?: MockInstanceHandle;
	label?: string;
}): void {
	const suffix = label ? ` ${label}` : "";
	if (escaped) {
		expect(escaped, `${OFF_PREVIEW_MESSAGE}${suffix}`).toEqual([]);
	}
	if (handle) {
		expect(
			handle.unmocked,
			label ? `same-origin requests${suffix}` : "same-origin requests the mock doesn't answer",
		).toEqual([]);
		expect(handle.contract.wrong, "mock answers the server never sends").toEqual([]);
		// A spec for a new mock answer has to see whether that answer was read at all.
		const {unchecked} = handle.contract;
		if (unchecked.length) {
			console.log(`not covered by the server's schemas:\n  ${unchecked.join("\n  ")}`);
		}
	}
	if (violations) {
		expect(violations, CSP_VIOLATIONS).toEqual([]);
	}
}

export const test = base.extend<{
	mockInstance: MockInstanceHandle;
	mockInstanceOptions: MockInstanceOptions;
	network: void;
	cspViolations: CspViolation[];
}>({
	mockInstanceOptions: [{}, {option: true}],
	// A page the deployed policy would break fails its spec (e2e/cspNet.ts). A spec that
	// provokes a violation on purpose reads this list and empties it.
	cspViolations: [
		async ({context}, use) => {
			const violations = await watchCspViolations(context);
			await use(violations);
			expect(violations, CSP_VIOLATIONS).toEqual([]);
		},
		{auto: true},
	],
	network: [
		async ({context}, use) => {
			const escaped = await watchOffPreviewNetwork(context);
			await use();
			expect(escaped, OFF_PREVIEW_MESSAGE).toEqual([]);
		},
		{auto: true},
	],
	mockInstance: async ({page, mockInstanceOptions}, use) => {
		const handle = await mountMockInstance(page, mockInstanceOptions);
		await use(handle);
		assertContextGuards({handle});
	},
});

/** Shared e2e test pre-seeded with a worker-cached real UI login (`storageState`).
 * Pair with `openMockChannel(page)` to deep-link straight into the fixture channel.
 * Keep login, boot, and full-storage specs on plain `test` + `loginAndOpenChannel`. */
export const authedTest = test.extend<{}, {_cachedAuthState: CachedStorageState}>({
	_cachedAuthState: [
		async ({browser}, use, workerInfo) => {
			const state = await captureMockAuthState(browser, workerInfo.project.use);
			await use(state);
		},
		{scope: "worker", timeout: 60_000},
	],
	storageState: async ({_cachedAuthState}, use) => {
		await use(_cachedAuthState);
	},
	context: async ({context}, use) => {
		authedContexts.add(context);
		await use(context);
	},
});

/** Lets the page finish what an action just scheduled: two animation frames (the event
 * handlers and the render after them) plus a macrotask tick, so continuations and timers
 * those handlers queued run before the caller asserts. Replaces fixed-clock sleeps in
 * negatives: under runner load the frames stretch with the work instead of expiring and
 * letting a late effect land unobserved. The frames ride requestAnimationFrame, which a
 * hidden or backgrounded page throttles or pauses: a drain there stalls until the test's
 * own timeout names this await. Every current spec drains the visible, focused page. */
export async function drain(page: Page): Promise<void> {
	await page.evaluate(
		() =>
			new Promise<void>((resolve) => {
				requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(resolve, 0)));
			}),
	);
}

/** The captured requests matching `match`, once exactly `count` of them have arrived. An
 * action's request reaches the mock asynchronously, so a read right after the tap can
 * race it: this polls first, then drains the page and re-reads. The drain waits out the
 * action's handler chain, so a duplicate its continuation schedules is initiated before
 * the re-read. Whether its interception is captured before the re-read is an
 * in-practice ordering, not a guaranteed one: the evaluate reply and the
 * Fetch.requestPaused event travel different paths through the browser. Duplicates from
 * the handler chain are initiated well before the drain ends, and a frame plus the
 * evaluate roundtrip have covered the capture so far; one started in the drain's last
 * task could still slip past. A duplicate on a longer timer
 * (a 429 retry's window) stays out of reach: no caller answers 429 to a path this
 * helper matches. The action may navigate (an invite accept boots the guild page): a
 * destroyed context (the page navigated) settles the question; every other drain
 * failure throws. */
export async function expectRequests(
	mockInstance: MockInstanceHandle,
	match: (req: CapturedRequest) => boolean,
	count: number,
	message = `exactly ${count} matching request(s) reach the mock`,
): Promise<CapturedRequest[]> {
	const matching = () => mockInstance.capturedRequests.filter(match);
	await expect.poll(() => matching().length, message).toBe(count);
	await drain(mockInstance.page).catch((e: unknown) => {
		// Only the navigation case settles the same question (the page that could
		// schedule a duplicate is gone); a closed or crashed page fails loudly here.
		if (!/Execution context was destroyed/.test(String(e))) throw e;
	});
	expect(matching(), message).toHaveLength(count);
	return matching();
}

function skipPinShot(reason: string, name: string): void {
	const description = `skipped ${reason}: ${name}`;
	base.info().annotations.push({type: "pinShot", description});
	// The list reporter doesn't print annotations, and the HTML report uploads only on failure.
	console.log(`pinShot ${description}`);
}

/** Deck-local pixel pin. The baselines encode the Deck's font rendering; a CI runner's
 * fonts can never match them, so under CI this is a no-op and the spec's DOM asserts lead
 * (the pins only ever guarded local rendering — the tooling scope doc keeps pixels local). */
export async function pinShot(locator: Locator, name: string): Promise<void> {
	if (process.env.CI) {
		skipPinShot("under CI", name);
		return;
	}
	const browser = base.info().project.use.browserName ?? base.info().project.use.defaultBrowserType;
	if (browser !== "chromium") {
		skipPinShot(`on ${base.info().project.name}`, name);
		return;
	}
	await expect(locator).toHaveScreenshot(name);
}

/** Boots the app through the full UI login flow into the fixture guild's #general.
 * Kept for boot, login, and full-storage specs; other specs use `authedTest` + `openMockChannel`. */
export async function loginAndOpenChannel(page: Page): Promise<void> {
	await loginViaUI(page);

	const guildIcon = page.locator("#servers img.servericon").filter({visible: true}).first();
	await expect(guildIcon).toBeVisible();
	await guildIcon.click();

	const channelButton = page.locator("#channels button.channelbutton", {
		hasText: MOCK_CHANNEL.name,
	});
	await expect(channelButton).toBeVisible();
	await channelButton.click();
	await expect(page.locator("#channelname")).toHaveText("#" + MOCK_CHANNEL.name);
}

/** The side panel (the member list) changes its width over a third of a second, moving the
 * chat's right edge with it. */
export const panelSettled = (page: Page) =>
	page.locator("#sideContainDiv").evaluate(async (panel) => {
		await Promise.allSettled(panel.getAnimations().map((animation) => animation.finished));
	});

/** Which of a row of tabs are marked as open, by the attribute and by the bar under the label. */
export const marked = (buttons: Locator) =>
	buttons.evaluateAll((all) => {
		const open = (button: Element) => button.getAttribute("aria-current") === "true";
		const bar = (button: Element) => {
			const style = getComputedStyle(button, "::after");
			return style.content !== "none" && parseFloat(style.borderBottomWidth) >= 2;
		};
		const labels = (has: (button: Element) => boolean) =>
			all.filter(has).map((button) => button.textContent);
		return {current: labels(open), barred: labels(bar)};
	});

/** Deep-links a pre-authenticated page straight into the fixture guild's #general.
 * Requires `authedTest`. Pass `{waitForMessages: false}` only in specs that intentionally
 * hold or stall `GET /channels/:id/messages` before opening. The tail (which message or
 * widget to wait for) stays each spec's own assert. */
export async function openMockChannel(
	page: Page,
	options?: {waitForMessages?: boolean},
): Promise<void> {
	if (!authedContexts.has(page.context())) {
		throw new Error("openMockChannel requires authedTest so localStorage is pre-seeded.");
	}
	await page.goto(`/channels/${MOCK_GUILD_ID}/${MOCK_CHANNEL_ID}`);
	await expect(page.locator("#loading")).toHaveClass(/doneloading/, {timeout: 15_000});
	await expect(page.locator("#channelname")).toHaveText("#" + MOCK_CHANNEL.name);
	// Match loginAndOpenChannel's post-condition: the viewer's member fetch has resolved
	// and populated the guild's channel list.
	await expect(
		page.locator("#channels button.channelbutton", {hasText: MOCK_CHANNEL.name}),
	).toBeAttached();
	if (options?.waitForMessages !== false) {
		await expect(page.locator("#loadingdiv")).not.toHaveClass(/loading/);
		// openResolvedGuild flips #maintoggle / mobileMainOpen only after loadChannel resolves; wait
		// for it so callers that immediately toggle or measure #mainarea never race the landing open.
		await expect(page.locator("#page")).toHaveClass(/mobileMainOpen/);
		// A click on something still moving is retried after a scroll, which can take the message
		// out from under the pointer, and its hover buttons with it.
		await panelSettled(page);
	}
}

/** Opens a bot modal through the real entry path (button tap -> POST /api/v9/interactions
 * -> gateway INTERACTION_MODAL_CREATE carrying `modal`, keyed by the captured nonce) and
 * leaves the dialog on screen. The modal payload is pure gateway data: which form the
 * "bot" answers with is the caller's choice. */
export async function openModalViaButton(
	page: Page,
	mockInstance: MockInstanceHandle,
	modal: Omit<ModalCreateEvent, "nonce">,
): Promise<void> {
	const prior = interactionPosts(mockInstance).length;
	await page.getByRole("button", {name: "Open form"}).tap();
	// The nonce is only readable once the tap's POST reaches the mock — polled so the
	// route capture and this read can't race. The callback must not throw on an empty
	// tick: Playwright's poll retries a value, not an exception. The 15 s window matches
	// openMockChannel/loginViaUI so full-tier runner load does not trip Playwright's 5 s default.
	await expect
		.poll(
			() => {
				const posts = interactionPosts(mockInstance);
				if (posts.length <= prior) return undefined;
				return (posts.at(-1)?.body as {nonce?: string} | undefined)?.nonce;
			},
			{
				message: "the button tap must reach the mock before the modal opens",
				timeout: 15_000,
			},
		)
		.toBeTruthy();
	const post = interactionPosts(mockInstance).at(-1)!;
	const nonce = (post.body as {nonce: string}).nonce;
	mockInstance.sendGatewayEvent({op: 0, t: "INTERACTION_MODAL_CREATE", d: {...modal, nonce}});
	await expect(page.locator(".dialogModal")).toBeVisible({timeout: 15_000});
}

/** A REAL desktop run for `test.use`, not a wide phone: the Pixel 7 profile's Android UA and
 * touch flags survive a viewport override, and the app's `mobile` check keys on exactly those
 * (utils/utils.ts) - a wide phone closes the member list and takes taps for touches. */
export const DESKTOP = {
	viewport: {width: 1280, height: 800},
	userAgent:
		"Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36",
	isMobile: false,
	hasTouch: false,
} as const;

export const OTHER_CHANNEL_ID = "1200000000000000206";

/** A server joined mid-session (GUILD_CREATE for OTHER_GUILD_ID, one channel "elsewhere"),
 * with the REST member lookup it triggers. Returns the new guild's pillar icon. */
export async function joinOtherServer(page: Page, mockInstance: MockInstanceHandle) {
	mockInstance.sendGatewayEvent({
		op: 0,
		t: "GUILD_CREATE",
		d: {
			...MOCK_GUILD,
			id: OTHER_GUILD_ID,
			properties: {...MOCK_GUILD.properties, id: OTHER_GUILD_ID, name: "Other Place", icon: null},
			// @everyone's role has the guild's id, and it's what lets the member see the channel.
			roles: MOCK_GUILD.roles.map((role) => ({
				...role,
				id: OTHER_GUILD_ID,
			})),
			channels: [
				{
					...MOCK_CHANNEL,
					id: OTHER_CHANNEL_ID,
					guild_id: OTHER_GUILD_ID,
					name: "elsewhere",
					topic: "",
					position: 5,
				} as channeljson,
			],
		},
	});
	const icon = page.locator("#servers .blankserver", {hasText: "OP"});
	await expect(icon).toBeVisible();
	return icon;
}

/** Presses Tab `presses` times and returns which element ids from `ids` contained
 * `document.activeElement` (in `ids` order). Batches all containment checks into one
 * evaluate per Tab so WebKit stays well under 30 s. */
export async function tabStops(page: Page, ids: readonly string[], presses: number) {
	const found = new Set<string>();
	for (let i = 0; i < presses; i++) {
		await page.keyboard.press("Tab");
		const hits = await page.evaluate(
			(targets) => targets.filter((id) => !!document.activeElement?.closest("#" + id)),
			ids,
		);
		for (const id of hits) found.add(id);
	}
	return ids.filter((id) => found.has(id));
}

export * from "./mock";
