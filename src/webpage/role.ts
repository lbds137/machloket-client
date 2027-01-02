import {isolate} from "./utils/bidi.js";
import {Permissions} from "./permissions.js";
import {Localuser} from "./localuser.js";
import {Guild} from "./guild.js";
import {SnowFlake} from "./snowflake.js";
import {rolesjson} from "./jsontypes.js";
import {Search} from "./search.js";
import {OptionsElement, Buttons, Dialog, ColorInput} from "./settings.js";
import {Contextmenu} from "./contextmenu.js";
import {Channel} from "./channel.js";
import {I18n} from "./i18n.js";
import {showRefusal} from "./utils/showRefusal.js";
import {assignableKey} from "./utils/assignableKey.js";
import {apiFetch} from "./utils/apiFetch.js";
import {inUpperHalf} from "./utils/dragPosition.js";
import {MissingTarget} from "./overwriteTarget.js";
import type {OverwriteTarget} from "./overwriteTarget.js";

class Role extends SnowFlake {
	permissions: Permissions;
	owner: Guild;
	color!: number;
	name!: string;
	info: Guild["info"];
	hoist!: boolean;
	icon!: string;
	mentionable!: boolean;
	unicode_emoji!: string;
	position!: number;
	headers: Guild["headers"];
	colors?: {
		primary_color: number;
		secondary_color?: number | null;
		tertiary_color?: number | null;
	};
	constructor(json: rolesjson, owner: Guild) {
		super(json.id);

		this.headers = owner.headers;
		this.info = owner.info;
		for (const thing of Object.keys(json)) {
			if (thing === "id") {
				continue;
			}
			if (!assignableKey(this, thing)) continue;
			(this as any)[thing] = (json as any)[thing];
		}
		this.permissions = new Permissions(json.permissions);
		this.owner = owner;
		this.roleLoad();
	}
	private unicodeIcon(): HTMLElement | undefined {
		if (!this.unicode_emoji) return undefined;
		const hover = new Hover(this.name);
		const span = document.createElement("span");
		span.textContent = this.unicode_emoji;
		span.classList.add("roleIcon");
		hover.addEvent(span);
		return span;
	}
	getIcon(): HTMLElement | void {
		if (this.icon) {
			const hover = new Hover(this.name);
			const img = createImg(
				this.info.cdn +
					"/role-icons/" +
					this.id +
					"/" +
					this.icon +
					".webp" +
					new CDNParams({expectedSize: 32}),
			);
			img.classList.add("roleIcon");
			hover.addEvent(img);
			onImgBroken(img, () => this.unicodeIcon() ?? img.remove());
			return img;
		}
		return this.unicodeIcon();
	}
	getColorStyle(short = false) {
		const grad = this.localuser.perminfo?.user?.gradientColors as boolean;
		const [len1, len2, len3] = short
			? (["", "", ""] as const)
			: (["30px", "60px", "90px"] as const);
		if (this.colors && !grad) {
			const prim = this.getColor();
			if (this.colors.secondary_color) {
				const second = Role.numberToColor(this.colors.secondary_color);
				if (this.colors.tertiary_color) {
					const third = Role.numberToColor(this.colors.tertiary_color);
					return `repeating-linear-gradient(90deg, ${prim}, ${second} ${len1}, ${third} ${len2}, ${prim} ${len3})`;
				}
				return `repeating-linear-gradient(90deg, ${prim} , ${second} ${len1}, ${prim} ${len2})`;
			}
		}
		return `linear-gradient(90deg, ${this.getColor()})`;
	}
	roleLoad() {
		const style = this.getColorStyle();
		document.documentElement.style.setProperty(`--role-${this.id}`, style);
		const prim = this.getColor();
		if (prim) {
			const grad = this.localuser.perminfo?.user?.gradientColors as boolean;
			let c2 = prim;
			let c3 = prim;
			let end = "90px";
			if (this.colors && !grad && this.colors.secondary_color) {
				c2 = Role.numberToColor(this.colors.secondary_color);
				if (this.colors.tertiary_color) {
					c3 = Role.numberToColor(this.colors.tertiary_color);
				} else {
					c3 = prim;
					end = "60px";
				}
			}
			document.documentElement.style.setProperty(`--role-${this.id}-c1`, prim);
			document.documentElement.style.setProperty(`--role-${this.id}-c2`, c2);
			document.documentElement.style.setProperty(`--role-${this.id}-c3`, c3);
			document.documentElement.style.setProperty(`--role-${this.id}-end`, end);
		} else {
			document.documentElement.style.removeProperty(`--role-${this.id}-c1`);
			document.documentElement.style.removeProperty(`--role-${this.id}-c2`);
			document.documentElement.style.removeProperty(`--role-${this.id}-c3`);
			document.documentElement.style.removeProperty(`--role-${this.id}-end`);
		}
	}
	newJson(json: rolesjson) {
		for (const thing of Object.keys(json)) {
			if (thing === "id" || thing === "permissions") {
				continue;
			}
			if (!assignableKey(this, thing)) continue;
			(this as any)[thing] = (json as any)[thing];
		}
		this.roleLoad();
		this.permissions.allow = new Permissions(json.permissions).allow;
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
		return Math.max(similar(this.name), similar(this.id) / 1.5);
	}
	get guild(): Guild {
		return this.owner;
	}
	get localuser(): Localuser {
		return this.guild.localuser;
	}
	static numberToColor(numb: number) {
		return `#${numb.toString(16).padStart(6, "0")}`;
	}
	getColor(): string | null {
		if (this.color === 0) {
			return null;
		}
		return Role.numberToColor(this.color);
	}
	/**
	 * > 0 when `a` ranks above `b`, as the server ranks roles: @everyone (the guild's id) lowest,
	 * then by position, equal positions by id with the older (lower) id above.
	 */
	static compare(
		guildId: string,
		a: {id: string; position: number},
		b: {id: string; position: number},
	) {
		if (a.id === b.id) return 0;
		if (a.id === guildId) return -1;
		if (b.id === guildId) return 1;
		if (a.position !== b.position) return a.position - b.position;
		return SnowFlake.compareIds(b.id, a.id);
	}
	/** Whether this member may edit, delete, grant or take this role: only below their own top role. */
	canManage() {
		const me = this.guild.member;
		if (!me?.hasPermission("MANAGE_ROLES")) return false;
		if (this.guild.properties.owner_id === me.id) return true;
		return me.roles.some((r) => Role.compare(this.guild.id, r, this) > 0);
	}
}
export {Role};
import {Options} from "./settings.js";
import {createImg} from "./utils/utils.js";
import {onImgBroken} from "./utils/imgFallback.js";
import {Hover} from "./hover.js";
import {Emoji} from "./emoji.js";
import {User} from "./user.js";
import {Member} from "./member.js";
import {CDNParams} from "./utils/cdnParams.js";
/** The three buttons of an overwrite's switch, in order. */
const overwriteStates = [
	{state: -1, mark: "✕", kind: "deny"},
	{state: 0, mark: "/", kind: "unset"},
	{state: 1, mark: "✓", kind: "allow"},
] as const;
class PermissionToggle implements OptionsElement<number> {
	readonly rolejson: {
		name: string;
		readableName: string;
		description: string;
	};
	readonly bit: bigint;
	permissions: Permissions;
	owner: Options;
	value!: number;
	/** Told of every click on the switch, before its owner is. */
	onflip?: () => void;
	/** Whether to say that someone else changed this permission while it was being edited here. */
	changedElsewhere = false;
	private note?: HTMLElement;
	// The rendered controls, kept so a refused save can redraw them from the shared bits.
	private permBtns?: HTMLButtonElement[];
	private permToggle?: HTMLButtonElement;
	constructor(roleJSON: PermissionToggle["rolejson"], permissions: Permissions, owner: Options) {
		this.rolejson = roleJSON;
		this.bit = Permissions.bit(roleJSON.name as Parameters<typeof Permissions.bit>[0]);
		this.permissions = permissions;
		this.owner = owner;
	}
	watchForChange() {}
	generateHTML(): HTMLElement {
		const container = document.createElement("div");
		container.classList.add("permRow");

		const labelContainer = document.createElement("div");
		labelContainer.classList.add("permLabel");

		const name = document.createElement("label");
		name.textContent = this.rolejson.readableName;
		name.classList.add("permName");
		labelContainer.append(name);

		const desc = document.createElement("div");
		desc.textContent = this.rolejson.description;
		desc.classList.add("permDesc");
		labelContainer.append(desc);

		// For the eye only: the list's one status region announces it.
		this.note = document.createElement("div");
		this.note.classList.add("permNote");
		labelContainer.append(this.note);

		container.append(labelContainer);

		const control = document.createElement("div");
		control.classList.add("permControl");

		if (this.permissions.hasDeny) {
			control.setAttribute("role", "group");
			control.setAttribute("aria-label", this.rolejson.readableName);
			this.permBtns = overwriteStates.map(({state, mark, kind}) => {
				const btn = document.createElement("button");
				btn.textContent = mark;
				btn.classList.add("permBtn", "permBtn-" + kind);
				btn.setAttribute("aria-label", I18n.role[kind]());
				btn.onclick = (_) => {
					this.permissions.setPermission(this.rolejson.name, state);
					this.refresh();
					this.onflip?.();
					this.owner.changed();
				};
				control.append(btn);
				return btn;
			});
			this.permToggle = undefined;
		} else {
			const toggle = document.createElement("button");
			toggle.classList.add("permSwitch");
			toggle.setAttribute("role", "switch");
			toggle.setAttribute("aria-label", this.rolejson.readableName);
			toggle.onclick = (_) => {
				const curState = this.permissions.getPermission(this.rolejson.name);
				const newState = curState === 1 ? 0 : 1;
				this.permissions.setPermission(this.rolejson.name, newState);
				this.refresh();
				this.onflip?.();
				this.owner.changed();
			};
			const thumb = document.createElement("span");
			thumb.classList.add("permSwitchThumb");
			toggle.append(thumb);
			control.append(toggle);
			this.permToggle = toggle;
			this.permBtns = undefined;
		}
		this.refresh();

		container.append(control);

		const wrapper = document.createElement("div");
		wrapper.classList.add("permWrapper");
		wrapper.append(container);
		const divider = document.createElement("div");
		divider.classList.add("permDivider");
		wrapper.append(divider);

		return wrapper;
	}
	submit() {}

