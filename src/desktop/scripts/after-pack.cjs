const { execFileSync } = require("node:child_process");
const path = require("node:path");

// Packaging can filter native dependencies or npm out of the staged tree.
// Check the copied runtime before creating an installer.
module.exports = async ({ appOutDir, packager }) => {
  const runtime = path.join(packager.getResourcesDir(appOutDir), "runtime");
  execFileSync(
    process.execPath,
    [path.join(__dirname, "verify-runtime.mjs"), runtime],
    { stdio: "inherit" },
  );
};
