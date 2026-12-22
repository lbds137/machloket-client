import type {Role} from "./role.js";
import type {User} from "./user.js";
import {I18n} from "./i18n.js";
import {isolate} from "./utils/bidi.js";

/** Who a channel permission overwrite is for, when the client has nobody to show for it: a deleted
 * role, a user that couldn't be loaded, or an entry whose type says neither. It keeps the overwrite's id, so the entry can be removed. */
export class MissingTarget {
	constructor(
		readonly id: string,
		readonly kind: "role" | "member" | "unknown",
	) {}
	get name(): string {
		const unknown = {
			role: I18n.guild.unknownRole,
			member: I18n.userping.unknown,
			unknown: I18n.role.unknownTarget,
		}[this.kind]();
		return I18n.role.nameWithId(unknown, isolate(this.id));
	}
}
export type OverwriteTarget = Role | User | MissingTarget;
