import * as v from "valibot";
import { ScannerError } from "./pinned";

const term = v.pipe(v.string(), v.regex(/\S/u), v.regex(/^[^\p{Cc}]+$/u));
const terms = v.exactOptional(v.array(term));
const address = v.pipe(
  v.string(),
  v.regex(/^\d{1,3}(?:\.\d{1,3}){3}(?:\/\d{1,2})?$/),
  v.transform(text => {
    const [ip = "", bits = "32"] = text.split("/");
    return { octets: ip.split(".").map(Number), prefix: Number(bits) };
  }),
  v.check(({ octets, prefix }) => prefix <= 32 && octets.every(value => value <= 255)),
);
const pack = v.pipe(v.string(), v.parseJson(), v.strictObject({
  names: terms,
  domains: terms,
  hosts: terms,
  runners: terms,
  ipRanges: v.exactOptional(v.array(address)),
}));

function termPattern(text: string) {
  const value = text.trim();
  const pattern = value.split(/[\s\p{Zs}]+/u)
    .map(word => word.replace(/[\\^$.*+?()[\]{}|]/g, "\\$&"))
    .join("[\\s\\p{Zs}]+");
  // RE2 only recognizes ASCII word boundaries.
  return (/^\w/.test(value) ? "\\b" : "") + pattern + (/\w$/.test(value) ? "\\b" : "");
}

function rangePattern({ octets, prefix }: v.InferOutput<typeof address>) {
  const pattern = octets.map((octet, index) => {
    const fixed = prefix - 8 * index;
    if (fixed >= 8) return String(octet);
    if (fixed <= 0) return "(?:25[0-5]|2[0-4][0-9]|1[0-9][0-9]|[1-9]?[0-9])";
    const count = 2 ** (8 - fixed);
    const start = octet - octet % count;
    return "(?:" + Array.from({ length: count }, (_, n) => start + n).join("|") + ")";
  });
  return "\\b" + pattern.join("\\.") + "\\b";
}

export function privatePolicy(source: string) {
  const parsed = v.safeParse(pack, source);
  if (!parsed.success) throw new ScannerError("Supply a valid private pack as JSON on standard input.");
  const { names, domains, hosts, runners, ipRanges } = parsed.output;
  const patterns = {
    "private-name": names?.map(termPattern),
    "private-domain": domains?.map(termPattern),
    "private-host": hosts?.map(termPattern),
    "private-runner": runners?.map(termPattern),
    "private-ip-range": ipRanges?.map(rangePattern),
  };
  const rules = Object.entries(patterns).flatMap(([id, entries]) => {
    if (!entries?.length) return [];
    const regex = "(?i)(?:" + entries.join("|") + ")";
    return ["[[rules]]", "id = " + JSON.stringify(id), "regex = " + JSON.stringify(regex)];
  });
  if (!rules.length) throw new ScannerError("List at least one private term or IPv4 range.");
  const privatePath = new RegExp(Object.values(patterns).flatMap(values => values ?? []).join("|"), "iu");
  return { rules: rules.join("\n") + "\n", privatePath };
}
