import {I18n} from "./i18n.js";
import {pageNav} from "./utils/netUtils.js";
import {Dialog, FormError} from "./settings.js";
import {ServerLine} from "./utils/serverLine.js";
import {getapiurls, getDefaultInstanceUrl, instancefetch} from "./utils/utils.js";
/**
 * A reset link's token (`#token=…`), taken out of the address bar. It works like a password
 * until it's used: it must not stay in history, bookmarks or anything that shows the URL.
 */
export function takeLinkToken(): string | null {
	const token = new URLSearchParams(window.location.hash.slice(1)).get("token");
	if (token) {
		history.replaceState(history.state, "", window.location.pathname + window.location.search);
	}
	return token;
}
// Before any await: the page may wait on translations or the network, or find no instance.
const resetLinkToken = window.location.pathname.startsWith("/reset") ? takeLinkToken() : null;
await I18n.done;
/** An instance to recover on: its URLs, and `value`, the address it was picked by. */
type RecoveryInstance = {api: string; wellknown?: string; value?: string};
/** The instance to recover on: the one last picked on the login page, else the list's default
 * (a reset link opened on a fresh browser has no picked instance). */
export async function recoveryInstance(): Promise<RecoveryInstance | null> {
	const raw = localStorage.getItem("instanceinfo");
	if (raw) {
		try {
			const picked: unknown = JSON.parse(raw);
			if (
				picked &&
				typeof picked === "object" &&
				typeof (picked as {api?: unknown}).api === "string" &&
				(picked as {api: string}).api
			) {
				return picked as RecoveryInstance;
			}
			console.warn("instanceinfo store is unusable, using default instance");
		} catch (error) {
			console.warn("instanceinfo store is malformed, using default instance", error);
		}
	}
	await instancefetch;
	const url = getDefaultInstanceUrl();
	const urls = url ? await getapiurls(url) : null;
	return urls && {...urls, value: url};
}
let info: RecoveryInstance;

/** The server this page is set to use, in plain view above the step's fields. */
function addServerLine(opt: {addHTMLArea(html: HTMLElement): unknown}) {
	const line = new ServerLine();
	opt.addHTMLArea(line.elm);
	line.show(info.value ?? info.wellknown, info);
}

/** The new-password step: after the forgot step (`email` given, the link is pasted in) or from
 * the link itself (`linkToken`, already taken out of the address bar). */
function makeMenu2(email: string | void, linkToken?: string) {
	const d2 = new Dialog("");
	d2.options.addTitle(I18n.login.recovery());
	const headers = {
		"Content-Type": "application/json",
	};
	const opt = d2.float.options.addForm(
		"",
		async (obj) => {
			if ("token" in obj && typeof obj.token === "string") {
				pageNav.go("/login" + window.location.search);
			}
		},
		{
			fetchURL: info.api + "/auth/reset",
			api: info.api,
			method: "POST",
			headers,
		},
	);
	addServerLine(opt);
	if (email !== undefined) {
		opt.addTextInput(I18n.login.pasteInfo(), "token");
	}
	opt.addTextInput(I18n.login.newPassword(), "password", {password: true});
	const p2 = opt.addTextInput(I18n.login.enterPAgain(), "password2", {password: true});
	opt.addPreprocessor((e) => {
		const obj = e as unknown as {password: string; password2?: string; token?: string};
		if (obj.token) {
			// A pasted recovery link: its token is in the fragment.
			if (URL.canParse(obj.token)) {
				obj.token = new URLSearchParams(obj.token.split("#")[1]).get("token") as string;
			}
		} else {
			obj.token = linkToken;
		}

		if (obj.password !== obj.password2) {
			throw new FormError(p2, I18n.localuser.PasswordsNoMatch());
		}
		delete obj.password2;
	});
	d2.show(false);
}
function makeMenu1() {
	const d = new Dialog("");
	d.options.addTitle(I18n.login.recovery());
	const opt = d.float.options.addForm(
		"",
		(e) => {
			if (Object.keys(e).length === 0) {
				d.hide();
				makeMenu2(email.value);
			}
		},
		{
			fetchURL: info.api + "/auth/forgot",
			api: info.api,
			method: "POST",
			headers: {
				"Content-Type": "application/json",
			},
		},
	);
	addServerLine(opt);
	const email = opt.addTextInput(I18n.htmlPages.emailField(), "login");
	d.show(false);
}
/** Opens the /reset page's flow on `found`: the new-password step for a link that carries its
 * token, else the forgot-password step. The step's form waits for the instance list, so its
 * server line (and any warning) is up before anything can be sent. */
export async function openRecovery(found: RecoveryInstance, linkToken = takeLinkToken()) {
	info = found;
	await instancefetch;
	if (linkToken) {
		makeMenu2(undefined, linkToken);
	} else {
		makeMenu1();
	}
}
if (window.location.pathname.startsWith("/reset")) {
	const found = await recoveryInstance();
	if (!found) {
		new Dialog(I18n.requestFailed("no instance")).show(false);
	} else {
		await openRecovery(found, resetLinkToken);
	}
}
