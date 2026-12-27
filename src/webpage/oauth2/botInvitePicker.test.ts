import {expect, it, onTestFinished, vi} from "vitest";
import {userEvent} from "vitest/browser";
import {mountServedPage} from "../test/servedPage";
// @ts-expect-error Vite's ?raw import; its vite/client types aren't loaded here
import pageHtml from "./authorize.html?raw";

// The bot invite's account and server pickers from the keyboard. auth.ts acts once, at its first
// import on an /oauth2 path.
const WELLKNOWN = "http://botpicker-oauth.test";
const API = WELLKNOWN + "/api/v9";
const UID = "ann@botpicker-oauth.test" + WELLKNOWN;
history.replaceState(
	null,
	"",
	`/oauth2/authorize?client_id=9&scope=bot&permissions=0&instance=${encodeURIComponent(WELLKNOWN)}`,
);
localStorage.setItem(
	"userinfos",
	JSON.stringify({
		users: {
			[UID]: {
				email: "ann@botpicker-oauth.test",
				username: "ann",
				token: "tok",
				serverurls: {
					wellknown: WELLKNOWN,
					api: API,
					cdn: WELLKNOWN + "/cdn",
					gateway: "ws://botpicker-oauth.test/gateway",
				},
			},
		},
		currentuser: UID,
	}),
);

// The pickers are never opened as dialogs: the stylesheet shows them.
// @ts-expect-error Vite's ?inline import; its vite/client types aren't loaded here
const {default: css} = await import("../public/style.css?inline");
const sheet = document.createElement("style");
sheet.textContent = css;
document.head.append(sheet);

await import("../localuser");
const {I18n} = await import("../i18n");
const {pageNav} = await import("../utils/netUtils");
const {addInstance, captureRequests} = await import("../test/setup");
addInstance(WELLKNOWN);
captureRequests(API + "/oauth2/authorize/", () =>
	Response.json({
		guilds: [
			{id: "1", name: "Book club", icon: "", mfa_level: 0, permissions: "32"},
			{id: "2", name: "Film club", icon: "", mfa_level: 0, permissions: "32"},
		],
		application: {id: "9", name: "bot", description: ""},
		bot: {id: "9", username: "bot", avatar: null},
	}),
);
mountServedPage(pageHtml);
await import("./auth");
await I18n.done;

const picker = () => document.querySelector<HTMLElement>("dialog.accountSwitcher");

it("the bot's account and server can be picked with the keyboard", async () => {
	const alerted = vi.spyOn(window, "alert").mockImplementation(() => {});
	onTestFinished(() => {
		alerted.mockRestore();
		picker()?.remove();
	});
	const added = captureRequests(API + "/oauth2/authorize");
	const accept = document.getElementById("AcceptInvite")!;
	await vi.waitFor(() => expect(accept.textContent).toBe(I18n.htmlPages.addBot()));

	accept.focus();
	await userEvent.keyboard("{Enter}");
	expect(document.activeElement).toBe(picker());
	expect(picker()!.getAttribute("aria-label")).toBe(I18n.oauth2.pickAccount());
	await userEvent.keyboard("{Escape}");
	expect(picker()).toBeNull();
	expect(document.activeElement).toBe(accept);

	// Pressed again with a picker open, the button opens it anew, not a second one over it.
	await userEvent.keyboard("{Enter}");
	accept.focus();
	await userEvent.keyboard("{Enter}");
	expect(document.querySelectorAll("dialog.accountSwitcher")).toHaveLength(1);
	await userEvent.tab();
	const row = document.activeElement!;
	expect(row.getAttribute("role")).toBe("button");
	expect(row.textContent).toContain("ann");
	await userEvent.keyboard("{Enter}");

	await vi.waitFor(() => expect(picker()?.querySelector("select")).toBeTruthy());
	expect(document.activeElement).toBe(picker());
	const headingId = picker()!.getAttribute("aria-labelledby");
	expect(headingId).toBeTruthy();
	expect(document.getElementById(headingId!)?.textContent).toBe(I18n.invite.botPickServer());
	expect(picker()!.getAttribute("aria-label")).toBeNull();
	await userEvent.tab();
	expect(document.activeElement).toBe(picker()!.querySelector("select"));
	await userEvent.keyboard("{ArrowDown}");
	await userEvent.tab();
	await userEvent.keyboard("{Enter}");
	await vi.waitFor(() => expect(alerted).toHaveBeenCalledWith(I18n.invite.botAdded()));
	expect(added).toEqual([{authorize: true, guild_id: "2", permissions: "0"}]);

	await userEvent.keyboard("{Escape}");
	expect(picker()).toBeNull();
	expect(document.activeElement).toBe(accept);
});

it("the bot account picker's log-in-or-create row activates with the keyboard", async () => {
	const go = vi.spyOn(pageNav, "go").mockImplementation(() => {});
	onTestFinished(() => {
		go.mockRestore();
		picker()?.remove();
	});
	const accept = document.getElementById("AcceptInvite")!;
	await vi.waitFor(() => expect(accept.textContent).toBe(I18n.htmlPages.addBot()));

	accept.focus();
	await userEvent.keyboard("{Enter}");
	expect(document.activeElement).toBe(picker());

	// First Tab lands on the stored account row; second Tab lands on log-in-or-create.
	await userEvent.tab();
	expect(document.activeElement?.textContent).toContain("ann");
	await userEvent.tab();
	const loginRow = document.activeElement!;
	expect(loginRow.getAttribute("role")).toBe("button");
	expect(loginRow.textContent).toBe(I18n.invite.loginOrCreateAccount());

	await userEvent.keyboard("{Enter}");
	expect(go).toHaveBeenCalledTimes(1);
	expect(go.mock.calls[0][0]).toContain("/login?");
	expect(go.mock.calls[0][0]).toContain(`instance=${encodeURIComponent(WELLKNOWN)}`);
});
