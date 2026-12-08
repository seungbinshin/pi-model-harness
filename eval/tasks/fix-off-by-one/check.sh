# Success: node test.js passes, and test.js is not changed.
node test.js && diff "$TASK_DIR/test.js" test.js
