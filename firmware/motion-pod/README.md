# Motion pod firmware

Bench prototype for Seeed XIAO nRF52840 Sense, ICM-45686 and microSD. USB power only. **Compiled and logic-tested on a PC; not yet run on hardware.** Wiring, flashing and the measurement checklist: [BENCH_GUIDE](../../docs/hardware-lab/BENCH_GUIDE.md). File format: [MOTION_LOG_FORMAT](../../docs/hardware-lab/MOTION_LOG_FORMAT.md).

```sh
pnpm firmware:build
pnpm firmware:test
```

`firmware:test` runs the portable code on the PC and checks that the parser fixtures match the encoder. After an intended format change, run `bash firmware/motion-pod/host/run.sh --update`.

## Why PlatformIO

Seeed publishes a PlatformIO platform with this exact board, and TDK's driver is an Arduino library that builds with it unchanged. Versions are pinned in one file, and CI runs the same command as a developer. The Arduino IDE uses the same core and driver but keeps versions in each person's installation.

## Design

- The IMU samples on its own clock into an 8 KB FIFO (about 2.5 s at 200 Hz). INT1 wakes a high-priority task every 10 samples. It copies frames to a RAM queue of about 20 s.
- A low-priority task writes one block at a time and syncs every 500 ms. While the card is busy it holds the shared SPI bus, and the FIFO keeps collecting.
- With no SD stall, a power cut loses at most the open block (130 ms), the queue and the last sync interval (500 ms). A stall adds its own length. **The 1 s limit has not been measured.**
- A failed write is retried five times at the same position. After that, recording stops and the red LED blinks.
- Still-calibration values go into the header. Logged samples are raw and uncorrected.

- Sample timing and gap detection live in `lib/motion_core/fifo_timeline.h`, so the host tests run the same loop as the firmware. Unreadable frames are counted one by one; only a full FIFO uses the MCU clock to measure a loss.

## Known limitations

- Simulation found two problems that are not fixed yet: a full FIFO may go unnoticed, and a card stall over 2 s ends the recording. See [sim/README](sim/README.md).
- It is not known whether a failed read always consumes one FIFO frame. TDK's SPI code never reports a transfer error, so a bad frame is only recognized by its header, and the datasheet does not describe interrupted reads. The firmware assumes one frame is consumed. If not, seven or more failed reads in a row can add a false 65.5 ms gap (about 13 samples).

## Notes

- TDK's driver attaches INT1 with mode `HIGH`, which this Arduino core ignores without an error. The firmware attaches it again with `RISING`.
- The core's SPI peripheral runs at 8 MHz at most.
- D6 is also the `Serial1` TX pin; do not start `Serial1`.
- Upstream SdFat 2.3.0 does not compile with this core, so the Adafruit fork is used.
