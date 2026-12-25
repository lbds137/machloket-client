import {expect, it} from "vitest";

// The app's modules import each other in cycles that evaluate correctly only in the entry's
// order (index.ts imports localuser first).
await import("./localuser");
const {RoleList} = await import("./role");
const {Dialog, Settings} = await import("./settings");
const {User} = await import("./user");
const {I18n} = await import("./i18n");
await I18n.done;

const emptyRef = {deref: () => undefined} as unknown as WeakRef<HTMLDivElement>;

it("an Options whose container was collected still opens a sub-form", () => {
	const options = new Dialog("").options;
	options.container = emptyRef;

	let form;
	expect(() => {
		form = options.addSubForm("Sub", () => {});
	}).not.toThrow();
	expect(options.subOptions).toBe(form);
});

it("a sub-form opened after the container was collected has working controls", () => {
	const options = new Dialog("").options;
	options.container = emptyRef;

	const form = options.addSubForm("Sub", () => {});
	const checkbox = form.addCheckboxInput("label", "name", {initState: false});
	expect(() => checkbox.setState(true)).not.toThrow();
	expect(checkbox.value).toBe(true);

	const html = options.generateHTML();
	expect(html.textContent).toContain("Sub");
});

it("a rendered Options opens its sub-form in the page it rendered, not off-page", () => {
	const options = new Dialog("").options;
	const html = options.generateHTML();
	document.body.append(html);
	try {
		const container = options.container.deref();
		expect(container?.isConnected).toBe(true);

		const form = options.addSubForm("Sub", () => {});

		// The sub-form's name goes in the title, outside the container; its body is its own
		// Options' container, which must land inside the page's container.
		const formBody = form.options.container.deref();
		expect(formBody?.isConnected).toBe(true);
		expect(container?.contains(formBody!)).toBe(true);
	} finally {
		html.remove();
	}
});

it("an Options rendered and then dropped still opens a sub-form", () => {
	const options = new Dialog("").options;
	options.generateHTML();
	options.container = emptyRef;

	expect(() => {
		options.addSubForm("Sub", () => {});
	}).not.toThrow();
});

it("a settings menu marks the row of the page on show, and only that one", () => {
	const settings = new Settings("Settings");
	settings.addButton("First");
	settings.addButton("Second");
	settings.show();
	try {
		const rows = [...document.querySelectorAll<HTMLElement>(".settingbuttons .SettingsButton")];
		const marks = () => rows.map((row) => row.getAttribute("aria-current"));
		expect(rows.map((row) => row.textContent)).toEqual(["First", "Second"]);

		rows[0].click();
		expect(marks()).toEqual(["true", null]);
		rows[1].click();
		expect(marks()).toEqual([null, "true"]);
	} finally {
		document.querySelectorAll(".background").forEach((e) => e.remove());
	}
});

it("Options.addContainerClass persists across initial render and parent re-renders", () => {
	const parent = new Dialog("").options;
	const child = parent.addOptions("Child");
	child.addContainerClass("permGrid", "extraClass");

	// First real render of parent (child was added while parent was still detached).
	const html = parent.generateHTML();
	document.body.append(html);
	try {
		expect(child.container.deref()?.classList.contains("permGrid")).toBe(true);
		expect(child.container.deref()?.classList.contains("extraClass")).toBe(true);

		// Sub-menu round-trip re-renders parent's container and every child Options.
		parent.addSubOptions("Sub");
		parent.returnFromSub();

		const afterSub = child.container.deref();
		expect(afterSub?.isConnected).toBe(true);
		expect(afterSub?.classList.contains("permGrid")).toBe(true);
		expect(afterSub?.classList.contains("extraClass")).toBe(true);
	} finally {
		html.remove();
	}
});

it("User.makeSelector keeps expandButtons on its buttons container across a parent re-render", async () => {
	const dialog = new Dialog("");
	dialog.show();
	try {
		void User.makeSelector(dialog.options, "Done", [], {dialog});
		const container = dialog.options.container.deref();
		expect(container?.querySelector(".expandButtons")).not.toBeNull();

		dialog.options.addSubOptions("Sub");
		dialog.options.returnFromSub();

		expect(dialog.options.container.deref()?.querySelector(".expandButtons")).not.toBeNull();
	} finally {
		await dialog.hide();
		document.querySelectorAll(".background").forEach((e) => e.remove());
	}
});

it("Options and Form option/sub-form factories apply vsmaller on first render only when requested", () => {
	const parent = new Dialog("").options;
	const html = parent.generateHTML();
	document.body.append(html);
	try {
		const defaultOpt = parent.addOptions("Default");
		expect(defaultOpt.container.deref()?.parentElement?.classList.contains("vsmaller")).toBe(false);

		const compactOpt = parent.addOptions("Category", {vsmaller: true});
		expect(compactOpt.container.deref()?.parentElement?.classList.contains("vsmaller")).toBe(true);

		const form = parent.addForm("Form", () => {});
		expect(form.options.container.deref()?.parentElement?.classList.contains("vsmaller")).toBe(
			false,
		);
		const nestedOpt = form.addOptions("Nested", {vsmaller: true});
		expect(nestedOpt.container.deref()?.parentElement?.classList.contains("vsmaller")).toBe(true);

		const subOpt = parent.addSubOptions("Sub", {vsmaller: true});
		expect(subOpt.container.deref()?.parentElement?.classList.contains("vsmaller")).toBe(true);
		parent.returnFromSub();

		const subForm = parent.addSubForm("SubForm", () => {}, {vsmaller: true});
		expect(subForm.options.container.deref()?.parentElement?.classList.contains("vsmaller")).toBe(
			true,
		);
		const formSubOpt = subForm.addSubOptions("FormSubOpt", {vsmaller: true});
		expect(formSubOpt.container.deref()?.parentElement?.classList.contains("vsmaller")).toBe(true);
		subForm.options.returnFromSub();
		const formSubForm = subForm.addSubForm("FormSubForm", () => {}, {vsmaller: true});
		expect(
			formSubForm.options.container.deref()?.parentElement?.classList.contains("vsmaller"),
		).toBe(true);
	} finally {
		html.remove();
	}
});

it("RoleList gives permission category titledivs vsmaller on first render", () => {
	const list = new RoleList([], {} as never, () => {}, {} as never);
	const categoryDivs = [...(list.options.container.deref()?.querySelectorAll(".titlediv") ?? [])];
	expect(categoryDivs.length).toBeGreaterThan(0);
	for (const div of categoryDivs) {
		expect(div.classList.contains("vsmaller")).toBe(true);
	}
});
