# U146 — readable study inputs and stage limits

The U146 board card and F5-R1/R6/R7/R12 require readable evidence, traceable quotes, explicit failures and metered generation. `StudyPageBuildStore` projects RawItem bodies through the existing shared `htmlText` only for model input and whole-body quotations. Stored source objects and revisions, raw UTF-16 span checks, transcript text and segment/time checks are preserved.

Each actual outline, unit and final request checks the UTF-8 byte length of JSON input plus instructions against the adapters' existing 96,000-byte ceiling before `ModelPort.generate`. Exactly 96,000 is allowed. A member that cannot fit even by itself is caught before buying an outline; grouping, generated headers and final summaries are checked when their actual payload is known. Oversized stages produce a saved failed draft naming the stage, with already completed call records and costs. Identical retries return that same failed revision. This is a terminal input failure, not a budget wait or an unknown paid outcome.

The outline still uses a leading 400-character readable excerpt. A shortened excerpt tells the model `excerptTruncated` and `originalCharacters`; the saved outline records each affected member and shown/original character counts. Unit sources are never silently truncated.

Cache effect: draft and outline identity gain `readable-excerpt/v1` only for HTML or sources longer than 400 characters. Such legacy draft/outline entries rebuild on next demand. Short plain-text identities, the house-format revision and manifest version remain unchanged. U121's exact payload/instructions keys still reuse unchanged unit/final outputs; a changed HTML payload rebuilds only its affected stage. Existing pinned plain-text hashes and budget-reset/new-store resume tests remain green.

Synthetic validation covers readable HTML and inline quotes, original span coordinates and source preservation, multibyte/escaped JSON inputs, exact 96,000/96,001-byte boundaries, combined-member overflow, outline metadata and final-summary overflow, costs and identical terminal retry. No real account or provider calls were used. No web layout changed, so no new rendered-layout verification is claimed.

Known shared-parser boundary: U145 owns HTML tags with attributes longer than 2,048 characters and is waiting on U126. U146 does not alter that parser or claim its long data-image case fixed. Its generic input-size guard remains active even when that projection returns too much text.
