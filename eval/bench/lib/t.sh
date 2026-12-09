# Test harness of the hidden tests that are bash scripts. Use in a hidden test:
#   . "$BENCH/lib/t.sh"
#   t_plan 3                       the number of cases
#   t_case "name" "$expected" "$actual"
#   t_done                         the exit status of the test
# Each case is one point. The score "passed/total" goes to the file $SCORE_FILE after each case.

T_PASSED=0
T_RAN=0
T_PLANNED=0

t_score() {
	if [ -n "$SCORE_FILE" ]; then printf '%s/%s\n' "$T_PASSED" "$T_PLANNED" > "$SCORE_FILE"; fi
}

t_plan() {
	T_PLANNED=$1
	t_score
}

t_case() {
	T_RAN=$((T_RAN + 1))
	if [ "$2" = "$3" ]; then
		T_PASSED=$((T_PASSED + 1))
		echo "ok    $1"
	else
		echo "FAIL  $1"
	fi
	t_score
}

t_done() {
	echo "SCORE: $T_PASSED/$T_PLANNED"
	[ "$T_RAN" -eq "$T_PLANNED" ] && [ "$T_PASSED" -eq "$T_PLANNED" ]
}
