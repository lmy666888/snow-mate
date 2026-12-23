// The test rig: presses the button, injects faults at set times and samples
// what the firmware is doing. It only reads the firmware's memory.
using System;
using System.Globalization;
using System.IO;
using Antmicro.Renode.Core;
using Antmicro.Renode.Logging;
using Antmicro.Renode.Peripherals.Bus;
using Antmicro.Renode.Peripherals.SPI;
using Antmicro.Renode.Time;

namespace Antmicro.Renode.Peripherals.Miscellaneous
{
    public class PodRig : IDoubleWordPeripheral, IKnownSize, INumberedGPIOOutput
    {
        public PodRig(IMachine machine, PodImu imu, PodCard card, PodSpim bus)
        {
            this.machine = machine;
            this.imu = imu;
            this.card = card;
            spim = bus;
            Connections = new System.Collections.Generic.Dictionary<int, IGPIO> { { 0, new GPIO() } };
        }

        public void Reset() {}

        // Addresses of the firmware's variables, from its symbol table.
        public void Watch(string path, ulong state, ulong ringHead, ulong ringTail)
        {
            trace = new StreamWriter(path);
            stateAt = state;
            headAt = ringHead;
            tailAt = ringTail;
            Connections[0].Set(true);  // pull-up: not pressed
            Every(5, Sample);
        }

        public void At(double seconds, string action, double value)
        {
            After((ulong)(seconds * 1000), () => Act(action, value));
        }

        public void Close()
        {
            if(trace == null)
            {
                return;
            }
            trace.WriteLine($"= first_sample_us {imu.FirstSampleUs}");
            trace.WriteLine($"= max_fifo {imu.MaxFifoFrames}");
            trace.WriteLine($"= capacity {imu.Capacity}");
            trace.WriteLine($"= dropped {imu.Dropped}");
            trace.WriteLine($"= sectors {card.Writes}");
            trace.WriteLine($"= rejected {card.Rejected}");
            trace.WriteLine($"= bus_conflicts {spim.Conflicts}");
            trace.WriteLine($"= bus_busy_us {spim.BusyMicroseconds}");
            trace.Dispose();
            trace = null;
        }

        public uint ReadDoubleWord(long offset)
        {
            return 0;
        }

        public void WriteDoubleWord(long offset, uint value) {}

        public System.Collections.Generic.IReadOnlyDictionary<int, IGPIO> Connections { get; }
        public long Size => 0x100;

        private void Act(string action, double value)
        {
            trace.WriteLine(FormattableString.Invariant($"# {Seconds:F3} {action} {value}"));
            switch(action)
            {
            case "press":
                Connections[0].Set(false);
                After(100, () => Connections[0].Set(true));
                break;
            case "stall":
                card.Stall(value);
                break;
            case "latency":
                card.WriteLatencyUs = (ulong)(value * 1000);
                break;
            case "failwrites":
                card.FailWrites((int)value);
                break;
            case "corrupt":
                imu.CorruptFrames((int)value);
                break;
            case "disconnect":
                imu.Disconnect();
                break;
            default:
                this.Log(LogLevel.Error, "Unknown action {0}", action);
                break;
            }
        }

        private double Seconds => machine.ElapsedVirtualTime.TimeElapsed.TotalSeconds;

        // time, state, FIFO frames, queued blocks, card busy, sectors written, samples dropped
        private void Sample()
        {
            if(trace == null)
            {
                return;
            }
            var bus = machine.SystemBus;
            var queued = bus.ReadDoubleWord(headAt) - bus.ReadDoubleWord(tailAt);
            trace.WriteLine(FormattableString.Invariant(
                $"{Seconds:F3} {bus.ReadByte(stateAt)} {imu.FifoFrames} {queued} {(card.Busy ? 1 : 0)} {card.Writes} {imu.Dropped}"));
        }

        private void After(ulong milliseconds, Action action)
        {
            machine.ScheduleAction(TimeInterval.FromMilliseconds(milliseconds), _ => action());
        }

        private void Every(ulong milliseconds, Action action)
        {
            After(milliseconds, () =>
            {
                action();
                Every(milliseconds, action);
            });
        }

        private readonly IMachine machine;
        private readonly PodImu imu;
        private readonly PodCard card;
        private readonly PodSpim spim;
        private StreamWriter trace;
        private ulong stateAt, headAt, tailAt;
    }
}
