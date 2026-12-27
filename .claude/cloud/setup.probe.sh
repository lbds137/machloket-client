#!/usr/bin/env bash
# Offline shell probe for .claude/cloud/setup.sh (TASK-189 / TASK-254 / carried #237, #241, L101-L109).
# Exercises hostname guard, non-root path, root copy + ref/credential hygiene
# (auth/exec-bearing git config incl. diff/merge drivers, gpg programs,
# aliases, submodule/LFS/sendemail/worktree config, and non-tag refs; stray-
# process SIGKILL before the copy and before the browser block; uid-0 test user
# refusal), chown-after-git ordering, owner-independent copy + safe.directory,
# dirty-tree (even under status.showUntrackedFiles=no) and HEAD-mismatch
# refusals, unprivileged playwright install-deps --dry-run + root apt-get
# package-name validation + cold-cache retry, nested playwright-core resolution,
# the browser version-mismatch recovery hint, and symlinked $twork/$trepo/$bdir/
# $dest refusals — using a fake repo and PATH shims (no root, no network, no
# real npm ci).
set -u

# Isolate git from any caller environment (e.g. git hooks exporting GIT_DIR)
# so fake-repo operations and setup.sh's cleanup can never touch a real checkout.
unset GIT_DIR GIT_WORK_TREE GIT_INDEX_FILE GIT_COMMON_DIR GIT_OBJECT_DIRECTORY GIT_ALTERNATE_OBJECT_DIRECTORIES
export GIT_CONFIG_GLOBAL=/dev/null GIT_CONFIG_NOSYSTEM=1

REPO_ROOT=$(cd "$(dirname "$0")/../.." && pwd -P)
SETUP=${SETUP_UNDER_TEST:-"$REPO_ROOT/.claude/cloud/setup.sh"}

TMP_RAW=$(mktemp -d "${TMPDIR:-/tmp}/cloud-setup-probe.XXXXXX") || exit 1
TMP=$(cd "$TMP_RAW" && pwd -P)
trap 'rm -rf -- "$TMP"' EXIT

PASS=0
FAIL=0
pass() { PASS=$((PASS + 1)); printf 'PASS: %s\n' "$1"; }
fail() { FAIL=$((FAIL + 1)); printf 'FAIL: %s — %s\n' "$1" "$2" >&2; }

REAL_GIT=$(command -v git)
REAL_CP=$(command -v cp)

# Build a clean fake git repo with sensitive local state, extra branches,
# remotes, and local credential/auth config.
make_fake_repo() {
	local dir=$1
	mkdir -p "$dir"
	"$REAL_GIT" -C "$dir" init -q -b main
	"$REAL_GIT" -C "$dir" config user.name "Probe Test"
	"$REAL_GIT" -C "$dir" config user.email "probe@example.test"
	printf 'docs/local/\n.claude/settings.local.json\n.claude/worktrees/\n' > "$dir/.gitignore"
	printf 'hello\n' > "$dir/README.md"
	"$REAL_GIT" -C "$dir" add .gitignore README.md
	"$REAL_GIT" -C "$dir" commit -q -m "init"
	"$REAL_GIT" -C "$dir" branch embargo/secret
	"$REAL_GIT" -C "$dir" branch work/temp
	"$REAL_GIT" -C "$dir" remote add origin "https://user:secret-token@example.test/repo.git"
	"$REAL_GIT" -C "$dir" remote add upstream "https://upstream.example.test/repo.git"
	"$REAL_GIT" -C "$dir" config --local credential.helper "store --file=/tmp/fake-creds"
	"$REAL_GIT" -C "$dir" config --local credential.https://example.test.helper "cache"
	"$REAL_GIT" -C "$dir" config --local http.extraheader "AUTHORIZATION: basic c2VjcmV0"
	"$REAL_GIT" -C "$dir" config --local --add http.extraheader "X-Second: header"
	"$REAL_GIT" -C "$dir" config --local http.https://example.test/.extraheader "AUTHORIZATION: bearer tok"
	"$REAL_GIT" -C "$dir" config --local url.https://user:urltok@example.test/.insteadOf "https://example.test/"
	"$REAL_GIT" -C "$dir" config --local include.path "/tmp/secret-include.gitconfig"
	"$REAL_GIT" -C "$dir" config --local http.proxy "https://proxyuser:proxypass@proxy.example.test:3128"
	"$REAL_GIT" -C "$dir" config --local http.https://example.test/.proxy "http://seconduser:secondpass@p2.example.test:8080"
	"$REAL_GIT" -C "$dir" config --local core.sshCommand "ssh -i /tmp/fake-ssh-key"
	"$REAL_GIT" -C "$dir" config --local core.askPass "/tmp/fake-askpass"
	"$REAL_GIT" -C "$dir" config --local core.hooksPath "/tmp/fake-hooks"
	"$REAL_GIT" -C "$dir" config --local core.fsmonitor true
	"$REAL_GIT" -C "$dir" config --local core.gitProxy "fake-git-proxy-cmd"
	"$REAL_GIT" -C "$dir" config --local filter.tail.clean "touch /tmp/ALARM-clean"
	"$REAL_GIT" -C "$dir" config --local filter.tail.required true
	"$REAL_GIT" -C "$dir" config --local diff.external "fake-diff-external-cmd"
	"$REAL_GIT" -C "$dir" config --local diff.tail.textconv "fake-textconv-cmd"
	"$REAL_GIT" -C "$dir" config --local merge.tail.driver "fake-merge-driver-cmd"
	"$REAL_GIT" -C "$dir" config --local core.editor "fake-editor-cmd"
	"$REAL_GIT" -C "$dir" config --local core.pager "fake-pager-cmd"
	"$REAL_GIT" -C "$dir" config --local core.sequenceEditor "fake-seq-editor-cmd"
	"$REAL_GIT" -C "$dir" config --local gpg.program "fake-gpg-cmd"
	"$REAL_GIT" -C "$dir" config --local gpg.ssh.program "fake-gpg-ssh-cmd"
	"$REAL_GIT" -C "$dir" config --local alias.clean "fake-alias-cmd"
	"$REAL_GIT" -C "$dir" config --local submodule.sub.url "https://subuser:subsecret@example.test/sub.git"
	"$REAL_GIT" -C "$dir" config --local sendemail.smtppass "fake-smtp-secret"
	"$REAL_GIT" -C "$dir" config --local lfs.url "https://lfsuser:lfssecret@example.test/lfs"
	"$REAL_GIT" -C "$dir" config --local remote.origin.lfsurl "https://rlfsuser:rlfssecret@example.test/rlfs"
	"$REAL_GIT" -C "$dir" config --local extensions.worktreeConfig true
	printf '[credential]\n\thelper = store --file=/tmp/wt-secret\n' > "$dir/.git/config.worktree"
	mkdir -p "$dir/.git/modules/sub"
	printf '[remote "origin"]\n\turl = https://moduser:modsecret@example.test/mod.git\n[credential]\n\thelper = store --file=/tmp/mod-creds\n' > "$dir/.git/modules/sub/config"
	"$REAL_GIT" -C "$dir" update-ref refs/heads/-dashy HEAD   # dash-leading name: update-ref -d needs --
	"$REAL_GIT" -C "$dir" update-ref refs/stash HEAD
	"$REAL_GIT" -C "$dir" update-ref refs/original/refs/heads/main HEAD
	"$REAL_GIT" -C "$dir" update-ref refs/notes/commits HEAD
	"$REAL_GIT" -C "$dir" tag v0.0.1-probe
	mkdir -p "$dir/docs/local" "$dir/.claude/worktrees/wt1" "$dir/.git/worktrees/wt1"
	printf 'withheld\n' > "$dir/docs/local/private.md"
	printf '{}\n' > "$dir/.claude/settings.local.json"
	printf 'wt\n' > "$dir/.claude/worktrees/wt1/file"
	printf 'gitdir: %s/.git/worktrees/wt1\n' "$dir" > "$dir/.git/worktrees/wt1/gitdir"
	# A repo-carried hook: the copy must not carry executable hooks (checkout in the copy
	# would fire this one — see case 3's fake-repo-hook-ran assertion).
	printf '#!/usr/bin/env bash\necho FAKE_REPO_HOOK_RAN >&2\n' > "$dir/.git/hooks/post-checkout"
	chmod +x "$dir/.git/hooks/post-checkout"
	# A fetch leftover: the copy must drop it (machine-local state, never read in the copy).
	"$REAL_GIT" -C "$dir" rev-parse HEAD > "$dir/.git/FETCH_HEAD"
}

