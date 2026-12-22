# Takes one guard out at a time and runs the tests that should notice.
mutant() { # name, file, sed expression, command...
	local name=$1 file=$2 expr=$3; shift 3
	cp "$file" /tmp/orig.$$
	sed -i "$expr" "$file"
	echo "=== MUTANT $name"; diff /tmp/orig.$$ "$file" && echo "NOT APPLIED"
	"$@"; echo "=== MUTANT $name rc=$?"
	cp /tmp/orig.$$ "$file"
}
S=src/webpage/settings.ts R=src/webpage/role.ts
F="npm test -- src/webpage/dialogFocus.test.ts" P="npm test -- src/webpage/permissionConcurrentEdits.test.ts"
echo "=== BASE"; $F; $P; npm run build && npx playwright test e2e/dialog-focus.spec.ts; echo "=== BASE rc=$?"
mutant heldkey $S '/^\t\t\t\tignoreHeldKey();$/d' $F
mutant repeat $S 's/e\.repeat ? drop(e) : done\.abort()/done.abort()/' $F
mutant heldkey-e2e $S '/^\t\t\t\tignoreHeldKey();$/d' bash -c 'npm run build >/dev/null && npx playwright test e2e/dialog-focus.spec.ts'
mutant asked $R '/^\t\t\tthis\.removing\.add(role\.id);$/d' $P
mutant refused $R '/^\t\t\t\tthis\.removing\.delete(role\.id);$/d' $P
exit 0
