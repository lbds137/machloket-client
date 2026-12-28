import {afterEach, beforeEach, describe, expect, it, vi} from "vitest";
import {page as browserPage, userEvent} from "vitest/browser";

// The app's modules import each other in cycles that evaluate correctly only in the entry's
// order (index.ts imports localuser first).
await import("../localuser");
const {I18n} = await import("../i18n");
const {installDrawerSwipe} = await import("./drawerSwipe");
const {inPhoneLayout, phoneLayoutQuery} = await import("./phoneLayout");
const {installMembersView, consumeMembersPop} = await import("./membersView");
const {
	installSearchView,
	consumeSearchPop,
	closeSearchOnNavigation,
	SEARCH_RESULT_CLASS,
	wireSearchResultActivation,
} = await import("./searchView");
const {actAsRow} = await import("./viewKeys");

await I18n.done;

// The entry's popstate wiring, once for the whole file: the members guard runs before the
// search guard (index.ts chains them), and what navigation would receive lands in navStates.
let navStates: unknown[] = [];
window.addEventListener("popstate", (e) => {
	if (!consumeMembersPop() && !consumeSearchPop()) navStates.push(e.state);
});

let page: HTMLElement;
let searchMeta: HTMLElement;
let searchX: HTMLElement;
let searchBox: HTMLElement;
let panel: HTMLElement;

beforeEach(() => {
	document.querySelectorAll(".testPage").forEach((el) => el.remove());
	page = document.createElement("div");
	page.className = "testPage";
	page.id = "page";
	page.innerHTML = `
		<input type="checkbox" id="maintoggle" checked />
		<input type="checkbox" id="memberlisttoggle" />
		<div class="header channelnamediv">
			<label for="maintoggle" id="maintoggleicon"><span class="chev"></span></label>
			<span id="channelTitle"><span id="channelname">#general</span></span>
			<div class="searchMeta">
				<div contenteditable="true" class="searchBox" id="searchBox"></div>
				<span id="searchX" class="svgicon svg-search"></span>
			</div>
			<button id="pinnedMDiv"><span class="svgicon svg-pin"></span></button>
			<button id="inboxMDiv"><span class="svgicon svg-inbox"></span></button>
		</div>
		<div id="callAndChat"></div>
		<div id="sideContainDiv" style="width: 360px; height: 560px">
			<div id="sideDiv"><div class="topMessage ${SEARCH_RESULT_CLASS}"><span class="result">a search result</span></div></div>
		</div>`;
	document.body.append(page);
	navStates = [];
	// Seat each test on a known non-marker entry so marker assertions and back() landings
	// stay isolated from the test runner's initial history entry.
	history.pushState({testBase: true}, "", location.href);
	searchMeta = page.querySelector(".searchMeta")!;
	searchX = page.querySelector("#searchX")!;
	searchBox = page.querySelector("#searchBox")!;
	panel = page.querySelector("#sideContainDiv")!;
});

afterEach(() => {
	expect(searchShown(), "test left search view open").toBe(false);
	expect(document.querySelector("[inert]:not(#sideContainDiv)"), "still covered").toBeNull();
	expect(panel.inert, "sideContainDiv inertness matches layout").toBe(inPhoneLayout());
	expect(page.classList.contains("mobileMembersOpen"), "test left members view open").toBe(false);
	expect(
		(history.state as {machloketSearchView?: boolean} | null)?.machloketSearchView,
		"test left search marker current in history",
	).not.toBe(true);
	expect(
		(history.state as {machloketMembersView?: boolean} | null)?.machloketMembersView,
		"test left members marker current in history",
	).not.toBe(true);
});

const searchShown = () => page.classList.contains("mobileSearchOpen");
const boxHome = () => searchBox.parentElement === searchMeta;
const maintoggle = () => page.querySelector<HTMLInputElement>("#maintoggle")!;

/** Installs the view with fresh deps. The header-expanding stand-in for index.ts's own
 * magnifier handler is registered FIRST, at the target: at-target listeners run in
 * registration order regardless of capture, so it proves the intercept beats it from the
 * parent's capture phase, where phase order does apply. The mSearch mock mirrors the real
 * one's empty-query branch (it strips the panel classes) — a bare vi.fn() let a teardown
 * that ordered against the real mSearch wrong pass (the review's round-1 blocker). */
