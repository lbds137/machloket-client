import {afterEach, describe, expect, it, vi} from "vitest";
import {userEvent} from "vitest/browser";

// The app's modules import each other in cycles that evaluate correctly only in the entry's
// order (index.ts imports localuser first).
await import("./localuser");
const {Channel} = await import("./channel");
const {Contextmenu} = await import("./contextmenu");
const {Guild} = await import("./guild");
const {Settings} = await import("./settings");
const {enterPanel} = await import("./utils/panelFocus");

const at = (target: HTMLElement, x: number, y: number) =>
	new Touch({identifier: 1, target, pageX: x, pageY: y, clientX: x, clientY: y});
function fire(target: HTMLElement, type: string, touches: Touch[], changed: Touch[]) {
	target.dispatchEvent(
		new TouchEvent(type, {touches, changedTouches: changed, bubbles: true, cancelable: true}),
	);
}
const LONG_PRESS = () => new Promise((res) => setTimeout(res, 600));

function bound() {
	const el = document.createElement("div");
	document.body.append(el);
	const menu = new Contextmenu<undefined, undefined>("long-press test");
	const opened = vi.spyOn(menu, "makemenu").mockImplementation(() => undefined);
	menu.bindContextmenu(el, undefined, undefined);
	return {el, opened};
}

afterEach(() => {
	vi.restoreAllMocks();
});

describe("long-press opens the menu", () => {
	it("after an earlier drag on the same element too", async () => {
		const {el, opened} = bound();
		// A drag (a scroll, a swipe) that ends far from where it started.
		fire(el, "touchstart", [at(el, 100, 100)], [at(el, 100, 100)]);
		fire(el, "touchmove", [at(el, 100, 180)], [at(el, 100, 180)]);
		fire(el, "touchend", [], [at(el, 100, 180)]);

		// Then a stationary long-press.
		fire(el, "touchstart", [at(el, 100, 100)], [at(el, 100, 100)]);
		await LONG_PRESS();

		expect(opened).toHaveBeenCalledTimes(1);
		fire(el, "touchend", [], [at(el, 100, 100)]);
	});

	it("not when the system cancels the touch before the hold completes", async () => {
		const {el, opened} = bound();
		fire(el, "touchstart", [at(el, 100, 100)], [at(el, 100, 100)]);
		fire(el, "touchcancel", [], [at(el, 100, 100)]);
		await LONG_PRESS();

		expect(opened).not.toHaveBeenCalled();
	});
});

describe("a cancelled touch on a drag owner", () => {
	it("ends the drag with no movement, so a swipe-to-reply springs back without acting", () => {
		const el = document.createElement("div");
		document.body.append(el);
		const menu = new Contextmenu<undefined, undefined>("cancel test");
		const ended = vi.fn();
		menu.bindContextmenu(el, undefined, undefined, () => {}, ended);

		fire(el, "touchstart", [at(el, 200, 100)], [at(el, 200, 100)]);
		fire(el, "touchmove", [at(el, 120, 100)], [at(el, 120, 100)]);
		fire(el, "touchcancel", [], [at(el, 120, 100)]);

		expect(ended).toHaveBeenCalledTimes(1);
		expect(ended.mock.calls[0].slice(0, 2)).toEqual([0, 0]);
	});
});

