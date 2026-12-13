import * as v from "valibot";
import { section } from "../settings";

export const packageName = v.pipe(v.string(), v.regex(/^(?:@[a-z\d._~-]+\/)?[a-z\d._~-]+$/i, "Use a package name such as @org/tool."));
export const advisoryId = v.pipe(v.string(), v.regex(/^[a-z\d][a-z\d._-]*$/i, "Use the advisory ID without spaces."));
const calendarDate = "Use a valid date in YYYY-MM-DD format.";
const acknowledgement = v.strictObject({
  package: packageName,
  id: advisoryId,
  expiresOn: v.pipe(v.string(), v.isoDate(calendarDate), v.check(value => {
    const date = new Date(value);
    return Number.isFinite(date.valueOf()) && date.toISOString().slice(0, 10) === value;
  }, calendarDate)),
  reason: v.pipe(v.string(), v.regex(/\S/u, "Give a reason for accepting this advisory.")),
});
export const advisories = section({
  acknowledgements: v.exactOptional(v.pipe(
    v.array(acknowledgement),
    v.check(items => new Set(items.map(advisoryKey)).size === items.length,
      "Acknowledge each package and advisory pair only once."),
  )),
});

export type Acknowledgement = v.InferOutput<typeof acknowledgement>;
export type Advisory = Pick<Acknowledgement, "package" | "id">;

export function advisoryKey(item: Advisory) {
  return item.package + ":" + item.id;
}
