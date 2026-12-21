import {expect} from "@playwright/test";
import {
	DESKTOP,
	MOCK_INSTANCE_ORIGIN,
	MOCK_OAUTH2_CLIENT_ID,
	MOCK_OAUTH2_REDIRECT_URI,
	openMockChannel,
	authedTest as test,
} from "./fixtures";

// B8 / C6: when an instance turns off launch-disabled features via /policies/instance/config,
// the app hides their entry points across the shell, user settings, guild settings, create-server
// dialog, and standalone /template & /oauth2/authorize code-flow pages, while keeping bot-install
// OAuth2 visible.
test.use({
	...DESKTOP,
	mockInstanceOptions: {
		extraEveryonePermissions: ["MANAGE_GUILD", "MANAGE_CHANNELS"],
		policiesConfig: {
			voice_enabled: false,
			voice_screenShare_enabled: false,
			guild_widget_enabled: false,
			guild_discovery_enabled: false,
			templates_enabled: false,
			oauth2_enabled: false,
			guild_vanityUrl_enabled: false,
			user_avatarDecorations_enabled: false,
			security_statsWorldReadable: false,
		},
	},
});

test("hides disabled feature surfaces across shell, settings, and create-server dialog", async ({
	page,
	mockInstance,
}) => {
	void mockInstance;
	let configLoaded = false;
	page.on("response", (res) => {
		if (
			res.url().endsWith("/policies/instance/config") &&
			res.frame().url().includes("/channels")
		) {
			configLoaded = true;
		}
	});

	await openMockChannel(page);
	await expect.poll(() => configLoaded).toBe(true);

	// Shell: mic toggle hidden, server-rail Explore button removed.
	await expect(page.locator("#mic")).toBeHidden();
	await expect(page.locator("#servers .svg-explore")).toHaveCount(0);

	// Create server dialog: Create server from template omitted.
	await page.locator("#servers .svg-plus").click();
	await expect(page.getByRole("button", {name: "Create server from scratch"})).toBeVisible();
	await expect(page.getByRole("button", {name: "Create server from template"})).toHaveCount(0);
	await page.keyboard.press("Escape");

	// User settings: Voice & video, Authorized Apps, avatar decorations, and Instance stats hidden.
	await page.locator("#settings").click();
	await expect(page.locator(".SettingsButton", {hasText: "Appearance"})).toBeVisible();
	await expect(page.locator(".SettingsButton", {hasText: "Voice & video"})).toHaveCount(0);
	await expect(page.locator(".SettingsButton", {hasText: "Authorized Apps"})).toHaveCount(0);

	await page.locator(".SettingsButton", {hasText: "Accessibility"}).click();
	await expect(page.getByText("Enable avatar decorations:")).toHaveCount(0);

	await page.locator(".SettingsButton.cardLink", {hasText: "Instance info"}).click();
	await expect(page.getByText("Mock Instance")).toBeVisible();
	await expect(page.getByRole("button", {name: "Instance information"})).toHaveCount(0);
	await page.keyboard.press("Escape");

	// Guild settings: Widget and Templates tabs omitted; Overview hides Discovery splash and Discovery option.
	await page.locator("#servers .servernoti.serveropen img.servericon").click({button: "right"});
	await page.locator(".contextmenu").getByRole("button", {name: "Settings", exact: true}).click();
	await expect(page.locator(".SettingsButton", {hasText: "Overview"})).toBeVisible();
	await expect(page.locator(".SettingsButton", {hasText: "Server widget"})).toHaveCount(0);
	await expect(page.locator(".SettingsButton", {hasText: "Templates"})).toHaveCount(0);
	await expect(page.getByText("Discovery splash:")).toHaveCount(0);
	await expect(page.locator("option", {hasText: "Discovery"})).toHaveCount(0);
	await page.keyboard.press("Escape");

	// Create channel dialog: Voice channel type omitted when voice_enabled is false.
	await expect(page.locator(".contextmenu")).toHaveCount(0);
	await page.locator("#servers .servernoti.serveropen img.servericon").click({button: "right"});
	await page
		.locator(".contextmenu")
		.getByRole("button", {name: "Create channel", exact: true})
		.click();
	await expect(page.getByRole("radio", {name: "Text"})).toBeVisible();
	await expect(page.getByRole("radio", {name: "Voice"})).toHaveCount(0);
});

test("blocks standalone /template/:code and /oauth2/authorize code flow when disabled", async ({
	page,
	mockInstance,
}) => {
	void mockInstance;
	await page.goto(`/template/abc123?instance=${encodeURIComponent(MOCK_INSTANCE_ORIGIN)}`);
	await expect(page.locator("#templatedescription")).toHaveText(
		"Server templates are disabled on this instance.",
	);
	await expect(page.locator("#usetemplate")).toBeHidden();

	const codeUrl =
		`/oauth2/authorize?response_type=code&client_id=${MOCK_OAUTH2_CLIENT_ID}` +
		`&redirect_uri=${encodeURIComponent(MOCK_OAUTH2_REDIRECT_URI)}` +
		`&scope=identify&instance=${encodeURIComponent(MOCK_INSTANCE_ORIGIN)}`;
	await page.goto(codeUrl);
	await expect(page.locator("#invitedescription")).toHaveText(
		"Third-party app sign-in is disabled on this instance.",
	);
	await expect(page.locator("#AcceptInvite")).toBeHidden();
});
