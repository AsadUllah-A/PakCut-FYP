import assert from "node:assert/strict";
import test from "node:test";
import {
  LETTER_ROWS,
  keyboardHeight,
  placeKeyboard,
  urduForPhysicalKey,
} from "./urduKeyboardLayout.ts";

test("every Urdu letter is on the keyboard exactly once", () => {
  const letters = LETTER_ROWS.flat().map((key) => key.text);
  assert.equal(new Set(letters).size, letters.length);
  for (const letter of "آابپتٹثجچحخدڈذرڑزژسشصضطظعغفقکگلمنںوہھءیےئ") {
    assert.ok(letters.includes(letter), `missing ${letter}`);
  }
});

test("physical keys type phonetic Urdu and Caps Lock changes nothing", () => {
  assert.equal(urduForPhysicalKey("a", false), "ا");
  assert.equal(urduForPhysicalKey("T", true), "ٹ");
  assert.equal(urduForPhysicalKey("T", false), "ت");
  assert.equal(urduForPhysicalKey("q", true), "ق");
  assert.equal(urduForPhysicalKey("?", true), "؟");
  assert.equal(urduForPhysicalKey("5", false), null);
  assert.equal(urduForPhysicalKey("Enter", false), null);
  assert.equal(urduForPhysicalKey("Backspace", false), null);
});

test("the keyboard starts at the bottom centre and never leaves the screen", () => {
  const viewport = { width: 1366, height: 682 };
  const start = placeKeyboard({ width: 980, x: null, y: null }, viewport);
  assert.equal(start.x, 193);
  assert.equal(start.y + start.height, 674);

  const dragged = placeKeyboard({ width: 980, x: 5000, y: -300 }, viewport);
  assert.equal(dragged.x + dragged.width, 1358);
  assert.equal(dragged.y, 8);

  const huge = placeKeyboard({ width: 9999, x: null, y: null }, viewport);
  assert.ok(huge.width <= 1350 && keyboardHeight(huge.width) <= 666);

  const phone = placeKeyboard({ width: 980, x: 0, y: 0 }, { width: 390, height: 800 });
  assert.equal(phone.width, 374);
});
