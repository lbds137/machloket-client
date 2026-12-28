import {Contextmenu} from "../contextmenu";
import {pageNav} from "./netUtils.js";
import {I18n} from "../i18n.js";
import {Localuser} from "../localuser.js";
import {buildAccountRow} from "./accountRow.js";
import {fromMenuKey} from "./menuKey.js";
import {enterFromTrigger, enterMenu, leavePanel, namePanel} from "./panelFocus.js";
import {createImg, getBulkInfo, runningAccountId, Specialuser} from "./utils.js";
import {actAsButton} from "./viewKeys.js";
await I18n.done;
/** An account's menu. What it is opened with logs the account out and takes its row away. */
const menu = new Contextmenu<Specialuser, () => Promise<void>>("");
menu.addButton(I18n.logout.logoutOfAccount(), (logOut) => void logOut().catch(console.error), {
	color: "red",
});
export class AccountSwitcher {
	filter: (spec: Specialuser) => boolean;
	canCreate: boolean;
	canLogOut: boolean;
	canHide: boolean;
	createOpt: boolean;
	loginText: () => string;
	loginurl: string;
	registerurl: string;
	constructor(
		filter: AccountSwitcher["filter"] = () => true,
		{
			canCreate = true,
			createOpt = false,
			canLogOut = true,
			canHide = true,
			loginurl = "/login",
			registerurl = "/register",
			loginText = () => I18n.addAccount(),
		} = {},
	) {
		this.filter = filter;
		this.canCreate = canCreate;
		this.canLogOut = canLogOut;
		this.canHide = canHide;
		this.loginText = loginText;
		this.createOpt = createOpt;
		this.loginurl = loginurl;
		this.registerurl = registerurl;
	}
	/** Resolves with the account that is picked, or `undefined` when closed without a pick.
	 * `from`: where the key was pressed that opened the switcher, if one did: the focus goes in,
	 * and back there when the switcher closes. */
	async show(from?: HTMLElement): Promise<Specialuser | undefined> {
		const table = document.createElement("div");
		table.classList.add("flexttb", "accountSwitcher");
		return new Promise<Specialuser | undefined>((res) => {
			let settled = false;
			const settle = (value: Specialuser | undefined) => {
				if (settled) return;
				settled = true;
				res(value);
			};
			for (const user of Object.values(Localuser.users.users)) {
				const specialUser = user as Specialuser;
				// The list was loaded with the page: an account logged out since is still in it.
				if (specialUser.removed || !this.filter(specialUser)) continue;
				// The inner `.userinfo` is the button for the keyboard, as the row holds Log out too:
				// its click reaches the row's handler.
				const {row: userInfo, info: userDiv} = buildAccountRow(specialUser, {
					button: "info",
					makeImg: (src) => createImg(src),
				});

				const logoutButton = document.createElement("button");
				logoutButton.type = "button";
				logoutButton.classList.add("logoutButton");
				logoutButton.textContent = I18n.logout.logout();

				let loggingOut = false;
				let loggedOut = false;
				const logOut = async () => {
					if (loggingOut || loggedOut) return;
					loggingOut = true;
					// Keep the button focusable (not disabled) so a cancelled failed-logout dialog returns focus to it.
					logoutButton.setAttribute("aria-busy", "true");
					try {
						// Asked first: the logout clears this tab's pick.
						const inUse = runningAccountId(Localuser.users) === specialUser.uid;
						if (!(await specialUser.logout())) return;
						loggedOut = true;
						if (userInfo.contains(document.activeElement)) table.focus();
						userInfo.remove();
						if (inUse) {
							const info = getBulkInfo();
							if (Object.keys(info.users).length > 0) {
								pageNav.go("/channels/@me");
							} else {
								pageNav.go("/login");
							}
						}
					} finally {
						loggingOut = false;
						logoutButton.removeAttribute("aria-busy");
					}
				};
				logoutButton.addEventListener("click", (e) => {
					e.stopPropagation();
					e.preventDefault();
					void logOut().catch(console.error);
				});

				userInfo.append(logoutButton);
				table.append(userInfo);
				const openMenu = (e: MouseEvent) => {
					if (!this.canLogOut) return;
					e.stopImmediatePropagation();
					e.preventDefault();
					const active = document.activeElement;
					const div = menu.makemenu(e.clientX, e.clientY, specialUser, logOut, table);
					if (div && fromMenuKey()) {
						enterMenu(
							div,
							active instanceof HTMLElement && userInfo.contains(active) ? active : userDiv,
							() => table,
						);
					}
				};
				userInfo.addEventListener("contextmenu", openMenu);
				userInfo.addEventListener("click", (e) => {
					if (e.button === 2) {
						openMenu(e);
						return;
					}
					if (loggingOut || loggedOut) return;
					leavePanel(table);
					settle(specialUser);
					// Gone from the switcher, the row counts as a click outside it, which closes it.
					userInfo.remove();
				});
			}
			const addLink = (text: string, url: string) => {
				const link = document.createElement("div");
				link.classList.add("switchtable");
				link.textContent = text;
				actAsButton(link);
				link.addEventListener("click", () => {
					pageNav.go(url);
				});
				table.append(link);
			};
			if (this.canCreate) addLink(this.loginText(), this.loginurl);
			if (this.createOpt) addLink(I18n.createAccount(), this.registerurl);
			if (this.canHide) {
				Contextmenu.declareMenu(table);
				Contextmenu.onClose(table, () => settle(undefined));
			}
			document.body.append(table);
			table.tabIndex = -1;
			// What the key was pressed on may close with the switcher's opening, as a profile does.
			if (from) enterFromTrigger(table, from, undefined, () => document.getElementById("userinfo"));
			namePanel(table, I18n.oauth2.pickAccount());
		});
	}
}
