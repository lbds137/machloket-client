import {Channel} from "./channel";
import {Emoji} from "./emoji";
import {tagjson} from "./jsontypes";
import {SnowFlake} from "./snowflake";

export class Tag extends SnowFlake {
	name: string;
	moderated: boolean;
	emoji_id?: string;
	emoji_name?: string;
	owner: Channel;
	constructor(json: tagjson, owner: Channel) {
		super(json.id);
		this.name = json.name;
		this.moderated = json.moderated;
		this.update(json);
		this.owner = owner;
	}
	update(json: tagjson) {
		this.name = json.name;
		this.moderated = json.moderated;
		this.emoji_id = json.emoji_id;
		this.emoji_name = json.emoji_name;
	}
	/** Everything the server says of this tag: two alike are drawn and offered alike. */
	get key() {
		const {id, name, moderated, emoji_id, emoji_name} = this;
		return JSON.stringify([id, name, !!moderated, emoji_id ?? null, emoji_name ?? null]);
	}
	/** A list of tags' `key`: two alike are drawn alike, order included. */
	static listKey(tags: Tag[]) {
		return tags.map(({key}) => key).join();
	}
	/** The tag as a label; one to press is `makeButton`. */
	makeHTML() {
		const tagDiv = document.createElement("div");
		tagDiv.classList.add("forumTag");
		this.fill(tagDiv);
		return tagDiv;
	}
	makeButton(onclick: () => void) {
		const button = document.createElement("button");
		button.type = "button";
		button.classList.add("forumTag");
		button.onclick = onclick;
		this.fill(button);
		return button;
	}
	/** Shows a tag's button as picked or not. */
	static markPicked(button: HTMLButtonElement, picked: boolean) {
		button.classList.toggle("selected", picked);
		button.setAttribute("aria-pressed", String(picked));
	}
	/** Puts the tag's emoji and name in `elm`, in place of what it held. */
	fill(elm: HTMLElement) {
		elm.replaceChildren();
		if (this.emoji_id) {
			// Tag JSON carries no animated flag; the guild's own emoji list does, so a guild
			// emoji animates and an unknown id falls back to static (all the client can do).
			const animated = this.owner.guild.emojis.find((e) => e.id === this.emoji_id)?.animated;
			elm.append(
				new Emoji(
					{id: this.emoji_id, name: this.emoji_name ?? "", animated},
					this.owner.guild,
				).getHTML(false, false),
			);
		} else if (this.emoji_name) {
			elm.append(this.emoji_name);
		}

		const name = document.createElement("span");
		name.textContent = this.name;
		elm.append(name);
	}
}
