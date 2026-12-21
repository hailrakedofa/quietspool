# Quietspool

**A single-file, offline WAV pause editor.** Shorten long silences in a podcast, lecture or interview without uploading the recording. Audition the original and edited timing, keep a meaningful pause, then export the edited WAV and its cut list.

![Quietspool's pause editor with original and edited waveforms: a 28-second recording becomes 20.65 seconds. All four proposed cuts are listed underneath.](docs/workbench.png)

## Try the 28-second tape

1. Download [Quietspool.html](Quietspool.html) and open the saved file in a current desktop browser. On GitHub, use **Download raw file** on the file page; the code viewer isn't the app. No install, server, build step or connection is needed to use it.
2. Play **Edited**, then **Source**. The built-in *Sunday tape* is a synthetic audio timing study with five short phrases and four interior gaps of 1.05, 3.00, 1.55 and 2.75 seconds. It is not recorded speech.
3. Defaults treat peaks at or below **−42 dBFS** as quiet, shorten gaps at least **750 ms** long, and leave **250 ms** in each. The 28.00-second original becomes **20.65 seconds**. The opening and closing silence remains in place.
4. Suppose the three-second pause at **00:09.40** is a deliberate beat. Click its timestamp to hear the lead-in; choose **Keep** on that row. It no longer has an orange cut band. The new edit is **23.40 seconds**, with **4.60 seconds reclaimed** across the other three pauses.
5. **Export WAV** downloads `the-sunday-tape.quietspool.wav`. **Cut list CSV** downloads `the-sunday-tape.quietspool.cuts.csv`, including the protected pause and the exact frames removed elsewhere.

## Working with your own recording

- Click **Open a WAV** or drop **one local file** into the window. The synthetic demo is replaced only after a new file is successfully read.
- Raise **Quiet threshold** (toward −18) when room noise prevents pauses from being found. Lower it (toward −72) if quiet consonants or music become candidates. dBFS is a level relative to the file's maximum digital amplitude, not a measurement of room loudness.
- Set **Minimum pause** to ignore shorter hesitations. **Keep in each** preserves that much original room sound between phrases. Listen rather than relying on the picture: quiet words can look like silence.
- Click a ledger timestamp to audition the original just before that pause. A/B switches try to follow the same point in the recording. If the source playhead lies in deleted time, the edited version starts at the join.
- Keep individual pauses, including on later ledger pages. A protected time range stays protected when you change the settings and a newly detected gap overlaps it. An existing exception is not a recognition rule for another recording.
- The output uses the **same number of channels, sample rate, sample format and bit depth**. Retained PCM frames are copied bit for bit; the source file is never overwritten by the editor. The waveform lanes fit their respective durations, so their horizontal positions are not a shared time scale.

## Supported files and deliberate limits

| Accepts | Does not accept or do |
| --- | --- |
| Little-endian RIFF WAV, mono or stereo, 8–192 kHz | MP3, AAC, compressed WAV, RF64, surround or arbitrary channel layouts |
| Integer PCM at 8/16/24/32 bits; IEEE float at 32 bits; supported full-width extensible PCM/float layouts | Convert rates, transcribe speech, remove background noise, fade or normalize audio |
| Up to **64 MiB** and **45 minutes**, whichever is reached first | Stream files larger than memory; keep project state after reloading; copy ancillary metadata, markers or artwork |

Preview codec support depends on the browser, particularly for 24-bit or floating-point source audio. If preview decoding fails, use the exported WAV in a compatible audio player. The WAV writer itself does not depend on the browser's audio decoder.

### What makes a cut?

A local worker examines the loudest sample across **both** channels in approximately 10 ms windows. Only sufficiently long quiet runs with audible material on both sides become candidates. Short gaps, leading/trailing quiet and all-quiet recordings remain untouched. Within an accepted run, the splice is centered and searched up to 3 ms either side for a smaller sample discontinuity while holding the retained duration fixed; it is not a crossfade or a guarantee of inaudibility.

CSV positions are **zero-based sample frames** (one sample per channel). End positions are exclusive. Rows marked `keep` have no cut coordinates; shortened rows include their source cut, output join frame and exact removed-frame count. Each row also records the analysis settings and sample rate. A file with no candidates exports a header-only CSV and its original audio samples in a freshly written WAV container.

## Privacy

The downloaded HTML includes the core, UI, styles and worker. No accounts, analytics, microphone permissions, CDN scripts, model downloads, network APIs or storage of recordings between visits. Work and previews are held in tab memory; close the tab to end the session. Choose a new filename/location if a previously exported file already exists in the browser's download destination.

## Development and verification

The checked-in HTML is immediately usable. Rebuilding uses only Node.js 20+; there are **no npm dependencies**.

```sh
node build.cjs
npm test
```

`npm test` checks that the distributed file matches its sources, then tests the PCM engine. Optional real-browser QA uses Python Playwright, a local Chromium binary and, optionally, axe-core:

```sh
python tests/browser.py --chromium /path/to/chromium --axe /path/to/axe.min.js --stress
```

If Playwright's own Chromium is installed, omit `--chromium`. If axe isn't installed, omit `--axe`. The larger synthetic recording is opt-in via `--stress`. See [verification evidence](docs/verification.md) for results, independent export checks and untested environments, and [release notes](CHANGELOG.md) for the initial release.
