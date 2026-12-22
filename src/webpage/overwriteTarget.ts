import type {Role} from "./role.js";
import type {User} from "./user.js";
import {I18n} from "./i18n.js";

/** Who a channel permission overwrite is for, when the client has nobody to show for it: a deleted
 * role, or a user that couldn't be loaded. It keeps the overwrite's id, so the entry can be removed. */
export class MissingTarget {
	constructor(
		readonly id: string,
		readonly kind: "role" | "member",
	) {}
	get name(): string {
		const unknown = this.kind === "role" ? I18n.guild.unknownRole() : I18n.userping.unknown();
		return `${unknown} (${this.id})`;
	}
}
export type OverwriteTarget = Role | User | MissingTarget;