function install() {
	const onQueryClear = vi.fn();
	const mSearch = vi.fn((query: string) => {
		if (query === "") {
			panel.classList.remove("searchDiv");
			panel.classList.remove("hideSearchDiv");
			// The debounced member-list rebuild strips them again ~100ms later (localuser's
			// listque setTimeout) — the async strip that beat the round-1 reorder fix.
			setTimeout(() => panel.classList.remove("hideSearchDiv"), 100);
		}
	});
	const headerHandler = vi.fn(() => {
		searchMeta.classList.add("searching");
	});
	searchX.addEventListener("click", headerHandler);
	installSearchView(page, {onQueryClear, mSearch});
	return {onQueryClear, mSearch, headerHandler};
}

/** Installs all three gesture systems the way index.ts does (drawer swipe,
 * members view, search view), for the swipe and mutual-exclusion tests. */
function installAll() {
	installDrawerSwipe(page, {
		isOpen: () => !maintoggle().checked,
		openChat: () => {
			maintoggle().checked = true;
		},
		closeChat: () => {
			maintoggle().checked = false;
		},
		panel: () => page.querySelector("#mainarea"),
		peekLeft: () => 280,
	});
	installMembersView(page);
	return install();
}

const at = (target: HTMLElement, x: number, y: number) =>
	new Touch({identifier: 1, target, pageX: x, pageY: y, clientX: x, clientY: y});
function fire(target: HTMLElement, type: string, touches: Touch[], changed: Touch[]) {
	target.dispatchEvent(
		new TouchEvent(type, {touches, changedTouches: changed, bubbles: true, cancelable: true}),
	);
}
function swipe(target: HTMLElement, [x0, y0]: [number, number], [x1, y1]: [number, number]) {
	fire(target, "touchstart", [at(target, x0, y0)], [at(target, x0, y0)]);
	for (let step = 1; step <= 4; step++) {
		const x = x0 + ((x1 - x0) * step) / 4;
		const y = y0 + ((y1 - y0) * step) / 4;
		fire(target, "touchmove", [at(target, x, y)], [at(target, x, y)]);
		getComputedStyle(panel).transform;
	}
	fire(target, "touchend", [], [at(target, x1, y1)]);
}
const glide = () => new Promise((res) => setTimeout(res, 400));
/** teardown drops the class only after the slide-out's 300ms window. */
const afterCloseWindow = () => new Promise((res) => setTimeout(res, 360));
/** Pops settle asynchronously, and a skip issues its own back() mid-listener (chained
 * markers stack skips in one press), so the landing tests wait on the landing itself — the
 * members view's twin of this fixed settle missed it twice under full-suite load (TASK-112).
 * settle remains only for cross-test seating hygiene. */
const settle = () => new Promise((res) => setTimeout(res, 120));
const landed = async (n: number) => {
	await vi.waitFor(() => expect(navStates.length).toBeGreaterThanOrEqual(n), {timeout: 5000});
	// Brief post-landing window so a late extra back() overshoot surfaces here.
	await new Promise((res) => setTimeout(res, 50));
	expect(navStates).toHaveLength(n);
};

const popArmed = () => new Promise((res) => window.addEventListener("popstate", res, {once: true}));

/** Closes an open search view via its back button and waits for both the pop and slide-out. */
async function closeAndWait() {
	const pop = popArmed();
	(panel.querySelector(".searchBack") as HTMLElement)!.click();
	await pop;
	await afterCloseWindow();
}

/** Opens the view (a magnifier tap) and arms the pop a UI close will trigger. */
function openAndView(deps?: ReturnType<typeof install>) {
	const d = deps ?? install();
	searchX.click();
	expect(searchShown()).toBe(true);
	return {pop: popArmed(), ...d};
}

