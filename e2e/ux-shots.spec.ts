import {mkdirSync} from "node:fs";
import path from "node:path";
import {fileURLToPath} from "node:url";
import {expect, type Page} from "@playwright/test";
import {openMockChannel, authedTest as test} from "./fixtures";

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
