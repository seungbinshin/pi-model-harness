. "$TASK_DIR/../../lib/env.sh"
need node
PY=$(bench_python) || exit 97
cp -R "$BENCH/projects/sensorlog/." .
node "$BENCH/lib/edit.js" "$TASK_DIR/edits.json"
# Files that only this task has.
if [ -d "$TASK_DIR/start" ]; then cp -R "$TASK_DIR/start/." .; fi