describe("opening the search view", () => {
	it("the header magnifier opens it, with a history entry behind it", async () => {
		const {headerHandler} = install();

		searchX.click();

		expect(searchShown()).toBe(true);
		expect((history.state as {machloketSearchView?: boolean}).machloketSearchView).toBe(true);
		// The entry's own magnifier handler (expand the header input) must not have run.
		expect(headerHandler).not.toHaveBeenCalled();
		expect(searchMeta.classList.contains("searching")).toBe(false);

		await closeAndWait();
	});

	it("the real input moves into the view's row, focused", async () => {
		install();

		searchX.click();

		const row = panel.querySelector(".searchViewRow")!;
		expect(row).toBeTruthy();
		expect(searchBox.parentElement).toBe(row);
		expect(document.activeElement).toBe(searchBox);

		await closeAndWait();
	});

	it("opening it closes the members view (they share the panel)", async () => {
		installAll();

		(page.querySelector("#channelTitle") as HTMLElement)!.click();
		expect(page.classList.contains("mobileMembersOpen")).toBe(true);

		searchX.click();

		expect(page.classList.contains("mobileMembersOpen")).toBe(false);
		expect(searchShown()).toBe(true);

		await closeAndWait();
	});

	it("opening it over the members view leaves its own marker current; one back closes it", async () => {
		installAll();
		(page.querySelector("#channelTitle") as HTMLElement)!.click();
		await settle();

		searchX.click();
		await settle();

		// The members close must not traverse history under the search push: the marker
		// the view's back relies on is the current entry.
		expect((history.state as {machloketSearchView?: boolean} | null)?.machloketSearchView).toBe(
			true,
		);
		const pop = popArmed();
		history.back();
		await pop;
		// The skip then lands on the base entry; wait for it before counting navigation.
		await vi.waitFor(
			() => expect((history.state as {testBase?: boolean} | null)?.testBase).toBe(true),
			{timeout: 5000},
		);
		expect(boxHome()).toBe(true);
		expect(navStates).toEqual([]);
		await afterCloseWindow();
	});
});

describe("closing the search view", () => {
	it("the row's back arrow closes it, consumes its entry, and restores the input home", async () => {
		const {pop, onQueryClear, mSearch} = openAndView();

		(panel.querySelector(".searchBack") as HTMLElement)!.click();

		// The teardown is immediate; the class rides the slide-out and drops after it.
		expect(boxHome()).toBe(true);
		expect(panel.querySelector(".searchViewRow")).toBeNull();
		// The empty-query teardown ran (sidebar rest state), and the query was cleared.
		expect(mSearch).toHaveBeenCalledWith("");
		expect(onQueryClear).toHaveBeenCalled();
		await pop;
		await afterCloseWindow();
		expect(searchShown()).toBe(false);
		expect((history.state as {machloketSearchView?: boolean} | null)?.machloketSearchView).not.toBe(
			true,
		);
	});

	it("Android back closes an open search view", async () => {
		openAndView();

		const pop = popArmed();
		history.back();
		await pop;

		// DOM teardown is immediate; the class drops after the slide-out's window.
		expect(boxHome()).toBe(true);
		await afterCloseWindow();
		expect(searchShown()).toBe(false);
	});

	it("the slide-out's class survives the search flow's own strips — sync and debounced", async () => {
		const {pop} = openAndView();

		(panel.querySelector(".searchBack") as HTMLElement)!.click();

		// The close rides searchViewClosing, which no search-flow path removes; hideSearchDiv
		// gets stripped twice (mSearch("")'s empty branch synchronously, the member-list
		// rebuild ~100ms later) and riding the close on it froze the panel over the header
		// for the whole window (the review's blocker, both rounds).
		expect(panel.classList.contains("searchViewClosing")).toBe(true);
		await new Promise((res) => setTimeout(res, 150));
		expect(panel.classList.contains("searchViewClosing")).toBe(true);
		await pop;
		await afterCloseWindow();
		expect(panel.classList.contains("searchViewClosing")).toBe(false);
	});

	it("the class drops only after the slide-out's window — and a reopen inside it cancels the drop", async () => {
		const {pop, mSearch} = openAndView();

		(panel.querySelector(".searchBack") as HTMLElement)!.click();
		expect(searchShown()).toBe(true); // still mid-slide

		searchX.click(); // reopen before the window elapses
		expect(searchShown()).toBe(true);
		await pop;
		await afterCloseWindow();
		expect(searchShown()).toBe(true); // the cancelled timer did not close it
		expect(mSearch).toHaveBeenCalledTimes(1); // the close's teardown, nothing since

		// The first close already consumed the marker; Android back now closes the reopened view.
		const closePop = popArmed();
		history.back();
		await closePop;
		await afterCloseWindow();
	});
});

