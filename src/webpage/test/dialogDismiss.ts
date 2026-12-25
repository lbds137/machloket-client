export const DIALOG_DISMISSERS: ReadonlyArray<[string, (bg: HTMLElement) => void]> = [
	[
		"Escape",
		(bg: HTMLElement) =>
			bg.dispatchEvent(
				new KeyboardEvent("keydown", {key: "Escape", bubbles: true, cancelable: true}),
			),
	],
	["a backdrop click", (bg: HTMLElement) => bg.click()],
];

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
