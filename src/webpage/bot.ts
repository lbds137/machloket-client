import {isolate} from "./utils/bidi.js";
import {Localuser} from "./localuser.js";
import {MarkDown} from "./markdown.js";
import {Form, Settings} from "./settings.js";
import {User} from "./user.js";
import {guildjson} from "./jsontypes.js";
import {PermissionToggle} from "./role.js";
import {Permissions} from "./permissions.js";
import {I18n} from "./i18n.js";
import {CDNParams} from "./utils/cdnParams.js";
import {previewURL} from "./utils/previewURL.js";
import {onImgBroken} from "./utils/imgFallback.js";
import {readDataURL, saveProfile} from "./utils/profileSave.js";
import {refusalText, showRefusal} from "./utils/showRefusal.js";
import {apiFetch} from "./utils/apiFetch.js";
class Bot {
	readonly owner: Localuser;
	readonly token: string;
	/** The bot's User, built by the caller from the fresh application-bot payload. Held, not
	 * re-wrapped: feeding a User through the json constructor again would round-trip it
	 * through checkuser for no gain — and on a userMap miss (READY clears the map) through
	 * userupdate, which mangles the copy. */
	readonly user: User;
	headers: {"Content-type": string; Authorization: string};
	get localuser() {
		return this.owner;
	}
	get info() {
		return this.localuser.info;
	}
	constructor(bot: User, token: string, owner: Localuser) {
		this.owner = owner;
		this.token = token;
		this.user = bot;
		this.headers = {
			"Content-type": "application/json; charset=UTF-8",
			Authorization: token,
		};
	}
	settings() {
		const settings = new Settings(I18n.botSettings());
		const botOptions = settings.addButton(I18n.botProfile(), {ltr: true});
		const bot = this.user;
		{
			const hypotheticalProfile = document.createElement("div");

			let file: undefined | File | null;
			const avatarPreview = previewURL();
			let newpronouns: string | undefined;
			let newbio: string | undefined;
			const hypouser = bot.clone();
			let color: string;
			async function regen() {
				hypotheticalProfile.textContent = "";
				const hypoprofile = await hypouser.buildprofile(-1, -1);

				hypotheticalProfile.appendChild(hypoprofile);
			}
			regen();
			const settingsLeft = botOptions.addOptions("");
			const settingsRight = botOptions.addOptions("");
			settingsRight.addHTMLArea(hypotheticalProfile);

			const finput = settingsLeft.addFileInput(
				I18n.uploadPfp(),
				(_) => {
					if (file) {
						this.updatepfp(file);
					}
				},
				{clear: true},
			);
			finput.watchForChange((_) => {
				if (!_) {
					file = null;
					avatarPreview(null);
					hypouser.avatar = null;
					hypouser.hypotheticalpfp = true;
					regen();
					return;
				}
				if (_.length) {
					file = _[0];
					const blob = avatarPreview(file);
					hypouser.avatar = blob;
					hypouser.hypotheticalpfp = true;
					regen();
				}
			});
			let bfile: undefined | File | null;
			const bannerPreview = previewURL();
			const binput = settingsLeft.addFileInput(
				I18n.uploadBanner(),
				(_) => {
					if (bfile !== undefined) {
						this.updatebanner(bfile);
					}
				},
				{clear: true},
			);
			binput.watchForChange((_) => {
				if (!_) {
					bfile = null;
					bannerPreview(null);
					hypouser.banner = undefined;
					hypouser.hypotheticalbanner = true;
					regen();
					return;
				}
				if (_.length) {
					bfile = _[0];
					const blob = bannerPreview(bfile);
					hypouser.banner = blob;
					hypouser.hypotheticalbanner = true;
					regen();
				}
			});
			let changed = false;
			const pronounbox = settingsLeft.addTextInput(
				I18n.pronouns(),
				(_) => {
					// An emptied box ("") is a change to save; a colour goes only once one is picked
					// ("transparent", no accent, isn't a number).
					if (newpronouns !== undefined || newbio !== undefined || changed) {
						this.updateProfile({
							pronouns: newpronouns,
							bio: newbio,
							...(changed ? {accent_color: Number.parseInt(color.slice(1), 16)} : {}),
						});
					}
				},
				{initText: bot.pronouns},
			);
			pronounbox.watchForChange((_) => {
				hypouser.pronouns = _;
				newpronouns = _;
				regen();
			});
			const bioBox = settingsLeft.addMDInput(I18n.bio(), (_) => {}, {
				initText: bot.bio.rawString,
			});
			bioBox.watchForChange((_) => {
				newbio = _;
				hypouser.bio = new MarkDown(_, this.owner);
				regen();
			});

			if (bot.accent_color) {
				color = "#" + bot.accent_color.toString(16).padStart(6, "0");
			} else {
				color = "transparent";
			}
			const colorPicker = settingsLeft.addColorInput(I18n.profileColor(), (_) => {}, {
				initColor: color,
			});
			colorPicker.watchForChange((_) => {
				color = _;
				hypouser.accent_color = Number.parseInt("0x" + _.substr(1), 16);
				changed = true;
				regen();
			});
		}
		{
			const guildsettings = settings.addButton(I18n.guild.guilds());
			guildsettings.addTitle(I18n.botGuilds());
			// A failed list is noted in its own panel because the user opened settings, not
			// this list.
			apiFetch(this.info.api + "/users/@me/guilds/", {
				headers: this.headers,
			})
				.catch(() => undefined)
				.then(async (res) => {
					if (!res?.ok) {
						guildsettings.addText(await refusalText(res));
						return;
					}
					const json = (await res
						.clone()
						.json()
						.catch(() => null)) as guildjson["properties"][] | null;
					if (!Array.isArray(json)) {
						guildsettings.addText(await refusalText(res));
						return;
					}
					for (const guild of json) {
						const content = document.createElement("div");
						content.classList.add("discovery-guild");

						if (guild.banner) {
							const banner = document.createElement("img");
							banner.classList.add("banner");
							banner.crossOrigin = "anonymous";
							banner.src =
								this.info.cdn +
								"/banners/" +
								guild.id +
								"/" +
								guild.banner +
								".png" +
								new CDNParams({expectedSize: 256});
							banner.alt = "";
							content.appendChild(banner);
							onImgBroken(banner, () => banner.remove());
						}

						const nameContainer = document.createElement("div");
						nameContainer.classList.add("flex");
						const img = document.createElement("img");
						img.classList.add("icon");
						img.crossOrigin = "anonymous";
						img.src =
							this.info.cdn +
							(guild.icon
								? "/icons/" +
									guild.id +
									"/" +
									guild.icon +
									".png" +
									new CDNParams({expectedSize: 96})
								: "/embed/avatars/3.png");
						img.alt = "";
						nameContainer.appendChild(img);
						if (guild.icon) {
							const fallbackSrc = this.info.cdn + "/embed/avatars/3.png";
							onImgBroken(img, () => {
								// Belt-and-braces: onImgBroken is once-only and nothing re-points this img.
								if (img.src !== new URL(fallbackSrc, location.href).href) img.src = fallbackSrc;
							});
						}

						const name = document.createElement("h3");
						name.textContent = guild.name;
						nameContainer.appendChild(name);
						content.appendChild(nameContainer);
						const desc = document.createElement("p");
						desc.textContent = guild.description;
						content.appendChild(desc);

						const r = guildsettings.addHTMLArea(content);
						content.onclick = () => {
							const guildsetting = guildsettings.addSubOptions(guild.name);
							guildsetting.addHTMLArea(content);
							let leaving = false;
							guildsetting.addButtonInput("", I18n.leaveGuild(), async () => {
								if (leaving || !confirm(I18n.confirmGuildLeave(isolate(guild.name)))) return;
								leaving = true;
								const res = await apiFetch(this.info.api + "/users/@me/guilds/" + guild.id, {
									method: "DELETE",
									headers: this.headers,
								}).catch(() => undefined);
								if (!res?.ok) {
									leaving = false;
									await showRefusal(res);
									return;
								}
								r.html = document.createElement("div");
								content.remove();
								guildsettings.returnFromSub();
							});
						};
					}
				});
		}
		settings.show();
	}

