---
title: "Pagination"
description: "Split long lists into pages: numbered and cursor pages in your queries, the generated API's page[number] and page[size], the meta block clients read, the admin screens, and how to make your own endpoints page the same way."
---

**Pagination** means showing a long list one **page** at a time (say 25 rows), with a way to go to the next one. It keeps pages fast, keeps responses small, and protects your database from "give me all 2 million rows". Strutvane paginates in three places that fit together: your **queries**, the generated **API**, and the **admin screens**.

:::tip[In short]
In your code: `await Post.query().latest().paginate(25, page)` for numbered pages, or `cursorPaginate()` for long feeds.
In the API: `GET /api/posts?page[number]=2&page[size]=25`, and the answer's `meta.page.hasMore` tells you whether there's a next page.
:::

## The smallest example

```ts title="app/http/controllers/post.controller.ts (excerpt)"
import { Post } from '../../models/post.ts'

const page = await Post.query().latest().paginate(25, 2)
console.log(page.currentPage, page.lastPage, page.total, page.data.length)
```

**What you'll see** with 30 posts:

```text
2 2 30 5
```

Page 2 of 2: 30 posts in all, and the 5 left over after the first 25.

## The two kinds of pages

| | Numbered pages (offset) | Cursor pages |
|---|---|---|
| **Looks like** | "Page 2 of 8", jump to any page | "Load more" or infinite scroll |
| **Query method** | `paginate(perPage, page)` | `cursorPaginate(perPage, cursor)` |
| **Returns** | `{ data, total, perPage, currentPage, lastPage }` | `{ data, perPage, nextCursor }` |
| **Cost** | Counts every matching row, and skips the earlier ones: slower on deep pages of huge tables | The same at any depth: the database jumps straight to the right place |
| **When rows are added while reading** | A row can show twice or be skipped | Never: each row exactly once |
| **Sort columns** | Any | Must be required (`NOT NULL`) columns |
| **Use it for** | Admin tables, search results, most lists | Feeds, exports, very long lists, APIs other programs walk through |

Both are explained with every option on [ORM: Pagination](../orm-pagination/). The rest of this page is about the API, the screens and your own endpoints.

## Page size

| Setting | Value | Change it |
|---|---|---|
| `paginate()` in your own code, with no size given | 15 | `Model('posts', { fillable: [...], perPage: 50 })` |
| The generated API's default | 25 | ask for another size with `page[size]` |
| The largest page anyone may ask for | 100 | `configureOrm({ maxPerPage })` from `@strutvane/framework/database` raises it for your own code; the API never goes above 100 |

The limit protects your database: without it, `page[size]=1000000` would be a one-line attack.

## The generated API

Every generated list endpoint (see [Auto CRUD](../crud/)) takes the page from the URL:

```text
GET /api/posts?page[number]=2&page[size]=25
```

| Parameter | Meaning | Default | Allowed |
|---|---|---|---|
| `page[number]` | Which page, starting at 1 | `1` | whole numbers from 1 |
| `page[size]` | Rows per page | `25` | 1 to 100 |
| `page[total]` | Also count every matching row | `false` | `true` or `false` |