# Build a fake PATH shim dir that lets setup.sh execute its root-only branch
# locally without sudo, while recording git/cp/chown ordering and simulating
# npm ci + Chrome-for-Testing pre-installed binaries.
make_shims() {
	local shim=$1 fake_home=$2 trace=$3 mode=${4:-hoisted} head_override=${5:-}
	mkdir -p "$shim" "$fake_home"

	cat > "$shim/apt-get" <<EOF
#!/usr/bin/env bash
printf 'apt-get %s\n' "\$*" >> "$trace"
if [ "\${PROBE_ALLOW_APT:-}" = 1 ]; then
	exit 0
fi
echo "probe stub: apt-get should not run" >&2
exit 1
EOF

	cat > "$shim/unzip" <<'EOF'
#!/usr/bin/env bash
exit 0
EOF

	cat > "$shim/curl" <<'EOF'
#!/usr/bin/env bash
echo "probe stub: curl should not run with pre-seeded binaries" >&2
exit 1
EOF

	cat > "$shim/id" <<'EOF'
#!/usr/bin/env bash
case "${1:-}" in
	-u)
		case "${2:-}" in
			""|root) echo 0 ;;
			*) echo 1001 ;;
		esac
		;;
	-un) echo root ;;
	*) exit 0 ;;
esac
EOF

	cat > "$shim/useradd" <<'EOF'
#!/usr/bin/env bash
exit 0
EOF

	cat > "$shim/sudo" <<'EOF'
#!/usr/bin/env bash
echo "probe stub: sudo ran (the root branch must use tools directly)" >&2
exit 127
EOF

	cat > "$shim/pkill" <<EOF
#!/usr/bin/env bash
printf 'pkill %s\n' "\$*" >> "$trace"
exit 0
EOF

	cat > "$shim/getent" <<EOF
#!/usr/bin/env bash
if [ "\${1:-}" = passwd ]; then
	printf '%s:x:1001:1001::%s:/bin/bash\n' "\${2:-cloudtest}" "$fake_home"
	exit 0
fi
exit 2
EOF

	cat > "$shim/chown" <<EOF
#!/usr/bin/env bash
printf 'chown %s\n' "\$*" >> "$trace"
exit 0
EOF

	cat > "$shim/cp" <<EOF
#!/usr/bin/env bash
printf 'cp %s\n' "\$*" >> "$trace"
exec "$REAL_CP" "\$@"
EOF

	cat > "$shim/git" <<EOF
#!/usr/bin/env bash
printf 'git %s\n' "\$*" >> "$trace"
if [ -n "$head_override" ]; then
	# Override rev-parse HEAD only for the copied repo (not src).
	case " \$* " in
		*" $fake_home/cloud/repo rev-parse HEAD "*)
			printf '%s\n' "$head_override"
			exit 0
			;;
	esac
fi
exec "$REAL_GIT" "\$@"
EOF

	{
		printf '#!/usr/bin/env bash\n'
		printf 'printf '\''runuser %%s\\n'\'' "$*" >> %q\n' "$trace"
		cat <<'EOF'
# Strip: -u <user> -- <cmd...>
while [ $# -gt 0 ]; do
	case "$1" in
		-u) shift 2 ;;
		--) shift; break ;;
		*) shift ;;
	esac
done
export PROBE_IN_RUNUSER=1
exec "$@"
EOF
	} > "$shim/runuser"

	cat > "$shim/npm" <<EOF
#!/usr/bin/env bash
if [ "\${1:-}" = "--version" ]; then
	echo "10.9.0"
	exit 0
fi
if [ "\${1:-}" = "ci" ]; then
	mkdir -p node_modules/.bin node_modules/@playwright/test node_modules/playwright
	cat > node_modules/.bin/playwright <<'PW'