	private showNote() {
		if (!this.note) return;
		const text = this.changedElsewhere ? I18n.role.changedElsewhere() : "";
		if (this.note.textContent !== text) this.note.textContent = text;
	}

	/** Redraws the rendered control from the shared bits (a refused save reverts them), and its note. */
	refresh() {
		this.showNote();
		const state = this.permissions.getPermission(this.rolejson.name);
		this.permBtns?.forEach((b, i) => {
			const selected = state === overwriteStates[i].state;
			b.classList.toggle("active", selected);
			b.setAttribute("aria-pressed", String(selected));
		});
		this.permToggle?.classList.toggle("active", state === 1);
		this.permToggle?.setAttribute("aria-checked", String(state === 1));
	}
}

class RoleList extends Buttons {
	permissions: [OverwriteTarget, Permissions][];
	permission: Permissions;
	readonly guild: Guild;
	readonly channel: false | Channel;
	declare buttons: [string, string][];
	readonly options: Options;
	onchange: (id: string, perms: Permissions) => boolean | Promise<boolean> | void;
	/** The permission rows this list rendered, re-classed when the bits change under them. */
	permToggles: PermissionToggle[] = [];
	/** What the open entry's switches would show without unsaved edits (see `settled`). */
	private base: PermissionBits = {allow: 0n, deny: 0n};
	/** Unsaved edits a newer `base` may agree with by chance, so comparing alone would lose them. */
	private kept = 0n;
	/** The open entry's bits on the server when the switches last followed them. */
	private seen: PermissionBits = {allow: 0n, deny: 0n};
	/** Unsaved switches whose stored value someone else has changed since. */
	private moved = 0n;
	/** The saves without an answer yet, oldest first. */
	private pending: PendingSave[] = [];
	/** Accepted saves whose update from the server hasn't come yet, with the stored bits they
	 * wait on. */
	private landing: LandingSave[] = [];
	/** Overwrites, or roles, this list has asked the server to remove. */
	private removing = new Set<string>();
	/** Announces the switches someone else changed. One region, always there, for the whole list. */
	private status?: HTMLElement;
	/** The save in flight; the next one waits for it, so it builds on what that one stored. */
	private saving?: Promise<void>;
	curid?: string;
	/** The header's "Delete Role" (guild roles only), shown only for a role one may delete. */
	deleteButton?: HTMLButtonElement;
	get info() {
		return this.guild.info;
	}
	get headers() {
		return this.guild.headers;
	}
	constructor(
		permissions: [OverwriteTarget, Permissions][],
		guild: Guild,
		onchange: (id: string, perms: Permissions) => void,
		channel: false | Channel,
	) {
		super("");
		this.guild = guild;
		this.permissions = permissions;
		this.channel = channel;
		this.onchange = onchange;
		const options = new Options("", this);
		if (channel) {
			this.permission = new Permissions("0", "0");
		} else {
			this.permission = new Permissions("0");
		}
		//TODO maybe make channels work correctly with this (role permissions aren't currently saved)
		if (!channel) {
			this.makeguildmenus(options);
		}
		for (const [catKey, permNames] of Object.entries(Permissions.categories)) {
			const shown = channel
				? permNames.filter((permName) => !Permissions.serverWide.has(permName))
				: permNames;
			if (!shown.length) continue;
			const catLabel = (I18n.permissions.categories as any)?.[catKey]?.() ?? catKey;
			const catOptions = options.addOptions(catLabel, {vsmaller: true});
			catOptions.addContainerClass("permGrid");
			for (const permName of shown) {
				const info = Array.from(Permissions.info()).find((_) => _.name === permName);
				if (!info) continue;
				const t = new PermissionToggle(info, this.permission, catOptions);
				t.onflip = () => {
					// Set back to what the server has, it is no longer an edit; else `unsaved` finds it.
					this.kept &= ~t.bit;
					this.moved &= this.unsaved();
					this.refreshToggles();
				};
				catOptions.options.push(t);
				this.permToggles.push(t);
			}
		}
		if (!channel) {
			const deleteBtn = document.createElement("button");
			deleteBtn.textContent = I18n.role.delete();
			deleteBtn.classList.add("roleDeleteBtn");
			deleteBtn.onclick = () => {
				const role = this.permissions.find((_) => _[0].id === this.curid)?.[0];
				if (role && !(role instanceof MissingTarget)) this.deleteRole(role);
			};
			options.headerActions.push(deleteBtn);
			this.deleteButton = deleteBtn;
		}
		for (const i of permissions) {
			this.buttons.push([i[0].name, i[0].id]);
		}
		this.options = options;
		guild.roleUpdate = this.groleUpdate.bind(this);
		if (channel) {
			channel.croleUpdate = this.croleUpdate.bind(this);
			channel.overwritesRemoved = this.overwritesRemoved.bind(this);
			channel.overwritesUpdate = this.followStored.bind(this);
		}
	}
	private groleUpdate(role: Role, added: 1 | 0 | -1) {
		if (!this.channel) {
			if (added === 1) {
				this.permissions.push([role, role.permissions]);
			}
		}
		if (added === -1) {
			// The channel can still have the deleted role's overwrite, which then needs a row to be
			// removed from.
			const left = this.channel && this.channel.permission_overwrites.get(role.id);
			this.permissions = this.permissions.flatMap((r): typeof this.permissions =>
				r[0] !== role ? [r] : left ? [[new MissingTarget(role.id, "role"), left]] : [],
			);
			const area = this.htmlarea.deref();
			if (left && this.curid === role.id && area) {
				this.generateHTMLArea(role.id, area);
				this.warndiv?.remove();
			}
		}
		this.redoButtons();
		if (added === 0) this.followStored();
		if (added === -1 && !this.channel) this.gone(role, !this.removing.delete(role.id));
	}
	private croleUpdate(target: OverwriteTarget, perm: Permissions) {
		// A row shown before it existed on the server (@everyone on a channel with no
		// overwrites) is replaced by the saved one, not doubled.
		const existing = this.permissions.findIndex((r) => r[0].id === target.id);
		if (existing === -1) this.permissions.push([target, perm]);
		else this.permissions[existing] = [target, perm];
		this.redoButtons();
		// A member's row is added after a lookup, later than the channel's own update.
		this.followStored();
	}
	private overwritesRemoved(ids: string[]) {
		const removed = this.permissions.map((r) => r[0]).filter((target) => ids.includes(target.id));
		this.permissions = this.permissions.filter((r) => !ids.includes(r[0].id));
		this.redoButtons();
		const asked = ids.filter((id) => this.removing.delete(id));
		for (const target of removed) this.gone(target, !asked.includes(target.id));
	}
	/** An entry is off the list; `say` when someone else removed it. */
	private gone(target: OverwriteTarget, say: boolean) {
		const lost = this.dropUnsent(target.id);
		if (target.id === this.curid) this.closeRemoved(target, lost, say);
		else if (lost && say) this.sayRemoved(target, true);
	}
	/** Drops the saves still waiting their turn, which would put a removed entry back. Whether
	 * there were any. */
	private dropUnsent(id: string): boolean {
		const before = this.pending.length;
		this.pending = this.pending.filter((save) => save.sent || save.id !== id);
		return this.pending.length < before;
	}
	/** Moves from the open entry, just removed, to another one. */
	private closeRemoved(open: OverwriteTarget, lost: boolean, say: boolean) {
		// The display settings form has no switches; its unsaved bar tells.
		const unsaved = Boolean(
			this.unsaved() || (this.options.subOptions && this.warndiv?.isConnected),
		);
		this.warndiv?.remove();
		const area = this.htmlarea.deref();
		const showing = area?.checkVisibility();
		const next = this.permissions[0]?.[0].id;
		if (next && area) {
			this.generateHTMLArea(next, area);
		} else {
			this.curid = undefined;
			this.last = undefined;
			area?.replaceChildren();
		}
		// A missing target's page offers only the removal, so there is nothing to explain.
		if (open instanceof MissingTarget || !say) return;
		// On a phone the list can cover the page, and then only lost edits matter. Closing the list
		// gave up the unsaved ones, but not a save.
		if (!showing && !lost && !(unsaved && area?.isConnected)) return;
		this.sayRemoved(open, unsaved || lost);
	}
	private sayRemoved(target: OverwriteTarget, unsaved: boolean) {
		const [plain, withEdits] = this.channel
			? [I18n.role.entryRemoved, I18n.role.entryRemovedUnsaved]
			: [I18n.role.deletedElsewhere, I18n.role.deletedElsewhereUnsaved];
		const message = (unsaved ? withEdits : plain)(isolate(target.name));
		new Dialog(message, {alert: true}).show();
	}
	makeguildmenus(option: Options) {
		option.addButtonInput("", I18n.role.displaySettings(), () => {
			const r = this.guild.roleids.get(this.curid as string);
			if (!r) return;
			const role = r;
			const form = option.addSubForm(
				I18n.role.displaySettings(),
				(e) => {
					if ("name" in e && typeof e.name === "string") {
						option.name = e.name;
					}
					option.subOptions = undefined;
					option.genTop();
				},
				{
					fetchURL: this.info.api + "/guilds/" + this.guild.id + "/roles/" + this.curid,
					api: this.info.api,
					method: "PATCH",
					headers: this.headers,
					traditionalSubmit: true,
					onlyChanged: true,
				},
			);
			form.addTextInput(I18n.role.name(), "name", {
				initText: role.name,
			});
			form.addCheckboxInput(I18n.role.hoisted(), "hoist", {
				initState: role.hoist,
			});
			form.addCheckboxInput(I18n.role.mentionable(), "mentionable", {
				initState: role.mentionable,
			});
			let count: number;
			if (role.colors) {
				count = role.colors.secondary_color ? (role.colors.tertiary_color ? 3 : 2) : 1;
			} else {
				count = 1;
			}

			form.options
				.addSelect(
					I18n.role.colors.name(),
					() => {},
					(["one", "two", "three"] as const).map((_) => I18n.role.colors[_]()),
					{
						defaultIndex: count - 1,
					},
				)
				.watchForChange((_) => {
					count = _ + 1;
					colorOptGen();
				});

			const color = "#" + role.color.toString(16).padStart(6, "0");
			const colorI = form.addColorInput(I18n.role.color(), "color", {
				initColor: color,
			});

			const opt = form.addOptions("");

			const c2 =
				role.colors?.secondary_color !== undefined && role.colors?.secondary_color !== null
					? Role.numberToColor(role.colors.secondary_color)
					: color;
			const c3 =
				role.colors?.tertiary_color !== undefined && role.colors?.tertiary_color !== null
					? Role.numberToColor(role.colors.tertiary_color)
					: color;

			const colors = [color, c2, c3];
			const openCount = count;
			const openColors = [...colors];

			let colorInputs: ColorInput[] = [colorI];
			function colorOptGen() {
				colorInputs = [colorInputs[0]];
				opt.removeAll();

				if (count >= 2) {
					colorInputs[1] = opt.addColorInput(I18n.role.colors.secondColor(), () => {}, {
						initColor: colors[1],
					});
					colorInputs[1].watchForChange((_) => {
						colors[1] = _;
					});
				}
				if (count === 3) {
					colorInputs[2] = opt.addColorInput(I18n.role.colors.thirdColor(), () => {}, {
						initColor: colors[2],
					});

					colorInputs[2].watchForChange((_) => {
						colors[2] = _;
					});
				}
			}
			colorOptGen();

			form.addEmojiInput(I18n.role.roleEmoji(), "unicode_emoji", this.guild.localuser, {
				initEmoji: role.unicode_emoji
					? new Emoji(
							{
								name: "Emoji",
								emoji: role.unicode_emoji,
							},
							undefined,
						)
					: undefined,
				required: false,
				clear: true,
				guild: false,
			});
			form.addImageInput(I18n.role.roleFileIcon(), "icon", {
				initImg: role.icon
					? role.info.cdn +
						"/role-icons/" +
						role.id +
						"/" +
						role.icon +
						".webp" +
						new CDNParams({expectedSize: 32})
					: "",
				clear: true,
			});
			form.addPreprocessor((obj: any, changed) => {
				const recoloured =
					changed.has("color") ||
					count !== openCount ||
					colorInputs.some((_, i) => i > 0 && colors[i] !== openColors[i]);
				if (!recoloured) return;
				changed.add("color");
				obj.color = Number("0x" + colorI.colorContent.substring(1));
				// null, not left out: the server merges `colors` into the ones it has.
				obj.colors = {
					primary_color: obj.color,
					secondary_color: colorInputs[1] ? Number("0x" + colors[1].substring(1)) : null,
					tertiary_color: colorInputs[2] ? Number("0x" + colors[2].substring(1)) : null,
				};
			});
		});
	}
	static channelrolemenu = this.ChannelRoleMenu();
	static guildrolemenu = this.GuildRoleMenu();
	/** Deletes a channel permission overwrite; a refusal says so. */
	async removeOverwrite(id: string) {
		if (!this.channel) return;
		this.removing.add(id);
		// Sent after the removal, they would undo it.
		this.dropUnsent(id);
		const res = await apiFetch(
			this.info.api + "/channels/" + this.channel.id + "/permissions/" + id,
			{
				method: "DELETE",
				headers: this.headers,
			},
		).catch(() => undefined);
		if (!res?.ok) {
			this.removing.delete(id);
			// The entry stays, without the edits of the dropped saves.
			this.followStored();
			await showRefusal(res);
		}
	}
	private static kind(target: OverwriteTarget): MissingTarget["kind"] {
		if (target instanceof MissingTarget) return target.kind;
		return target instanceof User ? "member" : "role";
	}
	private static removeLabel(target: OverwriteTarget) {
		return {role: I18n.role.remove, member: I18n.user.remove, unknown: I18n.remove}[
			RoleList.kind(target)
		]();
	}
	private static copyLabel(target: OverwriteTarget) {
		return {role: I18n.role.copyId, member: I18n.user.copyId, unknown: I18n.role.copyUnknownId}[
			RoleList.kind(target)
		]();
	}
	/** A channel overwrite has no role-hierarchy rule on the server, only MANAGE_ROLES in that
	 * channel. */
	private canRemoveOverwrite(id: string) {
		return (
			id !== this.guild.id && Boolean(this.channel && this.channel.hasPermission("MANAGE_ROLES"))
		);
	}
	private static ChannelRoleMenu() {
		const menu = new Contextmenu<RoleList, OverwriteTarget>("role settings");
		menu.addButton(
			(target) => RoleList.removeLabel(target),
			function (role) {
				void this.removeOverwrite(role.id);
			},
			{
				visible: function (role) {
					return this.canRemoveOverwrite(role.id);
				},
			},
		);
		menu.addButton(
			(target) => RoleList.copyLabel(target),
			function (role) {
				navigator.clipboard.writeText(role.id);
			},
		);
		return menu;
	}

