# The reference solution is the original files of the project.
project="$TASK_DIR/../../projects/sensorlog"
cp "$project/sensorlog/cli.py" sensorlog/cli.py
cp "$project/sensorlog/report.py" sensorlog/report.py
cp "$project/sensorlog/resample.py" sensorlog/resample.py
cp "$project/tests/test_resample.py" tests/test_resample.py
