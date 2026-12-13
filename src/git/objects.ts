export class GitInputError extends Error {}

export function git(directory: string, args: readonly string[], problem: string, input?: Uint8Array) {
  try {
    const result = Bun.spawnSync(["git", "--no-replace-objects", ...args], {
      cwd: directory, stdin: input ?? "ignore", stderr: "pipe",
    });
    if (result.success) return result.stdout;
  } catch {
    throw new GitInputError(problem);
  }
  throw new GitInputError(problem);
}

const decoder = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true });

function decode(bytes: Uint8Array) {
  try {
    return decoder.decode(bytes);
  } catch {
    throw new GitInputError("Git returned invalid UTF-8.");
  }
}

export function gitText(directory: string, args: readonly string[], problem: string) {
  return decode(git(directory, args, problem));
}

export function fields(text: string) {
  if (!text) return [];
  if (!text.endsWith("\0")) throw new GitInputError("Git returned an incomplete path list.");
  return text.slice(0, -1).split("\0");
}

export function readBlobBytes(directory: string, ids: ReadonlySet<string>) {
  const blobs = new Map<string, Uint8Array>();
  if (!ids.size) return blobs;
  const input = new TextEncoder().encode([...ids].join("\n") + "\n");
  const problem = "Could not read the committed files.";
  const output = git(directory, ["cat-file", "--batch"], problem, input);
  let offset = 0;
  for (const id of ids) {
    const end = output.indexOf(10, offset);
    if (end < 0) throw new GitInputError(problem);
    const header = decode(output.subarray(offset, end));
    const match = /^([a-f0-9]+) blob (\d+)$/.exec(header);
    if (!match || match[1] !== id) throw new GitInputError(problem);
    const start = end + 1;
    const last = start + Number(match[2]);
    if (!Number.isSafeInteger(last) || output[last] !== 10) throw new GitInputError(problem);
    blobs.set(id, output.subarray(start, last));
    offset = last + 1;
  }
  if (offset !== output.length) throw new GitInputError(problem);
  return blobs;
}

export function readBlobs(directory: string, ids: ReadonlySet<string>) {
  const texts = new Map<string, string | undefined>();
  for (const [id, bytes] of readBlobBytes(directory, ids)) {
    try {
      texts.set(id, decoder.decode(bytes));
    } catch {
      texts.set(id, undefined);
    }
  }
  return texts;
}
