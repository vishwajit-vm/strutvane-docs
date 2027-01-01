---
title: "Search, Filters & Sorting"
description: "How `search`, `filter[...]`, `sort` and `page[...]` work in the generated API and screens: what search matches, every filter operator, sorting, paging, the filter chips and the Ctrl/Cmd+K palette, and every error you can get."
---

Every generated list can be **searched** (type a word, find matching rows), **filtered** (only drafts, a price of at least 10), **sorted** (newest first) and **paged** (a page at a time). The screens send these as query parameters to the API, so a script can do exactly what the UI does, and every view has an address you can share.

Which fields can be searched, filtered and sorted comes from your **migration**, so there are no lists to keep up to date. And every name and operator is checked against that list before it gets anywhere near SQL.

:::tip[In short]
`GET /api/posts?search=launch&filter[status]=draft&sort=-created_at&page[size]=25` searches, filters, sorts and pages in one request.
Ask for something that isn't allowed, and you get one 422 that lists every problem at once.
:::

## The smallest example

```bash
curl "http://localhost:3000/api/posts?search=launch" -H "Authorization: Bearer $TOKEN"
```

**What you'll see** (something like this): the posts whose title or another text column contains "launch", in any case:

```json
{
  "data": [
    { "id": 7, "title": "Launch day", "slug": "launch-day", "status": "published" },
    { "id": 9, "title": "After the LAUNCH", "slug": "after-the-launch", "status": "draft" }
  ],
  "meta": { "page": { "number": 1, "size": 15, "hasMore": false } }
}
```

In the UI, type "launch" in the list's search box: it sends the same request.

## Search: `?search=`

| Rule | Detail |
|---|---|
| Words | Every word must match (**AND**), each in **any** searchable column (**OR**): `launch day` finds "Day of the launch". At most 5 words are used |
| Where it looks | Text columns (string, text, slug, uuid, enum), at most **10** per table |
| Numbers and ids | Number columns match a term **exactly**: `7` finds the record with id 7 |
| Case | Ignored: `launch` finds "LAUNCH" |
| Partial words | Yes: `aunc` finds "Launch" |
| `%` and `_` | Plain characters, not wildcards: `100%` finds "100%" |
| Length | At most 200 characters |
| Hidden or secret columns | Never searched |
| Booleans, dates and JSON | Not searched: use filters (`filter[published_on][gte]=2026-01-01`) |

What each field allows is written to `.strutvane/resources.json` by `node strut migrate`: look for `searchable`, `sortable` and `filterOperators` under a field.

## Filters: `filter[field]` and `filter[field][operator]`

```text
?filter[status]=draft                                  status is draft (eq is the default)
?filter[status][in]=draft&filter[status][in]=sent      one of a list: repeat the key (at most 100 values)
?filter[price][gte]=10                                 at least 10
?filter[price][lt]=100                                 less than 100
?filter[title][contains]=launch                        contains, case-insensitive
?filter[title][startsWith]=How                         starts with
?filter[published_on][null]=true                       is empty (false: is not empty)
?filter[author_id]=2                                   belongs to author 2
```

Several filters combine with **AND**: `?filter[status]=draft&filter[author_id]=2` means "drafts by author 2".

For a list of values (`in`), repeating the key always works, and is the safe choice for values that may contain a comma. Since framework 0.6.1 two more forms work too:

```text
?filter[status][in][]=draft&filter[status][in][]=sent   the array form
?filter[status][in]=draft,sent                          one comma-separated value
```

The comma form is only for fields whose values can never hold a comma: numbers, ids, uuids, booleans, and enums none of whose options has one. On free-text columns a comma stays part of the value, and an empty item (`draft,,sent`) is refused.

### Which operators work on which columns

| Column type | Operators |
|---|---|
| id, integer, double, decimal | `eq`, `ne`, `in`, `gt`, `gte`, `lt`, `lte` |
| foreign key (`author_id`), uuid | `eq`, `ne`, `in` |
| string, slug | `eq`, `ne`, `in`, `contains`, `startsWith` |
| text (long) | `contains` |
| enum | `eq`, `ne`, `in` |
| boolean | `eq` (`true`/`false` or `1`/`0`) |
| date, timestamp | `eq`, `gt`, `gte`, `lt`, `lte` (`2026-11-14`) |
| JSON | none |
| any column that can be empty | also `null` |

Filtering through a relation (`filter[author.name]=Ada`) isn't supported yet.

## Sorting: `?sort=`

```text
?sort=title                 A to Z
?sort=-created_at           newest first (a leading minus means descending)
?sort=-created_at,title     newest first, then A to Z
```

- Up to **5** fields.
- Only sortable columns; long text and JSON aren't sortable.
- Without `sort`, the list is newest first (`-created_at`, or `-id` when the table has no `created_at`).
- Ties are always broken by the primary key, so pages never repeat or skip rows.

Field names are the **column names** from your migration (`created_at`), as everywhere in Strutvane.

