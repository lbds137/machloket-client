import {expect} from "@playwright/test";
import {DESKTOP, openMockChannel, authedTest as test} from "./fixtures";

// fill() changes a field the way a paste, dictation or a keyboard suggestion does: input events
// and no key press.
test.use(DESKTOP);

test("the header search box reads as searching for text that arrives without a key", async ({
	page,
	mockInstance,
}) => {
	void mockInstance; // mount the mock's routes; the handle stays unread
	await openMockChannel(page);

	await page.locator("#searchBox").fill("zebra");

	await expect(page.locator("#searchX")).toHaveClass(/svg-plainx/);
});

test("the GIF search runs on text that arrives without a key", async ({page, mockInstance}) => {
	void mockInstance; // mount the mock's routes; the handle stays unread
	const searches: string[] = [];
	const klipyRequests: {url: string; auth: string | null}[] = [];
	await page.route("**/_spacebar/api/v1/integrations/gif", (route) =>
		route.fulfill({json: {providers: {klipy: {available: true}}}}),
	);
	await page.route("**/_spacebar/api/v1/integrations/gif/klipy", (route) =>
		route.fulfill({json: {api_key: "e2e-klipy-key"}}),
	);
	await page.route("https://api.klipy.com/api/v1/**", (route) => {
		const req = route.request();
		const url = new URL(req.url());
		klipyRequests.push({url: url.href, auth: req.headers()["authorization"] ?? null});
		if (url.pathname.endsWith("/gifs/search")) {
			searches.push(url.searchParams.get("q") ?? "");
			return route.fulfill({json: {result: true, data: {data: []}}});
		}
		if (url.pathname.endsWith("/gifs/categories")) {
			return route.fulfill({json: {result: true, data: {categories: []}}});
		}
		return route.fulfill({json: {result: true, data: {data: []}}});
	});
	await openMockChannel(page);
	await page.locator("#gifTB").click();

	const bar = page.locator(".searchGifBar");
	await expect(bar).toHaveAttribute("placeholder", "Search KLIPY");
	await bar.fill("zebra");

	await expect.poll(() => searches).toContain("zebra");
	for (const req of klipyRequests) {
		const parsed = new URL(req.url);
		expect(parsed.searchParams.has("customer_id")).toBe(false);
		expect(parsed.pathname).not.toContain("/share");
		expect(req.auth).toBeNull();
	}
});
