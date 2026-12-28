// First: the Trusted Types default policy must exist before any module writes to a sink.
import "./utils/trustedTypes.js";
// Before any module that listens for keys on the window.
import "./utils/compositionKeys.js";
import {Localuser} from "./localuser.js";
import {Contextmenu} from "./contextmenu.js";
import {
	accountEndedElsewhere,
	bootAccountId,
	getViewportHeight,
	mobile,
	runPendingLogouts,
	Specialuser,
	startCookieMigration,
} from "./utils/utils.js";
import {setTheme} from "./utils/utils.js";
import {consumeMembersPop, installMembersView} from "./utils/membersView.js";
import {consumeSearchPop, installSearchView, updateMagnifier} from "./utils/searchView.js";
import {coverHiddenPane} from "./utils/covers.js";
import {fromMenuKey} from "./utils/menuKey.js";
import {enterMenu, enterPanel} from "./utils/panelFocus.js";
import {actAsButton, focusOpenChannel, fromKeyboard} from "./utils/viewKeys.js";
import {MarkDown} from "./markdown.js";
import {File} from "./file.js";
import {I18n} from "./i18n.js";
import "./utils/pollyfills.js";
import {makeLogin} from "./login.js";
import {Hover} from "./hover.js";
import "./templatePage.js";
import {installDrawerSwipe} from "./utils/drawerSwipe.js";
import {inPhoneLayout, onPhoneLayoutChange} from "./utils/phoneLayout.js";
import "./more.js";
import "./recover.js";
import "./home.js";
import "./invite.js";
import "./oauth2/auth.js";
if (window.location.pathname.startsWith("/audio")) {
	await import("./audio/page.js");
}
import "./404.js";
import {Channel} from "./channel.js";
import {Guild} from "./guild.js";
import {showChangelogPopup} from "./changelog.js";
import {NotificationHandler} from "./notificationHandler.js";
import {installNotifyBanner} from "./notifyBanner.js";
import {splitBySize} from "./utils/attachmentLimit.js";
import {pickFiles} from "./utils/filePicker.js";
import {layerOpen} from "./utils/layers.js";
import {
	carriesFiles,
	isFileField,
	pasteIsForComposer,
	shouldRedirectTypingToComposer,
} from "./utils/inputTarget.js";
import {restoreFailedSend} from "./composerRestore.js";
import {
	hasAccountHandoff,
	isAccountStored,
	markAccountSessionNotified,
	notifyAccountKeptForSession,
} from "./utils/storage/settingOverlay.js";
import {trySetItem} from "./utils/storage/trySetItem.js";
import {installVoiceChatResize} from "./utils/voiceChatResize.js";
import {isValidTemplateCode} from "./utils/templateCode.js";
import {pageNav} from "./utils/netUtils.js";
import {routeToLoginOnce} from "./utils/apiFetch.js";

