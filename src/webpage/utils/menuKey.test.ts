import {afterEach, beforeEach, expect, it, vi} from "vitest";
import {fromMenuKey} from "./menuKey";

let target: HTMLButtonElement;
let other: HTMLButtonElement;

beforeEach(() => {
	vi.useFakeTimers();
	target = document.createElement("button");
	target.textContent = "Target";
	target.style.cssText = "position:fixed;left:40px;top:60px;width:80px;height:30px;";
	other = document.createElement("button");
	other.textContent = "Other";
	document.body.append(target, other);
	target.focus();
});

afterEach(() => {
	window.dispatchEvent(new Event("blur"));
	vi.useRealTimers();
	target.remove();
	other.remove();
});

const key = (el: EventTarget, type: "keydown" | "keyup", init: KeyboardEventInit) =>
	el.dispatchEvent(new KeyboardEvent(type, {bubbles: true, cancelable: true, ...init}));

it("synthesizes a centered contextmenu event on ContextMenu keydown+keyup when the browser emits none", () => {
	const seen: {button: number; clientX: number; clientY: number; byKey: boolean}[] = [];
	target.addEventListener("contextmenu", (event) => {
		event.preventDefault();
		seen.push({
			button: event.button,
			clientX: event.clientX,
			clientY: event.clientY,
			byKey: fromMenuKey(),
		});
	});

	key(target, "keydown", {key: "ContextMenu"});
	key(target, "keyup", {key: "ContextMenu"});
	vi.advanceTimersByTime(50);

	const rect = target.getBoundingClientRect();
	expect(seen).toEqual([
		{
			button: -1,
			clientX: Math.round(rect.left + rect.width / 2),
			clientY: Math.round(rect.top + rect.height / 2),
			byKey: true,
		},
	]);
});

it("synthesizes contextmenu for Shift+F10 even when Shift is released before F10 or repeats", () => {
	let count = 0;
	let byKey = false;
	target.addEventListener("contextmenu", (event) => {
		event.preventDefault();
		count += 1;
		byKey = fromMenuKey();
	});

	key(target, "keydown", {key: "Shift", shiftKey: true});
	key(target, "keydown", {key: "F10", shiftKey: true});
	key(target, "keydown", {key: "Shift", shiftKey: true, repeat: true});
	key(target, "keyup", {key: "Shift", shiftKey: false});
	key(target, "keyup", {key: "F10", shiftKey: false});
	vi.advanceTimersByTime(50);

	expect(count).toBe(1);
	expect(byKey).toBe(true);
});

it("does not double-fire when native contextmenu arrives before or shortly after keyup", () => {
	let count = 0;
	let byKey = false;
	target.addEventListener("contextmenu", (event) => {
		event.preventDefault();
		count += 1;
		byKey = fromMenuKey();
	});

	// Native event before keyup (Linux Chromium)
	key(target, "keydown", {key: "ContextMenu"});
	target.dispatchEvent(
		new MouseEvent("contextmenu", {bubbles: true, cancelable: true, button: -1}),
	);
	key(target, "keyup", {key: "ContextMenu"});
	vi.advanceTimersByTime(50);
	expect(count).toBe(1);
	expect(byKey).toBe(true);

	// Native event arriving in a later task after keyup, before fallback (Windows WM_CONTEXTMENU)
	key(target, "keydown", {key: "ContextMenu"});
	key(target, "keyup", {key: "ContextMenu"});
	vi.advanceTimersByTime(10);
	target.dispatchEvent(
		new MouseEvent("contextmenu", {bubbles: true, cancelable: true, button: -1}),
	);
	vi.advanceTimersByTime(50);
	expect(count).toBe(2);
	expect(byKey).toBe(true);
});

it("suppresses a late native contextmenu arriving after synthesis, without blocking a pointer click", () => {
	let count = 0;
	target.addEventListener("contextmenu", (event) => {
		event.preventDefault();
		count += 1;
	});

	key(target, "keydown", {key: "ContextMenu"});
	key(target, "keyup", {key: "ContextMenu"});
	vi.advanceTimersByTime(50);
	expect(count).toBe(1);

	// Late native contextmenu from the same press is suppressed.
	const late = new MouseEvent("contextmenu", {bubbles: true, cancelable: true, button: -1});
	target.dispatchEvent(late);
	expect(late.defaultPrevented).toBe(true);
	expect(count).toBe(1);

	// A genuine right-click (preceded by pointerdown) still opens normally.
	target.dispatchEvent(new PointerEvent("pointerdown", {bubbles: true, button: 2}));
	target.dispatchEvent(new MouseEvent("contextmenu", {bubbles: true, cancelable: true, button: 2}));
	expect(count).toBe(2);
});

it("cancels synthesis on defaultPrevented, pointerdown, or focus move", () => {
	let count = 0;
	target.addEventListener("contextmenu", (event) => {
		event.preventDefault();
		count += 1;
	});

	// 1. defaultPrevented on keydown
	const preventOnce = (event: KeyboardEvent) => event.preventDefault();
	target.addEventListener("keydown", preventOnce, {once: true});
	key(target, "keydown", {key: "ContextMenu"});
	key(target, "keyup", {key: "ContextMenu"});
	vi.advanceTimersByTime(50);
	expect(count).toBe(0);

	// 2. pointerdown before keyup
	key(target, "keydown", {key: "ContextMenu"});
	target.dispatchEvent(new PointerEvent("pointerdown", {bubbles: true}));
	key(target, "keyup", {key: "ContextMenu"});
	vi.advanceTimersByTime(50);
	expect(count).toBe(0);

	// 3. focus moves away before the fallback fires
	key(target, "keydown", {key: "ContextMenu"});
	key(target, "keyup", {key: "ContextMenu"});
	other.focus();
	vi.advanceTimersByTime(50);
	expect(count).toBe(0);
});
