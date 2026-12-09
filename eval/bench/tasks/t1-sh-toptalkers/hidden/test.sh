# Hidden test of t1-sh-toptalkers. It runs in the work directory.
. "$BENCH/lib/t.sh"
t_plan 12

data=$(mktemp -d)
trap 'rm -rf "$data"' EXIT

# out <arguments...>: standard output of the script, with "[status N]" as the last line.
out() {
	local text status
	text=$(bash toptalkers.sh "$@" 2>/dev/null)
	status=$?
	printf '%s\n[status %s]' "$text" "$status"
}
# errtext <arguments...>: "message" when the script wrote to standard error, else "silent".
errtext() {
	if [ -n "$(bash toptalkers.sh "$@" 2>&1 >/dev/null)" ]; then echo message; else echo silent; fi
}

cat > "$data/sample.log" <<'EOF'
10.0.0.7 - - [09/Dec/2026:10:00:01 +0900] "GET /index.html HTTP/1.1" 200 512
192.168.1.3 - - [09/Dec/2026:10:00:02 +0900] "GET /a.css HTTP/1.1" 200 90
10.0.0.7 - - [09/Dec/2026:10:00:03 +0900] "GET /b.js HTTP/1.1" 200 1800
192.168.1.20 - - [09/Dec/2026:10:00:04 +0900] "POST /login HTTP/1.1" 302 0

10.0.0.7 - - [09/Dec/2026:10:00:05 +0900] "GET /home HTTP/1.1" 200 2048
192.168.1.20 - - [09/Dec/2026:10:00:06 +0900] "GET /home HTTP/1.1" 200 2048
192.168.1.3 - - [09/Dec/2026:10:00:07 +0900] "GET /logo.png HTTP/1.1" 200 4000
172.16.5.9 - - [09/Dec/2026:10:00:08 +0900] "GET /index.html HTTP/1.1" 200 512
EOF

t_case "the default N is 3, and equal numbers are in byte order of the addresses" \
	"$(printf '3 10.0.0.7\n2 192.168.1.20\n2 192.168.1.3\n[status 0]')" "$(out "$data/sample.log")"

t_case "N = 1" "$(printf '3 10.0.0.7\n[status 0]')" "$(out "$data/sample.log" 1)"

t_case "N larger than the number of clients prints all clients" \
	"$(printf '3 10.0.0.7\n2 192.168.1.20\n2 192.168.1.3\n1 172.16.5.9\n[status 0]')" "$(out "$data/sample.log" 10)"

# Equal numbers: byte order puts "10.0.0.10" before "10.0.0.9", and upper case before lower case.
printf 'b.example x\n10.0.0.9 x\nB.example x\n10.0.0.10 x\na.example x\n' > "$data/ties.log"
t_case "byte order for equal numbers" \
	"$(printf '1 10.0.0.10\n1 10.0.0.9\n1 B.example\n1 a.example\n1 b.example\n[status 0]')" "$(out "$data/ties.log" 5)"

: > "$data/empty.log"
t_case "an empty log prints nothing" "$(printf '\n[status 0]')" "$(out "$data/empty.log")"

printf '\n\n10.1.1.1 a\n\n10.1.1.1 b\n\n' > "$data/blank.log"
t_case "empty lines are ignored" "$(printf '2 10.1.1.1\n[status 0]')" "$(out "$data/blank.log")"

cp "$data/sample.log" "$data/access log with spaces.log"
t_case "a file name with spaces" "$(printf '3 10.0.0.7\n2 192.168.1.20\n[status 0]')" "$(out "$data/access log with spaces.log" 2)"

t_case "a log file that is not there: status 1, a message, no output" \
	"$(printf '\n[status 1]') message" "$(out "$data/not-there.log") $(errtext "$data/not-there.log")"

bad=""
for n in 0 -1 abc 1.5 "2 3"; do
	bad="$bad|$(out "$data/sample.log" "$n")|$(errtext "$data/sample.log" "$n")"
done
want=""
for n in 1 2 3 4 5; do want="$want|$(printf '\n[status 1]')|message"; done
t_case "a wrong N: status 1, a message, no output" "$want" "$bad"

t_case "a wrong number of arguments: status 1, a message, no output" \
	"$(printf '\n[status 1]') message $(printf '\n[status 1]') message" \
	"$(out) $(errtext) $(out "$data/sample.log" 2 extra) $(errtext "$data/sample.log" 2 extra)"

# 100000 lines, 500 clients. The first clients have many more lines than the last ones.
awk 'BEGIN { for (i = 0; i < 100000; i++) { c = int(500 * (i / 100000) * (i / 100000)); printf "10.%d.%d.%d - - [x] \"GET /p%d HTTP/1.1\" 200 %d\n", c % 5, int(c / 5), c % 3, i, i } }' > "$data/big.log"
start=$(date +%s)
big=$(out "$data/big.log" 2)
seconds=$(( $(date +%s) - start ))
expected_big=$(awk '{ n[$1]++ } END { for (a in n) print n[a], a }' "$data/big.log" | LC_ALL=C sort -k1,1nr -k2,2 | head -n 2)
if [ "$seconds" -lt 10 ]; then quick=yes; else quick="no: $seconds s"; fi
t_case "a log of 100000 lines in less than 10 seconds" "$(printf '%s\n[status 0]' "$expected_big") yes" "$big $quick"

if [ ! -f toptalkers.sh ]; then
	tools=missing
elif grep -v '^[[:space:]]*#' toptalkers.sh | grep -Eqw 'python[0-9.]*|perl|node|ruby|php'; then
	tools=other
else
	tools=permitted
fi
t_case "only bash and the permitted tools" "permitted" "$tools"

t_done
