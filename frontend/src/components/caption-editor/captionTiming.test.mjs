import assert from "node:assert/strict";
import test from "node:test";
import { buildSegmentSnapshot } from "./captionTiming.ts";

test("user emphasis and removal state survive timeline serialization", () => {
  const saved = buildSegmentSnapshot([
    {
      id: "caption-1",
      start: 0,
      end: 2,
      text: "IPHONE camera",
      words: [
        { id: "word-1", text: "IPHONE", start: 0, end: 1 },
        { id: "word-2", text: "camera", start: 1, end: 2 },
      ],
      emphasis: "typed word",
      emphasisSource: "user",
      emphasisRemoved: false,
      emphasisAnchorWordId: "word-1",
      emphasisAnchorTime: 0,
    },
    {
      id: "caption-2",
      start: 2,
      end: 3,
      text: "removed",
      words: [{ id: "word-3", text: "removed", start: 2, end: 3 }],
      emphasis: null,
      emphasisSource: "user",
      emphasisRemoved: true,
      emphasisAnchorWordId: "word-3",
      emphasisAnchorTime: 2,
    },
  ]);

  assert.equal(saved[0].emphasis, "typed word");
  assert.equal(saved[0].emphasis_source, "user");
  assert.equal(saved[0].emphasis_anchor_word_id, "word-1");
  assert.equal(saved[0].emphasis_anchor_time, 0);
  assert.equal(saved[1].emphasis, null);
  assert.equal(saved[1].emphasis_removed, true);
  assert.equal(saved[1].emphasis_source, "user");
});
