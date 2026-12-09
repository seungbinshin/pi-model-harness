. "$TASK_DIR/../../lib/env.sh"
need node
cp -R "$BENCH/projects/stockroom/." .
node "$BENCH/lib/edit.js" "$TASK_DIR/edits.json"
# Files that only this task has.
if [ -d "$TASK_DIR/start" ]; then cp -R "$TASK_DIR/start/." .; fi
