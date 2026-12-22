import {File as Attachment} from "../file.js";
import {I18n} from "../i18n.js";

/** Splits picked files by the instance's size limit: the ones it would take, and why the rest were
 * left out (null when none were). An unknown limit lets everything through: the server decides. */
export function splitBySize<T extends {name: string; size: number}>(
	files: readonly T[],
	limit: number | undefined,
): {fits: T[]; refused: string | null} {
	// A file exactly at the limit is one the server takes.
	const tooBig = files.filter((file) => limit !== undefined && file.size > limit);
	if (limit === undefined || !tooBig.length) return {fits: [...files], refused: null};
	const names = new Intl.ListFormat(I18n.locale).format(tooBig.map((file) => file.name));
	return {
		fits: files.filter((file) => file.size <= limit),
		refused: I18n.channel.filesTooBig(names, Attachment.filesizehuman(limit)),
	};
}
