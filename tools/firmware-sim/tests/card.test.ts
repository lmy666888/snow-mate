import assert from "node:assert/strict";
import test from "node:test";
import { compare, parseTrace } from "../src/analyse";
import { formattedSectors, readFiles, SECTOR } from "../src/fat32";
import { carvingInput, FIELDS } from "../src/input";
import { cardAt, type Write } from "../src/journal";

test("a freshly formatted card has no files", () => {
  assert.deepEqual(readFiles(cardAt(formattedSectors(), [])), []);
});

test("a cut keeps finished writes, tears the running one, drops the rest", () => {
  const fill = (v: number) => new Uint8Array(SECTOR).fill(v),
    writes: Write[] = [
      { startUs: 0, endUs: 100, sector: 9, data: fill(1) },
      { startUs: 200, endUs: 300, sector: 9, data: fill(2) },
      { startUs: 400, endUs: 500, sector: 10, data: fill(3) },
    ],
    card = cardAt(new Map(), writes, 250),
    sector = card(9);
  assert.equal(card.torn, 1);
  assert.equal(sector[0], 2);
  assert.equal(sector[SECTOR - 1], 1);
  assert.equal(card(10)[0], 0);
  assert.equal(cardAt(new Map(), writes)(10)[0], 3);
});

test("the comparison finds a shifted, a changed and a missing sample", () => {
  const input = carvingInput(20),
    from = 40,
    keep = Array.from({ length: 3000 }, (_, i) => i).filter((i) => i !== 2500),
    log = {
      count: keep.length,
      sequence: Uint32Array.from(keep),
      raw: Int16Array.from(
        keep.flatMap((i) => [
          ...input.subarray((from + i) * FIELDS, (from + i) * FIELDS + 6),
        ]),
      ),
      temperature: Int16Array.from(
        keep.map((i) => input[(from + i) * FIELDS + 6]),
      ),
      timestampUs: Float64Array.from(keep.map((i) => i * 5000)),
    } as unknown as Parameters<typeof compare>[0];
  const good = compare(log, input);
  assert.equal(good.firstInput, from);
  assert.equal(good.wrongValues, 0);
  assert.equal(good.missing, 1);
  log.raw[2900 * 6] ^= 1;
  assert.equal(compare(log, input).wrongValues, 1);
  // Numbered as if the sample had not been lost: all later ones are wrong.
  log.sequence.forEach((_, i) => (log.sequence[i] = i));
  assert.ok(compare(log, input).wrongValues > 400);
});

test("the trace is read", () => {
  const trace = parseTrace("# 2.000 press 0\n2.005 1 3 0 1 7 0\n= dropped 4\n");
  assert.deepEqual(trace.marks, [{ t: 2, action: "press", value: 0 }]);
  assert.equal(trace.points[0].fifo, 3);
  assert.equal(trace.stats.dropped, 4);
});
