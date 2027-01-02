import {afterEach, describe, expect, it, vi} from "vitest";
// @ts-expect-error Vite's ?inline import returns the stylesheet text.
import styleCss from "./public/style.css?inline";
// @ts-expect-error Vite's ?inline import returns the stylesheet text.
import themesCss from "./themes.css?inline";

await import("./localuser");
const {Form, FormError, Options} = await import("./settings");
const {I18n} = await import("./i18n");
await I18n.done;

const ALL_THEMES = [
	"BetMidrash-theme",
	"BetMidrash-AMOLED-theme",
	"BetMidrash-Light-theme",
	"Dark-theme",
	"Onyx-theme",
	"Fuzzy-theme",
	"Dark-Accent-theme",
	"WHITE-theme",
	"Light-theme",
] as const;

const DARK_ACCENT_TEST_ACCENTS = [
	"#8b6cf6",
	"#5865f2",
	"#5800f2",
	"#000000",
	"#ffff00",
	"#00ffff",
	"#00ff00",
	"#ffffff",
] as const;

const ERROR_SURFACES = ["--primary-bg", "--secondary-bg", "--card-bg"] as const;

let frame: HTMLIFrameElement | undefined;

afterEach(() => {
	vi.useRealTimers();
	frame?.remove();
	frame = undefined;
	document.body.replaceChildren();
});

function mountInFrame(width: number, themeClass: string, extraCss = "") {
	frame = document.createElement("iframe");
	frame.style.cssText = `width: ${width}px; height: 900px; border: 0`;
	document.body.append(frame);
	const doc = frame.contentDocument!;
	doc.head.insertAdjacentHTML("beforeend", `<style>${styleCss}\n${themesCss}\n${extraCss}</style>`);
	doc.body.className = themeClass;
	return {doc, win: frame.contentWindow!};
}

function resolveColor(doc: Document, win: Window, value: string): string {
	const probe = doc.createElement("span");
	probe.style.color = value;
	doc.body.append(probe);
	const resolved = win.getComputedStyle(probe).color;
	probe.remove();
	return resolved;
}

const colorCanvas = document.createElement("canvas");
colorCanvas.width = 1;
colorCanvas.height = 1;
const colorCtx = colorCanvas.getContext("2d", {willReadFrequently: true})!;

function toRgba(css: string): [number, number, number, number] {
	colorCtx.clearRect(0, 0, 1, 1);
	colorCtx.fillStyle = "#010203";
	colorCtx.fillStyle = css;
	colorCtx.fillRect(0, 0, 1, 1);
	const [r, g, b, a] = colorCtx.getImageData(0, 0, 1, 1).data;
	return [r, g, b, a / 255];
}

function over(
	fg: [number, number, number, number],
	bg: [number, number, number, number],
): [number, number, number, number] {
	const a = fg[3] + bg[3] * (1 - fg[3]);
	if (a === 0) return [0, 0, 0, 0];
	return [
		(fg[0] * fg[3] + bg[0] * bg[3] * (1 - fg[3])) / a,
		(fg[1] * fg[3] + bg[1] * bg[3] * (1 - fg[3])) / a,
		(fg[2] * fg[3] + bg[2] * bg[3] * (1 - fg[3])) / a,
		a,
	];
}

function luminance([r, g, b]: [number, number, number, number]): number {
	const lin = (c: number) => {
		const s = c / 255;
		return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
	};
	return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
}

function contrast(
	a: [number, number, number, number],
	b: [number, number, number, number],
): number {
	const la = luminance(a);
	const lb = luminance(b);
	return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}

/** Extracts the `.no-theme { ... }` block inside `@media (prefers-color-scheme: light)` so tests
 * can verify light `no-theme` regardless of the runner OS colour scheme. */
function extractNoThemeLightCss(css: string): string {
	const blocks: string[] = [];
	const re = /@media\s*\(prefers-color-scheme:\s*light\)\s*\{([\s\S]*?\n\})/g;
	let m: RegExpExecArray | null;
	while ((m = re.exec(css)) !== null) {
		if (m[1].includes(".no-theme")) {
			blocks.push(m[1]);
		}
	}
	return blocks.join("\n");
}

function makeAuthWrapper(doc: Document, formEl: HTMLElement): HTMLElement {
	const center = doc.createElement("div");
	center.className = "nonimagecenter dialogModal";
	center.style.cssText = "position: static; max-width: 480px; width: 100%;";
	const inner = doc.createElement("div");
	inner.className = "flexttb";
	inner.append(formEl);
	center.append(inner);
	doc.body.append(center);
	return center;
}

