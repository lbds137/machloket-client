import {afterEach, expect, it, vi} from "vitest";
import {captureRequests} from "./test/setup";

// The app's modules import each other in cycles that evaluate correctly only in the entry's
// order (index.ts imports localuser first).
await import("./localuser");
const {Captcha, Dialog} = await import("./settings");
const {I18n} = await import("./i18n");
await I18n.done;

const API = "http://captcha.test/api/v9";

afterEach(() => {
	document.body.replaceChildren();
	Captcha.hcaptcha = undefined;
});

/** The loaded hCaptcha widget (its script never runs here): the answer lands in children[1]'s
 * second child, as the real widget's does. */
function fakeWidget() {
	const widget = document.createElement("div");
	const frame = document.createElement("div");
	frame.append(document.createElement("iframe"), document.createElement("textarea"));
	widget.append(document.createElement("span"), frame);
	return widget;
}

const settled = (p: Promise<unknown>, ms = 400) =>
	Promise.race([p.then(() => "settled"), new Promise((r) => setTimeout(() => r("pending"), ms))]);

it("dismissing the captcha ends the submit, and nothing is sent again", async () => {
	const sent = captureRequests(API + "/auth/register", () =>
		Response.json({captcha_sitekey: "site", captcha_service: "hcaptcha"}, {status: 400}),
	);
	Captcha.hcaptcha = fakeWidget();
	const dialog = new Dialog("");
	const form = dialog.options.addForm("", () => {}, {
		fetchURL: API + "/auth/register",
		method: "POST",
	});
	dialog.show();

	const submitting = form.submit();
	await expect.poll(() => document.querySelectorAll(".background").length).toBe(2);
	const captchaDialog = document.querySelectorAll<HTMLElement>(".background")[1];
	captchaDialog.dispatchEvent(new KeyboardEvent("keydown", {key: "Escape"}));

	expect(await settled(submitting)).toBe("settled");
	expect(sent).toHaveLength(1);
});

it("re-submitting a form whose dialog captcha is open closes that dialog and does not re-send the first submit", async () => {
	let calls = 0;
	const sent = captureRequests(API + "/auth/register", () => {
		calls++;
		return calls === 1
			? Response.json({captcha_sitekey: "site", captcha_service: "hcaptcha"}, {status: 400})
			: Response.json({message: "nope"}, {status: 400});
	});
	Captcha.hcaptcha = fakeWidget();
	const dialog = new Dialog("");
	const form = dialog.options.addForm("", () => {}, {
		fetchURL: API + "/auth/register",
		method: "POST",
	});
	dialog.show();

	const first = form.submit();
	await expect.poll(() => document.querySelectorAll(".background").length).toBe(2);
	const captchaDialog = document.querySelectorAll<HTMLElement>(".background")[1];

	await form.submit();
	expect(await settled(first)).toBe("settled");
	await expect.poll(() => captchaDialog.isConnected).toBe(false);
	expect(sent).toHaveLength(2);
});

it("static Captcha.makeCaptcha detaches its abort listener from cancelled once dismissed", async () => {
	Captcha.hcaptcha = fakeWidget();
	const ac = new AbortController();
	const addSpy = vi.spyOn(ac.signal, "addEventListener");
	const removeSpy = vi.spyOn(ac.signal, "removeEventListener");

	const pending = Captcha.makeCaptcha(
		{captcha_sitekey: "site", captcha_service: "hcaptcha"},
		ac.signal,
	);
	await expect.poll(() => document.querySelectorAll(".background").length).toBe(1);
	const captchaDialog = document.querySelector<HTMLElement>(".background")!;
	captchaDialog.dispatchEvent(new KeyboardEvent("keydown", {key: "Escape"}));

	expect(await pending).toBeUndefined();
	const abortAdd = addSpy.mock.calls.find(([type]) => type === "abort");
	expect(abortAdd).toBeDefined();
	expect(removeSpy).toHaveBeenCalledWith("abort", abortAdd![1]);
});
