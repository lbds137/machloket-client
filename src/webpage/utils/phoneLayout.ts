/* The phone layout is style.css's `max-width: 600px` block: one view at a time, full screen. A touch
 * device isn't always in it (a tablet, a phone held sideways) and can enter or leave it at any time,
 * so code that belongs to that layout asks here, and `mobile` (utils.ts) says what the device is. */

export const phoneLayoutQuery = window.matchMedia("(max-width: 600px)");

export const inPhoneLayout = () => phoneLayoutQuery.matches;

export function onPhoneLayoutChange(changed: (phone: boolean) => void) {
	phoneLayoutQuery.addEventListener("change", () => changed(phoneLayoutQuery.matches));
}

/** Puts the chat in front of the channel list, which has the whole screen in the phone layout. */
export function showChat() {
	const toggle = document.getElementById("maintoggle") as HTMLInputElement | null;
	if (!toggle || toggle.checked) return;
	toggle.checked = true;
	// index.ts listens for this; a box checked by code doesn't send it.
	toggle.dispatchEvent(new Event("change"));
}
