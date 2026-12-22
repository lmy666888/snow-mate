# Motion Pod V0.1 — preliminary hardware concept

All dimensions, electrical choices, materials and placements are preliminary and unvalidated. No device manufactured. Visualization is conceptual geometry, not manufacturing CAD or PCB design.

The lab simulates a board-fixed sensor. A boot or lower-leg pod would also measure ankle and boot movement, so its roll is not board edge angle.

Mounting concept: adjustable textile strap around a boot or lower leg, enclosure nominal envelope **46 × 32 × 16 mm** for discussion only. A top shell sits above a proposed electronics board, battery and base strap. The exploded view separates logical parts rather than asserting a verified assembly stack. Antenna clearance near the body, boot mobility, retention under impact, waterproof seals, connector access and thermal behavior need design review. No ingress, impact, operating temperature or endurance rating is assigned.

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
