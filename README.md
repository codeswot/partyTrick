# Party Trick

Send a short text message from one device to another as sound or as light.
The sender plays the message as audio tones, or blinks it with a lamp; the
receiver's browser decodes it through the microphone or the camera. The two
devices never talk over the network: the server only delivers the page.

A message is text or, over sound, a photo. A photo is compressed to a small
colour image and sent as several transmissions back to back.

Each screen also shows what is going on: the message as a score of tones or
a tape of blinks on the sender, and the raw signal turning back into letters
on the receiver.

- **UI:** Svelte 5, Vite and TypeScript (`web/`)
- **Sound modem:** [ggwave](https://github.com/ggerganov/ggwave) 0.4 (WASM) behind a
  `Modem` interface (`web/src/lib/modem.ts`)
- **Light modem:** our own on/off blink code (`web/src/lib/light/`)
- **Server:** one Go binary serving the built files from `embed.FS`
  (`server/`), with no state and no TLS

## Run it

The microphone only works over HTTPS (or `localhost`), so phones must use an
HTTPS URL.

```sh
# Build and serve (http://localhost:8080)
cd web && npm ci && npm run build
cd ../server && go run .

# Put it on HTTPS for phones on your tailnet
tailscale serve --https=443 http://localhost:8080
# then open https://<this-machine>.<tailnet>.ts.net on both phones
```

For development, use `npm run dev` in `web/`. To try the dev build on
phones, run `tailscale serve --https=443 http://localhost:5173`; Vite accepts
`*.ts.net` hosts.

### Docker / Dokploy

```sh
docker build -t sound-send .
docker run -p 8080:8080 sound-send   # about 15 MB, distroless, runs as nonroot
```

In Dokploy, deploy the repo with this Dockerfile, set container port 8080,
and attach a domain with HTTPS. The health check is `GET /healthz`. The
server listens on `$PORT`, defaulting to 8080.

## Using the demo

The four round buttons along the bottom pick the mode: send sound, receive
sound, send light, receive light.

**Sound**

1. Open the page on both phones.
2. On the receiver, choose receive sound, then **Start listening**.
3. Turn the sender to max media volume and point its speaker (usually the
   bottom edge) at the receiver's mic, about 30 cm away.
4. On the sender, type a message and tap **Send**. The dial sets how fast the
   tones change; the Audible/Ultrasonic switch sets whether people can hear
   them.

To send a photo, tap **Add photo** in the message box, choose one, and pick
Low, Medium or High quality. The preview shows it exactly as it will arrive.

**Light**

1. On the receiver, choose receive light, then **Start watching**. This works
   with a phone camera or a laptop webcam.
2. On the sender, choose send light, type a message (32 bytes at most) and
   turn the screen brightness up.
3. Hold the sender's round lamp 10–30 cm from the receiver's camera, so the
   lamp shows inside the receiver's round viewfinder, and tap **Send**. Keep
   both devices still until the ring completes.

Use each device for one role only. Leaving a receive mode turns the mic or
camera off.

## Tests

```sh
cd web
npm test                                     # unit tests: modem loopback and log dedupe
npm run build && npm run e2e                 # browser test in headless Chromium
CHROMIUM_PATH=/usr/bin/chromium npm run e2e  # use a system Chromium instead of Playwright's
npm run check                                # type check
```

- `src/lib/modem.test.ts` turns text into a waveform and back with no speaker
  or mic. It adds light noise and feeds the decoder in 128-sample blocks, the
  same size the mic capture uses. It covers every protocol at 48 kHz and
  44.1 kHz, a 48 kHz phone talking to a 44.1 kHz phone and back, UTF-8 text,
  50-character and 140-byte messages, two messages in a row, noise with no
  message, and input validation.
- `src/lib/light/codec.test.ts` simulates a camera filming the blinks. It
  covers all three speeds at 30 fps over 20 random timings each, 60 fps and
  15 fps cameras, a lamp that is slow and jittery to switch (like a
  flashlight), low contrast, UTF-8, a message cut off midway followed by a
  good one, and a corrupted message being rejected.
- `src/lib/light/spot.test.ts` checks that the blinking lamp is picked out of
  a scene with a brighter steady window, including while the camera's
  auto-exposure pumps.
- `e2e/app.e2e.ts` serves the production build and gives Chromium a fake
  microphone (a ggwave WAV file) and a fake camera (a generated video of a
  blinking lamp). It checks that both receive screens decode their message
  through the same path as a real device, that both send screens play or
  blink and log a message, that oversized messages are blocked, and that
  every mode fits a phone screen without scrolling.

## Acceptance test matrix

The MVP is done when tests 1–3 and 5 pass and test 4's results are recorded
below.

| # | Test | Pass condition | Result |
|---|------|----------------|--------|
| 1 | Loopback unit test, every audible protocol | Decoded text equals input | ✅ Pass: `npm test`, at 48 kHz and 44.1 kHz |
| 2 | Two phones, 30 cm, audible fast, "hello" | Received within 3 s, 10 of 10 tries | ⏳ Needs phones. The sound lasts 1.2 s. |
| 3 | 50-character message, 1 m, quiet room | At least 9 of 10 tries | ⏳ Needs phones |
| 4 | Ultrasound fast, 30 cm, each phone pair tried | Record success rate; no pass bar | ⏳ Needs phones; fill in the table below |
| 5 | iOS Safari as sender and as receiver | Works after one tap, no page reload | ⏳ Needs an iPhone |

How long the sound lasts for "hello" (5 bytes): audible normal 1.45 s,
audible fast 1.19 s, audible fastest 0.94 s. Ultrasound modes take the same
time as their audible equivalents.

### Ultrasound results (test 4)

| Sender | Receiver | Protocol | Distance | Successes / tries | Notes |
|--------|----------|----------|----------|-------------------|-------|
|        |          | Ultrasound fast | 30 cm |  |  |

### Microphone processing flags

The Listen screen shows a warning when the browser keeps echo cancellation,
noise suppression or auto gain on even though the app asked for them off.
Record which devices do this:

| Device / browser | Flags kept on |
|------------------|---------------|
|                  |               |

## ggwave findings

These were checked against the package's own bindings
(`node_modules/ggwave/emscripten.cpp`) and by experiment, not taken from
memory:

- **The WASM is inside `ggwave.js`** as base64, so no separate `.wasm` file
  or `application/wasm` MIME type is needed.
- **The README's API name is out of date.** The bindings export `ProtocolId`,
  not `TxProtocolId`.
- **Maximum message size is 140 bytes.** Anything longer is *silently cut
  off*, so `encode()` rejects it and the UI disables Send. The limit counts
  UTF-8 bytes, not characters.
- **`decode()` throws away partial frames.** Each call must contain whole
  input frames of `ceil(1024 × rate / 48000)` samples: 1024 at 48 kHz, 941
  at 44.1 kHz. The mic delivers 128-sample blocks, which would never decode,
  so the wrapper buffers them into exact frames.
- **The internal rate stays at 48 kHz.** ggwave resamples to and from the
  device rate. Setting the internal `sampleRate` to the device rate also
  "works", but it shifts every tone, so a 44.1 kHz phone could no longer talk
  to a 48 kHz phone.
- **At most 4 instances can exist at once.** After that, `init()` returns
  `-1`, and using `-1` crashes the whole WASM module. A modem uses one
  instance to send and two to receive (one per pitch range), each created
  when first needed, and the wrapper raises a clear error instead of
  crashing.
- **Text is passed as UTF-8 bytes.** embind's `std::string` rejects JS
  strings that contain characters outside Latin-1.
- **`encode()` logs a line on every call.** The wrapper silences
  Emscripten's `print` and `printErr`.

## Photos

Photos travel by sound only. A chosen photo is shrunk and compressed (WebP
where the browser can write it, JPEG otherwise) until it fits a budget
(`web/src/lib/photo.ts`):

| Quality | Bursts | Budget | Typical size | Time at fastest |
|---------|--------|--------|--------------|-----------------|
| Low     | 2      | 272 bytes  | about 48 px wide  | about 10 s |
| Medium  | 4      | 544 bytes  | about 96 px wide  | about 20 s |
| High    | 8      | 1088 bytes | about 160 px wide | about 40 s |

- **Stripping the packaging.** A browser wraps even a tiny image in about
  600 bytes of colour profile and metadata. Only the image data is sent, and
  the receiver rebuilds a viewable file (`web/src/lib/photo-wire.ts`).
- **Pieces.** The result is cut into pieces of at most 140 bytes, each sent
  as its own ggwave transmission 0.25 s apart (`web/src/lib/chunks.ts`).
  Each piece carries the message's checksum, its index and the piece count.
- **Resending fills gaps.** There is no back channel, so a missed piece means
  no photo. Sending the same photo again reuses the same checksum, and the
  receiver keeps the pieces it already has, so a second pass completes it.
- **Two layers at once.** With the pitch switch on **Both**, the pieces play
  in the audible range and, on top, in the ultrasonic range in reverse
  order. A receiver that hears both has every piece by the halfway point; one
  that only hears the audible layer still has them all by the end. The
  receiver runs one ggwave decoder per range, because a single decoder locks
  onto the first transmission it hears and misses the other.
- **Not over light.** Light carries about one and a half bytes a second; a
  Low photo would take around five minutes. The light screen sends text
  only and leaves an attached photo out.

## Options and extras

- **Repeat until stopped.** The sender plays or blinks the message again and
  again. On sound, each repeat drops one speed (fastest, fast, normal), so a
  message that didn't get through gets a better chance next time.
- **Reply chime.** A receiver plays a short two-note chime (8 kHz and 10 kHz,
  in the gap between ggwave's audible and ultrasonic ranges) when a message
  has arrived whole. A sender that is repeating listens on its microphone and
  stops when it hears it (`web/src/lib/chimes.ts`). This also works for light:
  the reply to a blinked message is still a chime.
- **PIN.** Each device sets its PIN once, from the padlock button at the
  top of the screen; it is remembered on that device. With **Lock** on in the
  message box, what you send is encrypted (AES-CTR, key derived from the PIN,
  6 extra bytes). A receiver whose PIN matches opens it straight away; any
  other receiver shows "Locked message" with a box to type the PIN and
  unlock it, and repeats of that message open on their own afterwards. It
  keeps a message private from the room, but a short PIN can be guessed by
  someone who recorded the sound, and the PIN is stored unencrypted in the
  browser.
- **Long text.** Text over 140 bytes is cut into pieces like a photo, so a
  Lightning invoice fits.
- **Drawings.** A 32×32 finger drawing, run-length encoded. One burst on
  sound; over light it is halved to 16×16 (34 bytes at most).
- **Wi-Fi details.** The Wi-Fi button writes the same `WIFI:…` text Wi-Fi QR
  codes use.
- **Tap to use.** A received link, phone number, Wi-Fi password or Lightning
  invoice gets a button (open, call, copy, open in wallet). An invoice shows
  its amount and is never paid automatically.
- **Pass it on.** A receiver with this ticked re-sends each new text message
  1.5 s after it arrives, counting the hops.

## Auto listen

Turn it on in Settings (the padlock button) on each device.

- **Receiving device:** while the app is open, its microphone stays on in
  standby, listening only for wake chimes. The header shows "Auto listen"
  (or "Tap to arm auto" if the browser needs a tap before it allows audio).
  A wake chime jumps it to Receive sound or Receive light and starts
  listening or watching; the sender's end chime stops it, leaving the
  message on screen. If no end chime comes, it stops after 25 s with nothing
  arriving.
- **Sending device:** plays a short wake chime before the message (with a
  1.3 s pause for sound, 1.8 s for light so the camera can start) and an end
  chime after the last repeat.
- **Limits:** a browser can only hear the wake chime while the page is open
  and the screen on. It cannot wake a closed app or a locked phone.

The chimes are two-note tones between ggwave's audible and ultrasonic ranges:
reply 8 + 10 kHz, wake for sound 9 + 12 kHz, wake for light 7 + 11 kHz,
end 7.5 + 13 kHz (`web/src/lib/chimes.ts`).

## Feel and personal touches

- **Your name** (Settings) travels with every message, inside the PIN seal,
  and shows as "From …" on the other device and in its log. Up to 16 bytes.
- **The log survives a reload:** the last 100 entries, photos and drawings
  included, are kept in the browser.
- **Save** on a received photo or drawing opens the share sheet where the
  browser has one, or downloads the file.
- **Clicks and vibration:** a soft click on every key, and a short buzz on
  Android. Silent while sending or receiving, so it never gets into the air.
  Can be turned off in Settings.
- **Reveal:** a received message types itself out from scrambled characters.
- **Power-on:** the screen switches on like a CRT when the app opens.

## Light mode
## Light mode

The light modem is ours, not ggwave's. The lamp is either on or off, one
symbol at a time:

```
wake-up 101010 | start 1110 | length (6 bits) | message bytes | checksum (8 bits)
```

- **Speeds:** slow (180 ms per blink), normal (100 ms) and fast (70 ms). The
  receiver works out which one from the wake-up beat. "hello" takes about
  7 seconds at normal speed and 5 at fast.
- **Colour:** the screen lamp can switch red, green and blue independently,
  so each blink carries three bits and a message takes about a third of the
  time. A different start marker (`1101`) tells the receiver, which then
  reads each colour channel against its own recent darkest and brightest.
  The data is scrambled with a fixed pattern so no channel sits still.
- **Limit:** 63 bytes per message (the length field has six bits).
- **Lamp:** the round lamp on screen works on any device. The flashlight
  option only works where the browser lets a page switch the torch (Chrome
  on Android); elsewhere the app says so and stays on the screen lamp.
- **Finding the lamp:** the receiver looks only at the middle square of the
  camera picture and follows whichever part of it is changing most, so a
  steady bright window or ceiling light is ignored.
- **Not tested on real hardware yet:** the camera path is tested in Chromium
  with a generated video, and the timing is tested in simulation. Real
  phones, real flashlights and iOS Safari still need trying. Record results
  here:

| Sender (lamp) | Receiver (camera) | Speed | Distance | Successes / tries | Notes |
|---------------|-------------------|-------|----------|-------------------|-------|
|               |                   |       |          |                   |       |

## Audio notes

- The mic is opened with echo cancellation, noise suppression and auto gain
  turned off, and is read by an `AudioWorklet`, not the deprecated
  `ScriptProcessor`.
- On iOS, the `AudioContext` is created or resumed inside the tap handler.
  On Safari 16.4+, `navigator.audioSession` is set to `playback` while
  sending, so the silent switch doesn't mute the sound, and to
  `play-and-record` while listening.
- Disconnect Bluetooth headphones and speakers on both phones. Keep the tab
  in the foreground with the screen on.
- Many phone speakers and mics lose sensitivity above 18 kHz. If ultrasound
  fails, record it as a result about that device, not as a bug.
- Anyone nearby can record the sound. Don't send secrets.

## Layout

```
web/src/lib/modem.ts            ggwave wrapper behind the Modem interface
web/src/lib/audio.ts            AudioContext, playback, mic capture
web/src/lib/capture-worklet.ts  AudioWorklet that batches mic samples
web/src/lib/session.ts          shared AudioContext and modems
web/src/lib/score.ts            turns audio into a score of tones
web/src/lib/light/codec.ts      blink encoder and decoder
web/src/lib/light/spot.ts       finds the blinking lamp in the picture
web/src/lib/light/camera.ts     camera frames, flashlight control
web/src/lib/light/emitter.ts    blinks symbols on a fixed time grid
web/src/lib/payload.ts          text or photo
web/src/lib/photo.ts            shrinks a photo to a byte budget
web/src/lib/photo-wire.ts       strips and rebuilds image file packaging
web/src/lib/chunks.ts           cuts big messages into pieces and reassembles them
web/src/lib/wire.ts             message bytes: text, photo, drawing, PIN sealing
web/src/lib/chimes.ts           reply, wake and end chimes and their detector
web/src/lib/standby.ts          auto listen: waits for a wake chime
web/src/lib/settings.svelte.ts  name, PIN, auto listen, clicks (kept in the browser)
web/src/lib/share.ts            save or share a photo or drawing
web/src/lib/doodle.ts           drawings and their run-length packing
web/src/lib/actions.ts          recognises links, Wi-Fi, invoices, phone numbers
web/src/lib/log.svelte.ts       message log; folds repeats within 2 s
web/src/App.svelte              picks the mode
web/src/SoundSend.svelte, SoundReceive.svelte, LightSend.svelte, LightReceive.svelte
web/src/parts/                  the device: frame, dial, socket, horn, score, roll, tape, trace
web/e2e/app.e2e.ts              browser tests with a fake mic and camera
server/main.go                  embeds dist/, serves on :8080, /healthz
Dockerfile                      node build, then go build, then distroless
```

## Next phases

1. **Ultrasound report:** run every phone pair and fill in the table above.
2. **Lightning invoices:** the chunking in `web/src/lib/chunks.ts` already
   carries payloads bigger than one transmission. The receiver must decode
   and show the invoice and never pay it automatically.
3. **Encryption:** X25519 with XChaCha20-Poly1305, or NIP-44.
4. **Own modem in Rust/WASM** behind the same `Modem` interface, compared
   against ggwave.
