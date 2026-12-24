/** Whether a user is what the server leaves of a deleted account. No field says so: the server
 * renames the account to this pair and keeps the name from live ones. A webhook may have the same
 * discriminator, so both have to match. */
export function isDeletedAccount(user: {username?: string; discriminator?: string}): boolean {
	return user.username === "Deleted User" && user.discriminator === "0000";
}