	deleteRole(role: Role | User) {
		const dio = new Dialog(I18n.role.confirmDelete(isolate(role.name)));
		const opt = dio.options.addOptions("", {ltr: true});
		opt.addButtonInput("", I18n.yes(), async () => {
			opt.removeAll();
			opt.addText(I18n.role.deleting());
			this.removing.add(role.id);
			const status = await apiFetch(
				role.info.api + "/guilds/" + this.guild.id + "/roles/" + role.id,
				{
					method: "DELETE",
					headers: this.guild.headers,
				},
			).then(
				(res) => (res.ok ? undefined : "HTTP " + res.status),
				() => "offline",
			);
			if (status) {
				// Refused (e.g. a role above one's own): the role stays, and so does the view.
				this.removing.delete(role.id);
				opt.removeAll();
				opt.addText(I18n.requestFailed(status));
				opt.addButtonInput("", I18n.ok(), () => dio.hide());
				return;
			}
			if (this.curid === role.id) {
				const id = this.permissions.filter((_) => _[0].id !== role.id)[0][0].id;
				const elm = this.htmlarea.deref();
				if (elm) this.generateHTMLArea(id, elm);
			}
			dio.hide();
		});
		opt.addButtonInput("", I18n.no(), () => {
			dio.hide();
		});
		dio.show();
	}
	private static GuildRoleMenu() {
		const menu = new Contextmenu<RoleList, Role>("role settings");
		menu.addButton(
			() => I18n.role.delete(),
			function (role) {
				this.deleteRole(role);
			},
			{
				visible: (role) => role.id !== role.guild.id,
			},
		);
		menu.addButton(
			function (user) {
				if (user instanceof User) {
					return I18n.user.copyId();
				}
				return I18n.role.copyId();
			},
			function (role) {
				navigator.clipboard.writeText(role.id);
			},
		);
		return menu;
	}
	redoButtons() {
		this.buttons = [];
		this.permissions.sort(([a], [b]) => {
			// Members and missing targets come first, in the order they are in.
			if (a instanceof Role && b instanceof Role) return b.position - a.position;
			return Number(a instanceof Role) - Number(b instanceof Role);
		});
		for (const i of this.permissions) {
			this.buttons.push([i[0].name, i[0].id]);
		}
		if (!this.buttonList) return;
		const elms = Array.from(this.buttonList.children);
		const div = elms[0] as HTMLDivElement;
		const div2 = elms[1] as HTMLDivElement;
		div.innerHTML = "";
		div.append(this.buttonListGen(div2)); //not actually sure why the html is needed
	}
	buttonRoleMap = new WeakMap<HTMLButtonElement, Role>();
	dragged?: HTMLButtonElement;
	buttonDragEvents(button: HTMLButtonElement, role: Role) {
		this.buttonRoleMap.set(button, role);
		button.addEventListener("dragstart", (e) => {
			this.dragged = button;
			e.stopImmediatePropagation();
		});

		button.addEventListener("dragend", () => {
			this.dragged = undefined;
		});

		button.addEventListener("dragenter", (event) => {
			event.preventDefault();
			return true;
		});

		button.addEventListener("dragover", (event) => {
			if (!this.dragged) return;
			event.preventDefault();
			if (inUpperHalf(event, button)) {
				button.classList.add("dragTopView");
				button.classList.remove("dragBottomView");
			} else {
				button.classList.remove("dragTopView");
				button.classList.add("dragBottomView");
			}
			return true;
		});
		button.addEventListener("dragleave", () => {
			button.classList.remove("dragTopView");
			button.classList.remove("dragBottomView");
		});

		button.addEventListener("drop", (event) => {
			const role2 = this.buttonRoleMap.get(this.dragged as HTMLButtonElement);
			if (!role2 || this.dragged === button) return;
			const previous = [...this.guild.roles];
			const index2 = this.guild.roles.indexOf(role2);
			this.guild.roles.splice(index2, 1);
			const index = this.guild.roles.indexOf(role);
			if (inUpperHalf(event, button)) {
				this.guild.roles.splice(index, 0, role2);
			} else {
				this.guild.roles.splice(index + 1, 0, role2);
			}

			void this.guild.recalcRoles(previous);
		});
	}
	buttonListGen(html: HTMLElement) {
		this.buttonMap.clear();
		const buttonTable = document.createElement("div");
		buttonTable.classList.add("flexttb");

		const roleRow = document.createElement("div");
		roleRow.classList.add("flexltr", "rolesheader");
		roleRow.append(this.channel ? I18n.role.perms() : I18n.role.roles());
		const add = document.createElement("span");
		add.classList.add("svg-plus", "svgicon", "addrole");

		add.onclick = async (e) => {
			const box = add.getBoundingClientRect();
			e.stopPropagation();
			if (this.channel) {
				const roles: [Role, string[]][] = [];
				for (const role of this.guild.roles) {
					if (this.permissions.find((r) => r[0] == role)) {
						continue;
					}
					roles.push([role, [role.name]]);
				}
				const search = new Search<Role | User>(roles, async (str) => {
					const users = (await this.guild.searchMembers(3, str))
						.map((_) => _.user)
						.map((_) => [_.name, _] as [string, User]);
					return users;
				});

				const found = await search.find(box.left, box.top);

				if (!found) return;
				// Already has an overwrite (a listed member, or one another moderator just added):
				// open it, where writing an empty one would wipe it.
				const overwrite = this.channel.permission_overwrites.get(found.id);
				if (overwrite) {
					// A member's row waits for a lookup, so the list may not have it yet.
					if (!this.permissions.some((r) => r[0].id === found.id))
						this.croleUpdate(found, overwrite);
					this.openEntry(found.id, html);
					return;
				}
				this.onchange(found.id, new Permissions("0", "0"));
			} else {
				const div = document.createElement("div");
				const bar = document.createElement("input");
				div.classList.add("fixedsearch", "OptionList");
				bar.type = "text";
				div.style.left = (box.left ^ 0) + "px";
				div.style.top = (box.top ^ 0) + "px";
				div.append(bar);
				document.body.append(div);
				Contextmenu.declareMenu(div);
				Contextmenu.keepOnScreen(div);
				bar.onchange = async () => {
					div.remove();
					if (bar.value === "") return;
					const res = await apiFetch(this.info.api + `/guilds/${this.guild.id}/roles`, {
						method: "POST",
						headers: this.headers,
						body: JSON.stringify({
							color: 0,
							name: bar.value,
							permissions: "",
						}),
					}).catch(() => undefined);
					if (!res?.ok) return showRefusal(res);
				};
			}
		};
		roleRow.append(add);

		buttonTable.append(roleRow);
		for (const thing of this.buttons) {
			const button = document.createElement("button");

			this.buttonMap.set(thing[1], button);
			button.classList.add("SettingsButton");
			const span = document.createElement("span");
			span.textContent = thing[0];
			button.append(span);
			span.classList.add("roleButtonStyle");
			const role =
				this.guild.roleids.get(thing[1]) ||
				this.guild.localuser.userMap.get(thing[1]) ||
				this.permissions.find((_) => _[0].id === thing[1])?.[0];
			if (role) {
				if (role instanceof Role) {
					if (role.getColor()) button.style.setProperty("--user-bg", `var(--role-${role.id})`);
				} else if (role instanceof User) {
					Member.resolveMember(role, this.guild).then((_) => {
						if (!_) return;
						const style = _.getColorStyle();
						if (style) button.style.setProperty("--user-bg", style);
					});
				}
				if (!this.channel) {
					if (role instanceof Role && role.canManage()) {
						this.buttonDragEvents(button, role);
						button.draggable = true;
						RoleList.guildrolemenu.bindContextmenu(button, this, role);
					}
				} else {
					RoleList.channelrolemenu.bindContextmenu(button, this, role);
				}
			}
			button.onclick = () => this.openEntry(thing[1], html);
			buttonTable.append(button);
		}
		this.markOpen();
		return buttonTable;
	}
	generateHTML(hideButtons = false) {
		const html = super.generateHTML(hideButtons);
		this.status = document.createElement("div");
		this.status.classList.add("visually-hidden");
		this.status.setAttribute("role", "status");
		html.append(this.status);
		this.refreshToggles();
		return html;
	}

