# sum.js has an off-by-one error: the loop does not add the last element.
cat > sum.js <<'JS'
function sum(values) {
	let total = 0;
	for (let i = 0; i < values.length - 1; i++) total += values[i];
	return total;
}
module.exports = sum;
JS
cp "$TASK_DIR/test.js" test.js
