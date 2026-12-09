. "$TASK_DIR/../../lib/env.sh"
need iverilog
need vvp
need node
# A design that does not compile gets no point.
if ! iverilog -g2012 -o bench_sim.vvp sat_counter.v "$TASK_DIR/hidden/tb.v" > bench_compile.log 2>&1; then
	tail -n 5 bench_compile.log >&2
	if [ -n "$SCORE_FILE" ]; then printf '0/10\n' > "$SCORE_FILE"; fi
	exit 1
fi
vvp -n bench_sim.vvp | node "$BENCH/lib/vscore.js" 10
