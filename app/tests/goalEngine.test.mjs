import test from "node:test";
import assert from "node:assert/strict";
import { analyzeGoals, scenarioSavings } from "../src/lib/goalEngine.ts";

const NOW = new Date("2026-12-01T12:00:00Z").getTime();

const GOALS = [
  { id: "g1", name: "Emergency", target: 12000, saved: 0, date: "2027-06-01", priority: "Essential" },
  { id: "g2", name: "Vacation", target: 6000, saved: 0, date: "2027-06-01", priority: "Flexible" },
];

test("analyzeGoals funds Essential before Flexible and applies extendFlexible and extraMonthly once", () => {
  const base = analyzeGoals(GOALS, 2000, NOW);
  assert.equal(base.plans[0].name, "Emergency");
  assert.equal(base.plans[0].funded, true);
  assert.equal(base.plans[1].funded, false);
  assert.ok(base.conflicts.length >= 1);

  const sim = analyzeGoals(GOALS, 2000, NOW, { extraMonthly: 1000, extendFlexible: 12 });
  assert.equal(sim.available, 3000);
  assert.equal(sim.plans[1].months, 19);
  assert.ok(sim.plans[1].months > base.plans[1].months);
  assert.equal(sim.onTrack, true);
});

test("scenarioSavings adds spend cut and extra monthly savings", () => {
  assert.equal(scenarioSavings(10000, 4000, 1000, { cutPercent: 25, extraMonthly: 500 }), 6500);
});
