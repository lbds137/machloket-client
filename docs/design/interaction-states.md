# Interaction-State UX Standard

Machloket uses one consistent interaction-state vocabulary across every control in `src/webpage/public/style.css` and `src/webpage/themes.css`. The standard is mechanically enforced on every test and CI run by `src/webpage/interactionStates.test.ts`.

## Design Tokens (`src/webpage/themes.css`)

Defined on `body` (inherited by every theme and overridden under `prefers-reduced-motion: reduce`):

| Token                       | Default                                                                                   | Reduced motion | Role                                                                           |
| --------------------------- | ----------------------------------------------------------------------------------------- | -------------- | ------------------------------------------------------------------------------ |
| `--interactive-hover-bg`    | `color-mix(in srgb, var(--primary-text) 10%, transparent)` (`Dark-Accent`: `30% --black`) | same           | Subtle hover pill backdrop on neutral surfaces (icon buttons, inline controls) |
| `--interactive-active-bg`   | `color-mix(in srgb, var(--primary-text) 18%, transparent)` (`Dark-Accent`: `48% --black`) | same           | Pressed/active backdrop (and non-motion press cue under reduced motion)        |
| `--interactive-press-scale` | `0.95`                                                                                    | `1`            | Tactile press scale for `:active:enabled` buttons, icon buttons, and chips     |
| `--disabled-opacity`        | `0.45`                                                                                    | same           | Uniform disabled visual attenuation                                            |
| `--focus-ring-width`        | `2px`                                                                                     | same           | Focus ring thickness (paired with `var(--focus)`)                              |
| `--text-input-edge`         | `color-mix(in srgb, var(--primary-text) 78%, transparent)`                                | same           | Resting edge of every text field, at 3:1 or more on every theme (WCAG 1.4.11)  |

Theme-specific surface hover tokens (`--primary-hover`, `--secondary-hover`, `--button-hover`, `--channel-hover`, `--sidebar-hover`, `--dock-hover`, `--settings-panel-hover`, `--spoiler-hover`, `--mention`) remain the surface hover palette for their respective panes. Hardcoded literal colours (`#hex`, `rgb()`, `rgba()`, named colours) are forbidden in interaction-state rules; the sole documented exception is the dual `#000000` + `#ffffff` high-contrast focus ring and dark scrim over arbitrary user media/banner frames (`.gifPauseBtn`, resting `.friendProf` overlay scrim, `.messageimgdiv` focus halo, `img.animatedGif`).

## Control Classes

### 1. Icon Buttons

Examples: composer buttons (`.composerIconBtn`: `#upload`, `#gifTB`, `#stickerTB`, `#emojiTB`, `#mobileSend`), message action buttons (`.messageButtons button`, `.controls button`), header icons (`.headerIconBtn`), dock actions (`#user-actions > *`), `.gifPauseBtn`, `.inboxMark`, `.inboxMarkAll`, `.addchannel`, `.exitsettings`, `.emojiGridDel`, `.emojiToneDefault`, `.emojiToneSwatch`, `.removerole`, `.rolesbox .addrole`, `.searchRailButton`, `.permBtn`, `.roleDeleteBtn`, `.svg-history`, `.friendlyButton`.

- **Markup & Target Size:** Native `<button type="button">` with an accessible name (`aria-label`) and hit target `>= 24px × 24px` (composer buttons use `28px × 28px` wrapping a `20px × 20px` `.svgicon`; `#mobileSend` is a `25px` round picture that fills its button, so its focus ring sits `1px` outside it). Legacy `<span>` icon triggers that predate this standard (e.g. `.cancelReply` at `16px`, role-settings `.addrole` at `10px`) carry `:focus-visible` parity today and are tracked follow-ups for semantic `<button>` + `>= 24px` hit-area upgrades.
- **Hover:** Surface pill tint (`--interactive-hover-bg`, `--dock-hover`, `--secondary-hover`, `--button-hover`, or semantic `color-mix(in srgb, var(--red) 30%, transparent)` for destructive icon buttons) plus foreground luminance lift (`--primary-text-prominent` or `--secondary-text`) where the icon starts muted. No per-icon quirky transforms (`rotate`, `translateY`, shrink `scale(0.8)`, pop `scale(1.2)`) and no colour-only shifts (e.g. gold `#ffd700`) or dimming (`opacity: 0.7`).
- **Active:** `transform: scale(var(--interactive-press-scale))` (neutralised to `1` under `prefers-reduced-motion: reduce`) and `--interactive-active-bg` where neutral.
- **Focus-visible:** `outline: var(--focus-ring-width) solid var(--focus)` (with `outline-offset: -2px` inside overflow-clipped containers) plus the same hover surface/foreground feedback.
- **Disabled:** `opacity: var(--disabled-opacity)`, hover/active suppressed (`button:disabled` also sets `pointer-events: none`, so clicks and hover are blocked; `cursor: not-allowed` shows on disabled controls that keep pointer events such as `[aria-disabled="true"]`).

