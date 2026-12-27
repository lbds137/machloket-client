import {afterEach, expect, it, onTestFinished, vi} from "vitest";

// The app's modules import each other in cycles that evaluate correctly only in the entry's order.
await import("../localuser");
const {I18n} = await import("../i18n");
const {actAsButton, actAsRow, focusOpenChannel} = await import("./viewKeys");
const {enterFromTrigger, enterPanel, leavePanel, namePanel} = await import("./panelFocus");
const {setServerHeader} = await import("./serverHeader");
const {Contextmenu} = await import("../contextmenu");
const {resetHeldKeyForTests} = await import("./heldKey");

function mount(html: string) {
	const host = document.createElement("div");
	host.innerHTML = html;
	document.body.append(host);
	onTestFinished(() => host.remove());
	return host;
}

const press = (element: Element, key: string, init: KeyboardEventInit = {}) =>
	element.dispatchEvent(
		new KeyboardEvent("keydown", {key, bubbles: true, cancelable: true, ...init}),
	);

afterEach(() => {
	resetHeldKeyForTests();
});

it("a row leaves the keys of the links and buttons in it alone", () => {
	const host = mount(`<div id="row"><a href="#x">link</a></div>`);
	const row = host.firstElementChild as HTMLElement;
	const open = vi.fn();
	row.onclick = open;
	actAsButton(row);

	press(row.querySelector("a")!, "Enter");
	expect(open).not.toHaveBeenCalled();
	press(row, "Enter");
	expect(open).toHaveBeenCalledTimes(1);
	press(row, "Enter", {repeat: true});
	expect(open).toHaveBeenCalledTimes(1);
});

it("a row with links of its own opens with Enter, not Space, and isn't a button", () => {
	const row = mount(`<div><a href="#x">link</a></div>`).firstElementChild as HTMLElement;
	const open = vi.fn();
	row.onclick = open;
	actAsRow(row, "article", "someone: hello");

	expect(row.getAttribute("role")).toBe("article");
	expect(row.getAttribute("aria-label")).toBe("someone: hello");
	press(row, " ");
	press(row.querySelector("a")!, "Enter");
	expect(open).not.toHaveBeenCalled();
	press(row, "Enter");
	expect(open).toHaveBeenCalledTimes(1);
});

it("a panel hands the focus back only if it still has it", () => {
	const host = mount(`<button>open</button><input /><div></div><div></div>`);
	const [opener, elsewhere, panel, panel2] = [...host.children] as HTMLElement[];
	enterPanel(panel, () => opener);
	expect(document.activeElement).toBe(panel);
	elsewhere.focus();
	leavePanel(panel);
	expect(document.activeElement).toBe(elsewhere);

	opener.focus();
	enterPanel(panel2, () => opener);
	press(panel2, "Escape");
	expect(panel2.isConnected).toBe(false);
	expect(document.activeElement).toBe(opener);
});

it("leavePanel removes the document keydown listener immediately without waiting for a keypress", () => {
	const host = mount(`<button>open</button><div></div>`);
	const [opener, panel] = [...host.children] as HTMLElement[];
	const addSpy = vi.spyOn(document, "addEventListener");
	const removeSpy = vi.spyOn(document, "removeEventListener");
	onTestFinished(() => {
		addSpy.mockRestore();
		removeSpy.mockRestore();
	});

	enterPanel(panel, () => opener);
	const added = addSpy.mock.calls.filter(
		([type, , capture]) => type === "keydown" && capture === true,
	);
	expect(added).toHaveLength(1);
	const listener = added[0][1];

	leavePanel(panel);
	expect(removeSpy).toHaveBeenCalledWith("keydown", listener, true);
});

it("setServerHeader tracks aria-expanded while the server menu is open", () => {
	const host = mount(`<div id="servertd">Guild</div>`);
	const header = host.firstElementChild as HTMLElement;
	let menu!: HTMLDivElement;
	setServerHeader((h) => {
		expect(h).toBe(header);
		menu = document.createElement("div");
		document.body.append(menu);
		Contextmenu.declareMenu(menu);
		return menu;
	});
	onTestFinished(() => {
		Contextmenu.declareMenu();
		menu?.remove();
	});

	expect(header.getAttribute("aria-expanded")).toBe("false");
	header.click();
	expect(header.getAttribute("aria-expanded")).toBe("true");

	Contextmenu.declareMenu();
	expect(header.getAttribute("aria-expanded")).toBe("false");

	// Closing via Escape (through enterPanel -> closeMenuInFront -> closeMenu) resets aria-expanded.
	header.click();
	enterPanel(menu, () => header);
	expect(header.getAttribute("aria-expanded")).toBe("true");
	press(menu, "Escape");
	expect(header.getAttribute("aria-expanded")).toBe("false");

	// Replacing the open menu with another context menu also resets aria-expanded.
	header.click();
	expect(header.getAttribute("aria-expanded")).toBe("true");
	const other = document.createElement("div");
	document.body.append(other);
	onTestFinished(() => other.remove());
	Contextmenu.declareMenu(other);
	expect(header.getAttribute("aria-expanded")).toBe("false");

	// Opening again then clearing the server header removes aria-expanded and keeps it gone on close.
	header.click();
	expect(header.getAttribute("aria-expanded")).toBe("true");
	setServerHeader();
	expect(header.getAttribute("aria-expanded")).toBeNull();
	Contextmenu.declareMenu();
	expect(header.getAttribute("aria-expanded")).toBeNull();
});

