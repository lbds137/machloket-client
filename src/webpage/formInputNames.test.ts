import {afterEach, describe, expect, it} from "vitest";

// The app's modules import each other in cycles that evaluate correctly only in the entry's
// order (index.ts imports localuser first).
await import("./localuser");
const {Dialog} = await import("./settings");

afterEach(() => {
	document.querySelectorAll(".background, .PopUp").forEach((el) => el.remove());
});

describe("TextInput and DateInput accessible names (TASK-393)", () => {
	it("TextInput gives the input its label as aria-label when non-empty, and omits it when empty", () => {
		const dialog = new Dialog("Test");
		const form = dialog.options.addForm("", () => {});
		form.addTextInput("Email:", "email");
		form.addTextInput("  Password:  ", "password", {password: true});
		form.addTextInput("", "unnamed");
		form.addTextInput("   ", "blank");

		const el = form.generateHTML();
		const inputs = [...el.querySelectorAll<HTMLInputElement>("input")];
		expect(inputs).toHaveLength(4);
		expect(inputs[0].type).toBe("text");
		expect(inputs[0].getAttribute("aria-label")).toBe("Email:");
		expect(inputs[1].type).toBe("password");
		expect(inputs[1].getAttribute("aria-label")).toBe("Password:");
		expect(inputs[2].hasAttribute("aria-label")).toBe(false);
		expect(inputs[3].hasAttribute("aria-label")).toBe(false);
	});

	it("DateInput gives the input its label as aria-label when non-empty, and omits it when empty", () => {
		const dialog = new Dialog("Test");
		const form = dialog.options.addForm("", () => {});
		form.addDateInput("Date of Birth:", "date_of_birth");
		form.addDateInput("", "unnamed_date");
		form.addDateInput("  ", "blank_date");

		const el = form.generateHTML();
		const inputs = [...el.querySelectorAll<HTMLInputElement>('input[type="date"]')];
		expect(inputs).toHaveLength(3);
		expect(inputs[0].getAttribute("aria-label")).toBe("Date of Birth:");
		expect(inputs[1].hasAttribute("aria-label")).toBe(false);
		expect(inputs[2].hasAttribute("aria-label")).toBe(false);
	});
});
