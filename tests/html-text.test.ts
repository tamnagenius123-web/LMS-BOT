import assert from "node:assert/strict";
import test from "node:test";
import { displayQuote, displayRange, htmlText, isHtmlBody } from "../apps/web/src/core/html-text.js";

// U59: a stored notice or assignment body that Canvas sent as HTML reads as text, while every span judged on the
// stored body still lands on the right projected characters.
const slice = (view: ReturnType<typeof htmlText>, range: { start: number; end: number } | null) =>
  range ? view.text.slice(range.start, range.end) : null;

test("the Canvas fixture body shape reads as its text, not as tags", () => {
  assert.equal(htmlText("<p>Body 1</p>").text, "Body 1");
  assert.ok(isHtmlBody("<p>Body 1</p>"));
});

test("block tags become paragraph and line breaks, and source whitespace collapses", () => {
  const view = htmlText("<p>첫 문단\n   이어서</p><p>둘째<br>줄</p><div>셋째</div><h3>제목</h3>끝");
  assert.equal(view.text, "첫 문단 이어서\n\n둘째\n줄\n\n셋째\n\n제목\n\n끝");
  assert.equal(htmlText("<ul><li>교재 3장</li><li>퀴즈</li></ul><p>이상</p>").text, "• 교재 3장\n• 퀴즈\n\n이상");
});

test("entities are decoded, including numeric ones and a non-breaking space", () => {
  assert.equal(htmlText("<p>&lt;중간&gt; &amp; &#44032;&#xAC01; A&nbsp;B &quot;x&quot;</p>").text, "<중간> & 가각 A B \"x\"");
  assert.equal(htmlText("<p>&bogus; &#0;</p>").text, "&bogus; &#0;", "an unknown entity stays as written");
});

test("script, style and event attributes do not survive the projection", () => {
  const raw = `<p onclick="steal(document.cookie)" style="color:red">보세요</p><script>alert("x")</script>` +
    `<style>p { display: none }</style><img src=x onerror="steal()"><!-- 숨은 메모 --><p>끝</p>`;
  const view = htmlText(raw);
  assert.equal(view.text, "보세요\n\n끝");
  for (const hidden of ["steal", "onclick", "alert", "display", "onerror", "숨은", "<", ">"]) assert.ok(!view.text.includes(hidden), hidden);
  assert.equal(htmlText("<script>").text, "", "an unclosed script hides the rest");
});

test("links become text with a safe target only", () => {
  const view = htmlText(`<p>자세한 내용은 <a href="https://canvas.ssu.ac.kr/courses/1/assignments/2" onclick="x()">과제 안내</a>를 보세요.` +
    ` <a href="javascript:alert(1)">위험</a> <a href="mailto:ta@example.invalid">조교</a></p>`);
  assert.equal(view.text, "자세한 내용은 과제 안내를 보세요. 위험 조교");
  assert.deepEqual(view.links.map(link => [view.text.slice(link.start, link.end), link.href]), [
    ["과제 안내", "https://canvas.ssu.ac.kr/courses/1/assignments/2"],
    ["조교", "mailto:ta@example.invalid"],
  ]);
});

test("a span judged on the stored body maps to the same words in the projected text", () => {
  const raw = "<div><p>안내드립니다.</p><p>다음 주 <strong>화요일</strong> 수업은 휴강입니다 &amp; 보강은 추후 공지.</p></div>";
  const view = htmlText(raw);
  for (const word of ["휴강", "화요일", "안내드립니다", "보강은 추후 공지"]) {
    const start = raw.indexOf(word);
    assert.equal(slice(view, displayRange(view, start, start + word.length)), word, word);
  }
  const amp = raw.indexOf("&amp;");
  assert.equal(slice(view, displayRange(view, amp, amp + 5)), "&", "an entity maps to its decoded character");
  const tag = raw.indexOf("<strong>");
  assert.equal(displayRange(view, tag, tag + "<strong>".length), null, "a span of markup alone has no display text");
  for (let i = 0; i < view.text.length; i++) assert.ok(view.source[i]! >= 0 && view.source[i]! < raw.length);
});

test("a plain-text body is shown exactly as stored, with an identity offset map", () => {
  const plain = "중간고사 안내\n\n범위: 1~5장 & 실습 A<B";
  const view = htmlText(plain);
  assert.equal(view.text, plain);
  assert.deepEqual(displayRange(view, 9, 11), { start: 9, end: 11 });
  assert.equal(isHtmlBody(plain), false);
});

// DP04.49: evidence spans are UTF-16 offsets. A character outside the BMP (an emoji, two code units) before a quote
// must not shift it: the student reads the whole quoted sentence, its last character included.
test("a quote after an emoji keeps every character, in a plain body and through an HTML entity", () => {
  const quote = "실험 결과를 두 문장으로 정리하세요.";
  for (const body of ["실험 🧪\n" + quote, "<p>실험 &#x1F9EA; " + quote + "</p>"]) {
    const start = body.indexOf(quote), view = htmlText(body);
    assert.equal(view.source.length, view.text.length, "one source offset per UTF-16 unit of the projected text");
    assert.equal(displayQuote(view, { start, end: start + quote.length, text: quote }), quote);
  }
});