it("a late close from a previous setServerHeader arming does not reset aria-expanded", () => {
	const host = mount(`<div id="servertd">Guild</div>`);
	const header = host.firstElementChild as HTMLElement;
	const menus: HTMLDivElement[] = [];
	const makeOpen =
		(keepPrev = false) =>
		() => {
			const m = document.createElement("div");
			document.body.append(m);
			menus.push(m);
			Contextmenu.declareMenu(m, keepPrev);
			return m;
		};
	onTestFinished(() => {
		while (Contextmenu.currentmenu) Contextmenu.declareMenu();
		for (const m of menus) m.remove();
		setServerHeader();
	});

	// Arming 1 opens menu1, then arming 2 replaces the header handler and opens menu2 while menu1
	// is still open (stacked). Closing menu1 late must not reset aria-expanded for menu2.
	setServerHeader(makeOpen(false));
	header.click();
	const menu1 = menus[0];
	expect(header.getAttribute("aria-expanded")).toBe("true");

	setServerHeader(makeOpen(true));
	expect(header.getAttribute("aria-expanded")).toBe("false");
	header.click();
	const menu2 = menus[1];
	expect(header.getAttribute("aria-expanded")).toBe("true");

	Contextmenu.closeMenu(menu1);
	expect(header.getAttribute("aria-expanded")).toBe("true");

	Contextmenu.closeMenu(menu2);
	expect(header.getAttribute("aria-expanded")).toBe("false");
});

it("namePanel switches cleanly between aria-label and aria-labelledby", () => {
	const host = mount(`<div></div>`);
	const panel = host.firstElementChild as HTMLElement;

	namePanel(panel, "First name");
	expect(panel.getAttribute("role")).toBe("dialog");
	expect(panel.getAttribute("aria-label")).toBe("First name");
	expect(panel.getAttribute("aria-labelledby")).toBeNull();

	namePanel(panel, {labelledBy: "heading-1"});
	expect(panel.getAttribute("role")).toBe("dialog");
	expect(panel.getAttribute("aria-labelledby")).toBe("heading-1");
	expect(panel.getAttribute("aria-label")).toBeNull();

	namePanel(panel, "Back to label");
	expect(panel.getAttribute("aria-label")).toBe("Back to label");
	expect(panel.getAttribute("aria-labelledby")).toBeNull();
});

it("enterFromTrigger walks to outer panel opener without overwriting aria-label", () => {
	const host = mount(
		`<button id="outer-opener">open</button><div id="outer"><button id="inner-trigger">inside</button></div><div id="popup"></div>`,
	);
	const outerOpener = host.querySelector<HTMLElement>("#outer-opener")!;
	const outer = host.querySelector<HTMLElement>("#outer")!;
	const innerTrigger = host.querySelector<HTMLElement>("#inner-trigger")!;
	const popup = host.querySelector<HTMLElement>("#popup")!;

	enterPanel(outer, () => outerOpener);
	innerTrigger.focus();
	enterFromTrigger(popup, innerTrigger);
	expect(popup.getAttribute("aria-label")).toBeNull();
	expect(document.activeElement).toBe(popup);

	// Closing outer removes innerTrigger; Escape on popup returns focus to outerOpener.
	leavePanel(outer);
	outer.remove();
	press(popup, "Escape");
	expect(popup.isConnected).toBe(false);
	expect(document.activeElement).toBe(outerOpener);
});

it("Escape closes a panel the focus has left, and leaves the focus alone", () => {
	const host = mount(`<button>open</button><input /><div></div>`);
	const [opener, elsewhere, panel] = [...host.children] as HTMLElement[];
	enterPanel(panel, () => opener);
	elsewhere.focus();
	press(elsewhere, "Escape");
	expect(panel.isConnected).toBe(false);
	expect(document.activeElement).toBe(elsewhere);
	// Gone, it takes no more keys.
	expect(press(elsewhere, "Escape")).toBe(true);
});

it.each([
	[
		"the open channel",
		`<button>a</button><div class="viewChannel"><button id="want">b</button></div>`,
	],
	[
		"the category it is folded into",
		`<button>a</button><div><button id="want">cat</button><div class="channels" inert><div class="viewChannel"><button>b</button></div></div></div>`,
	],
	["the first row if none is open", `<button id="want">a</button><button>b</button>`],
])("the focus goes to %s", (_, rows) => {
	mount(`<div id="channels">${rows}</div>`);
	focusOpenChannel();
	expect(document.activeElement?.id).toBe("want");
});

it("a panel that comes late leaves the focus where it went meanwhile", () => {
	const host = mount("<button>opener</button><button>elsewhere</button><div></div>");
	const [opener, elsewhere, panel] = [...host.children] as HTMLElement[];
	elsewhere.focus();
	enterPanel(panel, () => opener);
	expect(document.activeElement).toBe(elsewhere);
	press(elsewhere, "Escape");
	expect(panel.isConnected).toBe(false);
	expect(document.activeElement).toBe(elsewhere);
});

it("a button whose name has no text leaves the names after it alone", () => {
	const log = vi.spyOn(console, "error").mockImplementation(() => {});
	onTestFinished(() => log.mockRestore());
	const host = mount(
		`<button i18n-label="no.such"></button><button i18n-label="pins.open"></button>`,
	);
	I18n.translatePage();
	expect(host.lastElementChild?.getAttribute("aria-label")).toBe(I18n.pins.open());
});
