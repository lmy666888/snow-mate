// The bus and the small parts of the nRF52840 that Renode does not model.
// Written for this project from the nRF52840 product specification.
using System;
using System.Linq;
using Antmicro.Renode.Core;
using Antmicro.Renode.Core.Structure.Registers;
using Antmicro.Renode.Logging;
using Antmicro.Renode.Peripherals.Bus;
using Antmicro.Renode.Time;

namespace Antmicro.Renode.Peripherals.SPI
{
    // SPIM3 with EasyDMA. The firmware waits for each transfer, so the CPU is
    // stalled for as long as the bits take on the wire. Interrupts still run.
    public class PodSpim : IDoubleWordPeripheral, IKnownSize, IGPIOReceiver
    {
        public PodSpim(IMachine machine, PodImu imu, PodCard card)
        {
            this.machine = machine;
            devices = new IPodDevice[] { imu, card };
            Reset();
        }

        public void Reset()
        {
            Array.Clear(registers, 0, registers.Length);
            selected[0] = selected[1] = false;
        }

        // Chip selects, active low: 0 is the IMU and 1 the card.
        public void OnGPIO(int number, bool value)
        {
            if(selected[number] == !value)
            {
                return;
            }
            selected[number] = !value;
            devices[number].Select(!value);
            if(log != null)
            {
                if(!value)
                {
                    selectedAt[number] = Microseconds;
                    bytes[number] = 0;
                }
                else if(selectedAt[number] >= logFrom && selectedAt[number] < logTo)
                {
                    log.WriteLine($"{(number == 0 ? "imu" : "card")} {selectedAt[number]} {Microseconds} {bytes[number]}");
                }
            }
        }

        // Writes every chip-select period and every INT1 pulse in a time
        // window: device, start and end in microseconds, bytes.
        public void Record(string path, double from, double to)
        {
            logFrom = (ulong)(from * 1e6);
            logTo = (ulong)(to * 1e6);
            log = new System.IO.StreamWriter(path) { AutoFlush = true };
            ((PodImu)devices[0]).Interrupted = () =>
            {
                if(Microseconds >= logFrom && Microseconds < logTo)
                {
                    log.WriteLine($"int {Microseconds} {Microseconds + 100} 0");
                }
            };
        }

        public uint ReadDoubleWord(long offset)
        {
            return registers[offset / 4];
        }

        public void WriteDoubleWord(long offset, uint value)
        {
            if(offset == 0x010 && value == 1)
            {
                Transfer();
            }
            else if(offset == 0x014 && value == 1)
            {
                registers[0x104 / 4] = 1;  // EVENTS_STOPPED
            }
            else if(offset == 0x304 || offset == 0x308)
            {
                // The Arduino core never enables these interrupts.
                if(value != 0 && offset == 0x304)
                {
                    this.Log(LogLevel.Error, "SPIM interrupts are not modelled");
                }
            }
            else
            {
                registers[offset / 4] = value;
            }
        }

        public GPIO IRQ { get; } = new GPIO();
        public long Size => 0x1000;
        public ulong Conflicts { get; private set; }
        public ulong BusyMicroseconds { get; private set; }

