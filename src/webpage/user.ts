import {isolate, isolatedName} from "./utils/bidi.js";
import {isDeletedAccount} from "./utils/deletedAccount.js";
import {Member} from "./member.js";
import {MarkDown} from "./markdown.js";
import {Contextmenu} from "./contextmenu.js";
import {Localuser} from "./localuser.js";
import {Guild} from "./guild.js";
import {SnowFlake} from "./snowflake.js";
import {
	ConnectionJson,
	highMemberJSON,
	presencejson,
	PublicConnectedAccount,
	relationEventJson,
	userjson,
	webhookInfo,
} from "./jsontypes.js";
import {Role} from "./role.js";
import {Search} from "./search.js";
import {I18n} from "./i18n.js";
import {Emoji} from "./emoji.js";
import {Hover} from "./hover.js";
import {Dialog, Float, Options} from "./settings.js";
import {createImg, removeAni, safeImg, safeImgUrl} from "./utils/utils.js";
import {Direct} from "./direct.js";
import {Permissions} from "./permissions.js";
import {Channel} from "./channel.js";
import {enterPanel, namePanel} from "./utils/panelFocus.js";
import {fromKeyboard} from "./utils/viewKeys.js";
import {getDeveloperSettings} from "./utils/storage/devSettings";
import {ReportMenu} from "./reporting/report.js";
import {CDNParams} from "./utils/cdnParams.js";
import {cssUrl, externalUrl, trimTrailingSlashes} from "./utils/netUtils.js";
import {ImagesDisplay} from "./disimg.js";
import {File} from "./file.js";
import {BOT_HIDE_TAG, getBotConfigs, setBotConfigs} from "./utils/storage/botConfigs.js";
import {assignableKey} from "./utils/assignableKey.js";
import {apiFetch} from "./utils/apiFetch.js";
import {refusalText, showRefusal} from "./utils/showRefusal.js";

type customBadgeDefinition = {
	important?: boolean;
	description?: string;
	image: string;
};

type customBadgeEntry = {
	name: string;
	important: boolean;
	description: string;
	image: string;
};

type customBadgeFile = Record<string, Record<string, Record<string, customBadgeDefinition>>>;
export const userVolMenu = new Contextmenu<Localuser, string>("user vol stacked", true);
userVolMenu.addSlider(
	() => I18n.Voice.userVol(),
	(local, id, e) => {
		local.setUserAudio(id, e);
	},
	undefined,
	"default",
	{
		startVal: (local, id) => {
			return local.getUserAudio(id);
		},
	},
);
/** The public badge ids in a user's public_flags, in bit order. */
export function badgeIdsFromFlags(publicFlags: number): string[] {
	const ids = [
		"staff",
		"partner",
		"certified_moderator",
		"hypesquad",
		"hypesquad_house_1",
		"hypesquad_house_2",
		"hypesquad_house_3",
		"bug_hunter_level_1",
		"bug_hunter_level_2",
		"active_developer",
		"verified_developer",
		"early_supporter",
		"premium",
		"guild_booster_lvl1",
		"guild_booster_lvl2",
		"guild_booster_lvl3",
		"guild_booster_lvl4",
		"guild_booster_lvl5",
		"guild_booster_lvl6",
		"guild_booster_lvl7",
		"guild_booster_lvl8",
		"guild_booster_lvl9",
		"bot_commands",
		"automod",
		"application_guild_subscription",
		"legacy_username",
		"quest_completed",
	];
	// Bit-indexed over the known ids: shifting the value itself never ends once the sign bit
	// is set (>> is arithmetic, -1 stays -1), and bits past the list have no id.
	return ids.filter((_, bit) => (publicFlags & (1 << bit)) !== 0);
}
const USER_INTERNAL_KEYS = new Set([
	"id",
	"uid",
	"owner",
	"members",
	"elms",
	"updateStatusSet",
	"contextMap",
	"localstatusUpdate",
	"profileBadges",
	"hypotheticalpfp",
	"hypotheticalbanner",
	"relationshipType",
	"_botAvatar",
]);

class User extends SnowFlake {
	private static customBadgeSource: Promise<customBadgeFile | null> | null = null;
	private static customBadgeCache = new Map<string, customBadgeEntry[]>();
	owner: Localuser;
	hypotheticalpfp!: boolean;
	avatar: string | null = null;
	uid: string;
	username: string = "";
	nickname: string | null = null;
	relationshipType: 0 | 1 | 2 | 3 | 4 | 5 | 6 = 0;
	bio!: MarkDown;
	discriminator: string = "";
	pronouns?: string;
	bot: boolean = false;
	public_flags: number = 0;
	webhook?: webhookInfo;
	accent_color?: number | null;
	banner: string | undefined;
	hypotheticalbanner!: boolean;
	premium_since?: string | null;
	premium_type?: number | null;
	theme_colors: [number, number] | null = null;
	badge_ids: string[] = [];
	members: WeakMap<Guild, Member | undefined | Promise<Member | undefined>> = new WeakMap();
	status!: string;
	avatar_decoration_data?: {
		asset: string;
		sku_id: string;
	} | null;
	/** The NSFW attestation flag, tri-state on Discord's wire (null = unattested). mainuserjson
	 * types it for the @me payload, and the repo's own types hedge that other users' profile
	 * responses may carry it too (highMemberJSON; checkfortmi's bad-set) — but only the self
	 * user's INSTANCE receives a value, via userupdate's dynamic copy at the @me construction.
	 * This declaration types the reads (channel.ts nsfwPannel + nsfwGated). */
	nsfw_allowed?: boolean | null;

	/** This user's profile badges, loaded into localuser.badges once (reset by new badge_ids). */
	private profileBadges: Promise<boolean> | undefined;
	get headers() {
		return this.localuser.headers;
	}

	constructor(userjson: userjson, owner: Localuser, dontclone: boolean = false) {
		super(userjson.id);
		this.owner = owner;
		if (getDeveloperSettings().logBannedFields && owner.user && owner.user.id !== userjson.id) {
			this.checkfortmi(userjson);
		}
		if (!owner) {
			console.error("missing localuser");
		}
		this.uid = User.cacheKey(userjson);
		userjson.uid = this.uid;
		if (dontclone) {
			this.userupdate(userjson);
			this.hypotheticalpfp = false;
		} else {
			return User.checkuser(userjson, owner);
		}
	}
	static makeSelector(
		opt: Options,
		doneText: string,
		options: User[],
		{
			single = false,
			addText = I18n.add(),
			dialog,
		}: {single?: boolean; addText?: string; dialog?: Dialog} = {},
	): Promise<Set<User> | void> {
		return new Promise<Set<User> | void>((res) => {
			if (dialog) {
				const prev = dialog.onhide;
				dialog.onhide = () => {
					prev();
					res();
				};
			}
			const div = document.createElement("div");
			div.classList.add("flexttb", "friendGroupSelect");

			const invited = new Set<User>();

			const makeList = (search: string) => {
				const list = options
					.map((user) => [user, user.compare(search)] as const)
					.filter((_) => _[1] !== 0)
					.sort((a, b) => a[1] - b[1])
					.map((_) => _[0]);
				div.innerHTML = "";
				div.append(
					...list.map((user) => {
						const div = document.createElement("div");
						div.classList.add("flexltr");

						//TODO implement status stuff here once spacebar really supports it
						div.append(user.buildpfp(), user.name);
						if (single) {
							const button = document.createElement("button");
							button.textContent = addText;
							div.append(button);
							button.onclick = () => res(new Set([user]));
						} else {
							const check = document.createElement("input");
							check.type = "checkbox";
							check.checked = invited.has(user);
							check.onchange = () => {
								if (check.checked) {
									invited.add(user);
								} else {
									invited.delete(user);
								}
							};
							div.append(check);
						}
						return div;
					}),
				);
			};
			opt.addTextInput("", () => {}).onchange = makeList;
			opt.addHTMLArea(div);
			const buttons = opt.addOptions("", {ltr: true});
			buttons.addButtonInput("", I18n.cancel(), () => {
				res();
			});
			buttons.addButtonInput("", doneText, async () => {
				res(invited);
			});

			makeList("");
			buttons.addContainerClass("expandButtons");
		});
	}
	compare(str: string) {
		function similar(str2: string | null | undefined) {
			if (!str2) return 0;
			const strl = Math.max(str.length, 1);
			if (str2.includes(str)) {
				return strl / str2.length;
			} else if (str2.toLowerCase().includes(str.toLowerCase())) {
				return strl / str2.length / 1.2;
			}
			return 0;
		}
		return Math.max(
			similar(this.name),
			similar(this.nickname),
			similar(this.username),
			similar(this.id) / 1.5,
		);
	}
	/**
	 * function is meant to check if userjson contains too much information IE non-public stuff
	 *
	 *
	 */
	checkfortmi(json: any) {
		if (json.data) {
			console.error("Server sent *way* too much info, this is really bad, it sent data");
		}
		const bad = new Set([
			"fingerprints",
			"extended_settings",
			"mfa_enabled",
			"nsfw_allowed",
			"premium_usage_flags",
			"totp_last_ticket",
			"totp_secret",
			"webauthn_enabled",
		]);
		if (!this.localuser.rights.getPermission("OPERATOR")) {
			//Unless the user is an operator, we really shouldn't ever see this
			bad.add("rights");
		}
		for (const thing of bad) {
			if (json.hasOwnProperty(thing)) {
				console.error(thing + " should not be exposed to the client");
			}
		}
	}
	tojson(): userjson {
		return {
			username: this.username,
			id: this.id,
			public_flags: this.public_flags,
			discriminator: this.discriminator,
			avatar: this.avatar,
			accent_color: this.accent_color,
			banner: this.banner,
			bio: this.bio.rawString,
			premium_since: this.premium_since,
			premium_type: this.premium_type,
			bot: this.bot,
			theme_colors: this.theme_colors,
			pronouns: this.pronouns,
			badge_ids: this.badge_ids,
		};
	}