describe("TASK-413: inline form errors sit in flow with no overlap", () => {
	for (const theme of ["BetMidrash-theme", "BetMidrash-Light-theme"] as const) {
		for (const width of [1280, 412] as const) {
			it(`Login error sits below Email and above Password at ${width}px in ${theme}`, () => {
				const {doc, win} = mountInFrame(width, theme);
				const opt = new Options("Login", undefined as never);
				const form = opt.addForm("", () => {}, {submitText: "Login", vsmaller: true});
				const email = form.addTextInput("Email:", "login");
				const password = form.addTextInput("Password:", "password", {password: true});
				form.button.deref()?.classList.add("createAccount");
				const formEl = form.generateHTML();
				makeAuthWrapper(doc, formEl);

				form.error("login", "Invalid login or password.");

				const emailRow = form.options.html.get(email)!.deref()!;
				const passRow = form.options.html.get(password)!.deref()!;
				const emailInput = emailRow.querySelector("input")!;
				const errEl = emailRow.querySelector<HTMLElement>(".suberrora")!;

				expect(errEl).not.toBeNull();
				const cs = win.getComputedStyle(errEl);
				expect(cs.position).toBe("static");
				expect(cs.display).toBe("block");
				expect(cs.opacity).toBe("1");
				expect(cs.animationName).toBe("none");

				const inputRect = emailInput.getBoundingClientRect();
				const errRect = errEl.getBoundingClientRect();
				const passRect = passRow.getBoundingClientRect();
				const formRect = formEl.getBoundingClientRect();

				expect(errRect.top).toBeGreaterThanOrEqual(inputRect.bottom - 0.5);
				expect(errRect.bottom).toBeLessThanOrEqual(passRect.top + 0.5);
				expect(errRect.right).toBeLessThanOrEqual(formRect.right + 0.5);
				expect(errRect.left).toBeGreaterThanOrEqual(formRect.left - 0.5);
			});

			it(`Register error sits below Email and above Username at ${width}px in ${theme}`, () => {
				const {doc, win} = mountInFrame(width, theme);
				const opt = new Options("Register", undefined as never);
				const form = opt.addForm("", () => {}, {submitText: "Create account", vsmaller: true});
				const email = form.addTextInput("Email:", "email");
				const user = form.addTextInput("Username:", "username");
				form.addTextInput("Password:", "password", {password: true});
				form.addTextInput("Enter password again:", "password2", {password: true});
				form.addDateInput("Date of birth:", "date_of_birth");
				const toshtml = doc.createElement("div");
				const label = doc.createElement("label");
				const check = doc.createElement("input");
				check.type = "checkbox";
				label.append(doc.createTextNode("Accept Terms"), check);
				toshtml.append(label);
				form.addHTMLArea(toshtml);
				form.button.deref()?.classList.add("createAccount");
				const formEl = form.generateHTML();
				makeAuthWrapper(doc, formEl);

				form.error("email", "Email is already registered.");

				const emailRow = form.options.html.get(email)!.deref()!;
				const userRow = form.options.html.get(user)!.deref()!;
				const emailInput = emailRow.querySelector("input")!;
				const errEl = emailRow.querySelector<HTMLElement>(".suberrora")!;

				const cs = win.getComputedStyle(errEl);
				expect(cs.position).toBe("static");
				expect(cs.display).toBe("block");
				expect(cs.opacity).toBe("1");
				expect(cs.animationName).toBe("none");

				const inputRect = emailInput.getBoundingClientRect();
				const errRect = errEl.getBoundingClientRect();
				const userRect = userRow.getBoundingClientRect();
				const formRect = formEl.getBoundingClientRect();

				expect(errRect.top).toBeGreaterThanOrEqual(inputRect.bottom - 0.5);
				expect(errRect.bottom).toBeLessThanOrEqual(userRect.top + 0.5);
				expect(errRect.right).toBeLessThanOrEqual(formRect.right + 0.5);
				expect(errRect.left).toBeGreaterThanOrEqual(formRect.left - 0.5);
			});
		}
	}

	it("single-field dialog form error sits above the submit button with zero overlap", () => {
		const {doc, win} = mountInFrame(1280, "BetMidrash-Light-theme");
		const opt = new Options("Download your data", undefined as never);
		const form = opt.addForm("", () => {}, {submitText: "Download your data"});
		const pw = form.addTextInput("Password", "password", {password: true});
		const formEl = form.generateHTML();
		makeAuthWrapper(doc, formEl);

		form.error("password", "This field is required");

		const pwRow = form.options.html.get(pw)!.deref()!;
		const errEl = pwRow.querySelector<HTMLElement>(".suberrora")!;
		const submitBtn = form.button.deref()!;

		const cs = win.getComputedStyle(errEl);
		expect(cs.position).toBe("static");
		expect(cs.opacity).toBe("1");
		expect(errEl.getBoundingClientRect().bottom).toBeLessThanOrEqual(
			submitBtn.getBoundingClientRect().top + 0.5,
		);
	});
});

