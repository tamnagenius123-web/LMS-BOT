import assert from "node:assert/strict";
import test from "node:test";
import { sameCourse } from "../scripts/local/ssu.js";

// The local run joins a u-Saint timetable row to a LearningX course by name (ORIGINALS_FIELDS §6: the cell shows text
// only). LearningX names carry the course number in parentheses; the u-Saint cell's first line is the bare name.
// Synthetic names only.

test("a LearningX name with its course number in parentheses matches the bare u-Saint name", () => {
  assert.equal(sameCourse("합성과목론 (2150999901)", "합성과목론"), true);
  assert.equal(sameCourse("합성 과목 개론(2150999902)", "합성과목 개론"), true);
  assert.equal(sameCourse("합성과목론 （2150999903-01）", "합성과목론"), true);
});

test("names that differ stay apart, and a short number inside a name is part of the name", () => {
  assert.equal(sameCourse("합성과목론 (2150999901)", "다른합성과목"), false);
  assert.equal(sameCourse("합성영어(1) (2150999904)", "합성영어(1)"), true);
  assert.equal(sameCourse("합성영어(1) (2150999904)", "합성영어(2)"), false);
  assert.equal(sameCourse("합성영어(2)", "합성영어"), false);
});
