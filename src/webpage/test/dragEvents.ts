/** Sends `target` a drag event whose pointer is `below` pixels under `row`'s top edge. As with a real
 * pointer, the browser itself works out `offsetY`, from the top of `target`. */
export function dragAt(
	type: "dragover" | "drop",
	row: HTMLElement,
	below: number,
	target: Element = row,
) {
	const clientY = row.getBoundingClientRect().top + below;
	target.dispatchEvent(new DragEvent(type, {bubbles: true, cancelable: true, clientY}));
}