describe("the clear button", () => {
	it("empties the query without dismissing the view or running a search", async () => {
		const {onQueryClear, mSearch} = openAndView();

		(panel.querySelector(".searchClear") as HTMLElement)!.click();

		expect(onQueryClear).toHaveBeenCalledTimes(1);
		expect(mSearch).not.toHaveBeenCalled();
		expect(searchShown()).toBe(true);

		await closeAndWait();
	});
});

describe("tapping a search result", () => {
	it("closes the view with no history operation — a same-channel jump pushes nothing", async () => {
		const {mSearch} = openAndView();

		(panel.querySelector(".result") as HTMLElement)!.click();

		expect(searchShown()).toBe(true); // mid-slide; the marker stays untouched
		expect((history.state as {machloketSearchView?: boolean}).machloketSearchView).toBe(true);
		expect(mSearch).toHaveBeenCalledWith("");
		expect(boxHome()).toBe(true);

		// The marker left on top is stale with the view closed: one Android back skips
		// past it and navigates once.
		const before = navStates.length;
		history.back();
		await landed(before + 1);
		// The navigation that ran is the landing below the stale marker, not the marker pop.
		expect(
			(navStates[before] as {machloketSearchView?: boolean} | null)?.machloketSearchView,
		).not.toBe(true);

		await afterCloseWindow();
		expect(searchShown()).toBe(false);
	});

	it("reopening over the stale marker reuses it — no adjacent second marker", async () => {
		const {pop} = openAndView();

		(panel.querySelector(".result") as HTMLElement)!.click(); // stale marker stays current
		expect((history.state as {machloketSearchView?: boolean}).machloketSearchView).toBe(true);

		searchX.click(); // reopen: reuses the stale marker, pushes nothing
		expect(searchShown()).toBe(true);

		(panel.querySelector(".searchBack") as HTMLElement)!.click();
		await pop;
		await afterCloseWindow();
		// One marker, one close: the entry below (the test base, a channel state in the
		// app) is current again — not another marker (round-1 blocker: the second marker
		// reached goToState on back and died there).
		expect((history.state as {machloketSearchView?: boolean} | null)?.machloketSearchView).not.toBe(
			true,
		);
	});

	it("two adjacent markers anyway (the backstop's worst case) are skipped in one back press", async () => {
		install();
		// Hand-stack the adjacency the open path now prevents — the backstop still owes
		// correct behavior if one ever slips through.
		history.pushState({machloketSearchView: true}, "", location.href);
		history.pushState({machloketSearchView: true}, "", location.href);

		const before = navStates.length;
		history.back();
		await landed(before + 1);

		// Both markers skipped within one press; navigation never saw a marker state.
		expect(
			(navStates[before] as {machloketSearchView?: boolean} | null)?.machloketSearchView,
		).not.toBe(true);
	});

	it("reopening over the just-closed view's pending back() re-seats the marker once back() lands", async () => {
		install();
		history.pushState({nav: "search-reopen-base"}, "", location.href);

		searchX.click(); // push the marker
		const settled = new Promise<void>((resolve) =>
			window.addEventListener("popstate", () => resolve(), {once: true}),
		);
		(panel.querySelector(".searchBack") as HTMLElement)!.click(); // close: back() queued
		searchX.click(); // reopen in the same tick: traversal pending, marker still current

		expect(searchShown()).toBe(true);
		// Once the queued back() lands on search-reopen-base, consumeSearchPop re-seats the
		// marker above it so Android back closes the view and lands on search-reopen-base.
		await settled;
		expect(searchShown()).toBe(true);
		expect((history.state as {machloketSearchView?: boolean} | null)?.machloketSearchView).toBe(
			true,
		);

		history.back();
		await vi.waitFor(() => expect(searchShown()).toBe(false), {timeout: 5000});
		await vi.waitFor(
			() => expect((history.state as {nav?: string} | null)?.nav).toBe("search-reopen-base"),
			{timeout: 5000},
		);
		expect(navStates).toHaveLength(0);
	});

	it("close -> reopen -> close before the pending back() settles issues only one history.back()", async () => {
		install();
		history.pushState({nav: "search-triple-base"}, "", location.href);

		const backSpy = vi.spyOn(history, "back");
		try {
			searchX.click(); // open
			const settled = new Promise<void>((resolve) =>
				window.addEventListener("popstate", () => resolve(), {once: true}),
			);
			(panel.querySelector(".searchBack") as HTMLElement)!.click(); // close: queues back()
			searchX.click(); // reopen before popstate
			(panel.querySelector(".searchBack") as HTMLElement)!.click(); // close again before popstate

			expect(backSpy).toHaveBeenCalledTimes(1);
			await settled;
			await afterCloseWindow();
			expect(searchShown()).toBe(false);
			expect((history.state as {nav?: string} | null)?.nav).toBe("search-triple-base");
		} finally {
			backSpy.mockRestore();
		}
	});
});

