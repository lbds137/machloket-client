# Accent Colours: Primary & Secondary Roles (`TASK-406`)

Machloket uses two user-customizable accent colours—**Primary** (violet `#8B6CF6` by default) and **Secondary** (gold `#F5A623` by default)—matching the two paths of the split-mem mark.

## 1. Defaults & Migration

| Preference field       | CSS custom property  | Default            | Legacy value        |
| ---------------------- | -------------------- | ------------------ | ------------------- |
| `accentColor`          | `--accent-color`     | `#8B6CF6` (violet) | `#5865F2` (blurple) |
| `secondaryAccentColor` | `--accent-secondary` | `#F5A623` (gold)   | _(none)_            |

- Stored in `localStorage["userPreferences"]` with `version: 2`.
- Both fields accept 6-digit hex strings (`/^#[0-9a-f]{6}$/i`, trimmed). Invalid values fall back to their defaults without breaking sibling fields.
- **Pre-v2 migration (`version < 2` or missing `version`):**
  - Because `updatePreferences` previously wrote the default `accentColor: "#5865F2"` onto disk whenever _any_ preference changed, a pre-v2 store holding `#5865F2` (case-insensitive) cannot be distinguished from an untouched default and upgrades on read to `#8B6CF6`.
  - Any custom pre-v2 `accentColor` (anything other than `#5865F2`) is preserved as the user's primary accent.
  - `secondaryAccentColor` defaults to `#F5A623`.
  - Reads and writes treat the migrated store as `version: 2`.
- **v2+ stores:** An explicit choice of `#5865F2` saved with `version: 2` stays `#5865F2`.

## 2. Primary Role (`--accent-color`)

- **Primary action buttons** (`--primary-button-bg` / `--primary-button-text`, with a `1px solid var(--focus)` border so black/near-black primary picks stay >= 3:1 visible against dark cards):
  - Bot `Primary` interaction buttons (`.buttonPrimary`).
  - Email verification screen primary action (`.verifyEmailActions button.primary`).
  - BetMidrash, BetMidrash Light, and BetMidrash AMOLED sign-in / registration submit button (`.dialogModal:has(.authBrand) .FormSettings > button`).
- **Keyboard focus & toggles** (`--focus`):
  - Focus outlines (`:focus-visible`) and focused text-field / select borders.
  - Active permission switch track (`.permSwitch.active`).
  - Native controls (`input[type="checkbox"]`, `input[type="radio"]`, `input[type="range"]`, `progress`, `.Mplayer` seek bar, `.selectSheetMarker` including selected radio circle).
- **Active chips, highlights & jump flash**:
  - `.bot` badge and `.gifProviderTabs button.active` (`--accent-label-bg`).
  - `@mention` inline chips (`.mentionMD`, via `--mention`).
  - Reply-target message row highlight (`.replying`: border `--focus`, 10% tint `--reply-highlight`).
  - Jump-to-message flash (`--message-jump-bg`).
- **Utility icons & hover borders**:
  - Nav-rail utility icons (`.home .svg-plus`, `.home .svg-explore` via `--icon`).
  - Settings interactive card hover/focus borders (`.emojiOption`, `.settingsGridBtn`, `.inviteCard`).
  - BetMidrash & BetMidrash Light sign-in geometric lattice backdrop tint.
- **In-app logo primary stroke**:
  - `.brandLogoStroke` path fill (`--brand-primary`, `--brand-primary-nav`, `--brand-primary-splash`).

## 3. Secondary Role (`--accent-secondary`)

- **In-app logo secondary curve**:
  - `.brandLogoCurve` path fill (`--brand-secondary`, `--brand-secondary-nav`, `--brand-secondary-splash`).
- **Mentioned-message row highlight**:
  - `.mentioned.messagediv` and `.mentioned > button`: border `--accent-secondary-edge`, 10% tint `--mention-highlight` (`--accent-secondary-backdrop`).
- **Own-reacted pill border**:
  - `.reaction.meReacted:not(.reactionClosed)`: border `--accent-secondary-edge` (non-colour cue: `--reaction-reacted-bg` fill and reaction count).
- **Untinted embed left edge**:
  - `--embed-bg-side` defaults to `--accent-secondary-edge`. Embeds that carry an explicit `embed.color` keep their own colour.
- **BetMidrash, BetMidrash Light & BetMidrash AMOLED structural notches**:
  - Active channel left bar (`.viewChannel > .channelbutton`).
  - Sign-in modal top bar (`.dialogModal:has(.authBrand)`).