if (window.location.pathname === "/app") {
	// The query and hash go along (a templateID is read from the query on /channels).
	pageNav.go("/channels/@me" + window.location.search + window.location.hash);
}
export interface CustomHTMLDivElement extends HTMLDivElement {
	markdown: MarkDown;
}
/** Exported for tests; called automatically on the `/channels` entry page. */
export async function initChannelsPage() {
	// The query string is anyone's to write: a value that isn't a template code goes no further.
	const typedTemplateID = new URLSearchParams(window.location.search).get("templateID");
	let templateID = isValidTemplateCode(typedTemplateID) ? typedTemplateID : null;
	await I18n.done;
	Localuser.loadFont();

	I18n.translatePage();

	installNotifyBanner();

	const userInfoElement = document.getElementById("userinfo") as HTMLDivElement;
	actAsButton(userInfoElement);
	userInfoElement.addEventListener("click", (event) => {
		event.stopImmediatePropagation();
		if (thisUser) {
			const rect = userInfoElement.getBoundingClientRect();
			thisUser.user
				.buildprofile(Math.max(0, rect.left), Math.max(0, rect.top - 360))
				.then((profile) => {
					if (fromKeyboard(event)) enterPanel(profile, () => userInfoElement);
				})
				.catch(console.error);
		}
	});
	userInfoElement.addEventListener("contextmenu", (event) => {
		event.preventDefault();
		event.stopImmediatePropagation();
		if (thisUser) {
			const rect = userInfoElement.getBoundingClientRect();
			const top = rect.top - 10 - getViewportHeight();
			const menu = Localuser.userMenu.makemenu(rect.x, top, thisUser, undefined);
			if (menu && fromMenuKey()) enterMenu(menu, userInfoElement);
		}
	});

	const switchAccountsElement = document.getElementById("switchaccounts") as HTMLButtonElement;
	switchAccountsElement.addEventListener("click", async (event) => {
		event.stopImmediatePropagation();
		Localuser.showAccountSwitcher(
			thisUser,
			fromKeyboard(event) ? switchAccountsElement : undefined,
		);
	});

	let thisUser: Localuser;
	function regSwap(l: Localuser) {
		l.onswap = (l) => {
			thisUser = l;
			regSwap(l);
		};
		// Hands over the lists themselves, not copies: each thumbnail's spoiler and delete controls
		// act on the list it was attached to, for as long as that list's channel keeps it.
		l.fileExtange = (files, html) => {
			for (const file of files) {
				if (!html.get(file)) throw new Error("Image without HTML, exiting");
			}
			const leaving: [Blob[], WeakMap<Blob, HTMLElement>] = [images, imagesHtml];
			for (const file of images) imagesHtml.get(file)?.remove();
			images = files;
			imagesHtml = html;
			for (const file of images) {
				pasteImageElement.append(imagesHtml.get(file)!);
			}
			return leaving;
		};
	}
	const loaddesc = document.getElementById("load-desc") as HTMLSpanElement;
	try {
		// loadAccountHandoff() already consumed the hand-off from sessionStorage at module load
		// (leaving no tokens at rest), while pagehide carries the live overlay on navigation.
		const handedOff = hasAccountHandoff();
		// Ends cookies whose accounts were removed with their logout failed. Not awaited: a
		// cookie login waits for its own host's retry, and a retry skips a host whose cookie
		// login is out in another tab (cookieOptIn in utils/utils.ts).
		void runPendingLogouts();
		const current = bootAccountId(Localuser.users);
		if (!current || !Localuser.users.users[current]) {
			// A sign-in here that the full store refuses shows the Dialog itself (adduser).
			const signedIn = await new Promise<Specialuser>((res) => makeLogin(true, "", res));
			thisUser = new Localuser(signedIn);
			if (!isAccountStored(signedIn.uid)) markAccountSessionNotified(signedIn.uid);
		} else {
			// Before the gateway connects: the exchange ends the header session, and the server
			// would drop a socket identified with it (SB_SESSION_REMOVE). A record whose instance
			// offers no cookie sessions starts at once; its flag refreshes behind the start.
			const booting = Localuser.users.users[current];
			await startCookieMigration(booting).beforeStart;
			// D8: another tab may log the booting account out during the await (before Localuser
			// registers activeAccountUid, so the outcome's route claim returns undefined), or
			// migration's own 401 invalidation may flip `loggedin` to false. Route to /login
			// instead of constructing Localuser on an ended account.
			if (booting.loggedin === false || accountEndedElsewhere(booting)) {
				// Leave #loading up until /login replaces the page (same as showAccountSwitcher)
				// so the uninitialized app shell does not flash while navigation completes.
				routeToLoginOnce();
				return;
			}
			thisUser = new Localuser(booting);
			// Only an account the store doesn't hold is "for this session only"; a hand-off can
			// carry a stored one beside it.
			if (handedOff && !isAccountStored(booting.uid)) notifyAccountKeptForSession(booting.uid);
		}

		regSwap(thisUser);
		// Run once in Localuser.init() so a first-connect drop before READY or mid-gottenReady
		// (where the initial initwebsocket() promise never settles) still shows the changelog
		// and handles `?templateID=` once the retry brings the session up (TASK-67 G11a).
		const bootingUser = thisUser;
		bootingUser.onFirstReady = () => {
			showChangelogPopup();
			if (templateID) {
				bootingUser.passTemplateID(templateID);
			}
		};
		thisUser
			.initwebsocket()
			.then(async () => {
				const loading = document.getElementById("loading") as HTMLDivElement;
				try {
					thisUser.loaduser();
					loaddesc.textContent = I18n.loaded();
					loading.classList.add("doneloading");
					loading.classList.remove("loading");
					await thisUser.init();
				} catch (e) {
					console.error(e);
				}
			})
			.catch((e) => console.error(e));
	} catch (e) {
		console.error(e);
		loaddesc.textContent = I18n.accountNotStart();
		thisUser = new Localuser(-1);
	}
	//TODO move this to the channel/guild class, this is a weird spot
	const menu = new Contextmenu<void, void>("create rightclick");
	menu.addButton(
		I18n.channel.createChannel(),
		() => {
			if (thisUser.lookingguild) {
				thisUser.lookingguild.createchannels();
			}
		},
		{
			visible: function () {
				return thisUser.lookingguild?.member?.hasPermission("MANAGE_CHANNELS") ?? false;
			},
		},
	);

	menu.addButton(
		I18n.channel.createCatagory(),
		() => {
			if (thisUser.lookingguild) {
				thisUser.lookingguild.createcategory();
			}
		},
		{
			visible: function () {
				return thisUser.lookingguild?.member?.hasPermission("MANAGE_CHANNELS") ?? false;
			},
		},
	);
	/** Whether the open channel takes a draft and its composer is on the page: a voice channel's
	 * chat can be hidden, which channel.ts (its chat button and `getHTML`) and localuser.ts (voice
	 * switched off) do by setting `display` on the element. */
	const composerInUse = () =>
		!!thisUser.channelfocus?.takesDraft() &&
		document.getElementById("chatArea")?.style.display !== "none";
	/** Whether files can join that draft: the channel may not let you attach any. */
	const composerTakesFiles = () => composerInUse() && !!thisUser.channelfocus?.takesFiles();
	const channelw = document.getElementById("channelw");
	if (channelw) {
		channelw.addEventListener("keydown", (event) => {
			if (event.key === "PageUp" || event.key === "PageDown" || event.key === "Escape") {
				const div = thisUser.channelfocus?.infinite.div;
				if (!div) return;
				event.preventDefault();
				if (event.key === "Escape") {
					thisUser.channelfocus?.readbottom();
					thisUser.channelfocus?.goToBottom({openIfClosed: false});
					typebox.focus();
				} else {
					const page = div.clientHeight - 50;
					div.scrollTop += event.key === "PageUp" ? -page : page;
				}
				return;
			}
			if (!shouldRedirectTypingToComposer(event, channelw, composerInUse())) return;
			typebox.focus();
			typebox.markdown.boxupdate(Infinity);
		});
	}
	menu.bindContextmenu(document.getElementById("channels") as HTMLDivElement);

	const pasteImageElement = document.getElementById("pasteimage") as HTMLDivElement;
	window.addEventListener("popstate", (e) => {
		// The phone layout's members view consumes a back before channel navigation gets it (9c);
		// the search view's guard runs next, same rule (18b).
		if (consumeMembersPop() || consumeSearchPop()) return;
		if (e.state instanceof Object) {
			thisUser.goToState(e.state);
		}
	});
	// A notification shown before this page loaded (Android: the worker shows them) still
	// opens its channel when tapped.
	NotificationHandler.openChannel = (channelId) => {
		thisUser.showChannel(channelId).catch(console.error);
	};
	NotificationHandler.listenForClicks();
	let nonceMap = new Map<string, string>();
	//@ts-expect-error unused right now, not needed
	function getNonce(id: string) {
		const nonce = nonceMap.get(id) || Math.floor(Math.random() * 1000000000) + "";
		nonceMap.set(id, nonce);
		return nonce;
	}
	const markdown = new MarkDown("", thisUser, {
		everyoneChips: () => true,
		// With none that fits, the text beside them is all there is to paste.
		takesFiles: (files) =>
			composerTakesFiles() && splitBySize(files, thisUser.attachmentLimit).fits.length > 0,
	});
	async function sendMessage(channel: Channel, content: string) {
		if (!channel.canMessageRightNow()) return;
		if (channel.curCommand) {
			channel.submitCommand();
			return;
		}
		// Per send: a refused earlier send must restore its own reply target, not a later one's.
		const replyingTo = thisUser.channelfocus ? thisUser.channelfocus.replyingto : null;
		if (replyingTo?.div) {
			replyingTo.div.classList.remove("replying");
		}
		if (thisUser.channelfocus) {
			thisUser.channelfocus.replyingto = null;
			thisUser.channelfocus.makereplybox();
		}
		// Every file in the list is one the strip shows: its own controls keep the two in step.
		const attachments = [...images];
		// Capture this channel's thumbnail map before awaiting sendMessage: switching channels
		// mid-flight reassigns `imagesHtml` to the new channel's map.
		const sentHtmls = imagesHtml;
		while (images.length) {
			const elm = sentHtmls.get(images.pop() as Blob) as HTMLElement;
			if (pasteImageElement.contains(elm)) pasteImageElement.removeChild(elm);
		}
		typebox.innerHTML = "";
		typebox.markdown.txt = "";
		markdown.onUpdate("", false);
		channel.setDraft("");
		try {
			await new Promise<void>((mres, rej) =>
				channel.sendMessage(
					content,
					{
						attachments,
						embeds: [], // Add an empty array for the embeds property
						replyingto: replyingTo,
						sticker_ids: [],
						//nonce: getNonce(channel.id),
					},
					(res) => {
						if (res === "Ok") {
							for (const f of attachments) File.revokeUpHTML(sentHtmls.get(f));
							mres();
							return;
						}
						const targetChannel =
							channel.localuser === thisUser
								? (thisUser.channelids.get(channel.id) ?? channel)
								: channel;
						const putBack = restoreFailedSend({
							channel: targetChannel,
							focused: thisUser.channelfocus,
							content,
							attachments,
							replyingTo,
							composer: {
								typebox,
								pasteImageElement,
								imagesHtml,
								getImages: () => images,
							},
						});
						if (!putBack) {
							for (const f of attachments) File.revokeUpHTML(sentHtmls.get(f));
						}
						rej();
						return putBack;
					},
				),
			);
		} catch {
			// The refused send was already restored, or kept as failed, by the callback.
		}
		nonceMap.delete(channel.id);
	}
	const mobileSend = document.getElementById("mobileSend");
	if (mobileSend) {
		// A tap leaves the focus where it was, so a phone's keyboard stays up for the next message.
		mobileSend.onmousedown = (event) => event.preventDefault();
		mobileSend.onclick = () => {
			const channel = thisUser.channelfocus;
			if (!channel) return;
			const hadFocus = document.activeElement === mobileSend;
			const content = MarkDown.gatherBoxText(typebox);
			sendMessage(channel, content);
			// The button hides once the box is empty, and a focus reached with Tab would go with it.
			if (hadFocus && typebox.parentElement?.classList.contains("noConent")) typebox.focus();
		};
	}
	// On a phone Enter starts a new line, and the send button sends.
	const enterSends = () => !mobile || !inPhoneLayout();
	async function handleEnter(event: KeyboardEvent): Promise<void> {
		if (event.isComposing) return;
		if (event.key === "Escape") {
			// Escape walks out layer by layer: the option popup first, then command mode,
			// then the reply/attachment state below.
			const searchOptions = document.getElementById("searchOptions");
			if (searchOptions && searchOptions.childElementCount) {
				searchOptions.replaceChildren();
				typebox.focus();
				return;
			}
			if (thisUser.channelfocus?.curCommand) {
				thisUser.channelfocus.exitCommand();
				return;
			}
			if (images.length || thisUser.channelfocus?.replyingto) {
				while (images.length) {
					const elm = imagesHtml.get(images.pop() as Blob) as HTMLElement;
					File.revokeUpHTML(elm);
					if (pasteImageElement.contains(elm)) pasteImageElement.removeChild(elm);
				}
				if (thisUser.channelfocus) {
					thisUser.channelfocus?.replyingto?.div?.classList.remove("replying");
					thisUser.channelfocus.replyingto = null;
					thisUser.channelfocus.makereplybox();
				}
			}
			if (thisUser.channelfocus) {
				thisUser.channelfocus.readbottom();
				thisUser.channelfocus.goToBottom({openIfClosed: false});
			}
			typebox.focus();
			return;
		}
		if (thisUser.handleKeyUp(event)) {
			return;
		}

		if (event.key === " ") {
			// Space commits a typed command name, as Discord does ("/character" + space).
			// Only command rows carry .commandRowName, which keeps this off mention popups.
			const rows = document.getElementById("searchOptions") as HTMLDivElement | null;
			if (rows?.childElementCount) {
				const text = MarkDown.gatherBoxText(typebox).trim();
				if (thisUser.commitTypedCommand(text, rows)) {
					event.preventDefault();
					return;
				}
			}
		}

		const channel = thisUser.channelfocus;
		if (!channel) return;
		const content = MarkDown.gatherBoxText(typebox);
		if (content === "" && event.key === "ArrowUp" && !event.altKey) {
			channel.editLast();
			return;
		}

		if (event.key.length === 1 && !event.altKey && !event.ctrlKey && !event.metaKey) {
			channel.typingstart();
		}

		if (event.key === "Enter" && !event.shiftKey && enterSends()) {
			event.preventDefault();
			await sendMessage(channel, content);
		}
	}

	const typebox = document.getElementById("typebox") as CustomHTMLDivElement;

	typebox.markdown = markdown;
	typebox.addEventListener("keyup", handleEnter);
	const syncCurrentDraft = () => {
		const channel = thisUser.channelfocus;
		if (!channel || channel.curCommand) return;
		channel.setDraft(MarkDown.gatherBoxText(typebox));
	};
	typebox.addEventListener("input", syncCurrentDraft);
	typebox.addEventListener("keydown", (event) => {
		if (event.isComposing) return;
		thisUser.keydown(event);
		if (event.key === "Enter" && !event.shiftKey && enterSends()) {
			event.preventDefault();
			event.stopImmediatePropagation();
		}
		if (event.key === "PageUp" || event.key === "PageDown") {
			const div = thisUser.channelfocus?.infinite.div;
			if (div) {
				event.preventDefault();
				const page = div.clientHeight - 50;
				div.scrollTop += event.key === "PageUp" ? -page : page;
			}
		}
	});

	const getNavigableChannels = (guild: Guild): Channel[] => {
		if (guild.id === "@me") return [...guild.channels];
		return guild.listedChannels().filter((ch) => ch.visible && !ch.isThread() && ch.type !== 13);
	};

	const getGuildList = (): Guild[] => {
		const list: Guild[] = [];
		const dm = thisUser.guildids.get("@me");
		if (dm) list.push(dm);
		for (const item of thisUser.guildOrder) {
			if (item instanceof Guild) {
				list.push(item);
			} else {
				list.push(...item.guilds);
			}
		}
		return list;
	};

	document.addEventListener("keydown", (event) => {
		if (!event.altKey || !["ArrowUp", "ArrowDown"].includes(event.key)) return;
		if (!thisUser?.channelfocus || layerOpen()) return;

		event.preventDefault();

		const down = event.key === "ArrowDown";
		const shift = event.shiftKey;
		const step = down ? 1 : -1;

		const currentChannel = thisUser.channelfocus;
		const currentGuild = currentChannel.guild;

		const channels = getNavigableChannels(currentGuild);
		const currentIndex = channels.indexOf(currentChannel);
		if (currentIndex === -1) return;

		let nextIndex = currentIndex + step;

		if (shift) {
			while (nextIndex >= 0 && nextIndex < channels.length) {
				if (channels[nextIndex].hasunreads) break;
				nextIndex += step;
			}
		}

		if (nextIndex >= 0 && nextIndex < channels.length) {
			thisUser.showChannel(channels[nextIndex].id);
			return;
		}

		const guilds = getGuildList();
		const currentGuildIndex = guilds.indexOf(currentGuild);
		if (currentGuildIndex === -1) return;

		let nextGuildIndex = currentGuildIndex + step;

		while (nextGuildIndex >= 0 && nextGuildIndex < guilds.length) {
			const guild = guilds[nextGuildIndex];
			const guildChannels = getNavigableChannels(guild);
			if (guildChannels.length === 0) {
				nextGuildIndex += step;
				continue;
			}

			if (!shift) {
				thisUser.showChannel(guildChannels[down ? 0 : guildChannels.length - 1].id);
				return;
			}

			const unreadIndex = guildChannels.findIndex((ch) => ch.hasunreads);
			if (unreadIndex !== -1) {
				thisUser.showChannel(guildChannels[unreadIndex].id);
				return;
			}

			nextGuildIndex += step;
		}
	});

	markdown.giveBox(typebox);
	// Assigned inside the search-box block below; read by the phone layout's search-view
	// install (18b). A `let` out here because the two blocks are siblings in this function.
	let clearSearchQuery: (() => void) | undefined;
	{
		const searchBox = document.getElementById("searchBox") as CustomHTMLDivElement;
		const markdown = new MarkDown("", thisUser, {everyoneChips: () => true});
		searchBox.markdown = markdown;
		const searchX = document.getElementById("searchX") as HTMLElement;
		/** The header's icon clears a query, and opens the box when there is none. */
		const showQueryState = () => {
			const query = searchBox.textContent !== "";
			searchX.classList.toggle("svg-search", !query);
			searchX.classList.toggle("svg-plainx", query);
			searchBox.parentElement!.classList.toggle("searching", query);
			updateMagnifier();
		};
		searchBox.addEventListener("keydown", (event) => {
			if (event.key === "Enter") {
				event.preventDefault();
				thisUser.mSearch(markdown.rawString);
			}
		});
		searchBox.addEventListener("input", () => {
			// Still empty by then: what is typed meanwhile, or dropped back in, stays.
			const empty = () => {
				if (searchBox.textContent !== "") return;
				searchBox.innerHTML = "";
				// The header has no button left to close the results with. The phone view has its own.
				const inHeader = !searchBox.closest(".searchViewRow");
				if (inHeader && (thisUser.searching || sideContainDiv.classList.contains("searchDiv")))
					thisUser.mSearch("");
			};
			setTimeout(empty, 0);
			showQueryState();
		});
		const sideContainDiv = document.getElementById("sideContainDiv") as HTMLElement;
		searchBox.onclick = () => {
			sideContainDiv.classList.remove("hideSearchDiv");
		};
		searchX.onclick = (event) => {
			if (searchX.classList.contains("svg-plainx")) {
				clearSearchQuery?.();
				thisUser.mSearch("");
				// The keyboard needs somewhere to go on from: the icon may be no button now.
				if (!fromKeyboard(event)) return;
			}
			searchBox.parentElement!.classList.add("searching");
			searchBox.focus();
		};

		markdown.giveBox(searchBox);
		markdown.setCustomBox((e) => {
			const span = document.createElement("span");
			span.textContent = e.replace("\n", "");
			return span;
		});
		// The phone layout's search view (18b) resets the query through this hook: the MarkDown
		// instance and the magnifier/✕ state are this block's to manage, and the view
		// module lives outside it. Works wherever the input currently sits — the hook
		// clears .searching off whatever the parent is (header or the view's row).
		clearSearchQuery = () => {
			markdown.txt = "";
			searchBox.innerHTML = "";
			showQueryState();
		};
	}
	let images: Blob[] = [];
	let imagesHtml = new WeakMap<Blob, HTMLElement>();

	/** Adds files to a channel's draft, open or not, leaving out those the instance would refuse
	 * for size. Whether the channel takes any is for the caller to ask. */
	function attachFiles(files: globalThis.File[], channel: Channel) {
		const open = channel === thisUser.channelfocus;
		const [list, thumbnails] = open ? [images, imagesHtml] : [channel.files, channel.htmls];
		const {fits, refused} = splitBySize(files, channel.localuser.attachmentLimit);
		for (const file of fits) {
			const html = File.initFromBlob(file).upHTML(list, thumbnails, file);
			if (open) pasteImageElement.appendChild(html);
			list.push(file);
			thumbnails.set(file, html);
		}
		if (refused) Channel.showSendError(refused);
	}

	document.addEventListener("paste", async (e: ClipboardEvent) => {
		if (!thisUser.channelfocus) return;
		if (!e.clipboardData) return;
		if (!pasteIsForComposer(e.target, typebox)) return;

		const files = Array.from(e.clipboardData.files);
		if (!files.length) return;
		if (composerInUse() && !composerTakesFiles()) {
			// The box (or a command option input inside it) pastes any text that came along.
			const inBox = e.target instanceof Node && typebox.contains(e.target);
			if (inBox && e.clipboardData.getData("text/plain")) return;
			e.preventDefault();
			const channel = thisUser.channelfocus;
			Channel.showSendError(
				channel?.fileRefusalMessage(I18n.channel.filesNotAllowed()) ??
					I18n.channel.filesNotAllowed(),
			);
			return;
		}
		e.preventDefault();
		if (composerTakesFiles()) attachFiles(files, thisUser.channelfocus!);
	});

	await setTheme();

	function userSettings(): void {
		thisUser.showusersettings();
	}

	document.getElementById("settings")!.closest("button")!.onclick = userSettings;
	const memberListToggle = document.getElementById("memberlisttoggle") as HTMLInputElement;
	const pageEl = document.getElementById("page") as HTMLDivElement | null;
	// Beside the chat only: the phone layout hides this switch and has its own member view, so a list
	// left open would cover the chat there with no way to close it.
	const closed = localStorage.getItem("memberNotChecked");
	// Never set on a touch device, it starts closed: a phone held sideways has little room.
	let listOpen = closed === null ? !mobile : closed === "false";
	const memberListIcon = document.getElementById("memberlisttoggleicon");
	actAsButton(memberListIcon, true, I18n.memberList());
	const showMemberList = (phone: boolean) => {
		memberListToggle.checked = !phone && listOpen;
		memberListIcon?.setAttribute("aria-expanded", String(memberListToggle.checked));
	};
	showMemberList(inPhoneLayout());
	onPhoneLayoutChange(showMemberList);
	memberListToggle.onchange = () => {
		listOpen = memberListToggle.checked;
		memberListIcon?.setAttribute("aria-expanded", String(listOpen));
		trySetItem("memberNotChecked", String(!listOpen));
	};
	if (mobile) {
		// --app-height is latched to a px snapshot of visualViewport.height on EVERY mobile
		// browser, overriding the 100svh default in style.css. interactive-widget=resizes-content
		// (app.html) makes the layout viewport itself resize with the keyboard so the snapshot
		// tracks it; the latch is still the height source, and a missed or mid-animation event
		// can latch a stale height until the next resize.
		const updateViewportHeight = () => {
			document.documentElement.style.setProperty(
				"--app-height",
				`${Math.round(getViewportHeight())}px`,
			);
		};
		updateViewportHeight();
		window.addEventListener("resize", updateViewportHeight, {passive: true});
		window.addEventListener("orientationchange", updateViewportHeight, {passive: true});
		window.visualViewport?.addEventListener("resize", updateViewportHeight, {passive: true});
		window.visualViewport?.addEventListener("scroll", updateViewportHeight, {passive: true});
	}
	// The phone layout's views, whatever the device: a narrow window on a computer has that layout too.
	{
		const channelWrapper = document.getElementById("channelw") as HTMLDivElement;
		const mainArea = document.getElementById("mainarea") as HTMLDivElement;
		const maintoggle = document.getElementById("maintoggle") as HTMLInputElement | null;
		const updateMainClass = () => {
			if (!pageEl || !maintoggle) return;
			pageEl.classList.toggle("mobileMainOpen", maintoggle.checked);
			// A mouse or a finger on the arrow focuses it too, without the ring.
			const byKey = document.getElementById("maintoggleicon")?.matches(":focus-visible");
			coverHiddenPane();
			if (!maintoggle.checked) {
				// The arrow leaves with the chat, so the keyboard goes on from the open channel.
				if (byKey && inPhoneLayout()) focusOpenChannel();
				return;
			}
			thisUser.channelfocus?.chatShown();
			// A channel opened behind the list left the message box alone (channel.ts, openMessages).
			if (!mobile && inPhoneLayout()) thisUser.channelfocus?.focusComposer();
		};
		const setMainOpen = (isOpen: boolean) => {
			if (!maintoggle || maintoggle.checked === isOpen) return;
			maintoggle.checked = isOpen;
			updateMainClass();
		};
		if (maintoggle) {
			maintoggle.onchange = updateMainClass;
			updateMainClass();
		}
		onPhoneLayoutChange(() => thisUser.channelfocus?.chatShown());
		channelWrapper.addEventListener("click", () => {
			if (!maintoggle) return;
			setMainOpen(true);
		});
		const scrollWrap = document.getElementById("scrollWrap") as HTMLElement;
		if (scrollWrap) {
			scrollWrap.addEventListener(
				"click",
				(event) => {
					if (!inPhoneLayout() || !maintoggle || maintoggle.checked) return;
					event.stopImmediatePropagation();
					event.preventDefault();
					setMainOpen(true);
				},
				{capture: true},
			);
		}
		if (pageEl) {
			// The chat follows the finger both ways: a left swipe anywhere with the drawer open
			// opens it, a right swipe on it goes back to the drawer. Left swipes on messages with the
			// chat open are swipe-to-reply (message.ts, drawerOwnsTouch).
			const channelList = document.querySelector<HTMLElement>(".channelflex");
			installDrawerSwipe(pageEl, {
				isOpen: () => !maintoggle?.checked,
				openChat: () => setMainOpen(true),
				closeChat: () => setMainOpen(false),
				panel: () => mainArea,
				// The chat rests fully off screen beside the full-width channel list (9d);
				// the gesture core reads the real resting edge, this is only its fallback.
				peekLeft: () => channelList?.getBoundingClientRect().right ?? window.innerWidth,
			});
		}
		// 9c: the member list as a transient view — channel-name tap opens it, the header's
		// left icon, Android back and a right swipe close it. Desktop keeps the checkbox.
		if (pageEl) installMembersView(pageEl);
		// 18b: search as its own full-screen view — the header magnifier opens it, its row's
		// back arrow, Android back and a right swipe close it. The header keeps its input
		// for the desktop layout; in the phone one it stays collapsed and the magnifier is the way in.
		if (pageEl)
			installSearchView(pageEl, {
				onQueryClear: () => clearSearchQuery?.(),
				mSearch: (query) => thisUser.mSearch(query),
			});
	}
	const channelPanel = document.querySelector<HTMLDivElement>(".channelflex");
	const sidebarResize = document.getElementById("sidebarResize");
	const CHANNEL_WIDTH_KEY = "channelPanelWidth";
	if (channelPanel) {
		if (mobile) {
			channelPanel.style.removeProperty("width");
		} else {
			const storedWidth = localStorage.getItem(CHANNEL_WIDTH_KEY);
			if (storedWidth) {
				const width = Number(storedWidth);
				if (!Number.isNaN(width)) {
					const clamped = Math.max(180, Math.min(420, width));
					channelPanel.style.width = `${clamped}px`;
				}
			}
		}
	}
	if (sidebarResize && channelPanel) {
		let dragging = false;
		let pointerId: number | null = null;
		const updateWidth = (pageX: number) => {
			const rect = channelPanel.getBoundingClientRect();
			const newWidth = Math.max(180, Math.min(420, pageX - rect.left));
			channelPanel.style.width = `${newWidth}px`;
			trySetItem(CHANNEL_WIDTH_KEY, `${newWidth}`);
		};
		sidebarResize.addEventListener("pointerdown", (event) => {
			dragging = true;
			pointerId = event.pointerId;
			sidebarResize.setPointerCapture(event.pointerId);
			document.body.style.userSelect = "none";
			document.body.style.cursor = "col-resize";
			event.preventDefault();
		});
		document.addEventListener("pointermove", (event) => {
			if (!dragging) return;
			updateWidth(event.clientX);
		});
		document.addEventListener("pointerup", () => {
			if (!dragging) return;
			dragging = false;
			if (pointerId !== null) {
				sidebarResize.releasePointerCapture(pointerId);
				pointerId = null;
			}
			document.body.style.userSelect = "";
			document.body.style.cursor = "";
		});
	}
	const voiceChatResize = document.getElementById("voiceChatResize");
	const chatArea = document.getElementById("chatArea");
	if (voiceChatResize && chatArea) {
		installVoiceChatResize(voiceChatResize, chatArea, I18n.Voice.resizeChat());
	}
	let dragendtimeout = setTimeout(() => {});
	/** Whether a file dropped now joins the draft. Shares `takesFiles()` with paste and upload
	 * (including refusing files while a command is being filled in). */
	const dropIsForComposer = () => composerTakesFiles() && !layerOpen();
	document.addEventListener("dragover", (e) => {
		clearTimeout(dragendtimeout);
		const data = e.dataTransfer;
		const bg = document.getElementById("gimmefile") as HTMLDivElement;
		if (!carriesFiles(data) || isFileField(e.target)) {
			bg.hidden = true;
			return;
		}
		// Taken or not: left alone, the browser opens the file.
		e.preventDefault();
		const taken = dropIsForComposer();
		if (!taken) data.dropEffect = "none";
		bg.hidden = !taken;
	});
	document.addEventListener("dragleave", (_) => {
		dragendtimeout = setTimeout(() => {
			const bg = document.getElementById("gimmefile") as HTMLDivElement;
			bg.hidden = true;
		}, 1000);
	});
	document.addEventListener("dragenter", (e) => {
		e.preventDefault();
	});
	document.addEventListener("drop", (e) => {
		const data = e.dataTransfer;
		const bg = document.getElementById("gimmefile") as HTMLDivElement;
		bg.hidden = true;
		if (!carriesFiles(data) || isFileField(e.target)) return;
		e.preventDefault();
		if (dropIsForComposer()) attachFiles(Array.from(data.files), thisUser.channelfocus!);
	});
	// The panels are placed by the glyph: in the phone layout the button around it is wider.
	const pinnedM = document.getElementById("pinnedM") as HTMLElement;
	const pinsButton = document.getElementById("pinnedMDiv") as HTMLButtonElement;
	pinsButton.onclick = (e) => {
		const opener = fromKeyboard(e) ? pinsButton : undefined;
		thisUser.pinnedClick(pinnedM.getBoundingClientRect(), opener);
		e.preventDefault();
		e.stopImmediatePropagation();
	};
	const inboxM = document.getElementById("inboxM") as HTMLElement;
	const inboxButton = document.getElementById("inboxMDiv") as HTMLButtonElement;
	inboxButton.onmousedown = (e) => e.stopImmediatePropagation();
	inboxButton.onclick = (e) => {
		const opener = fromKeyboard(e) ? inboxButton : undefined;
		thisUser.inboxClick(inboxM.getBoundingClientRect(), opener);
		e.preventDefault();
		e.stopImmediatePropagation();
	};
	const umenu = new Contextmenu<void, void>("upload");
	umenu.addButton(
		I18n.makePoll(),
		() => {
			thisUser.makePoll();
		},
		{
			visible: () => !!thisUser.channelfocus?.hasPermission("SEND_POLLS"),
		},
	);
	umenu.addButton(
		I18n.upload(),
		() => {
			const from = thisUser.channelfocus;
			if (!from) return;
			pickFiles((files) => {
				// While the picker was open the channel may have been left, deleted or rebuilt by a new
				// session, or the account switched.
				const sameAccount = thisUser.user?.id === from.localuser.user.id;
				const channel = sameAccount ? thisUser.channelids.get(from.id) : undefined;
				if (channel?.takesFiles()) attachFiles(files, channel);
				else {
					const focused = channel === thisUser.channelfocus ? channel : undefined;
					Channel.showSendError(
						focused?.fileRefusalMessage(I18n.channel.pickedFilesNotTaken()) ??
							I18n.channel.pickedFilesNotTaken(),
					);
				}
			});
		},
		{
			// Anywhere else the picks would go nowhere.
			visible: () => !!thisUser.channelfocus?.takesFiles(),
		},
	);
	umenu.bindContextmenu(
		document.getElementById("upload")!,
		undefined,
		undefined,
		undefined,
		undefined,
		"left",
		"bottom",
	);
	const emojiTB = document.getElementById("emojiTB") as HTMLElement;
	// preventDefault keeps the mousedown default from moving the selection out of the
	// typebox — TBEmojiMenu's saveCaretPosition would otherwise read the wrong caret and
	// the picked emoji would insert at the end of the text instead of at the caret.
	emojiTB.onmousedown = (e) => {
		e.preventDefault();
		e.stopImmediatePropagation();
	};
	emojiTB.onclick = (e) => {
		e.preventDefault();
		e.stopImmediatePropagation();
		thisUser.TBEmojiMenu(emojiTB.getBoundingClientRect());
	};

	const gifTB = document.getElementById("gifTB") as HTMLElement;
	gifTB.onmousedown = (e) => e.stopImmediatePropagation();
	gifTB.onclick = (e) => {
		e.preventDefault();
		e.stopImmediatePropagation();
		thisUser.makeGifBox(gifTB.getBoundingClientRect());
	};

	const stickerTB = document.getElementById("stickerTB") as HTMLElement;
	stickerTB.onmousedown = (e) => e.stopImmediatePropagation();
	stickerTB.onclick = (e) => {
		e.preventDefault();
		e.stopImmediatePropagation();
		thisUser.makeStickerBox(stickerTB.getBoundingClientRect());
	};
	const updateIcon = document.getElementById("updateIcon");
	if (updateIcon) {
		new Hover(() => I18n.updateAv()).addEvent(updateIcon);
		updateIcon.onclick = () => {
			pageNav.reload();
		};
	}
}
if (window.location.pathname.startsWith("/channels")) {
	await initChannelsPage();
}
