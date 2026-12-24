// ICM-45686 as TDK's driver 1.1.9 uses it in this firmware: SPI, 16-byte FIFO
// frames, watermark pulse on INT1, 1 us counter, stop-on-full. Every other
// register only stores what was written.
using System;
using System.Collections.Generic;
using System.IO;
using Antmicro.Renode.Core;
using Antmicro.Renode.Logging;
using Antmicro.Renode.Peripherals.Bus;
using Antmicro.Renode.Peripherals.Timers;
using Antmicro.Renode.Time;

namespace Antmicro.Renode.Peripherals.SPI
{
    public class PodImu : IDoubleWordPeripheral, IKnownSize, IPodDevice
    {
        public PodImu(IMachine machine)
        {
            this.machine = machine;
            sampler = new LimitTimer(machine.ClockSource, 1000000, this, "odr", limit: PeriodUs, enabled: false, eventEnabled: true, autoUpdate: true);
            sampler.LimitReached += Sample;
            Reset();
        }

        public void Reset()
        {
            Array.Clear(registers, 0, registers.Length);
            registers[WhoAmI] = 0xE9;
            indirect.Clear();
            fifo.Clear();
            sampler.Enabled = false;
        }

        // Samples: 7 little-endian int16 per record, accel XYZ, gyro XYZ, temp.
        public void LoadSamples(string path)
        {
            var bytes = File.ReadAllBytes(path);
            samples = new short[bytes.Length / 2];
            Buffer.BlockCopy(bytes, 0, samples, 0, samples.Length * 2);
        }

        // The IMU's own oscillator, relative to the nominal rate.
        public void SetClockError(double percent)
        {
            sampler.Frequency = (ulong)Math.Round(1000000 * (1 + percent / 100));
        }

        // The next frames that are read have a broken header, as with a glitch.
        public void CorruptFrames(int count)
        {
            corrupt += count;
        }

        public void Disconnect()
        {
            connected = false;
        }

        public void Select(bool value)
        {
            position = 0;
        }

        public byte Exchange(byte value)
        {
            if(!connected)
            {
                return 0xFF;
            }
            if(position++ == 0)
            {
                reading = (value & 0x80) != 0;
                address = value & 0x7F;
                frameByte = 0;
                return 0xFF;
            }
            byte result = 0xFF;
            if(reading)
            {
                result = Read();
            }
            else
            {
                Write(value);
            }
            // FIFO_DATA and IREG_DATA do not advance the register address.
            if(address != FifoData && address != IregData)
            {
                address = (address + 1) & 0x7F;
            }
            return result;
        }

        public uint ReadDoubleWord(long offset)
        {
            return 0;
        }

        public void WriteDoubleWord(long offset, uint value) {}

        // Called when INT1 rises.
        public Action Interrupted { get; set; }
        public GPIO IRQ { get; } = new GPIO();
        public long Size => 0x100;
        public int FifoFrames => fifo.Count;
        public int MaxFifoFrames { get; private set; }
        public ulong Produced { get; private set; }
        public ulong Dropped { get; private set; }
        public ulong FirstSampleUs { get; private set; }
        // The datasheet gives 0x07 = 2 KB and 0x1F = 8 KB, so one step is taken
        // as 256 bytes. The driver writes 0x1E, which the datasheet reserves.
        public int Capacity => CapacityOverride > 0 ? CapacityOverride : ((registers[FifoConfig0] & 0x3F) + 1) * 256 / FrameBytes;
        public int CapacityOverride { get; set; }
        public ulong NextInput => next;

        private bool FifoOn => (registers[FifoConfig0] >> 6) == 2 && (registers[FifoConfig3] & 7) == 7;
        private bool SensorsOn => (registers[PowerManagement] & 0xF) == 0xF
            && (registers[AccelConfig0] & 0xF) == 8 && (registers[GyroConfig0] & 0xF) == 8;

