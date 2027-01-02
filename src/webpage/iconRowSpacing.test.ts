import {afterEach, describe, expect, it} from "vitest";
// @ts-expect-error Vite's ?raw import; its vite/client types aren't loaded here
import appHtml from "./app.html?raw";
// @ts-expect-error Vite's ?inline import returns the stylesheet text.
import styleCss from "./public/style.css?inline";
// @ts-expect-error Vite's ?inline import returns the stylesheet text.
import themesCss from "./themes.css?inline";

await import("./localuser");

let frame: HTMLIFrameElement | undefined;

afterEach(() => {
	frame?.remove();
	frame = undefined;
});

function mountInFrame(width: number, themeClass = "BetMidrash-theme") {
	frame = document.createElement("iframe");
	frame.style.cssText = `width: ${width}px; height: 720px; border: 0`;
	document.body.append(frame);
	const doc = frame.contentDocument!;
	doc.head.insertAdjacentHTML(
		"beforeend",
		`<style>${styleCss}\n${themesCss}</style><style>* { transition: none !important; animation: none !important; }</style>`,
	);
	if (themeClass) doc.body.classList.add(themeClass);
	return {doc, win: frame.contentWindow!};
}

function importFromApp(doc: Document, selector: string): HTMLElement {
	const parsed = new DOMParser().parseFromString(appHtml, "text/html");
	const node = parsed.querySelector(selector);
	if (!node) throw new Error(`Missing ${selector} in app.html`);
	const imported = doc.importNode(node, true) as HTMLElement;
	doc.body.append(imported);
	return imported;
}

function expectUniformRow(
	items: {label: string; target: HTMLElement; drawn: HTMLElement}[],
	label: string,
	{checkTargetEqual = true, checkDrawnEqual = true, allowZeroTargetGap = false} = {},
) {
	expect(items.length, `${label}: at least 2 visible items`).toBeGreaterThanOrEqual(2);
	const boxes = items.map((item) => {
		const t = item.target.getBoundingClientRect();
		const d = item.drawn.getBoundingClientRect();
		expect(t.width, `${label} ${item.label} target width >= 24px`).toBeGreaterThanOrEqual(24);
		expect(t.height, `${label} ${item.label} target height >= 24px`).toBeGreaterThanOrEqual(24);
		return {label: item.label, t, d};
	});

	if (checkTargetEqual) {
		for (let i = 1; i < boxes.length; i++) {
			expect(
				Math.abs(boxes[i].t.width - boxes[0].t.width),
				`${label}: target width ${boxes[i].label} (${boxes[i].t.width}) vs ${boxes[0].label} (${boxes[0].t.width})`,
			).toBeLessThanOrEqual(1);
			expect(
				Math.abs(boxes[i].t.height - boxes[0].t.height),
				`${label}: target height ${boxes[i].label} (${boxes[i].t.height}) vs ${boxes[0].label} (${boxes[0].t.height})`,
			).toBeLessThanOrEqual(1);
		}
	}

	if (checkDrawnEqual) {
		for (let i = 1; i < boxes.length; i++) {
			expect(
				Math.abs(boxes[i].d.width - boxes[0].d.width),
				`${label}: drawn width ${boxes[i].label} (${boxes[i].d.width}) vs ${boxes[0].label} (${boxes[0].d.width})`,
			).toBeLessThanOrEqual(1);
			expect(
				Math.abs(boxes[i].d.height - boxes[0].d.height),
				`${label}: drawn height ${boxes[i].label} (${boxes[i].d.height}) vs ${boxes[0].label} (${boxes[0].d.height})`,
			).toBeLessThanOrEqual(1);
		}
	}

	const targetGaps: number[] = [];
	const drawnGaps: number[] = [];
	for (let i = 1; i < boxes.length; i++) {
		targetGaps.push(boxes[i].t.left - boxes[i - 1].t.right);
		drawnGaps.push(boxes[i].d.left - boxes[i - 1].d.right);
	}
	for (let i = 0; i < targetGaps.length; i++) {
		if (allowZeroTargetGap) {
			expect(targetGaps[i], `${label}: target gap[${i}] >= 0`).toBeGreaterThanOrEqual(0);
		} else {
			expect(targetGaps[i], `${label}: target gap[${i}] > 0`).toBeGreaterThan(0);
		}
		expect(
			Math.abs(targetGaps[i] - targetGaps[0]),
			`${label}: target gaps ${JSON.stringify(targetGaps)}`,
		).toBeLessThanOrEqual(1);
		expect(drawnGaps[i], `${label}: drawn gap[${i}] > 0`).toBeGreaterThan(0);
		expect(
			Math.abs(drawnGaps[i] - drawnGaps[0]),
			`${label}: drawn gaps ${JSON.stringify(drawnGaps)}`,
		).toBeLessThanOrEqual(1);
	}
}

