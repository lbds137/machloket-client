let menuKeyLast = false;
let pendingTarget: HTMLElement | undefined;
let pendingKey: string | undefined;
let fallbackTimer: ReturnType<typeof setTimeout> | undefined;

const isMenuKey = (event: KeyboardEvent) =>
	!event.ctrlKey &&
	!event.altKey &&
	!event.metaKey &&
	(event.key === "ContextMenu" || (event.key === "F10" && event.shiftKey));

function clearPending() {
	pendingTarget = undefined;
	pendingKey = undefined;
	if (fallbackTimer !== undefined) {
		clearTimeout(fallbackTimer);
		fallbackTimer = undefined;
	}
}

window.addEventListener(
	"keydown",
	(event) => {
		if (isMenuKey(event)) {
			menuKeyLast = true;
			if (!event.repeat) clearPending();
		} else if (event.key === "Shift") {
			if (!pendingTarget && fallbackTimer === undefined) menuKeyLast = false;
		} else {
			menuKeyLast = false;
			clearPending();
		}
	},
	true,
);

// WebKit (Safari and WebKitGTK) never dispatches `contextmenu` for ContextMenu / Shift+F10.
// Record the target after bubble handlers run (so `defaultPrevented` is respected), cancel if
// the browser dispatches `contextmenu` natively, and synthesize on keyup otherwise.
window.addEventListener("keydown", (event) => {
	if (event.defaultPrevented || event.repeat || !isMenuKey(event)) return;
	const target =
		event.target instanceof HTMLElement
			? event.target
			: document.activeElement instanceof HTMLElement
				? document.activeElement
				: undefined;
	if (!target) return;
	pendingTarget = target;
	pendingKey = event.key;
});

window.addEventListener(
	"contextmenu",
	() => {
		clearPending();
	},
	true,
);

window.addEventListener("keyup", (event) => {
	if (!pendingTarget || event.key !== pendingKey) return;
	if (event.defaultPrevented) {
		clearPending();
		return;
	}
	const target = pendingTarget;
	clearPending();
	fallbackTimer = setTimeout(() => {
		fallbackTimer = undefined;
		if (!menuKeyLast || !target.isConnected) return;
		const active = document.activeElement;
		if (!active || (active !== target && !target.contains(active))) return;
		const rect = target.getBoundingClientRect();
		target.dispatchEvent(
			new PointerEvent("contextmenu", {
				bubbles: true,
				cancelable: true,
				button: -1,
				clientX: Math.round(rect.left + rect.width / 2),
				clientY: Math.round(rect.top + rect.height / 2),
			}),
		);
	}, 0);
});

window.addEventListener(
	"pointerdown",
	() => {
		menuKeyLast = false;
		clearPending();
	},
	true,
);

window.addEventListener("blur", clearPending);

/** Whether the contextmenu event being handled came from the menu key or Shift+F10. The press before it
 * tells: in Chromium a long touch gives the event the same button (-1) as the key. */
export const fromMenuKey = () => menuKeyLast;