describe("navigation closes the view (Discord's app behavior)", () => {
	it("pushes the channel entry, then closes the view over it — and the entry stays current", async () => {
		openAndView();

		// The app's exact order (channel.ts): the push first, the close after (the 9c
		// round-4 blocker, pinned here too).
		history.pushState({nav: "channel-b"}, "", location.href);
		closeSearchOnNavigation();

		expect((history.state as {nav?: string}).nav).toBe("channel-b");

		// One Android back from the channel: the buried marker is skipped, one navigation —
		// the landing, not the marker pop leaking through.
		const before = navStates.length;
		history.back();
		await landed(before + 1);
		expect(
			(navStates[before] as {machloketSearchView?: boolean} | null)?.machloketSearchView,
		).not.toBe(true);
		await afterCloseWindow();
	});

	it("a navigation with the view closed changes nothing", () => {
		install();

		closeSearchOnNavigation();

		expect(searchShown()).toBe(false);
	});
});

describe("the closing swipe", () => {
	it("a right swipe with the view open closes it — and only it", async () => {
		const pop = popArmed();
		installAll();
		searchX.click();
		expect(searchShown()).toBe(true);

		swipe(panel, [40, 300], [180, 304]);
		await pop;
		await glide();

		expect(searchShown()).toBe(false);
		// The chat behind never went to the drawer (maintoggle checked = chat open).
		expect(maintoggle().checked).toBe(true);
		expect(panel.style.transform).toBe("");
	});

	it("with the view closed, a right swipe still goes to the drawer", async () => {
		installAll();

		swipe(panel, [40, 300], [180, 304]);
		await glide();

		expect(maintoggle().checked).toBe(false);
	});

	it("the members view keeps its own swipe with the search view installed", async () => {
		installAll();
		const pop = popArmed();
		(page.querySelector("#channelTitle") as HTMLElement)!.click();
		expect(page.classList.contains("mobileMembersOpen")).toBe(true);

		swipe(panel, [40, 300], [180, 304]);
		await pop;
		await glide();

		expect(page.classList.contains("mobileMembersOpen")).toBe(false);
		expect(searchShown()).toBe(false);
	});
});

