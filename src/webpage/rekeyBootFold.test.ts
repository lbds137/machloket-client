import {expect, it, vi} from "vitest";

// Seeded BEFORE the entry import: the boot fold then runs inside `static users =
// getBulkUsers()` (localuser.ts), the exact production boot order.
const oldUid = "boot@example.testhttps://old.boot.test";
const newUid = "boot@example.testhttps://new.boot.test";
function urls(host: string) {
	return {
		api: `https://${host}/v9`,
		cdn: `https://${host}/cdn`,
		gateway: `wss://${host}/gateway`,
		wellknown: `https://${host}`,
	};
}
localStorage.setItem(
	"userinfos",
	JSON.stringify({
		currentuser: oldUid,
		users: {
			[oldUid]: {
				serverurls: urls("old.boot.test"),
				email: "boot@example.test",
				token: "t1",
				id: "boot-1",
				loggedin: true,
			},
		},
		rekeys: {
			[oldUid]: {to: newUid, serverurls: urls("new.boot.test"), id: "boot-1", token: null, at: 1},
		},
	}),
);
const errors = vi.spyOn(console, "error").mockImplementation(() => {});
await import("./localuser");
// Captured right after the import and asserted INSIDE the test body: the spy's call
// record is empty by test-body time, so asserting on the spy itself can never fail —
// the pin passed 3/3 on a broken registration with that shape.
const bootErrors = errors.mock.calls.map((c) => c.map(String));

it("a boot fold folds cleanly — no follower error fires", () => {
	const users = JSON.parse(localStorage.getItem("userinfos")!).users;
	// The fold itself landed.
	expect(Object.keys(users)).toEqual([newUid]);
	// The snapshot-rekey registration sits after the Localuser class body, so the boot
	// fold has no snapshot hook to fire. The previous shape registered it before the
	// class: every boot fold died inside the closure with a contained
	// "ReferenceError: Cannot access 'Localuser' before initialization".
	expect(bootErrors).toEqual([]);
});
