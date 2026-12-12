# ReplyGap

**Can you tell whether the label printed?** A parcel sorter sends job P17. The call times out. A retry succeeds. The identical client log is consistent with one printed label or two.

ReplyGap is an offline Windows host tool for testing synchronous messaging designs targeting **QNX OS 8.0**. It finds pairs of executions with identical timed client observations and different server effects. Compare four policies, walk the interleaving, export a reproducible report and check an instrumented event stream.

![Two identical timed observations with different effects](twin.png)

## Run it in a minute

1. Extract the repository, keeping its files together. Open **index.html** in a current desktop browser. No build, server, network connection or SDK is needed for the lab.
2. Press **Replay**. At tick 6 both clients leave. Only one counter has advanced. At tick 26 the retry makes the mismatch visible.
3. Choose **Inspect run B**. Switch from **Blind abort** to **Commit-aware**, then to **Receipt ledger**. Check both the number of labels and the first return tick.
4. Open **Coverage**. Select timer 9. Compare 555 unsafe input tuples to 510 at timer 6. Select a cell to replay an order from that part of the grid.
5. Try the [hands-on codelab](CODELAB.md) or load the [synthetic trace](sample.tsv) under **Trace check**.

### Build and test

The primary target is a Windows development workstation. The analysis target is a QNX OS 8.0 local channel. The host uses HTML, Canvas and plain JavaScript. Optional command-line runs require Node.js 20 or newer and use only built-in modules. Host checks used Windows, Chrome and Node.js 24.24.0.

Run these commands at the repository root.

```sh
node test.cjs
node replygap.cjs compare lab.json
node replygap.cjs scan lab.json
node replygap.cjs check plain lab.json
node replygap.cjs check phase lab.json
node replygap.cjs check ledger lab.json
node replygap.cjs trace sample.tsv
```

`check plain` and `trace sample.tsv` intentionally return 1. A successful one-effect check returns 0. Invalid input returns 2. The check reports lateness separately. A zero exit code does not certify a deadline.

**Reproduce a result.** In the browser, open **Timing bounds and reproducible reports**, choose **Export report** and verify the result there or with `node replygap.cjs verify replygap-report.json`. For a shell with UTF-8 redirection, `node replygap.cjs export lab.json > report.json` produces the same data. Use `node replygap.cjs export lab.json | Set-Content -Encoding utf8 report.json` in Windows PowerShell. Verification recomputes the canonical JSON, including field order. It checks reproducibility, not authenticity.

## What the model covers

The client calls `TimerTimeout` immediately before `MsgSend` with both `_NTO_TIMEOUT_SEND` and `_NTO_TIMEOUT_REPLY`. The first transaction starts at tick 0. At receive tick R, `MsgReceive` changes the sender's state from SEND to REPLY. Commit occurs W ticks after acceptance. The ordinary reply is ready A ticks after commit. The timer expires at D, measured from the initial arm. An unblock pulse, when requested, is handled P ticks after expiry.

* **Plain channel.** SEND expiry removes an unreceived request. REPLY expiry releases the client while the accepted work remains live. An old reply fails once the sender has left.
* **Blind abort.** With `_NTO_CHF_UNBLOCK`, REPLY expiry requests a pulse. After checking the pending bit the owner always returns the saved error using `MsgError(rcvid, -1)`. This can report timeout after the effect.
* **Commit-aware.** The same serialized owner checks the pending bit and commit state. It cancels uncommitted work or returns success for a finished job. A regular reply can win before pulse service. A stale pulse has no effect.
* **Receipt ledger.** An unflagged channel allows immediate timeout. The effect and an in-memory receipt share an atomic transition. A stable P17 key suppresses the second effect even if the first reply failed.

The parcel label is a counter increment. A successful retry at the configured absolute tick takes three ticks. It starts after the first worker drains, uses the same job key and can occur only once. Returning an error after a committed effect is the central failure. Lateness is measured on the first call.

### Bounds and evidence

`lab.json` supplies maxima for R, W, A and P. Each is varied from 1 to its maximum. The default grid is 8 × 6 × 5 × 3. For policies without pulse handling P is inert, keeping the input grid identical. A tie branches in all enabled orders. We count a tuple once when **any** branch fails. The number of paths can exceed the tuple count. These counts have no probability interpretation.