describe("TASK-413: --field-error-text clears WCAG AA (4.5:1) on all themes and surfaces", () => {
	it("clears >= 4.5:1 on --primary-bg, --secondary-bg, and --card-bg across all 9 themes", () => {
		const failures: string[] = [];
		for (const theme of ALL_THEMES) {
			const {doc, win} = mountInFrame(1280, theme);
			const fg = toRgba(resolveColor(doc, win, "var(--field-error-text)"));
			const defined = win.getComputedStyle(doc.body).getPropertyValue("--field-error-text").trim();
			if (!defined) failures.push(`${theme}: --field-error-text is not defined`);
			for (const surf of ERROR_SURFACES) {
				const bg = toRgba(resolveColor(doc, win, `var(${surf})`));
				const ratio = contrast(over(fg, bg), bg);
				if (ratio < 4.5) {
					failures.push(`${theme} on ${surf}: ${ratio.toFixed(2)}:1 < 4.5:1`);
				}
			}
			frame!.remove();
			frame = undefined;
		}
		expect(failures).toEqual([]);
	});

	it("clears >= 4.5:1 on Dark-Accent-theme across all test accents", () => {
		const failures: string[] = [];
		const {doc, win} = mountInFrame(1280, "Dark-Accent-theme");
		const defined = win.getComputedStyle(doc.body).getPropertyValue("--field-error-text").trim();
		if (!defined) failures.push("Dark-Accent-theme: --field-error-text is not defined");
		for (const accent of DARK_ACCENT_TEST_ACCENTS) {
			doc.documentElement.style.setProperty("--accent-color", accent);
			const fg = toRgba(resolveColor(doc, win, "var(--field-error-text)"));
			for (const surf of ERROR_SURFACES) {
				const bg = toRgba(resolveColor(doc, win, `var(${surf})`));
				const ratio = contrast(over(fg, bg), bg);
				if (ratio < 4.5) {
					failures.push(`Dark-Accent ${accent} on ${surf}: ${ratio.toFixed(2)}:1 < 4.5:1`);
				}
			}
		}
		expect(failures).toEqual([]);
	});

	it("clears >= 4.5:1 on .no-theme (dark) and .no-theme (light OS preference)", () => {
		const lightOverrides = extractNoThemeLightCss(themesCss);
		expect(lightOverrides).toContain("--field-error-text");

		const failures: string[] = [];
		// Dark .no-theme
		{
			const {doc, win} = mountInFrame(1280, "no-theme");
			const fg = toRgba(resolveColor(doc, win, "var(--field-error-text)"));
			for (const surf of ERROR_SURFACES) {
				const bg = toRgba(resolveColor(doc, win, `var(${surf})`));
				const ratio = contrast(over(fg, bg), bg);
				if (ratio < 4.5) failures.push(`no-theme(dark) on ${surf}: ${ratio.toFixed(2)}:1 < 4.5:1`);
			}
			frame!.remove();
			frame = undefined;
		}
		// Light .no-theme (unwrapped from media query so runner OS scheme doesn't mask it)
		{
			const {doc, win} = mountInFrame(1280, "no-theme", lightOverrides);
			const fg = toRgba(resolveColor(doc, win, "var(--field-error-text)"));
			for (const surf of ERROR_SURFACES) {
				const bg = toRgba(resolveColor(doc, win, `var(${surf})`));
				const ratio = contrast(over(fg, bg), bg);
				if (ratio < 4.5) failures.push(`no-theme(light) on ${surf}: ${ratio.toFixed(2)}:1 < 4.5:1`);
			}
			frame!.remove();
			frame = undefined;
		}
		expect(failures).toEqual([]);
	});
});

