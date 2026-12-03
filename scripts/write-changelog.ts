import { version } from "../package.json";

const changelog = Bun.file("CHANGELOG.md");
const before = await changelog.text();
const firstSection = before.indexOf("\n## ");
if (version === "0.0.0") {
  await changelog.write(firstSection === -1 ? before : `${before.slice(0, firstSection).trimEnd()}\n`);
  process.exit(0);
}
const firstRelease = firstSection === -1;
try {
  if (firstRelease) {
    // Checks needs a newer recorded version to omit the unreleased 0.0.0.
    const date = new Date().toISOString().slice(0, 10);
    await changelog.write(`${before.trimEnd()}\n\n## ${version}\n\nReleased ${date}.\n`);
  }
  const writer = Bun.spawn([process.execPath, "x", "checks-changelog"], { stdout: "inherit", stderr: "inherit" });
  const exit = await writer.exited;
  if (exit !== 0) throw new Error(`checks-changelog exited with ${exit}`);
} catch (error) {
  if (firstRelease) await changelog.write(before);
  throw error;
}