	/** Shows an entry's switches, dropping the previous entry's unsaved bar. */
	private openEntry(id: string, html: HTMLElement) {
		this.generateHTMLArea(id, html);
		if (this.warndiv) {
			this.warndiv.remove();
		}
		if (window.innerWidth <= 1012) {
			html.closest(".Buttons")?.querySelector(".settingbuttons")?.classList.add("mobileHidden");
			html.classList.remove("mobileHidden");
			const backBtn = html.closest(".background")?.querySelector<HTMLElement>(".settingsback");
			if (backBtn) backBtn.style.display = "";
		}
	}

	generateButtons(html: HTMLElement): HTMLDivElement {
		const div = document.createElement("div");
		div.classList.add("settingbuttons");
		div.append(this.buttonListGen(html));
		return div;
	}
	handleString(str: string): HTMLElement {
		this.curid = str;
		const arr = this.permissions.find((_) => _[0].id === str);
		this.kept = 0n;
		this.moved = 0n;
		this.seen = this.storedBits(str);
		this.dropLanded(str, this.seen);
		this.base = this.settled(str);
		this.permission.allow = this.base.allow;
		this.permission.deny = this.base.deny;
		this.refreshToggles();
		if (arr) {
			this.options.name = arr[0].name;
			this.options.haschanged = false;
		}
		if (this.deleteButton) {
			const role = arr?.[0];
			this.deleteButton.hidden = !(
				role instanceof Role &&
				role.id !== this.guild.id &&
				role.canManage()
			);
		}
		this.options.subOptions = undefined;
		if (arr?.[0] instanceof MissingTarget) return this.missingPage(arr[0]);
		return this.options.generateHTML();
	}
	/** A missing target's page: the server refuses any edit to its overwrite but the removal. */
	private missingPage(target: MissingTarget): HTMLElement {
		const page = new Options(target.name, this);
		const removable = this.canRemoveOverwrite(target.id);
		const [reason, noRemove] = {
			role: [I18n.role.missingRole, I18n.role.missingRoleNoRemove],
			member: [I18n.role.missingMember, I18n.role.missingMemberNoRemove],
			unknown: [I18n.role.missingTarget, I18n.role.missingNoRemove],
		}[target.kind];
		page.addText((removable ? reason : noRemove)());
		if (removable) {
			page.addButtonInput(
				"",
				RoleList.removeLabel(target),
				() => void this.removeOverwrite(target.id),
			);
		}
		return page.generateHTML();
	}
	/** The entry's bits as the server last reported them. A channel gets new overwrite objects on
	 * every update, so the list's own pair only stands in for one the server doesn't have yet. */
	private stored(id: string): Permissions {
		return (
			(this.channel && this.channel.permission_overwrites.get(id)) ||
			this.permissions.find((_) => _[0].id === id)?.[1] ||
			new Permissions("0", "0")
		);
	}

