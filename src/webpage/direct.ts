import {isolate} from "./utils/bidi.js";
import {isDeletedAccount} from "./utils/deletedAccount.js";
import {Guild} from "./guild.js";
import {Channel} from "./channel.js";
import {Message} from "./message.js";
import {Localuser} from "./localuser.js";
import {User} from "./user.js";
import {channeljson, dirrectjson, memberjson, messageCreateJson, readyjson} from "./jsontypes.js";
import {Permissions} from "./permissions.js";
import {SnowFlake} from "./snowflake.js";
import {Contextmenu} from "./contextmenu.js";
import {I18n} from "./i18n.js";
import {Hover} from "./hover.js";
import {Dialog, Float, FormError} from "./settings.js";
import {Discovery} from "./discovery.js";
import {listsClosedChats, showClosedChats} from "./closedChats.js";
import {createImg} from "./utils/utils.js";
import {CDNParams} from "./utils/cdnParams.js";
import {inPhoneLayout, showChat} from "./utils/phoneLayout.js";
import {focusMessageBox} from "./utils/panelFocus.js";
import {
	actAsButton,
	fromKeyboard,
	headerButton,
	nameWithMentions,
	plusButton,
} from "./utils/viewKeys.js";
import {apiFetch} from "./utils/apiFetch.js";
import {isInstanceFeatureEnabled} from "./utils/instanceConfig.js";
import {refusalText, showRefusal} from "./utils/showRefusal.js";