test("U91: an image or embed with no text is unreadable, and a span in an attribute is never shown", async () => {
  const { hasReadableText, unreadableBodyKind, readableSpan } = await import("../packages/core/src/html-text.js");
  const poster = '<p><img src="https://x.invalid/p.png" alt="3월 10일 시험"></p>';
  assert.equal(hasReadableText(poster), false);
  assert.equal(unreadableBodyKind(poster), "image");
  assert.equal(unreadableBodyKind('<p><iframe src="https://x.invalid/v"></iframe></p>'), "media");
  assert.equal(unreadableBodyKind("<p> </p>"), null, "markup with nothing in it is simply empty");
  assert.equal(unreadableBodyKind("<p>본문</p><img src=x>"), null, "a body with text is readable");
  assert.equal(unreadableBodyKind("plain text"), null);
  const alt = poster.indexOf("3월"), shown = readableSpan(poster);
  assert.equal(shown(alt, alt + 6), false, "alt text is not shown");
  const mixed = "<p>보강 3월&nbsp;12일 &amp; 실습</p>", inMixed = readableSpan(mixed), at = mixed.indexOf("3월");
  assert.equal(inMixed(at, mixed.indexOf("일 ") + 1), true, "an entity inside visible text is shown");
  assert.equal(inMixed(0, 3), false, "the tag itself is not shown");
  assert.equal(readableSpan("plain 3월 12일")(6, 12), true);
  // Only characters that come from body text count. A character the projection generates for a tag (a list bullet
  // today, U108's [그림: alt] placeholder later) never makes an image-only body readable.
  assert.equal(hasReadableText("<ul><li><img src=x alt=포스터></li></ul>"), false, "a bullet around an image is not text");
  assert.equal(unreadableBodyKind("<ol><li><img src=x></li></ol>"), "image");
  assert.equal(hasReadableText("<ul><li>과제 안내</li></ul>"), true);
  assert.equal(hasReadableText("<p>a &lt; b</p>"), true);
});

// U108: 원문 보기 keeps a notice's structure. Table cells stay apart, an ordered list keeps its numbers and an image
// says what it shows. Every character the projection generates for a tag points at that tag's "<", so U91's refusal
// still sees an image-only body as unreadable and a span inside an alt is still never shown.
test("U108: table cells are separated, row by row", () => {
  const view = htmlText("<table><tr><th>주차</th><th>내용</th><th>장소</th></tr><tr><td>8주차</td><td>중간고사</td><td>베어드홀 301</td></tr></table><p>끝</p>");
  assert.equal(view.text, "주차 · 내용 · 장소\n8주차 · 중간고사 · 베어드홀 301\n\n끝");
});

test("U108: an ordered list numbers its items from its start, and a nested unordered list keeps bullets", () => {
  assert.equal(htmlText("<ol><li>계산기 지참</li><li>신분증 지참</li></ol>").text, "1. 계산기 지참\n2. 신분증 지참");
  assert.equal(htmlText('<ol start="3"><li>셋</li><li>넷</li></ol>').text, "3. 셋\n4. 넷");
  assert.equal(htmlText("<ol><li>준비물<ul><li>펜</li></ul></li><li>시간</li></ol>").text, "1. 준비물\n• 펜\n2. 시간");
});

test("U108: an image with alt text reads as [그림: alt]; one without alt stays silent", () => {
  assert.equal(htmlText('<p>아래 <img src="https://x.invalid/y.png" alt="좌석 &amp; 배치도"> 참고</p>').text, "아래 [그림: 좌석 & 배치도] 참고");
  assert.equal(htmlText('<p>아래 <img src="https://x.invalid/y.png"> 참고</p>').text, "아래 참고");
  assert.equal(htmlText('<p>아래 <img src=x alt="  "> 참고</p>').text, "아래 참고");
});

test("U108: generated characters point at their tag, so they never count as readable text", async () => {
  const { hasReadableText, unreadableBodyKind, readableSpan } = await import("../packages/core/src/html-text.js");
  const poster = '<p><img src="https://x.invalid/p.png" alt="3월 10일 시험"></p>';
  const view = htmlText(poster), at = poster.indexOf("<img");
  assert.equal(view.text, "[그림: 3월 10일 시험]");
  assert.ok(view.source.every(from => from === at), "every placeholder character points at the img tag's <");
  assert.equal(hasReadableText(poster), false);
  assert.equal(unreadableBodyKind(poster), "image");
  assert.equal(hasReadableText("<ol><li><img src=x alt=포스터></li></ol>"), false, "a number around an image is not text");
  assert.equal(hasReadableText("<table><tr><td><img src=x alt=a></td><td><img src=x alt=b></td></tr></table>"), false);
  const alt = poster.indexOf("3월");
  assert.equal(readableSpan(poster)(alt, alt + 6), false, "the alt is shown only as a placeholder, never as body text");
  const table = "<table><tr><td>8주차</td><td>시험</td></tr></table>", cell = table.indexOf("시험");
  assert.equal(displayQuote(htmlText(table), { start: cell, end: cell + 2, text: "시험" }), "시험", "a cell's span still lands on its words");
});
