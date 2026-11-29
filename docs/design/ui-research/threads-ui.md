# Threads UI/Design References — LMS-BOT UI Library

Collected 2026-11-29 via Threads search (English + Korean queries: UI design, UX design, dashboard UI, app UI, onboarding, UI 디자인, 대시보드 UI 등), ranked by engagement.

**Note on metrics:** The Threads API does not expose view counts for other accounts' posts (view insights exist only for the account's own posts), so engagement below is likes, plus reposts/comments where the API returned them. Direct media file URLs were not exposed in the API responses; media type is noted per item and the post link is the canonical source.

## Items (by likes, descending)

### 1. DesignBookmark — UI component gallery with copyable build prompts
- URL: https://www.threads.com/@choi.openai/post/Dfx6VkHgcYK
- Author: @choi.openai (CHOI)
- Views: not exposed by API · Likes: 1,111 · Reposts: 411 · Replies: 19
- Media: video (screen recording)
- UI shown: A component-gallery site collecting buttons, cards, input fields, and menus; picking a design copies a prompt that reproduces it in code.
- Why it's a good reference: Directly mirrors this library's goal — real components paired with the exact instructions to rebuild them. The gallery's category structure (buttons/cards/inputs/menus) is a proven taxonomy for a component reference.

### 2. AI app onboarding flow walkthrough
- URL: https://www.threads.com/@iam_bharry/post/DY9nBJ-jFTk
- Author: @iam_bharry (Ademola Olayinka)
- Views: not exposed by API · Likes: 760 · Comments: 31
- Media: carousel
- UI shown: Multi-step onboarding experience for an AI-powered mobile app, presented screen by screen.
- Why it's a good reference: Onboarding is where LMS-BOT must explain vault login and permissions; this is a high-engagement example of sequencing value props across steps without overwhelming the first screen.

### 3. Minimalist gradient UI concept mockup
- URL: https://www.threads.com/@archfiendco/post/DLISAwBtC0W
- Author: @archfiendco (FIEND)
- Views: not exposed by API · Likes: 700 · Comments: 11
- Media: image
- UI shown: A minimalist app UI concept rendered on a pink-to-deep-pink gradient canvas.
- Why it's a good reference: Shows how a restrained layout plus one strong gradient can carry a whole screen — useful restraint reference for LMS-BOT's study pages, which must stay calm and readable.

### 4. Directory of web-design inspiration platforms (3×3 grid)
- URL: https://www.threads.com/@tranmautritam/post/DXwaXV2CulM
- Author: @tranmautritam (Tran Mau Tri Tam)
- Views: not exposed by API · Likes: 640
- Media: video
- UI shown: A 3×3 grid directory presenting nine web-design inspiration platforms as uniform cards.
- Why it's a good reference: The uniform card-grid directory pattern is exactly how a course list or plugin gallery can be laid out; also a source list for further UI mining.

### 5. CallToInspiration — UI asset marketplace walkthrough
- URL: https://www.threads.com/@midu.dev/post/DEfQSS_JyGR
- Author: @midu.dev
- Views: not exposed by API · Likes: 590
- Media: video (screen recording)
- UI shown: Browsing a marketplace of purchasable UI design assets, with category navigation and asset previews.
- Why it's a good reference: Shows e-commerce-style browsing applied to UI assets — filtering and preview density worth copying for any future template/asset picker in LMS-BOT.

### 6. Figma glass effect (liquid glass) tutorial
- URL: https://www.threads.com/@figma/post/DMd6NRg1Pnn
- Author: @figma (official)
- Views: not exposed by API · Likes: 490 · Comments: 4
- Media: video (tutorial, picture-in-picture presenter)
- UI shown: Applying Figma's glass effect to interface elements, step by step.
- Why it's a good reference: Glass/translucency is the current platform design language (iOS liquid glass); this is the authoritative how-to for reproducing it faithfully in restored sample code.

### 7. Astryx design system collage (Meta)
- URL: https://www.threads.com/@lifeatmeta/post/DaSwwhHgH8N
- Author: @lifeatmeta (Life at Meta)
- Views: not exposed by API · Likes: 450 · Comments: 15
- Media: image
- UI shown: Six concrete panels from Meta's open-source Astryx design system: an Appearance settings panel (System/Light/Dark toggles), a Reward progress card (7/8 progress bar), a chat input ("How can I help you today?"), an Inventory data table with low-stock warnings, a product card with Add to cart, and a code snippet card.
- Why it's a good reference: The single densest component reference in this set — settings toggles, progress cards, chat input, and data tables are all core LMS-BOT surfaces (settings, study progress, agent chat, assignment lists).