class Direct extends Guild {
	channels: Group[];
	getUnixTime(): number {
		throw new Error("Do not call this for Direct, it does not make sense");
	}
	discovery: Discovery;
	constructor(json: dirrectjson[], owner: Localuser) {
		super(-1, owner, null);
		this.message_notifications = 0;
		this.channels = [];
		// @ts-ignore it's a hack, but it's a hack that works
		this.properties = {};
		this.roles = [];
		this.roleids = new Map();
		this.prevchannel = undefined;
		this.properties.name = I18n.DMs.name();
		for (const thing of json) {
			const temp = new Group(thing, this);
			this.channels.push(temp);
			this.localuser.channelids.set(temp.id, temp);
		}
		this.headchannels = this.channels;
		this.discovery = new Discovery(this);
	}
	createChannelpac(json: any) {
		const thischannel = new Group(json, this);
		this.channels.push(thischannel);
		this.localuser.channelids.set(thischannel.id, thischannel);
		this.sortchannels();
		return thischannel;
	}
	delChannel(json: channeljson) {
		const channel = this.localuser.channelids.get(json.id) as Group;
		super.delChannel(json);
		if (channel) {
			channel.del();
		}
	}
	freindDiv?: HTMLDivElement;
	getHTML() {
		const voiceArea = document.getElementById("voiceArea") as HTMLElement;
		voiceArea.innerHTML = "";
		return super.getHTML();
	}
	redrawChannelList() {
		const friendsOpen = this.freindDiv?.classList.contains("viewChannel");
		super.redrawChannelList();
		// Unlike a guild's channels, every row here is built new: mark the open one again.
		if (friendsOpen) this.freindDiv?.classList.add("viewChannel");
		const open = this.localuser.channelfocus;
		if (open?.guild === this) open.myhtml?.classList.add("viewChannel");
	}
	/** The DM list, with the Friends and new-DM rows above it. */
	buildChannelList() {
		const ddiv = document.createElement("div");
		const build = super.buildChannelList();

		const freindDiv = document.createElement("div");
		freindDiv.classList.add("liststyle", "flexltr", "friendsbutton");

		const icon = document.createElement("span");
		icon.classList.add("svgicon", "svg-friends", "space");
		freindDiv.append(icon);
		this.freindDiv = freindDiv;

		freindDiv.append(I18n.friends.friends());
		actAsButton(freindDiv);
		freindDiv.onclick = () => {
			this.loadChannel(null);
			showChat();
		};

		const newDm = document.createElement("div");
		newDm.classList.add("flexltr", "dmline");
		const closedChats = this.makeClosedChatsButton();
		newDm.onclick = (event) => {
			if (!closedChats.contains(event.target as Node)) this.makeGroup();
		};

		// The plus's click reaches the row, which a mouse can use all of.
		newDm.append(I18n.dms(), closedChats, plusButton(I18n.group.new()));

		ddiv.append(freindDiv, newDm, build);
		return ddiv;
	}
	private closedChatsListed?: Promise<boolean | undefined>;
	/** Hidden until the server has shown that it can list closed chats. */
	private makeClosedChatsButton() {
		const button = headerButton(I18n.DMs.closedChats(), "svg-archive");
		button.classList.add("closedChatsBtn");
		new Hover(I18n.DMs.closedChats()).addEvent(button, true);
		button.hidden = true;
		button.onclick = () => showClosedChats(this.localuser);
		// The rows are built again on every change: one clear answer does for all of them.
		this.closedChatsListed ??= listsClosedChats(this.localuser);
		void this.closedChatsListed.then((listed) => {
			button.hidden = !listed;
			if (listed === undefined) this.closedChatsListed = undefined;
		});
		return button;
	}
	async loadChannel(id?: string | null | undefined, addstate = true, message?: string) {
		if (id === "discover") {
			if (this.localuser.instanceConfigPromise) {
				await this.localuser.instanceConfigPromise;
			}
			if (!isInstanceFeatureEnabled(this.localuser?.instanceConfig, "guild_discovery_enabled")) {
				await super.loadChannel(undefined, addstate, message);
				return;
			}
			this.removePrevChannel();
			this.discovery.makeMenu();
			return;
		}
		await super.loadChannel(id, addstate, message);
	}
	async makeGroup() {
		const dio = new Dialog(I18n.group.select());
		const opt = dio.options;
		dio.show();
		const invited = await User.makeSelector(
			opt,
			I18n.group.createdm(),
			[...this.localuser.inrelation].filter((_) => _.relationshipType === 1),
			{dialog: dio},
		);
		dio.hide();
		if (invited && invited.size !== 0) {
			const res = await apiFetch(this.localuser.info.api + "/users/@me/channels", {
				method: "POST",
				headers: this.headers,
				body: JSON.stringify({
					recipients: [...invited].map((_) => _.id),
				}),
			}).catch(() => undefined);
			const json = res?.ok
				? ((await res
						.clone()
						.json()
						.catch(() => null)) as {id?: string} | null)
				: null;
			if (!json?.id) {
				new Dialog(await refusalText(res)).show();
				return;
			}
			this.localuser.showChannel(json.id);
		}
	}
	noChannel(addstate: boolean) {
		if (addstate) {
			history.pushState([this.id, undefined], "", "/channels/" + this.id);
		}
		if (this.freindDiv) {
			this.freindDiv.classList.add("viewChannel");
		}
		this.localuser.pageTitle(I18n.friends.friendlist());
		const channelTopic = document.getElementById("channelTopic") as HTMLSpanElement;
		channelTopic.removeAttribute("hidden");
		channelTopic.textContent = "";
		channelTopic.onclick = () => {};

		const loading = document.getElementById("loadingdiv") as HTMLDivElement;
		loading.classList.remove("loading");
		this.localuser.getSidePannel();

		const messages = document.getElementById("scrollWrap") as HTMLDivElement;
		Channel.clearScrollWrapLeaks();
		for (const thing of Array.from(messages.getElementsByClassName("messagecontainer"))) {
			thing.remove();
		}
		const container = document.createElement("div");
		container.classList.add("messagecontainer", "flexttb", "friendcontainer");

		messages.append(container);
		const checkVoid = () => {
			if (this.localuser.channelfocus !== undefined || this.localuser.lookingguild !== this) {
				this.localuser.relationshipsUpdate = () => {};
			}
		};
		function genuserstrip(user: User, icons: HTMLElement): HTMLElement {
			const div = document.createElement("div");
			div.classList.add("flexltr", "liststyle");
			user.bind(div);
			div.append(user.buildpfp(undefined, div));

			const userinfos = document.createElement("div");
			userinfos.classList.add("flexttb");
			const username = document.createElement("span");
			username.textContent = user.name;
			user.subName(username);
			userinfos.append(username, user.getStatus());
			div.append(userinfos);
			User.contextmenu.bindContextmenu(div, user, undefined);
			userinfos.style.flexGrow = "1";

			div.append(icons);
			return div;
		}
		const mountAddFriend = (parent: HTMLElement) => {
			const float = new Float("");
			const form = float.options.addForm(
				"",
				() => {
					const box = text.input.deref();
					if (!box) return;
					box.value = "";
					box.placeholder = I18n.friends.requestsent();
				},
				{
					method: "POST",
					fetchURL: this.info.api + "/users/@me/relationships",
					api: this.info.api,
					headers: this.headers,
				},
			);
			const text = form.addTextInput(I18n.friends.addfriendpromt(), "username");
			form.onErrorBody = (e, status) => {
				if (status === 404 || e.code === 404) throw new FormError(text, I18n.friends.notfound());
				// Spacebar's messages are plain ("You already sent a friend request").
				if (typeof e.message === "string") {
					throw new FormError(text, e.message.split("Error: ")[1] ?? e.message);
				}
			};
			form.addPreprocessor((obj: any) => {
				const [username, discriminator] = obj.username.split("#");
				obj.username = username;
				obj.discriminator = discriminator;
				if (!discriminator) {
					throw new FormError(text, I18n.friends.discnotfound());
				}
			});
			parent.append(float.generateHTML());
		};
		const genAddFriend = () => {
			this.localuser.relationshipsUpdate = () => {};
			container.innerHTML = "";
			mountAddFriend(container);
		};

		const genOnline = () => {
			this.localuser.relationshipsUpdate = genOnline;
			checkVoid();
			container.innerHTML = "";
			container.append(I18n.friends["online:"]());
			for (const user of this.localuser.inrelation) {
				if (user.relationshipType === 1 && user.online) {
					const buttonc = document.createElement("div");
					const button1 = document.createElement("span");
					button1.classList.add("svg-frmessage", "svgicon");
					buttonc.append(button1);
					buttonc.classList.add("friendlyButton");
					buttonc.onclick = (e) => {
						e.stopImmediatePropagation();
						user.opendm();
					};
					container.append(genuserstrip(user, buttonc));
				}
			}
		};
		const genAll = () => {
			this.localuser.relationshipsUpdate = genAll;
			checkVoid();
			container.innerHTML = "";
			container.append(I18n.friends["all:"]());
			for (const user of this.localuser.inrelation) {
				if (user.relationshipType === 1) {
					const buttonc = document.createElement("div");
					const button1 = document.createElement("span");
					button1.classList.add("svg-frmessage", "svgicon");
					buttonc.append(button1);
					buttonc.classList.add("friendlyButton");
					buttonc.onclick = (e) => {
						e.stopImmediatePropagation();
						user.opendm();
					};
					container.append(genuserstrip(user, buttonc));
				}
			}
		};
		const genPending = () => {
			this.localuser.relationshipsUpdate = genPending;
			checkVoid();
			container.innerHTML = "";
			container.append(I18n.friends["pending:"]());
			for (const user of this.localuser.inrelation) {
				if (user.relationshipType === 3 || user.relationshipType === 4) {
					const buttons = document.createElement("div");
					buttons.classList.add("flexltr");
					const buttonc = document.createElement("div");
					const button1 = document.createElement("span");
					button1.classList.add("svgicon", "svg-x");
					if (user.relationshipType === 3) {
						const buttonc = document.createElement("div");
						const button2 = document.createElement("span");
						button2.classList.add("svgicon", "svg-x");
						button2.classList.add("svg-addfriend");
						buttonc.append(button2);
						buttonc.classList.add("friendlyButton");
						buttonc.append(button2);
						buttons.append(buttonc);
						buttonc.onclick = (e) => {
							e.stopImmediatePropagation();
							user.changeRelationship(1);
							outerDiv.remove();
						};
					}
					buttonc.append(button1);
					buttonc.classList.add("friendlyButton");
					buttonc.onclick = (e) => {
						e.stopImmediatePropagation();
						user.changeRelationship(0);
						outerDiv.remove();
					};
					buttons.append(buttonc);
					const outerDiv = genuserstrip(user, buttons);
					container.append(outerDiv);
				}
			}
		};
		const genBlocked = () => {
			this.localuser.relationshipsUpdate = genBlocked;
			checkVoid();
			container.innerHTML = "";
			container.append(I18n.friends.blockedusers());
			for (const user of this.localuser.inrelation) {
				if (user.relationshipType === 2) {
					const buttonc = document.createElement("div");
					const button1 = document.createElement("span");
					button1.classList.add("svg-x", "svgicon");
					buttonc.append(button1);
					buttonc.classList.add("friendlyButton");
					buttonc.onclick = (e) => {
						user.changeRelationship(0);
						e.stopImmediatePropagation();
						outerDiv.remove();
					};
					const outerDiv = genuserstrip(user, buttonc);
					container.append(outerDiv);
				}
			}
		};

		const addFriendTab = {label: I18n.friends.addfriend(), activate: genAddFriend};
		const friendTabs = [
			{label: I18n.friends.online(), activate: genOnline},
			{label: I18n.friends.all(), activate: genAll},
			{label: I18n.friends.pending(), activate: genPending},
			{label: I18n.friends.blocked(), activate: genBlocked},
			addFriendTab,
		];

		// The header has both the row of tabs and the menu button, and style.css shows one of
		// them, so a window that changes width keeps the open tab and what is typed in it.
		const menuBtn = document.createElement("button");
		menuBtn.classList.add("friendListMenuBtn");
		menuBtn.setAttribute("aria-haspopup", "dialog");
		let shownTab: (typeof friendTabs)[number] | undefined;
		const openTab = (tab: (typeof friendTabs)[number]) => {
			// Drawn again, the form would lose what is typed in it.
			if (tab === shownTab) return;
			// In a dialog over the open list.
			if (tab === addFriendTab && inPhoneLayout()) {
				mountAddFriend(new Dialog(tab.label).show());
				return;
			}
			shownTab = tab;
			menuBtn.textContent = tab.label;
			menuBtn.setAttribute("aria-label", `${tab.label}, ${I18n.friends.friendlist()}`);
			markOpenTab(rowButtons);
			tab.activate();
		};
		// Takes a button for each of friendTabs, in their order.
		const markOpenTab = (buttons: (HTMLButtonElement | undefined)[]) => {
			for (const [i, button] of buttons.entries()) {
				button?.classList.add("friendTab");
				if (friendTabs[i] === shownTab) button?.setAttribute("aria-current", "true");
				else button?.removeAttribute("aria-current");
			}
		};
		menuBtn.onclick = () => {
			const d = new Dialog(I18n.friends.friendlist());
			const choices = friendTabs.map((tab) =>
				d.options.addButtonInput("", tab.label, () => {
					openTab(tab);
					d.hide();
				}),
			);
			d.show();
			markOpenTab(choices.map((choice) => choice.buttonHtml));
		};
		const row = document.createElement("span");
		row.classList.add("friendTabRow");
		const rowButtons = friendTabs.map((tab) => {
			const btn = document.createElement("button");
			btn.textContent = tab.label;
			btn.onclick = () => openTab(tab);
			return btn;
		});
		row.append(...rowButtons);
		const tabs = document.createElement("div");
		tabs.classList.add("friendTabs");
		tabs.append(row, menuBtn);
		channelTopic.append(tabs);
		const fit = new ResizeObserver(() => {
			const [needs, has] = [row, tabs].map((element) => element.getBoundingClientRect().width);
			tabs.classList.toggle("noRoom", needs > has + 0.5);
		});
		fit.observe(tabs);
		fit.observe(row);
		openTab(friendTabs[0]);
	}
	get mentions() {
		let mentions = 0;
		for (const thing of this.localuser.inrelation) {
			if (thing.relationshipType === 3) {
				mentions += 1;
			}
		}
		return mentions;
	}
	/** The number on this one is of friend requests (`mentions`). */
	protected iconLabel(requests: number) {
		const {name} = this.properties;
		return requests ? `${name}, ${I18n.friends.requestCount(String(requests))}` : name;
	}
	giveMember(_member: memberjson) {
		throw new Error("not a real guild, can't give member object");
	}
	getRole() {
		return null;
	}
	hasRole() {
		return false;
	}
	isAdmin() {
		return false;
	}
	unreaddms() {
		for (const thing of this.channels) {
			(thing as Group).unreads();
		}
	}
}

