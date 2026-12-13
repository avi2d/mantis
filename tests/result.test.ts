import { expectTypeOf, test } from "bun:test";
import type { CheckResult, Run } from "../src/result";

test("a failure cannot claim a violation without a finding", () => {
  expectTypeOf<{ check: string; status: "failed"; findings: [] }>().not.toExtend<CheckResult>();
});

test("neither a skip nor a refusal can omit its reason", () => {
  expectTypeOf<{ check: string; status: "skipped" }>().not.toExtend<CheckResult>();
  expectTypeOf<{ check: string; status: "refused" }>().not.toExtend<CheckResult>();
});

test("a pass cannot carry findings from a failed check", () => {
  type Failure = Extract<CheckResult, { status: "failed" }>;
  expectTypeOf<{ check: string; status: "passed"; findings: Failure["findings"] }>().not.toExtend<CheckResult>();
});

test("an empty selection cannot stand in for a completed run", () => {
  expectTypeOf<[]>().not.toExtend<Run>();
});