describe("a second finger", () => {
	it("opens the menu once, not again when the first finger's hold runs out", async () => {
		const {el, opened} = bound();
		fire(el, "touchstart", [at(el, 100, 100)], [at(el, 100, 100)]);
		const second = new Touch({
			identifier: 2,
			target: el,
			pageX: 150,
			pageY: 150,
			clientX: 150,
			clientY: 150,
		});
		fire(el, "touchstart", [at(el, 100, 100), second], [second]);
		await LONG_PRESS();

		expect(opened).toHaveBeenCalledTimes(1);
	});

	it("kills an in-flight reply swipe: no lift of either finger acts on it", () => {
		const el = document.createElement("div");
		document.body.append(el);
		const menu = new Contextmenu<undefined, undefined>("two-finger drag test");
		const opened = vi.spyOn(menu, "makemenu").mockImplementation(() => undefined);
		let replied = false;
		menu.bindContextmenu(
			el,
			undefined,
			undefined,
			() => {},
			(x) => {
				// The message row's rule: a drag ending past -40 replies.
				if (x < -40) replied = true;
			},
		);

		// Finger A swipes left, short of the reply threshold…
		fire(el, "touchstart", [at(el, 200, 100)], [at(el, 200, 100)]);
		fire(el, "touchmove", [at(el, 170, 100)], [at(el, 170, 100)]);
		// …finger B lands LEFT of A on the row (the two-finger menu), A lifts, B drifts left,
		// B lifts. B's drift is 140 - 160 = -20 from its landing, -60 from A's 200: only the
		// second reading would reply, so the gesture must stay suppressed to pass.
		const b = new Touch({
			identifier: 2,
			target: el,
			pageX: 160,
			pageY: 140,
			clientX: 160,
			clientY: 140,
		});
		fire(el, "touchstart", [at(el, 200, 100), b], [b]);
		fire(el, "touchend", [b], [at(el, 200, 100)]);
		// After A lifts, B is touches[0] and one finger is down again, but multitouch still
		// gates touchmove, so the drift is never measured.
		fire(el, "touchmove", [at(el, 140, 140)], [at(el, 140, 140)]);
		fire(el, "touchend", [], [at(el, 140, 140)]);

		expect(replied).toBe(false);
		expect(opened).toHaveBeenCalledTimes(1);
	});

	it("a drag after a cancel measures from the first finger's landing, not the second's", () => {
		const el = document.createElement("div");
		document.body.append(el);
		const menu = new Contextmenu<undefined, undefined>("two-finger cancel test");
		vi.spyOn(menu, "makemenu").mockImplementation(() => undefined);
		const ended = vi.fn();
		menu.bindContextmenu(el, undefined, undefined, () => {}, ended);

		// A lands at (200,100) and moves to (190,100) before B lands at (160,140). Code, not
		// arithmetic from a reviewer: a one-finger touchmove only sets lastx (x stays at A's
		// landing); the second touchstart re-seats x at touches[0], which is still A, at its
		// CURRENT (190,100). So the drift measured from B's lift is:
		//   re-seat at A's current position (x=190):  140 - 190 = -50   (the code)
		//   no re-seat (x still A's landing 200):      140 - 200 = -60
		//   seat at B's landing (x=160):               140 - 160 = -20
		fire(el, "touchstart", [at(el, 200, 100)], [at(el, 200, 100)]);
		fire(el, "touchmove", [at(el, 190, 100)], [at(el, 190, 100)]);
		const b = new Touch({
			identifier: 2,
			target: el,
			pageX: 160,
			pageY: 140,
			clientX: 160,
			clientY: 140,
		});
		fire(el, "touchstart", [at(el, 190, 100), b], [b]);
		// The system cancels the touch: multitouch clears, and a drag can measure again.
		fire(el, "touchcancel", [], [b]);
		// B is the only finger left and drifts to (140,140); its lift ends the drag.
		const b2 = new Touch({
			identifier: 2,
			target: el,
			pageX: 140,
			pageY: 140,
			clientX: 140,
			clientY: 140,
		});
		fire(el, "touchmove", [b2], [b2]);
		fire(el, "touchend", [], [b2]);

		// -50 is the re-seat at A's position when B landed (see above). The other mechanisms give
		// -60 (no re-seat) and -20 (seat at B), so this one value tells all three apart.
		expect(ended.mock.lastCall?.[0]).toBe(-50);
	});

	it("doesn't stick: the next one-finger swipe still replies", () => {
		const el = document.createElement("div");
		document.body.append(el);
		const menu = new Contextmenu<undefined, undefined>("two-finger release test");
		vi.spyOn(menu, "makemenu").mockImplementation(() => undefined);
		let replied = false;
		menu.bindContextmenu(
			el,
			undefined,
			undefined,
			() => {},
			(x) => {
				if (x < -40) replied = true;
			},
		);

		// A full two-finger gesture…
		fire(el, "touchstart", [at(el, 200, 100)], [at(el, 200, 100)]);
		const b = new Touch({
			identifier: 2,
			target: el,
			pageX: 220,
			pageY: 140,
			clientX: 220,
			clientY: 140,
		});
		fire(el, "touchstart", [at(el, 200, 100), b], [b]);
		fire(el, "touchend", [b], [at(el, 200, 100)]);
		fire(el, "touchend", [], [b]);
		// …then a fresh one-finger swipe past the threshold.
		fire(el, "touchstart", [at(el, 200, 100)], [at(el, 200, 100)]);
		fire(el, "touchmove", [at(el, 150, 100)], [at(el, 150, 100)]);
		fire(el, "touchend", [], [at(el, 150, 100)]);

		expect(replied).toBe(true);
	});
});

