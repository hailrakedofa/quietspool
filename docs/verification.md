# Verification record · 1.0.0

## Reproduce the core

Run `npm test` with Node 20+. In the release check, Node 24.24.0 passed **12 test groups**, including **300 seeded comparisons** against an independent span, duration and byte-splice oracle. These are deterministic file-format and audio-data checks, not user listening tests.

Coverage includes mono and stereo in each supported PCM/float width; conventional versus supported extensible WAV headers; odd padding; extra chunks; the float fact chunk; 11,025 Hz and partial windows; cross-channel activity; exact boundary mapping; protected pauses; duration and size guards; and malformed, compressed or nonfinite input. Untouched audio was compared to the original interleaved PCM bytes, not merely to the predicted duration.

## Reproduce the browser checks

```sh
python tests/browser.py --chromium /path/to/chromium --axe /path/to/axe.min.js --stress
```

The distributed **Quietspool.html** ran directly from a local file with network access disabled in Chromium **158.0.8127.0**. **185 browser assertions** passed in the stress-enabled run. This includes three axe-core 4.11.1 WCAG 2/2.1 A/AA scans, which reported no violations for the tested desktop and narrow layouts. **No external requests and no page exceptions** were observed.

| Behavior | Observed |
| --- | --- |
| Demo, untouched | Native player decoded the 28 s source and the 20.65 s edit. The actual downloaded default WAV contained 330,400 mono 16-bit frames at 16 kHz, 660,844 bytes in total. Four CSV rows accounted for 117,600 removed frames. |
| Keep the second pause | 23.40 s edited, 4.60 s saved. CSV kept the row and left cut fields empty. A/B seek mapped deleted source time to the edited join, then back to the next retained sample. Row audition played the requested source context. |
| Own stereo import | A generated clip included sound on the right channel alone. Only two true gaps were shortened. Python's separate WAV reader found 23,200 stereo frames; every retained PCM byte matched an independently assembled reference. |
| Recovery | Multiple-file drops, oversized/corrupt files, rapid threshold changes, overlapping file opens and an invalid file interrupting a pending recalculation did not strand the editor. The last valid audio and intended settings remained exportable. |
| Long file | Generated a 180 s, 48 kHz, stereo 16-bit WAV (34,560,044 bytes). 35 interior pauses shortened, 61.25 s saved, 118.75 s output. The final two quiet seconds and all 5,700,000 output frames were verified. |
| Small viewports and navigation | 19 widths from 320 to 1,800 CSS px without horizontal overflow; actionable ledger controls remained onscreen. Verified keyboard threshold changes, focus after toggling, next/previous ledger pages, zero-result and disclosure states. |

The [screenshot](workbench.png) is from that local distribution in an actual browser. It depicts the default demo with no staged waveform or invented result.

**Scope:** no physical headphone listening panel, microphone, low-memory handset, screen-reader session, Firefox, Safari, native Windows/macOS browser or exhaustive real-world WAV compatibility validation. This is threshold-based pause editing, not a speech classifier. Hearing quality at any join must be judged against the actual recording.
