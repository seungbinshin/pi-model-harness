# The reference solution is the original files of the project.
project="$TASK_DIR/../../projects/sensorlog"
for file in units.py stats.py reader.py; do cp "$project/sensorlog/$file" "sensorlog/$file"; done
for file in test_units.py test_stats.py test_reader.py test_cli.py; do cp "$project/tests/$file" "tests/$file"; done
