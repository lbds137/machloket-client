export const DIALOG_DISMISSERS: ReadonlyArray<[string, (bg: HTMLElement) => void]> = [
	[
		"Escape",
		// Dialog.show focuses bg and binds background.onkeydown; dispatch on activeElement when
		// inside bg so bubbling matches keyboard input, falling back to bg if focus moved outside.
		(bg: HTMLElement) => {
			const active = document.activeElement;
			(active && bg.contains(active) ? active : bg).dispatchEvent(
				new KeyboardEvent("keydown", {key: "Escape", bubbles: true, cancelable: true}),
			);
		},
	],
	["a backdrop click", (bg: HTMLElement) => bg.click()],
];

/** Shared settle-race helper: returns `promise`'s value if it settles within `ms`, else `"pending"`,
 * clearing its timeout in either case. */
export async function settledWithin<T>(promise: Promise<T>, ms = 100): Promise<T | "pending"> {
	let timer: ReturnType<typeof setTimeout> | undefined;
	try {
		return await Promise.race([
			promise,
			new Promise<"pending">((r) => {
				timer = setTimeout(() => r("pending"), ms);
			}),
		]);
	} finally {
		clearTimeout(timer);
	}
}