In the UI, click a column header to sort ascending, and again for descending; the header carries `aria-sort` for screen readers.

## Paging: `page[number]`, `page[size]` and `page[total]`

| Parameter | Rules |
|---|---|
| `page[number]` | 1 or more |
| `page[size]` | 1 to 100; the model's page size by default |
| `page[total]` | `true` to count the matching rows too |

`meta.page` tells you where you are: `number`, `size`, `hasMore`, and `total` when you asked for it. Counting is only done on request, because on a big table it's the slowest part of the query. Numbered pages reach at most 10,000 rows deep. The UI shows numbered pages with 10, 25, 50 or 100 rows. See [Pagination](../pagination/).

## When something is wrong: one 422 with everything

Every mistake in the query is reported **at once**:

```bash
curl "http://localhost:3000/api/posts?sort=body&filter[password]=x&filter[price][contains]=1&page[size]=500" -H "Authorization: Bearer $TOKEN"
```

**What you'll see** (something like this, shortened):

```json
{
  "status": 422,
  "code": "validation_failed",
  "issues": [
    { "path": ["query", "filter", "password", "eq"], "code": "filter_not_allowed" },
    { "path": ["query", "filter", "price", "contains"], "code": "operator_not_allowed", "message": "The operator \"contains\" is not allowed for Price." },
    { "path": ["query", "sort"], "code": "sort_not_allowed", "message": "Sorting by \"body\" is not allowed." },
    { "path": ["query", "page", "size"], "code": "invalid_page_size", "message": "Page size must be between 1 and 100." }
  ]
}
```

Other codes you may meet:

| Code | Message |
|---|---|
| `unknown_parameter` | The query parameter "…" is not supported. |
| `duplicate_parameter` | The query parameter "…" may appear only once. |
| `invalid_filter_value` | The value for … is invalid. |
| `relation_path_unsupported` | Filtering through relations (…) is not supported yet. |
| `too_many_sorts` | Sort by at most 5 fields. |
| `invalid_page_number` | Page number must be a positive whole number. |
| `page_too_deep` | Page numbers can reach at most 10000 records deep. Narrow the list with filters or a search, or reverse the sort order, to reach the records further down. |
| `include_not_allowed` | Including "…" is not allowed. |
| `too_long` | (a search longer than 200 characters) |

**Why so strict?** Every name and operator is checked against the table's allow-list before any SQL is built, and values are always sent as bound parameters. So a query string can't inject SQL, sort by a hidden column, or probe a secret one.

## In the screens

- **Search box:** searches on the server as you type.
- **Filters:** one control per filterable column, chosen by its type.
- **Filter chips:** each active search and filter becomes a chip with a remove button, plus **Clear all**.
- **Shareable addresses:** search, filters, sort and page live in the address, so **Back** returns to the same view and a copied link opens it.
- **Columns menu and compact rows:** each person can hide columns and fit more rows; both are remembered.

What the screens offer follows the same allow-list as the API. See [Customising Screens](../crud-customising/).

## Searching everything: Ctrl/Cmd+K

Press **Ctrl+K** (Windows, Linux) or **Cmd+K** (macOS), or `/`, anywhere in the app. The **command palette** opens:

- type a few letters of a record ("pric" finds "Pricing: …" posts), a screen's name, or an action ("New post");
- Up/Down move, Enter opens, Escape closes and puts focus back;
- records are searched on the server, and you only ever see what you may see.

## Databases

The rules are the same on MySQL, PostgreSQL and SQLite; the SQL underneath differs (case-insensitive matching, for example). One thing to know on MySQL: a column with a binary (case-sensitive) collation is matched case-sensitively by search.

## Common mistakes

### Search doesn't find a price

**Why:** number columns match a search term exactly, so `19` doesn't find `19.90`.

**Fix:** filter instead:

```text
?filter[price][gte]=19&filter[price][lt]=20
```

### `?sort=-createdAt` is refused

**Why:** field names are the migration's column names, so it's `created_at`.

**Fix:**

```text
?sort=-created_at
```

### "is not supported" for `page` or `perPage`

**Why:** the generated API's paging parameters are `page[number]` and `page[size]`, and unknown parameters are refused instead of ignored.

**Fix:**

```text
?page[number]=2&page[size]=25
```

### I can't filter on a column

**Why:** it's hidden or secret, it's JSON, or its type has no such operator.

**Fix:** pick an allowed field and operator; for long text, use `contains`:

```text
?filter[body][contains]=launch
```

### PowerShell breaks my filter address

**Why:** `[`, `]` and `&` mean something to PowerShell, and `curl` is a different command there.

**Fix:** use `curl.exe` and wrap the address in double quotes:

```powershell
curl.exe "http://localhost:3000/api/posts?filter[status]=draft&sort=-created_at"
```

## Next steps

- [Resources](../crud/): the rest of the generated API.
- [Customising Screens](../crud-customising/): what decides a screen's columns and fields.
- [ORM: Querying](../orm-querying/): the same in your own code.
