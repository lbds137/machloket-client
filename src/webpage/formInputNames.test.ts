import {afterEach, describe, expect, it, vi} from "vitest";
import {userEvent} from "vitest/browser";

// The app's modules import each other in cycles that evaluate correctly only in the entry's
// order (index.ts imports localuser first).
await import("./localuser");
const {Dialog} = await import("./settings");
const {I18n} = await import("./i18n");
await I18n.done;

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

	it("ColorInput, MDInput, FileInput, and ImageInput set aria-label when label is non-empty and omit it when empty", () => {
		const dialog = new Dialog("Test");
		const form = dialog.options.addForm("", () => {});
		form.addColorInput("  Role color:  ", "color");
		form.addColorInput("   ", "blank_color");
		form.addMDInput("Channel topic:", "topic");
		form.addMDInput("", "blank_topic");
		form.addFileInput("Upload file:", "file");
		form.addFileInput(" ", "blank_file");
		const imageNamed = form.addImageInput("Server icon:", "icon");
		const imageBlank = form.addImageInput("", "blank_icon");

		const el = form.generateHTML();
		const colors = [...el.querySelectorAll<HTMLInputElement>('input[type="color"]')];
		expect(colors).toHaveLength(2);
		expect(colors[0].getAttribute("aria-label")).toBe("Role color:");
		expect(colors[1].hasAttribute("aria-label")).toBe(false);

		const textareas = [...el.querySelectorAll<HTMLTextAreaElement>("textarea")];
		expect(textareas).toHaveLength(2);
		expect(textareas[0].getAttribute("aria-label")).toBe("Channel topic:");
		expect(textareas[1].hasAttribute("aria-label")).toBe(false);

		const files = [...el.querySelectorAll<HTMLInputElement>('input[type="file"]')];
		expect(files).toHaveLength(2);
		expect(files[0].getAttribute("aria-label")).toBe("Upload file:");
		expect(files[1].hasAttribute("aria-label")).toBe(false);

		// ImageInput keeps its <input type="file"> detached and triggers it from a button-role image container.
		expect(imageNamed.input.deref()?.getAttribute("aria-label")).toBe("Server icon:");
		expect(imageNamed.img.getAttribute("role")).toBe("button");
		expect(imageNamed.img.tabIndex).toBe(0);
		expect(imageNamed.img.getAttribute("aria-label")).toBe("Server icon:");
		expect(imageBlank.input.deref()?.hasAttribute("aria-label")).toBe(false);
		expect(imageBlank.img.getAttribute("role")).toBe("button");
		expect(imageBlank.img.tabIndex).toBe(0);
		expect(imageBlank.img.getAttribute("aria-label")).toBe(I18n.settings.img());
	});

	it("ImageInput activates its hidden file input via Enter and Space keys", async () => {
		const dialog = new Dialog("Test");
		const form = dialog.options.addForm("", () => {});
		const imageNamed = form.addImageInput("Server icon:", "icon");
		const el = form.generateHTML();
		document.body.append(el);
		try {
			const clickSpy = vi.spyOn(imageNamed.input.deref()!, "click").mockImplementation(() => {});
			imageNamed.img.focus();
			await userEvent.keyboard("{Enter}");
			await userEvent.keyboard(" ");
			expect(clickSpy).toHaveBeenCalledTimes(2);
		} finally {
			el.remove();
		}
	});
});
