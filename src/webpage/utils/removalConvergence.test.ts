import {afterEach, expect, it, vi} from "vitest";

// Design doc D8 (a logout ends the account in every tab): remove() tombstones what it
// deletes and resolves through the re-key ledger in both directions.
// The app's modules import each other in cycles that evaluate correctly only in the entry's
// order (index.ts imports localuser first).
await import("../localuser");
const {Specialuser} = await import("./utils.js");
const {resetSettingOverlayForTests} = await import("./storage/settingOverlay");

/** Normalised instance URLs (idempotent under the app's normalisation) for `host`. */
function urls(host: string) {
	return {
		api: `https://${host}/v9`,
		cdn: `https://${host}/cdn`,
		gateway: `wss://${host}/gateway`,
		wellknown: `https://${host}`,
	};
}

const uid = (email: string, wellknown: string) => email + wellknown;

function seed(users: Record<string, unknown>, rekeys?: Record<string, unknown>) {
	localStorage.setItem(
		"userinfos",
		JSON.stringify({currentuser: null, users, ...(rekeys ? {rekeys} : {})}),
	);
}

const stored = () => JSON.parse(localStorage.getItem("userinfos")!);
const storedUsers = () => stored().users ?? {};
const storedRekeys = () => stored().rekeys ?? {};
const storedRemovals = () => stored().removals ?? {};

const storedUserinfos = localStorage.getItem("userinfos");
afterEach(() => {
	vi.restoreAllMocks();
	if (storedUserinfos !== null) localStorage.setItem("userinfos", storedUserinfos);
	else localStorage.removeItem("userinfos");
	resetSettingOverlayForTests();
});

it("remove() tombstones the key it deletes, in the same write", () => {
	const email = "plain@remove.test";
	const user = new Specialuser({serverurls: urls("plain.remove.test"), email, token: "t1"});
	seed({[user.uid]: {serverurls: urls("plain.remove.test"), email, token: "t1"}});

	user.remove();

	expect(storedUsers()[user.uid]).toBeUndefined();
	expect(storedRemovals()[user.uid]).toMatchObject({at: expect.any(Number)});
});

/** A stale tab still keyed at the old uid, while the account's record moved to the new one. */
function movedAccount(
	label: string,
	opts?: {entryId?: string; toRecord?: Record<string, unknown>},
) {
	const email = `${label}@forward.test`;
	const oldUid = uid(email, `https://old.${label}.test`);
	const newUid = uid(email, `https://new.${label}.test`);
	seed(
		{
			[newUid]: opts?.toRecord ?? {
				serverurls: urls(`new.${label}.test`),
				email,
				token: "mover-token",
				id: "same-id",
				loggedin: true,
			},
		},
		{
			[oldUid]: {
				to: newUid,
				serverurls: urls(`new.${label}.test`),
				id: opts?.entryId ?? "same-id",
				token: null,
				at: 1,
			},
		},
	);
	const stale = new Specialuser({
		serverurls: urls(`old.${label}.test`),
		email,
		token: "stale-token",
		id: "same-id",
	});
	return {email, oldUid, newUid, stale};
}

it("forward: a stale-keyed remover also removes the record its key moved to, tombstoning both", () => {
	const {oldUid, newUid, stale} = movedAccount("fwd");
	vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response(null, {status: 204}));

	stale.remove();

	// Without the forward resolution the record at the moved-to key survives: the logout in
	// this tab would leave the account live in every tab keyed at the new uid.
	expect(storedUsers()[newUid]).toBeUndefined();
	expect(storedRemovals()[oldUid]).toBeDefined();
	expect(storedRemovals()[newUid]).toBeDefined();
	expect(storedRekeys()[oldUid]).toBeUndefined();
});

it("forward: a positive id mismatch at the entry leaves the moved-to record alone", () => {
	const {oldUid, newUid, stale} = movedAccount("fwdmismatch", {entryId: "other-id"});

	stale.remove();

	expect(storedUsers()[newUid]).toMatchObject({id: "same-id"});
	expect(storedRemovals()[newUid]).toBeUndefined();
	expect(storedRemovals()[oldUid]).toBeDefined();
});

