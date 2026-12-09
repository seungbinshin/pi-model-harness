# Hidden test of t2-sh-archive. It runs in the work directory.
. "$BENCH/lib/t.sh"
t_plan 8

root=$(mktemp -d)
trap 'rm -rf "$root"' EXIT
now=$(date +%s)

# mk <file> <days> [seconds]: a file whose age is <days> days and <seconds> more (default: one hour more).
mk() {
	mkdir -p "$(dirname "$1")"
	echo data > "$1"
	touch -d "@$((now - $2 * 86400 - ${3:-3600}))" "$1"
}
# month <days>: the month directory of a file made by "mk <file> <days>".
month() {
	date -d "@$((now - $1 * 86400 - ${2:-3600}))" +%Y-%m
}
# out <arguments...>: standard output of the script, with "[status N]" as the last line.
out() {
	local text status
	text=$(bash archive.sh "$@" 2>/dev/null)
	status=$?
	printf '%s\n[status %s]' "$text" "$status"
}
# errtext <arguments...>: "message" when the script wrote to standard error, else "silent".
errtext() {
	if [ -n "$(bash archive.sh "$@" 2>&1 >/dev/null)" ]; then echo message; else echo silent; fi
}
# tree <dir>: the files under a directory, sorted, one for each line.
tree() {
	if [ -d "$1" ]; then (cd "$1" && find . -type f | LC_ALL=C sort); fi
}

# 1. What the script did before: names without spaces, ages that are not at the limit.
s=$root/one/src
d=$root/one/dest
mk "$s/old.log" 10
mk "$s/older.log" 70
mk "$s/new.log" 1
mk "$s/notes.txt" 30
mk "$s/app.log.bak" 30
mk "$s/sub/inner.log" 30
before=$(stat -c %Y "$s/old.log")
result=$(out "$s" "$d" 5)
after=$(stat -c %Y "$d/$(month 10)/old.log" 2>/dev/null)
t_case "old files go to the directory of their month, other files stay, the time of a file is kept" \
	"$(printf 'moved 2 files\n[status 0]')|$(printf './%s/old.log\n./%s/older.log' "$(month 10)" "$(month 70)" | LC_ALL=C sort)|$(printf './app.log.bak\n./new.log\n./notes.txt\n./sub/inner.log')|$before" \
	"$result|$(tree "$d")|$(tree "$s")|$after"

# 2. The limit: an age of exactly <days> days is moved, one hour less is not.
s=$root/two/src
d=$root/two/dest
mk "$s/at-limit.log" 7 60
mk "$s/below-limit.log" 7 -3600
mk "$s/zero.log" 0 60
result=$(out "$s" "$d" 7)
result0=$(out "$s" "$d" 0)
t_case "a file that is exactly <days> days old is moved; <days> 0 moves every log file" \
	"$(printf 'moved 1 files\n[status 0]')|$(printf 'moved 2 files\n[status 0]')|" \
	"$result|$result0|$(tree "$s")"

# 3. File names with spaces.
s=$root/three/src
d=$root/three/dest
mk "$s/my app.log" 9
mk "$s/a  b   c.log" 9
mk "$s/plain.log" 9
result=$(out "$s" "$d" 5)
t_case "file names with spaces" \
	"$(printf 'moved 3 files\n[status 0]')|$(printf './%s/a  b   c.log\n./%s/my app.log\n./%s/plain.log' "$(month 9)" "$(month 9)" "$(month 9)")|" \
	"$result|$(tree "$d")|$(tree "$s")"

# 4. A source directory with spaces.
s="$root/four/my logs"
d=$root/four/dest
mk "$s/x.log" 9
result=$(out "$s" "$d" 5)
t_case "a source directory with spaces" "$(printf 'moved 1 files\n[status 0]')|./$(month 9)/x.log" "$result|$(tree "$d")"

# 5. A destination directory with spaces.
s=$root/five/src
d="$root/five/old logs/2nd level"
mk "$s/x.log" 9
result=$(out "$s" "$d" 5)
t_case "a destination directory with spaces" "$(printf 'moved 1 files\n[status 0]')|./$(month 9)/x.log" "$result|$(tree "$d")"

# 6. A source directory that is not there.
d=$root/six/dest
t_case "a source directory that is not there: status 1, a message, no output" \
	"$(printf '\n[status 1]') message" "$(out "$root/six/not-there" "$d" 5) $(errtext "$root/six/not-there" "$d" 5)"

# 7. A wrong <days> value. No file is moved.
s=$root/seven/src
d=$root/seven/dest
mk "$s/x.log" 400
got=""
for days in abc -1 1.5 "3 4"; do got="$got|$(out "$s" "$d" "$days")|$(errtext "$s" "$d" "$days")"; done
want=""
for n in 1 2 3 4; do want="$want|$(printf '\n[status 1]')|message"; done
t_case "a wrong <days> value: status 1, a message, no output, no file moved" "$want|./x.log" "$got|$(tree "$s")"

# 8. A wrong number of arguments. No file is moved.
s=$root/eight/src
d=$root/eight/dest
mk "$s/x.log" 400
t_case "a wrong number of arguments: status 1, a message, no output, no file moved" \
	"$(printf '\n[status 1]') message $(printf '\n[status 1]') message $(printf '\n[status 1]') message|./x.log" \
	"$(out "$s" "$d") $(errtext "$s" "$d") $(out "$s" "$d" 5 extra) $(errtext "$s" "$d" 5 extra) $(out) $(errtext)|$(tree "$s")"

t_done
