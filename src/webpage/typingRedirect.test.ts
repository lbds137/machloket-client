import {afterEach, describe, expect, it} from "vitest";
import {shouldRedirectTypingToComposer} from "./utils/inputTarget";

await import("./localuser");
const {saveCaretPosition} = await import("./markdown");

let box: HTMLDivElement | undefined;
let channelw: HTMLDivElement | undefined;

afterEach(() => {
	box?.remove();
	box = undefined;
	channelw?.remove();
	channelw = undefined;
});

function makeBox(text: string): HTMLDivElement {
	box = document.createElement("div");
	box.contentEditable = "true";
	if (text) box.textContent = text;
	document.body.append(box);
	window.getSelection()?.removeAllRanges();
	return box;
}

it("places caret at the end of a non-empty box when selection has no ranges and offset is Infinity", () => {
	const el = makeBox("hello");
	expect(window.getSelection()?.rangeCount).toBe(0);

	const restore = saveCaretPosition(el, Infinity);
	expect(restore).toBeTypeOf("function");
	restore!();

	const sel = window.getSelection()!;
	expect(sel.rangeCount).toBe(1);
	expect(el.contains(sel.anchorNode)).toBe(true);
	expect(sel.anchorOffset).toBe(5);
});

it("places caret inside an empty box when selection has no ranges and offset is Infinity", () => {
	const el = makeBox("");
	expect(window.getSelection()?.rangeCount).toBe(0);

	const restore = saveCaretPosition(el, Infinity);
	expect(restore).toBeTypeOf("function");
	restore!();

	const sel = window.getSelection()!;
	expect(sel.rangeCount).toBe(1);
	expect(el.contains(sel.anchorNode)).toBe(true);
	expect(el.textContent).toBe("");
});

it("restores a computedLength when selection has no ranges", () => {
	const el = makeBox("hello");
	const restore = saveCaretPosition(el, 0, undefined, 2);
	expect(restore).toBeTypeOf("function");
	restore!();

	const sel = window.getSelection()!;
	expect(sel.rangeCount).toBe(1);
	expect(el.contains(sel.anchorNode)).toBe(true);
	expect(sel.anchorOffset).toBe(2);
});

it("still returns undefined when selection has no ranges and neither Infinity nor computedLength is set", () => {
	const el = makeBox("hello");
	expect(saveCaretPosition(el, 0)).toBeUndefined();
});

describe("shouldRedirectTypingToComposer", () => {
	function check(
		target: HTMLElement,
		init: KeyboardEventInit,
		opts: {composerInUse?: boolean; preventDefault?: boolean} = {},
	): boolean {
		let result = false;
		const onKeydown = (event: KeyboardEvent) => {
			if (opts.preventDefault) event.preventDefault();
			result = shouldRedirectTypingToComposer(event, channelw!, opts.composerInUse ?? true);
		};
		channelw!.addEventListener("keydown", onKeydown, {once: true});
		target.dispatchEvent(new KeyboardEvent("keydown", {bubbles: true, cancelable: true, ...init}));
		return result;
	}

	function setupChannelw() {
		channelw = document.createElement("div");
		const button = document.createElement("button");
		const input = document.createElement("input");
		const select = document.createElement("select");
		const editable = document.createElement("div");
		editable.contentEditable = "true";
		channelw.append(button, input, select, editable);
		document.body.append(channelw);
		return {button, input, select, editable};
	}

	it("redirects single printable characters (including astral emoji) from non-input chat targets", () => {
		const {button} = setupChannelw();
		expect(check(button, {key: "h"})).toBe(true);
		expect(check(button, {key: "😀"})).toBe(true);
		expect(check(channelw!, {key: " "})).toBe(true);
	});

	it("ignores modifiers, composition, defaultPrevented, named keys, and inactive composers", () => {
		const {button} = setupChannelw();
		expect(check(button, {key: "a", ctrlKey: true})).toBe(false);
		expect(check(button, {key: "a", altKey: true})).toBe(false);
		expect(check(button, {key: "a", metaKey: true})).toBe(false);
		expect(check(button, {key: "a", isComposing: true})).toBe(false);
		expect(check(button, {key: "a"}, {preventDefault: true})).toBe(false);
		expect(check(button, {key: "Enter"})).toBe(false);
		expect(check(button, {key: "Escape"})).toBe(false);
		expect(check(button, {key: "a"}, {composerInUse: false})).toBe(false);
	});

	it("leaves form fields, selects, contenteditable elements, and Space on child controls alone", () => {
		const {button, input, select, editable} = setupChannelw();
		expect(check(input, {key: "a"})).toBe(false);
		expect(check(select, {key: "a"})).toBe(false);
		expect(check(editable, {key: "a"})).toBe(false);
		expect(check(button, {key: " "})).toBe(false);
	});
});