| Default timer 6 | Paths | Tuples with two effects | Tuples with a late first return | Maximum overshoot |
|---|---:|---:|---:|---:|
| Plain channel | 915 | 510 | 0 | 0 |
| Blind abort | 1,063 | 275 | 480 | 3 |
| Commit-aware | 1,063 | 0 | 480 | 3 |
| Receipt ledger | 915 | 0 | 0 | 0 |

`explore` in [core.js](core.js) schedules events. `sweep` indexes paths by ordered triples of client tick, result and attempt. A counterexample pair requires different print counts in one bucket. `scan` independently computes timer sensitivity using intervals. `trace` validates event order, one terminal outcome per attempt, pending checks and the total effects. [test.cjs](test.cjs) compares the engine with analytical conditions, exercises ties, projects the default event paths through the log checker and tests malformed input.

The host assumes ideal expiry, a live process, a single serialized owner, reliable local IPC and no overlapping attempts. It excludes signals, scheduling jitter, crashes, lost receipts, partial device effects and concurrent workers. A device may act before software can record a receipt. Real deployments need a device-level idempotency key or reconciliation. This is a bounded design check.

## Optional QNX target experiment

[probe.c](probe.c) is a separate native experiment targeting **QNX OS 8.0, x86_64 under QEMU**, with **QNX SDP 8.0 qcc**. It uses a private channel and a side connection inside one process. It increments a counter without accessing a physical printer. It exercises selected event orders. No QNX target execution is claimed for the supplied results. The probe has not been compiled or run with the SDP in this release.

From a configured SDP host shell, build the optional program.

```sh
qcc -Vgcc_ntox86_64 -Wall -Wextra -O2 probe.c -o probe
```

Transfer `probe` to a writable directory of a QNX 8.0 x86_64 QEMU target using the normal target deployment workflow. Run in the target shell.

```sh
chmod +x probe
./probe plain > plain.tsv
./probe blind > blind.tsv
./probe phase > phase.tsv
./probe phase before > pending.tsv
./probe ledger > ledger.tsv
```

Copy the TSV files back. Run `node replygap.cjs trace phase.tsv` or open **Trace check** and select the file. The main experiment forces a commit before waiting for the timeout. The `before` variant waits before committing. The retry uses a fresh sender after the previous transaction drains. The target uses a nominal 100 ms timer and receive guards. Its timestamps include instrumentation and scheduling overhead. It checks event order independently of the abstract ticks in the grid. If a target run exits 2, discard its incomplete log.

### Bring a trace from your service

One whitespace-separated RG1 log represents one job. The header is `RG1 probe POLICY DEADLINE_US` or `RG1 fixture POLICY DEADLINE_US`. Choose `plain`, `blind`, `phase` or `ledger`. The origin is a producer label. Each following line contains nondecreasing integer microseconds, a stable job key (1–32 ASCII letters, digits, periods, underscores or hyphens), attempt 1 or 2 and one event. Limit uploads to 1 MB.

Emit `SEND` before arming and record `RECEIVE` upon acceptance. Mark `COMMIT` at the effect, or `CACHED` for a receipt hit. Emit `UNBLOCK` on pulse receipt and `CHECK` only after validating the pending request. Emit `REPLY` or `ERROR` for the successful terminal operation, `LATE_REPLY` for the detached response, and `OK` or `ETIMEDOUT` at client return. Preserve causal ordering when combining threads. Record the first accepted operation in full before the retry is accepted. Only timeout-driven cases are supported. See [sample.tsv](sample.tsv) for a synthetic failure.

## Platform references

* [TimerTimeout and the blocking-state mask](https://www.qnx.com/developers/docs/8.0/com.qnx.doc.neutrino.lib_ref/topic/t/timertimeout.html)
* [ChannelCreate and unblock pulses](https://www.qnx.com/developers/docs/8.0/com.qnx.doc.neutrino.lib_ref/topic/c/channelcreate.html)
* [MsgReceive and the REPLY transition](https://www.qnx.com/developers/docs/8.0/com.qnx.doc.neutrino.lib_ref/topic/m/msgreceive.html)
* [Checking the pending unblock request](https://www.qnx.com/developers/docs/8.0/com.qnx.doc.neutrino.getting_started/topic/s1_msg_nto_mi_unblock_req.html)
* [MsgError and the stored errno](https://www.qnx.com/developers/docs/8.0/com.qnx.doc.neutrino.lib_ref/topic/m/msgerror.html)
* [QNX SDP 8.0 qcc variants](https://www.qnx.com/developers/docs/8.0/com.qnx.doc.neutrino.utilities/topic/q/qcc.html)

[MIT license](LICENSE)

