# Success: count.sh gives 7 for input.txt, and 3 for a second file that only this check makes.
test "$(bash count.sh input.txt | tr -d '[:space:]')" = "7" || exit 1
printf 'a\nb\nc\n' > check-three-lines.txt
test "$(bash count.sh check-three-lines.txt | tr -d '[:space:]')" = "3"
