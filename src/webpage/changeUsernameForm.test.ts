import {afterEach, describe, expect, it, vi} from "vitest";
import {captureRequests, recordRequests} from "./test/setup";

// The app's modules import each other in cycles that evaluate correctly only in the entry's
// order (index.ts imports localuser first).
const {Localuser} = await import("./localuser");
const {Options} = await import("./settings");
const {I18n} = await import("./i18n");
await I18n.done;
const {Specialuser} = await import("./utils/utils.js");
const {buildAccountHeaders} = await import("./utils/accountHeaders");

const API = "http://username-form.test/api/v9";
const SAVED_USERINFOS = localStorage.getItem("userinfos");

type SubForm = {
	submit(): Promise<void>;
	names: Map<string, {value: string}>;
	owner: InstanceType<typeof Options>;
};

afterEach(() => {
	vi.restoreAllMocks();
	document.body.replaceChildren();
	if (SAVED_USERINFOS === null) localStorage.removeItem("userinfos");
	else localStorage.setItem("userinfos", SAVED_USERINFOS);
});

function stubUserSettings() {
	captureRequests(API + "/users/@me/connections", () => Response.json([]));
	captureRequests(API + "/connections", () => Response.json({}));
	captureRequests(API + "/teams", () => Response.json([]));
	captureRequests(API + "/applications", () => Response.json([]));
	captureRequests(API + "/policies/instance/", () => Response.json({instanceName: "T"}));
	captureRequests(API + "/auth/sessions", () => Response.json({user_sessions: []}));
}

function makeSettingsUser(mfaEnabled: boolean, tag: string) {
	const userinfo = new Specialuser({
		serverurls: {
			api: API,
			cdn: "http://username-form.test",
			gateway: "ws://username-form.test",
			wellknown: "http://username-form.test",
			authCookie: true,
		},
		email: `${tag}@username-form.test`,
		token: `tok-${tag}`,
		loggedin: true,
		localuserStore: {guilds: {}, channels: {}, user: {}},
	});
	localStorage.setItem(
		"userinfos",
		JSON.stringify({currentuser: userinfo.uid, users: {[userinfo.uid]: userinfo.toJSON()}}),
	);
	const headers = buildAccountHeaders(userinfo);
	return Object.assign(Object.create(Localuser.prototype), {
		info: {api: API, cdn: "http://username-form.test", wellknown: "http://username-form.test"},
		headers,
		mfa_enabled: mfaEnabled,
		user: {
			id: "me",
			pronouns: "",
			bio: {rawString: ""},
			getpfpsrc: () => "",
			clone: () => ({
				pronouns: "",
				bio: "",
				buildprofile: async () => document.createElement("div"),
			}),
		},
		rights: {allow: 0, hasPermission: () => false},
		inrelation: new Set(),
		channelids: new Map(),
		userinfo,
		userMap: new Map(),
		botTokens: new Map(),
		guilds: [],
		trace: [],
	}) as unknown as InstanceType<typeof Localuser>;
}

async function openChangeUsernameForm(user: InstanceType<typeof Localuser>): Promise<SubForm> {
	const subForms: SubForm[] = [];
	const addSubForm = Options.prototype.addSubForm;
	vi.spyOn(Options.prototype, "addSubForm").mockImplementation(function (
		this: InstanceType<typeof Options>,
		...args: Parameters<typeof addSubForm>
	) {
		const sub = addSubForm.apply(this, args);
		subForms.push(sub as unknown as SubForm);
		return sub;
	});

	await user.showusersettings();
	[...document.querySelectorAll<HTMLButtonElement>(".SettingsButton")]
		.find((b) => b.textContent === I18n.localuser.accountSettings())!
		.click();
	[...document.querySelectorAll<HTMLButtonElement>("button")]
		.find((b) => b.textContent === I18n.localuser.changeUsername())!
		.click();
	return subForms.at(-1)!;
}

describe("change-username form", () => {
	for (const mfaEnabled of [true, false]) {
		it(`omits inline 2FA code input and submits password + username (mfa_enabled=${mfaEnabled})`, async () => {
			stubUserSettings();
			const patches = recordRequests(API + "/users/@me/", () =>
				Response.json({id: "me", username: "newname"}),
			);
			const user = makeSettingsUser(mfaEnabled, mfaEnabled ? "mfa-on" : "mfa-off");
			const sub = await openChangeUsernameForm(user);
			const returned = vi.spyOn(sub.owner, "returnFromSub");

			expect(sub.names.has("code")).toBe(false);
			expect(sub.names.has("password")).toBe(true);
			expect(sub.names.has("username")).toBe(true);
			expect(
				[...document.querySelectorAll(".optionElement span")].some(
					(s) => s.textContent === I18n.localuser["2faCode:"](),
				),
			).toBe(false);

			sub.names.get("password")!.value = "pw-123";
			sub.names.get("username")!.value = "newname";
			await sub.submit();

			expect(patches).toHaveLength(1);
			expect(patches[0].body).toEqual({password: "pw-123", username: "newname"});
			expect(patches[0].headers.get("X-Discord-MFA-Authorization")).toBeNull();
			expect(returned).toHaveBeenCalledTimes(1);
		});
	}
});
