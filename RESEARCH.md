# Music synchronization research and implementation

Researched 29 October 2026. This app implements a lightweight original causal tracker, not a port of the cited trackers or their trained models.

## What can and cannot be synchronized

A microphone receives sound after playback, then capture buffers, analysis windows, browser scheduling, network transport and the bulb's light transition add delay. Acknowledgment time is not the time at which the emitted light changes. Exact compensation requires measuring the acoustic-to-optical path (for example, simultaneous audio and a photodiode recording). No such measurement has been performed here. Wi-Fi jitter, ambiguous musical beats, unscheduled transients and bulb firmware transitions prevent a guarantee of complete sync.

Two practical paths:

1. **Live microphone:** track periodic beats and predict the next one. Send early, but only with stable timing. Unexpected changes remain reactive.
2. **App-controlled song playback:** analyze the source before a DelayNode in the audible path, giving the bulb a head start. This cannot delay another app's speakers through microphone capture.

## Sources and methods

- [BTrack, Adam Stark, Matthew Davies, Mark Plumbley](https://github.com/adamstark/BTrack): a causal real-time beat tracker with onset-function processing and beat-due outputs. It documents the underlying DAFx paper and thesis. Informed the distinction between onset detection and ongoing beat tracking. No BTrack code copied or library installed.
- [Beat This! Live, ISMIR 2026](https://ismir2026program.ismir.net/poster_187.html): future-directed predictions are explicitly used to reduce online tracking latency. The app uses an elementary phase predictor, not this neural model, and does not claim its published accuracy.
- [MDN scheduling tutorial](https://developer.mozilla.org/en-US/docs/Web/API/Web_Audio_API/Advanced_techniques): separates frequent scheduler checks from display drawing and describes lookahead scheduling. Light Lab now checks audio at 20 ms intervals instead of relying on display animation frames. Browser timers still have jitter; this is not sample-accurate light scheduling.
- [MDN DelayNode](https://developer.mozilla.org/en-US/docs/Web/API/DelayNode): enables a delayed audible branch for local files while analysis runs upstream.
- [Essentia genre models](https://essentia.upf.edu/models.html): pretrained multi-label genre classifiers operate on learned audio embeddings. Genuine genre recognition needs such a trained pipeline and validation. Light Lab's local feature rules are **profile inference**, not a trained genre classifier. BPM and bass alone cannot reliably distinguish house, techno, pop, speech or every other genre. No model weights or audio are uploaded/downloaded by this app.
- [Essentia streaming RhythmExtractor](https://essentia.upf.edu/reference/streaming_RhythmExtractor.html): documents onset and band-energy periodicity cues, and explicitly labels this older extractor outdated. Used as background for feature choice, not as a library recommendation or accuracy claim.
- [AudioWorklet](https://developer.mozilla.org/en-US/docs/Web/API/AudioWorklet): moves processing onto a separate audio thread. A future precision upgrade would implement onset extraction there; the current app uses AnalyserNode plus timers and does not claim AudioWorklet timing.
- [WiZ library transition discussion](https://github.com/sbidy/pywizlight/issues/37): maintainers discussed transition timing controlled in the WiZ app. This is historical device-dependent evidence, not proof of current firmware behavior. We have not changed persistent bulb fade configuration.

## Implemented V5 behavior

- Separate neutral beat-analysis settings in Auto mode avoid forcing the tempo estimate into whichever genre profile happens to be selected.
- Phase tracking with gradual correction on observed onsets. At least 80% recent interval consistency is required for prediction.
- Send upcoming pulses early using half the measured request/ack duration plus half the FFT window and an adjustable extra lead. This is an estimate, not measured optical delay. Lead is capped to 65% of a beat.
- Each predicted beat triggers once. The observed onset for an already-predicted beat is suppressed as an additional attack. Prediction stops after a missing-beat threshold or silence; stale deadlines are discarded.
- Normal updates reserve the window ahead of a predicted pulse and hold its brightness through the expected beat.
- Analysis checks run every 20 ms while the tab is visible. Outstanding network requests still serialize updates and can delay/drop a pulse; no hard real-time guarantees.
- Auto profiles use a 2.5-second smoothing window over band balance and energy, with tempo/regularity cues. At least eight seconds of initial listening, five seconds of candidate persistence and twelve seconds between profile changes limit flicker between labels. Silence retains the last profile. These numbers are engineering heuristics, not validated genre-model parameters.
- Local files play through a DelayNode configured when sync starts. Changing timing lead while a file is playing requires restarting song sync; delay is not constantly retuned, avoiding pitch shifts from delay modulation.
- All microphone analysis remains in this browser. Only light commands go to the local bridge.

## Validation and remaining limitations

`node tests/music.test.cjs` covers band isolation, silence, steady noise, synthetic rhythmic kicks at 30/60/120 FPS, tempo estimates, calibrated noise, transient latching, predictive lead, duplicate suppression, lost-beat fallback, and automatic-profile hysteresis. These are synthetic tests, not listening tests or measured light/audio alignment.

Not yet validated: arbitrary songs, live-room acoustics, optical delay, firmware fade behavior, background browser scheduling, genre-classification accuracy. The light and local HTTP bridge were previously verified, but that does not establish synchronization precision.

To tune: start live music with Auto profile and prediction enabled; pause music and calibrate room noise; resume a steady dance track; wait for prediction lock. Increase extra timing lead if the light is late, decrease it if early. If it never locks or switches oddly, choose a manual profile, reduce noisy microphone input, or use direct file playback. Beat punch changes brightness contrast, not timing.

## V6: faster lock (29 Oct 2026)

Problem: tempo came from intervals between thresholded bass hits, and the predictor dropped lock after one missed hit, so the mic path kept relearning. Replaced with `TempoTracker`: a continuous onset envelope (band-normalised positive flux, 20 ms grid, 10 s history), autocorrelation with harmonic summation and a soft 125 BPM prior, a preference for the faster pulse over half-tempo, and a beat-comb search over period (±2%) and phase. It locks after about 3–4 s (two agreeing evaluations), coasts through missed kicks, and releases after 2 s of silence or 3 s of weak evidence. A tempo change needs three consecutive agreeing evaluations. Auto-profile warm-up shortened to 5 s / 4 s / 10 s. Synthetic tests: 90–150 BPM, jittered ticks, 25% dropped kicks, phase within 35 ms; steady tone and random onsets do not lock. Real music is not tested; use `]` / `[` and the Sync test to absorb constant offset.
