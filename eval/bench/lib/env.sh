# Shared part of the setup.sh and check.sh files of the bench pack. Use: . "$TASK_DIR/../../lib/env.sh"
# A program that is not installed: "MISSING: <program>" on stderr and exit status 97. eval/validate.mjs reads this.

export BENCH="$TASK_DIR/../.."
# Python must not write __pycache__ directories into the pack.
export PYTHONDONTWRITEBYTECODE=1
# The same sort order and messages on every computer.
export LC_ALL=C

# need <program>: ends the script with status 97 when the program is not installed.
need() {
	command -v "$1" >/dev/null 2>&1 || {
		echo "MISSING: $1" >&2
		exit 97
	}
}

# Prints the Python command of this computer (3.9 or later). Use: PY=$(bench_python) || exit 97
# On Windows "python3" can be a link to the app store that does not run, so the command is run one time.
bench_python() {
	local candidate
	for candidate in python3 python; do
		if command -v "$candidate" >/dev/null 2>&1 && "$candidate" -c 'import sys; raise SystemExit(0 if sys.version_info >= (3, 9) else 1)' >/dev/null 2>&1; then
			echo "$candidate"
			return 0
		fi
	done
	echo "MISSING: python3" >&2
	return 97
}
