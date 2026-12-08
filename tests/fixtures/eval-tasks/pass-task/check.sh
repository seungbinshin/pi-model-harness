test -f seed.txt && test "$(tr -d '[:space:]' < answer.txt)" = "42"
