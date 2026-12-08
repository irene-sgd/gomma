# Work navigation and content model

## What the homepage is

The homepage is the **work library**. A work type is one view of that library. People scroll down through the published work in the selected type. Horizontal movement changes type; opening a work card goes to that work's own page. Those are three different levels of navigation.

The default All work view includes Rodex, BarCamp Hua Hin, LOVELINK, and 3MVp. Its case study identifies logo and branding as the scope, so the library has two work types: Brand identity and Logo design. Rodex appears in both views. BarCamp appears in Brand identity, LOVELINK appears in Motion design, and 3MVp appears in Album artwork. The homepage has no additional work below the fold. The Rodex card opens a summary preview with a link to the studio-hosted case study. Do not show a scroll instruction, arrows, dots, or a swipe prompt while those controls would lead nowhere. The existing Rodex artwork is the first library card; its future detail page is a separate destination.

## Navigation behavior when the library grows

| Action | Behavior |
| --- | --- |
| Scroll down | Native document scroll reveals more cards in the current work type. The grid keeps its visual rhythm and may include text cards where the work needs them. |
| Change type | Visible type names select another view. On touch, a horizontal swipe within the bounded work area may do the same. A swipe is an additional route, never the only route. |
| Open work | The whole card is a link with a useful accessible name. It opens a stable work URL. Browser Back returns to the library and its selected type. |
| Share or reload | The selected type has a stable URL, such as `/?type=identity` or `/work/identity/`. Avoid a selection that exists only in JavaScript memory. |

The vertical page must keep its normal touch scroll. A horizontal gesture should change type only when its horizontal intent is clear, starting in the work region; it must not capture diagonal or vertical scrolling. Do not make the whole page a sideways carousel. On desktop, type names and optional previous/next controls provide an obvious route. Use a visible selected state, keyboard focus, and left/right arrow behavior if the type names are implemented as tabs. Keep the selected type and scroll position when returning from a work page; reset to the top when changing types deliberately, so the new view does not open halfway down. Respect reduced motion. Do not auto-advance types.

This follows [WAI's tabs keyboard pattern](https://www.w3.org/WAI/ARIA/apg/patterns/tabs/) and its guidance that horizontal tabs leave up/down arrows to browser scrolling. [WAI's carousel pattern](https://www.w3.org/WAI/ARIA/apg/patterns/carousel/) also calls for explicit previous/next controls when content rotates. The swipe rule is a design recommendation for this page, informed by those patterns and by the need to preserve native vertical scrolling.

## Content structure

| Collection | Core fields | Relationship and purpose |
| --- | --- | --- |
| `work_types` | `id`, `slug`, `name`, `sort_order`, `status` | The library's selectable views. Publish a type only when it contains published work. Names are editorial choices, not inferred from asset filenames. |
| `clients` | `id`, `name` | Stores the company associated with a project. |
| `works` | `id`, `slug`, `title`, optional `short_title`, optional `client_id` and `details_url`, `status`, `published_at`, `sort_order`, `cover_asset_id`, `card_layout`, optional `summary` | One project and one detail route. Rodex is one work, regardless of how many artwork pieces it contains. `card_layout` selects an approved composition; it does not store arbitrary CSS. |
| `work_type_memberships` | `work_id`, `type_id`, `sort_order` | Lets one work appear in multiple types without duplicating its content. The order can differ by type. If a work will always have one type, simplify to `works.type_id`. |
| `assets` | `id`, `kind`, `source`, `alt`, `width`, `height`, optional `poster`, `focal_point`, `credit` | Original images, video, or authored animation. The source is a managed file or versioned local artifact. `alt` can be empty only when the image is decorative and nearby text supplies the meaning. |
| `work_blocks` | `id`, `work_id`, `kind`, `sort_order`, optional `asset_id`, `text`, `layout_variant`, `aspect_ratio` | Ordered visual or text pieces on a work page. Supports Rodex's logo, mark, construction, and photographic application as distinct pieces without making them separate projects. |

Use unique slugs for types and works, and an explicit publication state: `draft`, `review`, `published`, `archived`. Only published works and assets render publicly. Unpublishing a work removes it from the library without deleting the record. Validate that a published work has a title, slug, type membership, cover, and meaningful asset descriptions. The public build should create the library and detail routes from these records, with image sizes and posters available before rendering to prevent layout shifts.

The [Sanity schema model](https://www.sanity.io/docs/apis-and-sdks/introduction-to-schemas) supports typed documents and references, while its [sort-order guidance](https://www.sanity.io/docs/studio/sort-orders) shows why editorial order should be explicit. This model is vendor-neutral: it can start as versioned content files in this repository and later map to a headless CMS. The existing Cloudflare `FINANCE_DB` and `LEDGER_DB` are for private finance and should remain separate from the public work content.

## Hover content and database draft

Hover brings the artwork forward. Clicking or tapping opens the summary with the short title and the project name in secondary text. The summary scrolls to the excerpt. At the end of the excerpt, the details arrow darkens to prompt the reader to open the full case study. A soft edge at the bottom shows when more text is below. Moving the mouse outside the card, clicking outside, or pressing Escape returns to the artwork. The work-type relationships control library navigation and card filtering.

[`work/schema.sql`](../work/schema.sql) defines the draft SQLite schema for a dedicated portfolio database. The static site currently reads a local snapshot in `work/content.js`. The snapshot identifies works and types by slug, and a future CMS export can produce the same shape by joining the database records.

## First content entry

Rodex is **one** `works` record in [`work/content.js`](../work/content.js), with membership in both Brand identity and Logo design. Its card keeps the current authored animation from `/rodex/preview.html`, and its eventual detail blocks should reference the studio's own assets. The [Rodex case study in Notion](https://app.notion.com/p/4017286d055f81fb8890fd895b532c6e) supplies the scope and editorial background, including the “Trade confidently” idea and the mark's shipping-container rationale; it is not a reason to copy the live rodex.ai site. The finished detail route and final block order remain editorial decisions. Do not invent further work entries to fill the grid.

## Build sequence

1. Curate the studio-owned assets for Rodex's blocks and decide its detail route.
2. Build the detail page and make the library card link to it.
3. Add additional published work or types. The two populated type views are already navigable; vertical scrolling works naturally as content grows.
4. Test touch scrolling in both axes, keyboard access, browser Back, direct URLs, narrow and desktop grids, and reduced motion before publishing the navigation.

## BarCamp Hua Hin

BarCamp Hua Hin is a published Brand identity project. The preview uses the stage screen, social post, and poster exported from the sibling `barcamp-brand` repository.

## Single-image covers

A work can provide a cover image instead of an embedded preview. The library uses square card frames by default. Image covers can set a focal position or a different aspect ratio for an intentional crop, and embedded artwork is centered within its frame. LOVELINK uses a square poster crop at rest and loops the original video on hover or keyboard focus. 3MVp uses the original square album cover. Both project pages show the supporting artwork.
