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

/** Whether the chat is what the page shows: always, outside the phone layout. */
export function chatInFront() {
	const toggle = document.getElementById("maintoggle") as HTMLInputElement | null;
	return !inPhoneLayout() || !toggle || toggle.checked;
}

/** Shows the chat of a channel being opened, once that channel has the focus: any sooner, and the
 * channel being left would count as read. Not if the open ended up somewhere else. */
export async function showChatOnOpen(
	localuser: {channelfocus?: {id: string}},
	channelId: string,
	opened: Promise<void>,
) {
	const isOpen = () => localuser.channelfocus?.id === channelId;
	// Usually it has it already, and its messages are still on their way.
	if (isOpen()) showChat();
	else {
		await opened;
		if (isOpen()) showChat();
	}
	await opened;
}
