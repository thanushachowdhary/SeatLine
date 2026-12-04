<!-- LOVABLE:BEGIN -->
> [!IMPORTANT]
> This project is connected to [Lovable](https://lovable.dev). Avoid rewriting
> published git history — force pushing, or rebasing/amending/squashing commits
> that are already pushed — as it rewrites history on Lovable's side and the
> user will likely lose their project history.
>
> Commits you push to the connected branch sync back to Lovable and show up in
> the editor, so keep the branch in a working state.

## What Lovable manages

Rules outside this block are the project's own. Change the pieces below in
Lovable, not by hand. With the [Lovable MCP](https://mcp.lovable.dev)
connected, `send_message` asks Lovable to do it; otherwise ask the user to
use the editor.

- **Database.** Do not add or edit `supabase/migrations/` or `drizzle/`.
  Ask Lovable to change the schema.
- **Generated files.** Do not edit a file whose header says it is automatically
  generated.
- **AI gateway.** Keep model calls on Lovable's gateway, and keep
  `LOVABLE_API_KEY` out of browser code.
- **Connectors.** Lovable provides native connectors. `list_connectors` shows
  which are enabled; `add_connector` only returns the dashboard link. When a
  connector is enabled, calls go through the connector gateway and need
  `LOVABLE_API_KEY`. When Lovable does not provide one, users can bring their
  own key and store it in Secrets.
- **Secrets.** Lovable manages them. Do not put secret values in the repo.
<!-- LOVABLE:END -->

## Seat booking rules (project)

- All seat changes (hold, confirm, cancel) go through the SQL functions `place_hold`, `confirm_hold`, `cancel_hold`, `cancel_booking`; clients have no write grants on `holds`/`bookings`. Why: the functions lock the trip row so capacity can never be oversold.
- Hold expiry is derived (`status = 'active' AND expires_at > clock_timestamp()`), never swept by a scheduled job. Why: seats return the instant the TTL lapses and no cron keeps the database awake.
- Seat counts for a trip come from `trips_with_seats()`, not from reading `holds`/`bookings` directly. Why: other people's holds are private under RLS.
- The confirm idempotency key is made once per hold by `confirmKeyFor` in `src/lib/seat-rules.ts` and reused on every retry. Why: retries must return the same booking.
- Pages call the database from the browser client (`src/lib/seats.ts`, `src/hooks/use-seat-actions.ts`) under RLS; signed-in pages live under `src/routes/_authenticated/` (`ssr: false`).
- Countdowns use the server clock via `useServerNow`. Why: a wrong device clock must not misreport a 2-minute hold.
- People-facing wording says "event"/"events" (routes `/events`, `/events/$eventId`); the database keeps `trips` / `trip_id` / `departs_at` (the start time), and `trips.origin`/`destination` are deprecated in favour of `venue`. Why: the user changed from trips to buses to events after the tables existed, and renames are breaking.
- Every hold and booking carries exact `seat_numbers`; `place_hold` takes the chosen seat numbers and refuses the whole hold if any is taken. Taken seats for the layout come from `trip_seat_map()`. Seat labels (row letter + number, eight per row) are defined in `seatLabel` (`src/lib/seat-rules.ts`) and `seat_label` (SQL) and must stay in step.
- The colour theme lives only in the `:root` tokens of `src/styles.css`; `--signal` is reserved for seats on hold and `--success` for the viewer's own bookings. Why: a theme change must not touch components or blur seat states.