describe("sliders", () => {
	const rendered = (opts: {startVal?: () => number}) => {
		const menu = new Contextmenu<undefined, undefined>("slider test");
		menu.addSlider("Volume", () => {}, undefined, undefined, opts);
		const div = document.createElement("div");
		menu.buttons[0].makeContextHTML(undefined, undefined, div, [], new WeakSet());
		return div.querySelector("input")!;
	};

	it("start at 100 when there's no start value", () => {
		expect(rendered({}).value).toBe("100");
	});

	it("start at the given value", () => {
		expect(rendered({startVal: () => 30}).value).toBe("30");
	});
});

describe("LayeredEvent keyboard vs pointer positioning", () => {
	function makeButton() {
		const btn = document.createElement("button");
		btn.type = "button";
		btn.style.position = "fixed";
		btn.style.left = "140px";
		btn.style.top = "200px";
		btn.style.width = "32px";
		btn.style.height = "28px";
		document.body.append(btn);
		return btn;
	}

	afterEach(() => {
		document.body.replaceChildren();
	});

	it("anchors click events with detail === 0 (keyboard activation) to the trigger even with non-zero coordinates", async () => {
		const btn = makeButton();
		const rect = btn.getBoundingClientRect();
		const menu = new Contextmenu<undefined, undefined>("kbd-click");
		const opened = vi.spyOn(menu, "makemenu").mockImplementation(() => undefined);
		menu.bindContextmenu(btn, undefined, undefined, undefined, undefined, "left", "bottom");

		btn.dispatchEvent(
			new MouseEvent("click", {
				bubbles: true,
				cancelable: true,
				detail: 0,
				clientX: 75,
				clientY: 90,
			}),
		);
		await Promise.resolve();

		expect(opened).toHaveBeenCalledTimes(1);
		expect(opened.mock.calls[0].slice(0, 2)).toEqual([
			Math.max(1, Math.round(rect.left)),
			Math.round(rect.top),
		]);
	});

	it("keeps pointer coordinates for click events with detail >= 1 even at viewport (0, 0)", async () => {
		const btn = makeButton();
		const menu = new Contextmenu<undefined, undefined>("ptr-click-origin");
		const opened = vi.spyOn(menu, "makemenu").mockImplementation(() => undefined);
		menu.bindContextmenu(btn, undefined, undefined, undefined, undefined, "left", "top");

		btn.dispatchEvent(
			new MouseEvent("click", {bubbles: true, cancelable: true, detail: 1, clientX: 0, clientY: 0}),
		);
		await Promise.resolve();

		expect(opened).toHaveBeenCalledTimes(1);
		expect(opened.mock.calls[0].slice(0, 2)).toEqual([0, 0]);
	});

	it("keeps cursor coordinates on mouse contextmenu events whose detail is 0, and anchors (0, 0) keyboard contextmenu", async () => {
		const btn = makeButton();
		const rect = btn.getBoundingClientRect();
		const menu = new Contextmenu<undefined, undefined>("right-click");
		const opened = vi.spyOn(menu, "makemenu").mockImplementation(() => undefined);
		menu.bindContextmenu(btn, undefined, undefined, undefined, undefined, "right", "top");

		btn.dispatchEvent(
			new MouseEvent("contextmenu", {
				bubbles: true,
				cancelable: true,
				detail: 0,
				clientX: 250,
				clientY: 180,
			}),
		);
		await Promise.resolve();
		expect(opened).toHaveBeenCalledTimes(1);
		expect(opened.mock.calls[0].slice(0, 2)).toEqual([250, 180]);

		btn.dispatchEvent(
			new MouseEvent("contextmenu", {
				bubbles: true,
				cancelable: true,
				detail: 0,
				clientX: 0,
				clientY: 0,
			}),
		);
		await Promise.resolve();
		expect(opened).toHaveBeenCalledTimes(2);
		expect(opened.mock.calls[1].slice(0, 2)).toEqual([
			Math.max(1, Math.round(rect.left)),
			Math.round(rect.bottom),
		]);
	});
});

