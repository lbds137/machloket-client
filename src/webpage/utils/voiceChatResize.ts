import {trySetItem} from "./storage/trySetItem.js";

const WIDTH_KEY = "voiceChatWidth";
const KEY_STEP = 24;

/** The widest and narrowest the chat may be. The call keeps room for its row of buttons; where
 * the two can't both have their room, the call has 60%. The stylesheet's `.voiceChatSized` rules
 * hold the same limits, so a width saved in a larger window fits a smaller one. */
function chatLimits(rowWidth: number) {
	return {
		min: Math.min(240, rowWidth * 0.4),
		max: rowWidth - Math.min(320, rowWidth * 0.6),
	};
}

/**
 * Lets the edge between a call and its chat be moved, by dragging `handle` or with the arrow,
 * Home and End keys while it has focus. The chat's width is remembered. Visibility combines CSS
 * (`#voiceArea:empty + #voiceChatResize`) with `handle.hidden` mirrored from `#chatArea`'s inline
 * `display: none` (WebKit doesn't reliably re-evaluate `:has(+ #chatArea[style*=...])` on toggle).
 */
export function installVoiceChatResize(handle: HTMLElement, chatArea: HTMLElement, label: string) {
	const row = handle.parentElement!;

	const syncHidden = () => {
		handle.hidden = chatArea.style.display === "none";
	};
	syncHidden();
	new MutationObserver(syncHidden).observe(chatArea, {
		attributes: true,
		attributeFilter: ["style"],
	});

	const setWidth = (width: number) => {
		row.style.setProperty("--voice-chat-width", `${width}px`);
		row.classList.add("voiceChatSized");
	};
	const chatWidth = () => chatArea.getBoundingClientRect().width;
	const moveTo = (width: number) => {
		const {min, max} = chatLimits(row.clientWidth);
		setWidth(Math.round(Math.max(min, Math.min(max, width))));
	};
	const save = () => trySetItem(WIDTH_KEY, `${Math.round(chatWidth())}`);

	const stored = Number(localStorage.getItem(WIDTH_KEY));
	if (Number.isFinite(stored) && stored > 0) setWidth(stored);

	// A separator's value is the size of the part before it: the call's share of the row.
	handle.setAttribute("aria-label", label);
	const describe = () => {
		const total = row.clientWidth;
		if (!total) return;
		const callShare = (chat: number) => `${Math.round((1 - chat / total) * 100)}`;
		const {min, max} = chatLimits(total);
		handle.setAttribute("aria-valuemin", callShare(max));
		handle.setAttribute("aria-valuemax", callShare(min));
		handle.setAttribute("aria-valuenow", callShare(chatWidth()));
	};
	const sizes = new ResizeObserver(describe);
	sizes.observe(row);
	sizes.observe(chatArea);

	// The pointer rarely lands exactly on the edge: keeping the difference stops a jump.
	let drag: {pointer: number; offset: number; moved: boolean} | undefined;
	handle.addEventListener("pointerdown", (event) => {
		// A second finger doesn't take over the first one's drag.
		if (event.button !== 0 || drag) return;
		const offset = event.clientX - chatArea.getBoundingClientRect().left;
		drag = {pointer: event.pointerId, offset, moved: false};
		handle.setPointerCapture(event.pointerId);
	});
	handle.addEventListener("pointermove", (event) => {
		if (event.pointerId !== drag?.pointer) return;
		drag.moved = true;
		moveTo(row.getBoundingClientRect().right - (event.clientX - drag.offset));
	});
	// Comes after a release and a cancelled touch alike.
	handle.addEventListener("lostpointercapture", (event) => {
		if (event.pointerId !== drag?.pointer) return;
		// The call or its chat may have closed mid-drag: no handle on screen, no width to keep.
		if (drag.moved && handle.getClientRects().length) save();
		drag = undefined;
	});

	handle.addEventListener("keydown", (event) => {
		if (event.altKey || event.ctrlKey || event.metaKey) return;
		const width = {
			ArrowLeft: chatWidth() + KEY_STEP,
			ArrowRight: chatWidth() - KEY_STEP,
			Home: Infinity,
			End: 0,
		}[event.key];
		if (width === undefined) return;
		event.preventDefault();
		moveTo(width);
		save();
	});
}