## 4. Explicitly Not Accents

These colours carry meaning or user/brand authorship and never follow `--accent-color` or `--accent-secondary`:

- **Links (`--link`)**: theme blue, underlined at rest (`TASK-132`).
- **Semantic / meaning colours**: `--red` / `--red-fill` (danger, errors, unread ping dot), `--green` / `--green-fill` (success, online, join), `--yellow` (idle status, owner crown, warning mixes).
- **User- and server-defined colours**: role colours, custom folder `--folder-color`, explicit `embed.color`, bot container `displayComp` explicit `comp.accent_color`, user profile accent/banner colours.
- **Static public brand assets**: favicon, installed PWA icons, `manifest.json`, landing page (`index.html`), and own-origin `/logo.svg` instance directory entries.

## 5. Surfaces Previously Ignoring the Accent Setting (Fixed in Unit C)

| Surface                                                                                                                                               | Previous behaviour                                                                  | Unit C behaviour                                                             |
| ----------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------- | ---------------------------------------------------------------------------- |
| BetMidrash/AMOLED sign-in submit                                                                                                                      | Hardcoded `#6353d9` / `#5444c7`                                                     | `--primary-button-bg` / 20%-darkened hover                                   |
| BetMidrash sign-in lattice                                                                                                                            | Hardcoded `--bm-violet`                                                             | `--accent-color`                                                             |
| BetMidrash/AMOLED channel notch, sign-in top bar, own reaction border                                                                                 | Hardcoded `--bm-bronze` (`--yellow`)                                                | `--accent-secondary-edge`                                                    |
| `.verifyEmailActions button.primary`                                                                                                                  | Plain default button styling                                                        | `--primary-button-bg` / `--primary-button-text`                              |
| `--mention-highlight`                                                                                                                                 | Hardcoded `--yellow`                                                                | `--accent-secondary-backdrop`                                                |
| `--embed-bg-side`                                                                                                                                     | Dark mix of `--embed-bg`                                                            | `--accent-secondary-edge`                                                    |
| `--icon`, native controls (`checkbox`, `radio`, `range`, `progress`, `.Mplayer`, `.selectSheetMarker`), settings hover borders, `.reaction.meReacted` | Raw unclamped `--accent-color`, `--blue`, `--primary-text-soft`, or browser default | Contrast-clamped `--brand-primary-nav`, `--focus`, `--accent-secondary-edge` |
| Filled primary buttons (`.buttonPrimary`, `.verifyEmailActions button.primary`, BetMidrash auth submit)                                               | No border at rest (vanished against dark cards when primary was black/near-black)   | `1px solid var(--focus)` (>= 3:1 visible edge across all pairs)              |
| In-app logo (nav rail, splash, login/register, Instance Info, 404)                                                                                    | Static `<img>` / CSS `url()`                                                        | Inline `<svg class="brandLogo">` tracking both roles                         |

## 6. Older Themes Participation

- All themes (`Dark`, `no-theme`, `Onyx`, `Fuzzy`, `WHITE`, `Light`, `Dark-Accent`, `BetMidrash`, `BetMidrash-Light`, `BetMidrash-AMOLED`) participate in both Primary and Secondary roles for the shared surfaces above (including inline logo, `.mentioned` row highlight, `.reaction.meReacted` border, untinted `--embed-bg-side`, `.replying`, `.verifyEmailActions button.primary`, checkboxes, hover borders, and `--icon`).
- Older themes keep their existing geometry—no new channel-notch or auth-card borders are added outside BetMidrash / BetMidrash Light / BetMidrash AMOLED.
- `Dark-Accent` keeps its proven per-channel surface-mix clamp ceiling `rgb(from var(--accent-color) clamp(0, r, 88) clamp(0, g, 101) clamp(0, b, 242))` so pinned-light soft text stays >= 4.5:1 on `--primary-bg`, `--message-jump-bg`, and `.replying` for every accent (including `#8B6CF6` and `#ffffff`).

## 7. Contrast Clamping & Non-Colour Cues

In engines supporting CSS relative colors in `xyz-d65` (`y` = WCAG relative luminance), scaling `(x, y, z)` down enforces a ceiling (`Y_max`) and adding D65 white `(0.9505, 1, 1.089)` enforces a floor (`Y_min`). Values already inside the range pass through untouched.

