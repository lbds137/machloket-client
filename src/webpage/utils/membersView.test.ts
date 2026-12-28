import {afterEach, beforeEach, describe, expect, it, vi} from "vitest";

// The app's modules import each other in cycles that evaluate correctly only in the entry's
// order (index.ts imports localuser first).
await import("../localuser");
const {I18n} = await import("../i18n");
const {Contextmenu} = await import("../contextmenu");
const {installDrawerSwipe, drawerSwipeJustEnded} = await import("./drawerSwipe");
const {installMembersView, consumeMembersPop, closeMembersOnNavigation, setBeforeMembersOpen} =
	await import("./membersView");
const {inPhoneLayout} = await import("./phoneLayout");

await I18n.done;

// The entry's popstate wiring, once for the whole file: the members guard runs before channel
// navigation would, and a UI close's swallowed pop actually clears its flag. What navigation
// would receive lands in navStates, mirroring index.ts's goToState call.
let navStates: unknown[] = [];
window.addEventListener("popstate", (e) => {
	if (!consumeMembersPop()) navStates.push(e.state);
});

let page: HTMLElement;
let channelTitle: HTMLElement;
let maintoggle: HTMLInputElement;
let maintoggleIcon: HTMLElement;
let membersPanel: HTMLElement;
let chatPanel: HTMLElement;

/** Where the chat rests beside the open drawer (the mobile CSS peek, 9d's target). */
const PEEK_LEFT = 280;

beforeEach(() => {
	document.querySelectorAll(".testPage").forEach((el) => el.remove());
	page = document.createElement("div");
	page.className = "testPage";
	page.id = "page";
	page.innerHTML = `
		<input type="checkbox" id="maintoggle" checked />
		<input type="checkbox" id="memberlisttoggle" />
		<div class="header">
			<label for="maintoggle" id="maintoggleicon"><span class="chev"></span></label>
			<span id="channelTitle"><span id="channelname">#general</span><span id="channelTopic">the topic</span></span>
			<label for="memberlisttoggle" id="memberlisttoggleicon"><span></span></label>
			<button id="pinnedMDiv"></button>
			<button id="inboxMDiv"></button>
		</div>
		<div id="callAndChat"></div>
		<div id="mainarea" style="position: absolute; top: 40px; left: 0; width: 360px; height: 560px">
			<div class="message">hello</div>
		</div>
		<div id="sideContainDiv" style="width: 360px; height: 560px"><div id="sideDiv"><div class="memberrow"></div></div></div>`;
	document.body.append(page);
	navStates = [];
	channelTitle = page.querySelector("#channelTitle")!;
	maintoggle = page.querySelector("#maintoggle")!;
	maintoggleIcon = page.querySelector("#maintoggleicon")!;
	membersPanel = page.querySelector("#sideContainDiv")!;
	chatPanel = page.querySelector("#mainarea")!;
});

afterEach(() => {
	expect(membersShown(), "test left members view open").toBe(false);
	expect(document.querySelector("[inert]:not(#sideContainDiv)"), "still covered").toBeNull();
	expect(membersPanel.inert, "sideContainDiv inertness matches layout").toBe(inPhoneLayout());
	expect(
		(history.state as {machloketMembersView?: boolean} | null)?.machloketMembersView,
		"test left members marker current in history",
	).not.toBe(true);
});

const membersShown = () => page.classList.contains("mobileMembersOpen");

/** Installs both gesture systems the way index.ts does: the drawer's swipe
 * first (its listeners run first for a touch landing mid-glide), then this view's. */
function install() {
	const closeChat = vi.fn(() => {
		maintoggle.checked = false;
		chatPanel.style.left = `${PEEK_LEFT}px`;
	});
	installDrawerSwipe(page, {
		isOpen: () => !maintoggle.checked,
		openChat: () => {
			maintoggle.checked = true;
			chatPanel.style.left = "0px";
		},
		closeChat,
		panel: () => chatPanel,
		peekLeft: () => PEEK_LEFT,
	});
	installMembersView(page);
	return {closeChat};
}

const at = (target: HTMLElement, x: number, y: number) =>
	new Touch({identifier: 1, target, pageX: x, pageY: y, clientX: x, clientY: y});
