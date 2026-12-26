import {expect, type CDPSession, type Page} from "@playwright/test";
import {DESKTOP, openMockChannel, authedTest as test} from "./fixtures";

// Typing Japanese or Chinese: Enter takes the word being composed and Escape drops it, and neither
// is meant for the page. The browser ends the composition before the key comes up, so the keyup
// looks like any other. There is no input method here: the events are sent in the order Chrome
// gives them, over CDP.

test.use(DESKTOP);
test.skip(
	({browserName}) => browserName !== "chromium",
	"requires Chromium CDP IME composition events",
);

const KEY_CODES = {Enter: 13, Escape: 27};
type EndKey = keyof typeof KEY_CODES;

let cdp: CDPSession;
let sent: string[];
test.beforeEach(async ({page, mockInstance}) => {
	void mockInstance;
	sent = [];
	page.on("request", (request) => {
		if (["POST", "PATCH"].includes(request.method()) && /\/messages/.test(request.url())) {
			sent.push(request.postDataJSON().content);
		}
	});
	await openMockChannel(page);
	cdp = await page.context().newCDPSession(page);
});

const composing = (code: string) =>
	cdp.send("Input.dispatchKeyEvent", {
		type: "rawKeyDown",
		key: "Process",
		code,
		windowsVirtualKeyCode: 229,
	});
const release = (key: EndKey) =>
	cdp.send("Input.dispatchKeyEvent", {
		type: "keyUp",
		key,
		code: key,
		windowsVirtualKeyCode: KEY_CODES[key],
	});

/** Composes a word at the caret and ends it with `key`, which stays down. */
async function compose(key: EndKey) {
	await composing("KeyN");
	await cdp.send("Input.imeSetComposition", {text: "にほん", selectionStart: 3, selectionEnd: 3});
	await composing(key);
	if (key === "Enter") await cdp.send("Input.insertText", {text: "日本"});
	else await cdp.send("Input.imeSetComposition", {text: "", selectionStart: 0, selectionEnd: 0});
}

async function openEdit(page: Page) {
	const message = page.locator(".messagediv", {hasText: "Welcome to the mock guild!"});
	await message.hover();
	await message.locator(".messageButtons .svg-edit").click();
	const box = page.locator(".messageEditContainer .editMessage");
	await expect(box).toBeFocused();
	return box;
}

test("the Enter that takes a composed word doesn't send the message; the next one does", async ({
	page,
}) => {
	const box = page.locator("#typebox");
	await box.click();
	await compose("Enter");
	await release("Enter");
	await expect(box).toHaveText("日本");

	await page.keyboard.type("!");
	await expect(box).toHaveText("日本!");
	await page.keyboard.press("Enter");
	await expect(box).toHaveText("");
	// The box empties before the request goes out.
	await expect.poll(() => sent).toEqual(["日本!"]);
});

test("an Enter the browser repeats for the page after the composition sends", async ({page}) => {
	const box = page.locator("#typebox");
	await box.click();
	await compose("Enter");
	await page.keyboard.press("Enter");
	await expect(box).toHaveText("");
	// The box empties before the request goes out.
	await expect.poll(() => sent).toEqual(["日本"]);
});

test("composing in a message being edited neither saves nor drops the edit", async ({page}) => {
	const box = await openEdit(page);
	await compose("Escape");
	await release("Escape");
	await expect(box).toBeFocused();
	await compose("Enter");
	await release("Enter");
	await expect(box).toBeFocused();
	await expect(box).toContainText("日本");

	await page.keyboard.press("Escape");
	await expect(box).toHaveCount(0);
	expect(sent).toEqual([]);
});

test("the Escape that drops a composed word leaves the settings page open", async ({page}) => {
	await page.locator("#settings").click();
	const settings = page.locator(".background");
	await expect(settings).toBeVisible();
	// The rule is for any field on the page: which settings page has one isn't the point.
	await settings.evaluate((dialog) => {
		const box = document.createElement("textarea");
		dialog.append(box);
		box.focus();
	});
	await compose("Escape");
	await release("Escape");
	await page.locator(".background textarea").last().press("x");
	await expect(settings).not.toHaveClass(/bgRemove/);

	await page.keyboard.press("Escape");
	await expect(settings).toHaveCount(0);
});
