import {afterEach, beforeEach, expect, it} from "vitest";
import {fromMenuKey} from "./menuKey";

let target: HTMLButtonElement;
let other: HTMLButtonElement;

beforeEach(() => {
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
	target.remove();
	other.remove();
});

const flushTask = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

const key = (el: EventTarget, type: "keydown" | "keyup", init: KeyboardEventInit) =>
	el.dispatchEvent(new KeyboardEvent(type, {bubbles: true, cancelable: true, ...init}));

it("synthesizes a centered contextmenu event on ContextMenu keydown+keyup when the browser emits none", async () => {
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
	await flushTask();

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

it("synthesizes contextmenu for Shift+F10 even when Shift is released before F10 or repeats", async () => {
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
	await flushTask();

	expect(count).toBe(1);
	expect(byKey).toBe(true);
});

it("does not double-fire when the browser dispatches contextmenu natively", async () => {
	let count = 0;
	let byKey = false;
	target.addEventListener("contextmenu", (event) => {
		event.preventDefault();
		count += 1;
		byKey = fromMenuKey();
	});

	key(target, "keydown", {key: "ContextMenu"});
	target.dispatchEvent(
		new MouseEvent("contextmenu", {bubbles: true, cancelable: true, button: -1}),
	);
	key(target, "keyup", {key: "ContextMenu"});
	await flushTask();

	expect(count).toBe(1);
	expect(byKey).toBe(true);
});

it("cancels synthesis on defaultPrevented, pointerdown, or focus move", async () => {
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
	await flushTask();
	expect(count).toBe(0);

	// 2. pointerdown before keyup
	key(target, "keydown", {key: "ContextMenu"});
	target.dispatchEvent(new PointerEvent("pointerdown", {bubbles: true}));
	key(target, "keyup", {key: "ContextMenu"});
	await flushTask();
	expect(count).toBe(0);

	// 3. focus moves away before the fallback fires
	key(target, "keydown", {key: "ContextMenu"});
	key(target, "keyup", {key: "ContextMenu"});
	other.focus();
	await flushTask();
	expect(count).toBe(0);
});