describe("a menu opened by the menu key", () => {
	afterEach(() => {
		Contextmenu.declareMenu();
		document.body.replaceChildren();
	});

	function mount(html: string) {
		document.body.innerHTML = html;
		const row = document.getElementById("row")!;
		const menu = new Contextmenu<undefined, undefined>("key test");
		menu.addButton("item", () => {});
		menu.bindContextmenu(row, undefined, undefined);
		return {row, menu};
	}
	const ROW = `<div id="row" tabindex="0">Alice\n <b>bot</b></div>`;
	const key = (name: string) =>
		(document.activeElement ?? document.body).dispatchEvent(
			new KeyboardEvent("keydown", {key: name, bubbles: true, cancelable: true}),
		);
	/** Presses the menu key on `target`, and gives the menu that opens. */
	async function openByKey(target: HTMLElement) {
		target.focus();
		key("ContextMenu");
		return openAt(target);
	}
	async function openAt(target: HTMLElement) {
		const place = {bubbles: true, cancelable: true, button: -1, clientX: 9, clientY: 9};
		target.dispatchEvent(new PointerEvent("contextmenu", place));
		await Promise.resolve();
		return document.querySelector<HTMLElement>(".contextmenu:not(.removeElm)")!;
	}
	const focusIn = (element: HTMLElement) => element.contains(document.activeElement);

	it("takes the focus and the name of what it is for, and gives the focus back on Escape", async () => {
		const {row} = mount(ROW);
		const div = await openByKey(row);
		expect(document.activeElement).toBe(div);
		expect(div.getAttribute("aria-label")).toBe("Alice bot");
		key("Escape");
		expect(div.matches(".removeElm")).toBe(true);
		expect(document.activeElement).toBe(row);
	});

	it("is not taken for one that a long touch opens, whose event looks the same", async () => {
		const {row} = mount(ROW);
		expect(focusIn(await openByKey(row))).toBe(true);
		row.focus();
		row.dispatchEvent(new PointerEvent("pointerdown", {bubbles: true, pointerType: "touch"}));
		expect(focusIn(await openAt(row))).toBe(false);
		expect(document.activeElement).toBe(row);
	});

	it("cuts a long name short", async () => {
		const {row} = mount(ROW);
		row.setAttribute("aria-label", "long ".repeat(100));
		expect((await openByKey(row)).getAttribute("aria-label")!.length).toBeLessThan(100);
	});

	it("cuts a name between characters, not inside an emoji", async () => {
		const {row} = mount(ROW);
		row.setAttribute("aria-label", "a".repeat(79) + "👩‍👩‍👧 and more");
		expect((await openByKey(row)).getAttribute("aria-label")).toBe("a".repeat(79) + "👩‍👩‍👧…");
	});

	it("takes its name from the text where the label is empty", async () => {
		const {row} = mount(ROW);
		row.setAttribute("aria-label", "");
		row.textContent = "general";
		expect((await openByKey(row)).getAttribute("aria-label")).toBe("general");
	});

	it("gives the focus back when a scroll closes it", async () => {
		const {row} = mount(ROW);
		const div = await openByKey(row);
		row.dispatchEvent(new WheelEvent("wheel", {bubbles: true}));
		expect(div.matches(".removeElm")).toBe(true);
		expect(document.activeElement).toBe(row);
	});

	it("keeps a held Enter on an item from the element the focus goes back to", async () => {
		const {row} = mount(ROW);
		const div = await openByKey(row);
		key("Enter"); // a new press, which ends the guard on the key that opened the menu
		div.querySelector("button")!.click();
		expect(document.activeElement).toBe(row);
		const held = {key: "Enter", repeat: true, bubbles: true, cancelable: true};
		expect(row.dispatchEvent(new KeyboardEvent("keydown", held))).toBe(false);
	});

	it("gives the focus back to the button in its row that had it", async () => {
		mount(`<div id="row"><button>open</button></div>`);
		const button = document.querySelector("button")!;
		await openByKey(button);
		key("Escape");
		expect(document.activeElement).toBe(button);
	});

	it("closes on Escape over settings, but not under a dialog opened since", async () => {
		const {row} = mount(`<div class="background">${ROW}</div>`);
		const div = await openByKey(row);
		const dialog = document.createElement("div");
		dialog.classList.add("background");
		document.body.append(dialog);
		key("Escape");
		expect(div.matches(".removeElm")).toBe(false);
		dialog.remove();
		key("Escape");
		expect(div.matches(".removeElm")).toBe(true);
		expect(document.activeElement).toBe(row);
	});

	it("gives the focus to what opened the panel that its menu has closed", async () => {
		const {row} = mount(`<button id="pins">pins</button><div id="panel">${ROW}</div>`);
		const [pins, panel] = ["pins", "panel"].map((id) => document.getElementById(id)!);
		pins.focus();
		Contextmenu.declareMenu(panel);
		enterPanel(panel, () => pins);
		const div = await openByKey(row);
		expect(document.activeElement).toBe(div);
		key("Escape");
		expect(document.activeElement).toBe(pins);
	});

	it("gives the focus to the row that has taken the place of its own", async () => {
		const {row, menu} = mount(ROW);
		const next = row.cloneNode(true) as HTMLElement;
		menu.findRebuilt = () => next;
		await openByKey(row);
		row.replaceWith(next);
		key("Escape");
		expect(document.activeElement).toBe(next);
	});

	it("returns focus to a rebuilt server icon when Guild.contextmenu closes on Escape", async () => {
		const host = document.createElement("div");
		document.body.append(host);
		const makeIcon = (label: string) => {
			const wrap = document.createElement("div");
			const icon = document.createElement("div");
			icon.classList.add("blankserver", "servericon");
			icon.setAttribute("role", "button");
			icon.tabIndex = 0;
			icon.setAttribute("aria-label", label);
			wrap.append(icon);
			return {wrap, icon};
		};
		const first = makeIcon("Book club");
		host.append(first.wrap);
		const guild = Object.assign(Object.create(Guild.prototype), {
			id: "guild-rebuilt-1",
			properties: {name: "Book club"},
			HTMLicon: first.wrap,
			member: {hasPermission: () => false},
			owner: {
				user: {id: "me"},
				lookingguild: null,
				headers: {},
				info: {api: "http://rebuilt.test/api/v9"},
				perminfo: {},
			},
			channels: [],
			roles: [],
			owner_id: "other",
			hasPermission: () => false,
		});
		Guild.contextmenu.bindContextmenu(first.icon, guild, undefined);
		try {
			await openByKey(first.icon);
			const second = makeIcon("Book club renamed");
			first.wrap.replaceWith(second.wrap);
			guild.HTMLicon = second.wrap;
			key("Escape");
			expect(document.activeElement).toBe(second.icon);

			// If the guild's HTMLicon is disconnected (e.g. removed from the rail), findRebuilt
			// returns undefined rather than attempting to focus a detached element.
			Guild.contextmenu.bindContextmenu(second.icon, guild, undefined);
			expect(await openByKey(second.icon)).not.toBeNull();
			const detached = makeIcon("Detached server");
			const detachedFocus = vi.spyOn(detached.icon, "focus");
			second.wrap.remove();
			guild.HTMLicon = detached.wrap;
			expect(Guild.contextmenu.findRebuilt?.(second.icon, guild)).toBeUndefined();
			key("Escape");
			expect(Contextmenu.currentmenu).toBe("");
			expect(document.querySelector(".contextmenu:not(.removeElm)")).toBeNull();
			expect(document.activeElement).not.toBe(detached.icon);
			expect(detachedFocus).not.toHaveBeenCalled();
		} finally {
			while (Contextmenu.currentmenu) Contextmenu.declareMenu();
			host.remove();
		}
	});

	it("Channel.contextmenu.findRebuilt restores focus to the active control or rebuilt forum post", async () => {
		const host = document.createElement("div");
		document.body.append(host);
		const makeChannelRow = (container: HTMLElement) => {
			container.innerHTML = "";
			const openBtn = document.createElement("button");
			openBtn.classList.add("channelbutton");
			openBtn.textContent = "general";
			const editBtn = document.createElement("button");
			editBtn.classList.add("channelAction");
			editBtn.setAttribute("aria-label", "Edit channel");
			editBtn.textContent = "Edit";
			const threads = document.createElement("div");
			threads.classList.add("threads");
			const childBtn = document.createElement("button");
			childBtn.classList.add("channelbutton");
			childBtn.textContent = "sub-thread";
			threads.append(childBtn);
			container.append(openBtn, editBtn, threads);
			return {openBtn, editBtn, childBtn};
		};
		const rowDiv = document.createElement("div");
		rowDiv.classList.add("channel");
		host.append(rowDiv);
		const firstControls = makeChannelRow(rowDiv);
		const channel = Object.assign(Object.create(Channel.prototype), {
			id: "chan-rebuilt-1",
			type: 0,
			name: "general",
			html: new WeakRef(rowDiv),
			owner: {
				id: "g1",
				member: {hasPermission: () => false},
				localuser: {user: {id: "me"}, headers: {}, info: {api: "http://rebuilt.test/api/v9"}},
				info: {api: "http://rebuilt.test/api/v9"},
			},
			hasPermission: () => false,
			isThread: () => false,
			isForum: () => false,
		});
		Channel.contextmenu.bindContextmenu(rowDiv, channel, undefined);
		try {
			// Opening on the secondary button should return focus to that rebuilt button, not .channelbutton.
			const menu1 = await openByKey(firstControls.editBtn);
			expect(document.activeElement).toBe(menu1);
			const rebuiltControls = makeChannelRow(rowDiv);
			key("Escape");
			expect(document.activeElement).toBe(rebuiltControls.editBtn);

			// Opening on a rebuilt forum post row should return focus to the rebuilt post, not sidebar html.
			const post1 = document.createElement("div");
			post1.classList.add("forumPostBody");
			post1.dataset.post = channel.id;
			post1.tabIndex = 0;
			post1.textContent = "Post title";
			host.append(post1);
			Channel.contextmenu.bindContextmenu(post1, channel, undefined);
			const menu2 = await openByKey(post1);
			expect(document.activeElement).toBe(menu2);
			const post2 = document.createElement("div");
			post2.classList.add("forumPostBody");
			post2.dataset.post = channel.id;
			post2.tabIndex = 0;
			post2.textContent = "Post title updated";
			post1.replaceWith(post2);
			key("Escape");
			expect(document.activeElement).toBe(post2);

			// Forum post lookup scopes to #scrollWrap when present, ignoring stray matches outside it.
			const stray = document.createElement("div");
			stray.classList.add("forumPostBody");
			stray.dataset.post = channel.id;
			stray.tabIndex = 0;
			const scrollWrap = document.createElement("div");
			scrollWrap.id = "scrollWrap";
			const postInWrap1 = document.createElement("div");
			postInWrap1.classList.add("forumPostBody");
			postInWrap1.dataset.post = channel.id;
			postInWrap1.tabIndex = 0;
			scrollWrap.append(postInWrap1);
			host.prepend(stray);
			host.append(scrollWrap);
			Channel.contextmenu.bindContextmenu(postInWrap1, channel, undefined);
			const menu3 = await openByKey(postInWrap1);
			expect(document.activeElement).toBe(menu3);
			const postInWrap2 = document.createElement("div");
			postInWrap2.classList.add("forumPostBody");
			postInWrap2.dataset.post = channel.id;
			postInWrap2.tabIndex = 0;
			postInWrap1.replaceWith(postInWrap2);
			key("Escape");
			expect(document.activeElement).toBe(postInWrap2);

			// The byClass fallback strips transient state classes (e.g. active/unread) so a
			// control without aria-label or id still regains focus when its state classes change.
			const makeStatefulRow = (container: HTMLElement, extraClasses: string[]) => {
				container.innerHTML = "";
				const openBtn = document.createElement("button");
				openBtn.classList.add("channelbutton");
				const secondaryBtn = document.createElement("button");
				secondaryBtn.classList.add("channelAction", ...extraClasses);
				container.append(openBtn, secondaryBtn);
				return {openBtn, secondaryBtn};
			};
			const beforeState = makeStatefulRow(rowDiv, ["active", "unread"]);
			const menu4 = await openByKey(beforeState.secondaryBtn);
			expect(document.activeElement).toBe(menu4);
			const afterState = makeStatefulRow(rowDiv, ["muted"]);
			key("Escape");
			expect(document.activeElement).toBe(afterState.secondaryBtn);
		} finally {
			while (Contextmenu.currentmenu) Contextmenu.declareMenu();
			host.remove();
		}
	});

	it("Escape closes a profile panel opened over Settings before closing Settings", async () => {
		const settings = new Settings("User Settings");
		settings.addButton("Profile");
		settings.show();
		const settingsBg = settings.html!;
		const trigger = document.createElement("button");
		trigger.textContent = "Alice";
		settingsBg.append(trigger);
		const profile = document.createElement("div");
		profile.classList.add("profile");
		document.body.append(profile);
		try {
			trigger.focus();
			Contextmenu.declareMenu(profile);
			enterPanel(profile, () => trigger);
			expect(document.activeElement).toBe(profile);

			await userEvent.keyboard("{Escape}");
			expect(profile.matches(".removeElm")).toBe(true);
			expect(document.activeElement).toBe(trigger);
			expect(settingsBg.matches(".bgRemove")).toBe(false);

			await userEvent.keyboard("{Escape}");
			expect(settingsBg.matches(".bgRemove")).toBe(true);
		} finally {
			while (Contextmenu.currentmenu) Contextmenu.declareMenu();
			profile.remove();
			settingsBg.remove();
		}
	});
});
