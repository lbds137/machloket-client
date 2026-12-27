#!/usr/bin/env bash
# Cloud VM setup for machloket-client (TASK-383 S3 per-repo adoption), run once by
# .claude/cloud/step0.md. Drafted by Deck Platform 11-26 from deck-platform's landed
# setup (r1-r8); the Machloket Client session owns this file after adoption.
# Prints what the VM has, installs what the gate chain needs (npm ci, Playwright chromium
# + system deps), and writes an env file every later Bash call sources. Exit 0 = env file
# written; 1 = the env file could not be written (no env file); 2 = refused (the local
# host's hostname). Installs are best effort and reported, so the
# suite run shows what is still missing. As root, it also copies the repo to an
# unprivileged test user (CLOUD_TEST_USER, default cloudtest), runs `npm ci` there,
# fetches the locked Playwright's chromium + headless shell from Chrome for Testing into
# the user's own browser dir (the VM proxy blocks Playwright's CDN, DP TASK-406; the
# image's shared /opt/pw-browsers is root-owned and holds an older revision), checks both
# launch as that user, writes the user's env file ($CLOUD_ENV_FILE.user, which exports
# that PLAYWRIGHT_BROWSERS_PATH) and prints "suite as <user>:" and "e2e as <user>:" lines (best effort).
# machloket-client needs no seyag clone: its gate chain (format:check, check, test, build,
# e2e) is self-contained. CI=1 keeps the Deck-local screenshot pins skipped (its
# CLAUDE.md), so the DOM asserts still run.
set -u
envf=${CLOUD_ENV_FILE:-/tmp/cloud-env.sh}
local_host=${CLOUD_SETUP_LOCAL_HOST:-steamdeck}   # set it to this machine's name to run the body elsewhere
case "$(uname -n)" in "$local_host") echo "cloud setup: refusing on the Deck ($(uname -n))" >&2; exit 2 ;; esac
# No path guard here: the VM session is root with the checkout under /home/user (dp-383-smoke),
# so nothing checkable at runtime names the Deck's home. The hostname check above and
# cloud-launch's own prompt guard (its Deck path is resolved launcher-side) carry that boundary.

echo "== host"
uname -n; nproc; . /etc/os-release 2>/dev/null && echo "$PRETTY_NAME"
echo "node: $(node --version 2>&1)"
echo "npm: $(npm --version 2>&1)"
for t in git curl unzip timeout; do
  printf '%s: %s\n' "$t" "$(command -v "$t" || echo MISSING)"
