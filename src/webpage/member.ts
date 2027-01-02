import {isolate} from "./utils/bidi.js";
import {User} from "./user.js";
import {Role} from "./role.js";
import {Guild} from "./guild.js";
import {SnowFlake} from "./snowflake.js";
import {memberjson, presencejson} from "./jsontypes.js";
import {I18n} from "./i18n.js";
import {Dialog, Options, Settings} from "./settings.js";
import {CDNParams} from "./utils/cdnParams.js";
import {previewURL} from "./utils/previewURL.js";
import {assignableKey} from "./utils/assignableKey.js";
import {showRefusal} from "./utils/showRefusal.js";
import {apiFetch} from "./utils/apiFetch.js";
import {deriveHeaders} from "./utils/accountHeaders.js";
import {readDataURL, saveProfile} from "./utils/profileSave.js";

class Member extends SnowFlake {
	static already = {};
	owner: Guild;
	user: User;
	roleIds = new Set<string>();
	nick!: string;
	avatar: void | string = undefined;
	banner: void | string = undefined;
	communication_disabled_until?: Date;
	get roles() {
		return this.guild.roles.filter((_) => this.roleIds.has(_.id) || _.id === this.guild.id);
	}
	private constructor(memberjson: memberjson, owner: Guild) {
		super(memberjson.id);
		this.owner = owner;
		if (this.localuser.userMap.has(memberjson.id)) {
			this.user = this.localuser.userMap.get(memberjson.id) as User;
		} else if (memberjson.user) {
			this.user = new User(memberjson.user, owner.localuser);
		} else {
			throw new Error("Missing user object of this member");
		}
		if (this.localuser.userMap.has(this?.id)) {
			this.user = this.localuser.userMap.get(this?.id) as User;
		}
		this.update(memberjson);
	}
	elms = new Set<WeakRef<HTMLElement>>();
	subName(elm: HTMLElement) {
		this.elms.add(new WeakRef(elm));
	}
	nameChange() {
		for (const ref of this.elms) {
			const elm = ref.deref();
			if (!elm || !document.contains(elm)) {
				this.elms.delete(ref);
				continue;
			}
			elm.textContent = this.name;
		}
	}
	commuicationDisabledLeft() {
		return this.communication_disabled_until
			? Math.max(+this.communication_disabled_until - Date.now(), 0)
			: 0;
	}
	remove() {
		this.user.members.delete(this.guild);
		this.guild.members.delete(this);
	}
	getpfpsrc(): string {
		if (this.hypotheticalpfp && this.avatar) {
			return this.avatar;
		}
		if (this.avatar !== undefined && this.avatar !== null) {
			return (
				`${this.info.cdn}/guilds/${this.guild.id}/users/${this.id.replace("#clone", "")}/avatars/${
					this.avatar
				}.${this.avatar.startsWith("a_") ? "gif" : "png"}` +
				new CDNParams({expectedSize: 96, animated: this.avatar.startsWith("a_")})
			);
		}
		return this.user.getpfpsrc();
	}
	getBannerUrl(): string | undefined {
		if (this.hypotheticalbanner && this.banner) {
			return this.banner;
		}
		if (this.banner) {
			return (
				`${this.info.cdn}/guilds/${this.guild.id}/users/${this.id.replace("#clone", "")}/banners/${
					this.banner
				}.${this.banner.startsWith("a_") ? "gif" : "png"}` +
				new CDNParams({expectedSize: 96, animated: this.banner.startsWith("a_")})
			);
		} else {
			return undefined;
		}
	}
	joined_at!: string;
	premium_since!: string;
	deaf!: boolean;
	mute!: boolean;
	pending!: boolean;
	clone() {
		return new Member(
			{
				id: this.id + "#clone",
				user: this.user.clone().tojson(),
				guild_id: this.guild.id,
				guild: {id: this.guild.id},
				avatar: this.avatar as string | undefined,
				banner: this.banner as string | undefined,
				//TODO presence
				nick: this.nick,
				roles: this.roles.map((_) => _.id),
				joined_at: this.joined_at,
				premium_since: this.premium_since,
				deaf: this.deaf,
				mute: this.mute,
				pending: this.pending,
			},
			this.owner,
		);
	}
	pronouns?: string;
	bio?: string;
	hypotheticalpfp = false;
	hypotheticalbanner = false;
	accent_color?: number | null;
	get headers() {
		return this.owner.headers;
	}

