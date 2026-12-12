# The timeout that printed twice

**A 10-minute QNX 8.0 IPC lab for host developers**  
You need the extracted ReplyGap folder and a desktop browser. The last step optionally uses Node.js 20+. No SDK is required for the exercises.

## 1. Bet on a retry · 1 minute

A parcel sorter issues `MsgSend` for job P17. The client sees the following events.

| Tick | Client |
|---:|---|
| 0 | Send P17 |
| 6 | ETIMEDOUT |
| 24 | Send P17 again |
| 27 | OK |

Would suppressing the retry avoid a duplicate? Would it leave a parcel unlabelled? Write down your answer.

Open `index.html` and press **Replay**. Pause after tick 6. Compare A and B. At the end of the replay, count the labels. They represent irreversible counter increments in this exercise.

**Checkpoint.** A printed zero before retry and one afterwards. B printed one before retry and two afterwards. The client saw exactly the same timed events. A rule that uses only that log must make the same retry decision for both. One of those decisions will be wrong unless the server protocol changes.

## 2. Find the boundary · 2 minutes

Choose **Inspect run B**. Press **Replay**, then use the minus and plus controls to step between `MsgReceive`, the commit, the timer and the late reply. The QNX calls behind this sequence have a specific order.

```c
uint64_t ns = 100000000;
if (TimerTimeout(CLOCK_MONOTONIC,
                 _NTO_TIMEOUT_SEND | _NTO_TIMEOUT_REPLY,
                 NULL, &ns, NULL) == -1)
    return -1;
return MsgSend(coid, &request, sizeof(request), NULL, 0);
```

The example shows a 100 ms target timeout. The grid uses abstract ticks. Keep the call immediately after [TimerTimeout](https://www.qnx.com/developers/docs/8.0/com.qnx.doc.neutrino.lib_ref/topic/t/timertimeout.html). The next kernel call consumes the one-shot setting. Both states need coverage.

Change **Receive** to 6 and **Tie order** from 1 to 2. At the same tick the server may accept the request before expiry, or the send may expire first. Compare the number of labels. This is why the lab branches when timestamps tie.

**Checkpoint.** One branch prints twice and one prints once. The order changes while the timer stays fixed.

## 3. Try the tempting fix · 2 minutes

Press **Reset**, then **Inspect run B**. Choose **Blind abort**. The channel now uses `_NTO_CHF_UNBLOCK`. With the request already received, expiry makes the kernel send `_PULSE_CODE_UNBLOCK`. The client waits for its server.

Step to **MsgInfo**. The pending bit tells the owner the client wants to unblock. It cannot tell the owner whether P17 has printed. Returning the stored error with `MsgError(rcvid, -1)` after this verified pulse invites a retry even if the job finished.

Switch to **Commit-aware**. The same serialized owner checks the pending bit and the effect state. It replies with success for committed work. Otherwise it cancels the work before returning the stored error. That `-1` argument belongs only in the verified unblock path.

**Checkpoint.** In run B, the new result is one label and an OK at tick 7. The timer was 6. A protocol can preserve the effect count while making the caller wait longer.

## 4. Break your intuition about time · 2 minutes

Switch to **Receipt ledger**. The timeout is visible again. Look for the receipt hit on the retry. Only one effect occurs. Choose **Compare grid**, then select **Plain channel**.

Read the bars under **Does waiting longer help?** Select timer 9, then timer 12. You should see 510 unsafe tuples at 6, 555 at 9 and 318 at 12. The maximum for this grid occurs at 8.

Explain the hump. A longer timeout lets more requests reach the server. Later still, it lets more replies arrive in time. For the plain policy a duplicate path exists when

```text
R <= D <= R + W + A
```

where R is the receive delay, D the timer, W work and A the lag between effect and reply. Equality counts because a tie can select the harmful order. For blind abort, a harmful pulse handler must run after commit and before the ordinary reply, including ties. With pulse lag P the conditions become

```text
R <= D   and   R + W <= D + P <= R + W + A
```

These are counts of bounded input combinations. They give no field incidence estimate.

## 5. Check your own evidence · 3 minutes

Open **Trace check** and choose **Load synthetic example**. Look for `COMMIT` at 4000 and 26000 microseconds. Check the job key. Create a local copy of `sample.tsv`, replace `plain` in its header with `ledger` and change the *second* `COMMIT` to `CACHED`. Load the edited copy in **Local RG1 trace**.

**Checkpoint.** The first trace fails with two effects. Your new fixture passes with one. Change the first `COMMIT` to `CACHED` as well. The checker rejects a receipt hit with no prior effect. Keep the origin set to `fixture` for all these experiments.

For a command-line regression check, run the following from the repository root.

```sh
node replygap.cjs trace sample.tsv
node replygap.cjs check phase
node replygap.cjs scan
node test.cjs
```

The first command intentionally exits 1. The second exits 0 and reports the maximum wait beyond the timer. For a target experiment, follow the [QNX 8.0 probe instructions](README.md#optional-qnx-target-experiment). The supplied example is synthetic.

**One final design question.** What if the printer loses power after printing but before it saves the receipt? The in-memory ledger cannot settle that question. Design the device interface to recognize the same job ID, or provide an explicit reconciliation path for operations whose outcome is unknown.

