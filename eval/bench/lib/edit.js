// Applies the edits of a task to the copy of a project. Usage, in the work directory: node edit.js <edits.json>
// The file is a list. An entry is one of:
//   { "file": "<path>", "find": "<text>", "put": "<text>" }   the text must be in the file exactly one time
//   { "remove": "<path>" }                                     the file or directory must be there
// A problem stops the script with a message and exit status 1: a setup that did not change the project is a defect of the task.
const fs = require("node:fs");

function stop(message) {
  console.error(`edit.js: ${message}`);
  process.exit(1);
}

if (process.argv.length !== 3) stop("usage: node edit.js <edits.json>");
let edits;
try {
  edits = JSON.parse(fs.readFileSync(process.argv[2], "utf8"));
} catch (error) {
  stop(`${process.argv[2]}: ${error.message}`);
}
if (!Array.isArray(edits)) stop(`${process.argv[2]}: the file must be a list`);

edits.forEach((edit, index) => {
  const where = `entry ${index + 1}`;
  if (typeof edit.remove === "string") {
    if (!fs.existsSync(edit.remove)) stop(`${where}: ${edit.remove} is not there`);
    fs.rmSync(edit.remove, { recursive: true });
    return;
  }
  if (typeof edit.file !== "string" || typeof edit.find !== "string" || typeof edit.put !== "string") stop(`${where}: needs "file", "find" and "put", or "remove"`);
  let text;
  try {
    text = fs.readFileSync(edit.file, "utf8");
  } catch (error) {
    stop(`${where}: ${edit.file} cannot be read (${error.code})`);
  }
  const count = text.split(edit.find).length - 1;
  if (count !== 1) stop(`${where}: the text to find is in ${edit.file} ${count} times, not one time`);
  fs.writeFileSync(edit.file, text.replace(edit.find, () => edit.put));
});
