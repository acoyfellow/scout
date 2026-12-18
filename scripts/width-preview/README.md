# Local Scout width preview

A single-use verification run, **not** a public Worker route or an autonomous patch writer. No API keys, model calls, remote job submissions or repository writes. Use trusted local clones with these commits available (fetch the corresponding PR heads if needed):

- Cloudterm `7f33b77` plus acoyfellow/cloudterm#1 `91bf3bc`
- Firstlight acoyfellow/firstlight#1 `d43b139`
- Build the native CLI at acoyfellow/mutant#2 `11d8ada` with `cargo build --locked`. The operator supplies the trusted binary.

With Node 22.23.4, Bun 1.4.4 and Git on PATH:

```sh
node scripts/width-preview/server.mjs ../cloudterm ../firstlight ../mutant/target/debug/mutant
```

Open the printed loopback URL. Startup discovers survivors in `src/wcwidth.ts` at the baseline. Click **Verify draft** once to run the same six mutations at the pinned draft head, check matching IDs, read the live Firstlight ledger and reverify the pinned signed calibration against a reconstructed harness and fresh native report. The verifier checks the selected entry, not every ledger signature. A single failed or successful dispatch consumes the slot. Each measurement has a 45-second command budget and 4-second per-mutant timeout. No command, target or ref comes from the browser. Restart to reset. Temporary clones isolate files, not arbitrary processes; this is not a sandbox for untrusted code.

Expected: four baseline findings and a verified 6/6 claim for the draft. Reload retains the result in server memory. The preview is deliberately separate from the production scan pipeline and does not enable general dispatch.