function fire(target: HTMLElement, type: string, touches: Touch[], changed: Touch[]) {
	target.dispatchEvent(
		new TouchEvent(type, {touches, changedTouches: changed, bubbles: true, cancelable: true}),
	);
}
/** One finger from (x0, y0) to (x1, y1): touchstart, four touchmoves, lift unless `hold`. */
function swipe(
	target: HTMLElement,
	[x0, y0]: [number, number],
	[x1, y1]: [number, number],
	{hold = false} = {},
) {
	fire(target, "touchstart", [at(target, x0, y0)], [at(target, x0, y0)]);
	for (let step = 1; step <= 4; step++) {
		const x = x0 + ((x1 - x0) * step) / 4;
		const y = y0 + ((y1 - y0) * step) / 4;
		fire(target, "touchmove", [at(target, x, y)], [at(target, x, y)]);
		getComputedStyle(membersPanel).transform;
	}
	if (!hold) fire(target, "touchend", [], [at(target, x1, y1)]);
}
const glide = () => new Promise((res) => setTimeout(res, 400));
const membersOffsetX = () => new DOMMatrix(getComputedStyle(membersPanel).transform).m41;

/** A popstate listener armed BEFORE the action that will trigger it (a pop can land inside a
 * glide, ahead of any listener armed after). */
const popArmed = () => new Promise((res) => window.addEventListener("popstate", res, {once: true}));

/** Opens the view and arms the pop its close will trigger. Synchronous on purpose: returning
 * the armed promise from an async helper would make awaiting the helper await the pop itself. */
function openAndView() {
	install();
	// A tap: a click() has no click count, as a key press on the name does.
	channelTitle.dispatchEvent(new MouseEvent("click", {bubbles: true, cancelable: true, detail: 1}));
	expect(membersShown()).toBe(true);
	return popArmed();
}

describe("opening the members view", () => {
	it("a tap on the channel name opens it, with a history entry behind it", async () => {
		const pop = openAndView();

		expect((history.state as {machloketMembersView?: boolean}).machloketMembersView).toBe(true);

		maintoggleIcon.click();
		await pop;
		expect(membersShown()).toBe(false);
	});
});

describe("closing the members view", () => {
	it("the header's left icon is its back arrow: closing leaves the chat open", async () => {
		const pop = openAndView();

		maintoggleIcon.click();

		expect(membersShown()).toBe(false);
		// The label must not have toggled the drawer open instead (the pre-9c complaint).
		expect(maintoggle.checked).toBe(true);
		await pop;
	});

	it("Android back closes an open members view", async () => {
		openAndView();

		const pop = popArmed();
		history.back();
		await pop;

		expect(membersShown()).toBe(false);
	});

	it("closing through the UI consumes its own history entry", async () => {
		openAndView();

		const pop = popArmed();
		maintoggleIcon.click();
		await pop;

		expect(membersShown()).toBe(false);
		expect(
			(history.state as {machloketMembersView?: boolean} | null)?.machloketMembersView,
		).not.toBe(true);
	});

	it("the header's pins and inbox close it first, so they act on the chat", async () => {
		for (const id of ["pinnedMDiv", "inboxMDiv"]) {
			const pop = openAndView();
			(page.querySelector("#" + id) as HTMLElement).click();
			expect(membersShown()).toBe(false);
			await pop;
		}
	});
});