	/** Each server-profile save says why when it isn't saved, and resolves to whether it was. */
	async updatepfp(file: Blob | null) {
		const avatar = file && (await readDataURL(file));
		const url = this.info.api + `/guilds/${this.guild.id}/members/${this.id}/`;
		return saveProfile(url, this.headers, {avatar});
	}
	async updatebanner(file: Blob | null) {
		const banner = file && (await readDataURL(file));
		const url = this.info.api + `/guilds/${this.guild.id}/profile/${this.id}`;
		return saveProfile(url, this.headers, {banner});
	}

	updateProfile(json: {bio?: string | null; pronouns?: string | null; nick?: string | null}) {
		const url = this.info.api + `/guilds/${this.guild.id}/profile/${this.id}`;
		return saveProfile(url, this.headers, json);
	}
	showEditProfile() {
		const settings = new Settings("", true);
		this.editProfile(settings.addButton(I18n.user.editServerProfile(), {ltr: true}));
		settings.show();
	}

	showEditNick() {
		const dio = new Dialog("");
		const form = dio.options.addForm(
			"",
			() => {
				dio.hide();
			},
			{
				fetchURL: this.info.api + `/guilds/${this.guild.id}/members/${this.id}`,
				api: this.info.api,
				method: "PATCH",
				headers: this.headers,
			},
		);
		form.addTextInput(I18n.member["nick:"](), "nick", {
			initText: this.nick,
		});
		dio.show();
	}
	editProfile(options: Options) {
		if (this.hasPermission("CHANGE_NICKNAME")) {
			const hypotheticalProfile = document.createElement("div");
			let file: undefined | File | null = undefined;
			const avatarPreview = previewURL();
			let newpronouns: string | undefined;
			let newbio: string | undefined;
			let nick: string | undefined;
			const hypomember = this.clone();

			let color: string;
			async function regen() {
				hypotheticalProfile.textContent = "";
				const hypoprofile = await hypomember.user.buildprofile(-1, -1, hypomember);

				hypotheticalProfile.appendChild(hypoprofile);
			}
			regen();
			const settingsLeft = options.addOptions("");
			const settingsRight = options.addOptions("");
			settingsRight.addHTMLArea(hypotheticalProfile);

			const nicky = settingsLeft.addTextInput(I18n.member["nick:"](), () => {}, {
				initText: this.nick || "",
			});
			nicky.watchForChange((_) => {
				hypomember.nick = _;
				nick = _;
				regen();
			});

			const finput = settingsLeft.addImageInput(
				I18n.uploadPfp(),
				(_) => {
					if (file !== undefined) {
						this.updatepfp(file);
					}
				},
				{clear: true, initImg: this.avatar ? this.getpfpsrc() : undefined},
			);
			finput.watchForChange((_) => {
				if (!_) {
					file = null;
					avatarPreview(null);
					hypomember.avatar = undefined;
					hypomember.hypotheticalpfp = true;
					regen();
					return;
				}
				if (_.length) {
					file = _[0];
					const blob = avatarPreview(file);
					hypomember.avatar = blob;
					hypomember.hypotheticalpfp = true;
					regen();
				}
			});
			let bfile: undefined | File | null;
			const bannerPreview = previewURL();
			const binput = settingsLeft.addImageInput(
				I18n.uploadBanner(),
				(_) => {
					if (bfile !== undefined) {
						this.updatebanner(bfile);
					}
				},
				{
					clear: true,
					width: 96 * 3,
					initImg: this.banner ? this.getBannerUrl() : "",
					objectFit: "cover",
				},
			);
			binput.watchForChange((_) => {
				if (!_) {
					bfile = null;
					bannerPreview(null);
					hypomember.banner = undefined;
					hypomember.hypotheticalbanner = true;
					regen();
					return;
				}
				if (_.length) {
					bfile = _[0];
					const blob = bannerPreview(bfile);
					hypomember.banner = blob;
					hypomember.hypotheticalbanner = true;
					regen();
				}
			});
			const pronounbox = settingsLeft.addTextInput(
				I18n.pronouns(),
				(_) => {
					// The server profile has no accent colour field: a picked colour previews only.
					if (newpronouns !== undefined || newbio !== undefined || nick !== undefined) {
						this.updateProfile({
							pronouns: newpronouns,
							bio: newbio,
							//accent_color: Number.parseInt("0x" + color.substr(1), 16),
							nick,
						});
					}
				},
				{initText: this.pronouns},
			);
			pronounbox.watchForChange((_) => {
				hypomember.pronouns = _;
				newpronouns = _;
				regen();
			});
			const bioBox = settingsLeft.addMDInput(I18n.bio(), (_) => {}, {
				initText: this.bio,
			});
			bioBox.watchForChange((_) => {
				newbio = _;
				hypomember.bio = _;
				regen();
			});
			color = this.accent_color ? Role.numberToColor(this.accent_color) : "transparent";

			const colorPicker = settingsLeft.addColorInput(I18n.profileColor(), (_) => {}, {
				initColor: color,
			});
			colorPicker.watchForChange((_) => {
				color = _;
				hypomember.accent_color = Number.parseInt(_.slice(1), 16);
				regen();
			});
		}
	}
	update(memberjson: memberjson) {
		const changeNick = this.nick !== memberjson.nick;
		for (const key of Object.keys(memberjson)) {
			if (key === "guild" || key === "owner" || key === "user") {
				continue;
			}
			if (key === "communication_disabled_until") {
				this.communication_disabled_until = new Date(
					memberjson.communication_disabled_until as string,
				);
				if (this.id === this.localuser.user.id) {
					this.guild.recalcPrivate();
				}
				continue;
			}

			if (key === "roles") {
				if ((memberjson.roles[0] as unknown) instanceof Object) {
					memberjson.roles = (memberjson.roles as any[]).map((_) => _.id);
					console.error("Member role is incorrectly sent as role object instead of role ID");
				}
				this.roleIds = new Set(memberjson.roles);
				if (this.id === this.localuser.user.id) {
					this.guild.recalcPrivate();
				}
				continue;
			}
			if (key === "presence") {
				this.getPresence(memberjson.presence);
				continue;
			}
			// Only the generic copy needs the guard: `roles` is a getter, handled above.
			if (!assignableKey(this, key)) continue;
			(this as any)[key] = (memberjson as any)[key];
		}

		if (changeNick) {
			this.nameChange();
		}
	}
	get guild() {
		return this.owner;
	}
	get localuser() {
		return this.guild.localuser;
	}
	get info() {
		return this.owner.info;
	}
	static async new(memberjson: memberjson | undefined, owner: Guild): Promise<Member | undefined> {
		if (!memberjson) {
			return undefined;
		}
		const memberId = memberjson.id || memberjson.user?.id;
		if (!memberId) {
			console.error("[Member.new] ID missing in memberjson");
			console.dir(memberjson);
			return undefined;
		}

		if (!memberjson.id && memberjson.user?.id) {
			memberjson = {...memberjson, id: memberjson.user.id};
		}

		let user: User;

		if (owner.localuser.userMap.has(memberId)) {
			if (memberjson.user) {
				new User(memberjson.user, owner.localuser);
			}
			user = owner.localuser.userMap.get(memberId) as User;
		} else if (memberjson.user) {
			user = new User(memberjson.user, owner.localuser);
		} else {
			throw new Error("missing user object of this member");
		}
		if (user.members.has(owner)) {
			const memb = user.members.get(owner);
			if (memb === undefined) {
				return Member.arrived(memberjson, user, owner);
			} else if (memb instanceof Promise) {
				const member = await memb; //I should do something else, though for now this is "good enough";
				// That lookup failed, but this answer has the member.
				if (!member) {
					// Its caller normally clears it, so nothing in the app is known to get here with it
					// still in place; if one did, this would await it without end.
					if (user.members.get(owner) === memb) user.members.delete(owner);
					return Member.new(memberjson, owner);
				}
				member.update(memberjson);
				return member;
			} else {
				if (memberjson.presence) {
					memb.getPresence(memberjson.presence);
				}
				memb.update(memberjson);
				return memb;
			}
		} else {
			return Member.arrived(memberjson, user, owner);
		}
	}
	/** A member no lookup had: kept, and if it's you, the server is told. */
	private static arrived(json: memberjson, user: User, guild: Guild) {
		const member = new Member(json, guild);
		user.members.set(guild, member);
		guild.members.add(member);
		guild.localuser.memberListUpdate();
		if (user.id === guild.localuser.user?.id) guild.ownMemberLanded(member);
		return member;
	}
	/** Looks the member up again after a lookup that ended without one. */
	static askAgain(user: User, guild: Guild) {
		if (!user.members.get(guild)) user.members.delete(guild);
		return Member.resolveMember(user, guild);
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
			similar(this.user.name),
			similar(this.user.nickname),
			similar(this.nick),
			similar(this.user.username),
			similar(this.id) / 1.5,
		);
	}
	static async resolveMember(user: User, guild: Guild): Promise<Member | undefined> {
		if (guild.id === "@me") return;
		if (user.webhook) return undefined;
		const maybe = user.members.get(guild);
		if (!user.members.has(guild)) {
			const membpromise = guild.localuser.resolvemember(user.id, guild.id);
			const promise = (async (): Promise<Member | undefined> => {
				const membjson = await membpromise;
				if (membjson === undefined) return undefined;
				// The REST member shape has no top-level id; its user carries it.
				const id = membjson.id || membjson.user?.id;
				let member: Member;
				try {
					if (!id) throw new Error("no id and no user");
					member = new Member({...membjson, id}, guild);
				} catch (e) {
					// Settle as no member: every later lookup for this user awaits this promise.
					console.error("[Member.resolveMember] unusable member", e);
					return undefined;
				}
				const map = guild.localuser.presences;
				member.getPresence(map.get(member.id));
				map.delete(member.id);
				guild.localuser.memberListQue();
				return member;
			})();
			user.members.set(guild, promise);
			const member = await promise;
			if (member) {
				guild.members.add(member);
			}
			user.members.set(guild, member);
			if (member && user.id === guild.localuser.user?.id) guild.ownMemberLanded(member);
			return member;
		}
		if (maybe instanceof Promise) {
			return await maybe;
		} else {
			return maybe;
		}
	}
	getRoleIcon() {
		for (const role of this.roles) {
			const icon = role.getIcon();
			if (icon) {
				return icon;
			}
		}
		return;
	}
	public getPresence(presence: presencejson | undefined) {
		this.user.getPresence(presence);
	}
	hasRole(ID: string) {
		for (const thing of this.roles) {
			if (thing.id === ID) {
				return true;
			}
		}
		return false;
	}
	getTopColor() {
		if (!this.localuser.perminfo.user.disableColors) {
			return "";
		}
		for (const thing of this.roles) {
			const color = thing.getColor();
			if (color) {
				return thing.id;
			}
		}
		return "";
	}
	getColor() {
		if (!this.localuser.perminfo.user.disableColors) {
			return "";
		}
		for (const thing of this.roles) {
			const color = thing.getColor();
			if (color) {
				return color;
			}
		}
		return "";
	}
	getColorStyle() {
		if (!this.localuser.perminfo.user.disableColors) {
			return undefined;
		}
		for (const thing of this.roles) {
			const color = thing.getColor();
			if (color) {
				return `var(--role-${thing.id})`;
			}
		}
		return undefined;
	}
	isAdmin() {
		for (const role of this.roles) {
			if (role.permissions.getPermission("ADMINISTRATOR")) {
				return true;
			}
		}
		return this.guild.properties.owner_id === this.user.id;
	}
	/** Whether this member may kick, ban, time out or rename `target`: the server's rule
	 * (RoleHierarchy canActOnMember) is that nobody acts on the owner, the owner acts on anyone,
	 * and otherwise this member's top role must rank strictly above the target's. */
	canActOn(target: Member): boolean {
		const ownerId = this.guild.properties.owner_id;
		if (target.id === ownerId) return false;
		if (this.id === ownerId) return true;
		const top = (member: Member) =>
			member.roles.reduce<{id: string; position: number}>(
				(best, role) => (Role.compare(this.guild.id, role, best) > 0 ? role : best),
				{id: this.guild.id, position: 0},
			);
		return Role.compare(this.guild.id, top(this), top(target)) > 0;
	}
	bind(html: HTMLElement) {
		if (html.tagName === "SPAN") {
			if (!this) {
				return;
			}
			/*
				if(this.error){

				}
				*/
			html.dataset.roleColourGuild = this.guild.id;
			html.dataset.roleColourMember = this.id;
			const id = this.getTopColor();
			if (id) {
				html.style.setProperty("--userbg", `var(--role-${id})`);
				html.style.setProperty("--userbg-c1", `var(--role-${id}-c1)`);
				html.style.setProperty("--userbg-c2", `var(--role-${id}-c2)`);
				html.style.setProperty("--userbg-c3", `var(--role-${id}-c3)`);
				html.style.setProperty("--userbg-end", `var(--role-${id}-end, 90px)`);
			} else {
				html.style.removeProperty("--userbg");
				html.style.removeProperty("--userbg-c1");
				html.style.removeProperty("--userbg-c2");
				html.style.removeProperty("--userbg-c3");
				html.style.removeProperty("--userbg-end");
			}
		}

		//this.profileclick(html);
	}
	profileclick(/* html: HTMLElement */) {
		//to be implemented
	}
	get name() {
		return this.nick || this.user.name;
	}
	kick() {
		const menu = new Dialog("");
		const form = menu.options.addForm("", async (e: any) => {
			if (await this.kickAPI(e.reason)) menu.hide();
		});
		form.addTitle(I18n.member.kick(isolate(this.name), isolate(this.guild.properties.name)));
		form.addTextInput(I18n.member["reason:"](), "reason");
		menu.show();
	}
	timeout() {
		const menu = new Dialog("");
		const form = menu.options.addForm("", async (e: any) => {
			if (await this.timeoutAPI(e.reason, e.time)) menu.hide();
		});
		form.addTitle(I18n.member.timeout(isolate(this.name)));
		form.addTextInput(I18n.member["reason:"](), "reason");
		//TODO make this custom :3
		form.addSelect(
			I18n.member.timeoutTime(),
			"time",
			["60s", "5m", "10m", "1h", "1d", "1w"],
			{},
			[60, 300, 600, 60 * 60, 60 * 60 * 24, 60 * 60 * 24 * 7].map((_) => _ * 1000),
		);
		menu.show();
	}
	async removeTimeout(): Promise<boolean> {
		const headers = deriveHeaders(this.guild.headers, {});
		const res = await apiFetch(`${this.info.api}/guilds/${this.guild.id}/members/${this.id}`, {
			method: "PATCH",
			headers,
			body: JSON.stringify({
				communication_disabled_until: null,
			}),
		}).catch(() => undefined);
		if (!res?.ok) {
			await showRefusal(res);
			return false;
		}
		return true;
	}
	async timeoutAPI(reason: string, length: number): Promise<boolean> {
		const headers = deriveHeaders(this.guild.headers, {
			extra: reason ? {"x-audit-log-reason": encodeURIComponent(reason)} : undefined,
		});
		const res = await apiFetch(`${this.info.api}/guilds/${this.guild.id}/members/${this.id}`, {
			method: "PATCH",
			headers,
			body: JSON.stringify({
				communication_disabled_until: new Date(length + Date.now()).toISOString(),
			}),
		}).catch(() => undefined);
		if (!res?.ok) {
			await showRefusal(res);
			return false;
		}
		return true;
	}
	async kickAPI(reason: string): Promise<boolean> {
		const headers = deriveHeaders(this.guild.headers, {
			extra: reason ? {"x-audit-log-reason": encodeURIComponent(reason)} : undefined,
		});
		const res = await apiFetch(`${this.info.api}/guilds/${this.guild.id}/members/${this.id}`, {
			method: "DELETE",
			headers,
		}).catch(() => undefined);
		if (!res?.ok) {
			await showRefusal(res);
			return false;
		}
		return true;
	}
	ban() {
		const menu = new Dialog("");
		const form = menu.options.addForm("", async (e: any) => {
			if (await this.banAPI(e.reason)) menu.hide();
		});
		form.addTitle(I18n.member.ban(isolate(this.name), isolate(this.guild.properties.name)));
		form.addTextInput(I18n.member["reason:"](), "reason");
		menu.show();
	}
	async addRole(role: Role): Promise<boolean> {
		const res = await apiFetch(
			`${this.info.api}/guilds/${this.guild.id}/members/${this.id}/roles/${role.id}`,
			{
				method: "PUT",
				headers: this.guild.headers,
			},
		).catch(() => undefined);
		if (!res?.ok) {
			await showRefusal(res);
			return false;
		}
		return true;
	}
	async removeRole(role: Role): Promise<boolean> {
		const res = await apiFetch(
			`${this.info.api}/guilds/${this.guild.id}/members/${this.id}/roles/${role.id}`,
			{
				method: "DELETE",
				headers: this.guild.headers,
			},
		).catch(() => undefined);
		if (!res?.ok) {
			await showRefusal(res);
			return false;
		}
		return true;
	}
	async banAPI(reason: string): Promise<boolean> {
		const headers = deriveHeaders(this.guild.headers, {
			extra: reason ? {"x-audit-log-reason": encodeURIComponent(reason)} : undefined,
		});
		const res = await apiFetch(`${this.info.api}/guilds/${this.guild.id}/bans/${this.id}`, {
			method: "PUT",
			headers,
		}).catch(() => undefined);
		if (!res?.ok) {
			await showRefusal(res);
			return false;
		}
		return true;
	}
	/** The member's permission bits: every role's allow mask OR'd together. */
	usableBits(): bigint {
		let allow = 0n;
		for (const thing of this.roles) {
			allow |= thing.permissions.allow;
		}
		return allow;
	}
	hasPermission(name: string, adminOver = true): boolean {
		if (this.isAdmin() && adminOver) {
			return true;
		}
		if (this.commuicationDisabledLeft()) {
			const allowSet = new Set(["READ_MESSAGE_HISTORY", "VIEW_CHANNEL"]);
			if (!allowSet.has(name)) {
				return false;
			}
		}
		for (const thing of this.roles) {
			if (thing.permissions.getPermission(name)) {
				return true;
			}
		}
		return false;
	}
}
export {Member};
