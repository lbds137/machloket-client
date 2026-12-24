import {afterEach, beforeAll, describe, expect, it, vi} from "vitest";

// The app's modules import each other in cycles that evaluate correctly only in the entry's
// order (index.ts imports localuser first).
await import("./localuser");
const {Dialog, Settings} = await import("./settings");
const {I18n} = await import("./i18n");

beforeAll(() => I18n.done);
afterEach(() => {
	document.querySelectorAll(".background, .opener").forEach((e) => e.remove());
	// Ends whatever a closed dialog still ignores of its key press.
	key("keydown", "Escape");
});

/** A key event where the browser would send it: at the focused element. */
function key(type: "keydown" | "keyup", name: string, repeat = false) {
	const event = new KeyboardEvent(type, {key: name, repeat, bubbles: true, cancelable: true});
	(document.activeElement ?? document.body).dispatchEvent(event);
	return event;
}

function opener(parent: HTMLElement = document.body) {
	const button = document.createElement("button");
	button.className = "opener";
	button.textContent = "Open";
	parent.append(button);
	button.focus();
	expect(document.activeElement).toBe(button);
	return button;
}

const shown = (dialog: InstanceType<typeof Dialog>) => dialog.background.deref()!;

describe("a dialog's role and name", () => {
	it("are on the element that gets the focus", () => {
		const dialog = new Dialog("Delete it?");
		dialog.show();

		expect(document.activeElement).toBe(shown(dialog));
		expect(shown(dialog).getAttribute("role")).toBe("dialog");
		expect(shown(dialog).getAttribute("aria-label")).toBe("Delete it?");
	});

	it("without a name of its own, it takes its title's", () => {
		const dialog = new Dialog("");
		dialog.options.addText("Some text first");
		dialog.options.addTitle("Create an invite");
		dialog.show();

		expect(shown(dialog).getAttribute("aria-label")).toBe("Create an invite");
	});

	it("takes the title of a form in it", () => {
		const dialog = new Dialog("");
		dialog.options.addForm("Report a bug", () => {}).addTextInput("What", "what");
		dialog.show();

		expect(shown(dialog).getAttribute("aria-label")).toBe("Report a bug");
	});

	it("without any title, it takes its first text", () => {
		const dialog = new Dialog("");
		dialog.options.addText("Something went wrong");
		dialog.options.addButtonInput("", "OK", () => {});
		dialog.show();

		expect(shown(dialog).getAttribute("aria-label")).toBe("Something went wrong");
	});

	it("one that comes unasked is an alert", () => {
		const dialog = new Dialog("It is gone", {alert: true});
		dialog.show();

		expect(shown(dialog).getAttribute("role")).toBe("alertdialog");
	});
});

describe("closing a dialog gives focus back to what opened it", () => {
	const ways: Record<string, (dialog: InstanceType<typeof Dialog>) => void> = {
		Escape: () => key("keydown", "Escape"),
		"a click beside it": (dialog) => shown(dialog).click(),
		"its own button": (dialog) => void dialog.hide(),
	};
	for (const [way, close] of Object.entries(ways)) {
		it(`by ${way}`, () => {
			const button = opener();
			const dialog = new Dialog("Sure?");
			dialog.show();

			close(dialog);

			expect(document.activeElement).toBe(button);
		});
	}

	it("not when focus has moved to a dialog on top", () => {
		opener();
		const first = new Dialog("First");
		first.show();
		const second = new Dialog("Second");
		second.show();

		void first.hide();

		expect(document.activeElement).toBe(shown(second));
	});

	it("through a dialog that closed in between", () => {
		const button = opener();
		const first = new Dialog("First");
		first.show();
		const second = new Dialog("Second");
		second.show();
		void first.hide();

		void second.hide();

		expect(document.activeElement).toBe(button);
	});

	it("or to the page it was on, once the opener is gone", () => {
		const page = new Dialog("Page");
		const button = opener(page.show());
		const dialog = new Dialog("Delete it?");
		dialog.show();
		button.remove();

		void dialog.hide();

		expect(document.activeElement).toBe(shown(page));
	});

	it("or to the topmost page, once a menu's button outside it is gone", () => {
		new Dialog("Beneath").show();
		const page = new Dialog("Page");
		page.show();
		const button = opener();
		const dialog = new Dialog("Delete it?");
		dialog.show();
		button.remove();

		void dialog.hide();

		expect(document.activeElement).toBe(shown(page));
	});

	it("or to the page on show, when nothing had it", () => {
		const page = new Dialog("Page");
		page.show();
		shown(page).blur();
		const dialog = new Dialog("It is gone", {alert: true});
		dialog.show();

		void dialog.hide();

		expect(document.activeElement).toBe(shown(page));
	});

	it("with the caret where it was in the text", () => {
		const box = document.createElement("div");
		box.className = "opener";
		box.contentEditable = "true";
		box.textContent = "a draft";
		document.body.append(box);
		box.focus();
		getSelection()!.collapse(box.firstChild, 4);
		const dialog = new Dialog("Too long");
		dialog.show();

		void dialog.hide();

		expect(document.activeElement).toBe(box);
		const {anchorNode, anchorOffset} = getSelection()!;
		expect([anchorNode, anchorOffset]).toEqual([box.firstChild, 4]);
	});

	it("each time it is shown", () => {
		const [one, two] = [opener(), opener()];
		const dialog = new Dialog("Sure?");
		one.focus();
		dialog.show();
		void dialog.hide();
		expect(document.activeElement).toBe(one);

		two.focus();
		dialog.show();
		void dialog.hide();

		expect(document.activeElement).toBe(two);
	});
});

