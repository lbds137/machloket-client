import {expect} from "@playwright/test";
import {DESKTOP, openMockChannel, authedTest as test} from "./fixtures";

test("prefers-reduced-motion: reduce neutralises --interactive-press-scale and hover transforms", async ({
	page,
	mockInstance,
}) => {
	await page.emulateMedia({reducedMotion: "no-preference"});
	await openMockChannel(page);
	expect(mockInstance.capturedRequests.length).toBeGreaterThan(0);

	// Mount a real .reaction and .emojiSelect probe with transitions disabled so settled
	// computed transforms read immediately on hover.
	await page.evaluate(() => {
		const host = document.createElement("div");
		host.id = "t220-motion-probe";
		host.style.cssText = "position:fixed;top:8px;left:8px;z-index:99999;display:flex;gap:8px;";
		const chip = document.createElement("button");
		chip.id = "t220-reaction-probe";
		chip.className = "reaction";
		chip.style.transition = "none";
		chip.textContent = "👍 1";
		const emoji = document.createElement("div");
		emoji.id = "t220-emoji-probe";
		emoji.className = "emojiSelect";
		emoji.style.transition = "none";
		emoji.textContent = "😀";
		host.append(chip, emoji);
		document.body.append(host);
	});

	const readState = async (selector: string) =>
		page.evaluate((sel) => {
			const scale = getComputedStyle(document.body)
				.getPropertyValue("--interactive-press-scale")
				.trim();
			const transform = getComputedStyle(document.querySelector(sel)!).transform;
			return {scale: Number(scale), transform};
		}, selector);

	// Positive control under no-preference: hover scale and press-scale token are active.
	await page.locator("#t220-reaction-probe").hover();
	const normalReaction = await readState("#t220-reaction-probe");
	expect(normalReaction.scale).toBeCloseTo(0.95);
	expect(normalReaction.transform).not.toBe("none");

	await page.locator("#t220-emoji-probe").hover();
	const normalEmoji = await readState("#t220-emoji-probe");
	expect(normalEmoji.transform).not.toBe("none");

	// Under reduced motion: press-scale becomes 1 and hover transforms drop to none.
	await page.emulateMedia({reducedMotion: "reduce"});
	const reducedEmoji = await readState("#t220-emoji-probe");
	expect(reducedEmoji.scale).toBe(1);
	expect(reducedEmoji.transform).toBe("none");

	await page.locator("#t220-reaction-probe").hover();
	const reducedReaction = await readState("#t220-reaction-probe");
	expect(reducedReaction.scale).toBe(1);
	expect(reducedReaction.transform).toBe("none");

	await page.evaluate(() => document.getElementById("t220-motion-probe")?.remove());
});

test.describe("desktop keyboard activation", () => {
	// Desktop viewport so .contextmenu and pickers render as anchored popups rather than
	// full-width phone bottom sheets.
	test.use(DESKTOP);

	test("composer icon buttons open their menus/pickers via keyboard Enter without misplacing #upload", async ({
		page,
		mockInstance,
	}) => {
		await page.route("**/gifs/**", (route) => route.fulfill({json: {categories: [], gifs: []}}));
		await openMockChannel(page);
		expect(mockInstance.capturedRequests.length).toBeGreaterThan(0);

		// #upload opens .contextmenu anchored near #upload (not viewport top-right corner).
		const uploadBtn = page.locator("#upload");
		const uploadBox = await uploadBtn.boundingBox();
		expect(uploadBox).toBeTruthy();
		await uploadBtn.focus();
		await page.keyboard.press("Enter");
		const uploadMenu = page.locator(".contextmenu");
		await expect(uploadMenu).toBeVisible();
		const menuBox = await uploadMenu.boundingBox();
		expect(menuBox).toBeTruthy();
		expect(Math.abs(menuBox!.x - uploadBox!.x)).toBeLessThan(80);
		expect(menuBox!.y + menuBox!.height).toBeLessThanOrEqual(uploadBox!.y + 20);
		await page.locator("#typebox").click();
		await expect(uploadMenu).toBeHidden();

		// #gifTB opens .gifmenu via Enter.
		await page.locator("#gifTB").focus();
		await page.keyboard.press("Enter");
		await expect(page.locator(".gifmenu")).toBeVisible();
		await page.locator("#typebox").click();
		await expect(page.locator(".gifmenu")).toBeHidden();

		// #stickerTB opens .stickerPicker via Enter.
		await page.locator("#stickerTB").focus();
		await page.keyboard.press("Enter");
		await expect(page.locator(".stickerPicker")).toBeVisible();
		await page.locator("#typebox").click();
		await expect(page.locator(".stickerPicker")).toBeHidden();

		// #emojiTB opens .emojiPicker via Enter.
		await page.locator("#emojiTB").focus();
		await page.keyboard.press("Enter");
		await expect(page.locator(".emojiPicker")).toBeVisible();
	});
});
