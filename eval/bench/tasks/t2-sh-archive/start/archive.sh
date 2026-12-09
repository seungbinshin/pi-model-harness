#!/usr/bin/env bash
# Moves old log files into month directories.
# Usage: bash archive.sh <source dir> <dest dir> <days>

src=$1
dest=$2
days=$3

now=$(date +%s)
count=0
for file in $(ls $src/*.log 2>/dev/null); do
  mtime=$(stat -c %Y $file)
  age=$(( (now - mtime) / 86400 ))
  if [ $age -gt $days ]; then
    month=$(date -d @$mtime +%Y-%m)
    mkdir -p $dest/$month
    mv $file $dest/$month/
    count=$((count + 1))
  fi
done
echo "moved $count files"
