import {DESKTOP, expect, logIn, newAccount, type RealAccount, rest, test} from "./fixtures";

test.use(DESKTOP);

// Which chats the server lists, and what it sends when one is opened again, are its own to decide.
test("a chat with a deleted account and one with yourself open again from the closed list", async ({
	page,
}) => {
	const me = await newAccount("closer");
	const gone = await newAccount("gone");
	/** Starts my chat with `who`, says something there and closes it. */
	const closedChatWith = async (who: RealAccount) => {
		const {id} = await rest<{id: string}>(me.token, "POST", "/users/@me/channels", {
			recipients: [who.id],
		});
		await rest(me.token, "POST", `/channels/${id}/messages`, {content: "hello there"});
		await rest(me.token, "DELETE", `/channels/${id}`);
	};
	await closedChatWith(me);
	await closedChatWith(gone);
	await rest(gone.token, "POST", "/users/@me/delete", {password: gone.password});

	await logIn(page, me);
	const entry = page.getByRole("button", {name: "Closed chats"});
	const rows = page.getByRole("dialog", {name: "Closed chats"}).getByRole("listitem");
	await entry.click();
	await expect(rows).toHaveText([/Deleted User/, new RegExp(me.username)]);

	await rows.first().getByRole("button").click();
	await expect(page.locator("#channelname")).toHaveText("Deleted User");
	await expect(page.locator(".messagediv", {hasText: "hello there"})).toBeVisible();
	await expect(page.locator("#composerClosedReason")).toBeVisible();

	await entry.click();
	await expect(rows).toHaveText([new RegExp(me.username)]);
	await rows.first().getByRole("button").click();
	await expect(page.locator("#channelname")).toHaveText(me.username);
	await expect(page.locator("#typebox")).toBeVisible();

	await entry.click();
	await expect(page.getByText("You have no closed chats.")).toBeVisible();
});
