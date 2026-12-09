#!/usr/bin/env bash
# Moves old log files into month directories.
# Usage: bash archive.sh <source dir> <dest dir> <days>

if [ "$#" -ne 3 ]; then
  echo "usage: archive.sh <source dir> <dest dir> <days>" >&2
  exit 1
fi
src=$1
dest=$2
days=$3

case $days in
  '' | *[!0-9]*)
    echo "archive.sh: <days> must be a whole number of 0 or more" >&2
    exit 1
    ;;
esac
if [ ! -d "$src" ]; then
  echo "archive.sh: the source directory $src is not there" >&2
  exit 1
fi

now=$(date +%s)
count=0
for file in "$src"/*.log; do
  [ -f "$file" ] || continue
  mtime=$(stat -c %Y "$file")
  age=$(( (now - mtime) / 86400 ))
  if [ "$age" -ge "$((10#$days))" ]; then
    month=$(date -d "@$mtime" +%Y-%m)
    mkdir -p "$dest/$month"
    mv "$file" "$dest/$month/"
    count=$((count + 1))
  fi
done
echo "moved $count files"
