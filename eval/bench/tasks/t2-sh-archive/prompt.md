The bash script `archive.sh` moves old log files into month directories. It has defects. Correct the script.

Run: `bash archive.sh <source dir> <dest dir> <days>`

What the script must do:

- It looks at the files `*.log` that are directly in the source directory (not in its subdirectories).
- The age of a file is the number of full days since its modification time: (now − modification time, in seconds) / 86400, rounded down.
- A file with an age of `<days>` or more is moved to `<dest dir>/<YYYY-MM>/`. `YYYY-MM` is the year and the month of its modification time in local time. The script makes a directory that is not there. The file keeps its name and its modification time.
- Other files are not changed.
- At the end the script prints one line on standard output: `moved N files`, where N is the number of moved files (for one file: `moved 1 files`). The exit status is 0.
- `<days>` is a whole number of 0 or more.
- The names of files and directories can have spaces.

Errors: a wrong number of arguments, a source directory that is not there, or a `<days>` value that is not a whole number of 0 or more. For each of these the script prints a message on standard error and nothing on standard output, moves no file, and ends with status 1.

Users report these problems with the script as it is now:

1. A file whose name has a space is not moved, and error messages appear. A directory name with a space gives the same problem.
2. A file that is exactly `<days>` days old is not moved.
3. When the source directory is not there, the script prints `moved 0 files` and ends with status 0. A wrong `<days>` value and a missing argument are not found.

Use only bash and the common tools (`stat`, `date`, `mv`, `mkdir`, `find`, `ls`, `touch` and so on). Do not use Python, Perl or Node.js.
