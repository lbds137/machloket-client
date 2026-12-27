import {afterEach, expect, it} from "vitest";

await import("./localuser");
const {saveCaretPosition} = await import("./markdown");

let box: HTMLDivElement | undefined;

afterEach(() => {
	box?.remove();
	box = undefined;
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