const dmPermissions = new Permissions("0");
dmPermissions.setPermission("ADD_REACTIONS", 1);
dmPermissions.setPermission("VIEW_CHANNEL", 1);
dmPermissions.setPermission("SEND_MESSAGES", 1);
dmPermissions.setPermission("EMBED_LINKS", 1);
dmPermissions.setPermission("ATTACH_FILES", 1);
dmPermissions.setPermission("READ_MESSAGE_HISTORY", 1);
dmPermissions.setPermission("MENTION_EVERYONE", 1);
dmPermissions.setPermission("USE_EXTERNAL_EMOJIS", 1);
dmPermissions.setPermission("USE_APPLICATION_COMMANDS", 1);
dmPermissions.setPermission("USE_EXTERNAL_STICKERS", 1);
dmPermissions.setPermission("USE_EMBEDDED_ACTIVITIES", 1);
dmPermissions.setPermission("USE_SOUNDBOARD", 1);
dmPermissions.setPermission("USE_EXTERNAL_SOUNDS", 1);
dmPermissions.setPermission("SEND_VOICE_MESSAGES", 1);
dmPermissions.setPermission("SEND_POLLS", 1);
dmPermissions.setPermission("USE_EXTERNAL_APPS", 1);

dmPermissions.setPermission("CONNECT", 1);
dmPermissions.setPermission("SPEAK", 1);
dmPermissions.setPermission("STREAM", 1);
dmPermissions.setPermission("USE_VAD", 1);
class Group extends Channel {
	users: User[];
	owner_id?: string;
	/** Whether the server supplied an explicit `json.name` (so an explicit custom name that
	 * happens to match `defaultName()` is still recognized as custom). Undefined on bare test
	 * prototypes, which fall back to comparing `this.name === this.defaultName()`. */
	private hasCustomName?: boolean;
	static groupcontextmenu = new Contextmenu<Group, undefined>("channel menu", true);
	static groupMenu = this.makeGroupMenu();
	static makeGroupMenu() {
		const menu = new Contextmenu<Group, User>("group menu", true);
		menu.addButton(
			function (user) {
				return I18n.member.kick(isolate(user.name), isolate(this.name));
			},
			async function (user) {
				const res = await apiFetch(this.info.api + `/channels/${this.id}/recipients/${user.id}`, {
					method: "DELETE",
					headers: this.headers,
				}).catch(() => undefined);
				if (!res?.ok) return showRefusal(res);
			},
			{
				group: "default",
				visible: function (user) {
					return this.localuser.user.id !== user.id && this.owner_id === this.localuser.user.id;
				},
				color: "red",
			},
		);
		return menu;
	}