#!/usr/bin/env bash
if [ "\${PROBE_IN_RUNUSER:-}" != 1 ]; then
	echo "PLAYWRIGHT_RAN_AS_ROOT" >&2
	exit 99
fi
case "\${PROBE_PW_MODE:-ok}" in
	ok)
		echo "All system dependencies are installed."
		exit 0
		;;
	missing)
		echo "BEWARE: your OS is not officially supported by Playwright; installing dependencies for ubuntu24.04-x64 as a fallback." >&2
		printf 'Missing system dependencies (2):\n  libgbm1\n  libnss3\n'
		exit 1
		;;
	unsafe)
		printf 'Missing system dependencies (2):\n  libnss3\n  -oAPT::Update::Pre-Invoke=pwn\n'
		exit 1
		;;
	unsafe-path)
		printf 'Missing system dependencies (1):\n  /tmp/evil.deb\n'
		exit 1
		;;
	cold-cache)
		marker="\${PROBE_PW_MARKER:?}"
		if [ ! -e "\$marker" ]; then
			touch "\$marker"
			echo "Error: 'apt-get install -s' exited with code 100:" >&2
			echo "E: Unable to locate package libnss3" >&2
			exit 1
		fi
		printf 'Missing system dependencies (1):\n  libnss3\n'
		exit 1
		;;
esac
exit 0
PW
	chmod +x node_modules/.bin/playwright
	printf '{"name":"@playwright/test","version":"1.65.2","main":"index.js"}\n' > node_modules/@playwright/test/package.json
	printf 'module.exports = {};\n' > node_modules/@playwright/test/index.js
	if [ "$mode" = "nested" ]; then
		# Real npm shape: playwright-core is playwright's own dependency, so the nested
		# copy lives under playwright. The hoisted root copy below is the DECOY (wrong
		# revision 9999): the lookup must resolve playwright's nested copy first — a
		# setup that resolves @playwright/test's dir before playwright's picks the decoy.
		pwcore="node_modules/playwright/node_modules/playwright-core"
		mkdir -p node_modules/playwright-core
		printf '{"name":"playwright-core","version":"9.9.9"}\n' > node_modules/playwright-core/package.json
		cat > node_modules/playwright-core/browsers.json <<'BJD'
{"browsers":[{"name":"chromium","revision":"9999","browserVersion":"99.0.0.0"},{"name":"chromium-headless-shell","revision":"9999","browserVersion":"99.0.0.0"}]}
BJD
	else
		pwcore="node_modules/playwright-core"
	fi
	mkdir -p "\$pwcore"
	printf '{"name":"playwright-core","version":"1.65.2"}\n' > "\$pwcore/package.json"
	cat > "\$pwcore/browsers.json" <<'BJ'
{
  "browsers": [
    {"name": "chromium", "revision": "1148", "browserVersion": "131.0.6778.33"},
    {"name": "chromium-headless-shell", "revision": "1148", "browserVersion": "131.0.6778.33"}
  ]
}
BJ
	printf '{"name":"playwright","version":"1.65.2","main":"index.js"}\n' > node_modules/playwright/package.json
	cat > node_modules/playwright/index.js <<'PWI'
module.exports = {
  chromium: {
    launch: async () => ({
      version: () => process.env.PROBE_LAUNCH_VER || "131.0.6778.33",
      close: async () => {},
    }),
  },
};
PWI
	echo "added 10 packages in 1s"
	exit 0
