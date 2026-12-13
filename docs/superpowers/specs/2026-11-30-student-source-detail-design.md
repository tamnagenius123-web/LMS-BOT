# Student source detail

The assigned product outcome is a normal student path: select collected notebook sources, search, click a result title, and read that exact original in full. Deployment remains a separately approved operation; current production HTML is the older #565 build.

Use the existing course-search result area and a separate inline detail module. A strict same-origin POST accepts only request ID, notebook/source-set revision and exact artifact/revision. The server derives owner from the verified app session and checks current selection, observed-original grant and original availability before and after audit. Historical revisions remain readable only while explicitly selected and granted. Return no partial body on failure.

Render the complete body as text with preserved whitespace, source attribution, existing deterministic date candidates and their uncertainty. Dates are candidates, not a confirmed schedule. Opening or reopening makes no model call and writes no calendar event. Closing, changing selection/search/account, hiding the document and late responses clear private content. Keyboard focus moves into the detail and returns to its opener on close.

Approaches considered: external LMS links alone cannot expose the collected exact revision; a new generation screen requires unavailable paid runtime composition. The selected inline original reader reuses deployed storage bindings and gives a useful free read path. An optional safe HTTPS source link supplements, rather than replaces, the stored original.

No changes to connection/recording/student-live modules, no new resource or provider, no production login, and no deployment in this implementation. API, browser, and regression verification use synthetic sources and actual application-issued test sessions. The current collector input-contract gap is recorded separately and must not be masked by fixtures.
