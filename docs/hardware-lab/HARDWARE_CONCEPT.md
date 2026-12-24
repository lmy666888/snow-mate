# Motion Pod V0.1 — preliminary hardware concept

All dimensions, electrical choices, materials and placements are preliminary and unvalidated. No device manufactured. Visualization is conceptual geometry, not manufacturing CAD or PCB design.

The lab simulates a board-fixed sensor. A boot or lower-leg pod would also measure ankle and boot movement, so its roll is not board edge angle.

Mounting concept: adjustable textile strap around a boot or lower leg, enclosure nominal envelope **46 × 32 × 16 mm** for discussion only. A top shell sits above a proposed electronics board, battery and base strap. The exploded view separates logical parts rather than asserting a verified assembly stack. Antenna clearance near the body, boot mobility, retention under impact, waterproof seals, connector access and thermal behavior need design review. No ingress, impact, operating temperature or endurance rating is assigned.

The 3D model uses these published sizes. Everything else in it is a concept, and the heights of the first two boards are only drawn.

| Part | Size | Source |
| --- | --- | --- |
| XIAO nRF52840 Sense | 21 × 17.8 mm, height not published | [Seeed wiki](https://wiki.seeedstudio.com/XIAO_BLE/) |
| MIKROE-6514 IMU board | 42.9 × 25.4 mm, height not published | [MikroElektronika manual](https://docs.rs-online.com/1d4c/A700000014254198.pdf) |
| ICM-45686 | 2.5 × 3 × 0.81 mm | [TDK DS-000577](https://www.farnell.com/datasheets/4420393.pdf) |
| Adafruit 4682 | 25.4 × 22.8 × 3.5 mm | [Adafruit](https://www.adafruit.com/product/4682) |

The IMU board leaves 1.5 mm at each end of the 46 mm envelope for walls and seal. The bench boards therefore need a larger enclosure, or the pod needs a smaller IMU board.

Schematics, power estimate and the on-snow concept sketch: [hardware/motion-pod](../../hardware/motion-pod/README.md).

## Preliminary bill of materials

Quantities per conceptual pod; no prices quoted, procurement completed or exact ordering codes selected.

| Item                                     | Qty      | Proposed role                  | Open engineering work                                             |
| ---------------------------------------- | -------- | ------------------------------ | ----------------------------------------------------------------- |
| Seeed XIAO nRF52840 Sense                | 1        | MCU; Bluetooth LE capable      | Bench test; power budget; not a final wearable board              |
| TDK ICM-45686 module (SPI)               | 1        | Six-axis acceleration and gyro | Bench test; mounting alignment; bias and temperature behavior     |
| 3.3 V microSD module (SPI)               | 1        | Local recording                | Bench test; write stalls; power-loss behavior                     |
| Rechargeable Li-Po cell                  | 1        | Power source                   | Capacity, protection, cold temperature derating, supplier         |
| Charge/protection and regulator circuits | 1 set    | Safe power management          | Component selection, thermal/electrical review, firmware behavior |
| Antenna / module antenna region          | 1        | 2.4 GHz radio                  | RF keep-out, body detuning, enclosure validation                  |
| Charging interface                       | 1        | External charging connection   | Connector choice, ESD, sealing, strain relief                     |
| Enclosure and gasket                     | 1 set    | Protection and mounting        | CAD, tolerances, materials, impact and ingress testing            |
| Adjustable strap and retention features  | 1 set    | Boot/lower-leg fixation        | Fit, release hazards, durability, independent safety review       |
| On-board flash instead of microSD        | TBD      | Outage buffering               | Capacity, write endurance, timestamps and replay protocol         |
| iPhone GPS                               | External | Optional phone-side location   | Permission, accuracy, timestamp alignment; not generated here     |
| Pressure / EMG extensions                | Future   | Research inputs                | Independent design and signal validation                          |

Component sources: [Seeed XIAO nRF52840](https://wiki.seeedstudio.com/XIAO_BLE/), [TDK ICM-45686 datasheet](https://www.farnell.com/datasheets/4420393.pdf) and [Adafruit 4682](https://learn.adafruit.com/adafruit-microsd-spi-sdio). The bench prototype uses only these three parts, a button and USB power; see the [bench guide](BENCH_GUIDE.md). The battery, enclosure and strap below remain concepts. These support component roles only, not this enclosure, power system, system performance or manufacturing readiness. Consult exact selected component datasheets before electrical design. Do not extrapolate a certified product from the conceptual assembly.