	/** Each profile save says why when it isn't saved, and resolves to whether it was. */
	async updatepfp(file: Blob) {
		const avatar = await readDataURL(file);
		return saveProfile(this.info.api + "/users/@me", this.headers, {avatar});
	}
	async updatebanner(file: Blob | null) {
		const banner = file && (await readDataURL(file));
		return saveProfile(this.info.api + "/users/@me", this.headers, {banner});
	}
	updateProfile(json: {bio?: string; pronouns?: string; accent_color?: number}) {
		return saveProfile(this.info.api + "/users/@me/profile", this.headers, json);
	}
	static InviteMaker(id: string, container: Form, info: Localuser["info"]) {
		const gen = container.addSubOptions(I18n.UrlGen(), {
			noSubmit: true,
		});
		const params = new URLSearchParams("");
		params.set("instance", info.wellknown);
		params.set("client_id", id);
		params.set("scope", "bot");
		const url = gen.addText("");
		const perms = new Permissions("0");
		for (const perm of Permissions.info()) {
			const permsisions = new PermissionToggle(perm, perms, gen);
			gen.options.push(permsisions);
			gen.generate(permsisions);
		}
		// The container WeakRef stays filled while the Options object lives, so it can't say the
		// generator was closed; its element leaving the document can. A generator made on a page
		// that is already showing counts as shown from its first line, so leaving before the first
		// tick stops it too; only one made off-page keeps ticking until it has been shown once.
		let shown = Boolean(gen.container.deref()?.isConnected);
		const cancel = setInterval(() => {
			const shownIn = gen.container.deref();
			if (shownIn?.isConnected) shown = true;
			if (!shownIn || (shown && !shownIn.isConnected)) {
				clearInterval(cancel);
				return;
			}
			params.set("permissions", perms.allow.toString());
			const encoded = params.toString();
			const urlStr = `${location.origin}/oauth2/authorize?${encoded}`;
			if (urlStr == url.elm.deref()?.textContent) return;
			url.setText(urlStr);
		}, 100);
	}
}
export {Bot};
