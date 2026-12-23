import {afterEach, expect, it, onTestFinished, vi} from "vitest";

// The app's modules import each other in cycles that evaluate correctly only in the entry's order.
await import("../localuser");
const {I18n} = await import("../i18n");
const {actAsButton, actAsRow, focusOpenChannel} = await import("./viewKeys");
const {enterPanel, leavePanel} = await import("./panelFocus");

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
	document.dispatchEvent(new KeyboardEvent("keyup", {key: "Enter", bubbles: true}));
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
	const host = mount(`<button>open</button><input /><div></div>`);
	const [opener, elsewhere, panel] = [...host.children] as HTMLElement[];
	enterPanel(panel, () => opener);
	expect(document.activeElement).toBe(panel);
	elsewhere.focus();
	leavePanel(panel);
	expect(document.activeElement).toBe(elsewhere);

	panel.focus();
	press(panel, "Escape");
	expect(panel.isConnected).toBe(false);
	expect(document.activeElement).toBe(opener);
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
