Write the bash script `toptalkers.sh`. It finds the clients with the most requests in a web server log.

Run: `bash toptalkers.sh <logfile> [N]`

Each line of the log starts with the client address, then a space, then other text. Example line:

    10.0.0.7 - - [09/Dec/2026:10:00:01 +0900] "GET /index.html HTTP/1.1" 200 512

Output: the N clients with the most lines (the default N is 3). One line for each client: the number of its lines, one space, the address. The highest number is first. Clients with equal numbers are in the order of their addresses as byte strings (use `LC_ALL=C` for the sort). Example:

    12 10.0.0.7
    5 192.168.1.20
    5 192.168.1.3

Rules:

- An output line has no space at its start or at its end.
- Empty lines of the log are ignored.
- When the log has fewer than N clients, print all of them. An empty log prints nothing.
- N must be a whole number of 1 or more.
- A wrong N, a wrong number of arguments, or a log file that cannot be read: print a message on standard error and nothing on standard output. The exit status is 1.
- The exit status is 0 when all is correct.
- The name of the log file can have spaces.
- Use only bash and these tools: `awk`, `sort`, `uniq`, `head`, `tail`, `cut`, `grep`, `sed`, `wc`, `tr`, `cat`. Do not use Python, Perl, Node.js or other languages.
- A log of 100000 lines must take less than 10 seconds.

The file `sample.log` has a small example log.
