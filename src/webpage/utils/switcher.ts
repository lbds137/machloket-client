import {Contextmenu} from "../contextmenu";
import {pageNav} from "./netUtils.js";
import {I18n} from "../i18n.js";
import {Localuser} from "../localuser.js";
import {fromMenuKey} from "./menuKey.js";
import {enterFromTrigger, enterMenu, leavePanel, namePanel} from "./panelFocus.js";
import {createImg, getBulkInfo, Specialuser} from "./utils.js";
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
	/** Resolves with the account that is picked. `from`: where the key was pressed that opened the
	 * switcher, if one did: the focus goes in, and back there when the switcher closes. */
	async show(from?: HTMLElement): Promise<Specialuser> {
		const table = document.createElement("div");
		table.classList.add("flexttb", "accountSwitcher");
		return new Promise<Specialuser>((res) => {
			for (const user of Object.values(Localuser.users.users)) {
				const specialUser = user as Specialuser;
				// The list was loaded with the page: an account logged out since is still in it.
				if (specialUser.removed || !this.filter(specialUser)) continue;
				const userInfo = document.createElement("div");

				userInfo.classList.add("flexltr", "switchtable");
				// Tells one log-out button from the next.
				userInfo.setAttribute("role", "group");
				userInfo.setAttribute("aria-label", specialUser.username ?? specialUser.email);

				const pfp = createImg(specialUser.pfpsrc);
				pfp.classList.add("pfp");
				pfp.alt = "";
				userInfo.append(pfp);

				// The button for the keyboard, as the row holds another: its click reaches the row's handler.
				const userDiv = document.createElement("div");
				actAsButton(userDiv);
				userDiv.classList.add("userinfo");
				userDiv.textContent = specialUser.username;
				userDiv.append(document.createElement("br"));

				const span = document.createElement("span");
				span.textContent = specialUser.serverurls.wellknown
					.replace("https://", "")
					.replace("http://", "");
				span.classList.add("serverURL");
				userDiv.append(span);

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
						// Asked first: the logout clears this tab's pick. The tab boots its own pick
						// before the stored default, and only an account switch updates
						// `Localuser.users.currentuser`.
						const inUse =
							sessionStorage.getItem("currentuser") === specialUser.uid ||
							specialUser.uid === Localuser.users.currentuser;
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

				userInfo.append(userDiv, logoutButton);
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
					res(specialUser);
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
			}
			document.body.append(table);
			table.tabIndex = -1;
			// What the key was pressed on may close with the switcher's opening, as a profile does.
			if (from) enterFromTrigger(table, from, undefined, () => document.getElementById("userinfo"));
			namePanel(table, I18n.oauth2.pickAccount());
		});
	}
}