| Theme group                                                             | Token                                                             | Bound                       | Purpose                                                              |
| ----------------------------------------------------------------------- | ----------------------------------------------------------------- | --------------------------- | -------------------------------------------------------------------- |
| All (`body`)                                                            | `--accent-fill`, `--red-fill`, `--green-fill`                     | `Y_max = 0.178`             | >= 4.5:1 under white `--fill-text`                                   |
| All (`body`)                                                            | `--brand-primary-splash`, `--brand-secondary-splash`              | `Y_min = 0.140`             | >= 3:1 on dark splash (`#12152A` / `#170A08`)                        |
| Dark (`Dark`, `no`, `Onyx`, `Fuzzy`, `BetMidrash`, `BetMidrash-AMOLED`) | `--accent-backdrop`                                               | `Y_max = 0.178`             | >= 4.5:1 under light text (chips, mentions)                          |
| Dark                                                                    | `--focus`, `--accent-secondary-edge`                              | `Y_min = 0.288`             | >= 3:1 on panels & channel selection                                 |
| Dark                                                                    | `--accent-secondary-backdrop`                                     | `Y_max = 0.470`             | >= 4.5:1 under light text on 10% `.mentioned` tint                   |
| Dark                                                                    | `--brand-primary`, `--brand-secondary`                            | `Y_min = 0.210`             | >= 3:1 on `--primary-bg`, `--secondary-bg`, `--blank-bg`             |
| `Dark-Accent`                                                           | `--accent-mix`                                                    | `clamp(r≤88, g≤101, b≤242)` | Keeps pinned-light soft text >= 4.5:1 on tinted surfaces             |
| `Dark-Accent`                                                           | `--accent-secondary-edge`                                         | `Y_min = 0.460`             | >= 3:1 on clamped Dark-Accent panels                                 |
| `Dark-Accent`                                                           | `--accent-secondary-backdrop`                                     | `Y_max = 0.300`             | >= 4.5:1 under light text on 10% `.mentioned` tint                   |
| `Dark-Accent`                                                           | `--brand-primary`, `--brand-secondary`                            | `Y_min = 0.355`             | >= 3:1 on Dark-Accent `--primary-bg`, `--secondary-bg`, `--blank-bg` |
| Light (`WHITE`, `Light`, `BetMidrash-Light`)                            | `--accent-backdrop`, `--accent-secondary-backdrop`                | `Y_min = 0.178`             | >= 4.5:1 under dark text (chips, `.mentioned` tint)                  |
| `BetMidrash-Light`                                                      | `--focus`                                                         | `Y_max = 0.115`             | >= 3:1 on alabaster/slate panels & selected rows                     |
| `BetMidrash-Light`                                                      | `--accent-secondary-edge`                                         | `Y_max = 0.155`             | >= 3:1 on alabaster/slate panels & selected rows                     |
| `BetMidrash-Light`                                                      | `--brand-primary`, `--brand-secondary`                            | `Y_max = 0.175`             | >= 3:1 on `--primary-bg`, `--secondary-bg`, `--blank-bg`             |
| `WHITE`                                                                 | `--focus`                                                         | `Y_max = 0.115`             | >= 3:1 on white/light panels                                         |
| `WHITE`                                                                 | `--accent-secondary-edge`                                         | `Y_max = 0.155`             | >= 3:1 on white/light panels & selected rows                         |
| `WHITE`                                                                 | `--brand-primary`, `--brand-secondary`                            | `Y_max = 0.200`             | >= 3:1 on `--primary-bg`, `--secondary-bg`, `--blank-bg`             |
| `Light`                                                                 | `--focus`                                                         | `Y_max = 0.032`             | >= 3:1 on periwinkle panels                                          |
| `Light`                                                                 | `--accent-secondary-edge`, `--brand-primary`, `--brand-secondary` | `Y_max = 0.068`             | >= 3:1 on periwinkle panels                                          |
| `Light`                                                                 | `--brand-primary-nav`, `--brand-secondary-nav`                    | `Y_min = 0.380`             | >= 3:1 on dark nav rail `--blank-bg: #494985`                        |

### Non-colour cues

- **Logo**: the split-mem mark keeps an open geometric gap between the stroke and curve paths even if both picks are identical (`#000000` / `#000000`).
- **Selected channel**: bold label and `--channel-selected` fill alongside the BetMidrash left notch.
- **Reply vs mention row**: reply rows carry a reply preview header line above the message; mention rows contain an `@` chip.
- **Own reaction**: distinct `--reaction-reacted-bg` fill and border state alongside the count.
- **Links**: underlined at rest in running text.