done
nv=$(node --version 2>&1); nvok=   # vite 8 floor: Node 20.19 (this repo's CI uses 24)
case $nv in v[0-9]*.[0-9]*)
  v=${nv#v}; maj=${v%%.*}; min=${v#*.}; min=${min%%.*}
  if [ "$maj" -gt 20 ] || { [ "$maj" -eq 20 ] && [ "$min" -ge 19 ]; }; then nvok=1; fi ;;
esac
[ "$nvok" = 1 ] || echo "node: VERSION PROBLEM ($nv; vite 8 needs 20.19+, this repo's CI uses 24); install Node 24 and rerun"

echo "== installs (best effort)"
# command:package pairs the gate chain calls; playwright's own installer names its apt
# deps, so the system libraries come from the copy's playwright install-deps below, not here.
need=()
for t in git curl unzip; do   # curl/unzip: the Chrome for Testing zips below (TASK-406)
  command -v "$t" >/dev/null || need+=("$t")
done
if [ ${#need[@]} -gt 0 ]; then
  sudo=; [ "$(id -u)" = 0 ] || sudo=sudo
  if command -v apt-get >/dev/null; then
    # apt's own error is kept and its last lines printed on failure (deck-platform r2's
    # update failed with no reason in the log). The update gets one retry.
    alog=$(mktemp) || alog=/dev/null
    apt_tail() { tail -n 3 "$alog" | cut -c1-200 | sed 's/^/  apt: /'; }
    wait_s=${CLOUD_APT_RETRY_SLEEP:-15}   # set 0 to skip the retry wait
    for try in 1 2; do
      if timeout 120 $sudo apt-get update -qq >"$alog" 2>&1; then break; else rc=$?; fi
      if [ "$try" = 1 ]; then echo "apt-get update failed (status $rc), retrying in $wait_s s:"; apt_tail; sleep "$wait_s"
      else echo "apt-get update failed again (status $rc):"; apt_tail; fi
    done
    for p in "${need[@]}"; do
      if timeout 180 $sudo apt-get install -y -qq "$p" >"$alog" 2>&1; then echo "installed $p"
      else rc=$?; echo "install FAILED: $p (status $rc)"; apt_tail; fi
    done
    [ "$alog" = /dev/null ] || rm -f "$alog"
  else
    echo "no apt-get; still missing: ${need[*]}"
  fi
fi

tmp=$(mktemp "$envf.XXXXXX") || { echo "cloud setup: can't create a temp file beside $envf" >&2; exit 1; }
{ echo "# written by .claude/cloud/setup.sh; source before running repo tools"
  # Skips the Deck-local screenshot pins (pinShot baselines); the DOM asserts still run.
  echo 'export CI=1'
} > "$tmp" && mv -f "$tmp" "$envf" || { rm -f "$tmp"; echo "cloud setup: can't write $envf" >&2; exit 1; }
echo "user $(id -un) (uid $(id -u))"
echo "== env file $envf"; cat "$envf"

# Root ignores file modes, and Chromium refuses to run sandboxed browser tests as root.
# As root, copy the repo to an unprivileged user, install node_modules there, fetch the
# chromium browser as root into that user's own dir and chown it to that user, and print
# the line that runs the suite as that user. Best effort: any failed step says so, and the
# suite still runs as root with the limits named in suite.md.
[ "$(id -u)" = 0 ] || exit 0
echo "== test user"
tuser=${CLOUD_TEST_USER:-cloudtest}
user_fail() { echo "test user FAILED: $1; run the suite as root (browser tiers will fail: Chromium cannot run as root without --no-sandbox)"; exit 0; }
id "$tuser" >/dev/null 2>&1 || useradd -m "$tuser" >/dev/null 2>&1 || user_fail "useradd $tuser"
tuid=$(id -u "$tuser") || user_fail "resolve uid for $tuser"
[ "$tuid" != 0 ] || user_fail "refusing uid-0 test user ($tuser)"
thome=$(getent passwd "$tuser" | cut -d: -f6); [ -n "$thome" ] && [ -d "$thome" ] || user_fail "no home for $tuser"
# Kill the test user's stray processes (a crashed earlier run's npm/git) with SIGKILL before
# anything below: a live one could trap SIGTERM and re-swap state in $thome while root checks
# and copies. By uid, not pattern; no pkill or nothing to kill is fine.
pkill -KILL -u "$tuser" 2>/dev/null || true
twork="$thome/cloud"; trepo="$twork/repo"
# Refuse a symlinked $twork/$trepo BEFORE any rm/cp below: a rerun's install scripts run as
# the test user in $thome and could swap one in; root's rm/cp must never act through a link.
[ ! -L "$twork" ] && [ ! -L "$trepo" ] || user_fail "$twork or $trepo is a symlink; refusing to copy through a rerun-planted link"
# cp (not rsync: rsync is one of the installs that can fail, deck-platform r2) without
# preserving ownership so root owns the copy until the later chown even if the source
# checkout is non-root-owned (git 2.35.2+ dubious ownership). Clear any prior copy first so
# a rerun cannot keep deleted/stray files or test-user-owned .git/hooks from an earlier run.
src=$(pwd -P) && [ -n "$src" ] || user_fail "copy into $twork (no source dir)"
rm -rf -- "$trepo" && mkdir -p "$trepo" && cp -R --no-dereference --preserve=mode,timestamps,links -- "$src/." "$trepo/" || user_fail "copy into $trepo"
[ -d "$trepo/.git" ] && [ ! -L "$trepo/.git" ] || user_fail "copied repo has no regular .git directory (linked worktrees unsupported)"
# docs/local/ is this repo's git-ignored machine-local state: session notes, dispatch
# artifacts, and the private tracker for withheld security work. It must not leave the
# machine; settings.local.json is machine-local too.
rm -rf -- "$trepo/docs/local" "$trepo/.claude/settings.local.json"
# The copy must be exactly the clean commit the launcher cut, carrying nothing machine-local
# or auth-bearing. The copy took the whole .git: machine-local refs (embargo/*, pre-rebase
# backups, the session's working branch), remotes and local credential/auth config that
# third-party npm ci install scripts should not inherit, and the linked-worktree checkouts
# under .claude/worktrees. The copy never pushes anything (the suite only runs in it; pushes
# come from the session's own checkout, a fresh clone whose refs all came from origin), so:
# drop the copied worktree checkout dirs AND the copied .git/worktrees metadata (its gitdir
# files hold absolute paths into the SOURCE checkout, so a prune would never call the entries
# stale), drop the copied .git/hooks, .git/modules, .git/config.worktree and FETCH_HEAD up
# front (no hook may fire in the copy; fetch/submodule/worktree leftovers carry machine-local
# state), remove all remotes, unset local auth/exec-bearing config (credential.*, http
# extraheader/proxy, url insteadOf, include paths, core sshCommand/askPass/hooksPath/fsmonitor/
# gitProxy/editor/pager/sequenceEditor, filter.*, diff external/textconv and merge drivers,
# gpg programs, alias.*, submodule.*.url, sendemail.*.smtppass, lfs.*.url, remote.*.lfsurl,
# extensions.worktreeConfig), detach HEAD IN PLACE — the suite tests the cut tree, not
# wherever origin/main sits — then delete every non-tag ref (branches, stash, notes,
# refs/original/*) and refuse loudly if any survive, and drop .git/logs after those calls
# (the copy's own checkout writes a fresh HEAD reflog entry). All of this runs as root
# BEFORE the chown below, with explicit -c safe.directory so non-root source checkouts never
# fail dubious-ownership checks, and every git call checks its rc. Path-valued keys
# (http sslKey/cookieFile) are left alone deliberately: they name files, not credentials,
# and the copy's git never reaches the network (the remotes are gone above).
rm -rf -- "$trepo/.claude/worktrees" "$trepo/.git/worktrees" "$trepo/.git/hooks" "$trepo/.git/modules"
rm -f -- "$trepo/.git/FETCH_HEAD" "$trepo/.git/config.worktree"
remotes=$(git -c safe.directory="$trepo" -C "$trepo" remote) || user_fail "list remotes in the copy"
if [ -n "$remotes" ]; then
  while IFS= read -r r; do
    [ -n "$r" ] || continue
    git -c safe.directory="$trepo" -C "$trepo" remote remove "$r" || user_fail "remove remote $r in the copy"
  done <<< "$remotes"
fi
cfg_keys=$(git -c safe.directory="$trepo" -C "$trepo" config --local --name-only --get-regexp '^(credential\.|http(\..+)?\.(extraheader|proxy)$|url\..+\.(push)?insteadof$|include(\.|if\..+\.)path$|core\.(sshcommand|askpass|hookspath|fsmonitor|gitproxy|editor|pager|sequenceeditor)$|filter\.|diff\.external$|diff\..+\.textconv$|merge\..+\.driver$|gpg(\.ssh)?\.program$|alias\.|submodule\..+\.url$|sendemail(\..+)?\.smtppass$|lfs(\..+)?\.url$|remote\..+\.lfsurl$|extensions\.worktreeconfig$)')
rc=$?
if [ "$rc" -eq 0 ]; then
  cfg_keys=$(printf '%s\n' "$cfg_keys" | sort -u)
  while IFS= read -r k; do
    [ -n "$k" ] || continue
    git -c safe.directory="$trepo" -C "$trepo" config --local --unset-all "$k" || user_fail "unset $k in the copy"
  done <<< "$cfg_keys"
elif [ "$rc" -ne 1 ]; then
  user_fail "read local git config in the copy (rc $rc)"
fi
git -c safe.directory="$trepo" -C "$trepo" checkout -q --detach || user_fail "detach HEAD in the copy"
all_refs=$(git -c safe.directory="$trepo" -C "$trepo" for-each-ref --format='%(refname)') || user_fail "list refs in the copy"
if [ -n "$all_refs" ]; then
  while IFS= read -r ref; do
    [ -n "$ref" ] || continue
    case "$ref" in refs/tags/*) continue ;; esac
    git -c safe.directory="$trepo" -C "$trepo" update-ref -d -- "$ref" >/dev/null 2>&1 || user_fail "delete ref $ref in the copy"
  done <<< "$all_refs"
fi
rem_refs=$(git -c safe.directory="$trepo" -C "$trepo" for-each-ref --format='%(refname)') || user_fail "list the copy's non-tag refs"
left=$(printf '%s\n' "$rem_refs" | awk 'NF && $0 !~ /^refs\/tags\//')
[ -z "$left" ] || user_fail "non-tag refs survived the VM-copy cleanup: $left"
treh=$(git -c safe.directory="$trepo" -C "$trepo" rev-parse HEAD) || user_fail "read the copy's HEAD"
srch=$(git -c safe.directory="$src" -C "$src" rev-parse HEAD) || user_fail "read the source checkout's HEAD"
[ "$treh" = "$srch" ] || { echo "test tree FAILED: copy is on $treh, source checkout on $srch; fix the copy or rerun setup before the suite"; exit 0; }
dirty=$(git -c safe.directory="$trepo" -C "$trepo" status --porcelain --untracked-files=all) || user_fail "check working tree cleanliness in the copy"
if [ -n "$dirty" ]; then
  dirty_summary=$(printf '%s\n' "$dirty" | head -n 5 | awk 'NR>1{printf "; "} {printf "%s", $0}')
  echo "test tree FAILED: copy has uncommitted changes at $treh ($dirty_summary); commit or clean the source checkout and rerun setup before the suite"
  exit 0
fi
echo "test tree: $treh"
# No git call runs below the dirty check, so the copy's own reflog entries from the calls
# above are the last writes: drop the logs dir before handing the copy over.
rm -rf -- "$trepo/.git/logs"
# Hand the copy to the test user only after the root-side git work above.
chown -R "$tuser:" "$twork" || user_fail "chown $twork"
ciout=$(mktemp) || user_fail "temp file for the npm ci log"
if runuser -u "$tuser" -- bash -c "cd $(printf %q "$trepo") && npm ci --no-audit --no-fund" >"$ciout" 2>&1; then
  echo "npm ci ok ($(grep -m1 '^added' "$ciout" 2>/dev/null || echo '?'))"
  rm -f "$ciout"
else
  rc=$?; echo "npm ci FAILED (status $rc); tail:"; tail -n 5 "$ciout" 2>/dev/null | cut -c1-200 | sed 's/^/  npm: /'
  echo "  npm: full log kept at $ciout"
  user_fail "npm ci"
fi
# Playwright's chromium system libraries (TASK-254): never execute $trepo/node_modules/.bin/playwright
# as root (that tree was written by npm ci as $tuser). Instead, run `playwright install-deps
# --dry-run chromium` as $tuser to learn which apt packages are missing, validate every token
# as a strict Debian package name, and elevate only `apt-get update` / `apt-get install -- ...`.
depout=$(mktemp) || user_fail "temp file for the install-deps log"
pw_dry_run() {
  runuser -u "$tuser" -- bash -c 'cd "$1" && ./node_modules/.bin/playwright install-deps --dry-run chromium' _ "$trepo" >"$depout" 2>&1
}
pw_apt_update() {
  local wait_s=${CLOUD_APT_RETRY_SLEEP:-15} try urc=0
  for try in 1 2; do
    if timeout 120 apt-get update -qq >>"$depout" 2>&1; then return 0; else urc=$?; fi
    if [ "$try" = 1 ]; then sleep "$wait_s"; fi
  done
  return "$urc"
}
dep_ok=0
dep_rc=0
apt_updated=0
if pw_dry_run; then
  dep_ok=1
else
  dep_rc=$?
  # On a fresh VM with a cold apt cache, `apt-get install -s` inside --dry-run fails before
  # listing missing packages: refresh apt lists as root once and retry --dry-run as $tuser.
  if ! grep -q '^Missing system dependencies ([0-9]\+):$' "$depout" \
     && grep -Eq "Unable to locate package|'apt-get install -s' exited with code" "$depout" \
     && command -v apt-get >/dev/null; then
    if pw_apt_update; then
      apt_updated=1
      if pw_dry_run; then
        dep_ok=1
      else
        dep_rc=$?
      fi
    else
      dep_rc=$?
    fi
  fi
  if [ "$dep_ok" -eq 0 ] && grep -q '^Missing system dependencies ([0-9]\+):$' "$depout"; then
    want_n=$(sed -n 's/^Missing system dependencies (\([0-9]\+\)):$/\1/p' "$depout" | head -n 1)
    pkgs=()
    bad_tok=
    while IFS= read -r tok; do
      if [[ $tok =~ ^[a-z0-9][a-z0-9+.-]*(:[a-z0-9-]+)?$ ]]; then
        pkgs+=("$tok")
      else
        bad_tok=$tok
        break
      fi
    done < <(awk '/^Missing system dependencies \([0-9]+\):$/{in_list=1; next} in_list && /^  /{sub(/^  /, ""); print; next} in_list{exit}' "$depout")
    if [ -n "$bad_tok" ]; then
      printf 'refused unsafe package token from playwright --dry-run: %s\n' "$bad_tok" >>"$depout"
      dep_rc=1
    elif [ "${#pkgs[@]}" -eq 0 ] || [ "${#pkgs[@]}" -ne "${want_n:-0}" ]; then
      printf 'unexpected missing-package count from playwright --dry-run (parsed %d, header %s)\n' "${#pkgs[@]}" "${want_n:-?}" >>"$depout"
      dep_rc=1
    elif ! command -v apt-get >/dev/null; then
      printf 'no apt-get available to install missing packages: %s\n' "${pkgs[*]}" >>"$depout"
      dep_rc=1
    else
      apt_upd_ok=1
      if [ "$apt_updated" -eq 0 ]; then
        if pw_apt_update; then
          apt_updated=1
        else
          dep_rc=$?
          apt_upd_ok=0
        fi
      fi
      if [ "$apt_upd_ok" -eq 1 ]; then
        if timeout 300 apt-get install -y --no-install-recommends -qq -- "${pkgs[@]}" >>"$depout" 2>&1; then
          dep_ok=1
        else
          dep_rc=$?
        fi
      fi
    fi
  fi
fi
if [ "$dep_ok" -eq 1 ]; then
  echo "playwright system deps ok"
  rm -f "$depout"
else
  echo "playwright install-deps FAILED (status $dep_rc); tail:"
  tail -n 5 "$depout" 2>/dev/null | cut -c1-200 | sed 's/^/  pw: /'; echo "  pw: full log kept at $depout"
fi
# Kill any process $tuser's npm ci or playwright --dry-run could have detached before root
# checks, unpacks into, or chowns $bdir (L101).
pkill -KILL -u "$tuser" 2>/dev/null || true
# --- TASK-406 browser block (replaces the `playwright install chromium` step) ---
# The VM's egress proxy refuses Playwright's own CDN (403 'no rule or allowlist entry allows
# host "cdn.playwright.dev"', DP probe-406 11-28), and that CDN only redirects to Google's
# Chrome for Testing bucket, which the proxy does allow. So fetch the two zips of the
# revision the LOCKED playwright-core names straight from that bucket (the same bytes),
# into the test user's own browser dir, in the layout Playwright looks up. Downloads run
# as root: the test user gets no route through the proxy (probe-406, block D). The
# revision comes from the copy's node_modules, so a Playwright bump moves it on its own.
# A revision with no Chrome for Testing build, a missing zip, a launch that fails, or a
# launched browser whose version is not the one Playwright locks each print an
# "install FAILED: chromium ..." line (suite.md reports every install FAILED line).
cft_fail() { echo "install FAILED: chromium: $1"; }
cft_install() {   # cft_install BROWSER_NAME DIR_PREFIX ZIP_STEM EXE_RELPATH
  local name=$1 dirp=$2 stem=$3 exe=$4 meta rev ver dest url work
  meta=$(node -e '
    const path = require("path");
    const base = process.argv[1];
    const search = [base];
    // Try @playwright/test first in this loop so playwright (unshifted last) is searched
    // first: playwright-core is the dependency of playwright itself, and a different
    // hoisted root copy (e.g. from @playwright/test) must not win over the nested one.
    for (const pkg of ["@playwright/test/package.json", "playwright/package.json"]) {
      try { search.unshift(path.dirname(require.resolve(pkg, {paths: [base]}))); } catch {}
    }
    const fs = require("fs");
    const coreDir = path.dirname(require.resolve("playwright-core/package.json", {paths: search}));
    const b = JSON.parse(fs.readFileSync(path.join(coreDir, "browsers.json"), "utf8")).browsers.find(x => x.name === process.argv[2]);
    if (!b) process.exit(3);
    console.log(b.revision + " " + (b.browserVersion || ""));
  ' "$trepo" "$name") \
    || { cft_fail "cannot read the $name entry from the locked playwright-core's browsers.json (node rc $?)"; return 1; }
  rev=${meta%% *}; ver=${meta#* }
  [[ $rev =~ ^[0-9]+$ ]] || { cft_fail "$name: unexpected revision '$rev' in browsers.json"; return 1; }
  [[ $ver =~ ^[0-9]+(\.[0-9]+){3}$ ]] \
    || { cft_fail "$name revision $rev has no Chrome for Testing browserVersion ('$ver'), so the open route cannot serve it; the proxy blocks Playwright's CDN (DP TASK-406)"; return 1; }
  dest="$bdir/$dirp-$rev"
  if [ -L "$dest" ] || [ -L "$dest/${exe%/*}" ] || [ -L "$dest/$exe" ] || [ -L "$dest/INSTALLATION_COMPLETE" ]; then
    cft_fail "$name: $dest is or contains a symlink; refusing to act through a rerun-planted link; remove it and rerun"
    return 1
  fi
  if [ -e "$dest/INSTALLATION_COMPLETE" ] && [ -x "$dest/$exe" ]; then
    echo "$name $rev ($ver) already in $dest"; return 0
  fi
  url="https://storage.googleapis.com/chrome-for-testing-public/$ver/linux64/$stem.zip"
  work=$(mktemp -d "$bdir/.cft.XXXXXX") || { cft_fail "$name: temp dir in $bdir"; return 1; }
  if ! curl -fsSL --proto =https --proto-redir =https --retry 3 --max-time 600 -o "$work/b.zip" "$url" 2>"$work/err"; then
    cft_fail "$name revision $rev ($ver): download of $url failed: $(tail -c 300 "$work/err")"
    rm -rf -- "$work"; return 1
  fi
  # Unpack beside the destination, check the executable is there, then rename into place:
  # an interrupted or bad unpack never leaves a half-filled revision dir behind.
  if mkdir "$work/x" && unzip -q "$work/b.zip" -d "$work/x" && [ -x "$work/x/$exe" ] \
     && touch "$work/x/INSTALLATION_COMPLETE" && rm -rf -- "$dest" && mv -T "$work/x" "$dest"; then
    rm -rf -- "$work"; echo "$name $rev ($ver) installed from Chrome for Testing into $dest"
  else
    rm -rf -- "$work"; cft_fail "$name: unpacking $stem.zip into $dest (expected $exe inside)"; return 1
  fi
}
bdir="$twork/pw-browsers"
cft_ok=1
# Same rerun threat as the $twork/$trepo symlink check above: an install script running as
# the test user could plant a link here, and the mkdir/rm/chown below must not act through it.
[ ! -L "$bdir" ] || { cft_fail "browser dir $bdir is a symlink; refusing to act through a rerun-planted link; remove the link and rerun"; cft_ok=; }
if [ -n "$cft_ok" ]; then
  case $(uname -m) in
    x86_64) mkdir -p "$bdir" || { cft_fail "cannot create $bdir"; cft_ok=; } ;;
    *) cft_fail "this VM is $(uname -m); the Chrome for Testing route here fetches linux64 only"; cft_ok= ;;
  esac
fi
[ -z "$cft_ok" ] || cft_install chromium chromium chrome-linux64 chrome-linux64/chrome || cft_ok=
[ -z "$cft_ok" ] || cft_install chromium-headless-shell chromium_headless_shell chrome-headless-shell-linux64 \
  chrome-headless-shell-linux64/chrome-headless-shell || cft_ok=
[ -z "$cft_ok" ] || [ ! -L "$bdir" ] || { cft_fail "browser dir $bdir is a symlink; refusing to chown through a link"; cft_ok=; }
[ -z "$cft_ok" ] || chown -hR "$tuser:" "$bdir" || { cft_fail "chown $bdir"; cft_ok=; }
# Launch both browsers as the test user, through the locked playwright, from the dir the
# suite will use, and require each to report the version Playwright locks.
if [ -n "$cft_ok" ]; then
  if lout=$(runuser -u "$tuser" -- env PLAYWRIGHT_BROWSERS_PATH="$bdir" bash -c 'cd "$1" && node -e "$2"' _ "$trepo" '
    const path=require("path");
    const {chromium}=require("playwright");
    const search=[process.cwd()];
    // Same order as the install block above: the playwright-core owned by playwright wins.
    for(const pkg of ["@playwright/test/package.json","playwright/package.json"]){
      try{search.unshift(path.dirname(require.resolve(pkg,{paths:[process.cwd()]})));}catch{}
    }
    const coreDir=path.dirname(require.resolve("playwright-core/package.json",{paths:search}));
    const {browsers}=require(path.join(coreDir,"browsers.json"));
    (async()=>{
      for (const [name,o] of [["chromium-headless-shell",{}],["chromium",{channel:"chromium"}]]) {
        const want=browsers.find(x=>x.name===name).browserVersion;
        const b=await chromium.launch({...o,timeout:60000});
        const got=b.version(); await b.close();
        if (got!==want) throw new Error(name+" launched "+got+", the locked playwright wants "+want+" (remove "+process.env.PLAYWRIGHT_BROWSERS_PATH+" and rerun)");
        console.log(name+" "+got);
      }
    })().catch(e=>{console.error(String(e.message).split("\n").slice(0,3).join(" | ")); process.exit(1);});' 2>&1); then
    echo "chromium browser ok: $(printf %s "$lout" | tr '\n' ' ')"
  else
    cft_fail "launch as $tuser: $(printf %s "$lout" | tail -c 400)"
  fi
fi
# --- end TASK-406 block ---
uenv="$envf.user"
{ echo "# written by .claude/cloud/setup.sh for $tuser; source before running repo tools"
  echo 'export CI=1'
  # Playwright resolves browsers here: the install above put them in this user's own dir;
  # without the export the lookups default back to the image's root-owned /opt/pw-browsers.
  echo "export PLAYWRIGHT_BROWSERS_PATH=$(printf %q "$bdir")"
  # runuser keeps root's PATH; an entry this user can't search (under /root) turns a missing
  # command's ENOENT into EACCES (deck-platform r4). Keep only the entries it can search.
  echo '_p=; IFS=: read -ra _ds <<< "$PATH"; for _d in "${_ds[@]}"; do [ -n "$_d" ] && [ -x "$_d" ] && _p="${_p:+$_p:}$_d"; done; PATH=$_p; unset _p _d _ds'
} > "$uenv" && chmod 644 "$uenv" || user_fail "write $uenv"
GATE="npm run format:check && npm run check && npm test && npm run build"
E2E="npm run check:e2e && npm run test:e2e"
printf 'suite as %s: runuser -u %q -- bash -c %q\n' "$tuser" "$tuser" "cd $(printf %q "$trepo") && . $(printf %q "$uenv") && $GATE"
printf 'e2e as %s: runuser -u %q -- bash -c %q\n' "$tuser" "$tuser" "cd $(printf %q "$trepo") && . $(printf %q "$uenv") && $E2E"
