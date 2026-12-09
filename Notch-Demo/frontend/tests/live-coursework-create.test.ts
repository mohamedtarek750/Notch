import { test } from "node:test";
import assert from "node:assert/strict";
import { instructorDataKind } from "@/features/instructor/live/data-kind";
import { liveCreateState } from "@/features/instructor/coursework/create-model";

test("the live create-coursework page is marked as real data, not sample data", () => {
  assert.equal(instructorDataKind("/instructor/courses/C2D6C5370/coursework/create"), "real");
  assert.equal(instructorDataKind("/instructor/courses/C2D6C5370/coursework"), "real");
  assert.equal(instructorDataKind("/instructor/coursework"), null);
  assert.equal(instructorDataKind("/instructor/calendar"), "simulated");
  assert.equal(instructorDataKind("/instructor/courses/C2D6C5370/coursework/create/extra"), "simulated");
});

test("the live create page uses the instructor's API courses and waits for the matching selection", () => {
  const taught = ["C2D6C5370", "CET351"];
  assert.equal(liveCreateState(taught, "C2D6C5370", "C2D6C5370"), "ready");
  assert.equal(liveCreateState(taught, "CET351", "C2D6C5370"), "selecting");
  assert.equal(liveCreateState(taught, undefined, "C2D6C5370"), "selecting");
  assert.equal(liveCreateState(taught, "CET351", "python-101"), "missing");
});
