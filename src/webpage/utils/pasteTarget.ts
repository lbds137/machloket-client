/** Fields that take a paste themselves. A chip (contenteditable="false") inside one isn't its own. */
const FIELDS = 'input, textarea, [contenteditable]:not([contenteditable="false"])';
/** The full-page layer of a dialog, settings or a picture viewer, unless it is closing. */
const OPEN_LAYER = ".background:not(.removeElm, .bgRemove)";

/** Whether a paste at `target` is meant for the message box: its caret is in there, or in no
 * field at all. Never with something open over the chat: the caret can stay behind it. */
export function pasteIsForComposer(target: EventTarget | null, composer: HTMLElement): boolean {
	if (document.querySelector(OPEN_LAYER)) return false;
	const element = target instanceof Element ? target : (target as Node | null)?.parentElement;
	const field = element?.closest(FIELDS);
	return !field || field === composer;
}
