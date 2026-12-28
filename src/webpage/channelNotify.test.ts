import {afterEach, expect, it, vi} from "vitest";
import {drain} from "./test/setup";

// The app's modules import each other in cycles that evaluate correctly only in the entry's
// order (index.ts imports localuser first).
await import("./localuser");
const {Channel} = await import("./channel");
const {NotificationSoundManager} = await import("./utils/notificationSound");

afterEach(() => vi.restoreAllMocks());

it("a message that asks for notification permission, refused or dismissed, sounds once", async () => {
	const sounds = vi
		.spyOn(NotificationSoundManager, "playFromPreferences")
		.mockResolvedValue(undefined);
	vi.spyOn(Notification, "permission", "get").mockReturnValue("default");
	const asked = vi.spyOn(Notification, "requestPermission").mockResolvedValue("default");
	const channel = Object.assign(Object.create(Channel.prototype), {
		id: "200",
		owner: {muted: false, message_notifications: 0, localuser: {status: "online"}},
		mute_config: null,
		message_notifications: 0,
	}) as InstanceType<typeof Channel>;

	channel.notify({author: {relationshipType: 0}} as never);
	await vi.waitFor(() => expect(asked).toHaveBeenCalled());
	await drain();

	expect(sounds).toHaveBeenCalledTimes(1);
});

it("a message whose permission prompt is granted shows its notification, with one sound", async () => {
	const {NotificationHandler} = await import("./notificationHandler");
	const sounds = vi
		.spyOn(NotificationSoundManager, "playFromPreferences")
		.mockResolvedValue(undefined);
	vi.spyOn(Notification, "permission", "get").mockReturnValue("default");
	vi.spyOn(Notification, "requestPermission").mockResolvedValue("granted");
	const shown = vi
		.spyOn(NotificationHandler, "sendMessageNotification")
		.mockResolvedValue(undefined);
	const channel = Object.assign(Object.create(Channel.prototype), {
		id: "200",
		owner: {muted: false, message_notifications: 0, localuser: {status: "online"}},
		mute_config: null,
		message_notifications: 0,
	}) as InstanceType<typeof Channel>;
	const message = {author: {relationshipType: 0}};

	channel.notify(message as never);
	await vi.waitFor(() => expect(shown).toHaveBeenCalledExactlyOnceWith(message));
	await drain();

	expect(sounds).toHaveBeenCalledTimes(1);
});

it("a burst while permission is unset asks the browser once", async () => {
	const {NotificationHandler} = await import("./notificationHandler");
	vi.spyOn(Notification, "permission", "get").mockReturnValue("default");
	const asked = vi.spyOn(Notification, "requestPermission").mockResolvedValue("granted");
	const shown = vi
		.spyOn(NotificationHandler, "sendMessageNotification")
		.mockResolvedValue(undefined);
	const channel = Object.assign(Object.create(Channel.prototype), {
		id: "200",
		owner: {muted: false, message_notifications: 0, localuser: {status: "online"}},
		mute_config: null,
		message_notifications: 0,
	}) as InstanceType<typeof Channel>;

	channel.notify({author: {relationshipType: 0}} as never);
	channel.notify({author: {relationshipType: 0}} as never);
	await vi.waitFor(() => expect(shown).toHaveBeenCalledTimes(2));
	await drain();

	expect(asked).toHaveBeenCalledTimes(1);
});

it("a channel muted while the permission prompt is open stays silent on grant", async () => {
	const {NotificationHandler} = await import("./notificationHandler");
	vi.spyOn(Notification, "permission", "get").mockReturnValue("default");
	let release!: (permission: NotificationPermission) => void;
	const asked = vi
		.spyOn(Notification, "requestPermission")
		.mockImplementation(() => new Promise<NotificationPermission>((res) => (release = res)));
	const shown = vi
		.spyOn(NotificationHandler, "sendMessageNotification")
		.mockResolvedValue(undefined);
	const channel = Object.assign(Object.create(Channel.prototype), {
		id: "200",
		owner: {muted: false, message_notifications: 0, localuser: {status: "online"}},
		mute_config: null,
		message_notifications: 0,
	}) as InstanceType<typeof Channel>;

	channel.notify({author: {relationshipType: 0}} as never);
	// The prompt is up; the channel is muted before it is answered.
	channel.mute_config = {end_time: Date.now() + 60_000, selected_time_window: 0};
	release("granted");
	await drain();

	expect(asked).toHaveBeenCalledTimes(1);
	expect(shown).not.toHaveBeenCalled();
});
