import {expect, it, vi} from "vitest";
import {dragAt} from "./test/dragEvents";

// The app's modules import each other in cycles that evaluate correctly only in the entry's
// order (index.ts imports localuser first).
await import("./localuser");
const {Role, RoleList} = await import("./role");

function role(name: string) {
	return Object.assign(Object.create(Role.prototype), {id: name, name}) as InstanceType<
		typeof Role
	>;
}

/** A role list's rows, 40px tall, each with its name 10px below the row's top. */
function roleRows() {
	const roles = ["first", "middle", "last"].map(role);
	const guild = {roles: [...roles], recalcRoles: vi.fn()};
	const list = Object.assign(Object.create(RoleList.prototype), {
		guild,
		buttonRoleMap: new WeakMap(),
	}) as InstanceType<typeof RoleList>;
	const rows = roles.map((role) => {
		const row = document.createElement("button");
		row.style.cssText = "display: block; box-sizing: border-box; height: 40px; padding: 10px";
		const name = document.createElement("span");
		name.style.cssText = "display: block; height: 20px";
		name.textContent = role.name;
		row.append(name);
		list.buttonDragEvents(row, role);
		return row;
	});
	document.body.replaceChildren(...rows);
	return {guild, rows};
}

it.each([
	["last", "upper", 15, "dragTopView", ["first", "last", "middle"]],
	["first", "lower", 25, "dragBottomView", ["middle", "first", "last"]],
])("the %s role dropped on the %s half of a name lands on that side", (from, _, y, line, order) => {
	const {guild, rows} = roleRows();
	const middle = rows[1];
	const name = middle.querySelector("span")!;

	rows.find((row) => row.textContent === from)!.dispatchEvent(new Event("dragstart"));
	dragAt("dragover", middle, y, name);
	expect(middle.classList.contains(line), "the line shows where it will go").toBe(true);

	dragAt("drop", middle, y, name);
	expect(guild.roles.map((role) => role.name)).toEqual(order);
});
