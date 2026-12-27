import {layerOpen} from "./layers.js";

/** Fields that take text themselves. A chip (contenteditable="false") inside one isn't its own. */
const FIELDS = 'input, textarea, [contenteditable]:not([contenteditable="false"])';

function elementOf(target: EventTarget | null): Element | null | undefined {
	return target instanceof Element ? target : (target as Node | null)?.parentElement;
}

/** The text field `target` is in, if any. */
export function fieldAt(target: EventTarget | null): Element | null | undefined {
	return elementOf(target)?.closest(FIELDS);
}

/** Whether a paste at `target` is meant for the message box: its caret is in there (including a
 * command option text input nested inside it, but not a command's file input), or in no field at
 * all. Never with something open over the chat: the caret can stay behind it. */
export function pasteIsForComposer(target: EventTarget | null, composer: HTMLElement): boolean {
	if (layerOpen()) return false;
	if (isFileField(target)) return false;
	const field = fieldAt(target);
	return !field || composer.contains(field);
}

/** Whether a drag carries files. */
export function carriesFiles(data: DataTransfer | null): data is DataTransfer {
	return !!data && (data.types.includes("Files") || data.types.includes("application/x-moz-file"));
}

/** Whether `target` is a file field that takes a dropped file without help: a disabled one doesn't. */
export function isFileField(target: EventTarget | null): boolean {
	return target instanceof Element && target.matches('input[type="file"]:enabled');
}

/** Whether a `keydown` inside `channelw` should move focus to the composer so the character
 * lands there. Modifiers, composition, named keys (including Enter), form fields/selects, and
 * Space on a focused descendant stay where they are. */
export function shouldRedirectTypingToComposer(
	event: KeyboardEvent,
	channelw: HTMLElement,
	composerInUse: boolean,
): boolean {
	if (event.defaultPrevented || event.ctrlKey || event.altKey || event.metaKey) return false;
	if (event.isComposing || [...event.key].length !== 1) return false;
	if (!composerInUse) return false;
	const target = event.target;
	if (!(target instanceof HTMLElement)) return false;
	// A select finds its options by typing; space presses what has focus, or scrolls it.
	if (fieldAt(target) || target.closest("select")) return false;
	if (target !== channelw && event.key === " ") return false;
	return true;
}
