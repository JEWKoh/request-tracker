# Design: Part 4a UI Polish

Derived from `requirements.md` and `SPEC.md` (as changed by pull request #30). If this document and `SPEC.md` disagree, `SPEC.md` wins. Requirement references are written `R<n>.<criterion>`, for example R4.3.

The existing `web` code was read to write this design. File names below are the real ones in `web/src/`.

## 1. Scope

### In scope
- `validateRequestFields`, the assignee options constant and the title validation behaviour (tasks 4a.1, 4a.2, R1, R2, R4).
- The create form: label, placeholder, helper text, character count, priority select, no assignee, "Request created." (tasks 4a.2, 4a.4, R3, R6).
- The edit form: shared validation, assignee select, out-of-list assignee (task 4a.3, R5).
- One responsive layout at 768 px, the unchanged header, focus on the detail heading, the selected-row marker (task 4a.5, R7-R9).
- The hint, the empty list, the loading state and the list error with Retry (task 4a.6, R10).
- Custom properties, 44 px targets, button states and badge styles (task 4a.7, R11).
- One README line (task 4a.8, R12).

### Not in scope
- `history`, `realtime` and `workflow`, their contracts, and every task number outside Part 4a (R13.1).
- The status bar (task 4.6), the accessibility checks (task 4.12) and Playwright tests.
- Fixing the lost draft after a rejected save (listed in `PROGRESS.md` under Part 4 hardening). The edit form keeps its rollback behaviour.
- Dark mode, a separate mobile layout, new packages, animation.

## 2. Technical design

### 2.1 Files changed

All paths are under `web/src/`. Nothing is moved or renamed. New files are marked *(new)*.

| File | Change | Task |
|---|---|---|
| `features/requests/api/schemas.ts` | Export `TITLE_MAX_LENGTH = 200` and use it in `titleSchema`, so 200 is written once. Messages in `titleSchema` stay, because they only apply to responses. | 4a.1 |
| `features/requests/lib/validateRequestFields.ts` *(new)* | The pure validator. | 4a.1 |
| `features/requests/components/options.ts` | Add `assigneeOptions`. | 4a.1 |
| `features/requests/lib/assigneeSelectOptions.ts` *(new)* | Turns `assigneeOptions` and the current assignee into select options. | 4a.3 |
| `features/requests/hooks/useTitleValidation.ts` *(new)* | The "when does the error show" state, shared by both forms. | 4a.2, 4a.3 |
| `shared/ui/Input.tsx` | Add optional `hint` (helper text) and `count` props. `aria-describedby` lists the error first, then the hint, so the accessible description reads "Enter a title. Up to 200 characters." | 4a.2 |
| `shared/ui/Button.tsx` | Add `variant` (`primary` by default, or `secondary`). | 4a.7 |
| `features/requests/components/CreateRequestForm.tsx` | Label, placeholder, hint, count, `validateRequestFields`, the touched rule, "Request created.", focus return. | 4a.2, 4a.4 |
| `features/requests/components/EditRequestForm.tsx` | `validateRequestFields`, the touched rule, the assignee select, `headingRef`, `tabIndex={-1}` on the heading. | 4a.3, 4a.5 |
| `features/requests/components/RequestList.tsx` | `aria-current`, loading status, new empty text, Retry, optional `onSelect`. | 4a.5, 4a.6 |
| `app/page.tsx` | The hint, the detail heading focus. The header markup is not touched. | 4a.5, 4a.6 |
| `app/globals.css` | Custom properties, 768 px breakpoint, targets, button states, selected marker, placeholder colour. | 4a.5, 4a.7 |
| `README.md` | One line in the features list. | 4a.8 |

### 2.2 Validation (R1, R4)

```ts
// features/requests/lib/validateRequestFields.ts
export const MESSAGES = {
  titleEmpty: 'Enter a title.',
  titleTooLong: (n: number) => `Title must be 200 characters or fewer. You have ${n}.`,
}
export function validateRequestFields(values: { title: string }): { title?: string } {
  const length = values.title.trim().length   // JavaScript length of the trimmed text (user decision)
  if (length === 0) return { title: MESSAGES.titleEmpty }
  if (length > TITLE_MAX_LENGTH) return { title: MESSAGES.titleTooLong(length) }
  return {}
}
```

- It takes `{ title }` only. Priority and assignee come from selects and cannot be invalid (SPEC.md, Fields).
- The existing create form validates with `titleSchema.safeParse`. That call is replaced by this function, so the two forms cannot drift. The edit form's `assigneeSchema` call is removed, because a select cannot produce an invalid value.
- The server stays the final judge. If `history` rejects a call, the existing generic error shows through `errorMessage` (R1.9).

**When the error shows.** `useTitleValidation(title)` keeps three booleans in `useState`, which is local UI state (section 6 of SPEC.md):

| Boolean | Set to true | Reset |
|---|---|---|
| `touched` | On the title's `onBlur` | After a successful create |
| `typed` | On the title's `onChange`, through `markTyped` | After a successful create |
| `submitted` | On any submit attempt | After a successful create |

It returns `{ error, onBlur, markTyped, markSubmitted, reset, validate }`. `error` is the message from `validateRequestFields(...)` when `(touched && typed) || submitted`, else `undefined`. Because `error` is computed on each render, it updates as the user types and clears when the title is valid, and nothing shows in an untouched field or in a field that lost focus without being typed in (R4.1, R4.2). `typed` is set by an edit event and not by comparing the value, so typing and then deleting back to the old value still counts as typed.

After a successful create, `reset()` clears all three booleans and focus returns to the empty title. Clicking elsewhere then blurs a field the user has not typed in, so no error shows. Both forms call `markTyped` from the title's `onChange`.

On a submit with an error, the form calls `markSubmitted()`, sends nothing, and focuses the title input with a ref (R4.3). The title input gets `aria-invalid="true"` and `aria-describedby` that names the error (R4.4). The existing `Input` already does both.

**Counting.** The character count `n/200` shows when the trimmed length is more than 160, and uses the same length (R3.9). It is a plain `<p>` with no `role` or `aria-live`.

### 2.3 Assignee options (R2)

```ts
// features/requests/components/options.ts (added)
export const assigneeOptions: readonly { value: string | null; label: string }[] = [
  { value: null, label: 'Unassigned' },
  { value: 'Alice', label: 'Alice' }, { value: 'Bob', label: 'Bob' },
  { value: 'Carol', label: 'Carol' }, { value: 'Dan', label: 'Dan' }, { value: 'Erin', label: 'Erin' },
  { value: 'on-call', label: 'on-call' },
]
```

`assigneeSelectOptions(current: string | null)` returns options for the shared `Select`, whose values are strings:
- `null` becomes the value `''`, as the edit form already does for its draft (`request.assignee ?? ''`).
- If `current` is a non-null string that is not one of the option values, one more option `{ value: current, label: current }` is added at the end (R5.2).
- The edit form's `draftChanges` already turns `''` back into `null` and trims, so what the form sends does not change.

Only `EditRequestForm` imports it (R2.3). The constant is not exported from the feature's `index.ts`.

### 2.4 Create form (R3, R6)

The form has a title input, a priority select and the Create button. It sends `{ title, priority, actor }` through `useCreateRequest`, as today (R3.11). A new request starts with `assignee` `null` because `history` defaults it (SPEC.md section 5).

| Element | Detail |
|---|---|
| Title label | `Title (required)` |
| Placeholder | `Replace the broken office monitor`. The placeholder colour is `var(--placeholder)`. |
| Helper text | `Up to 200 characters.` with its own `id`, listed in `aria-describedby` |
| `maxLength` | Not set |
| Priority | Unchanged: Low, Normal, High, default Normal |
| Status message | `<p aria-live="polite">` that is always in the form. It is empty until a create succeeds. It has no `role="status"`, because the page already has the live-updates region with that role, and the existing tests F-2.9 and F-2.10 find it with `getByRole('status')`, which fails when there are two. |

**On success** (`onSuccess` of `create.mutate`, which already runs only after `history` answers):
1. `setTitle('')`, `setPriority('normal')`, `validation.reset()`.
2. Focus the title input.
3. Set the status message to `Request created.`

**The message is cleared** in `onChange` of the title (the user types again) and at the start of `handleSubmit` (the user submits again). A programmatic `setTitle('')` does not fire `onChange`, so it does not clear the message (R6.5).

### 2.5 Edit form (R5)

The existing flow stays: `draftChanges`, Save disabled when `Object.keys(changes).length === 0`, optimistic `useUpdateRequest` with rollback, and the page's `key` that restarts the form after an undo.

Changes:
- Title input: same label, placeholder, hint, count and `useTitleValidation` as the create form. The title is validated from the draft, and the existing check on the changed title only is replaced.
- The assignee text `Input` becomes a `Select` with `assigneeSelectOptions(request.assignee)`. The draft value is `request.assignee ?? ''`.
- `<h2 id="edit-heading">` gets `tabIndex={-1}` and takes a `headingRef` prop.
- On an invalid submit: `update.reset()`, the error shows, focus goes to the title, and nothing is sent.

### 2.6 Page, header and layout (R7-R9)

**Header.** The `<header>` in `app/page.tsx` is not edited: the title, `ViewingAsSelect`, `DemoBanner` and `LiveUpdates` stay as they are. No element is added for the status bar (R7).

**Hint.** When `selected` is undefined, the right column renders `<p>Select a request to edit it and see its history.</p>` (R10.1).

**Breakpoint.** In `globals.css`, `@media (min-width: 50rem)` becomes `@media (min-width: 768px)`. Below it the grid is one column in the order form, list, detail, which is the current DOM order. A px value is used because SPEC.md says 768 px.

**Focus on selection.**
```tsx
// app/page.tsx (sketch)
const detailHeading = useRef<HTMLHeadingElement>(null)
const [focusRequests, setFocusRequests] = useState(0)
function handleSelect() {
  if (window.matchMedia?.('(max-width: 767.98px)').matches) setFocusRequests((n) => n + 1)
}
useEffect(() => {
  if (focusRequests === 0) return
  detailHeading.current?.focus()
  detailHeading.current?.scrollIntoView?.()
}, [focusRequests])
// <RequestList onSelect={handleSelect} .../>   <EditRequestForm headingRef={detailHeading} .../>
```
- `RequestList` calls `selectRequest(id)` and then `onSelect?.(id)`. The page decides what to do, so the `requests` feature does not know about layout.
- The effect runs after the commit in which the detail area renders, so the heading exists. Selecting the same row again focuses the heading again.
- The viewport width is read for behaviour only. The layout is still CSS only (R8.1). The 768 px value is written in two places, the CSS and this query. A test checks that both agree (T-4a.39).
- `matchMedia` and `scrollIntoView` are missing in jsdom, so the code uses optional calls and the tests stub them.
- A live event that changes the selected request does not change `focusRequests`, so it never moves focus.

**Selected row.** `RequestList` keeps `aria-pressed` (three existing tests check it) and adds `aria-current="true"` on the selected row only. In CSS, `.request-item[aria-current='true']` gets a 2 px accent border, a light background and an inset left bar (`box-shadow: inset 0.25rem 0 0 var(--accent)`). The bar and the thicker border carry the meaning, and the focus outline stays different from it (R9.2).

**Viewport.** Next.js adds `<meta name="viewport" content="width=device-width, initial-scale=1">` by default, and `app/layout.tsx` exports only `metadata`. B11b confirms this in the built HTML, and a test checks that `layout.tsx` exports no `viewport` that limits zoom (R8.8).

### 2.7 List states (R10)

In `RequestList`:

| State | Output |
|---|---|
| `isPending` | `<p role="status">Loading requests…</p>` |
| `error` | `<p role="alert">{errorMessage(error)}</p>` (existing) and `<Button variant="secondary" onClick={() => refetch()} disabled={isFetching}>Retry</Button>` |
| Empty list | `<p>No requests yet. Create the first one above.</p>` |

`refetch` and `isFetching` come from the `useRequests` result, which is the `useQuery` result already. The hook and the query key do not change. Retry is the only addition to the existing error state.

### 2.8 Visual system (R11)

All values live in `:root` in `globals.css`, in one place. The existing colour properties stay.

**Type scale**

| Property | Value | Used for |
|---|---|---|
| `--font-size-sm` | `0.875rem` (14 px) | Badges, helper text, character count |
| `--font-size-base` | `1rem` (16 px) | Body, inputs, selects, buttons |
| `--font-size-lg` | `1.25rem` (20 px) | `h2` |
| `--font-size-xl` | `1.75rem` (28 px) | `h1` |
| `--line-height-base` | `1.5` | Body and inputs |
| `--line-height-heading` | `1.4` | Headings |

**Spacing scale** (4 px steps, in `rem`): `--space-1` `0.25rem`, `--space-2` `0.5rem`, `--space-3` `0.75rem`, `--space-4` `1rem`, `--space-6` `1.5rem`, `--space-8` `2rem`. Existing values such as `0.375rem` become the nearest step.

**Sizes and colours**

| Property | Value |
|---|---|
| `--target-min` | `2.75rem` (44 px) |
| `--surface` | `#ffffff` |
| `--surface-selected` | `#eff6ff` |
| `--placeholder` | `#4b5563` (7.6:1 on `--surface`) |
| `--border` | `#6b7280` (4.8:1 on `--surface`). It was `#9ca3af`, which is 2.5:1. *(User decision.)* |
| `--accent-hover` | `#1e40af` |
| `--accent-active` | `#1e3a8a` |

**Badge values** (the current colours, written once)

| Tone | Background | Text | Used by |
|---|---|---|---|
| neutral | `--badge-neutral-bg: #e5e7eb` | `--badge-neutral-fg: #1f2937` | Low priority |
| info | `--badge-info-bg: #dbeafe` | `--badge-info-fg: #1e3a8a` | Normal priority |
| success | `--badge-success-bg: #dcfce7` | `--badge-success-fg: #14532d` | As today |
| danger | `--badge-danger-bg: #fee2e2` | `--badge-danger-fg: #7f1d1d` | High priority |

Badge shape: `--badge-padding-x: var(--space-2)`, `--badge-radius: 999px`, `--badge-font-size: var(--font-size-sm)`. The tone-to-value mapping in `PriorityBadge` and `StatusBadge` does not change, and every badge still contains its text.

**Rules**
- `.field input, .field select, .button, .request-item { min-height: var(--target-min); }` (R11.5). The text input gets the same height as the select, as decided.
- `.field input, .field select, .button { font-size: var(--font-size-base); line-height: var(--line-height-base); }` (R11.8).
- `.field input::placeholder { color: var(--placeholder); }` (R3.6).
- `body { background: var(--surface); }` is the page background. Input and select borders use `var(--border)` (4.8:1). Primary and secondary button borders use `var(--accent)` (6.7:1). The disabled button border uses `var(--border)`. All are above the 3:1 needed (R11.11).
- `:focus-visible` keeps its 3 px outline, and no rule removes outlines (R11.6).
- Buttons: `.button` is primary (accent fill, white text). `.button-secondary` is white with an accent border and text. `:hover` and `:active` use `--accent-hover` and `--accent-active` for primary, and `:disabled` stays grey and `not-allowed`. The three look different from each other (R11.4). Create and Save are primary. Undo and Retry are secondary.
- No `transition` or `animation` is added (R11.7).
- Long titles keep `overflow-wrap: anywhere`, controls get `max-width: 100%` and the flex rows keep `flex-wrap`, so nothing forces horizontal scrolling at 320 px.

### 2.9 Trust boundaries and errors

- Nothing new crosses a boundary. The forms send the same bodies, and `history` still validates everything (R1.9, R13.5).
- User text renders as text. No `dangerouslySetInnerHTML`.
- Server rejections and invalid responses show the existing generic message and, on an optimistic edit, roll back as today.
- The status message holds only the fixed text `Request created.` and never the title.

### 2.10 Existing tests that change

Some SPEC.md texts replace texts that existing tests query by exact string. Those tests fail until the string in the query is updated. Only the expected string or label changes, in the commit that causes the change. No assertion is weakened or deleted, and the pull request description lists the number of assertions touched (R13.8). Test names are not assertions and stay as they are.

| Change in SPEC.md | Assertions touched | Task |
|---|---|---|
| Empty list text becomes `No requests yet. Create the first one above.` | 17 lines in 4 files: `page.test.tsx` 9, `page.live.test.tsx` 5, `CreateRequestForm.test.tsx` 2, `RequestList.test.tsx` 1 | 4a.6 |
| Create form title label becomes `Title (required)` | 18 `getByLabelText('Title')` lines in 5 files | 4a.2 |
| Edit form title label becomes `Title (required)` | 9 lines: `page.test.tsx` 7 and `EditRequestForm.test.tsx` 2 | 4a.3 |
| Create form title messages become `Enter a title.` and `Title must be 200 characters or fewer. You have N.` | 3 `toHaveAccessibleDescription` lines. Each also gains the hint, because the description is now the error, then "Up to 200 characters." | 4a.2 |

That is 47 changed strings on 46 lines, because the F-1.6 line in `page.test.tsx` changes both the label and the message. The counts come from the code as it is now and are checked again in each pull request. Two existing tests, F-2.9 and F-2.10 in `page.live.test.tsx`, call `getByRole('status')` on the whole page. They need no change, because the create form's message region has no `role` (section 2.4).

## 3. Functional test specs

F-4a.9 and F-4a.10 are the two user checks fixed in `SPEC.md`, so the numbering skips from 8 to 11 for the automated scenarios that follow. The two user checks belong to the part's completion list and not to a task. Every other ID is implemented in exactly one task.

| ID | Scenario | Given | When | Then | Task |
|---|---|---|---|---|---|
| F-4a.1 | No error while typing | The create form is empty and untouched | I type a title and leave the field with a valid title | No error shows at any point | 4a.2 |
| F-4a.2 | Error after leaving an emptied title | The create form is empty | I type a character, delete it, and tab away | "Enter a title." shows next to the field, and the field is marked invalid | 4a.2 |
| F-4a.3 | Submit an empty title | The create form is empty and untouched | I press Create request | "Enter a title." shows, focus is in the title, and nothing is created | 4a.2 |
| F-4a.4 | Title of only spaces | The create form is open | I type three spaces and press Create request | Same result as an empty title | 4a.2 |
| F-4a.5 | Title too long | I typed 201 characters | I leave the field | "Title must be 200 characters or fewer. You have 201." shows, and it clears when I delete one character | 4a.2 |
| F-4a.6 | Character count | The create form is open | I type 160 characters, then one more | The count is hidden at 160 and shows "161/200" at 161 | 4a.2 |
| F-4a.7 | Create succeeds | A valid title and priority High | I press Create request | The request appears in the list as Unassigned, the form is empty, focus is in the title and "Request created." is announced | 4a.4 |
| F-4a.8 | Message stays, then clears | "Request created." shows | I type in the title | The message disappears. After the next successful create it shows again | 4a.4 |
| F-4a.9 | User check: widths | The live link is open | I view it at 320, 768 and 1280 px wide | There is no horizontal scrolling and the layout matches the rules | Completion list |
| F-4a.10 | User check: empty title | The live link is open | I submit an empty title | The message shows and focus moves to the title | Completion list |
| F-4a.11 | Create form has no assignee | The create form is open | I look at its controls | There are a title, a priority and a Create button, and no assignee control | 4a.2 |
| F-4a.12 | Pick an assignee | A request is selected | I choose Bob in Assignee and press Save | The list and history show Bob as assignee | 4a.3 |
| F-4a.13 | Assignee options | A request is selected | I open Assignee | The options are Unassigned, Alice, Bob, Carol, Dan, Erin and on-call, in that order | 4a.3 |
| F-4a.14 | Assignee outside the list | A request's assignee is "Zed" | I open it | Assignee shows "Zed" as the selected, last option. Changing only the priority and pressing Save leaves the assignee "Zed" | 4a.3 |
| F-4a.15 | Edit validation | A request is selected | I clear the title and press Save | The same message shows, focus is in the title, and nothing is sent | 4a.3 |
| F-4a.16 | Save needs a change | A request is selected | I open it and change nothing | Save is disabled | 4a.3 |
| F-4a.17 | Rollback and undo | A request is selected and `history` rejects a save | I save a change, then later undo a change | The rejected change rolls back and shows the error. After Undo the form shows the server's values | 4a.3 |
| F-4a.18 | Hint | Nothing is selected | I open the page | The detail area says "Select a request to edit it and see its history." The hint goes away when I select a request | 4a.6 |
| F-4a.19 | Empty list | There are no requests | I open the page | The list says "No requests yet. Create the first one above." | 4a.6 |
| F-4a.20 | Loading | The list is still loading | I open the page | "Loading requests…" shows as a status message | 4a.6 |
| F-4a.21 | List error and Retry | The list call fails | I press Retry after the service recovers | The generic error and a Retry button show first, then the list appears | 4a.6 |
| F-4a.22 | Selected row | Two requests exist | I select the first | The first row has a marker besides colour and is exposed as current. The second is not | 4a.5 |
| F-4a.23 | Focus on a narrow screen | The screen is below 768 px | I select a request | Focus moves to the detail heading and it scrolls into view | 4a.5 |
| F-4a.24 | Focus on a wide screen | The screen is 768 px or wider | I select a request | Focus stays on the row | 4a.5 |
| F-4a.25 | Header unchanged | The page is open | I look at the header | It holds the page title, Viewing as, the demo banner (in demo mode) and the live-update announcements, and no empty element is added | 4a.5 |
| F-4a.26 | Labels and placeholder | The create form is open | I look at the title field | It has the visible label "Title (required)" and the placeholder text. The helper text "Up to 200 characters." is read as its description | 4a.2 |
| F-4a.27 | No error after a create and a click elsewhere | I created a request, and focus returned to the empty title | I click a request row | No error shows on the create form | 4a.2 |

## 4. Technical test specs

Test names start with the ID, for example `it('T-4a.1 returns no error for a 200 character title')`. CSS tests read `src/app/globals.css` as text with Node `fs`, because Vitest does not apply it in jsdom.

| ID | Level | Component | Case | Expected | Task |
|---|---|---|---|---|---|
| T-4a.1 | Unit | `validateRequestFields` | Empty title | `{ title: 'Enter a title.' }` | 4a.1 |
| T-4a.2 | Unit | `validateRequestFields` | Title of only spaces and tabs | Same as empty | 4a.1 |
| T-4a.3 | Unit | `validateRequestFields` | 200 characters | No errors | 4a.1 |
| T-4a.4 | Unit | `validateRequestFields` | 201 characters | `Title must be 200 characters or fewer. You have 201.` | 4a.1 |
| T-4a.5 | Unit | `validateRequestFields` | 200 characters inside 5 leading and trailing spaces | No errors, because it trims first | 4a.1 |
| T-4a.6 | Unit | `validateRequestFields` | 201 characters inside 5 trailing spaces | N is 201, the trimmed length | 4a.1 |
| T-4a.7 | Unit | `validateRequestFields` | A string with a character outside the Basic Multilingual Plane | Counted by JavaScript `length` (the character counts as 2) | 4a.1 |
| T-4a.8 | Unit | `assigneeOptions` | Order | `null`, Alice, Bob, Carol, Dan, Erin, `on-call` | 4a.1 |
| T-4a.9 | Unit | `assigneeOptions` | Names | At most 5 names besides Unassigned and `on-call` | 4a.1 |
| T-4a.10 | Unit | `assigneeOptions` | Required entries | `on-call` and the Unassigned entry with value `null` are present | 4a.1 |
| T-4a.11 | Unit | `TITLE_MAX_LENGTH` and `titleSchema` | Schema limit | `titleSchema` accepts 200 and rejects 201, using the same constant | 4a.1 |
| T-4a.12 | Unit | `assigneeSelectOptions` | `null` and a listed name | The list has no extra option, and `null` maps to value `''` | 4a.3 |
| T-4a.13 | Unit | `assigneeSelectOptions` | Assignee `Zed` | One extra option `Zed` is added at the end | 4a.3 |
| T-4a.14 | Component | `useTitleValidation` | Untouched, typing | `error` is undefined, even for an invalid title | 4a.2 |
| T-4a.15 | Component | `useTitleValidation` | Type, blur, then fix the title | Error shows after typing and blur, then clears as the title becomes valid | 4a.2 |
| T-4a.16 | Component | `useTitleValidation` | Submit attempt on an untouched field | Error shows | 4a.2 |
| T-4a.17 | Component | `CreateRequestForm` | Labels and hint | The input is found by label `Title (required)`, has the placeholder, has no `maxLength`, and its description includes "Up to 200 characters." (with an error, the description is the error, then the hint) | 4a.2 |
| T-4a.18 | Component | `CreateRequestForm` | Controls | A priority select with default Normal exists, and there is no control labelled Assignee | 4a.2 |
| T-4a.19 | Component | `CreateRequestForm` | Submit an empty title | The fake client gets no call, the error is shown, `aria-invalid="true"`, and the title has focus | 4a.2 |
| T-4a.20 | Component | `CreateRequestForm` | Count | Not shown at 160 characters, shows `161/200` at 161, and is not inside a live region | 4a.2 |
| T-4a.21 | Component | `CreateRequestForm` | Valid submit | The client gets `{ title, priority, actor }` with the trimmed title and no `assignee` | 4a.2 |
| T-4a.22 | Component | `CreateRequestForm` | After success | Title is empty, priority is Normal, errors are cleared, the title has focus | 4a.4 |
| T-4a.23 | Component | `CreateRequestForm` | The message | An element with `aria-live="polite"`, present before the create, holds "Request created." after success, and holds nothing before the response | 4a.4 |
| T-4a.24 | Component | `CreateRequestForm` | Clearing the message | The message is removed when the user types in the title, and when the user submits again | 4a.4 |
| T-4a.25 | Component | `CreateRequestForm` | A rejected create | The form is not cleared and the existing generic error shows | 4a.2 |
| T-4a.26 | Component | `EditRequestForm` | Shared validation | An empty, a 201 character and a whitespace-only title show the same messages, send nothing and focus the title | 4a.3 |
| T-4a.27 | Component | `EditRequestForm` | Assignee select | Found by label `Assignee`, options in the constant's order, current value selected, and choosing Bob sends `changes: { assignee: 'Bob' }` | 4a.3 |
| T-4a.28 | Component | `EditRequestForm` | Unassigned | Choosing Unassigned sends `changes: { assignee: null }` | 4a.3 |
| T-4a.29 | Component | `EditRequestForm` | Out-of-list assignee | The extra option is selected, and saving another change sends no `assignee` | 4a.3 |
| T-4a.30 | Component | `EditRequestForm` | Existing behaviour | Save disabled with no change, rollback after a rejection, and the form follows the server's values after an undo (existing tests stay green) | 4a.3 |
| T-4a.31 | Component | `Page` | Header | The header holds the title, Viewing as, the demo banner in demo mode and the live-update region, and has no empty child element | 4a.5 |
| T-4a.32 | Component | `Page` | Hint | The hint shows with nothing selected, and is gone when a request is selected | 4a.6 |
| T-4a.33 | Component | `Page` | Narrow focus | With `matchMedia` stubbed as narrow, selecting a request moves focus to the detail heading and calls `scrollIntoView` | 4a.5 |
| T-4a.34 | Component | `Page` | Wide focus | With `matchMedia` stubbed as wide, focus stays on the row | 4a.5 |
| T-4a.35 | Component | `RequestList` | Selected row | The selected row has `aria-current="true"` and others have none, and `aria-pressed` still works | 4a.5 |
| T-4a.36 | Component | `RequestList` | Loading | `Loading requests…` is in a `status` role | 4a.6 |
| T-4a.37 | Component | `RequestList` | Empty | `No requests yet. Create the first one above.` shows | 4a.6 |
| T-4a.38 | Component | `RequestList` | Error and Retry | The generic error shows with a Retry button, and pressing it calls the client again and shows the list | 4a.6 |
| T-4a.39 | Unit | `globals.css` | Breakpoint | Contains `min-width: 768px` and does not contain `50rem`, and the `matchMedia` query in the page uses the same 768 | 4a.5 |
| T-4a.40 | Unit | `globals.css` | Custom properties | The type scale, the spacing scale, `--target-min` and every badge property are defined in `:root` | 4a.7 |
| T-4a.41 | Unit | `globals.css` | Sizes | `--font-size-base` is at least `1rem`, `--line-height-base` is at least 1.4, and every `--space-*` is a multiple of 4 px | 4a.7 |
| T-4a.42 | Unit | `globals.css` | Placeholder | A `::placeholder` rule sets `color` to `var(--placeholder)`, and `--placeholder` has at least 4.5:1 contrast on `--surface` | 4a.7 |
| T-4a.43 | Unit | `globals.css` | Badge and button contrast | Each badge text and background pair, the primary button text, the disabled button text and the error colour have at least 4.5:1 contrast | 4a.7 |
| T-4a.44 | Unit | `globals.css` | Focus and motion | A `:focus-visible` rule with an outline exists, no rule sets `outline: none`, and the file has no `transition` or `animation` | 4a.7 |
| T-4a.45 | Unit | `globals.css` | Targets | A rule gives `.field input`, `.field select`, `.button` and `.request-item` a `min-height` of `var(--target-min)` | 4a.7 |
| T-4a.46 | Component | `PriorityBadge`, `StatusBadge` | Text | Each value renders its text | 4a.7 |
| T-4a.47 | Component | `Button` | Variants | `primary` and `secondary` have different classes, and `disabled` is applied | 4a.7 |
| T-4a.48 | Unit | `app/layout.tsx` | Viewport | It exports no `viewport` that sets `userScalable` false or a `maximumScale` | 4a.5 |
| T-4a.49 | Unit | `globals.css` | Border contrast | `--border` and `--accent` each have at least 3:1 contrast against `--surface`, `body` uses `--surface`, and the input, select and button rules take their `border` colour from `--border` or `--accent` | 4a.7 |
| T-4a.50 | Component | `useTitleValidation` | Blur without typing, then type and blur | No error after the first blur. The error shows after typing and a second blur, and `reset` returns the hook to this untouched state | 4a.2 |
| T-4a.51 | Component | `EditRequestForm` | Clear the title and leave the field | `Enter a title.` shows and the title has `aria-invalid="true"` | 4a.3 |
| T-4a.52 | Component | `EditRequestForm` | Open a request and leave the title without typing | No error shows | 4a.3 |

Each ID above is in exactly one task. Task 4a.8 has no test. It is checked by opening the README. The layout itself is a user check (F-4a.9).

## 5. Decisions recorded

These were decided by the user and are built as written.

1. **Existing tests:** update only the expected string or label, in the commit that causes the change. List the number of assertions touched in the pull request description. Nothing is weakened or deleted (section 2.10, R13.8).
2. **`aria-pressed` stays** next to `aria-current="true"` on the selected row.
3. **Text inputs are 44 px high** (R11.5).
4. **Choices where SPEC.md is silent:** the count shows when the trimmed length is more than 160, "Request created." is visible text in a polite live region inside the form, the detail heading gets `tabIndex={-1}`, and on a narrow screen focus moves on every click on a row, including the selected one.
5. **Borders are darkened.** `--border` is `#6b7280`, and input and button borders are at least 3:1 against the page background. This is in `SPEC.md` (pull request #30) and in R11.11. The check is T-4a.49.
