import {expect, it, vi} from "vitest";

// The app's modules import each other in cycles that evaluate correctly only in the entry's
// order (index.ts imports localuser first).
const {Localuser} = await import("./localuser");

it("a channel update in the guild on screen redraws its sidebar", () => {
	const guild = {id: "g1", updateChannel: vi.fn(), redrawChannelList: vi.fn()};
	const user = Object.assign(Object.create(Localuser.prototype), {
		guildids: new Map([["g1", guild]]),
		channelids: new Map(),
		lookingguild: guild,
	});
	// A moderator moved a channel: the open guild's list must show the new order now.
	user.updateChannel({id: "c1", guild_id: "g1", position: 5} as never);

	expect(guild.updateChannel).toHaveBeenCalled();
	expect(guild.redrawChannelList).toHaveBeenCalled();
});

it("a channel update omitting guild_id routes through channelids to its guild instead of @me", () => {
	const guild = {id: "g1", updateChannel: vi.fn(), redrawChannelList: vi.fn()};
	const dmGuild = {id: "@me", updateChannel: vi.fn(), redrawChannelList: vi.fn()};
	const user = Object.assign(Object.create(Localuser.prototype), {
		guildids: new Map([
			["g1", guild],
			["@me", dmGuild],
		]),
		channelids: new Map([["c1", {guild}]]),
		lookingguild: guild,
	});
	user.updateChannel({id: "c1", type: 0, position: 7} as never);

	expect(guild.updateChannel).toHaveBeenCalled();
	expect(dmGuild.updateChannel).not.toHaveBeenCalled();
	expect(guild.redrawChannelList).toHaveBeenCalled();
});

it("a DM or group DM channel update does not rebuild the @me sidebar (PR #317(1))", () => {
	const dmGuild = {id: "@me", updateChannel: vi.fn(), redrawChannelList: vi.fn()};
	const user = Object.assign(Object.create(Localuser.prototype), {
		guildids: new Map([["@me", dmGuild]]),
		channelids: new Map([["dm1", {guild: dmGuild}]]),
		lookingguild: dmGuild,
	});
	user.updateChannel({id: "dm1", type: 3, name: "Book club"} as never);

	expect(dmGuild.updateChannel).toHaveBeenCalled();
	expect(dmGuild.redrawChannelList).not.toHaveBeenCalled();
});
