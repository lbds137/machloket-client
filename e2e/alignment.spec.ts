import {expect, type Locator, type Page} from "@playwright/test";
import {DESKTOP, MOCK_CHANNEL, authedTest as test, openMockChannel} from "./fixtures";

// Things on one line sit on one line: measured on the page, since a screenshot baseline also
// pins whatever was crooked when it was taken.

const PHONE = {width: 412, height: 860};
const TABLET = {width: 800, height: 800};

/** Where the element is once whatever was sliding it has stopped. */
async function box(target: Locator) {
	let last = "";
	await expect
		.poll(async () => {
			const before = last;
			last = JSON.stringify(await target.boundingBox());
			return last === before;
		})
		.toBe(true);
	const {x, y, width, height} = (await target.boundingBox())!;
	return {x, y, width, height, midX: x + width / 2, midY: y + height / 2};
}

/** Where the element's first line of text stands. */
const baseline = (target: Locator) =>
	target.evaluate((el) => {
		const mark = document.createElement("span");
		mark.style.display = "inline-block";
		el.prepend(mark);
		const {bottom} = mark.getBoundingClientRect();
		mark.remove();
		return bottom;
	});

const textMiddle = (target: Locator) =>
	target.evaluate((el) => {
		const range = document.createRange();
		range.selectNodeContents(document.createTreeWalker(el, NodeFilter.SHOW_TEXT).nextNode()!);
		const {top, bottom} = range.getBoundingClientRect();
		return (top + bottom) / 2;
	});

const near = (a: number, b: number) => expect(Math.abs(a - b)).toBeLessThanOrEqual(0.6);

// The fixture mounts the mock server for the page.
test.beforeEach(({mockInstance}) => void mockInstance);

async function open(page: Page, viewport: {width: number; height: number}) {
	await page.setViewportSize(viewport);
	await openMockChannel(page);
}

for (const [name, viewport] of [
	["phone", PHONE],
	["wide", DESKTOP.viewport],
] as const) {
	test(`${name}: the channel's topic stands on the line of its name`, async ({page}) => {
		await open(page, viewport);
		near(
			await baseline(page.locator("#channelTopic")),
			await baseline(page.locator("#channelname")),
		);
	});
}

for (const [name, viewport] of [
	["phone", PHONE],
	["tablet", TABLET],
	["wide", DESKTOP.viewport],
] as const) {
	test(`${name}: a search is written in the middle of its box`, async ({page}) => {
		await open(page, viewport);
		await page.locator(name === "wide" ? "#searchBox" : "#searchX").click();
		await page.keyboard.type("query");
		const search = page.locator("#searchBox");
		await expect(search).toHaveText("query");
		near(await textMiddle(search), (await box(search)).midY);
	});
}

test("the back arrow is as big as the header's icons and stays put when search opens", async ({
	page,
}) => {
	await open(page, PHONE);
	const icon = await box(page.locator("#pinnedM"));
	const arrow = await box(page.locator("#maintoggleicon .svgicon"));
	near(arrow.width, icon.width);
	near(arrow.midY, icon.midY);
	await page.locator("#searchX").click();
	const back = await box(page.locator(".searchBack .svgicon"));
	near(back.width, arrow.width);
	near(back.midX, arrow.midX);
	near(back.midY, arrow.midY);
	near((await box(page.locator("#searchBox"))).midY, back.midY);
});

test("the back arrow's focus ring stays on the screen", async ({page}) => {
	await open(page, PHONE);
	const ring = async (target: Locator) => {
		await box(target);
		return target.evaluate((el) => {
			const {outlineOffset, outlineStyle, outlineWidth} = getComputedStyle(el);
			if (!el.matches(":focus-visible") || outlineStyle === "none") return NaN;
			return el.getBoundingClientRect().left - parseFloat(outlineOffset) - parseFloat(outlineWidth);
		});
	};
	await page.keyboard.press("Tab");
	await page.locator("#maintoggleicon").focus();
	expect(await ring(page.locator("#maintoggleicon"))).toBeGreaterThanOrEqual(0);
	await page.locator("#searchX").focus();
	await page.keyboard.press("Enter");
	await page.locator(".searchBack").focus();
	expect(await ring(page.locator(".searchBack"))).toBeGreaterThanOrEqual(0);
});

test("the settings list starts where its search box does", async ({page}) => {
	await open(page, PHONE);
	await page.locator("#maintoggleicon").click();
	await page.locator("#settings").click();
	const search = await box(page.locator(".settingsSearch"));
	const section = await box(page.locator(".sectionHeader").first());
	near(section.x, search.x);
	near(section.x + section.width, search.x + search.width);
});

test.describe("beside the channel's name", () => {
	const topical = {...MOCK_CHANNEL, id: "1200000000000000299", name: "topical", topic: "😀"};
	test.use({mockInstanceOptions: {extraChannels: [topical]}});

	test("a topic that is one emoji leaves the name where it was", async ({page}) => {
		await open(page, DESKTOP.viewport);
		const name = page.locator("#channelname");
		const before = await box(name);
		await page.locator("#channels .channelbutton", {hasText: "topical"}).click();
		await expect(name).toContainText("topical");
		near((await box(name)).midY, before.midY);
	});

	test("the friends tabs are level with the title", async ({page}) => {
		await open(page, DESKTOP.viewport);
		const before = await box(page.locator("#channelname"));
		await page.goto("/channels/@me");
		const tab = page.locator("#channelTopic button").first();
		await expect(tab).toBeVisible();
		near((await box(page.locator("#channelname"))).midY, before.midY);
		near((await box(tab)).midY, before.midY);
	});
});