### 8. "Mobile App Ideas" concept series
- URL: https://www.threads.com/@junaid_jamel/post/DXrcT_ACPt4
- Author: @junaid_jamel (Junaid Jamel)
- Views: not exposed by API · Likes: 390 · Comments: 6
- Media: carousel (infographic series)
- UI shown: A spectrum of mobile app concepts, each reduced to its key screens.
- Why it's a good reference: Good exercise in how little UI you need to communicate an app's core loop — relevant when scoping LMS-BOT's mobile companion views.

### 9. Responsive card layout design
- URL: https://www.threads.com/@harshil_designer/post/DOY4obZASe8
- Author: @harshil_designer
- Views: not exposed by API · Likes: 320 · Comments: 4
- Media: image/carousel
- UI shown: A card-based design whose comment thread debates responsive strategies for reflowing the card layout across widths.
- Why it's a good reference: LMS-BOT's notice/assignment cards must survive phone-to-desktop reflow; both the design and the practitioner discussion are usable.

### 10. Designing UI3 icons in Figma (project walkthrough)
- URL: https://www.threads.com/@figma/post/DHemdTOyMQN
- Author: @figma (official)
- Views: not exposed by API · Likes: 290
- Media: video (split-screen walkthrough)
- UI shown: Split-screen of a designer building Figma's UI3 icon set alongside the resulting interface.
- Why it's a good reference: Icon-system discipline (grid, stroke, metaphor) from the source — LMS-BOT needs a consistent icon set for courses, notices, and attendance states.

### 11. Flutter app UI demo
- URL: https://www.threads.com/@flutterdaily/post/DIBekJgMg3m
- Author: @flutterdaily (Flutter || App || UI Design)
- Views: not exposed by API · Likes: 240
- Media: video
- UI shown: A polished, persistent app UI demonstrated live in Flutter.
- Why it's a good reference: Shows a real running implementation rather than a static mockup — state persistence and transitions are visible, which is what sample-code restoration should aim to reproduce.

### 12. Minimalist UI resource cards (3×3 grid)
- URL: https://www.threads.com/@tranmautritam/post/DYgoD2hkmt4
- Author: @tranmautritam (Tran Mau Tri Tam)
- Views: not exposed by API · Likes: 240
- Media: image
- UI shown: Nine minimalist UI resource cards in a strict 3×3 grid on an off-white background, each card following the same internal layout.
- Why it's a good reference: A masterclass in card consistency — identical anatomy, varying content. Directly applicable to LMS-BOT's per-course cards.

### 13. Login → main dashboard flow
- URL: https://www.threads.com/@garik_thebest/post/DRhkP5zCPyH
- Author: @garik_thebest (Игорь Саликов)
- Views: not exposed by API · Likes: 220 · Comments: 7
- Media: video
- UI shown: A modern app's loading sequence, sign-in screen, and transition into the main dashboard.
- Why it's a good reference: LMS-BOT's first-run experience is exactly this arc (login → dashboard); the loading-to-login-to-home choreography is the part most worth restoring.

### 14. Music app interface on device mockup
- URL: https://www.threads.com/@slava7118/post/DHD4E4WOHOK
- Author: @slava7118 (Slava Design Kornilov)
- Views: not exposed by API · Likes: 210 · Comments: 1
- Media: image
- UI shown: An AI-crafted music app interface on a phone with a white screen and bold cover art.
- Why it's a good reference: Media-player UI (artwork-forward, minimal chrome) — relevant to LMS-BOT's lecture-video player and audio playback surfaces.

### 15. Basedash web app UI (dark)
- URL: https://www.threads.com/@jim.ux/post/DFznJ03ih2e
- Author: @jim.ux (Jim Raptis)
- Views: not exposed by API · Likes: 190 · Comments: 5
- Media: video (screen recording)
- UI shown: The Basedash web application interface on a dark theme — data-dense admin-style screens.
- Why it's a good reference: A real production SaaS UI rather than a concept; dark data-dense layouts inform LMS-BOT's collection-status and sync dashboards.

### 16. Dark-themed mobile app mockups (series of four)
- URL: https://www.threads.com/@tranmautritam/post/DLmqq83JjKb
- Author: @tranmautritam (Tran Mau Tri Tam)
- Views: not exposed by API · Likes: 190 · Comments: 3
- Media: image series
- UI shown: Four vertical dark-themed mobile app screens presented as a matched set.
- Why it's a good reference: Dark-mode screen families with consistent component reuse across screens — a model for keeping LMS-BOT's mobile views coherent.