### 2. Text & Filled Buttons

Examples: `button`, `input::file-selector-button`, `.interButton`, `.joinb`, `.emojiJoin`, `.leave`, `.acceptinvbutton`, `.contextbutton`, `.profileActionButton`, `.oauthApproveButton`, `.oauthDenyButton`, `.oauthDeauthorizeButton`, `.oauthSwitchAccount`, `.heroCta`, `#openClient`, `.copycontainer`, `.settingsFeedback`, `.cardLink`, `.interactionModalSubmit`, `.selectSheetApply`.

- **Hover:** Surface hover token (`--button-hover`, `--secondary-hover`, `--primary-hover`) or `color-mix(...)` over semantic tokens (`--green`, `--red`, `--blue`, `--interColor`, `--accent-color`). A button filled with a colour keeps that colour on hover, in another shade. No layout-shifting `border: none` or `padding` jumps.
- **Active:** `transform: scale(var(--interactive-press-scale))` on `:active:enabled` (low-specificity `:where(...)` default; full-width row/tab buttons like `.channelbutton`, `.contextbutton`, `.switchtable`, `.oauthAccountOption`, `.logoutButton`, and `.inboxTab` are exempt).
- **Focus-visible:** `outline: var(--focus-ring-width) solid var(--focus)` plus the same hover background/border shift.
- **Disabled:** `opacity: var(--disabled-opacity)`, no hover/active state (`pointer-events: none` blocks clicks on `button:disabled`).

#### Text fields

Examples: text, password, search, date and number inputs, `textarea`, `.settingsCard select`, `.settingsSearch`, `.interactionModalInput`, `.searchGifBar`, `.emojiNameInput`, `.searchBox`, `.editMessage`, `.fancySelect` (the edge is on the box around its input). The message composer (`#typebox`) has no edge yet.

- **Resting:** `border: 1px solid var(--text-input-edge)`, so an empty field shows without relying on its fill.
- **Focus:** the edge takes `var(--focus)` and an inset 1px `box-shadow` thickens it, so focus is not told by colour alone and no clipping box cuts it off. It replaces the outline.
- `darkThemeContrast.test.ts` checks both on every theme.

### 3. List Rows, Navigation Items & Selectable Options

Examples: `.channelbutton`, `.liststyle`, `.voiceuser`, `.SettingsButton`, `.activeSetting`, `.inboxItem`, `.inboxTab`, `.switchtable`, `.accountSwitcher .logoutButton`, `.oauthAccountOption`, `.searchOptions span`, `.searchPanel .commandRow`, `.fancyOptions > > div`, `.memberList .liststyle`, `#userinfo`, `.messagediv`, `.commentrow`, `.topMessage`.