describe("a settings page", () => {
	function page() {
		const settings = new Settings("Settings");
		settings.addButton("Page");
		settings.show();
		return settings;
	}

	it("gives the focus back to what opened it", () => {
		const button = opener();
		page();
		expect(document.activeElement).not.toBe(button);

		key("keydown", "Escape");
		key("keyup", "Escape");
		expect(document.activeElement).toBe(button);
	});

	it("leaves the focus where it has moved on to", () => {
		opener();
		const settings = page();
		const elsewhere = opener();
		settings.hide();
		expect(document.activeElement).toBe(elsewhere);
	});
});

describe("the key press that closed a dialog", () => {
	it("doesn't close the settings page behind it", () => {
		const settings = new Settings("Settings");
		settings.addButton("Page");
		settings.show();
		const page = document.querySelector<HTMLElement>(".menu.background")!;
		const hide = vi.spyOn(settings, "hide");
		opener(page);
		new Dialog("Sure?").show();

		key("keydown", "Escape");
		key("keyup", "Escape");
		expect(hide).not.toHaveBeenCalled();

		// The next press is a new one.
		key("keydown", "Escape");
		key("keyup", "Escape");
		expect(hide).toHaveBeenCalledOnce();
	});

	it("held down, doesn't close the dialog beneath", () => {
		const below = new Dialog("Below");
		below.show();
		const above = new Dialog("Above");
		above.show();

		key("keydown", "Escape");
		key("keydown", "Escape", true);

		expect(shown(above).classList).toContain("removeElm");
		expect(shown(below).classList).not.toContain("removeElm");
	});

	it("stays ignored when another key goes down before it is let go", () => {
		const button = opener();
		const seen = vi.fn();
		button.addEventListener("keyup", seen);
		const dialog = new Dialog("Sure?");
		dialog.show();
		void dialog.hide();

		key("keydown", "Shift");
		key("keyup", "Enter");
		expect(seen).not.toHaveBeenCalled();

		key("keyup", "Shift");
		expect(seen).toHaveBeenCalledOnce();
	});

	it("doesn't reach what it was opened from, as Enter in the composer would", () => {
		const button = opener();
		const seen = vi.fn();
		button.addEventListener("keyup", seen);
		const dialog = new Dialog("Sure?");
		dialog.show();

		void dialog.hide();
		key("keyup", "Enter");
		expect(seen).not.toHaveBeenCalled();

		key("keydown", "Enter");
		key("keyup", "Enter");
		expect(seen).toHaveBeenCalledOnce();
	});
});

it("a double click beside a dialog closes it once", () => {
	const dialog = new Dialog("Sure?");
	dialog.onhide = vi.fn();
	dialog.show();

	shown(dialog).click();
	shown(dialog).click();

	expect(dialog.onhide).toHaveBeenCalledOnce();
});