it("forward: the moved-to cookie record's session is handed to pendingLogouts", () => {
	const label = "fwdcookie";
	const {newUid, stale} = movedAccount(label, {
		toRecord: {
			serverurls: urls(`new.${label}.test`),
			email: `${label}@forward.test`,
			id: "same-id",
			auth_mode: "cookie",
			loggedin: true,
		},
	});

	stale.remove();

	expect(storedUsers()[newUid]).toBeUndefined();
	// The header remover's own logout never reached the cookie on the moved-to host.
	expect(stored().pendingLogouts).toMatchObject({
		[`new.${label}.test`]: urls(`new.${label}.test`).api,
	});
});

it("forward: a moved-to header record holding another token gets its own logout (TASK-225)", async () => {
	const {stale} = movedAccount("fwdheader");
	const fetchSpy = vi
		.spyOn(globalThis, "fetch")
		.mockResolvedValue(new Response(null, {status: 204}));

	stale.remove();

	await vi.waitFor(() => {
		const call = fetchSpy.mock.calls.find(([input]) =>
			String(input).startsWith(urls("new.fwdheader.test").api + "/auth/logout"),
		);
		if (!call) throw new Error("no logout sent to the moved-to instance");
		const headers = new Headers((call[1] as RequestInit | undefined)?.headers);
		expect(headers.get("Authorization")).toBe("mover-token");
	});
});

it("forward: a moved-to record holding the remover's own token sends no second logout", async () => {
	const label = "fwdsame";
	const {stale} = movedAccount(label, {
		toRecord: {
			serverurls: urls(`new.${label}.test`),
			email: `${label}@forward.test`,
			token: "stale-token",
			id: "same-id",
			loggedin: true,
		},
	});
	const fetchSpy = vi
		.spyOn(globalThis, "fetch")
		.mockResolvedValue(new Response(null, {status: 204}));

	stale.remove();
	await new Promise((r) => setTimeout(r, 50));

	expect(fetchSpy).not.toHaveBeenCalled();
});

it("backward: a remover at the moved-to key tombstones the absent old key", () => {
	const email = "back@backward.test";
	const oldUid = uid(email, "https://old.back.test");
	const mover = new Specialuser({
		serverurls: urls("new.back.test"),
		email,
		token: "mover-token",
		id: "same-id",
	});
	seed(
		{[mover.uid]: {serverurls: urls("new.back.test"), email, token: "mover-token", id: "same-id"}},
		{
			[oldUid]: {
				to: mover.uid,
				serverurls: urls("new.back.test"),
				id: "same-id",
				token: null,
				at: 1,
			},
		},
	);

	mover.remove();

	// Without it, a stale tab at the old key reads users, rekeys and removals all absent there
	// and re-adds the account the mover just logged out.
	expect(storedRemovals()[oldUid]).toBeDefined();
	expect(storedRemovals()[mover.uid]).toBeDefined();
});

it("backward: an occupied old key is a live landing, never tombstoned (review r2 #3)", () => {
	const email = "occ@backward.test";
	const oldUid = uid(email, "https://old.occ.test");
	const mover = new Specialuser({
		serverurls: urls("new.occ.test"),
		email,
		token: "mover-token",
		id: "same-id",
	});
	seed(
		{
			[mover.uid]: {serverurls: urls("new.occ.test"), email, token: "mover-token", id: "same-id"},
			[oldUid]: {serverurls: urls("old.occ.test"), email, token: "fresh-token", id: "same-id"},
		},
		{
			[oldUid]: {
				to: mover.uid,
				serverurls: urls("new.occ.test"),
				id: "same-id",
				token: null,
				at: 1,
			},
		},
	);

	mover.remove();

	expect(storedUsers()[oldUid]).toMatchObject({token: "fresh-token"});
	expect(storedRemovals()[oldUid]).toBeUndefined();
});

it("backward: an entry proving another account (id mismatch) tombstones nothing at its old key", () => {
	const email = "mis@backward.test";
	const oldUid = uid(email, "https://old.mis.test");
	const mover = new Specialuser({
		serverurls: urls("new.mis.test"),
		email,
		token: "mover-token",
		id: "same-id",
	});
	seed(
		{[mover.uid]: {serverurls: urls("new.mis.test"), email, token: "mover-token", id: "same-id"}},
		{
			[oldUid]: {
				to: mover.uid,
				serverurls: urls("new.mis.test"),
				id: "other-id",
				token: null,
				at: 1,
			},
		},
	);

	mover.remove();

	expect(storedRemovals()[oldUid]).toBeUndefined();
});
