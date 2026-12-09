. "$TASK_DIR/../../lib/env.sh"
PY=$(bench_python) || exit 97
"$PY" "$TASK_DIR/hidden/test.py"
