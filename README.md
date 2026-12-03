# Light Lab
A local control panel for a WiZ light, found automatically by its MAC address.

## Run it on any computer

Needs only **Python 3.7+** (no packages, no accounts) and the computer on the **same Wi-Fi as the light**.

```sh
git clone https://github.com/4lmxn/light-lab.git
cd light-lab
```

| OS | Start |
|----|-------|
| macOS | Double-click **Start Light Lab.command**, or `python3 server.py --open` |
| Windows | Install Python from python.org (tick "Add to PATH"), then double-click **Start Light Lab.bat**, or `py server.py --open` |
| Linux | `python3 server.py --open` |

It opens http://localhost:8765. Keep the terminal window running; Ctrl-C stops the server and its timer. On first run Windows Firewall may ask about Python: allow **Private networks**, or the light can't be found. Use `git clone` rather than the GitHub ZIP download; the ZIP can lose the macOS launcher's execute permission.

Different bulb? Set its MAC: `WIZ_MAC=aa:bb:cc:dd:ee:ff python3 server.py --open` (macOS/Linux) or `set WIZ_MAC=aa:bb:cc:dd:ee:ff` then `py server.py --open` (Windows). The MAC is on the bulb's box or in the WiZ app under device info.

## Using it

Controls: power, brightness (10–100%), white temperature, custom RGB, six WiZ scenes, typed commands, keyboard shortcuts, and a server-side sleep timer. Type `blue 50%`, `warm`, `sunset`, `off`, or a hex color. Space toggles power, arrows change brightness, 1–6 select scenes, and Escape stops live input when not editing a field.

Microphone mode maps local audio volume to smoothed brightness and color. Screen mode averages the chosen capture source. Both require explicit browser permission; Chrome or Safari may work better than an embedded browser. macOS may also require microphone/screen-recording permission. Media stays in the browser: only RGB/brightness values go to the local bridge. Microphone, song, and movie modes keep running when you switch tabs; all live modes stop when this tab is closed and hold the last light setting. Screen sync and effects also continue in a background tab, but the browser slows them to about one update per second. Manual controls stop live modes. Sleep timers continue while the server runs; they do not survive a server restart or computer sleep reliably.

Only this computer can access the server (127.0.0.1). Requests that change the light require a per-session token. The bridge uses WiZ UDP port 38899. Keep the computer and light on the same network. The bulb is located by MAC (`98:77:d5:af:65:3e`, override with `WIZ_MAC`) by sweeping the local /24 at startup and again whenever it stops answering, so DHCP address changes need no action. To skip discovery, pin an address with `WIZ_IP=192.168.1.XX python3 server.py --open`.

Scene IDs follow https://github.com/sbidy/pywizlight/blob/master/pywizlight/scenes.py .

## Music lab and playful inputs

Music mode uses FFT bass (40–250 Hz), mids (250–2000 Hz), and treble (2–10 kHz), adaptive level normalization, bass-onset detection, and attack/release smoothing. Pick Spectrum, Bass bloom, Beat switch, or Liquid. Sensitivity adjusts response to quiet sources; Motion controls smoothing; Maximum brightness caps music and effect output. Analysis runs at animation-frame speed while WiZ requests are limited to four per second. Beat detection is an approximate onset detector, not full musical tempo analysis; bulb/network latency limits synchronization.

For cleaner music response, select a local audio file and click **Start song sync**. It plays locally through the browser and analyzes that signal directly. This does not capture audio from Spotify or other apps. Microphone mode hears nearby speakers. Direct playback and capture stop with Stop all effects, Escape, manual changes, or closing this tab. A paused song decays to a dim level; resume using the audio player.

Aurora drift, Lava lamp, Breathe (4 seconds in / 6 out), and Color journey provide continuous effects. A/S/D/F/G/H/J or the seven pads play colors, with optional synthesized notes. Journey speed changes color travel speed; the breathing cycle stays fixed. Effects hold their last light setting when stopped.

DSP checks: `node tests/music.test.cjs`.

## Live music V3

Choose Techno, House, Pop, or Chill and **Start live music**. These are hand-tuned response presets, not an automatic genre classifier. Genre feel maps low/mid/high energy and bass onsets to palette movement, saturation, and brightness. Tempo is an interval-based estimate shown only when recent hits are consistent; it can report half/double tempo or fail with syncopation. Feel labels are energy heuristics, not semantic song analysis.

For a noisy room: start the microphone, pause music, click **Calibrate room noise**, wait two seconds, then resume playback. Calibration holds the last light setting while measuring the room. Color depth adjusts saturation in Genre feel; Quiet brightness sets its resting level. Maximum brightness caps output. Live analysis uses time-based envelopes independent of display refresh rate, with up to 5.6 light commands/second and transient holding between sends. Link reports HTTP/WiZ acknowledgment time, not measured optical latency. Actual music-to-light timing depends on the microphone, Wi-Fi, and bulb transitions.

The color studio previews a hue/saturation/value selection using a draggable field and accessible sliders. Apply color sends it; swatches apply immediately. A hex field and native picker remain available.

## Live music V4

Added a 35 Hz high-pass filter for microphone rumble, adaptive positive-flux thresholds for kick detection, beat rearming, and a 350 ms transient latch. Light updates adapt to measured acknowledgment latency (120–500 ms minimum interval); unchanged output is suppressed, and old beats expire rather than replaying after a network delay. Beat punch adjusts attack brightness in Genre feel; Color pace controls beats per palette change. Browser-local tuning is retained. Tempo stability is interval consistency, not a probability that the BPM is correct. These changes are covered by synthetic rhythm/noise tests; actual room acoustics and bulb latency still need listening-based tuning.

## Predictive sync / Auto profiles (V5)

See [RESEARCH.md](RESEARCH.md) for primary sources, implementation details, test coverage and limits. Live music now defaults to **Auto music profile** and **Predict beats**. Profile labels are approximate feature-based lighting choices, not trained genre recognition. Prediction only engages on a stable pulse; irregular passages fall back to reactive mode. Extra timing lead compensates for unmeasured capture/bulb delay; increase when late, decrease when early. Local song sync adds an audible playback delay configured at start. Neither path guarantees perfect acoustic/optical synchronization.

## Movie mode

Put the mic near the TV/speaker, pick a **Color grade** (Cinematic, Horror, Neon sci-fi, Romance) and press **Start movie mode**. It self-calibrates for ~4 s, then labels what it hears: dialogue (spiky voice-band envelope), score/BGM (tonal, steady; color follows how bright the sound is), tension build (loudness climbing over ~6 s), action (loud with repeated hits; color alternates per hit), dread (quiet low drone), and hush (near-silence). Bass-heavy jumps fire an **IMPACT** flash and bright noisy jumps a **CRACK** flash, fading back into the scene. A short log shows recent scene changes. Maximum/Quiet brightness from the music lab apply.

These are signal heuristics, not a trained model: expect misreads on mixed audio and noisy rooms. It keeps running in a background tab. Code: `static/movie.js`; checks: `node tests/movie.test.cjs` (synthetic features only, not real film tracks).