	static setupcontextmenu() {
		this.groupcontextmenu.addButton(
			() => I18n.DMs.markRead(),
			function (this: Group) {
				this.readbottom();
			},
			{
				group: "dm",
			},
		);
		this.groupcontextmenu.excludeGroup("dmPerson");

		this.groupcontextmenu.addSeperator(undefined, "dm");

		this.groupcontextmenu.addButton(
			() => I18n.group.edit(),
			function () {
				this.edit();
			},
			{
				visible: function () {
					return this.type !== 1;
				},
			},
		);

		this.groupcontextmenu.addButton(
			() => I18n.DMs.close(),
			function (this: Group) {
				this.deleteChannel();
			},
			{
				color: "red",
				group: "dm",
			},
		);

		this.groupcontextmenu.addButton(
			() => I18n.DMs.add(),
			function (this: Group) {
				this.addPerson();
			},
			{
				visible: function () {
					return !this.recipientDeleted;
				},
				group: "dm",
			},
		);

		this.groupcontextmenu.addSeperator(undefined, "dm");

		this.groupcontextmenu.addButton(
			() => I18n.DMs.copyId(),
			function (this: Group) {
				navigator.clipboard.writeText(this.id);
			},
			{
				group: "id",
			},
		);
	}

	async addPerson() {
		const d = new Dialog(I18n.DMs.add());
		const options = [...this.localuser.inrelation]
			.filter((user) => user.relationshipType === 1)
			.filter((user) => !this.users.includes(user));
		d.show();
		const users = await User.makeSelector(d.options, I18n.DMs.addPerson(), options, {
			single: true,
			dialog: d,
		});
		d.hide();
		if (!users) return;
		const [user] = [...users];
		if (!user) return;
		const res = await apiFetch(this.info.api + "/channels/" + this.id + "/recipients/" + user.id, {
			headers: this.headers,
			method: "PUT",
		}).catch(() => undefined);
		if (!res?.ok) return showRefusal(res);
	}
	edit() {
		const dio = new Dialog(I18n.group.edit());
		const form = dio.options.addForm("", () => {}, {
			fetchURL: this.info.api + "/channels/" + this.id,
			api: this.info.api,
			headers: this.headers,
			method: "PATCH",
			onlyChanged: true,
		});
		form.addTextInput(I18n.channel["name:"](), "name", {
			initText: this.isUnnamed() ? "" : this.name,
		});
		form.addImageInput(I18n.channel.icon(), "icon", {
			initImg: this.icon ? this.iconUrl() : undefined,
		});
		form.onSubmit = () => {
			dio.hide();
		};
		dio.show();
	}
	private isUnnamed(): boolean {
		return this.hasCustomName !== undefined
			? !this.hasCustomName
			: this.name === this.defaultName();
	}
	/** An unnamed group's name IS its recipient list: when no custom server name is set,
	 * membership changes recompute it (updateChannel does the same on its event). */
	private refreshDefaultNameIfUnnamed(wasUnnamed: boolean): void {
		if (!wasUnnamed) return;
		this.name = this.defaultName();
		const span = this.nameSpan.deref();
		if (span) span.textContent = this.name;
		this.labelBadge();
	}
	addRec(user: User) {
		if (!this.users.includes(user)) {
			const wasUnnamed = this.isUnnamed();
			this.users.push(user);
			if (!this.icon) {
				this.refreshGroupIcons();
			}
			this.refreshDefaultNameIfUnnamed(wasUnnamed);
		}
		if (this.localuser.channelfocus === this) {
			this.localuser.memberListQue();
		}
	}
	removeRec(user: User) {
		if (this.users.includes(user)) {
			const wasUnnamed = this.isUnnamed();
			this.users = this.users.filter((u) => u !== user);
			if (!this.icon) {
				this.refreshGroupIcons();
			}
			this.refreshDefaultNameIfUnnamed(wasUnnamed);
		}
		if (this.localuser.channelfocus === this) {
			this.localuser.memberListQue();
		}
	}
	updateChannel(json: channeljson): void {
		super.updateChannel(json);
		// A DM's JSON names no guild, and an unnamed group has no name: keep the DM's own.
		this.guild_id = "@me";
		this.hasCustomName = Boolean(json.name);
		this.name = json.name || this.defaultName();
		const span = this.nameSpan.deref();
		if (span) span.textContent = this.name;
		this.labelBadge();
		// Same guard as Channel.updateChannel: an omitted owner_id is no ownership change.
		if (json.owner_id !== undefined) {
			this.owner_id = json.owner_id ?? undefined;
		}
		this.icon = json.icon ?? undefined;
		this.refreshGroupIcons();
		// Ownership moves with this same event (an owner's leave crowns the lowest remaining
		// recipient), so the owner-only UI redraws like addRec/removeRec do.
		if (this.localuser.channelfocus === this) {
			this.localuser.memberListQue();
		}
	}
	defaultName() {
		return this.users.map((_) => _.name).join(", ") || this.localuser.user.name;
	}
	constructor(json: dirrectjson, owner: Direct) {
		super(-1, owner, json.id);

		this.icon = json.icon ?? undefined;
		this.type = json.type;
		this.owner_id = json.owner_id ?? undefined;

		json.recipients = json.recipients.filter((_) => _.id !== this.localuser.user.id);
		const userSet = new Set(json.recipients.map((user) => new User(user, this.localuser)));
		if (userSet.size === 0) {
			userSet.add(this.localuser.user);
		}

		this.users = [...userSet];
		this.hasCustomName = Boolean(json.name);
		this.name = json.name || this.defaultName();

		userSet.add(this.localuser.user);

		this.parent_id!;
		this.parent!;
		this.children = [];
		this.guild_id = "@me";
		this.permission_overwrites = new Map();
		if (json.last_message_id) {
			this.setLastMessageId(json.last_message_id);
		} else {
			this.lastmessageid = undefined;
		}
		this.mentions = 0;

		this.setUpInfiniteScroller();
		this.updatePosition();
	}
	updatePosition(time?: number) {
		if (time) {
			this.position = time;
		} else if (this.lastmessage) {
			this.position = this.lastmessage.getTimeStamp();
		} else if (this.lastmessageid) {
			this.position = SnowFlake.stringToUnixTime(this.lastmessageid);
		} else {
			this.position = 0;
		}
		this.position = -Math.max(this.position, this.getUnixTime());

		const html = this.html?.deref();
		if (!html) return;
		const parent = html.parentElement;
		if (!parent) return;
		parent.prepend(html);
	}
	createguildHTML() {
		const div = document.createElement("div");
		const isSingle = this.type === 1 && this.users[0];
		Group.groupcontextmenu.bindContextmenu(
			div,
			this,
			undefined,
			undefined,
			undefined,
			undefined,
			undefined,
			!isSingle,
		);
		if (isSingle) {
			User.contextmenu.bindContextmenu(div, this.users[0], undefined);
		}
		this.html = new WeakRef(div);
		div.classList.add("flexltr", "liststyle");
		const myhtml = document.createElement("span");
		myhtml.classList.add("ellipsis");
		myhtml.textContent = this.type === 1 && this.users[0] ? this.users[0].name : this.name;
		this.nameSpan = new WeakRef(myhtml);

		const icon = this.makeIcon();
		if (this.type !== 1) {
			this.groupDmDiv = new WeakRef(icon);
		}
		div.appendChild(icon);

		div.appendChild(myhtml);
		(div as any).myinfo = this;
		actAsButton(div);
		div.onclick = (_) => {
			this.getHTML();
			showChat();
		};

		return div;
	}
	getname() {
		return this.name;
	}
	notititle(message: Message) {
		if (this.users.length === 1) {
			return message.author.username;
		} else {
			return isolate(this.getname()) + " > " + isolate(message.author.username);
		}
	}
	readStateInfo(json: readyjson["d"]["read_state"]["entries"][0]): void {
		super.readStateInfo(json);
	}
	readbottom() {
		super.readbottom();
		this.unreads();
	}
	get hasunreads() {
		return this.mentions !== 0;
	}
	all: WeakRef<HTMLElement> = new WeakRef(document.createElement("div"));
	noti?: WeakRef<HTMLElement>;
	del() {
		const all = this.all.deref();
		if (all) {
			all.remove();
		}
		this.badgeGroupDmDiv = undefined;
		if (this.myhtml) {
			this.myhtml.remove();
		}
	}
	groupDmDiv?: WeakRef<HTMLElement>;
	badgeGroupDmDiv?: WeakRef<HTMLElement>;
	private populateGroupIcon(div: HTMLElement): HTMLElement {
		div.replaceChildren();
		div.classList.add("groupDmDiv");
		if (this.icon) {
			const img = createImg(
				this.info.cdn +
					"/channel-icons/" +
					this.id +
					"/" +
					this.icon +
					".png" +
					new CDNParams({expectedSize: 32}),
			);
			img.classList.add("pfp");
			div.append(img);
		} else {
			for (const user of this.users.slice(0, 5)) {
				div.append(user.buildpfp(undefined));
			}
		}
		return div;
	}
	makeIcon(): HTMLElement {
		if (this.type === 1) {
			return this.users[0].buildstatuspfp(this);
		}
		return this.populateGroupIcon(document.createElement("div"));
	}
	private refreshGroupIcons(): void {
		if (this.type === 1) return;
		const rowIcon = this.groupDmDiv?.deref();
		if (rowIcon?.isConnected) {
			this.populateGroupIcon(rowIcon);
		}
		const badgeIcon = this.badgeGroupDmDiv?.deref();
		if (badgeIcon?.isConnected) {
			this.populateGroupIcon(badgeIcon);
		}
	}
	/** The icon in the server list is the button, so its name follows the chat's and the count. */
	private labelBadge() {
		const name = this.type === 1 && this.users[0] ? this.users[0].name : this.name;
		this.all
			.deref()
			?.firstElementChild?.setAttribute("aria-label", nameWithMentions(name, this.mentions));
	}
	unreads() {
		const sentdms = document.getElementById("sentdms") as HTMLDivElement; //Need to change sometime
		let current = this.all.deref();
		if (!current || !document.body.contains(current)) current = undefined;
		if (this.mentions) {
			{
				const noti = this.noti?.deref();
				// A badge removed when mentions hit 0 may still be alive (not yet collected).
				if (noti?.isConnected) {
					noti.textContent = this.mentions + "";
					this.labelBadge();
					return;
				}
			}
			const div = document.createElement("div");
			div.classList.add("servernoti");
			const noti = document.createElement("div");
			noti.classList.add("unread", "notiunread", "pinged");
			noti.textContent = "" + this.mentions;
			this.noti = new WeakRef(noti);
			const buildpfp = this.makeIcon();
			if (this.type !== 1) {
				this.badgeGroupDmDiv = new WeakRef(buildpfp);
			}
			this.all = new WeakRef(div);
			buildpfp.classList.add("mentioned");
			actAsButton(buildpfp);
			div.append(buildpfp, noti);
			this.labelBadge();
			sentdms.append(div);
			div.onclick = async (event) => {
				this.guild.loadGuild();
				const opened = this.getHTML();
				showChat();
				await opened;
				// Reading the chat takes the badge away, and the focus with it.
				if (fromKeyboard(event)) focusMessageBox(sentdms);
			};
		} else {
			current?.remove();
			this.badgeGroupDmDiv = undefined;
		}
	}

	hasPermission(name: string): boolean {
		return dmPermissions.hasPermission(name);
	}
	get recipientDeleted(): boolean {
		return this.type === 1 && !!this.users[0] && isDeletedAccount(this.users[0]);
	}
	get canMessage(): boolean {
		return !this.recipientDeleted && super.canMessage;
	}
	async messageCreate(messagep: messageCreateJson): Promise<void> {
		await super.messageCreate(messagep);
		this.updatePosition();
	}
}
export {Direct, Group};

Group.setupcontextmenu();
