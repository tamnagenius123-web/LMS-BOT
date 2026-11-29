# LMS-BOT UI library

A UI code reference for a learning-management chatbot, built from **UI and design posts in the owner’s recent X likes**.

Scanned **208** liked posts (three pages of `get_users_liked_posts` for user `2044970506185551872`, @jangminseo21382). Picked **19** UI/design items. Most other likes were AI-news, roadmaps, or unrelated media, not interface work.

Open `index.html` in a browser for a live demo (no build step). React/TSX counterparts live under `react/`. Official documentation excerpts are under `react/official-usage/` and are **not** our code.

## How to read the labels

- **Inspired (original code)** — we studied a screenshot, video, or public docs and wrote our own LMS-oriented implementation. It is not vendor source and not a copy of photographic art.
- **Official excerpt** — a short usage example quoted from public docs, with a source URL.
- **Pro, not included** — the official component is paid. We ship an original stand-in plus the public usage snippet, not the Pro source.

## Picked posts

| # | Title | Author | Post | External link | In this library | License / notes |
|---|---|---|---|---|---|---|
| 1 | “Can Claude Opus 5.5 create a website like this?” (4 landing/dashboard screens) | [@uisabor](https://x.com/uisabor) | [post](https://x.com/uisabor/status/2126605560967831902) | Photos only | Hero, logo row, floating tutor card, metrics board in `index.html` (**inspired**) | No source or license on the post. Visual structure only; no illustrations copied. |
| 2 | “My favorite footer section I’ve made so far” | [@yasirahmadnoori](https://x.com/yasirahmadnoori) | [post](https://x.com/yasirahmadnoori/status/2126375028581360073) | Photo only | Editorial blue footer (**inspired**) | Photo art not reused; CSS dunes instead. |
| 3 | Earlier footer (“Sirocco”-style airy footer) | [@yasirahmadnoori](https://x.com/yasirahmadnoori) | [post](https://x.com/yasirahmadnoori/status/2123454858258743769) | Photo only | Airy footer + horizon (**inspired**) | Same rule: no photograph. |
| 4 | 20 GitHub repos that turn Muse into a motion studio | [@okapi_fukugyo](https://x.com/okapi_fukugyo) | [post](https://x.com/okapi_fukugyo/status/2122626196949311747) | See list below | `references/timing-easing-tables.md` + CSS tokens | **motion-design-skill is MIT** (Copyright 2025 LottieFiles). Other repos: check each license. |
| 5 | Chrome team `modern-web-guidance` | [@DeepTechTR](https://x.com/DeepTechTR) | [post](https://x.com/DeepTechTR/status/2120646729687265589) | [GoogleChrome/modern-web-guidance](https://github.com/GoogleChrome/modern-web-guidance) | Enrollment form uses `:user-invalid` and the Popover API (**original** code following the guidance’s ideas) | **Apache-2.0**. Install: `npx modern-web-guidance@latest install` (the post’s `npx modern-web-guidance` is a shorthand). |
| 6 | “openai's head of design's website” | [@cmchelsimehta](https://x.com/cmchelsimehta) | [post](https://x.com/cmchelsimehta/status/2120479069271884172) | [iansilber.com](https://iansilber.com/) | Quiet typography block (**inspired**) | Personal site; typography reference only, not a clone. |
| 7 | UI/UX bookmark list (prompts, nav, footer, CTA, styles) | [@himanshubuildss](https://x.com/himanshubuildss) | [post](https://x.com/himanshubuildss/status/2118769896591106302) | [scrolltide.co](https://scrolltide.co), [navbar.gallery](https://navbar.gallery), [footer.design](https://footer.design), [cta.gallery](https://cta.gallery), [styles.refero.design](https://styles.refero.design) | Top nav, CTAs, footers (**inspired**). Galleries have no copy-paste component source. | Scrolltide looks commercial (prompts/templates). Galleries are inspiration indexes. |
| 8 | Gantt component, dependency bars turn red | [@eliakuratli](https://x.com/eliakuratli) | [post](https://x.com/eliakuratli/status/2118356180452159719) | [uiarc.dev](https://uiarc.dev) · [Gantt docs](https://uiarc.dev/components/screens/gantt-timeline) | `index.html` course Gantt + `react/CourseGantt.tsx` (**inspired**). Official usage: `react/official-usage/arc-gantt-usage.tsx` | **Gantt is Arc Pro** — official source not included. Free Arc set is **MIT** ([kuratlielia/arc-library](https://github.com/kuratlielia/arc-library)): `npx shadcn@latest add @uiarc/button`. |
| 9 | “Rebase vs merge vs squash” animation | [@eliakuratli](https://x.com/eliakuratli) | [post](https://x.com/eliakuratli/status/2117993288070476117) | [uiarc.dev](https://uiarc.dev) | Same Arc family; no separate demo (git animation, not an LMS surface). | Same Arc license split (free MIT / some items Pro). |
| 10 | “Twenty UI is here. 79 components and a Figma file” | [@twentycrm](https://x.com/twentycrm) | [post](https://x.com/twentycrm/status/2118056653861896668) | [docs.twenty.com/ui](https://docs.twenty.com/ui/getting-started) · [twentyhq/twenty](https://github.com/twentyhq/twenty) | Official getting-started excerpt in `react/official-usage/twenty-ui-getting-started.tsx`. Install: `yarn add twenty-ui`. | GitHub license field: **Other**. Read the repo license before shipping. Forms, buttons, toasts, and an `AssistantAvatar` are relevant to an LMS chatbot. |
| 11 | Tool Access Map component | [@flohoeller](https://x.com/flohoeller) | [post](https://x.com/flohoeller/status/2118057282915176655) | [affectui.com/components/tool-access-map](https://www.affectui.com/components/tool-access-map) | `index.html` map + `react/ToolAccessMap.tsx` (**inspired**). Official usage excerpt included. | **affectUI Pro** — official source not included. Free affectUI items are **MIT** ([flohoeller/affectui](https://github.com/flohoeller/affectui)). |
| 12 | Agent Fleet component | [@flohoeller](https://x.com/flohoeller) | [post](https://x.com/flohoeller/status/2117239965352427754) | [affectui.com/components/agent-fleet](https://www.affectui.com/components/agent-fleet) | Tutor fleet in the demo + `react/AgentFleet.tsx` (**inspired**). Official usage excerpt included. | **affectUI Pro**. Free set MIT, as above. |
| 13 | “Craziest Website Reveal ever” | [@hrstwt](https://x.com/hrstwt) | [post](https://x.com/hrstwt/status/2117947212936392958) | Video only | Clip-path reveal on the hero (**inspired** stand-in) | No source link. We only saw a thumbnail + the caption. |
| 14 | “make your AI look expensive” | [@cabralorenzo](https://x.com/cabralorenzo) | [post](https://x.com/cabralorenzo/status/2117714139699089845) | [bencho.dev](https://bencho.dev) | Hold-to-confirm button and thinking pill (**inspired** micro-interactions) | Bencho is a commercial-looking component gallery. No source copied. |
| 15 | Daily planner dashboard / school week | [@uiuxjosh](https://x.com/uiuxjosh) | [post](https://x.com/uiuxjosh/status/2117322840060162172) | Photos only | Class schedule dashboard — the strongest LMS fit (**inspired**) | No source or license. Layout cues only. |
| 16 | Generative UI #6 — CI checks | [@pitus_](https://x.com/pitus_) | [post](https://x.com/pitus_/status/2117270206464631028) | Video only | Chat composer + CI chip (**inspired**) | No source link. |
| 17 | Belt-like node UI / auto-placement | [@elianiva_](https://x.com/elianiva_) | [post](https://x.com/elianiva_/status/2117214395390709855) | Video (quorum.elianiva.com) | Simplified pipeline belts (**inspired**) | Product source not published in the post; not copied. |
| 18 | “This is what a clean dashboard looks like” | [@seanaiux](https://x.com/seanaiux) | [post](https://x.com/seanaiux/status/2116888150866018436) | Videos only | Dark file library for course materials (**inspired**) | No source link. |
| 19 | Rule builder for AI agents | [@HeyAnantJ](https://x.com/HeyAnantJ) | [post](https://x.com/HeyAnantJ/status/2116917836086186436) | Video only | Guardrail rule builder (**inspired**) | No source link. |

A related like, not turned into a component: [@jubayer6910](https://x.com/jubayer6910/status/2116538180187123969) “automation flow builder” (photo). That layout informed the **learning path** section in the demo.

## Motion-studio links from post 4

All expanded from the long-form text of [this post](https://x.com/okapi_fukugyo/status/2122626196949311747):

1. [LottieFiles/motion-design-skill](https://github.com/LottieFiles/motion-design-skill) — MIT, timing/easing tables included here  
2. [motiondivision/motion](https://github.com/motiondivision/motion)  
3. [remotion-dev/skills](https://github.com/remotion-dev/skills)  
4. [hairline.lucasmarkes.com/skills](http://hairline.lucasmarkes.com/skills)  
5. [skills.wheresryan.sh/anatomy](http://skills.wheresryan.sh/anatomy)  
6. [anatomy-reveal skill](http://typingmind.com/skills/annnguyentt-anatomy-reveal)  
7. [blender/blender](https://github.com/blender/blender)  
8. [mrdoob/three.js](https://github.com/mrdoob/three.js)  
9. [pmndrs/react-three-rapier](https://github.com/pmndrs/react-three-rapier)  
10. [pmndrs/react-postprocessing](https://github.com/pmndrs/react-postprocessing)  
11. [Alchemist0823/three.quarks](https://github.com/Alchemist0823/three.quarks)  
12. [cocopon/tweakpane](https://github.com/cocopon/tweakpane)  
13. [greensock/GSAP](https://github.com/greensock/GSAP)  
14. [remotion-dev/remotion](https://github.com/remotion-dev/remotion)  
15. [ManimCommunity/manim](https://github.com/ManimCommunity/manim)  
16. [airbnb/lottie-web](https://github.com/airbnb/lottie-web)  
17. [Openverse API](http://api.openverse.org/v1/)  
18. [librosa/librosa](https://github.com/librosa/librosa)  
19. [m-bain/whisperX](https://github.com/m-bain/whisperX)  
20. [FFmpeg/FFmpeg](https://github.com/FFmpeg/FFmpeg)  

Only (1) was copied (the timing table, with the MIT notice). The rest are listed for agents that need 3D, timeline, or export tools.

## Files

```
index.html                          Live demo (vanilla HTML/CSS/JS)
css/tokens.css                      Color, type, and motion tokens
css/base.css                        Shell, nav, typography
css/components.css                  All demo component styles
js/demo.js                          Filters, chat, gantt drag, theme, hold-to-confirm
react/ChatTranscript.tsx            LMS chat + composer
react/CourseSchedule.tsx            Class week
react/CourseGantt.tsx               Compact semester Gantt (inspired, not Arc Pro)
react/AgentFleet.tsx                Tutor fleet (inspired, not affectUI Pro)
react/ToolAccessMap.tsx             Tool map (inspired, not affectUI Pro)
react/RuleBuilder.tsx               Guardrail rules
react/official-usage/               Public-docs excerpts (see README there)
references/timing-easing-tables.md  MIT copy from LottieFiles/motion-design-skill
README.md                           This index
```

## Gaps

- Of 208 recent likes, only about one in ten was UI/design. The rest were model news, agent write-ups, roadmaps, or unrelated media.
- Several of the best UI likes were **image or video only** (no GitHub, CodePen, or docs): @uisabor, both @yasirahmadnoori footers, @uiuxjosh, @seanaiux, @pitus_, @elianiva_, @HeyAnantJ, @hrstwt, @jubayer6910. Those demos are inspired reconstructions, labeled as such.
- **Arc Gantt**, **affectUI Agent Fleet**, and **affectUI Tool Access Map** are Pro. We did not copy their source.
- **scrolltide.co**, **navbar.gallery**, **footer.design**, **cta.gallery**, and **styles.refero.design** are galleries or prompt kits, not drop-in source.
- The Twenty UI like had no URL in the post (video only). Official docs were found separately.
- @eliakuratli’s rebase/merge/squash animation is useful motion education but is not an LMS widget, so it has no dedicated component.
- Likes were only paged to ~200 recent posts. Older UI likes may exist beyond that window.
- No tokens or credentials are stored in this folder.

## Sibling folders (not part of this likes library)

`dots-seed/` and `muse-requests/` were already in this directory from parallel Workroom work. They were not created or modified for this likes collection.