describe("the closing swipe", () => {
	it("a right swipe with members open closes them — and only them", async () => {
		const {closeChat} = install();
		const pop = openAndView();

		swipe(membersPanel, [40, 300], [180, 304]);
		await pop;
		await glide();

		expect(membersShown()).toBe(false);
		// The swipe closed the members view; the chat behind it never went to the drawer.
		expect(closeChat).not.toHaveBeenCalled();
		expect(maintoggle.checked).toBe(true);
		expect(membersPanel.style.transform).toBe("");
	});

	it("the members panel follows the finger while the swipe is under way", async () => {
		const pop = openAndView();

		swipe(membersPanel, [40, 300], [160, 304], {hold: true});

		// Four moves of +30 px each: the panel is 120 px into its closing travel.
		expect(membersOffsetX()).toBe(120);
		expect(membersPanel.style.transition).toBe("none");

		fire(membersPanel, "touchend", [], [at(membersPanel, 160, 304)]);
		await pop;
		await glide();
	});

	it("a left swipe on the open members list leaves it open", async () => {
		const pop = openAndView();

		swipe(membersPanel, [300, 300], [180, 302]);
		await glide();

		expect(membersShown()).toBe(true);
		expect(membersPanel.style.transform).toBe("");

		maintoggleIcon.click();
		await pop;
	});

	it("a short swipe springs the panel back and keeps the view open", async () => {
		const pop = openAndView();

		swipe(membersPanel, [40, 300], [70, 302]);
		await glide();

		expect(membersShown()).toBe(true);
		expect(membersPanel.style.transform).toBe("");

		maintoggleIcon.click();
		await pop;
	});

	it("a cancelled long drag springs back and keeps the view open", async () => {
		// A cancel (Android's edge back) isn't the user choosing to close.
		const pop = openAndView();

		swipe(membersPanel, [40, 300], [180, 304], {hold: true});
		fire(membersPanel, "touchcancel", [], [at(membersPanel, 180, 304)]);
		// No trailing click follows a cancel, so there's none to swallow: the next tap counts.
		expect(drawerSwipeJustEnded()).toBe(false);
		await glide();

		expect(membersShown()).toBe(true);
		expect(membersPanel.style.transform).toBe("");

		maintoggleIcon.click();
		await pop;
	});

	it("a second finger mid-drag springs the panel back", async () => {
		const pop = openAndView();

		swipe(membersPanel, [40, 300], [160, 304], {hold: true});
		const second = new Touch({identifier: 2, target: membersPanel, pageX: 200, pageY: 400});
		fire(membersPanel, "touchstart", [at(membersPanel, 160, 304), second], [second]);
		await glide();

		expect(membersShown()).toBe(true);
		expect(membersPanel.style.transform).toBe("");

		maintoggleIcon.click();
		await pop;
	});

	it("after the second finger lifts, the first finger's next move doesn't re-claim the drag", async () => {
		const pop = openAndView();

		// Finger A drags the panel rightward and keeps hold…
		swipe(membersPanel, [40, 300], [160, 304], {hold: true});
		// …finger B lands (the spring-back), B lifts, A (still down) moves again.
		const second = new Touch({identifier: 2, target: membersPanel, pageX: 200, pageY: 400});
		fire(membersPanel, "touchstart", [at(membersPanel, 160, 304), second], [second]);
		fire(membersPanel, "touchend", [at(membersPanel, 160, 304)], [second]);
		fire(membersPanel, "touchmove", [at(membersPanel, 260, 304)], [at(membersPanel, 260, 304)]);

		// The re-claim would snap the panel to A's original start (260 - 40 = 220px) with no
		// transition, jolting the glide; suppressed, it stays on the spring-back to 0.
		expect(membersPanel.style.transition).not.toBe("none");
		expect(membersPanel.style.transform).not.toBe("translateX(220px)");
		await glide();
		expect(membersShown()).toBe(true);
		expect(membersPanel.style.transform).toBe("");

		maintoggleIcon.click();
		await pop;
	});

	it("with members closed, a right swipe still goes to the drawer", async () => {
		const {closeChat} = install();

		swipe(chatPanel, [40, 300], [180, 304]);
		await glide();

		expect(closeChat).toHaveBeenCalledTimes(1);
	});
});

/** Pops settle asynchronously, and the skip issues its own back() mid-listener: a fixed
 * timer guessed the landing wrong under full-suite load (it bit two gates — TASK-112), so
 * the tests wait for the landing itself: the view closed, the skip's navigation observed.
 * A brief post-landing window catches any late extra back() overshoot. */
const landed = async (expected = 1) => {
	await vi.waitFor(
		() => {
			expect(membersShown()).toBe(false);
			expect(navStates.length).toBeGreaterThanOrEqual(expected);
		},
		// One gate bite had the landing miss a 240 ms wait; leave real headroom for load.
		{timeout: 5000},
	);
	await new Promise((res) => setTimeout(res, 50));
	expect(navStates).toHaveLength(expected);
};