It combines with search, filters and sorting: `GET /api/posts?page[number]=2&page[size]=25&search=launch&sort=-created_at&filter[status]=published`. See [Query Builder](../queries/#the-same-thing-from-a-url) for the filter syntax.

**What you'll see** (shortened):

```json
{
  "data": [
    { "id": 5, "title": "Post 5", "slug": "post-5", "status": "published" },
    { "id": 4, "title": "Post 4", "slug": "post-4", "status": "published" }
  ],
  "meta": { "page": { "number": 2, "size": 25, "hasMore": false } }
}
```

| `meta.page` field | Meaning |
|---|---|
| `number` | The page you got |
| `size` | Rows per page |
| `hasMore` | `true` when there's at least one more page |
| `total` | Matching rows in all, only when you asked with `page[total]=true` |

**Why the total is opt-in:** counting every matching row is often the slowest part of a list on a big table. Most screens only need "is there a next page?", which `hasMore` answers for free. Ask for `page[total]=true` when you really want "Showing 26 to 50 of 132".

```text
GET /api/posts?page[number]=2&page[size]=25&page[total]=true
```

**What you'll see:** `"meta": { "page": { "number": 2, "size": 25, "hasMore": false, "total": 27 } }`.

A page past the end returns `"data": []` with `hasMore: false`, not an error, so a client can show "No more results". The API stops at **10,000 rows deep** (`page[number] × page[size]`), answering `422 page_too_deep`: for longer lists, narrow them with filters or search.

### The order is always stable

Every page is sorted with a **tie-breaker**: after your sort columns, rows are ordered by `id`, and empty values always come last on every database. Without that, two rows with the same `created_at` could swap places between requests, and a row could appear on page 1 and again on page 2.

## The admin screens

The admin screens page their lists for you, using the same API. The page, size, search, filters and sort are kept in the address bar, so a link or the back button brings you to the same page. The screens are built from your app's manifest (`/.well-known/strutvane.json`), so there's no screen file to edit for this. See [Customising the CRUD](../crud-customising/).

## Your own endpoints, the same shape

When you write your own controller, answer in the same `{ data, meta }` shape as the generated API, so the generated client and screens can read it:

```ts title="app/http/controllers/feed.controller.ts"
import { Controller, type HttpContext } from '@strutvane/framework'
import { Post } from '../../models/post.ts'

const PER_PAGE = 25

/** GET /api/feed: published posts, newest first, numbered pages. */
export class FeedController extends Controller {
  async index(ctx: HttpContext): Promise<Response> {
    const pageNumber = Number(ctx.query.get('page[number]') ?? '1')
    const page = await Post.query().where('status', 'published').with('author').latest().paginate(PER_PAGE, pageNumber)
    return ctx.json({
      data: page.data,
      meta: {
        page: {
          number: page.currentPage,
          size: page.perPage,
          hasMore: page.currentPage < page.lastPage,
          total: page.total,
        },
      },
    })
  }
}
```

**What you'll see** for `GET /api/feed?page[number]=1` with 3 published posts:

```json
{
  "data": [ { "id": 3, "title": "Launch", "author": { "id": 1, "name": "Ada" } } ],
  "meta": { "page": { "number": 1, "size": 25, "hasMore": false, "total": 3 } }
}
```

(The data is shortened to one post.) A bad page number such as `page[number]=0` or `page[number]=abc` makes `paginate()` throw an `OrmUsageError` with the code `invalid_page` before any SQL runs; answer it with a 400 or a 422.

:::note[Small, typical, advanced]
- **Small:** `await Post.query().paginate()` gives page 1 at the model's default size.
- **Typical:** the controller above.
- **Advanced:** for an endless feed, swap `paginate(PER_PAGE, pageNumber)` for `cursorPaginate(PER_PAGE, ctx.query.get('page[cursor]') ?? undefined)` and return `nextCursor` in `meta` (see [ORM: Pagination](../orm-pagination/#cursor-pages-in-an-api)).
:::

## Coming later

| Feature | Status |
|---|---|
| Next and previous only, without counting the total, as its own method | Not yet available |
| Cursor pages in the generated API | Not yet available: use `cursorPaginate()` in your own endpoint |
| A helper that turns a page into the API's `meta` block for you | Not yet available (see [API Resources](../orm-resources/)) |

## Common mistakes

### The API answers 422 for my page size

```json
{
  "status": 422,
  "code": "validation_failed",
  "issues": [{ "path": ["query", "page", "size"], "code": "invalid_page_size" }]
}
```

**Why:** `page[size]` was 0, above 100, or not a whole number.

**Fix:** ask for 100 or fewer and walk through the pages (`hasMore` tells you when to stop).

### The API answers 422 `unknown_parameter` for `?page=2`

**Why:** the list API reads `page[number]` and `page[size]`. It refuses names it doesn't know, so a typo can't be quietly ignored.

**Fix:** `?page[number]=2&page[size]=25`.

### "Page size must be between 1 and 100"

```text
OrmUsageError: Page size must be between 1 and 100; got 500. Raise the limit with configureOrm({ maxPerPage }).
```

**Why:** your own code asked `paginate()` for more than the limit.

**Fix:** page through the list, or raise the limit once with `configureOrm({ maxPerPage })` if you're sure.

### "Page numbers start at 1"

```text
OrmUsageError: Page numbers start at 1; got 0.
```

**Why:** `Number('')` is `0`: an empty page parameter wasn't given a default.

**Fix:** `Number(ctx.query.get('page[number]') || '1')`.

### The same row shows up on two pages

**Why:** your own SQL (outside the ORM) sorts by a column with equal values and no tie-breaker, or rows were added between two numbered-page requests.

**Fix:** use the ORM, which always adds the `id` tie-breaker; for lists that change while people read them, use cursor pages.

### Deep pages are slow on a huge table

**Why:** numbered pages skip all the earlier rows, and a total counts every matching one.

**Fix:** leave `page[total]` off, use `cursorPaginate()` for long lists in your own code, and put an index on the sort column (see [Migrations](../migrations/#indexes)).

## Next steps

- [ORM: Pagination](../orm-pagination/): `paginate()` and `cursorPaginate()` with every option.
- [Query Builder](../queries/): search, filter and sort on the same query.
- [Auto CRUD](../crud/): the generated API and screens that use these pages.
