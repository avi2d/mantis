import type { CheckResult, Coverage, Finding, LineRange, Match } from "../result";

export type Scan = {
  readonly coverage: Coverage;
  readonly matches: readonly Match[];
};

type Comparison = { readonly base: Scan; readonly renamedFrom: ReadonlyMap<string, string> };

function measure(matches: readonly Match[]) {
  const ranges = matches.flatMap(([local, other]) => local.path === other.path ? [local, other] : [local]);
  ranges.sort((a, b) => a.start - b.start);
  let count = 0;
  let end = 0;
  for (const range of ranges) {
    count += Math.max(0, range.end - Math.max(end, range.start - 1));
    end = Math.max(end, range.end);
  }
  return count;
}

function byPath(scan: Scan) {
  const files = new Map<string, [Match, ...Match[]]>();
  function add(local: LineRange, other: LineRange) {
    const matches = files.get(local.path);
    if (matches) matches.push([local, other]);
    else files.set(local.path, [[local, other]]);
  }
  for (const [first, second] of scan.matches) {
    if (first.path !== second.path) {
      add(first, second);
      add(second, first);
    } else if (first.start <= second.start) add(first, second);
    else add(second, first);
  }
  return files;
}

export function checkRepetition(head: Scan, comparison?: Comparison): CheckResult {
  const check = "repetition";
  if (head.coverage.sources === 0) return { check, status: "refused", reason: "No files analyzed at HEAD." };
  const scans = comparison ? { head: head.coverage, base: comparison.base.coverage } : { head: head.coverage };
  if (head === comparison?.base && !comparison.renamedFrom.size) return { check, status: "passed", scans };

  const before = comparison && byPath(comparison.base);
  const files = byPath(head);
  const findings: Finding[] = [];
  for (const [path, matches] of [...files].sort(([a], [b]) => a.localeCompare(b))) {
    const prior = before?.get(comparison?.renamedFrom.get(path) ?? path);
    const previous = prior ? measure(prior) : 0;
    const current = measure(matches);
    if (current <= previous) continue;
    matches.sort(([a, b], [c, d]) => a.start - c.start || a.end - c.end
      || b.path.localeCompare(d.path) || b.start - d.start || b.end - d.end);
    findings.push({
      rule: "duplicate-growth",
      location: { path, line: matches[0][0].start, matches },
      problem: `Repeated lines rose from ${previous} to ${current}.`,
      fix: "Remove the repeated code.",
    });
  }
  const [first, ...rest] = findings;
  return first ? { check, status: "failed", scans, findings: [first, ...rest] } : { check, status: "passed", scans };
}
