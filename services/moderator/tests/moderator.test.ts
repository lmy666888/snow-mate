import assert from "node:assert/strict";
import test from "node:test";
import jpeg from "jpeg-js";
import { cleanImage, hasMetadata, readHeader } from "../src/images.ts";
import { classify } from "../src/pipeline.ts";
import { localClassifiers } from "../src/rules.ts";
import type { Classifier } from "../src/types.ts";
const found = async (text: string, images: Uint8Array[] = []) =>
  (await classify({ kind: "post", text, images }, localClassifiers)).map(
    (f) => `${f.category}:${f.action}`,
  );
/** Left half red, right half blue. A generated colour field, not a photograph. */
function sample(width = 40, height = 20) {
  const data = Buffer.alloc(width * height * 4, 255);
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++)
      data.set(x < width / 2 ? [220, 0, 0] : [0, 0, 220], (y * width + x) * 4);
  return new Uint8Array(jpeg.encode({ data, width, height }, 95).data);
}
/** Adds an EXIF block with an orientation and a marker text where a position would be. */
function withExif(image: Uint8Array, orientation: number) {
  const body = Buffer.alloc(80);
  body.write("Exif\0\0", 0, "latin1");
  body.write("II*\0", 6, "latin1");
  body.writeUInt32LE(8, 10);
  body.writeUInt16LE(1, 14);
  body.writeUInt16LE(0x0112, 16);
  body.writeUInt16LE(3, 18);
  body.writeUInt32LE(1, 20);
  body.writeUInt16LE(orientation, 24);
  body.write("GPS-PLACEHOLDER", 40, "latin1");
  const head = Buffer.from([0xff, 0xe1, 0, body.length + 2]);
  return new Uint8Array(
    Buffer.concat([image.subarray(0, 2), head, body, image.subarray(2)]),
  );
}
test("text rules name a category and never allow anything", async () => {
  assert.deepEqual(
    await found("Lovely groomers at Stowe, 2026-12-23, 3 runs"),
    [],
  );
  assert.deepEqual(await found("write to rider@example.com"), [
    "contact_info:limit",
  ]);
  assert.deepEqual(await found("call 802 555 0100 22"), ["contact_info:limit"]);
  assert.deepEqual(await found("加我微信"), ["contact_info:limit"]);
  assert.deepEqual(await found("ＧＵＡＲＡＮＴＥＥＤ  returns"), [
    "scam:review",
  ]);
  assert.deepEqual(await found("we ducked the rope"), [
    "dangerous_riding:review",
  ]);
  assert.deepEqual(await found("The run is closed today"), []);
  assert.deepEqual(await found("最近不想活了"), ["self_harm:review"]);
  assert.deepEqual(await found("no\u200bbody wants you here"), [
    "harassment:review",
  ]);
  for (const c of [
    "sexual",
    "nonconsensual",
    "child_safety",
    "hate",
    "violence",
  ])
    assert.deepEqual(await found(`[test:${c}]`), [`${c}:review`]);
});
test("every picture needs a person", async () => {
  assert.deepEqual(await found("", [sample()]), ["unchecked_image:review"]);
});
test("a classifier that fails, hangs or answers nonsense is an error, not a pass", async () => {
  const subject = { kind: "post" as const, text: "x", images: [] };
  const make = (check: Classifier["check"]): Classifier[] => [
    { name: "ok", check: async () => [] },
    { name: "bad", check },
  ];
  await assert.rejects(
    classify(
      subject,
      make(async () => {
        throw new Error("down");
      }),
    ),
  );
  await assert.rejects(
    classify(
      subject,
      make(() => new Promise(() => {})),
      30,
    ),
    /timed out/,
  );
  await assert.rejects(
    classify(
      subject,
      make(async () => [
        { category: "fine", action: "allow", rule: "" } as never,
      ]),
    ),
  );
  await assert.rejects(
    classify(
      subject,
      make(async () => undefined as never),
    ),
  );
  await assert.rejects(classify(subject, []));
});
test("a picture is encoded again without metadata and turned upright", async () => {
  const original = withExif(sample(), 6);
  assert.equal(readHeader(original).orientation, 6);
  assert.ok(hasMetadata(original));
  const clean = await cleanImage(original);
  assert.ok(!hasMetadata(clean.bytes));
  assert.ok(!Buffer.from(clean.bytes).includes("GPS-PLACEHOLDER"));
  assert.deepEqual([clean.width, clean.height], [20, 40]);
  const { data } = jpeg.decode(clean.bytes);
  const at = (x: number, y: number) => data.subarray((y * 20 + x) * 4);
  assert.ok(at(10, 5)[0] > 150 && at(10, 5)[2] < 90, "red at the top");
  assert.ok(at(10, 35)[2] > 150 && at(10, 35)[0] < 90, "blue at the bottom");
});
test("all eight orientations end with the stored first pixel in the right corner", async () => {
  // Corner of the upright picture that holds the red left half's top corner.
  const red: Record<number, [number, number]> = {
    1: [0, 0],
    2: [1, 0],
    3: [1, 1],
    4: [0, 1],
    5: [0, 0],
    6: [1, 0],
    7: [1, 1],
    8: [0, 1],
  };
  for (const [orientation, [cx, cy]] of Object.entries(red)) {
    const clean = await cleanImage(withExif(sample(), Number(orientation)));
    const { data, width, height } = jpeg.decode(clean.bytes);
    const x = cx ? width - 3 : 2,
      y = cy ? height - 3 : 2;
    assert.ok(data[(y * width + x) * 4] > 150, `orientation ${orientation}`);
  }
});
test("large pictures are reduced; broken or oversized files are refused", async () => {
  const clean = await cleanImage(sample(400, 200), { maxSide: 100 });
  assert.deepEqual([clean.width, clean.height], [100, 50]);
  const good = sample();
  await assert.rejects(cleanImage(new TextEncoder().encode("not a picture")));
  await assert.rejects(cleanImage(good.subarray(0, 30)));
  const huge = good.slice();
  const frame = huge.findIndex((b, i) => b === 0xff && huge[i + 1] === 0xc0);
  huge.set([0xff, 0xff, 0xff, 0xff], frame + 5);
  await assert.rejects(cleanImage(huge), /too large/);
});