        private void Transfer()
        {
            var bus = machine.GetSystemBus(this);
            var rxLength = (int)registers[0x538 / 4];
            var txLength = (int)registers[0x548 / 4];
            var length = Math.Max(rxLength, txLength);
            if(registers[0x500 / 4] != 7)
            {
                this.Log(LogLevel.Error, "Transfer while the SPIM is disabled");
                return;
            }
            if(selected[0] && selected[1])
            {
                Conflicts++;
                this.Log(LogLevel.Error, "Both chip selects are low");
            }
            var tx = txLength > 0 ? bus.ReadBytes(registers[0x544 / 4], txLength) : new byte[0];
            var rx = new byte[length];
            for(var i = 0; i < length; i++)
            {
                var value = i < txLength ? tx[i] : (byte)registers[0x5C0 / 4];
                var reply = (byte)0xFF;  // the card breakout pulls MISO up
                for(var d = 0; d < devices.Length; d++)
                {
                    if(selected[d])
                    {
                        reply &= devices[d].Exchange(value);
                    }
                }
                rx[i] = reply;
            }
            if(rxLength > 0)
            {
                bus.WriteBytes(rx.Take(rxLength).ToArray(), registers[0x534 / 4]);
            }
            registers[0x53C / 4] = (uint)rxLength;
            registers[0x54C / 4] = (uint)txLength;

            // FREQUENCY is a fraction of 2^32 of 16 MHz: 0x80000000 is 8 MHz.
            var hertz = registers[0x524 / 4] / 4294967296.0 * 16e6;
            var micros = hertz > 0 ? (ulong)Math.Ceiling(length * 8 * 1e6 / hertz) : 0;
            if(micros > 0 && bus.TryGetCurrentCPU(out var cpu) && cpu is CPU.BaseCPU core)
            {
                core.SkipTime(TimeInterval.FromMicroseconds(micros));
            }
            BusyMicroseconds += micros;
            bytes[0] += selected[0] ? length : 0;
            bytes[1] += selected[1] ? length : 0;
            registers[0x14C / 4] = 1;  // EVENTS_STARTED
            registers[0x110 / 4] = 1;  // EVENTS_ENDRX
            registers[0x120 / 4] = 1;  // EVENTS_ENDTX
            registers[0x118 / 4] = 1;  // EVENTS_END
        }

        private ulong Microseconds => (ulong)(machine.ElapsedVirtualTime.TimeElapsed.TotalSeconds * 1e6);

        private System.IO.StreamWriter log;
        private ulong logFrom, logTo;
        private readonly ulong[] selectedAt = new ulong[2];
        private readonly int[] bytes = new int[2];
        private readonly IMachine machine;
        private readonly IPodDevice[] devices;
        private readonly bool[] selected = new bool[2];
        private readonly uint[] registers = new uint[0x400];
    }
}

namespace Antmicro.Renode.Peripherals.USB
{
    // A powered USB port without a computer: the peripheral becomes ready, but
    // no bus reset ever comes. `Serial` therefore stays disconnected.
    public class PodUsbd : IDoubleWordPeripheral, IKnownSize
    {
        public void Reset()
        {
            Array.Clear(registers, 0, registers.Length);
        }

        public uint ReadDoubleWord(long offset)
        {
            return registers[offset / 4];
        }

        public void WriteDoubleWord(long offset, uint value)
        {
            if(offset == 0x400)
            {
                registers[offset / 4] &= ~value;  // EVENTCAUSE: write 1 to clear
                return;
            }
            registers[offset / 4] = value;
            if(offset == 0x500 && value == 1)
            {
                registers[0x400 / 4] |= 1 << 11;  // EVENTCAUSE.READY
            }
        }

        public GPIO IRQ { get; } = new GPIO();
        public long Size => 0x1000;
        private readonly uint[] registers = new uint[0x400];
    }
}

namespace Antmicro.Renode.Peripherals.Miscellaneous
{
    // Always ready. Flash writes go straight to memory.
    public class PodNvmc : IDoubleWordPeripheral, IKnownSize
    {
        public PodNvmc(IMachine machine)
        {
            this.machine = machine;
        }

        public void Reset() {}

        public uint ReadDoubleWord(long offset)
        {
            return offset == 0x400 || offset == 0x408 ? 1u : 0u;
        }

        public void WriteDoubleWord(long offset, uint value)
        {
            if(offset == 0x508)
            {
                machine.GetSystemBus(this).WriteBytes(Enumerable.Repeat((byte)0xFF, 0x1000).ToArray(), value);
            }
        }

        public long Size => 0x1000;
        private readonly IMachine machine;
    }
}
