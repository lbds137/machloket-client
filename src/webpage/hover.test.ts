import {afterEach, describe, expect, it, vi} from "vitest";
import {userEvent} from "vitest/browser";

await import("./localuser");
const {Hover} = await import("./hover");

afterEach(() => {
	vi.restoreAllMocks();
	document.querySelectorAll(".hoverthing").forEach((e) => e.remove());
});

describe("hover tooltips", () => {
	it("binding the same element twice (a re-render) pops no alert", () => {
		const alertSpy = vi.spyOn(window, "alert").mockImplementation(() => {});
		const elm = document.createElement("span");
		document.body.append(elm);

		new Hover("one").addEvent(elm);
		new Hover("two").addEvent(elm);

		expect(alertSpy).not.toHaveBeenCalled();
		elm.remove();
	});
});

it("a tooltip stays when the focus leaves its element while the pointer is still there", async () => {
	const elm = document.createElement("button");
	elm.textContent = "icon";
	const other = document.createElement("button");
	document.body.append(elm, other);
	new Hover("name").addEvent(elm, true);
	const shown = () => document.querySelector(".hoverthing");
	await userEvent.hover(elm);
	await vi.waitFor(() => expect(shown()).not.toBeNull());
	elm.focus();
	other.focus();
	expect(shown()).not.toBeNull();
	await userEvent.unhover(elm);
	await vi.waitFor(() => expect(shown()).toBeNull());
	elm.remove();
	other.remove();
});