describe("icon row spacing token and parity", () => {
	it("defines --icon-row-gap as 4px on body and uses it across all icon-row containers", () => {
		const {doc, win} = mountInFrame(1280);
		const gapToken = win.getComputedStyle(doc.body).getPropertyValue("--icon-row-gap").trim();
		expect(gapToken).toBe("4px");

		importFromApp(doc, ".channelnamediv");
		importFromApp(doc, "#userdock");
		importFromApp(doc, ".outerTypeBox");
		doc.body.insertAdjacentHTML(
			"beforeend",
			`<div class="messageButtons flexltr"></div>
			<div class="controls flexltr"></div>
			<div class="settingsHeaderBtns flexltr"></div>
			<div class="settingsHeaderActions"></div>`,
		);

		for (const sel of [
			".channelnamediv",
			"#user-actions",
			".outerTypeBox",
			"#buttonCol",
			".messageButtons",
			".controls",
			".settingsHeaderBtns",
			".settingsHeaderActions",
		]) {
			const el = doc.querySelector<HTMLElement>(sel);
			expect(el, `${sel} exists`).toBeTruthy();
			expect(win.getComputedStyle(el!).columnGap, `${sel} uses --icon-row-gap (4px)`).toBe("4px");
		}
	});

	it.each([
		["phone (412px)", 412, false],
		["tablet (800px)", 800, true],
	])("top bar closed search keeps equal target and drawn gaps at %s", (_, width, hasMembers) => {
		const {doc} = mountInFrame(width);
		const header = importFromApp(doc, ".channelnamediv");
		header.querySelector<HTMLButtonElement>("#updateIcon")!.hidden = false;
		const badge = header.querySelector<HTMLElement>("#inboxCount")!;
		badge.hidden = false;
		badge.textContent = "3";

		const items = [
			{
				label: "pin",
				target: header.querySelector<HTMLElement>("#pinnedMDiv")!,
				drawn: header.querySelector<HTMLElement>("#pinnedM")!,
			},
			{
				label: "search",
				target: header.querySelector<HTMLElement>(".searchMeta")!,
				drawn: header.querySelector<HTMLElement>("#searchX")!,
			},
			{
				label: "inbox",
				target: header.querySelector<HTMLElement>("#inboxMDiv")!,
				drawn: header.querySelector<HTMLElement>("#inboxM")!,
			},
		];
		if (hasMembers) {
			items.push({
				label: "members",
				target: header.querySelector<HTMLElement>("#memberlisttoggleicon")!,
				drawn: header.querySelector<HTMLElement>("#memberlisttoggleicon .svgicon")!,
			});
		}
		items.push({
			label: "update",
			target: header.querySelector<HTMLElement>("#updateIcon")!,
			drawn: header.querySelector<HTMLElement>("#updateIcon .svgicon")!,
		});

		expectUniformRow(items, `topbar-${width}`, {allowZeroTargetGap: width <= 600});

		if (width <= 600) {
			for (const item of items) {
				const t = item.target.getBoundingClientRect();
				const d = item.drawn.getBoundingClientRect();
				expect(
					Math.abs(t.width - 40),
					`topbar-${width} ${item.label} target width (${t.width})`,
				).toBeLessThanOrEqual(0.5);
				expect(
					Math.abs(t.height - 40),
					`topbar-${width} ${item.label} target height (${t.height})`,
				).toBeLessThanOrEqual(0.5);
				expect(
					Math.abs(d.width - 24),
					`topbar-${width} ${item.label} drawn width (${d.width})`,
				).toBeLessThanOrEqual(0.5);
				expect(
					Math.abs(d.height - 24),
					`topbar-${width} ${item.label} drawn height (${d.height})`,
				).toBeLessThanOrEqual(0.5);
			}
		}

		// #inboxCount must not overlap the next visible neighbor icon drawing or cover the top of #inboxM (single digit and "+99").
		const inboxDrawn = items[2].drawn.getBoundingClientRect();
		const nextDrawn = items[3].drawn.getBoundingClientRect();
		for (const count of ["3", "+99"]) {
			badge.textContent = count;
			const badgeRect = badge.getBoundingClientRect();
			expect(
				badgeRect.right,
				`inboxCount "${count}" right (${badgeRect.right}) clears next icon (${nextDrawn.left})`,
			).toBeLessThanOrEqual(nextDrawn.left + 0.5);
			expect(
				badgeRect.bottom - inboxDrawn.top,
				`inboxCount "${count}" vertical overlap on #inboxM (${badgeRect.bottom - inboxDrawn.top}px)`,
			).toBeLessThanOrEqual(6);
		}
	});

	it("top bar desktop (1280px) uses uniform target sizes and equal gaps around search, inbox, members, and update", () => {
		const {doc} = mountInFrame(1280);
		const header = importFromApp(doc, ".channelnamediv");
		header.querySelector<HTMLButtonElement>("#updateIcon")!.hidden = false;

		const pin = header.querySelector<HTMLElement>("#pinnedMDiv")!.getBoundingClientRect();
		const search = header.querySelector<HTMLElement>(".searchMeta")!.getBoundingClientRect();
		const inbox = header.querySelector<HTMLElement>("#inboxMDiv")!.getBoundingClientRect();
		const members = header
			.querySelector<HTMLElement>("#memberlisttoggleicon")!
			.getBoundingClientRect();
		const update = header.querySelector<HTMLElement>("#updateIcon")!.getBoundingClientRect();

		const boxGaps = [
			search.left - pin.right,
			inbox.left - search.right,
			members.left - inbox.right,
			update.left - members.right,
		];
		for (const gap of boxGaps) {
			expect(
				Math.abs(gap - 4),
				`desktop header box gaps ${JSON.stringify(boxGaps)}`,
			).toBeLessThanOrEqual(0.5);
		}

		expectUniformRow(
			[
				{
					label: "inbox",
					target: header.querySelector<HTMLElement>("#inboxMDiv")!,
					drawn: header.querySelector<HTMLElement>("#inboxM")!,
				},
				{
					label: "members",
					target: header.querySelector<HTMLElement>("#memberlisttoggleicon")!,
					drawn: header.querySelector<HTMLElement>("#memberlisttoggleicon .svgicon")!,
				},
				{
					label: "update",
					target: header.querySelector<HTMLElement>("#updateIcon")!,
					drawn: header.querySelector<HTMLElement>("#updateIcon .svgicon")!,
				},
			],
			"topbar-desktop-right",
		);
	});

	it("user panel mic and settings buttons match target size, drawn size, and gap", () => {
		const {doc, win} = mountInFrame(1280);
		const dock = importFromApp(doc, "#userdock");
		const buttons = dock.querySelectorAll<HTMLButtonElement>("#user-actions > button");
		expectUniformRow(
			[
				{label: "mic", target: buttons[0], drawn: dock.querySelector<HTMLElement>("#mic")!},
				{
					label: "settings",
					target: buttons[1],
					drawn: dock.querySelector<HTMLElement>("#settings")!,
				},
			],
			"userpanel",
		);
		buttons[0].hidden = true;
		expect(
			win.getComputedStyle(buttons[0]).display,
			"hidden attribute collapses #user-actions button (voice_enabled=false)",
		).toBe("none");
	});

	it("composer keeps uniform gaps and zero ghost gap when #mobileSend or #buttonCol collapses", () => {
		const {doc: desktopDoc} = mountInFrame(1280);
		const desktopBox = importFromApp(desktopDoc, ".outerTypeBox");
		expectUniformRow(
			[
				{
					label: "gif",
					target: desktopBox.querySelector<HTMLElement>("#gifTB")!,
					drawn: desktopBox.querySelector<HTMLElement>("#gifTB .svgicon")!,
				},
				{
					label: "sticker",
					target: desktopBox.querySelector<HTMLElement>("#stickerTB")!,
					drawn: desktopBox.querySelector<HTMLElement>("#stickerTB .svgicon")!,
				},
				{
					label: "emoji",
					target: desktopBox.querySelector<HTMLElement>("#emojiTB")!,
					drawn: desktopBox.querySelector<HTMLElement>("#emojiTB .svgicon")!,
				},
			],
			"composer-desktop",
		);
		const boxRect = desktopBox.getBoundingClientRect();
		const emojiRect = desktopBox.querySelector<HTMLElement>("#emojiTB")!.getBoundingClientRect();
		const padRight = parseFloat(desktopDoc.defaultView!.getComputedStyle(desktopBox).paddingRight);
		const borderRight = parseFloat(
			desktopDoc.defaultView!.getComputedStyle(desktopBox).borderRightWidth,
		);
		expect(
			Math.abs(boxRect.right - borderRight - padRight - emojiRect.right),
			"no ghost gap after #emojiTB when #mobileSend is hidden",
		).toBeLessThanOrEqual(0.5);

		frame?.remove();
		const {doc: phoneDoc, win: phoneWin} = mountInFrame(412);
		const phoneBox = importFromApp(phoneDoc, ".outerTypeBox");
		phoneBox.classList.remove("noConent");
		const buttonCol = phoneBox.querySelector<HTMLElement>("#buttonCol")!;
		expect(phoneWin.getComputedStyle(buttonCol).width, "collapsed #buttonCol width is 0px").toBe(
			"0px",
		);
		expectUniformRow(
			[
				{
					label: "emoji",
					target: phoneBox.querySelector<HTMLElement>("#emojiTB")!,
					drawn: phoneBox.querySelector<HTMLElement>("#emojiTB .svgicon")!,
				},
				{
					label: "send",
					target: phoneBox.querySelector<HTMLElement>("#mobileSend")!,
					drawn: phoneBox.querySelector<HTMLElement>("#mobileSend img")!,
				},
			],
			"composer-phone-typed",
		);
		const buttonColRect = buttonCol.getBoundingClientRect();
		const emojiRectPhone = phoneBox.querySelector<HTMLElement>("#emojiTB")!.getBoundingClientRect();
		expect(
			Math.abs(emojiRectPhone.left - buttonColRect.right),
			"no ghost gap from collapsed #buttonCol before #emojiTB",
		).toBeLessThanOrEqual(0.5);
	});

	it("message hover actions, media controls, and settings header buttons use uniform target/drawn sizes and gaps", () => {
		const {doc, win} = mountInFrame(1280);
		doc.body.insertAdjacentHTML(
			"beforeend",
			`<div class="messageButtons flexltr">
				<button type="button" class="vr-message"><span class="svg-emoji svgicon"></span></button>
				<button type="button"><span class="svg-reply svgicon"></span></button>
				<button type="button"><span class="svg-emoji svgicon"></span></button>
				<button type="button"><span class="svg-edit svgicon"></span></button>
				<button type="button"><span class="svg-delete svgicon"></span></button>
			</div>
			<div class="controls flexltr">
				<button type="button"><span class="svg-spoiler svgicon"></span></button>
				<button type="button"><span class="svg-delete svgicon"></span></button>
			</div>
			<div class="settingsHeaderBtns flexltr">
				<button type="button" class="exitsettings settingsback" aria-label="Back"><span class="svgicon svg-backReturn"></span></button>
				<button type="button" class="exitsettings" aria-label="Close"><span class="svgicon svg-x"></span></button>
			</div>
			<div class="settingsHeaderActions">
				<button type="button" class="headerIconBtn"><span class="svgicon svg-edit"></span></button>
				<button type="button" class="headerIconBtn"><span class="svgicon svg-delete"></span></button>
			</div>`,
		);

		const actionButtons = Array.from(
			doc.querySelectorAll<HTMLButtonElement>(".messageButtons > button"),
		);
		expectUniformRow(
			actionButtons.map((btn, i) => ({
				label: `action-${i}`,
				target: btn,
				drawn: btn.querySelector<HTMLElement>(".svgicon")!,
			})),
			"message-actions",
		);
		const vrAfter = win.getComputedStyle(doc.querySelector(".vr-message")!, "::after");
		expect(vrAfter.width, ".vr-message divider is 1px wide").toBe("1px");
		expect(vrAfter.right, ".vr-message divider sits centered in the 4px gap").toBe("-2.5px");

		const controlButtons = Array.from(
			doc.querySelectorAll<HTMLButtonElement>(".controls > button"),
		);
		expectUniformRow(
			controlButtons.map((btn, i) => ({
				label: `control-${i}`,
				target: btn,
				drawn: btn.querySelector<HTMLElement>(".svgicon")!,
			})),
			"media-controls",
		);

		const hdrButtons = Array.from(
			doc.querySelectorAll<HTMLButtonElement>(".settingsHeaderBtns > button"),
		);
		expectUniformRow(
			hdrButtons.map((btn, i) => ({
				label: `settings-hdr-${i}`,
				target: btn,
				drawn: btn.querySelector<HTMLElement>(".svgicon")!,
			})),
			"settings-header",
		);
		for (const btn of hdrButtons) {
			const t = btn.getBoundingClientRect();
			const d = btn.querySelector<HTMLElement>(".svgicon")!.getBoundingClientRect();
			expect(
				Math.abs(t.width - 32),
				`desktop .exitsettings width (${t.width})`,
			).toBeLessThanOrEqual(0.5);
			expect(
				Math.abs(t.height - 32),
				`desktop .exitsettings height (${t.height})`,
			).toBeLessThanOrEqual(0.5);
			expect(
				Math.abs(d.width - 24),
				`desktop .exitsettings icon width (${d.width})`,
			).toBeLessThanOrEqual(0.5);
			expect(
				Math.abs(d.height - 24),
				`desktop .exitsettings icon height (${d.height})`,
			).toBeLessThanOrEqual(0.5);
		}

		const headerActionButtons = Array.from(
			doc.querySelectorAll<HTMLButtonElement>(".settingsHeaderActions > button"),
		);
		expectUniformRow(
			headerActionButtons.map((btn, i) => ({
				label: `settings-action-${i}`,
				target: btn,
				drawn: btn.querySelector<HTMLElement>(".svgicon")!,
			})),
			"settings-header-actions",
		);

		frame?.remove();
		const {doc: phoneDoc} = mountInFrame(412);
		phoneDoc.body.insertAdjacentHTML(
			"beforeend",
			`<div class="settingsHeaderBtns flexltr">
				<button type="button" class="exitsettings settingsback" aria-label="Back"><span class="svgicon svg-backReturn"></span></button>
				<button type="button" class="exitsettings" aria-label="Close"><span class="svgicon svg-x"></span></button>
			</div>`,
		);
		const phoneHdrButtons = Array.from(
			phoneDoc.querySelectorAll<HTMLButtonElement>(".settingsHeaderBtns > button"),
		);
		expectUniformRow(
			phoneHdrButtons.map((btn, i) => ({
				label: `settings-hdr-phone-${i}`,
				target: btn,
				drawn: btn.querySelector<HTMLElement>(".svgicon")!,
			})),
			"settings-header-phone",
		);
		for (const btn of phoneHdrButtons) {
			const t = btn.getBoundingClientRect();
			const d = btn.querySelector<HTMLElement>(".svgicon")!.getBoundingClientRect();
			expect(Math.abs(t.width - 40), `phone .exitsettings width (${t.width})`).toBeLessThanOrEqual(
				0.5,
			);
			expect(
				Math.abs(t.height - 40),
				`phone .exitsettings height (${t.height})`,
			).toBeLessThanOrEqual(0.5);
			expect(
				Math.abs(d.width - 24),
				`phone .exitsettings icon width (${d.width})`,
			).toBeLessThanOrEqual(0.5);
			expect(
				Math.abs(d.height - 24),
				`phone .exitsettings icon height (${d.height})`,
			).toBeLessThanOrEqual(0.5);
		}
		const phoneT0 = phoneHdrButtons[0].getBoundingClientRect();
		const phoneT1 = phoneHdrButtons[1].getBoundingClientRect();
		const phoneD0 = phoneHdrButtons[0]
			.querySelector<HTMLElement>(".svgicon")!
			.getBoundingClientRect();
		const phoneD1 = phoneHdrButtons[1]
			.querySelector<HTMLElement>(".svgicon")!
			.getBoundingClientRect();
		expect(
			Math.abs(phoneT1.left - phoneT0.right - 4),
			`phone settings target gap (${phoneT1.left - phoneT0.right})`,
		).toBeLessThanOrEqual(0.5);
		expect(
			Math.abs(phoneD1.left - phoneD0.right - 20),
			`phone settings drawn gap (${phoneD1.left - phoneD0.right})`,
		).toBeLessThanOrEqual(0.5);
	});
});