	private storedBits(id: string): PermissionBits {
		const {allow, deny} = this.stored(id);
		return {allow, deny};
	}

	/** The entry's switches without unsaved edits: the stored bits, under what the saves still
	 * waiting for an answer set. */
	private settled(id: string): PermissionBits {
		return this.pending
			.filter((save) => save.id === id)
			.reduce((bits, save) => mergeEdits(save.shown, save.edited, bits), this.storedBits(id));
	}

	/** The switches this user has changed and not saved. */
	private unsaved(): bigint {
		return this.kept | editedBits(this.permission, this.base);
	}

	/** Brings the open entry up to the stored bits, keeping the switches this user has changed. */
	private followStored() {
		if (!this.curid) return;
		const id = this.curid;
		this.kept = this.unsaved();
		const stored = this.storedBits(id);
		const others = this.changedByOthers(id, stored);
		this.moved = (this.moved | others) & this.kept;
		// A refused save's switches are unsaved again, and then need the note.
		for (const save of this.pending) if (save.id === id) save.moved |= others & save.edited;
		this.dropLanded(id, stored);
		this.seen = stored;
		this.base = this.settled(this.curid);
		const merged = mergeEdits(this.permission, this.kept, this.base);
		this.permission.allow = merged.allow;
		this.permission.deny = merged.deny;
		this.refreshToggles();
	}