describe("TASK-413: role=alert, aria-describedby, edit clear, and resubmit clear", () => {
	it("sets role=alert and unique aria-describedby, preserves existing tokens, and cleans up on clearError", () => {
		const form = new Form("test", new Options("test", undefined as never), () => {});
		const email = form.addTextInput("Email", "email");
		const html = form.generateHTML();
		document.body.append(html);
		const emailRow = form.options.html.get(email)!.deref()!;
		const input = emailRow.querySelector("input")!;
		input.setAttribute("aria-describedby", "hint-id");

		form.error("email", "Bad email");
		const errEl = emailRow.querySelector<HTMLElement>(".suberrora")!;
		expect(errEl.getAttribute("role")).toBe("alert");
		expect(errEl.id).toBeTruthy();
		expect(input.getAttribute("aria-invalid")).toBe("true");
		expect(input.getAttribute("aria-describedby")?.split(/\s+/)).toEqual(["hint-id", errEl.id]);

		form.clearError("email");
		expect(emailRow.querySelector(".suberror, .suberrora")).toBeNull();
		expect(input.hasAttribute("aria-invalid")).toBe(false);
		expect(input.getAttribute("aria-describedby")).toBe("hint-id");

		// Without a pre-existing describedby, attribute is removed cleanly.
		input.removeAttribute("aria-describedby");
		form.error("email", "Still bad");
		const errEl2 = emailRow.querySelector<HTMLElement>(".suberrora")!;
		expect(input.getAttribute("aria-describedby")).toBe(errEl2.id);
		form.clearError("email");
		expect(input.hasAttribute("aria-describedby")).toBe(false);
	});

	it("reuses error element, preserves 100ms .suberror re-trigger, and does not resurrect after clearError", () => {
		vi.useFakeTimers();
		const form = new Form("test", new Options("test", undefined as never), () => {});
		const pw = form.addTextInput("Password", "password", {password: true});
		const html = form.generateHTML();
		document.body.append(html);
		const row = form.options.html.get(pw)!.deref()!;
		const input = row.querySelector("input")!;

		form.error("password", "First error");
		const firstEl = row.querySelector<HTMLElement>(".suberrora")!;
		const firstId = firstEl.id;
		form.error("password", "Second error");
		const allErrs = row.querySelectorAll<HTMLElement>(".suberrora");
		expect(allErrs).toHaveLength(1);
		expect(allErrs[0]).toBe(firstEl);
		expect(allErrs[0].id).toBe(firstId);
		expect(allErrs[0].textContent).toBe("Second error");
		expect(row.querySelector(".suberror")).toBeNull();
		expect(input.getAttribute("aria-describedby")?.split(/\s+/)).toEqual([firstId]);

		// After 100ms, .suberror returns.
		vi.advanceTimersByTime(100);
		expect(row.querySelector(".suberror")).toBe(firstEl);

		// Clearing inside the 100ms window cancels the timer.
		form.error("password", "Third error");
		expect(row.querySelector(".suberror")).toBeNull();
		form.clearError("password");
		vi.advanceTimersByTime(150);
		expect(row.querySelector(".suberror, .suberrora")).toBeNull();
	});

	it("clears inline error via capture-phase listener on non-bubbling input and change events", () => {
		const form = new Form("test", new Options("test", undefined as never), () => {});
		const email = form.addTextInput("Email", "email");
		const html = form.generateHTML();
		document.body.append(html);
		const row = form.options.html.get(email)!.deref()!;
		const input = row.querySelector("input")!;

		form.error("email", "Required");
		expect(row.querySelector(".suberrora")).not.toBeNull();
		input.dispatchEvent(new Event("input", {bubbles: false}));
		expect(row.querySelector(".suberror, .suberrora")).toBeNull();
		expect(input.hasAttribute("aria-invalid")).toBe(false);
		expect(input.hasAttribute("aria-describedby")).toBe(false);

		form.error("email", "Required again");
		input.dispatchEvent(new Event("change", {bubbles: false}));
		expect(row.querySelector(".suberror, .suberrora")).toBeNull();
	});

	it("links aria-describedby (without aria-invalid) for checkbox errors and clears on change", () => {
		const form = new Form("register", new Options("register", undefined as never), () => {});
		const toshtml = document.createElement("div");
		const label = document.createElement("label");
		const check = document.createElement("input");
		check.type = "checkbox";
		label.append(document.createTextNode("Accept Terms"), check);
		toshtml.append(label);
		const checkboxOpt = form.addHTMLArea(toshtml);
		const html = form.generateHTML();
		document.body.append(html);
		const row = form.options.html.get(checkboxOpt)!.deref()!;

		form.handleError(new FormError(checkboxOpt, "Accept terms"));
		const errEl = row.querySelector<HTMLElement>(".suberrora")!;
		expect(errEl.getAttribute("role")).toBe("alert");
		expect(errEl.textContent).toBe("Accept terms");
		expect(check.hasAttribute("aria-invalid")).toBe(false);
		expect(check.getAttribute("aria-describedby")).toBe(errEl.id);

		check.checked = true;
		check.dispatchEvent(new Event("change", {bubbles: true}));
		expect(row.querySelector(".suberror, .suberrora")).toBeNull();
		expect(check.hasAttribute("aria-describedby")).toBe(false);
	});

	it("does not clear an outer optionElement error when editing inside a nested optionElement", () => {
		const form = new Form("nested", new Options("nested", undefined as never), () => {});
		const outerDiv = document.createElement("div");
		const outerInput = document.createElement("input");
		outerInput.type = "text";
		const nestedRow = document.createElement("div");
		nestedRow.className = "optionElement";
		const nestedInput = document.createElement("input");
		nestedInput.type = "text";
		nestedRow.append(nestedInput);
		outerDiv.append(outerInput, nestedRow);
		const outerOpt = form.addHTMLArea(outerDiv);
		const html = form.generateHTML();
		document.body.append(html);
		const row = form.options.html.get(outerOpt)!.deref()!;

		form.handleError(new FormError(outerOpt, "Outer error"));
		expect(row.querySelector(":scope > .suberrora")?.textContent).toBe("Outer error");

		nestedInput.dispatchEvent(new Event("input", {bubbles: true}));
		expect(row.querySelector(":scope > .suberrora")?.textContent).toBe("Outer error");

		outerInput.dispatchEvent(new Event("input", {bubbles: true}));
		expect(row.querySelector(":scope > .suberrora")).toBeNull();
	});

	it("clears all prior field and HTMLArea errors on re-submit", async () => {
		const form = new Form("resubmit", new Options("resubmit", undefined as never), () => {});
		const email = form.addTextInput("Email", "email");
		const toshtml = document.createElement("div");
		const check = document.createElement("input");
		check.type = "checkbox";
		toshtml.append(check);
		const tosOpt = form.addHTMLArea(toshtml);
		const html = form.generateHTML();
		document.body.append(html);

		const emailRow = form.options.html.get(email)!.deref()!;
		const tosRow = form.options.html.get(tosOpt)!.deref()!;
		const emailInput = emailRow.querySelector("input")!;

		form.error("email", "Bad email");
		form.handleError(new FormError(tosOpt, "Accept terms"));
		expect(emailRow.querySelector(".suberrora")).not.toBeNull();
		expect(tosRow.querySelector(".suberrora")).not.toBeNull();

		await form.submit();

		expect(emailRow.querySelector(".suberror, .suberrora")).toBeNull();
		expect(tosRow.querySelector(".suberror, .suberrora")).toBeNull();
		expect(emailInput.hasAttribute("aria-invalid")).toBe(false);
		expect(emailInput.hasAttribute("aria-describedby")).toBe(false);
		expect(check.hasAttribute("aria-describedby")).toBe(false);
	});

	it("renders HTML-like error messages as plain text and wraps long unbreakable tokens at 412px", () => {
		const {doc} = mountInFrame(412, "BetMidrash-theme");
		const opt = new Options("Wrap", undefined as never);
		const form = opt.addForm("", () => {}, {submitText: "Save", vsmaller: true});
		const email = form.addTextInput("Email:", "email");
		const formEl = form.generateHTML();
		makeAuthWrapper(doc, formEl);

		const payload = '<img src=x onerror="window.__xss=1">' + "a".repeat(80);
		form.error("email", payload);

		const row = form.options.html.get(email)!.deref()!;
		const errEl = row.querySelector<HTMLElement>(".suberrora")!;
		expect(errEl.querySelector("img")).toBeNull();
		expect(errEl.textContent).toBe(payload);
		expect(errEl.getBoundingClientRect().right).toBeLessThanOrEqual(
			formEl.getBoundingClientRect().right + 0.5,
		);
	});
});