describe("a window that changes between the phone layout and a wide one", () => {
	const PHONE = [414, 896] as const;
	const WIDE = [900, 420] as const;
	const layout = async (size: readonly [number, number]) => {
		const changed = new Promise((resolve) =>
			phoneLayoutQuery.addEventListener("change", resolve, {once: true}),
		);
		await browserPage.viewport(...size);
		await changed;
	};
	afterEach(async () => {
		// layout() awaits a phoneLayoutQuery change event, which never fires if already in phone layout.
		if (!inPhoneLayout()) await layout(PHONE);
	});

	it("leaves the magnifier to the header while wide", async () => {
		const {headerHandler} = install();
		await layout(WIDE);
		searchX.click();
		expect(headerHandler).toHaveBeenCalledOnce();
		expect(boxHome()).toBe(true);
	});

	it("carries a search with its results there and back", async () => {
		const {onQueryClear, mSearch} = install();
		searchX.click();
		searchBox.textContent = "query";
		panel.classList.add("searchDiv");

		const pop = popArmed();
		await layout(WIDE);
		await pop;
		expect(boxHome()).toBe(true);
		expect(searchShown()).toBe(false);
		expect(searchMeta.classList.contains("searching")).toBe(true);
		expect(document.activeElement).toBe(searchBox);
		expect(navStates).toEqual([]);

		searchBox.blur();
		await layout(PHONE);
		expect(searchShown()).toBe(true);
		expect(searchBox.closest(".searchViewRow.searching")).not.toBeNull();
		// Nobody was typing, so no keyboard comes up.
		expect(document.activeElement).not.toBe(searchBox);
		expect(onQueryClear).not.toHaveBeenCalled();
		expect(mSearch).not.toHaveBeenCalled();
		expect(searchBox.textContent).toBe("query");

		const closed = popArmed();
		page.querySelector<HTMLElement>(".searchBack")!.click();
		await closed;
		await vi.waitFor(() => expect(searchShown()).toBe(false));
	});

	it("ends a search whose result was opened, rather than cover the chat with it", async () => {
		const {onQueryClear, mSearch} = install();
		await layout(WIDE);
		searchBox.textContent = "query";
		panel.classList.add("searchDiv", "hideSearchDiv");
		await layout(PHONE);
		expect(searchShown()).toBe(false);
		expect(onQueryClear).toHaveBeenCalled();
		expect(mSearch).toHaveBeenCalledWith("");
	});

	it("keeps #sideContainDiv inert whenever closed in phone layout (including through and after slide-out) and clears it on open, members open, and widening (TASK-383)", async () => {
		installAll();
		expect(panel.inert).toBe(true);

		// Opening search clears inert; closing marks #sideContainDiv inert immediately and keeps
		// it inert after the 300 ms close window so a slower CSS visibility transition can't leak Tab.
		let pop = popArmed();
		searchX.click();
		expect(panel.inert).toBe(false);
		document.dispatchEvent(new KeyboardEvent("keydown", {key: "Escape", bubbles: true}));
		expect(panel.inert).toBe(true);
		await pop;
		await afterCloseWindow();
		expect(panel.inert).toBe(true);

		// Reopening search mid-slide clears inert immediately.
		pop = popArmed();
		searchX.click();
		document.dispatchEvent(new KeyboardEvent("keydown", {key: "Escape", bubbles: true}));
		expect(panel.inert).toBe(true);
		await pop;
		searchX.click();
		expect(panel.inert).toBe(false);
		await closeAndWait();
		expect(panel.inert).toBe(true);

		// Opening the members view mid-slide clears search's closing state and inert immediately;
		// closing members re-inerts #sideContainDiv immediately too.
		pop = popArmed();
		searchX.click();
		document.dispatchEvent(new KeyboardEvent("keydown", {key: "Escape", bubbles: true}));
		expect(panel.inert).toBe(true);
		await pop;
		page.querySelector<HTMLElement>("#channelTitle")!.click();
		expect(page.classList.contains("mobileMembersOpen")).toBe(true);
		expect(searchShown()).toBe(false);
		expect(panel.classList.contains("searchViewClosing")).toBe(false);
		expect(panel.inert).toBe(false);
		const membersPop = popArmed();
		document.dispatchEvent(new KeyboardEvent("keydown", {key: "Escape", bubbles: true}));
		expect(panel.inert).toBe(true);
		await membersPop;

		// Widening out of phone layout mid-slide clears inert and mobileSearchOpen immediately.
		pop = popArmed();
		searchX.click();
		document.dispatchEvent(new KeyboardEvent("keydown", {key: "Escape", bubbles: true}));
		expect(panel.inert).toBe(true);
		await pop;
		await layout(WIDE);
		expect(searchShown()).toBe(false);
		expect(panel.inert).toBe(false);
	});

	it("activating a search result with Enter marks #sideContainDiv inert and moves focus to #typebox", async () => {
		install();
		const callAndChat = page.querySelector<HTMLElement>("#callAndChat")!;
		const typebox = document.createElement("div");
		typebox.id = "typebox";
		typebox.contentEditable = "true";
		callAndChat.append(typebox);

		const sideDiv = page.querySelector<HTMLElement>("#sideDiv")!;
		const result = sideDiv.querySelector<HTMLElement>("." + SEARCH_RESULT_CLASS)!;
		actAsRow(result, "article", "a search result");
		const jumped = vi.fn(async () => {});
		wireSearchResultActivation(result, sideDiv, panel, jumped);

		searchX.click();
		expect(searchShown()).toBe(true);

		result.focus();
		expect(document.activeElement).toBe(result);
		await userEvent.keyboard("{Enter}");

		await vi.waitFor(() => {
			expect(jumped).toHaveBeenCalledTimes(1);
			expect(document.activeElement).toBe(typebox);
		});
		expect(panel.inert).toBe(true);

		await afterCloseWindow();
		expect(panel.inert).toBe(true);
		// Clean up the left-on-top search marker so afterEach history stays tidy.
		const pop = popArmed();
		history.back();
		await pop;
	});
});