	/** Stops waiting for the update of an accepted save once the stored bits have changed: either
	 * that was the update, or it may never come, and the save would hide a later note. */
	private dropLanded(id: string, stored: PermissionBits) {
		this.landing = this.landing.filter((s) => s.id !== id || !editedBits(s.waitsOn, stored));
	}

	/** The switches `stored` has changed since `seen`, but for those a save from here set. */
	private changedByOthers(id: string, stored: PermissionBits): bigint {
		return [...this.landing, ...this.pending]
			.filter((save) => save.id === id)
			.reduce(
				(bits, save) => bits & ~(save.edited & ~editedBits(save.shown, stored)),
				editedBits(this.seen, stored),
			);
	}

	private refreshToggles() {
		for (const t of this.permToggles) {
			t.changedElsewhere = Boolean(this.moved & t.bit);
			t.refresh();
		}
		if (!this.status) return;
		const names = this.permToggles
			.filter((t) => t.changedElsewhere)
			.map((t) => t.rolejson.readableName)
			.join(", ");
		const text = names && I18n.role.changedElsewhereList(names);
		if (this.status.textContent !== text) this.status.textContent = text;
	}

	async save() {
		if (this.options.subOptions || !this.curid) return;
		const edited = this.unsaved();
		if (!edited) return;
		// What this save is for: the editor may open another role, or take more flips, while the
		// save waits or is in flight.
		const save: PendingSave = {
			id: this.curid,
			shown: {allow: this.permission.allow, deny: this.permission.deny},
			edited,
			moved: this.moved,
		};
		this.pending.push(save);
		// From here on only later flips count as unsaved.
		this.kept = 0n;
		this.moved = 0n;
		this.base = save.shown;
		this.refreshToggles();
		const previous = this.saving;
		const saving = (async () => {
			if (previous) await previous;
			// Its entry can be removed while it waits.
			if (!this.pending.includes(save)) return;
			save.sent = true;
			await this.send(save);
		})();
		this.saving = saving;
		try {
			await saving;
		} finally {
			if (this.saving === saving) this.saving = undefined;
		}
	}

