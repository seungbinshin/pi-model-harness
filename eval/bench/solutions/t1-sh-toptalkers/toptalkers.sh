#!/usr/bin/env bash
# The N clients with the most lines in a web server log. Usage: bash toptalkers.sh <logfile> [N]

if [ "$#" -lt 1 ] || [ "$#" -gt 2 ]; then
	echo "usage: toptalkers.sh <logfile> [N]" >&2
	exit 1
fi
log=$1
n=${2-3}
case $n in
	'' | *[!0-9]*)
		echo "toptalkers.sh: N must be a whole number of 1 or more" >&2
		exit 1
		;;
esac
if [ "$((10#$n))" -lt 1 ]; then
	echo "toptalkers.sh: N must be a whole number of 1 or more" >&2
	exit 1
fi
if [ ! -f "$log" ] || [ ! -r "$log" ]; then
	echo "toptalkers.sh: cannot read $log" >&2
	exit 1
fi

awk 'NF > 0 { count[$1]++ } END { for (address in count) print count[address], address }' "$log" |
	LC_ALL=C sort -k1,1nr -k2,2 |
	head -n "$((10#$n))"