fi
exit 0
EOF

	chmod +x "$shim"/*

	# Pre-seed fake Chrome for Testing executables so cft_install skips curl.
	local bdir="$fake_home/cloud/pw-browsers"
	mkdir -p "$bdir/chromium-1148/chrome-linux64" \
		"$bdir/chromium_headless_shell-1148/chrome-headless-shell-linux64"
	printf '#!/usr/bin/env bash\nexit 0\n' > "$bdir/chromium-1148/chrome-linux64/chrome"
	printf '#!/usr/bin/env bash\nexit 0\n' > "$bdir/chromium_headless_shell-1148/chrome-headless-shell-linux64/chrome-headless-shell"
	chmod +x "$bdir/chromium-1148/chrome-linux64/chrome" \
		"$bdir/chromium_headless_shell-1148/chrome-headless-shell-linux64/chrome-headless-shell"
	touch "$bdir/chromium-1148/INSTALLATION_COMPLETE" \
		"$bdir/chromium_headless_shell-1148/INSTALLATION_COMPLETE"
}

# --- Case 1: Hostname guard refuses on matching host (exit 2, no env file) ---
c1_env="$TMP/env1.sh"
c1_out=$(CLOUD_SETUP_LOCAL_HOST="$(uname -n)" CLOUD_ENV_FILE="$c1_env" bash "$SETUP" 2>&1)
c1_rc=$?
if [ "$c1_rc" -eq 2 ] && printf '%s' "$c1_out" | grep -q 'refusing on the Deck' && [ ! -e "$c1_env" ]; then
	pass "hostname-guard"
else
	fail "hostname-guard" "rc=$c1_rc env_exists=$([ -e "$c1_env" ] && echo yes || echo no) out=$c1_out"
fi

# --- Case 2: Non-root path writes env file, skips test user, no noisy MISSING ---
if [ "$(id -u)" -ne 0 ]; then
	c2_env="$TMP/env2.sh"
	c2_shim="$TMP/c2-shim"
	mkdir -p "$c2_shim"
	# Keep real id (non-root), but ensure apt-get/sudo can never run on an apt host.
	printf '#!/usr/bin/env bash\necho "probe stub: apt-get blocked" >&2\nexit 1\n' > "$c2_shim/apt-get"
	printf '#!/usr/bin/env bash\nexit 0\n' > "$c2_shim/unzip"
	printf '#!/usr/bin/env bash\nexit 0\n' > "$c2_shim/curl"
	chmod +x "$c2_shim"/*
	c2_out=$(PATH="$c2_shim:$PATH" CLOUD_SETUP_LOCAL_HOST="__never_match__" CLOUD_ENV_FILE="$c2_env" bash "$SETUP" 2>&1)
	c2_rc=$?
	c2_err=""
	[ "$c2_rc" -eq 0 ] || c2_err="rc=$c2_rc"
	[ -f "$c2_env" ] && grep -qx 'export CI=1' "$c2_env" || c2_err="$c2_err missing-CI-env"
	! printf '%s' "$c2_out" | grep -q '== test user' || c2_err="$c2_err entered-test-user"
	! printf '%s' "$c2_out" | grep -Eq '^(chromium|flock|script): ' || c2_err="$c2_err noisy-probe-tools"
	if [ -z "$c2_err" ]; then
		pass "non-root-path"
	else
		fail "non-root-path" "$c2_err"
	fi
else
	echo "SKIP: non-root-path (running as real root)"
fi

# --- Case 3: Root clean copy, ref/credential hygiene, chown-after-git, owner-independent copy ---
c3_src="$TMP/c3/src"
c3_home="$TMP/c3/home"
c3_shim="$TMP/c3/shim"
c3_trace="$TMP/c3/trace.log"
c3_env="$TMP/c3/env.sh"
make_fake_repo "$c3_src"
make_shims "$c3_shim" "$c3_home" "$c3_trace" hoisted
# Pre-seed a stale file + planted hook in the target copy to verify rerun clears $trepo first.
mkdir -p "$c3_home/cloud/repo/.git/hooks"
printf 'stale-from-previous-run\n' > "$c3_home/cloud/repo/stale-prev.txt"
printf '#!/usr/bin/env bash\necho PLANTED_HOOK_RAN >&2\n' > "$c3_home/cloud/repo/.git/hooks/post-checkout"
chmod +x "$c3_home/cloud/repo/.git/hooks/post-checkout"
c3_sha=$("$REAL_GIT" -C "$c3_src" rev-parse HEAD)
c3_out=$(cd "$c3_src" && PATH="$c3_shim:$PATH" CLOUD_SETUP_LOCAL_HOST="__never_match__" CLOUD_ENV_FILE="$c3_env" bash "$SETUP" 2>&1)
c3_rc=$?
c3_trepo="$c3_home/cloud/repo"
c3_err=""
[ "$c3_rc" -eq 0 ] || c3_err="$c3_err rc=$c3_rc"
printf '%s' "$c3_out" | grep -q "test tree: $c3_sha" || c3_err="$c3_err missing-test-tree-sha"
printf '%s' "$c3_out" | grep -q '^suite as cloudtest:' || c3_err="$c3_err missing-suite-line"
printf '%s' "$c3_out" | grep -q '^e2e as cloudtest:' || c3_err="$c3_err missing-e2e-line"
[ -f "$c3_env.user" ] && grep -q 'PLAYWRIGHT_BROWSERS_PATH=' "$c3_env.user" || c3_err="$c3_err missing-user-env"
[ ! -e "$c3_trepo/stale-prev.txt" ] || c3_err="$c3_err stale-file-survived-rerun"
! printf '%s' "$c3_out" | grep -q 'PLANTED_HOOK_RAN' || c3_err="$c3_err planted-hook-ran-on-rerun"
[ ! -e "$c3_trepo/docs/local" ] || c3_err="$c3_err docs-local-survived"
[ ! -e "$c3_trepo/.claude/settings.local.json" ] || c3_err="$c3_err settings-local-survived"
[ ! -e "$c3_trepo/.claude/worktrees" ] || c3_err="$c3_err claude-worktrees-survived"
[ ! -e "$c3_trepo/.git/worktrees" ] || c3_err="$c3_err git-worktrees-survived"
c3_branches=$("$REAL_GIT" -C "$c3_trepo" for-each-ref --format='%(refname:short)' refs/heads/ 2>/dev/null || echo ERR)
[ -z "$c3_branches" ] || c3_err="$c3_err branches-survived($c3_branches)"
c3_nontag=$("$REAL_GIT" -C "$c3_trepo" for-each-ref --format='%(refname)' 2>/dev/null | awk '$0 !~ /^refs\/tags\//')
[ -z "$c3_nontag" ] || c3_err="$c3_err nontag-refs-survived($c3_nontag)"
c3_tags=$("$REAL_GIT" -C "$c3_trepo" for-each-ref --format='%(refname:short)' refs/tags/ 2>/dev/null || echo ERR)
printf '%s\n' "$c3_tags" | grep -qx 'v0.0.1-probe' || c3_err="$c3_err tag-dropped($c3_tags)"
c3_remotes=$("$REAL_GIT" -C "$c3_trepo" remote 2>/dev/null || echo ERR)
[ -z "$c3_remotes" ] || c3_err="$c3_err remotes-survived($c3_remotes)"
# Independent check: none of the seeded secret strings may survive anywhere in .git/config or submodule configs.
if grep -Eq 'secret-token|c2VjcmV0|bearer tok|urltok|fake-creds|secret-include|proxypass|proxyuser|secondpass|seconduser|fake-ssh-key|fake-askpass|fake-hooks|fake-git-proxy-cmd|ALARM-clean|fake-diff-external-cmd|fake-textconv-cmd|fake-merge-driver-cmd|fake-editor-cmd|fake-pager-cmd|fake-seq-editor-cmd|fake-gpg-cmd|fake-gpg-ssh-cmd|fake-alias-cmd|subsecret|fake-smtp-secret|lfssecret|rlfssecret' "$c3_trepo/.git/config"; then
	c3_err="$c3_err secret-config-survived"
fi
[ ! -e "$c3_trepo/.git/config.worktree" ] || c3_err="$c3_err config-worktree-survived"
if [ -e "$c3_trepo/.git/modules/sub/config" ] && grep -Eq 'modsecret|mod-creds' "$c3_trepo/.git/modules/sub/config"; then
	c3_err="$c3_err submodule-secret-config-survived"
fi
# Independent check by key name: no auth/exec-bearing local config key may survive.
c3_leftkeys=$("$REAL_GIT" -C "$c3_trepo" config --local --name-only --get-regexp '^(credential\.|http\..*(extraheader|proxy)|core\.(sshcommand|askpass|hookspath|fsmonitor|gitproxy|editor|pager|sequenceeditor)|filter\.|diff\.(external|.+textconv)|merge\..+driver|gpg(\.ssh)?\.program|alias\.|url\..+insteadof|include|submodule\..+\.url|sendemail(\..+)?\.smtppass|lfs(\..+)?\.url|remote\..+\.lfsurl|extensions\.worktreeconfig)' 2>/dev/null || true)
[ -z "$c3_leftkeys" ] || c3_err="$c3_err sensitive-config-keys-survived($c3_leftkeys)"
! printf '%s' "$c3_out" | grep -q 'PLAYWRIGHT_RAN_AS_ROOT' || c3_err="$c3_err playwright-ran-as-root"
printf '%s' "$c3_out" | grep -q '^playwright system deps ok$' || c3_err="$c3_err missing-pw-deps-ok"
[ ! -e "$c3_trepo/.git/hooks" ] || c3_err="$c3_err copied-hooks-survived"
[ ! -e "$c3_trepo/.git/logs" ] || c3_err="$c3_err reflogs-survived"
[ ! -e "$c3_trepo/.git/FETCH_HEAD" ] || c3_err="$c3_err fetch-head-survived"
! printf '%s' "$c3_out" | grep -q 'FAKE_REPO_HOOK_RAN' || c3_err="$c3_err fake-repo-hook-ran-in-copy"
c3_head=$("$REAL_GIT" -C "$c3_trepo" rev-parse HEAD 2>/dev/null || echo ERR)
[ "$c3_head" = "$c3_sha" ] || c3_err="$c3_err head-mismatch($c3_head)"
# Owner-independent copy: cp must NOT preserve ownership (-a, -p, -Ra, -Rp, -pR, -aR, --archive,
# bare --preserve, --preserve=...ownership/all — a or p anywhere in a short cluster).
if grep -Eq '^cp (.* )?(-[a-zA-Z]*[ap][a-zA-Z]*( |$)|--archive( |$)|--preserve(=[^ ]*(ownership|all))?( |$))' "$c3_trace"; then
	c3_err="$c3_err cp-preserves-ownership"
fi
# Every git invocation in the trace must pass -c safe.directory= (no unguarded calls).
if ! grep -q '^git ' "$c3_trace" || grep '^git ' "$c3_trace" | grep -vq -- '-c safe\.directory='; then
	c3_err="$c3_err unguarded-git-call-missing-safe-directory"
fi
# The test user's stray processes must be SIGKILLed BEFORE the copy starts (L103) AND
# again before the browser block (L101: after npm ci / install-deps postinstall could detach
# a process), by uid.
if ! grep -q '^pkill -KILL -u ' "$c3_trace"; then
	c3_err="$c3_err no-sigkill-stray-process-kill"
else
	c3_fp=$(grep -n '^pkill -KILL -u ' "$c3_trace" | head -n 1 | cut -d: -f1)
	c3_lp=$(grep -n '^pkill -KILL -u ' "$c3_trace" | tail -n 1 | cut -d: -f1)
	c3_fc=$(grep -n '^cp ' "$c3_trace" | head -n 1 | cut -d: -f1)
	c3_fr=$(grep -n '^runuser ' "$c3_trace" | head -n 1 | cut -d: -f1)
	if [ -n "$c3_fc" ] && [ "$c3_fp" -ge "$c3_fc" ]; then
		c3_err="$c3_err pkill-after-copy(first_pkill=$c3_fp,first_cp=$c3_fc)"
	fi
	if [ "$c3_lp" -eq "$c3_fp" ] || { [ -n "$c3_fr" ] && [ "$c3_lp" -le "$c3_fr" ]; }; then
		c3_err="$c3_err missing-second-pkill-before-browsers(first=$c3_fp,last=$c3_lp,first_runuser=$c3_fr)"
	fi
fi
# The root branch must never escalate through sudo.
if printf '%s' "$c3_out" | grep -q 'probe stub: sudo'; then
	c3_err="$c3_err sudo-ran-in-root-branch"
fi
# chown must happen AFTER all git invocations on trepo.
last_git_line=$(grep -n "^git .*$c3_trepo" "$c3_trace" | tail -n 1 | cut -d: -f1)
first_chown_line=$(grep -n "^chown " "$c3_trace" | head -n 1 | cut -d: -f1)
if [ -z "$last_git_line" ] || [ -z "$first_chown_line" ] || [ "$first_chown_line" -le "$last_git_line" ]; then
	c3_err="$c3_err chown-before-git(last_git=$last_git_line,first_chown=$first_chown_line)"
fi
if [ -z "$c3_err" ]; then
	pass "root-clean-copy-and-hygiene"
else
	fail "root-clean-copy-and-hygiene" "$c3_err"
fi

# --- Case 4: Root path refuses dirty tracked file in copy ---
c4_src="$TMP/c4/src"
c4_home="$TMP/c4/home"
c4_shim="$TMP/c4/shim"
c4_trace="$TMP/c4/trace.log"
c4_env="$TMP/c4/env.sh"
make_fake_repo "$c4_src"
make_shims "$c4_shim" "$c4_home" "$c4_trace" hoisted
printf 'uncommitted edit\n' >> "$c4_src/README.md"
c4_out=$(cd "$c4_src" && PATH="$c4_shim:$PATH" CLOUD_SETUP_LOCAL_HOST="__never_match__" CLOUD_ENV_FILE="$c4_env" bash "$SETUP" 2>&1)
c4_rc=$?
if [ "$c4_rc" -eq 0 ] && printf '%s' "$c4_out" | grep -q 'test tree FAILED: copy has uncommitted changes' && ! printf '%s' "$c4_out" | grep -q '^suite as '; then
	pass "root-dirty-tracked"
else
	fail "root-dirty-tracked" "rc=$c4_rc out=$(printf '%s' "$c4_out" | tail -n 5)"
fi

# --- Case 5: Root path refuses dirty untracked file in copy (even under status.showUntrackedFiles=no, L105) ---
c5_src="$TMP/c5/src"
c5_home="$TMP/c5/home"
c5_shim="$TMP/c5/shim"
c5_trace="$TMP/c5/trace.log"
c5_env="$TMP/c5/env.sh"
make_fake_repo "$c5_src"
"$REAL_GIT" -C "$c5_src" config --local status.showUntrackedFiles no
make_shims "$c5_shim" "$c5_home" "$c5_trace" hoisted
printf 'stray\n' > "$c5_src/stray.txt"
c5_out=$(cd "$c5_src" && PATH="$c5_shim:$PATH" CLOUD_SETUP_LOCAL_HOST="__never_match__" CLOUD_ENV_FILE="$c5_env" bash "$SETUP" 2>&1)
c5_rc=$?
if [ "$c5_rc" -eq 0 ] && printf '%s' "$c5_out" | grep -q 'test tree FAILED: copy has uncommitted changes' && ! printf '%s' "$c5_out" | grep -q '^suite as '; then
	pass "root-dirty-untracked"
else
	fail "root-dirty-untracked" "rc=$c5_rc out=$(printf '%s' "$c5_out" | tail -n 5)"
fi

# --- Case 6: Root path refuses HEAD mismatch between src and copy ---
c6_src="$TMP/c6/src"
c6_home="$TMP/c6/home"
c6_shim="$TMP/c6/shim"
c6_trace="$TMP/c6/trace.log"
c6_env="$TMP/c6/env.sh"
make_fake_repo "$c6_src"
make_shims "$c6_shim" "$c6_home" "$c6_trace" hoisted "deadbeefdeadbeefdeadbeefdeadbeefdeadbeef"
c6_out=$(cd "$c6_src" && PATH="$c6_shim:$PATH" CLOUD_SETUP_LOCAL_HOST="__never_match__" CLOUD_ENV_FILE="$c6_env" bash "$SETUP" 2>&1)
c6_rc=$?
if [ "$c6_rc" -eq 0 ] && printf '%s' "$c6_out" | grep -q 'test tree FAILED: copy is on deadbeef' && ! printf '%s' "$c6_out" | grep -q '^suite as '; then
	pass "root-head-mismatch"
else
	fail "root-head-mismatch" "rc=$c6_rc out=$(printf '%s' "$c6_out" | tail -n 5)"
fi

# --- Case 7: playwright's own nested playwright-core wins over the hoisted decoy (#241(2)) ---
if [ "$(uname -m)" = x86_64 ]; then
	c7_src="$TMP/c7/src"
	c7_home="$TMP/c7/home"
	c7_shim="$TMP/c7/shim"
	c7_trace="$TMP/c7/trace.log"
	c7_env="$TMP/c7/env.sh"
	make_fake_repo "$c7_src"
	make_shims "$c7_shim" "$c7_home" "$c7_trace" nested
	c7_out=$(cd "$c7_src" && PATH="$c7_shim:$PATH" CLOUD_SETUP_LOCAL_HOST="__never_match__" CLOUD_ENV_FILE="$c7_env" bash "$SETUP" 2>&1)
	c7_rc=$?
	if [ "$c7_rc" -eq 0 ] && printf '%s' "$c7_out" | grep -q 'chromium browser ok:' && ! printf '%s' "$c7_out" | grep -q 'install FAILED:'; then
		pass "nested-playwright-core"
	else
		fail "nested-playwright-core" "rc=$c7_rc out=$(printf '%s' "$c7_out" | tail -n 8)"
	fi
else
	echo "SKIP: nested-playwright-core (x86_64-only Chrome for Testing route; host is $(uname -m))"
fi

# --- Case 8: Version mismatch prints recovery hint naming $bdir (#241(3)) ---
if [ "$(uname -m)" = x86_64 ]; then
	c8_src="$TMP/c8/src"
	c8_home="$TMP/c8/home"
	c8_shim="$TMP/c8/shim"
	c8_trace="$TMP/c8/trace.log"
	c8_env="$TMP/c8/env.sh"
	make_fake_repo "$c8_src"
	make_shims "$c8_shim" "$c8_home" "$c8_trace" hoisted
	c8_out=$(cd "$c8_src" && PATH="$c8_shim:$PATH" PROBE_LAUNCH_VER="99.0.0.1" CLOUD_SETUP_LOCAL_HOST="__never_match__" CLOUD_ENV_FILE="$c8_env" bash "$SETUP" 2>&1)
	c8_rc=$?
	if [ "$c8_rc" -eq 0 ] \
		&& printf '%s' "$c8_out" | grep -q 'install FAILED: chromium:' \
		&& printf '%s' "$c8_out" | grep -q "remove $c8_home/cloud/pw-browsers and rerun"; then
		pass "version-mismatch-hint"
	else
		fail "version-mismatch-hint" "rc=$c8_rc out=$(printf '%s' "$c8_out" | tail -n 8)"
	fi
else
	echo "SKIP: version-mismatch-hint (x86_64-only Chrome for Testing route; host is $(uname -m))"
fi

# --- Case 9: symlinked $twork is refused before root's rm -rf/copy (review round 2) ---
c9_src="$TMP/c9/src"
c9_home="$TMP/c9/home"
c9_shim="$TMP/c9/shim"
c9_trace="$TMP/c9/trace.log"
c9_env="$TMP/c9/env.sh"
c9_target="$TMP/c9/evil-target"
make_fake_repo "$c9_src"
make_shims "$c9_shim" "$c9_home" "$c9_trace" hoisted
mkdir -p "$c9_target"
# make_shims pre-created a real $fake_home/cloud (the browser seed); the symlink must
# replace it, not fail silently beside it.
rm -rf -- "$c9_home/cloud"
ln -s "$c9_target" "$c9_home/cloud"
c9_out=$(cd "$c9_src" && PATH="$c9_shim:$PATH" CLOUD_SETUP_LOCAL_HOST="__never_match__" CLOUD_ENV_FILE="$c9_env" bash "$SETUP" 2>&1)
c9_rc=$?
if [ "$c9_rc" -eq 0 ] && printf '%s' "$c9_out" | grep -q 'test user FAILED' \
	&& printf '%s' "$c9_out" | grep -qi 'symlink' && [ ! -e "$c9_target/repo/README.md" ]; then
	pass "symlinked-twork-refused"
else
	fail "symlinked-twork-refused" "rc=$c9_rc out=$(printf '%s' "$c9_out" | tail -n 5) target_populated=$([ -e "$c9_target/repo/README.md" ] && echo yes || echo no)"
fi

# --- Case 10: symlinked $trepo under a real $twork is refused before rm/cp (review round 2) ---
c10_src="$TMP/c10/src"
c10_home="$TMP/c10/home"
c10_shim="$TMP/c10/shim"
c10_trace="$TMP/c10/trace.log"
c10_env="$TMP/c10/env.sh"
c10_target="$TMP/c10/evil-target"
make_fake_repo "$c10_src"
make_shims "$c10_shim" "$c10_home" "$c10_trace" hoisted
mkdir -p "$c10_target"
# $twork stays a real dir (make_shims seeded pw-browsers in it); only repo/ is a link.
ln -s "$c10_target" "$c10_home/cloud/repo"
c10_out=$(cd "$c10_src" && PATH="$c10_shim:$PATH" CLOUD_SETUP_LOCAL_HOST="__never_match__" CLOUD_ENV_FILE="$c10_env" bash "$SETUP" 2>&1)
c10_rc=$?
if [ "$c10_rc" -eq 0 ] && printf '%s' "$c10_out" | grep -q 'test user FAILED' \
	&& printf '%s' "$c10_out" | grep -qi 'symlink' && [ ! -e "$c10_target/README.md" ]; then
	pass "symlinked-trepo-refused"
else
	fail "symlinked-trepo-refused" "rc=$c10_rc out=$(printf '%s' "$c10_out" | tail -n 5) target_populated=$([ -e "$c10_target/README.md" ] && echo yes || echo no)"
fi

# --- Case 11: symlinked browser dir ($bdir) is refused before mkdir/rm/chown (review round 2 + L102) ---
# Works on all arches once L102 gates the uname -m / mkdir block on cft_ok; using a dangling
# symlink target proves mkdir -p "$bdir" does NOT run after the symlink refusal.
c11_src="$TMP/c11/src"
c11_home="$TMP/c11/home"
c11_shim="$TMP/c11/shim"
c11_trace="$TMP/c11/trace.log"
c11_env="$TMP/c11/env.sh"
c11_target="$TMP/c11/evil-target"
make_fake_repo "$c11_src"
make_shims "$c11_shim" "$c11_home" "$c11_trace" hoisted
mkdir -p "$c11_target"
# The copy/hygiene path must run to completion and refuse only at the browser step.
rm -rf -- "$c11_home/cloud/pw-browsers"
ln -s "$c11_target/nonexistent" "$c11_home/cloud/pw-browsers"
c11_out=$(cd "$c11_src" && PATH="$c11_shim:$PATH" CLOUD_SETUP_LOCAL_HOST="__never_match__" CLOUD_ENV_FILE="$c11_env" bash "$SETUP" 2>&1)
c11_rc=$?
if [ "$c11_rc" -eq 0 ] && printf '%s' "$c11_out" | grep -q 'install FAILED: chromium:' \
	&& printf '%s' "$c11_out" | grep -qi 'symlink' \
	&& ! printf '%s' "$c11_out" | grep -q 'cannot create' \
	&& ! printf '%s' "$c11_out" | grep -q 'linux64 only' \
	&& printf '%s' "$c11_out" | grep -q 'test tree: ' \
	&& [ ! -e "$c11_target/nonexistent" ]; then
	pass "symlinked-bdir-refused"
else
	fail "symlinked-bdir-refused" "rc=$c11_rc out=$(printf '%s' "$c11_out" | tail -n 8) target_populated=$([ -e "$c11_target/nonexistent" ] && echo yes || echo no)"
fi

# --- Case 12: symlinked revision dir inside a real $bdir is refused (L109) ---
if [ "$(uname -m)" = x86_64 ]; then
	c12_src="$TMP/c12/src"
	c12_home="$TMP/c12/home"
	c12_shim="$TMP/c12/shim"
	c12_trace="$TMP/c12/trace.log"
	c12_env="$TMP/c12/env.sh"
	c12_target="$TMP/c12/evil-rev"
	make_fake_repo "$c12_src"
	make_shims "$c12_shim" "$c12_home" "$c12_trace" hoisted
	mkdir -p "$c12_target/chrome-linux64"
	printf '#!/usr/bin/env bash\nexit 0\n' > "$c12_target/chrome-linux64/chrome"
	chmod +x "$c12_target/chrome-linux64/chrome"
	touch "$c12_target/INSTALLATION_COMPLETE"
	rm -rf -- "$c12_home/cloud/pw-browsers/chromium-1148"
	ln -s "$c12_target" "$c12_home/cloud/pw-browsers/chromium-1148"
	c12_out=$(cd "$c12_src" && PATH="$c12_shim:$PATH" CLOUD_SETUP_LOCAL_HOST="__never_match__" CLOUD_ENV_FILE="$c12_env" bash "$SETUP" 2>&1)
	c12_rc=$?
	if [ "$c12_rc" -eq 0 ] && printf '%s' "$c12_out" | grep -q 'install FAILED: chromium:' \
		&& printf '%s' "$c12_out" | grep -qi 'symlink' \
		&& ! printf '%s' "$c12_out" | grep -q 'chromium browser ok:'; then
		pass "symlinked-bdir-component-refused"
	else
		fail "symlinked-bdir-component-refused" "rc=$c12_rc out=$(printf '%s' "$c12_out" | tail -n 8)"
	fi
else
	echo "SKIP: symlinked-bdir-component-refused (x86_64-only Chrome for Testing route; host is $(uname -m))"
fi

# --- Case 13: uid-0 CLOUD_TEST_USER is refused before pkill can kill the setup session (L104) ---
c13_src="$TMP/c13/src"
c13_home="$TMP/c13/home"
c13_shim="$TMP/c13/shim"
c13_trace="$TMP/c13/trace.log"
c13_env="$TMP/c13/env.sh"
make_fake_repo "$c13_src"
make_shims "$c13_shim" "$c13_home" "$c13_trace" hoisted
c13_out=$(cd "$c13_src" && PATH="$c13_shim:$PATH" CLOUD_TEST_USER=root CLOUD_SETUP_LOCAL_HOST="__never_match__" CLOUD_ENV_FILE="$c13_env" bash "$SETUP" 2>&1)
c13_rc=$?
if [ "$c13_rc" -eq 0 ] && printf '%s' "$c13_out" | grep -q 'test user FAILED' \
	&& printf '%s' "$c13_out" | grep -qi 'uid-0\|root' \
	&& ! grep -q '^pkill ' "$c13_trace" 2>/dev/null; then
	pass "uid0-tuser-refused"
else
	fail "uid0-tuser-refused" "rc=$c13_rc pkill_ran=$(grep -c '^pkill ' "$c13_trace" 2>/dev/null || echo 0) out=$(printf '%s' "$c13_out" | tail -n 5)"
fi

# --- Case 14: install-deps runs playwright --dry-run as $tuser and elevates only validated apt-get (TASK-254) ---
c14_src="$TMP/c14/src"
c14_home="$TMP/c14/home"
c14_shim="$TMP/c14/shim"
c14_trace="$TMP/c14/trace.log"
c14_env="$TMP/c14/env.sh"
make_fake_repo "$c14_src"
make_shims "$c14_shim" "$c14_home" "$c14_trace" hoisted
c14_out=$(cd "$c14_src" && PATH="$c14_shim:$PATH" PROBE_PW_MODE=missing PROBE_ALLOW_APT=1 CLOUD_APT_RETRY_SLEEP=0 CLOUD_SETUP_LOCAL_HOST="__never_match__" CLOUD_ENV_FILE="$c14_env" bash "$SETUP" 2>&1)
c14_rc=$?
if [ "$c14_rc" -eq 0 ] \
	&& ! printf '%s' "$c14_out" | grep -q 'PLAYWRIGHT_RAN_AS_ROOT' \
	&& printf '%s' "$c14_out" | grep -q '^playwright system deps ok$' \
	&& grep -q '^apt-get update ' "$c14_trace" \
	&& grep -q '^apt-get install -y --no-install-recommends -qq -- libgbm1 libnss3$' "$c14_trace"; then
	pass "install-deps-missing-pkgs-as-root"
else
	fail "install-deps-missing-pkgs-as-root" "rc=$c14_rc apt=$(grep '^apt-get ' "$c14_trace" 2>/dev/null | tr '\n' ';') out=$(printf '%s' "$c14_out" | tail -n 8)"
fi

# --- Case 15: install-deps rejects unsafe package tokens (flags or paths) without calling apt-get install (TASK-254) ---
c15_err=""
for c15_mode in unsafe unsafe-path; do
	c15_src="$TMP/c15-$c15_mode/src"
	c15_home="$TMP/c15-$c15_mode/home"
	c15_shim="$TMP/c15-$c15_mode/shim"
	c15_trace="$TMP/c15-$c15_mode/trace.log"
	c15_env="$TMP/c15-$c15_mode/env.sh"
	make_fake_repo "$c15_src"
	make_shims "$c15_shim" "$c15_home" "$c15_trace" hoisted
	c15_out=$(cd "$c15_src" && PATH="$c15_shim:$PATH" PROBE_PW_MODE="$c15_mode" PROBE_ALLOW_APT=1 CLOUD_APT_RETRY_SLEEP=0 CLOUD_SETUP_LOCAL_HOST="__never_match__" CLOUD_ENV_FILE="$c15_env" bash "$SETUP" 2>&1)
	c15_rc=$?
	if [ "$c15_rc" -ne 0 ] \
		|| printf '%s' "$c15_out" | grep -q 'PLAYWRIGHT_RAN_AS_ROOT' \
		|| ! printf '%s' "$c15_out" | grep -q 'playwright install-deps FAILED' \
		|| ! printf '%s' "$c15_out" | grep -q 'refused unsafe package token' \
		|| grep -q '^apt-get install' "$c15_trace" 2>/dev/null; then
		c15_err="$c15_err $c15_mode(rc=$c15_rc,apt_install=$(grep -c '^apt-get install' "$c15_trace" 2>/dev/null || echo 0))"
	fi
done
if [ -z "$c15_err" ]; then
	pass "install-deps-rejects-unsafe-tokens"
else
	fail "install-deps-rejects-unsafe-tokens" "$c15_err"
fi

# --- Case 16: install-deps retries --dry-run after apt-get update on cold apt cache (TASK-254) ---
c16_src="$TMP/c16/src"
c16_home="$TMP/c16/home"
c16_shim="$TMP/c16/shim"
c16_trace="$TMP/c16/trace.log"
c16_env="$TMP/c16/env.sh"
make_fake_repo "$c16_src"
make_shims "$c16_shim" "$c16_home" "$c16_trace" hoisted
c16_out=$(cd "$c16_src" && PATH="$c16_shim:$PATH" PROBE_PW_MODE=cold-cache PROBE_PW_MARKER="$TMP/c16/seen" PROBE_ALLOW_APT=1 CLOUD_APT_RETRY_SLEEP=0 CLOUD_SETUP_LOCAL_HOST="__never_match__" CLOUD_ENV_FILE="$c16_env" bash "$SETUP" 2>&1)
c16_rc=$?
if [ "$c16_rc" -eq 0 ] \
	&& ! printf '%s' "$c16_out" | grep -q 'PLAYWRIGHT_RAN_AS_ROOT' \
	&& printf '%s' "$c16_out" | grep -q '^playwright system deps ok$' \
	&& grep -q '^apt-get update ' "$c16_trace" \
	&& grep -q '^apt-get install -y --no-install-recommends -qq -- libnss3$' "$c16_trace"; then
	pass "install-deps-cold-apt-retry"
else
	fail "install-deps-cold-apt-retry" "rc=$c16_rc apt=$(grep '^apt-get ' "$c16_trace" 2>/dev/null | tr '\n' ';') out=$(printf '%s' "$c16_out" | tail -n 8)"
fi

printf 'summary: %d passed, %d failed\n' "$PASS" "$FAIL"
[ "$FAIL" -eq 0 ]