### 17. "Dashboard Design" skill — dashboard rules README
- URL: https://www.threads.com/@rammcodes_/post/Dfyp76pDu5G
- Author: @rammcodes_
- Views: not exposed by API · Likes: 170
- Media: image (README screenshot)
- UI shown: A README for a dashboard-design skill that codifies rules for clean, honest dashboards.
- Why it's a good reference: Not a screen but a rule set — "honest dashboard" principles (no vanity metrics, real data density) are directly citable when restoring LMS-BOT's dashboard sample code.

### 18. Notion mobile page tutorial
- URL: https://www.threads.com/@notionhq/post/DZdUTkakk5T
- Author: @notionhq (Notion, official)
- Views: not exposed by API · Likes: 160 · Comments: 8
- Media: video (screen recording)
- UI shown: A phone running Notion, demonstrating a mobile page titled "Improve mobile…" and its editing interactions.
- Why it's a good reference: LMS-BOT's knowledge vault is Obsidian-like and note-centric; Notion's mobile page/editing patterns are the benchmark users will compare against.

### 19. Privat24 banking app theme customization UI
- URL: https://www.threads.com/@privatbank_original/post/DfEnWrHCILT
- Author: @privatbank_original (PrivatBank)
- Views: not exposed by API · Likes: 140 · Comments: 12
- Media: image
- UI shown: The Privat24 app's design customization screen — a live phone preview with an abstract wallpaper (purple/pink flow) selected from theme options.
- Why it's a good reference: A production settings screen where a visual preview updates as you pick options — the right pattern for LMS-BOT's theme/appearance settings.

### 20. SaaS workspace dashboard (top nav + search + theme toggle)
- URL: https://www.threads.com/@ll.ayk/post/DfgH0rZkk_P
- Author: @ll.ayk
- Views: not exposed by API · Likes: 130
- Media: image (screenshot)
- UI shown: A modern SaaS workspace dashboard — top navigation (Dashboard, Workflows, Integrations), a search field, and a Light/Dark toggle.
- Why it's a good reference: The canonical web-app header anatomy in one screenshot; LMS-BOT's web shell (courses, workflows, search, theme) maps onto it almost one-to-one.

### 21. Light-mode business analytics dashboard
- URL: https://www.threads.com/@thebrandboyy/post/DRwZYukjWM3
- Author: @thebrandboyy (Mide.Ui/Ux)
- Views: not exposed by API · Likes: 120
- Media: image
- UI shown: A light-mode business analytics dashboard built on clarity-first principles.
- Why it's a good reference: Counterpoint to the many dark dashboards here — shows the same data-density problem solved in light mode, which matches LMS-BOT's study-page readability standard.

### 22. UI component library carousel (Button, Calendar, Checkbox…)
- URL: https://www.threads.com/@xxpriscillaxuxx/post/DOSFeb6gUDJ
- Author: @xxpriscillaxuxx
- Views: not exposed by API · Likes: 120 · Comments: 4
- Media: carousel
- UI shown: A showcase of UI component libraries/design systems enumerating six fundamental form elements — Button, Calendar, Checkbox, and more.
- Why it's a good reference: Form primitives are LMS-BOT's settings and scheduling backbone — the Calendar component in particular maps to the in-service calendar and timetable views.

### 23. Dark-mode Dashboard/Overview with metric cards *(concreteness pick — lower engagement, high pattern relevance)*
- URL: https://www.threads.com/@uiinspoodotcom/post/DcLR_lFHClj
- Author: @uiinspoodotcom
- Views: not exposed by API · Likes: 37
- Media: image
- UI shown: A dark-mode "Dashboard / Overview" screen with tab navigation (Overview, Workflow, Report), a Filters button, and key metric cards.
- Why it's a good reference: Included despite lower likes because it is the closest structural match to an LMS status dashboard — tabbed overview, filters, and KPI cards for attendance/assignments at a glance.

## Strongest patterns observed
1. **Card-grid uniformity wins:** the highest-engagement concrete posts (Astryx collage, 3×3 resource grids, component galleries) all rely on identical card anatomy with varying content — the safest layout bet for LMS-BOT's course, notice, and plugin surfaces.
2. **Dashboards split into two camps:** dark data-dense admin UIs (Basedash, dark overviews) versus light clarity-first analytics; LMS-BOT should mirror this split — light for study/reading surfaces, dense for sync/collection status.
3. **Flows beat screens:** onboarding sequences and login→dashboard transitions earned engagement comparable to static showcases, so the library should restore *sequences* (first-run, login, empty→populated states), not just single screens.
