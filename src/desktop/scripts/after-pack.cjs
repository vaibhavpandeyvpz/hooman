const { execFileSync } = require("node:child_process");
const path = require("node:path");

// Packaging can filter native dependencies or npm out of the staged tree.
// Check the copied runtime before creating an installer.
module.exports = async ({ appOutDir, packager }) => {
  const resources = packager.getResourcesDir(appOutDir);
  // Linux builds node-pty from source. Load the packaged copy so a skipped
  // install script or a missing native binary fails before installer creation.
  if (process.platform === "linux") {
    require(
      path.join(resources, "app.asar.unpacked", "node_modules", "node-pty"),
    );
  }
  const runtime = path.join(resources, "runtime");
  execFileSync(
    process.execPath,
    [path.join(__dirname, "verify-runtime.mjs"), runtime],
    { stdio: "inherit" },
  );
};