	/** Saves the edited switches over the bits stored now, so what someone else changed since the
	 * editor opened stays. */
	private async send(save: PendingSave) {
		const {id, shown, edited} = save;
		const {allow, deny} = this.stored(id);
		const merged = mergeEdits(shown, edited, {allow, deny});
		const sent = new Permissions(merged.allow.toString(), merged.deny.toString());
		const ok = await this.onchange(id, sent);
		if (ok !== false) {
			this.stored(id).accept({allow, deny}, merged);
			// Someone else's update came first, so the one with this save is still to come.
			const waitsOn = this.storedBits(id);
			if (editedBits(shown, waitsOn) & edited) this.landing.push({...save, waitsOn});
		}
		this.pending = this.pending.filter((p) => p !== save);
		// The editor may have moved to another role meanwhile; the switches showing are that one's.
		if (this.curid !== id) return;
		// Every update from the server was followed as it came: what still differs is this save.
		this.seen = this.storedBits(id);
		if (ok === false) {
			// With newer flips waiting to be saved, the refused ones wait with them, but for those a
			// later save sets.
			const later = this.pending.reduce((bits, p) => (p.id === id ? bits | p.edited : bits), 0n);
			if (this.unsaved()) {
				this.kept |= edited & ~later;
				this.moved |= save.moved & ~later;
			} else this.options.haschanged = false;
		}
		this.followStored();
	}
}
type PermissionBits = {allow: bigint; deny: bigint};
/** A save without an answer yet: the switches it sets, as `shown` has them, and those of them
 * someone else has changed since they were flipped here. */
type PendingSave = {
	id: string;
	shown: PermissionBits;
	edited: bigint;
	moved: bigint;
	sent?: true;
};
type LandingSave = PendingSave & {waitsOn: PermissionBits};
/** The switches `now` and `base` disagree on. Allow and deny count together: they are one switch. */
function editedBits(now: PermissionBits, base: PermissionBits): bigint {
	return (now.allow ^ base.allow) | (now.deny ^ base.deny);
}
/** `stored`, with the `edited` switches as `from` has them. */
function mergeEdits(from: PermissionBits, edited: bigint, stored: PermissionBits): PermissionBits {
	return {
		allow: (stored.allow & ~edited) | (from.allow & edited),
		deny: (stored.deny & ~edited) | (from.deny & edited),
	};
}
export {RoleList, PermissionToggle};