describe("the marker entry between channel entries", () => {
	it("one Android back, with navigation stacked above the marker, lands on the channel below", async () => {
		openAndView();
		// A pinned message or search result navigates while the view stays open: the channel
		// entry lands ABOVE this view's marker (the review's blocker).
		history.pushState({nav: "channel-b"}, "", location.href);

		const before = navStates.length;
		history.back();
		await landed(before + 1);

		// One user back: the marker was skipped past and exactly one navigation ran — and
		// that navigation is the landing below, not the marker pop leaking through (a leak
		// would put the marker state here; caught at the landing, no timing guess).
		expect(
			(navStates[before] as {machloketMembersView?: boolean} | null)?.machloketMembersView,
		).not.toBe(true);
	});

	it("a back that lands on a stale marker with the view closed still navigates", async () => {
		openAndView();
		history.pushState({nav: "channel-b"}, "", location.href);
		maintoggleIcon.click(); // UI close with the marker buried: no back() of its own
		expect(membersShown()).toBe(false);

		const before = navStates.length;
		history.back(); // Android back: pops the navigation, lands on the stale marker
		await landed(before + 1);
		expect(
			(navStates[before] as {machloketMembersView?: boolean} | null)?.machloketMembersView,
		).not.toBe(true);
	});

	it("reopening over a stale marker reuses it without stacking an adjacent second marker", async () => {
		install();
		history.pushState({nav: "reuse-base"}, "", location.href);
		history.pushState({machloketMembersView: true}, "", location.href);

		const pushSpy = vi.spyOn(history, "pushState");
		try {
			const depthBefore = history.length;
			channelTitle.click();

			expect(membersShown()).toBe(true);
			expect(pushSpy).not.toHaveBeenCalled();
			expect((history.state as {machloketMembersView?: boolean} | null)?.machloketMembersView).toBe(
				true,
			);
			expect(history.length).toBe(depthBefore);
		} finally {
			pushSpy.mockRestore();
		}

		const pop = popArmed();
		maintoggleIcon.click();
		await pop;
		expect(membersShown()).toBe(false);
		expect((history.state as {nav?: string} | null)?.nav).toBe("reuse-base");
	});

	it("two adjacent markers anyway (the backstop's worst case) are skipped in one back press", async () => {
		install();
		// Seat a non-marker base for this standalone double-back test, then hand-stack the
		// adjacency the open path now prevents — the backstop still owes correct behavior if
		// one ever slips through — and the navigation entry sitting above them.
		history.pushState({nav: "chain-base"}, "", location.href);
		history.pushState({machloketMembersView: true}, "", location.href);
		history.pushState({machloketMembersView: true}, "", location.href);
		history.pushState({nav: "channel-b"}, "", location.href);

		history.back();
		await landed(1);

		// Both markers skipped within one press; navigation landed on the base below them.
		expect(navStates).toHaveLength(1);
		expect((navStates[0] as {nav?: string} | null)?.nav).toBe("chain-base");
	});

	it("reopening over the just-closed view's pending back() re-seats the marker once back() lands", async () => {
		install();
		history.pushState({nav: "reopen-base"}, "", location.href);

		channelTitle.click(); // push the marker
		maintoggleIcon.click(); // close: back() queued
		channelTitle.click(); // reopen in the same tick: traversal pending, marker still current

		expect(membersShown()).toBe(true);
		// Once the queued back() lands on reopen-base, consumeMembersPop re-seats the marker above
		// it so Android back closes the view and lands on reopen-base instead of stepping past it.
		const back = popArmed();
		await back;
		expect(membersShown()).toBe(true);
		expect((history.state as {machloketMembersView?: boolean} | null)?.machloketMembersView).toBe(
			true,
		);

		history.back();
		await vi.waitFor(() => expect(membersShown()).toBe(false), {timeout: 5000});
		await vi.waitFor(
			() => expect((history.state as {nav?: string} | null)?.nav).toBe("reopen-base"),
			{timeout: 5000},
		);
		expect(navStates).toHaveLength(0);
	});

	it("close -> reopen -> close before the pending back() settles issues only one history.back()", async () => {
		install();
		history.pushState({nav: "triple-base"}, "", location.href);

		const backSpy = vi.spyOn(history, "back");
		try {
			channelTitle.click(); // open
			const settled = popArmed();
			maintoggleIcon.click(); // close: queues back()
			channelTitle.click(); // reopen before popstate
			maintoggleIcon.click(); // close again before popstate

			expect(backSpy).toHaveBeenCalledTimes(1);
			await settled;
			expect(membersShown()).toBe(false);
			expect((history.state as {nav?: string} | null)?.nav).toBe("triple-base");
		} finally {
			backSpy.mockRestore();
		}
	});
});

describe("what a tap on the title is not", () => {
	it("the name of a chat out of sight behind the channel list opens nothing", () => {
		install();
		maintoggle.checked = false;
		channelTitle.click();
		expect(membersShown()).toBe(false);
	});

	it("a tap on the topic keeps the members view closed (the topic has its own UI)", () => {
		install();

		(page.querySelector("#channelTopic") as HTMLElement)!.click();

		expect(membersShown()).toBe(false);
		expect(
			(history.state as {machloketMembersView?: boolean} | null)?.machloketMembersView,
		).not.toBe(true);
	});

	it("an empty member panel (a DM's cleared list) still opens — the tap must not dead-lock", async () => {
		// memberListUpdate clears #sideDiv for DMs and voice channels; refusing to open
		// there made both the title tap and the members icon permanently dead (the
		// phone-walk find). The view opens regardless; content is its own backlog item.
		install();
		page.querySelector("#sideDiv")!.innerHTML = "";

		const pop = popArmed();
		channelTitle.click();

		expect(membersShown()).toBe(true);

		// Close before ending: history outlives the per-test DOM, so an open view's marker
		// would sit under the later landing tests.
		maintoggleIcon.click();
		await pop;
	});
});

