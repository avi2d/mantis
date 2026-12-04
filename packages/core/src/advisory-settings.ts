import { Schema } from "effect";

export const PackageName = Schema.String.check(Schema.isPattern(/^(?:@[a-z\d._~-]+\/)?[a-z\d._~-]+$/i));
export const AdvisoryId = Schema.String.check(Schema.isPattern(/^[a-z\d][a-z\d._-]*$/i));

const DateOnly = Schema.String.check(
  Schema.isPattern(/^\d{4}-\d{2}-\d{2}$/),
  Schema.makeFilter((input: string) => {
    const date = new Date(`${input}T00:00:00.000Z`);
    return (Number.isFinite(date.valueOf()) && date.toISOString().slice(0, 10) === input) || "Use a valid UTC date.";
  }),
);
const Acknowledgement = Schema.Struct({
  package: PackageName,
  id: AdvisoryId,
  expiresOn: DateOnly,
  reason: Schema.String.check(Schema.isPattern(/\S/u)),
});
export type Acknowledgement = typeof Acknowledgement.Type;

export function advisoryKey({ package: name, id }: Pick<Acknowledgement, "package" | "id">): string {
  return `${name}:${id}`;
}

export const AdvisorySettings = Schema.Struct({
  acknowledgements: Schema.optionalKey(Schema.Array(Acknowledgement).check(Schema.makeFilter(
    (entries: readonly Acknowledgement[]) => new Set(entries.map(advisoryKey)).size === entries.length
      || "Use one acknowledgement per package and advisory ID.",
  ))),
});