        private void Sample()
        {
            // The 16-bit counter runs on the same oscillator as the samples.
            counter = (ushort)(counter + PeriodUs);
            if(Produced++ == 0)
            {
                FirstSampleUs = (ulong)machine.ElapsedVirtualTime.TimeElapsed.TotalMicroseconds;
            }
            var record = new byte[FrameBytes];
            record[0] = 0x68;  // accel, gyro and timestamp present
            for(var i = 0; i < 6; i++)
            {
                Put(record, 1 + 2 * i, Input(i));
            }
            record[13] = (byte)Input(6);
            Put(record, 14, (short)counter);
            next++;
            if(!FifoOn || !connected)
            {
                return;
            }
            if(fifo.Count >= Capacity)
            {
                Dropped++;
                return;
            }
            fifo.Enqueue(record);
            MaxFifoFrames = Math.Max(MaxFifoFrames, fifo.Count);
            var watermark = registers[FifoConfig1] | registers[FifoConfig1 + 1] << 8;
            if(watermark > 0 && fifo.Count >= watermark)
            {
                registers[Int1Status0] |= 2;
                if((registers[Int1Config0] & 2) != 0)
                {
                    IRQ.Set(true);
                    Interrupted?.Invoke();
                    // Datasheet: tINT, 100 us.
                    machine.ScheduleAction(TimeInterval.FromMicroseconds(100), _ => IRQ.Set(false));
                }
            }
        }

        private short Input(int field)
        {
            var records = (ulong)samples.Length / 7;
            return records == 0 ? (short)0 : samples[Math.Min(next, records - 1) * 7 + (ulong)field];
        }

        private static void Put(byte[] target, int offset, short value)
        {
            target[offset] = (byte)value;
            target[offset + 1] = (byte)(value >> 8);
        }

        private byte Read()
        {
            switch(address)
            {
            case FifoCount:
                latchedCount = (ushort)fifo.Count;
                return (byte)latchedCount;
            case FifoCount + 1:
                return (byte)(latchedCount >> 8);
            case FifoData:
                if(frameByte == 0)
                {
                    frame = fifo.Count > 0 ? fifo.Dequeue() : null;
                    if(frame != null && corrupt > 0)
                    {
                        corrupt--;
                        frame = new byte[FrameBytes];
                    }
                }
                var value = frame == null ? (byte)0xFF : frame[frameByte];
                frameByte = (frameByte + 1) % FrameBytes;
                return value;
            case Int1Status0:
                var status = registers[Int1Status0];
                registers[Int1Status0] = 0;
                return status;
            case IregData:
                indirect.TryGetValue(IregAddress(), out var stored);
                AdvanceIreg();
                return stored;
            case RegMisc2:
                return 1;  // IREG_DONE
            default:
                return registers[address];
            }
        }

        private void Write(byte value)
        {
            switch(address)
            {
            case IregData:
                indirect[IregAddress()] = value;
                AdvanceIreg();
                return;
            case RegMisc2:
                if((value & 2) != 0)
                {
                    Reset();
                    registers[Int1Status0] = 0x80;  // reset done
                }
                return;
            case WhoAmI:
            case FifoData:
                return;
            }
            registers[address] = value;
            if((registers[FifoConfig0] >> 6) == 0 || (address == FifoConfig2 && (value & 0x80) != 0))
            {
                fifo.Clear();
                registers[FifoConfig2] &= 0x7F;
            }
            if(sampler.Enabled != SensorsOn)
            {
                sampler.Value = PeriodUs;
                sampler.Enabled = SensorsOn;
            }
        }

        private int IregAddress()
        {
            return registers[IregHigh] << 8 | registers[IregHigh + 1];
        }

        private void AdvanceIreg()
        {
            var after = IregAddress() + 1;
            registers[IregHigh] = (byte)(after >> 8);
            registers[IregHigh + 1] = (byte)after;
        }

        private readonly IMachine machine;
        private readonly LimitTimer sampler;
        private readonly byte[] registers = new byte[128];
        private readonly Dictionary<int, byte> indirect = new Dictionary<int, byte>();
        private readonly Queue<byte[]> fifo = new Queue<byte[]>();
        private short[] samples = new short[0];
        private byte[] frame;
        private int address, position, frameByte, corrupt;
        private bool reading, connected = true;
        private ushort counter, latchedCount;
        private ulong next;

        private const int PeriodUs = 5000, FrameBytes = 16;
        private const int PowerManagement = 0x10, FifoCount = 0x12, FifoData = 0x14, Int1Config0 = 0x16,
            Int1Status0 = 0x19, AccelConfig0 = 0x1B, GyroConfig0 = 0x1C, FifoConfig0 = 0x1D, FifoConfig1 = 0x1E,
            FifoConfig2 = 0x20, FifoConfig3 = 0x21, WhoAmI = 0x72, IregHigh = 0x7C, IregData = 0x7E, RegMisc2 = 0x7F;
    }
}