describe("navigation closes the view (the owner's call, Discord's app behavior)", () => {
	it("pushes the channel entry, then closes the view over it — and the entry stays current", async () => {
		openAndView();

		// The app's exact order (channel.ts): the push first, the close after. A close
		// BEFORE the push would let its history.back() traversal land past the entry the
		// push is about to add (the round-4 blocker).
		history.pushState({nav: "channel-b"}, "", location.href);
		closeMembersOnNavigation();

		expect(membersShown()).toBe(false);
		expect((history.state as {nav?: string}).nav).toBe("channel-b");

		// One Android back from the channel: the buried marker is skipped, one navigation —
		// the landing, not the marker pop leaking through.
		const before = navStates.length;
		history.back();
		await landed(before + 1);
		expect(
			(navStates[before] as {machloketMembersView?: boolean} | null)?.machloketMembersView,
		).not.toBe(true);
	});

	it("a navigation with the view closed changes nothing", () => {
		install();

		closeMembersOnNavigation();

		expect(membersShown()).toBe(false);
	});
});

describe("Escape", () => {
	const press = (target: HTMLElement, init: KeyboardEventInit = {}) => {
		const event = new KeyboardEvent("keydown", {
			key: "Escape",
			bubbles: true,
			cancelable: true,
			...init,
		});
		target.dispatchEvent(event);
		return event;
	};

	it("closes the view and nothing under it hears the key", async () => {
		const pop = openAndView();
		const heard = vi.fn();
		page.addEventListener("keydown", heard);
		press(maintoggleIcon);
		expect(membersShown()).toBe(false);
		expect(heard).not.toHaveBeenCalled();
		await pop;

		press(maintoggleIcon);
		expect(heard).toHaveBeenCalledOnce();
	});

	it("goes to a dialog or a menu over the view first", async () => {
		const pop = openAndView();
		const dialog = document.createElement("div");
		dialog.className = "background testPage";
		// As Dialog does: it is on its way out before the key reaches the document.
		dialog.onkeydown = () => dialog.classList.add("removeElm");
		document.body.append(dialog);
		press(dialog);
		expect(dialog.classList.contains("removeElm")).toBe(true);
		expect(membersShown()).toBe(true);

		const menu = document.createElement("div");
		menu.className = "contextmenu testPage";
		document.body.append(menu);
		Contextmenu.declareMenu(menu);
		press(maintoggleIcon);
		expect(Contextmenu.currentmenu).toBe("");
		expect(membersShown()).toBe(true);
		// Still held down.
		press(maintoggleIcon, {repeat: true});
		expect(membersShown()).toBe(true);

		press(maintoggleIcon);
		expect(membersShown()).toBe(false);
		await pop;
	});

	it("closes the view when the menu over it is already gone", async () => {
		const pop = openAndView();
		// A menu item removes its menu without telling Contextmenu.
		Contextmenu.declareMenu(document.createElement("div"));
		press(maintoggleIcon);
		expect(membersShown()).toBe(false);
		Contextmenu.declareMenu();
		await pop;
	});

	it("that drops a word being composed leaves the view open", async () => {
		const pop = openAndView();
		press(maintoggleIcon, {isComposing: true});
		expect(membersShown()).toBe(true);
		press(maintoggleIcon);
		expect(membersShown()).toBe(false);
		await pop;
	});
});

describe("before-open hooks", () => {
	it("setBeforeMembersOpen runs multiple registered hooks and unsubscribes individually", async () => {
		const calls: string[] = [];
		const offFirst = setBeforeMembersOpen(() => calls.push("first"));
		const offSecond = setBeforeMembersOpen(() => calls.push("second"));
		try {
			const pop = openAndView();
			expect(calls).toEqual(["first", "second"]);
			maintoggleIcon.click();
			expect(membersShown()).toBe(false);
			await pop;

			offFirst();
			calls.length = 0;
			const pop2 = openAndView();
			expect(calls).toEqual(["second"]);
			maintoggleIcon.click();
			expect(membersShown()).toBe(false);
			await pop2;
		} finally {
			offFirst();
			offSecond();
		}
	});
});