- **Hover:** Row surface tint (`--channel-hover`, `--sidebar-hover`, `--primary-hover`, `--secondary-hover`, `--dock-hover`, `--settings-panel-hover`) and foreground lift (`--primary-text-prominent`) where resting text is soft. Never scale full-width rows on hover (stacking-context overlap) and never mutate padding on hover.
- **Active:** Compact nav pills (`.SettingsButton`, `.memberListStyle`) may apply `transform: scale(var(--interactive-press-scale))` on `:active:enabled`.
- **Focus-visible & Container Parity:** Focusable rows pair `:hover` with `:focus-visible` (`outline: var(--focus-ring-width) solid var(--focus); outline-offset: -2px;`). Containers that reveal controls or timestamps on hover (`.voiceUsers > :hover .leave`, `.emojiOption:hover .emojiGridDel`, `.emojiSelect:hover .emojiToneBadge`, `.messagediv:not(.topMessage):hover::after`) MUST pair `:hover` with `:has(:focus-visible)` so keyboard users get the same disclosure without leaving rows stuck highlighted after a mouse click on buttons. Because browsers always match `:focus-visible` on editable controls (`input`, `textarea`, `[contenteditable]`), a row or card stays highlighted while an editable descendant inside it is actively focused (e.g. inline message editing in `.messagediv` or renaming an emoji in `.emojiOption`); this is intentional so the actively edited row remains visually distinct until focus leaves.

### 4. Cards, Grid Tiles, Chips & Interactive Media

Examples: `.discovery-guild`, `.emojiOption`, `.emojiGridName`, `.settingsGridBtn`, `.inviteCard`, `.connection-container div`, `.servericon`, `#sentdms .pfp`, `.reaction`, `.emojiSelect`, `.fSpoil`, `.spoiler`, `.messageimg`, `.messageimgdiv`, `.gifBox`, `.mentionMD`.

- **Hover:** Surface tint and/or token border highlight. Server icons keep Discord's `border-radius: 30%` pill morph; compact chips (`.reaction`, `.emojiSelect`) may scale subtly on hover when motion is allowed, neutralised under `prefers-reduced-motion: reduce`.
- **Active:** `transform: scale(var(--interactive-press-scale))` on clickable media/chips (`.reaction`, `.messageimg`).
- **Focus-visible & Container Parity:** Every `:hover` rule pairs with `:focus-visible` (for focusable tiles/chips/media) or `:has(:focus-visible)` (for hover-revealed overlays like `.svg-gifstar` inside `.messageimgdiv` / `.gifBox`). Arbitrary-media focus rings use the dual `#000000` + `#ffffff` inset/outline halo pinned in `darkThemeContrast.test.ts`.

### 5. Inline Links & Text Clickables

Examples: `a`, `.clickable`, `#homeFooter a`, `#VoiceGuild`, `.pinText`, `.username`, `.channeleffects`.

- **Hover & Focus-visible:** `text-decoration: underline` (or `.username`'s gradient underline bar) so interactive state never relies on colour alone, paired with `outline: var(--focus-ring-width) solid var(--focus)` on `:focus-visible`.

### 6. Non-Control Chrome Pseudo-Elements

Only browser scrollbar pseudo-elements (`::-webkit-scrollbar-track:hover`, `::-webkit-scrollbar-thumb:hover`) are exempt from keyboard-focus parity because scrollbars cannot receive DOM focus. Every other `:hover` rule in `style.css` — including `#sidebarResize` and `.servernoti` unread pills — must have `:focus-visible` or `:has(:focus-visible)` parity.

## Reduced Motion

`@media (prefers-reduced-motion: reduce)` sets `--interactive-press-scale: 1` in `src/webpage/themes.css` (after the `body` token block so it wins stylesheet load order) and disables hover transforms on `.reaction` and `.emojiSelect` at the end of `src/webpage/public/style.css` (after their hover rules so it wins the cascade), leaving surface tint, border, and underline cues without motion. Short 150 ms colour-only fades (`transition: background 0.15s ease` on icon colour lifts) carry no spatial movement or scaling and are intentionally retained under `prefers-reduced-motion: reduce` (WCAG 2.3.3), while press scales, hover transforms, and `--field-transition` are neutralised.

## Scope & Generalization Note

This document and `src/webpage/interactionStates.test.ts` stay repo-local to Machloket because they encode Machloket's CSS custom properties (`themes.css`), Vite `?inline` + Vitest browser CSSOM harness, and DOM selectors (`app.html`). The underlying accessibility principles (no colour-only state signal, keyboard parity for hover disclosures, WCAG AA in light and dark themes, `>= 24px` target floor) already live in the shared `seyag:accessibility` skill; the general pattern of a CSSOM/stylesheet probe enforcing `:hover` → `:focus-visible`/`:has(:focus-visible)` parity and token-only interaction states is reusable across web repos.
