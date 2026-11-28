#!/bin/sh
set -eu

root=$(CDPATH='' cd -- "$(dirname -- "$0")/.." && pwd -P)
temp=$(CDPATH='' cd -- "${TMPDIR:-/tmp}" && pwd -P)
case "$temp/" in
  "$root/"*) echo "Browser pack check needs a TMPDIR outside the workspace." >&2; exit 1 ;;
esac

scratch=$(mktemp -d "$temp/mantis-browser.XXXXXX")
trap 'rm -rf -- "$scratch"' EXIT
trap 'exit 1' HUP INT TERM

archive="$scratch/browser.tgz"
(cd "$root/packages/browser" && bun pm pack --filename "$archive")
mkdir "$scratch/consumer"
printf '%s\n' '{"name":"mantis-browser-pack-consumer","private":true}' > "$scratch/consumer/package.json"
cat > "$scratch/consumer/import.ts" <<'TS'
import "@avi2dg/mantis-browser";
import { realpathSync } from "node:fs";
import { fileURLToPath } from "node:url";

const entry = realpathSync(fileURLToPath(import.meta.resolve("@avi2dg/mantis-browser")));
const installed = fileURLToPath(new URL("./node_modules/@avi2dg/mantis-browser/", import.meta.url));
if (!entry.startsWith(installed)) throw new Error("Browser resolved outside the consumer's installed package");
console.log("Imported @avi2dg/mantis-browser from its tarball in an outside-workspace consumer.");
TS

(
  cd "$scratch/consumer"
  bun add "$archive"
  bun --no-install import.ts
)
