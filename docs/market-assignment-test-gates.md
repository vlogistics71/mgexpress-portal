# Assignment guard deployment hold

Read-only audit: Phoenix locked; no assignment guard installed; two assigned orders have unclassified drivers; no non-Colorado delivery stops. No isolated database branch is available.

Do not apply the staged assignment guard with the settings migration. Correct withdrawn-offer handling and guard later stop inserts/edits. Test Denver legacy assignments, contractor offer/accept/select/handoff/release, cancellations, unassignment, route edits and multi-stop transactions, including concurrent updates, in an isolated database. Verify trigger privileges and rollback. Remove Denver-only schema restrictions only in a separate reviewed launch migration.

Settings are planning-only and never change market activation flags, orders or payments.