	clone(): User {
		const json = this.tojson();
		json.id += "#clone";
		return new User(json, this.owner);
	}

	public getPresence(presence: presencejson | undefined): void {
		if (presence) {
			this.setstatus(presence.status);
		} else {
			this.setstatus("offline");
		}
	}
	get online() {
		return this.status && this.status != "offline";
	}
	setstatus(status: string): void {
		this.status = status;
		const has = this.statusChange();
		if (has) this.localstatusUpdate();
	}

	getStatus(): string {
		return this.status || "offline";
	}

	static contextmenu = new Contextmenu<User, Member | undefined>("User Menu");
	async opendm(message?: string) {
		for (const dm of (this.localuser.guildids.get("@me") as Direct).channels) {
			if ((dm.type === 1 || dm.type === undefined) && dm.users[0].id === this.id) {
				await this.localuser.showChannel(dm.id);
				if (message) {
					await dm.sendMessage(
						message,
						{
							attachments: [],
							embeds: [],
							replyingto: null,
							sticker_ids: [],
						},
						(res) => (res === "NotOk" ? dm.putBackRefused(message) : undefined),
					);
				}

				return;
			}
		}

		const res = await apiFetch(this.info.api + "/users/@me/channels", {
			method: "POST",
			body: JSON.stringify({recipients: [this.id]}),
			headers: this.localuser.headers,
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
		// Resolves once CHANNEL_CREATE has added the DM, so it can be looked up here.
		await this.localuser.showChannel(json.id);
		if (message) {
			const dm = this.localuser.channelids.get(json.id);
			await dm?.sendMessage(
				message,
				{
					attachments: [],
					embeds: [],
					replyingto: null,
					sticker_ids: [],
				},
				(res) => (res === "NotOk" ? dm.putBackRefused(message) : undefined),
			);
		}
	}
	async changeRelationship(type: 0 | 1 | 2 | 3 | 4 | 5) {
		// Registered before the request: the gateway event can arrive before the response.
		const refused = new AbortController();
		const relChange = this.localuser.relationChange(this.id, refused.signal);
		const url = `${this.info.api}/users/@me/relationships/${this.id}`;
		const res = await (
			type !== 0
				? apiFetch(url, {method: "PUT", headers: this.owner.headers, body: JSON.stringify({type})})
				: apiFetch(url, {method: "DELETE", headers: this.owner.headers})
		).catch(() => undefined);
		if (!res?.ok) {
			refused.abort();
			await showRefusal(res);
			return;
		}
		await relChange;
	}
	static setUpContextMenu(): void {
		this.contextmenu.findRebuilt = (from, user) =>
			from.matches(".memberListStyle") ? user.localuser.memberRow(user.id) : undefined;
		this.contextmenu.addGroup("dm");
		this.contextmenu.addSeperator();

		this.contextmenu.addButton(
			() => I18n.user.message(),
			function (this: User) {
				this.opendm();
			},
			{
				icon: {
					css: "svg-frmessage",
				},
				group: "dmPerson",
			},
		);

		this.contextmenu.addSeperator();

		this.contextmenu.addButton(
			() => I18n.user.block(),
			function (this: User) {
				this.block();
			},
			{
				visible: function () {
					return this.relationshipType !== 2 && this.id !== this.localuser.user.id;
				},
				color: "red",
			},
		);

		this.contextmenu.addButton(
			() => I18n.user.unblock(),
			function (this: User) {
				this.unblock();
			},
			{
				visible: function () {
					return this.relationshipType === 2 && this.id !== this.localuser.user.id;
				},
			},
		);
		this.contextmenu.addButton(
			() => I18n.user.friendReq(),
			function (this: User) {
				this.changeRelationship(1);
			},
			{
				visible: function () {
					return (
						(this.relationshipType === 0 || this.relationshipType === 3) &&
						this.id !== this.localuser.user.id &&
						!this.bot
					);
				},
				icon: {
					css: "svg-addfriend",
				},
			},
		);
		this.contextmenu.addButton(
			() => I18n.friends.removeFriend(),
			function (this: User) {
				this.changeRelationship(0);
			},
			{
				visible: function () {
					return this.relationshipType === 1 && this.id !== this.localuser.user.id;
				},
			},
		);
		this.contextmenu.addButton(
			function () {
				switch (this.relationshipType) {
					case 1:
						return I18n.user.nick.friend();
					case 2:
						return I18n.user.nick.foe();
					case 3:
						return I18n.user.nick.stalker();
					case 4:
						return I18n.user.nick.stalking();
					default:
						return "You shouldn't see this";
				}
			},
			function (this: User) {
				this.setFriendNick();
			},
			{
				visible: function () {
					return new Set([1, 2, 3, 4]).has(this.relationshipType);
				},
			},
		);
		this.contextmenu.addButton(
			() => I18n.user.viewProfile(),
			function (this: User, m, e) {
				this.buildprofile(e.clientX, e.clientY, m, 100000);
			},
		);
		this.contextmenu.addButton(
			() => I18n.user.viewBot(),
			async function (this: User, _m, e) {
				if (!this.webhook?.application_id || !e) return;
				const user = await this.localuser.getUser(this.webhook.application_id);
				if (user) user.buildprofile(e.clientX, e.clientY, undefined, 100000);
			},
			{
				visible: function () {
					return !!this.webhook?.application_id;
				},
				icon: function (this: User) {
					return {src: (this as any)._botAvatar || this.getpfpsrc()};
				},
			},
		);

		this.contextmenu.addSeperator();

		this.contextmenu.addButton(
			() => I18n.user.editServerProfile(),
			function (this: User, member: Member | undefined) {
				if (!member) return;
				member.showEditProfile();
			},
			{
				visible: function (member) {
					return member?.id === this.localuser.user.id;
				},
			},
		);

		this.contextmenu.addButton(
			() => I18n.user.editNick(),
			function (this: User, member: Member | undefined) {
				if (!member) return;
				member.showEditNick();
			},
			{
				visible: function (member) {
					return (
						!!member &&
						member?.id !== this.localuser.user.id &&
						!!member.guild.member?.hasPermission("MANAGE_NICKNAMES") &&
						member.guild.member.canActOn(member)
					);
				},
			},
		);

		this.contextmenu.addSeperator();

		const canManageRoles = (member: Member | undefined) =>
			member?.guild.member?.hasPermission("MANAGE_ROLES") ?? false;

		this.contextmenu.addButton(
			() => I18n.user.addRole(),
			async function (this: User, member: Member | undefined, e) {
				if (member) {
					e.stopPropagation();
					const roles: [Role, string[]][] = [];
					for (const role of member.guild.roles) {
						if (!role.canManage() || member.roles.indexOf(role) !== -1) {
							continue;
						}
						roles.push([role, [role.name]]);
					}
					const search = new Search(roles);
					const result = await search.find(e.x, e.y);
					if (!result) return;
					member.addRole(result);
				}
			},
			{
				visible: canManageRoles,
			},
		);
		this.contextmenu.addButton(
			() => I18n.user.removeRole(),
			async function (this: User, member: Member | undefined, e) {
				if (member) {
					e.stopPropagation();
					const roles: [Role, string[]][] = [];
					for (const role of member.roles) {
						// @everyone (the guild's own id) is every member's and can't be taken away.
						if (!role.canManage() || role.id === member.guild.id) {
							continue;
						}
						roles.push([role, [role.name]]);
					}
					const search = new Search(roles);
					const result = await search.find(e.x, e.y);
					if (!result) return;
					member.removeRole(result);
				}
			},
			{
				visible: canManageRoles,
			},
		);

		this.contextmenu.addSeperator();

		this.contextmenu.addButton(
			() => I18n.user.timeout(),
			function (this: User, member: Member | undefined) {
				member?.timeout();
			},
			{
				visible: function (member) {
					if (!member) return false;
					if (member.hasPermission("MODERATE_MEMBERS")) return false;

					return (
						!member.commuicationDisabledLeft() &&
						!!member.guild.member?.hasPermission("MODERATE_MEMBERS") &&
						member.guild.member.canActOn(member)
					);
				},
				color: "red",
				icon: {
					css: "svg-timeout",
				},
			},
		);
		this.contextmenu.addButton(
			() => I18n.user.unTimeout(),
			function (memb) {
				memb?.removeTimeout();
			},
			{
				visible: function (member) {
					if (!member) return false;

					return (
						!!member.commuicationDisabledLeft() &&
						!!member.guild.member?.hasPermission("MODERATE_MEMBERS") &&
						member.guild.member.canActOn(member)
					);
				},
				color: "red",
			},
		);

		this.contextmenu.addButton(
			() => I18n.user.kick(),
			function (this: User, member: Member | undefined) {
				member?.kick();
			},
			{
				visible: function (member) {
					if (!member) return false;
					const us = member.guild.member;
					if (!us || member.id === us.id) {
						return false;
					}
					return (
						us.hasPermission("KICK_MEMBERS") &&
						this.id !== this.localuser.user.id &&
						us.canActOn(member)
					);
				},
				icon: {
					css: "svg-userx",
				},
				color: "red",
			},
		);

		this.contextmenu.addButton(
			() => I18n.user.ban(),
			function (this: User, member: Member | undefined) {
				member?.ban();
			},
			{
				visible: function (member) {
					if (!member) return false;
					const us = member.guild.member;
					if (!us || member.id === us.id) {
						return false;
					}
					return (
						us.hasPermission("BAN_MEMBERS") &&
						this.id !== this.localuser.user.id &&
						us.canActOn(member)
					);
				},
				icon: {
					css: "svg-gavel",
				},
				color: "red",
			},
		);

		this.contextmenu.addSeperator();
		this.contextmenu.addButton(
			() => I18n.user.copyId(),
			function (this: User) {
				navigator.clipboard.writeText(this.id);
			},
		);
		this.contextmenu.addGroup("id");

		this.contextmenu.addSeperator();

		this.contextmenu.addButton(
			() => I18n.user.report(),
			async function (member) {
				const menu = await ReportMenu.makeReport("user", this.localuser, {user: this, member});
				menu?.spawnMenu();
			},
			{
				visible: function () {
					return this.id !== this.localuser.user.id;
				},
				color: "red",
			},
		);
		this.contextmenu.addButton(
			() => I18n.user.reportApp(),
			async function () {
				const menu = await ReportMenu.makeReport("application", this.localuser, {
					application_id: this.id,
				});
				menu?.spawnMenu();
			},
			{
				visible: function () {
					return this.bot && this.id !== this.localuser.user.id;
				},
				color: "red",
			},
		);

		this.contextmenu.addButton(
			() => I18n.user.instanceBan(),
			function (this: User) {
				const params = {
					reason: "",
					persistInstanceBan: true,
				};
				const menu = new Dialog("");
				const options = menu.float.options;
				options.addTitle(I18n.user.confirmInstBan(isolate(this.name)));
				options.addTextInput(I18n.member["reason:"](), () => {}, {}).onchange = (txt) => {
					params.reason = txt;
				};
				options.addCheckboxInput(I18n.member.persist(), () => {}, {
					initState: false,
				}).onchange = (checked) => {
					params.persistInstanceBan = !checked;
				};
				const opt = options.addOptions("", {ltr: true});
				opt.addButtonInput("", I18n.yes(), async () => {
					const res = await apiFetch(this.info.api + "/users/" + this.id + "/delete", {
						headers: this.localuser.headers,
						method: "POST",
						body: JSON.stringify(params),
					}).catch(() => undefined);
					if (!res?.ok) {
						await showRefusal(res);
						return;
					}
					menu.hide();
				});
				opt.addButtonInput("", I18n.no(), () => {
					menu.hide();
				});
				menu.show();
			},
			{
				visible: function () {
					return this.localuser.rights.hasPermission("MANAGE_USERS");
				},
				color: "red",
			},
		);
	}
	setFriendNick() {
		const dio = new Dialog("");
		const form = dio.options.addForm(
			"",
			() => {
				dio.hide();
			},
			{
				fetchURL: this.info.api + `/users/@me/relationships/${this.id}`,
				api: this.info.api,
				method: "PATCH",
				headers: this.headers,
			},
		);
		form.addTextInput(I18n.member["nick:"](), "nickname", {
			initText: this.nickname || "",
		});
		dio.show();
	}
	getMembersSync() {
		return this.localuser.guilds
			.map((guild) => {
				const m = this.members.get(guild);
				return m instanceof Member ? m : undefined;
			})
			.filter((m) => m !== undefined);
	}

	elms = new Set<WeakRef<HTMLElement>>();
	subName(elm: HTMLElement) {
		this.elms.add(new WeakRef(elm));
	}
	nameChange() {
		this.getMembersSync().forEach((memb) => {
			memb.nameChange();
		});

		for (const ref of this.elms) {
			const elm = ref.deref();
			if (!elm || !document.contains(elm)) {
				this.elms.delete(ref);
				continue;
			}
			elm.textContent = this.name;
		}
	}

	/**
	 * The userMap key the constructor gives a payload, whatever `uid` the payload carries.
	 * A webhook message carries its own name and avatar, so both key the cached user: keyed by
	 * name alone, the last-loaded message's avatar overwrote every other message's. JSON keeps the
	 * fields apart: joined with a delimiter, a name containing it could pose as another author.
	 */
	static cacheKey(userjson: userjson): string {
		if (
			typeof userjson.webhook === "object" &&
			userjson.webhook !== null &&
			!Array.isArray(userjson.webhook)
		) {
			return JSON.stringify([
				userjson.id,
				typeof userjson.username === "string" ? userjson.username : "",
				typeof userjson.avatar === "string" ? userjson.avatar : null,
			]);
		}
		return userjson.id;
	}
	static checkuser(user: User | userjson, owner: Localuser): User {
		const tempUser = owner.userMap.get(user.uid || user.id);
		if (tempUser) {
			if (!(user instanceof User)) {
				tempUser.userupdate(user);
			}
			return tempUser;
		} else {
			const key = user.uid || user.id;
			const tempuser = new User(user as userjson, owner, true);
			owner.userMap.set(key, tempuser);
			if (key !== "0") owner.clearUserNotFound?.(key);
			return tempuser;
		}
	}

	get info() {
		return this.owner.info;
	}

	get localuser() {
		return this.owner;
	}

	get name() {
		return this.nickname || (this.relationshipType === 2 ? I18n.friends.bu() : this.username);
	}

	async resolvemember(guild: Guild): Promise<Member | undefined> {
		return await Member.resolveMember(this, guild);
	}

	async getBadge(id: string) {
		if (!this.localuser.badges.has(id)) {
			const load = (this.profileBadges ??= this.loadProfileBadges());
			// A failed load lets the next popup retry, unless newer badge ids started another.
			if (!(await load) && this.profileBadges === load) this.profileBadges = undefined;
		}
		return this.localuser.badges.get(id);
	}

	/** Whether the profile's badge definitions were loaded. */
	private async loadProfileBadges(): Promise<boolean> {
		try {
			const res = await apiFetch(
				`${this.info.api}/users/${this.id.replace("#clone", "")}/profile`,
				{
					headers: this.localuser.headers,
				},
			);
			const badges: unknown = res.ok ? (await res.json())?.badges : undefined;
			if (!Array.isArray(badges)) throw new Error("no badges in the profile: HTTP " + res.status);
			for (const badge of badges) {
				if (
					!badge ||
					typeof badge !== "object" ||
					typeof badge.id !== "string" ||
					typeof badge.icon !== "string"
				) {
					continue;
				}
				this.localuser.badges.set(badge.id, badge);
			}
			return true;
		} catch (e) {
			// This popup shows the badges already known.
			console.warn(e);
			return false;
		}
	}

	buildpfp(guild: Guild | void | Member | null, hoverElm: void | HTMLElement): HTMLDivElement {
		const pfpWrapper = document.createElement("div");
		pfpWrapper.classList.add("pfpWrapper");

		const div = document.createElement("div");
		div.classList.add("pfpDiv");
		hoverElm ??= div;
		const pfp = createImg(this.getpfpsrc(), undefined, hoverElm);
		pfp.loading = "lazy";
		pfp.classList.add("pfp");
		if (!this.webhook) pfp.classList.add("userid:" + this.id);
		let memberSrcAbs: string | null = null;
		// Keyed by `pfp.src` (the URL actually shown): buildpfp passes no `staticsrc`, so initial and
		// fallback errors carry the real source URL. If a captured still-frame `blob:` URL ever
		// errored after load, only that URL would be recorded and the source could retry at most once.
		const failedSrcs = new Set<string>();
		// Fallback chain: member avatar -> user global avatar -> default avatar.
		// Every new source (member avatar, userupdate) gets its own fallback; a failing default stops here.
		// A pending setSrcs (e.g. member avatar queued before the old global avatar's error fires) wins.
		pfp.addEventListener("load", () => {
			if (pfp.src) failedSrcs.delete(pfp.src);
		});
		pfp.addEventListener("error", () => {
			if (pfp.src) failedSrcs.add(pfp.src);
			if (pfp.isPendingSource()) return;
			if (memberSrcAbs && pfp.src === memberSrcAbs) {
				memberSrcAbs = null;
				const userSrc = this.getpfpsrc();
				const userAbs = safeImgUrl(userSrc);
				if (userAbs && pfp.src !== userAbs && !failedSrcs.has(userAbs)) {
					pfp.setSrcs(userSrc);
					return;
				}
			}
			const fallbackSrc = this.defaultAvatarSrc();
			const fallbackAbs = safeImgUrl(fallbackSrc);
			if (!fallbackAbs || pfp.src === fallbackAbs) return;
			pfp.setSrcs(fallbackSrc);
		});
		if (guild) {
			(async () => {
				const memb = guild instanceof Guild ? await Member.resolveMember(this, guild) : guild;
				if (!memb) return;
				const membSrc = memb.getpfpsrc();
				const membAbs = safeImgUrl(membSrc);
				if (!membAbs || failedSrcs.has(membAbs)) return;
				const userAbs = safeImgUrl(this.getpfpsrc());
				memberSrcAbs = membAbs !== userAbs ? membAbs : null;
				if (!pfp.isPendingSource() && pfp.src === membAbs) return;
				pfp.setSrcs(membSrc);
			})();
		}
		if (
			typeof this.avatar_decoration_data?.asset === "string" &&
			this.avatar_decoration_data.asset &&
			this.localuser.perminfo.user.decorations
		) {
			const asset = this.avatar_decoration_data.asset;
			const isAnimated = asset.startsWith("a_");

			const decUrl =
				this.info.cdn +
				`/avatar-decoration-presets/${asset}.png` +
				new CDNParams({expectedSize: 96, animated: isAnimated});

			const dec = createImg(decUrl, undefined, hoverElm);
			dec.classList.add("avDec");
			div.append(dec);
		}
		div.append(pfp);
		pfpWrapper.append(div);
		return pfpWrapper;
	}
	createWidget(guild?: Guild) {
		// The caller's guild is the context: resolving the member there drives both the
		// guild-named widget and the not-found note. Without a guild, fall back to @me.
		guild ??= this.localuser.guildids.get("@me") as Guild;
		const div = document.createElement("div");
		div.classList.add("flexltr", "createdWebhook");
		const name = document.createElement("b");
		name.textContent = this.name;

		const nameBox = document.createElement("div");
		nameBox.classList.add("flexttb");
		nameBox.append(name);
		const pfp = this.buildpfp(undefined, div);
		div.append(pfp, nameBox);
		Member.resolveMember(this, guild).then((_) => {
			if (_) {
				_.subName(name);
				name.textContent = _.name;
				(pfp.children[0] as HTMLImageElement).src = _.getpfpsrc();
			} else if (guild.id !== "@me") {
				this.subName(name);
				if (!this.localuser.memberLookupFailed(this.id, guild.id)) {
					const notFound = document.createElement("span");
					notFound.textContent = I18n.webhooks.notFound();
					nameBox.append(notFound);
				}
			}
		});
		// error=false: the not-found note above is the only signal — bind's default error
		// badge would add a stray "!" beside the chip.
		this.bind(div, guild, false);
		return div;
	}
	updateStatusSet = new Set<WeakRef<HTMLDivElement>>();
	contextMap = new WeakMap<HTMLDivElement, Guild | Channel>();
	localstatusUpdate = () => {};
	registerStatus(status: HTMLDivElement, thing: Guild | void | Member | null | Channel) {
		if (thing) {
			if (thing instanceof Member) {
				this.contextMap.set(status, thing.guild);
			} else {
				this.contextMap.set(status, thing);
			}
		}
		this.updateStatusSet.add(new WeakRef(status));
		this.updateStatus(status);
	}
	updateStatus(status: HTMLDivElement) {
		status.classList.remove("offlinestatus", "dndstatus", "onlinestatus", "typingstatus");
		switch (this.getStatus()) {
			case "offline":
			case "invisible":
				status.classList.add("offlinestatus");
				break;
			case "dnd":
				status.classList.add("dndstatus");
				break;
			case "online":
			default:
				status.classList.add("onlinestatus");
				break;
		}
		const m = this.contextMap.get(status);
		if (m) {
			let guild: Guild;
			let channel: Channel | void = undefined;
			if ("guild" in m) {
				channel = m;
				guild = m.guild;
			} else {
				guild = m;
			}
			const memb = this.members.get(guild);
			if (memb && !(memb instanceof Promise) && channel) {
				const typing = channel.typingmap.get(memb);

				if (typing) {
					status.classList.add("typingstatus");
				}
			}
		}
	}
	statusChange() {
		let has = false;
		for (const ref of this.updateStatusSet) {
			const elm = ref.deref();
			if (!elm || !document.body.contains(elm)) {
				this.updateStatusSet.delete(ref);
				continue;
			}
			has = true;
			this.updateStatus(elm);
		}
		return has;
	}
	buildstatuspfp(guild: Guild | void | Member | null | Channel): HTMLDivElement {
		const isChannel = !!(guild && "guild" in guild && !(guild instanceof Member));
		const div = this.buildpfp(isChannel ? guild.guild : guild);

		const status = document.createElement("div");
		this.registerStatus(status, guild);
		status.classList.add("statusDiv");
		status.append(document.createElement("div"));

		div.append(status);
		return div;
	}

	userupdate(json: userjson): void {
		const prevUsername = this.username;
		const prevAvatar = this.avatar;
		for (const key of Object.keys(json)) {
			if (USER_INTERNAL_KEYS.has(key) || !assignableKey(this, key)) {
				continue;
			}
			const val: unknown = (json as any)[key];
			switch (key) {
				case "bio":
					if (val === null || typeof val === "string") {
						this.bio = new MarkDown(val ?? "", this.localuser);
					}
					continue;
				case "avatar":
					if (val === null || typeof val === "string") {
						this.avatar = val;
					}
					continue;
				case "username":
					if (typeof val === "string") {
						this.username = val;
					}
					continue;
				case "discriminator":
					if (typeof val === "string") {
						this.discriminator = val;
					}
					continue;
				case "nickname":
					if (val === null || typeof val === "string") {
						this.nickname = val;
					}
					continue;
				case "pronouns":
					if (val === null || typeof val === "string") {
						this.pronouns = val ?? undefined;
					}
					continue;
				case "banner":
					if (val === null || typeof val === "string") {
						this.banner = val ?? undefined;
					}
					continue;
				case "accent_color":
					if (val === null || (typeof val === "number" && Number.isFinite(val))) {
						this.accent_color = val;
					}
					continue;
				case "public_flags":
					if (typeof val === "number" && Number.isFinite(val)) {
						this.public_flags = val;
					} else if (typeof val === "string" && /^\d{1,15}$/.test(val)) {
						// Message history and invites send it as a decimal string (15 digits stay exact).
						this.public_flags = Number(val);
					}
					continue;
				case "badge_ids":
					if (Array.isArray(val)) {
						const next = val.filter((b): b is string => typeof b === "string");
						// A badge added since the profile load is in no cached definition yet. Payloads repeat
						// the same ids (every message's author), so only a change counts.
						if (JSON.stringify(next) !== JSON.stringify(this.badge_ids)) {
							this.profileBadges = undefined;
						}
						this.badge_ids = next;
					}
					continue;
				case "avatar_decoration_data":
					if (
						val === null ||
						(typeof val === "object" &&
							!Array.isArray(val) &&
							typeof (val as {asset?: unknown}).asset === "string")
					) {
						this.avatar_decoration_data = val as User["avatar_decoration_data"];
					}
					continue;
				case "bot":
					if (typeof val === "boolean") {
						this.bot = val;
					}
					continue;
				case "theme_colors":
					if (val === null) {
						this.theme_colors = null;
					} else if (
						Array.isArray(val) &&
						val.length >= 2 &&
						typeof val[0] === "number" &&
						Number.isFinite(val[0]) &&
						typeof val[1] === "number" &&
						Number.isFinite(val[1])
					) {
						this.theme_colors = [val[0], val[1]];
					}
					continue;
				case "premium_type":
					if (val === null || (typeof val === "number" && Number.isFinite(val))) {
						(this as any).premium_type = val;
					}
					continue;
				case "premium_since":
					if (val === null || typeof val === "string") {
						(this as any).premium_since = val;
					}
					continue;
				case "status":
					if (typeof val === "string") {
						this.status = val;
					}
					continue;
				case "webhook":
					if (val === null || (typeof val === "object" && !Array.isArray(val))) {
						this.webhook = (val as webhookInfo | null) ?? undefined;
					}
					continue;
				case "nsfw_allowed":
					if (val === null || typeof val === "boolean") {
						this.nsfw_allowed = val;
					}
					continue;
			}
			(this as any)[key] = val;
		}
		this.bio ??= new MarkDown("", this.localuser);
		const up = this.username !== prevUsername;
		const avatarChanged = this.avatar !== prevAvatar;
		// After the loop, so getpfpsrc() reads the new avatar.
		if (avatarChanged) {
			Array.from(document.getElementsByClassName("userid:" + this.id)).forEach((element) => {
				const img = element as safeImg;
				if ("setSrcs" in element) {
					img.setSrcs(this.getpfpsrc());
				} else {
					console.warn("element didn't have setSrcs property");
				}
			});
		}
		if ("rights" in this) {
			if (
				this === this.localuser.user &&
				(typeof this.rights == "string" || typeof this.rights == "number")
			) {
				this.localuser.updateRights(this.rights);
			}
		}
		if (up) {
			this.nameChange();
			// The open chat may be the one with this account. Any other is left alone: it may be locked
			// while the next one loads.
			const open = this.localuser.channelfocus;
			if (open?.recipientDeleted) open.refreshComposerLock();
		}
	}

	bind(
		html: HTMLElement,
		guild: Guild | null = null,
		error = true,
		button: "right" | "left" | "none" = "right",
	): void {
		if (guild && guild.id !== "@me") {
			if (typeof this.webhook?.application_id === "string" && this.webhook.application_id) {
				this.localuser.getUser(this.webhook.application_id).then((botUser) => {
					if (botUser) (this as any)._botAvatar = botUser.getpfpsrc();
				});
			}
			Member.resolveMember(this, guild)
				.then((member) => {
					User.contextmenu.bindContextmenu(html, this, member);
					if (member === undefined && error) {
						if (this.webhook) return;
						const errorSpan = document.createElement("span");
						errorSpan.textContent = "!";
						errorSpan.classList.add("membererror");
						html.after(errorSpan);
						return;
					}
					if (member) {
						member.bind(html);
					} else {
						if (button !== "none")
							User.contextmenu.bindContextmenu(html, this, undefined, undefined, undefined, button);
					}
				})
				.catch((err) => {
					console.warn(err);
				});
		} else {
			if (button !== "none")
				User.contextmenu.bindContextmenu(html, this, undefined, undefined, undefined, button);
		}
		if (button !== "none")
			if (guild) {
				this.profileclick(html, guild);
			} else {
				this.profileclick(html);
			}
	}

	/** Earliest valid Discord snowflake timestamp (ms since Unix epoch + 100ms guard). */
	static readonly MIN_SNOWFLAKE_MS = 1420070400000 + 100;

	static async resolve(id: string, localuser: Localuser): Promise<User> {
		const time = SnowFlake.stringToUnixTime(id);

		if (time < User.MIN_SNOWFLAKE_MS)
			return new User(
				{
					id: "0",
					public_flags: 0,
					username: I18n.friends.notfound(),
					avatar: null,
					discriminator: "0000",
					bio: "",
					bot: false,
					premium_type: 0,
					premium_since: "",
					accent_color: 0,
					theme_colors: null,
					badge_ids: [],
				},
				localuser,
			);
		let user: User | undefined;
		if ((user = localuser.userMap.get(id))) return user;
		const res = await apiFetch(localuser.info.api.toString() + "/users/" + id + "/profile", {
			headers: localuser.headers,
		});
		const json = await res.json().catch(() => null);
		// The server names an unknown user with Discord's 10013 (HTTP 404).
		if (res.status === 404 || json?.code === 10013) {
			return new User(
				{
					id: "0",
					public_flags: 0,
					username: I18n.friends.notfound(),
					avatar: null,
					discriminator: "0000",
					bio: "",
					bot: false,
					premium_type: 0,
					premium_since: "",
					accent_color: 0,
					theme_colors: null,
					badge_ids: [],
				},
				localuser,
			);
		}
		if (!res.ok || !json?.user) throw new Error(`user ${id}: HTTP ${res.status}`);
		return new User(json.user, localuser);
	}

	changepfp(update: string | null): void {
		this.avatar = update;
		this.hypotheticalpfp = false;
	}

	async block() {
		await this.changeRelationship(2);
		const channel = this.localuser.channelfocus;
		if (channel) {
			for (const message of channel.messages) {
				message[1].generateMessage();
			}
		}
	}

	async unblock() {
		await this.changeRelationship(0);
		const channel = this.localuser.channelfocus;
		if (channel) {
			for (const message of channel.messages) {
				message[1].generateMessage();
			}
		}
	}
	/**
	 * @param guild this is an optional thing that'll get the src of the member if it exists, otherwise ignores it, this is meant to be fast, not accurate
	 */
	getpfpsrc(guild: Guild | void): string {
		if (this.hypotheticalpfp && typeof this.avatar === "string" && this.avatar) {
			return this.avatar;
		}
		if (guild) {
			const member = this.members.get(guild);
			if (member instanceof Member) {
				return member.getpfpsrc();
			}
		}
		if (typeof this.avatar === "string" && this.avatar) {
			return (
				`${this.info.cdn}/avatars/${this.id.replace("#clone", "")}/${this.avatar}.png` +
				new CDNParams({expectedSize: 96})
			);
		} else {
			return this.defaultAvatarSrc();
		}
	}
	/** The default avatar this user shows when it has no avatar of its own (or its own is gone). */
	defaultAvatarSrc(): string {
		const raw = typeof this.id === "string" ? this.id.replace("#clone", "") : "";
		const int = SnowFlake.defaultAvatarIndex(raw);
		return `${this.info.cdn}/embed/avatars/${int}.png`;
	}
	async getBadges() {
		let badgeids = badgeIdsFromFlags(this.public_flags);
		if (this.badge_ids) {
			badgeids = badgeids.concat(this.badge_ids);
		}

		let badges: {
			id: string;
			description: string;
			icon: string;
			link?: string;
			translate?: boolean;
		}[] = [];

		const b = (await Promise.all(badgeids.map((_) => this.getBadge(_)))).filter(
			(_) => _ !== undefined,
		);
		badges = b;

		return badges;
	}
	/** The profile with its mutual guilds and friends, or the line saying why there is none: a
	 * refused or hidden profile, no answer, or an answer without profile data. */
	async highInfo(): Promise<highMemberJSON | string> {
		const res = await apiFetch(
			this.info.api +
				"/users/" +
				this.id +
				"/profile?with_mutual_guilds=true&with_mutual_friends=true",
			{headers: this.localuser.headers},
		).catch(() => undefined);
		const payload = res?.ok
			? ((await res
					.clone()
					.json()
					.catch(() => null)) as highMemberJSON | null)
			: null;
		// Cloning before json() leaves the body for refusalText when an OK answer isn't usable.
		const hasProfile =
			payload !== null &&
			typeof payload === "object" &&
			(Array.isArray(payload.mutual_guilds) ||
				(payload.user !== null && typeof payload.user === "object"));
		if (!hasProfile) return refusalText(res);
		if (!Array.isArray(payload.mutual_guilds)) payload.mutual_guilds = [];
		if (!Array.isArray(payload.connected_accounts)) payload.connected_accounts = [];
		return payload;
	}
	handleRelationship(relation: relationEventJson) {
		const nickChange = this.nickname !== relation.nickname;
		this.nickname = relation.nickname;
		this.relationshipType = relation.type;
		this.localuser.inrelation.add(this);
		if (nickChange) {
			this.nameChange();
		}
	}
	removeRelation() {
		const nickChange = this.nickname;
		this.nickname = null;
		this.relationshipType = 0;
		this.localuser.inrelation.delete(this);
		if (nickChange) {
			this.nameChange();
		}
	}
	static getLink(con: ConnectionJson | PublicConnectedAccount): string | void {
		switch (con.type) {
			case "steam": {
				if (typeof con.external_id !== "string" || !con.external_id) return;
				return `https://steamcommunity.com/profiles/${encodeURIComponent(con.external_id)}`;
			}
		}
	}
	private addSelfProfileActions(userbody: HTMLDivElement, showSwitchAccount = true) {
		if (this.localuser.user.id !== this.id) return;
		const actionRow = document.createElement("div");
		actionRow.classList.add("profileActions");
		/** `from`: the button, if a key pressed it. */
		const addAction = (label: string, callback: (from?: HTMLElement) => void) => {
			const button = document.createElement("button");
			button.type = "button";
			button.classList.add("profileActionButton");
			button.textContent = label;
			button.onclick = (event) => {
				event.stopImmediatePropagation();
				callback(fromKeyboard(event) ? button : undefined);
			};
			actionRow.append(button);
		};
		if (showSwitchAccount) {
			addAction(I18n.switchAccounts(), (from) =>
				Localuser.showAccountSwitcher(this.localuser, from),
			);
		}
		addAction(I18n.user.editProfile(), () => this.localuser.showusersettings());
		addAction(I18n.localuser.status(), () => Localuser.openStatusDialog(this.localuser));
		addAction(I18n.user.copyId(), async () => {
			await navigator.clipboard.writeText(this.id);
		});
		userbody.append(actionRow);
	}
	private appendWebhookBotInfo(userbody: HTMLDivElement) {
		if (typeof this.webhook?.application_id !== "string" || !this.webhook.application_id) return;
		this.localuser.getUser(this.webhook.application_id).then((user) => {
			if (!user) return;
			const info = document.createElement("div");
			info.classList.add("explorerInfo");
			const title = document.createElement("h4");
			title.textContent = I18n.user.bot();
			info.appendChild(title);
			const row = document.createElement("div");
			row.style.display = "flex";
			row.style.alignItems = "center";
			row.style.gap = "8px";
			row.style.cursor = "pointer";
			row.onclick = (e) => {
				e.stopPropagation();
				user.buildprofile(e.clientX, e.clientY, undefined, 100000);
			};
			row.oncontextmenu = (e) => {
				e.preventDefault();
				e.stopPropagation();
				user.buildprofile(e.clientX, e.clientY, undefined, 100000);
			};
			const img = document.createElement("img");
			img.src = user.getpfpsrc();
			img.style.width = "24px";
			img.style.height = "24px";
			img.style.borderRadius = "50%";
			img.style.objectFit = "cover";
			row.appendChild(img);
			const name = document.createElement("span");
			name.textContent = "@" + user.name;
			row.appendChild(name);
			info.appendChild(row);
			userbody.appendChild(info);
		});
	}
	private addBotConfigButton(userbody: HTMLDivElement, closeProfile: () => void) {
		if (!this.bot || this.webhook) return;
		const host = new URL(this.info.api).host;
		const btn = document.createElement("button");
		btn.textContent = I18n.user.config();
		btn.classList.add("contextbutton");
		btn.style.marginTop = "4px";
		btn.onclick = (e) => {
			e.stopPropagation();
			closeProfile();
			const d = new Dialog(I18n.user.botConfig());
			const opt = d.options;
			const configs = getBotConfigs(host);
			const flags = configs[this.id] || 0;
			const box = opt.addCheckboxInput(I18n.user.hideWebhookTag(), () => {}, {
				initState: !!(flags & BOT_HIDE_TAG),
			});
			box.onchange = (v) => {
				if (v) {
					configs[this.id] = (configs[this.id] || 0) | BOT_HIDE_TAG;
				} else {
					configs[this.id] = (configs[this.id] || 0) & ~BOT_HIDE_TAG;
				}
				setBotConfigs(host, configs);
			};
			d.show();
		};
		userbody.appendChild(btn);
	}

	private static async loadCustomBadgeFile(): Promise<customBadgeFile | null> {
		if (!this.customBadgeSource) {
			this.customBadgeSource = fetch("/custom-badges.json", {cache: "no-store"})
				.then(async (response) => {
					if (!response.ok) return null;
					return (await response.json()) as customBadgeFile;
				})
				.catch(() => null);
		}
		return this.customBadgeSource;
	}

	private static normalizeBadgeKey(value: string): string {
		const trimmed = trimTrailingSlashes(value.trim());
		if (URL.canParse(trimmed)) {
			return new URL(trimmed).host;
		}
		return trimmed.replace(/^https?:\/\//, "").replace(/\/+$/, "");
	}

	private closeCustomBadgeMenus() {
		if (Contextmenu.currentmenu && Contextmenu.currentmenu.classList.contains("customBadgeMenu")) {
			while (
				Contextmenu.currentmenu &&
				Contextmenu.currentmenu.classList.contains("customBadgeMenu")
			) {
				Contextmenu.declareMenu();
			}
		}
	}

	private attachCustomBadgeMenuCloser(container: HTMLElement) {
		container.addEventListener(
			"click",
			(event) => {
				if (
					Contextmenu.currentmenu &&
					Contextmenu.currentmenu.classList.contains("customBadgeMenu")
				) {
					if (!Contextmenu.currentmenu.contains(event.target as Node)) {
						this.closeCustomBadgeMenus();
					}
				}
			},
			true,
		);
	}

	renderCustomBadgeImage(image: string): HTMLElement {
		const normalized = image.trim();
		if (URL.canParse(normalized)) {
			return createImg(normalized, undefined, undefined, "icon");
		}

		const customEmoji = normalized.match(/^<(a)?:\w+:(\d{10,30})>$/);
		if (customEmoji && customEmoji[2]) {
			return new Emoji(
				{name: normalized, id: customEmoji[2], animated: Boolean(customEmoji[1])},
				this.localuser,
			).getHTML(false, false);
		}

		const colonEmoji = normalized.match(/^:([A-Za-z\d_]+):$/);
		if (colonEmoji) {
			for (const group of Emoji.emojis) {
				const systemEmoji = group.emojis.find((emoji) => emoji.name === colonEmoji[1]);
				if (systemEmoji) {
					return new Emoji({name: colonEmoji[1], emoji: systemEmoji.emoji}, undefined).getHTML(
						false,
						false,
					);
				}
			}
		}

		return new Emoji({name: normalized, emoji: normalized}, undefined).getHTML(false, false);
	}

	private createCustomBadgeNode(
		badge: customBadgeEntry,
		openMenu: (badge: customBadgeEntry, event: MouseEvent) => void,
	): HTMLButtonElement {
		const button = document.createElement("button");
		button.type = "button";
		button.classList.add("badge", "customBadge");
		if (badge.important) {
			button.classList.add("importantBadge");
		}
		const icon = this.renderCustomBadgeImage(badge.image);
		button.append(icon);
		const hover = new Hover(badge.name);
		hover.addEvent(button);
		button.addEventListener("click", (event) => {
			event.preventDefault();
			event.stopPropagation();
			event.stopImmediatePropagation();
			openMenu(badge, event);
		});
		button.addEventListener("pointerdown", (event) => {
			event.stopPropagation();
		});
		button.addEventListener("mousedown", (event) => {
			event.stopPropagation();
		});
		return button;
	}

	spawnCustomBadgeMenu(badge: customBadgeEntry, _event?: MouseEvent) {
		this.closeCustomBadgeMenus();
		const div = document.createElement("div");
		div.classList.add("flexttb", "customBadgeMenu");
		div.style.zIndex = "1000";
		if (_event) {
			div.style.top = `${_event.clientY}px`;
			div.style.left = `${_event.clientX}px`;
		}
		div.onclick = (event) => event.stopPropagation();
		div.onmousedown = (event) => event.stopPropagation();

		const title = document.createElement("strong");
		title.textContent = badge.name;
		div.appendChild(title);

		const imageRow = document.createElement("div");
		imageRow.classList.add("flexltr", "customBadgeMenuTop");
		imageRow.append(this.renderCustomBadgeImage(badge.image));

		const text = document.createElement("div");
		text.classList.add("flexttb");

		const description = document.createElement("span");
		description.textContent = badge.description || badge.name;
		text.appendChild(description);

		const notice = document.createElement("span");
		notice.classList.add("customBadgeNotice");
		notice.textContent = I18n.badge.customBadgeNotice();
		text.appendChild(notice);

		imageRow.appendChild(text);
		div.appendChild(imageRow);

		document.body.append(div);
		Contextmenu.keepOnScreen(div);
		Contextmenu.declareMenu(div, true);
	}

	async getCustomBadges(importantOnly = false): Promise<customBadgeEntry[]> {
		const source = await User.loadCustomBadgeFile();
		if (!source) return [];

		const cacheKey = `${User.normalizeBadgeKey(this.info.wellknown)}:${this.id}:${importantOnly}`;
		const cached = User.customBadgeCache.get(cacheKey);
		if (cached) return cached;

		const candidates = [
			this.info.wellknown,
			this.info.api,
			new URL(this.info.api).origin,
			window.location.origin,
		]
			.map((value) => User.normalizeBadgeKey(value))
			.filter((value, index, all) => all.indexOf(value) === index);

		let instanceBadges: Record<string, Record<string, customBadgeDefinition>> | undefined;
		for (const candidate of candidates) {
			instanceBadges = source[candidate];
			if (instanceBadges) break;
		}
		if (!instanceBadges) {
			User.customBadgeCache.set(cacheKey, []);
			return [];
		}

		const badges = Object.entries(instanceBadges)
			.flatMap(([userId, badgeMap]) => {
				if (userId !== this.id) return [];
				return Object.entries(badgeMap)
					.filter(([, badge]) => !importantOnly || !!badge.important)
					.map(([name, badge]) => ({
						name,
						important: !!badge.important,
						description: badge.description || name,
						image: badge.image,
					}));
			})
			.filter((badge) => badge.image.trim() !== "");

		User.customBadgeCache.set(cacheKey, badges);
		return badges;
	}

	private async appendCustomBadges(container: HTMLElement, importantOnly = false) {
		const badges = await this.getCustomBadges(importantOnly);
		if (!badges.length) return;
		const badgeGroup = document.createElement("div");
		badgeGroup.classList.add("customBadges");
		if (importantOnly) {
			badgeGroup.classList.add("importantBadges");
		}
		for (const badge of badges) {
			badgeGroup.append(
				this.createCustomBadgeNode(badge, (entry, event) =>
					this.spawnCustomBadgeMenu(entry, event),
				),
			);
		}
		container.appendChild(badgeGroup);
	}

	note?: string;
	async saveNotes(note: string) {
		this.note = note;
		await apiFetch(`${this.info.api}/users/@me/notes/${this.id}`, {
			method: "PUT",
			headers: this.headers,
			body: JSON.stringify({note}),
		});
	}
	async getNotes() {
		try {
			if (this.note === undefined) {
				this.note =
					(
						await (
							await apiFetch(`${this.info.api}/users/@me/notes/${this.id}`, {
								method: "GET",
								headers: this.headers,
							})
						).json()
					).note || "";
			}
		} catch {
			this.note = "";
		}
		return this.note as string;
	}
	async fullProfile(guild: Guild | null | Member = null) {
		this.closeCustomBadgeMenus();
		const membres = (async () => {
			if (!guild) return;
			let member: Member | undefined;
			if (guild instanceof Guild) {
				member = await Member.resolveMember(this, guild);
			} else {
				member = guild;
			}
			return member;
		})();
		const background = document.createElement("div");
		background.classList.add("background");
		background.onclick = () => {
			this.closeCustomBadgeMenus();
			removeAni(background);
		};
		const div = document.createElement("div");
		div.onclick = (event) => {
			if (
				Contextmenu.currentmenu &&
				Contextmenu.currentmenu.classList.contains("customBadgeMenu")
			) {
				this.closeCustomBadgeMenus();
			}
			event.stopImmediatePropagation();
		};
		div.classList.add("centeritem", "profile");

		const showProfileImage = (url: string | undefined) => {
			if (!url) return;
			const display = new ImagesDisplay([
				new File(
					{
						id: "profile-image",
						filename: "profile-image",
						content_type: "image/",
						url,
						size: 0,
					},
					null,
				),
			]);
			display.show();
		};
		if (
			typeof this.accent_color === "number" &&
			Number.isFinite(this.accent_color) &&
			this.accent_color
		) {
			div.style.setProperty(
				"--accent_color",
				`#${this.accent_color.toString(16).padStart(6, "0")}`,
			);
		} else {
			div.style.setProperty("--accent_color", "transparent");
		}
		const banner = this.getBanner(guild);
		banner.onclick = async () => {
			const member = await membres;
			showProfileImage(member?.getBannerUrl() ?? this.getBannerUrl());
		};
		div.append(banner);
		membres.then((member) => {
			if (!member) return;
			if (
				typeof member.accent_color === "number" &&
				Number.isFinite(member.accent_color) &&
				member.accent_color !== 0
			) {
				div.style.setProperty(
					"--accent_color",
					`#${member.accent_color.toString(16).padStart(6, "0")}`,
				);
			}
		});

		const badgediv = document.createElement("div");
		badgediv.classList.add("badges");
		(async () => {
			const badges = await this.getBadges();
			for (const badgejson of badges) {
				if (typeof badgejson.icon !== "string" || !badgejson.icon) continue;
				const badgeLink = externalUrl(badgejson.link);
				const badge = document.createElement(badgeLink ? "a" : "div");
				badge.classList.add("badge");
				let src: string;
				if (URL.canParse(badgejson.icon)) {
					src = badgejson.icon;
				} else {
					src =
						this.info.cdn +
						"/badge-icons/" +
						badgejson.icon +
						".png" +
						new CDNParams({expectedSize: 32});
				}
				const img = createImg(src, undefined, badgediv);

				badge.append(img);
				let hovertxt: string;
				if (
					badgejson.translate &&
					typeof badgejson.description === "string" &&
					Object.hasOwn(I18n.badge, badgejson.description)
				) {
					//@ts-ignore
					hovertxt = I18n.badge[badgejson.description]();
				} else {
					hovertxt = typeof badgejson.description === "string" ? badgejson.description : "";
				}
				const hover = new Hover(hovertxt);
				hover.addEvent(badge);
				if (badgeLink && badge instanceof HTMLAnchorElement) {
					badge.href = badgeLink.href;
					badge.target = "_blank";
					badge.rel = "noopener noreferrer";
				}
				badgediv.append(badge);
			}
		})();

		const pfp = this.buildstatuspfp(guild);
		pfp.onclick = async () => {
			const member = await membres;
			showProfileImage(member?.getpfpsrc() ?? this.getpfpsrc(undefined));
		};
		div.appendChild(pfp);
		const userbody = document.createElement("div");
		userbody.classList.add("flexttb", "infosection");
		div.appendChild(userbody);

		const usernamehtml = document.createElement("h2");
		usernamehtml.replaceChildren(isolatedName(this.name));

		userbody.appendChild(usernamehtml);

		if (this.bot) {
			const username = document.createElement("span");
			username.classList.add("bot");
			username.textContent = this.webhook ? I18n.webhook() : I18n.bot();
			usernamehtml.appendChild(username);
		}
		userbody.appendChild(badgediv);
		this.appendCustomBadges(badgediv);
		const discrimatorhtml = document.createElement("h3");
		discrimatorhtml.classList.add("tag");
		discrimatorhtml.replaceChildren(isolatedName(this.username), "#" + this.discriminator);
		userbody.appendChild(discrimatorhtml);

		const pronounshtml = document.createElement("p");
		pronounshtml.textContent = this.pronouns || "";
		pronounshtml.classList.add("pronouns");
		userbody.appendChild(pronounshtml);

		this.appendWebhookBotInfo(userbody);
		this.addBotConfigButton(userbody, () => removeAni(background));

		membres.then((member) => {
			if (!member) return;
			if (typeof member.pronouns === "string" && member.pronouns !== "") {
				pronounshtml.textContent = member.pronouns;
			}
		});

		this.addSelfProfileActions(userbody, false);

		const rule = document.createElement("hr");
		userbody.appendChild(rule);
		const float = new Float("");
		const infoDiv = document.createElement("div");
		infoDiv.classList.add("flexttb");
		const buttons = float.options.addButtons("", {top: true, titles: false});
		{
			const info = buttons.add(I18n.profile.userInfo());

			infoDiv.append(I18n.profile.bio(), document.createElement("hr"));
			const biohtml = this.bio.makeHTML();
			infoDiv.appendChild(biohtml);

			membres.then((member) => {
				if (!member) return;
				if (typeof member.bio === "string" && member.bio !== "") {
					infoDiv.insertBefore(new MarkDown(member.bio, member.owner).makeHTML(), biohtml);
					biohtml.remove();
				}
			});
			info.addHTMLArea(infoDiv);

			const roles = document.createElement("div");
			const joined = document.createElement("div");
			joined.textContent = I18n.profile.joined(
				new Date(this.getUnixTime()).toLocaleString(I18n.locale),
			);
			infoDiv.append(roles, document.createElement("hr"), joined);

			if (guild) {
				membres.then((member) => {
					if (!member) {
						this.subName(usernamehtml);
						return;
					}
					if (typeof member.joined_at === "string" || typeof member.joined_at === "number") {
						const joinedDate = new Date(member.joined_at);
						if (!Number.isNaN(joinedDate.getTime())) {
							const p = document.createElement("p");
							p.textContent = I18n.profile.joinedMember(
								isolate(member.guild.properties.name),
								joinedDate.toLocaleString(I18n.locale),
							);
							joined.append(p);
						}
					}

					usernamehtml.replaceChildren(isolatedName(member.name));
					member.subName(usernamehtml);
					if (this.bot) {
						const username = document.createElement("span");
						username.classList.add("bot");
						username.textContent = this.webhook ? I18n.webhook() : I18n.bot();
						usernamehtml.appendChild(username);
					}

					roles.classList.add("flexltr", "rolesbox");
					for (const role of member.roles) {
						if (role.id === member.guild.id) continue;
						const roleDiv = document.createElement("div");
						roleDiv.classList.add("rolediv");
						const color = document.createElement("div");
						roleDiv.append(color);

						color.style.setProperty("--role-color", role.getColorStyle(true));
						color.classList.add("colorrolediv");
						const span = document.createElement("span");
						roleDiv.append(span);
						span.textContent = role.name;
						roles.append(roleDiv);
					}
				});
			}
		}

		(async () => {
			const memb = await membres;
			if (!memb) return;
			const perms = buttons.add(I18n.profile.permInfo());
			const permDiv = document.createElement("div");
			permDiv.classList.add("permbox");
			const permsL = Permissions.info()
				.filter((_) => memb.hasPermission(_.name, false))
				.map((_) => _.readableName);
			for (const perm of permsL) {
				const span = document.createElement("span");
				span.textContent = perm;
				permDiv.append(span);
			}
			perms.addHTMLArea(permDiv);
		})();

		const fhtml = float.generateHTML();
		fhtml.style.overflow = "auto";
		userbody.append(fhtml);

		document.body.append(background);
		background.append(div);
		/*const notes = buttons.add(I18n.profile.notes());
		const textArea = document.createElement("textarea");
		textArea.classList.add("userNote");
		notes.addHTMLArea(textArea);
		this.getNotes().then((_) => (textArea.textContent = _));
		textArea.onblur = () => {
			this.saveNotes(textArea.value);
		};*/
		(async () => {
			const high = await this.highInfo();
			const mut = buttons.add(I18n.profile.mut());
			const mutDiv = document.createElement("div");
			if (typeof high === "string") {
				// The popup keeps its other tabs; the note sits where the mutual guilds would.
				const note = document.createElement("p");
				note.textContent = high;
				mutDiv.append(note);
				mut.addHTMLArea(mutDiv);
				return;
			}

			// A null or id-less element must not abort the IIFE before the connections draw
			// (the friends list also guards each widget build, below).
			const hasStringId = (e: {id?: unknown} | null | undefined) =>
				e !== null && typeof e === "object" && typeof e.id === "string";

			mutDiv.append(
				...high.mutual_guilds
					.filter(hasStringId)
					.map((_) => [this.localuser.guildids.get(_.id), _.nick] as const)
					.map(([guild, nick]) => {
						if (!guild) return;
						const icon = guild.generateGuildIcon(false);

						const box = document.createElement("div");
						box.classList.add("mutGuildBox", "flexltr");
						box.style.cursor = "pointer";

						box.onclick = async (e) => {
							e.stopImmediatePropagation();
							e.preventDefault();

							const resolvedMember = await Member.resolveMember(this, guild);
							const hasGuildProfile = resolvedMember && resolvedMember.nick;

							removeAni(background);
							this.localuser.loadGuild(guild.id);
							guild.loadChannel();

							if (hasGuildProfile && resolvedMember) {
								this.fullProfile(resolvedMember);
							}
						};

						const info = document.createElement("div");
						info.classList.add("flexttb");
						const gname = document.createElement("span");
						gname.textContent = guild.properties.name;
						info.append(gname);
						box.append(icon, info);
						if (typeof nick === "string" && nick) info.append(nick);
						return box;
					})
					.filter((_) => _ !== undefined),
			);
			mut.addHTMLArea(mutDiv);

			if (Array.isArray(high.mutual_friends)) {
				const friends = buttons.add(I18n.profile.mutFriends());
				const div = document.createElement("div");
				div.classList.add("mutFriends");
				div.append(
					...high.mutual_friends.filter(hasStringId).flatMap((_) => {
						// Built one friend at a time: an element with a string id can still
						// throw while its widget is built, and that friend is skipped, not the rest.
						// User.checkuser caches in userMap before createWidget runs, so the
						// catch deletes the entry only when this call created it (a valid
						// cached user that checkuser merely updated stays).
						// The constructor's key, not a wire `uid`: it overwrites that before caching.
						const key = User.cacheKey(_);
						const cached = this.localuser.userMap.has(key);
						let user: User;
						let html: HTMLElement;
						try {
							user = new User(_, this.localuser);
							html = user.createWidget();
						} catch (e) {
							if (!cached) this.localuser.userMap.delete(key);
							console.warn("skipping a mutual friend that could not be drawn", e);
							return [];
						}
						// No guild context: a mutual friend may simply never have been in
						// the looked-at guild, and the not-found note would read as a
						// false claim about them.
						html.onclick = (e) => {
							e.stopImmediatePropagation();
							e.preventDefault();
							user.fullProfile(guild);
							removeAni(background);
						};
						return [html];
					}),
				);
				friends.addHTMLArea(div);
			}
			if (high.connected_accounts.length) {
				const cons = await this.localuser.getConnections();

				for (const con of high.connected_accounts) {
					// Only a string-typed entry object draws: reading .type of a null or
					// non-object element throws, and a non-string type can pass the
					// hasOwn lookup via its ToPropertyKey (42 → "42") and then throw at
					// charAt or draw a bogus row — the same skip the panel's actCons
					// filter makes.
					if (con === null || typeof con !== "object" || typeof con.type !== "string") {
						continue;
					}
					// hasOwn keeps a type like "toString" from resolving an inherited
					// member of the map and drawing a bogus row — assignableKey guards
					// the map's build side, this guards the lookup side.
					const conic = Object.hasOwn(cons, con.type) ? cons[con.type] : undefined;
					if (!conic) continue;
					const conDiv = document.createElement("div");
					conDiv.classList.add("flexltr", "conProfDiv");
					const url = User.getLink(con);
					if (url) {
						MarkDown.safeLink(conDiv, url);
						conDiv.style.cursor = "pointer";
					}

					if (typeof conic.icon_url === "string" && conic.icon_url) {
						const span = document.createElement("span");
						span.classList.add("conImg", "svgicon", "conProfImg");
						span.style.setProperty("mask", cssUrl(conic.icon_url));
						//span.alt = key;
						conDiv.append(span);
					} else {
						conDiv.textContent = con.type.charAt(0).toUpperCase() + con.type.slice(1);
					}

					const nameDateBox = document.createElement("div");
					nameDateBox.classList.add("flexttb");
					const username = document.createElement("span");
					username.textContent = typeof con.name === "string" ? con.name : "";
					nameDateBox.append(username);
					if (
						con.metadata &&
						typeof con.metadata === "object" &&
						(typeof con.metadata.created_at === "string" ||
							typeof con.metadata.created_at === "number")
					) {
						const created = new Date(con.metadata.created_at);
						if (!Number.isNaN(created.getTime())) {
							const len = document.createElement("span");
							len.textContent = I18n.connections.since(created.toDateString());
							nameDateBox.append(len);
						}
					}
					conDiv.append(nameDateBox);
					infoDiv.append(conDiv);
				}
			}
		})();
		return background;
	}

	async buildprofile(
		x: number,
		y: number,
		guild: Guild | null | Member = null,
		zIndex = -1,
	): Promise<HTMLDivElement> {
		this.closeCustomBadgeMenus();
		const membres = (async () => {
			if (!guild) return;
			let member: Member | undefined;
			if (guild instanceof Guild) {
				member = await Member.resolveMember(this, guild);
			} else {
				member = guild;
			}
			return member;
		})();
		const div = document.createElement("div");
		if (zIndex !== -1) {
			div.style.zIndex = zIndex + "";
		}
		if (
			typeof this.accent_color === "number" &&
			Number.isFinite(this.accent_color) &&
			this.accent_color
		) {
			div.style.setProperty(
				"--accent_color",
				`#${this.accent_color.toString(16).padStart(6, "0")}`,
			);
		} else {
			div.style.setProperty("--accent_color", "transparent");
		}
		const banner = this.getBanner(guild);
		div.append(banner);
		membres.then((member) => {
			if (!member) return;
			if (
				typeof member.accent_color === "number" &&
				Number.isFinite(member.accent_color) &&
				member.accent_color !== 0
			) {
				div.style.setProperty(
					"--accent_color",
					`#${member.accent_color.toString(16).padStart(6, "0")}`,
				);
			}
		});

		if (x !== -1) {
			div.style.left = `${x}px`;
			div.style.top = `${y}px`;
			div.classList.add("profile", "flexttb");
		} else {
			this.setstatus("online");
			div.classList.add("hypoprofile", "profile", "flexttb");
		}
		this.attachCustomBadgeMenuCloser(div);
		const badgediv = document.createElement("div");
		badgediv.classList.add("badges");
		(async () => {
			const badges = await this.getBadges();
			for (const badgejson of badges) {
				if (typeof badgejson.icon !== "string" || !badgejson.icon) continue;
				const badgeLink = externalUrl(badgejson.link);
				const badge = document.createElement(badgeLink ? "a" : "div");
				badge.classList.add("badge");
				let src: string;
				if (URL.canParse(badgejson.icon)) {
					src = badgejson.icon;
				} else {
					src =
						this.info.cdn +
						"/badge-icons/" +
						badgejson.icon +
						".png" +
						new CDNParams({expectedSize: 32});
				}
				const img = createImg(src, undefined, badgediv);

				badge.append(img);
				let hovertxt: string;
				if (
					badgejson.translate &&
					typeof badgejson.description === "string" &&
					Object.hasOwn(I18n.badge, badgejson.description)
				) {
					//@ts-ignore
					hovertxt = I18n.badge[badgejson.description]();
				} else {
					hovertxt = typeof badgejson.description === "string" ? badgejson.description : "";
				}
				const hover = new Hover(hovertxt);
				hover.addEvent(badge);
				if (badgeLink && badge instanceof HTMLAnchorElement) {
					badge.href = badgeLink.href;
					badge.target = "_blank";
					badge.rel = "noopener noreferrer";
				}
				badgediv.append(badge);
			}
		})();
		const pfp = this.buildstatuspfp(guild);
		pfp.onclick = (e) => {
			if (this.id.includes("clone")) return;
			this.fullProfile(guild);
			div.remove();
			e.stopImmediatePropagation();
			e.preventDefault();
		};
		div.appendChild(pfp);
		const userbody = document.createElement("div");
		userbody.classList.add("flexttb", "infosection");
		div.appendChild(userbody);
		const usernamehtml = document.createElement("h2");
		usernamehtml.replaceChildren(isolatedName(this.username));

		const friendDiv = document.createElement("div");
		friendDiv.classList.add("friendProf");

		const friendSpan = document.createElement("span");
		friendSpan.classList.add("svgicon");
		const updateIcon = () => {
			friendSpan.classList.remove("svg-addfriend", "svg-waitfriend");
			if (this.relationshipType === 0 || this.relationshipType === 3) {
				friendSpan.classList.add("svg-addfriend");
			} else if (this.relationshipType === 4) {
				friendSpan.classList.add("svg-waitfriend");
			} else {
				friendSpan.classList.add("svg-hasfriend");
			}
		};
		if (this !== this.localuser.user && !this.bot && x !== -1) {
			friendDiv.append(friendSpan);
			div.append(friendDiv);
			updateIcon();
			const queForUpdates = async () => {
				while (document.body.contains(friendDiv)) {
					updateIcon();
					await this.localuser.relationChange(this.id);
				}
			};
			setTimeout(queForUpdates, 100);
			friendDiv.onclick = async () => {
				if (this.relationshipType === 0 || this.relationshipType === 3) {
					await this.changeRelationship(1);
				} else if (this.relationshipType === 4) {
					//nothing
				} else {
					//also nothing
				}
			};
		}

		userbody.appendChild(usernamehtml);
		if (this.bot) {
			const username = document.createElement("span");
			username.classList.add("bot");
			username.textContent = this.webhook ? I18n.webhook() : I18n.bot();
			usernamehtml.appendChild(username);
		}
		userbody.appendChild(badgediv);
		this.appendCustomBadges(badgediv);
		const discrimatorhtml = document.createElement("h3");
		discrimatorhtml.classList.add("tag");
		discrimatorhtml.replaceChildren(isolatedName(this.username), "#" + this.discriminator);
		userbody.appendChild(discrimatorhtml);
		const pronounshtml = document.createElement("p");
		pronounshtml.textContent = this.pronouns || "";
		pronounshtml.classList.add("pronouns");
		userbody.appendChild(pronounshtml);

		this.appendWebhookBotInfo(userbody);
		this.addBotConfigButton(userbody, () => removeAni(div));

		membres.then((member) => {
			if (!member) return;
			if (typeof member.pronouns === "string" && member.pronouns !== "") {
				pronounshtml.textContent = member.pronouns;
			}
		});

		this.addSelfProfileActions(userbody);

		const rule = document.createElement("hr");
		userbody.appendChild(rule);
		const biohtml = this.bio ? this.bio.makeHTML() : document.createElement("p");
		userbody.appendChild(biohtml);

		membres.then((member) => {
			if (!member) return;
			if (typeof member.bio === "string" && member.bio !== "") {
				userbody.insertBefore(new MarkDown(member.bio, member.owner).makeHTML(), biohtml);
				biohtml.remove();
			}
		});

		const send = document.createElement("input");
		// The server refuses a message to a deleted account.
		if (!this.id.includes("#clone") && !isDeletedAccount(this)) div.append(send);
		send.placeholder = I18n.user.sendMessage(isolate(this.name));
		send.onkeyup = (e) => {
			if (e.key === "Enter") {
				this.opendm(send.value);
				div.remove();
			}
		};

		if (guild) {
			membres.then((member) => {
				if (!member) return;
				send.placeholder = I18n.user.sendMessage(isolate(member.name));
				usernamehtml.replaceChildren(isolatedName(member.name));
				if (this.bot) {
					const username = document.createElement("span");
					username.classList.add("bot");
					username.textContent = this.webhook ? I18n.webhook() : I18n.bot();
					usernamehtml.appendChild(username);
				}
				const us = member.guild.member;
				// The edit-profile preview (x=-1) renders a CLONE: its id's #clone suffix would
				// truncate the role-fetch URL into the member's real id — the kick route. The
				// preview shows chips only; its buttons never exist.
				const canManageRoles =
					!!us?.hasPermission("MANAGE_ROLES") && x !== -1 && !member.id.includes("#clone");
				const roles = document.createElement("div");
				roles.classList.add("flexltr", "rolesbox");
				const roleChip = (role: Role) => {
					const roleDiv = document.createElement("div");
					roleDiv.classList.add("rolediv");
					const color = document.createElement("div");
					roleDiv.append(color);
					color.style.setProperty("--role-color", role.getColorStyle(true));
					color.classList.add("colorrolediv");
					const span = document.createElement("span");
					roleDiv.append(span);
					span.textContent = role.name;
					if (canManageRoles && role.canManage()) {
						const remove = document.createElement("button");
						remove.type = "button";
						remove.classList.add("removerole");
						remove.title = I18n.user.removeRole();
						remove.textContent = "×";
						remove.onclick = async (e) => {
							e.stopPropagation();
							if (await member.removeRole(role)) roleDiv.remove();
						};
						roleDiv.append(remove);
					}
					return roleDiv;
				};
				for (const role of member.roles) {
					if (role.id === member.guild.id) continue;
					roles.append(roleChip(role));
				}
				if (canManageRoles) {
					const add = document.createElement("button");
					add.type = "button";
					add.classList.add("addrole");
					add.title = I18n.user.addRole();
					add.textContent = "+";
					add.onclick = async (e) => {
						e.stopPropagation();
						const candidates: [Role, string[]][] = [];
						for (const role of member.guild.roles) {
							if (!role.canManage() || member.roles.includes(role)) {
								continue;
							}
							candidates.push([role, [role.name]]);
						}
						const search = new Search(candidates);
						const result = await search.find(e.clientX, e.clientY);
						if (!result) return;
						if (await member.addRole(result)) add.before(roleChip(result));
					};
					roles.append(add);
				}
				userbody.append(roles);
			});
		}

		if (x !== -1) {
			this.attachCustomBadgeMenuCloser(div);
			namePanel(div, this.name);
			Contextmenu.declareMenu(div);
			document.body.appendChild(div);
			Contextmenu.keepOnScreen(div);
		}
		return div;
	}
	getBanner(guild: Guild | null | Member): HTMLImageElement {
		const banner = createImg(undefined);

		const bsrc = this.getBannerUrl();
		if (bsrc) {
			banner.setSrcs(bsrc);
			banner.classList.add("banner");
		}

		if (guild) {
			if (guild instanceof Member) {
				const bsrc = guild.getBannerUrl();
				if (bsrc) {
					banner.setSrcs(bsrc);
					banner.classList.add("banner");
				}
			} else {
				Member.resolveMember(this, guild).then((memb) => {
					if (!memb) return;
					const bsrc = memb.getBannerUrl();
					if (bsrc) {
						banner.setSrcs(bsrc);
						banner.classList.add("banner");
					}
				});
			}
		}
		return banner;
	}
	getBannerUrl(): string | undefined {
		if (typeof this.banner === "string" && this.banner) {
			if (!this.hypotheticalbanner) {
				return (
					`${this.info.cdn}/banners/${this.id.replace("#clone", "")}/${this.banner}.png` +
					new CDNParams({expectedSize: 160})
				);
			} else {
				return this.banner;
			}
		} else {
			return undefined;
		}
	}
	profileclick(obj: HTMLElement, guild?: Guild): void {
		const getIndex = (elm: HTMLElement) => {
			const index = getComputedStyle(elm).zIndex;
			if (index === "auto") {
				if (elm.parentElement) {
					return getIndex(elm.parentElement);
				}
			}
			return +index;
		};
		obj.onclick = (e: MouseEvent) => {
			const index = 1 + getIndex(obj);
			e.stopPropagation();
			// A key press on a row has no place of its own: the row's.
			if (!fromKeyboard(e) || e.clientX || e.clientY) {
				this.buildprofile(e.clientX, e.clientY, guild, index);
				return;
			}
			const {left, top} = obj.getBoundingClientRect();
			this.buildprofile(Math.max(0, left), Math.max(0, top), guild, index)
				.then((profile) => {
					// The list may be rebuilt while the profile is open.
					const row = () => (obj.isConnected ? obj : this.localuser.memberRow(this.id));
					enterPanel(profile, row);
				})
				.catch(console.error);
		};
	}
}

User.setUpContextMenu();
export {User};
