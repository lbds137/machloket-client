import {Dialog} from "../settings.js";
import {type RefusalContext, refusalText} from "./refusalText.js";

export {formErrors, refusalText} from "./refusalText.js";

/** Tells the user a request was refused, or never answered (see refusalText). */
export async function showRefusal(res: Response | undefined, opts?: RefusalContext) {
	new Dialog(await refusalText(res, opts)).show();
}
