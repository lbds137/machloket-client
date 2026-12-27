import {afterEach, beforeEach, expect, it, vi} from "vitest";
import {addInstance} from "./test/setup";

// The app's modules import each other in cycles that evaluate correctly only in the entry's
// order (index.ts imports localuser first).
await import("./localuser");
const {makeLogin} = await import("./login");
const {makeRegister} = await import("./register");
const {I18n} = await import("./i18n");
const {CLOSING, openLayers} = await import("./utils/layers");
const {resetHeldKeyForTests} = await import("./utils/heldKey");
await I18n.done;

const INSTANCE = "http://boot-login.test";

beforeEach(() => {
	localStorage.removeItem("instanceinfo");
	addInstance(INSTANCE, 0);
});

afterEach(() => {
	document.querySelectorAll(".background").forEach((el) => el.remove());
	resetHeldKeyForTests();
	vi.restoreAllMocks();
});

function pressEscape(target: HTMLElement) {
	target.dispatchEvent(new KeyboardEvent("keydown", {key: "Escape", bubbles: true}));
}

function isOpen(bg: HTMLElement) {
	return bg.isConnected && !bg.matches(CLOSING);
}

it("boot makeLogin(true, ..., handle) ignores Escape and backdrop clicks while keeping transparent backdrop", () => {
	void makeLogin(true, INSTANCE, () => {});
	const bg = openLayers().at(-1)!;
	expect(bg).toBeDefined();
	expect(bg.classList.contains("solidBackground")).toBe(false);
	expect(bg.classList.contains("aboveOverlay")).toBe(true);
	expect(bg.style.zIndex).toBe("");

	pressEscape(bg);
	expect(isOpen(bg)).toBe(true);
	const input = bg.querySelector<HTMLInputElement>("input")!;
	expect(input).not.toBeNull();
	pressEscape(input);
	expect(isOpen(bg)).toBe(true);
	bg.click();
	expect(isOpen(bg)).toBe(true);
});

it("switching between boot makeLogin and makeRegister stays non-dismissible with transparent backdrop", () => {
	void makeLogin(true, INSTANCE, () => {});
	const loginBg = openLayers().at(-1)!;
	const noAccount = [...loginBg.querySelectorAll("a")].find(
		(a) => a.textContent === I18n.htmlPages.noAccount(),
	);
	expect(noAccount).toBeDefined();

	noAccount!.click();
	expect(isOpen(loginBg)).toBe(false);

	const registerBg = openLayers().at(-1)!;
	expect(registerBg).toBeDefined();
	expect(registerBg).not.toBe(loginBg);
	expect(registerBg.classList.contains("solidBackground")).toBe(false);
	expect(registerBg.classList.contains("aboveOverlay")).toBe(true);
	expect(registerBg.style.zIndex).toBe("");

	pressEscape(registerBg);
	expect(isOpen(registerBg)).toBe(true);
	registerBg.click();
	expect(isOpen(registerBg)).toBe(true);

	const alreadyHave = [...registerBg.querySelectorAll("a")].find(
		(a) => a.textContent === I18n.htmlPages.alreadyHave(),
	);
	expect(alreadyHave).toBeDefined();
	alreadyHave!.click();
	expect(isOpen(registerBg)).toBe(false);

	const backToLoginBg = openLayers().at(-1)!;
	expect(backToLoginBg).toBeDefined();
	expect(backToLoginBg).not.toBe(registerBg);
	expect(backToLoginBg.classList.contains("solidBackground")).toBe(false);
	pressEscape(backToLoginBg);
	expect(isOpen(backToLoginBg)).toBe(true);
	backToLoginBg.click();
	expect(isOpen(backToLoginBg)).toBe(true);
});

it("home-page makeRegister(true, ...) without handle stays dismissible on Escape and backdrop click", () => {
	void makeRegister(true, INSTANCE);
	const regBg = openLayers().at(-1)!;
	expect(regBg).toBeDefined();
	expect(regBg.classList.contains("solidBackground")).toBe(false);

	pressEscape(regBg);
	expect(isOpen(regBg)).toBe(false);

	// Switching to login from home-page register (no handle) also remains dismissible by backdrop click.
	void makeRegister(true, INSTANCE);
	const regBg2 = openLayers().at(-1)!;
	const alreadyHave = [...regBg2.querySelectorAll("a")].find(
		(a) => a.textContent === I18n.htmlPages.alreadyHave(),
	);
	expect(alreadyHave).toBeDefined();
	alreadyHave!.click();
	expect(isOpen(regBg2)).toBe(false);

	const loginBg = openLayers().at(-1)!;
	expect(loginBg).toBeDefined();
	expect(loginBg).not.toBe(regBg2);
	expect(loginBg.classList.contains("solidBackground")).toBe(false);

	loginBg.click();
	expect(isOpen(loginBg)).toBe(false);
});

it("standalone makeLogin() keeps solidBackground and stays non-dismissible", () => {
	void makeLogin(false, INSTANCE);
	const bg = openLayers().at(-1)!;
	expect(bg).toBeDefined();
	expect(bg.classList.contains("solidBackground")).toBe(true);

	pressEscape(bg);
	expect(isOpen(bg)).toBe(true);
	bg.click();
	expect(isOpen(bg)).toBe(true);
});
