// An SDHC card in SPI mode on top of an image file, with the commands SdFat
// 2.3.102 uses. Latencies are assumptions, not measurements of a real card.
using System;
using System.Collections.Generic;
using System.IO;
using Antmicro.Renode.Core;
using Antmicro.Renode.Logging;
using Antmicro.Renode.Peripherals.Bus;
using Antmicro.Renode.Time;

namespace Antmicro.Renode.Peripherals.SPI
{
    public class PodCard : IDoubleWordPeripheral, IKnownSize, IPodDevice
    {
        public PodCard(IMachine machine)
        {
            this.machine = machine;
        }

        public void Reset()
        {
            reply.Clear();
            command.Clear();
            state = State.Command;
            idle = true;
        }

        // The journal records every programmed sector with its times, so the
        // card can be rebuilt as it was at any moment power could fail.
        public void Open(string image, string journalPath)
        {
            disk = new FileStream(image, FileMode.Open, FileAccess.ReadWrite);
            journal = new BinaryWriter(new FileStream(journalPath, FileMode.Create, FileAccess.Write));
        }

        public void Close()
        {
            disk?.Flush();
            disk?.Dispose();
            journal?.Dispose();
            disk = null;
            journal = null;
        }

        public void Stall(double seconds)
        {
            stallUs = (ulong)(seconds * 1e6);
        }

        public void FailWrites(int count)
        {
            failures += count;
        }

        public void Select(bool value)
        {
            if(!value)
            {
                command.Clear();
                if(state != State.WriteMultiple)
                {
                    state = State.Command;
                    reply.Clear();
                }
            }
        }

        public byte Exchange(byte value)
        {
            if(state == State.Data)
            {
                block[received++] = value;
                if(received == 514)
                {
                    Program();
                }
                return 0xFF;
            }
            if(reply.Count > 0)
            {
                // Commands may arrive while read data is still queued (CMD12).
                if(!(multipleRead && command.Count == 0 && (value & 0xC0) == 0x40) && command.Count == 0)
                {
                    var next = reply.Dequeue();
                    if(reply.Count == 0 && multipleRead)
                    {
                        QueueSector(sector++);
                    }
                    return next;
                }
            }
            if(Now < busyUntil)
            {
                return 0;  // busy: MISO is held low
            }
            if(state == State.WriteSingle || state == State.WriteMultiple)
            {
                if(value == 0xFE && state == State.WriteSingle || value == 0xFC && state == State.WriteMultiple)
                {
                    multipleWrite = state == State.WriteMultiple;
                    received = 0;
                    state = State.Data;
                    return 0xFF;
                }
                if(value == 0xFD && state == State.WriteMultiple)
                {
                    state = State.Command;
                    return 0xFF;
                }
                if(value == 0xFF)
                {
                    return 0xFF;
                }
            }
            if(command.Count > 0 || (value & 0xC0) == 0x40)
            {
                command.Add(value);
                if(command.Count == 6)
                {
                    Execute();
                    command.Clear();
                }
            }
            return 0xFF;
        }

        public uint ReadDoubleWord(long offset)
        {
            return 0;
        }

        public void WriteDoubleWord(long offset, uint value) {}

        public long Size => 0x100;
        public ulong WriteLatencyUs { get; set; } = 1000;
        public ulong ReadLatencyUs { get; set; } = 300;
        public ulong Writes { get; private set; }
        public ulong Rejected { get; private set; }
        public bool Busy => Now < busyUntil;

        private ulong Now
        {
            get
            {
                if(machine.SystemBus.TryGetCurrentCPU(out var cpu))
                {
                    cpu.SyncTime();
                }
                return (ulong)machine.ElapsedVirtualTime.TimeElapsed.TotalMicroseconds;
            }
        }

        private void Execute()
        {
            var number = command[0] & 0x3F;
            var argument = (uint)(command[1] << 24 | command[2] << 16 | command[3] << 8 | command[4]);
            var application = appCommand;
            appCommand = false;
            multipleRead = false;
            state = State.Command;
            reply.Clear();
            reply.Enqueue(0xFF);  // NCR: one byte before the response
            reply.Enqueue(0xFF);
            var status = (byte)(idle ? 1 : 0);
            switch(number)
            {
            case 0:
                idle = true;
                reply.Enqueue(1);
                break;
            case 8:
                Queue(status, 0, 0, 1, 0xAA);
                break;
            case 12:
                reply.Enqueue(0);
                break;
            case 13:
                Queue(status, 0);
                break;
            case 55:
                appCommand = true;
                reply.Enqueue(status);
                break;
            case 41:
                if(application)
                {
                    idle = false;
                    reply.Enqueue(0);
                }
                else
                {
                    reply.Enqueue(5);
                }
                break;
            case 58:
                Queue(status, 0xC0, 0xFF, 0x80, 0);
                break;
            case 59:
                reply.Enqueue(status);
                break;
            case 17:
            case 18:
                reply.Enqueue(0);
                multipleRead = number == 18;
                sector = argument;
                QueueSector(sector++);
                break;
            case 24:
            case 25:
                reply.Enqueue(0);
                sector = argument;
                state = number == 24 ? State.WriteSingle : State.WriteMultiple;
                break;
            default:
                this.Log(LogLevel.Error, "CMD{0} is not modelled", number);
                reply.Enqueue((byte)(status | 4));
                break;
            }
        }

        private void Queue(params byte[] bytes)
        {
            foreach(var b in bytes)
            {
                reply.Enqueue(b);
            }
        }

        private void QueueSector(uint number)
        {
            // Read latency as 0xFF filler: one byte is 1 us at 8 MHz.
            for(var i = 0UL; i < ReadLatencyUs; i++)
            {
                reply.Enqueue(0xFF);
            }
            reply.Enqueue(0xFE);
            var data = new byte[512];
            disk.Seek(number * 512L, SeekOrigin.Begin);
            disk.ReadExactly(data, 0, 512);
            Queue(data);
            Queue(0xFF, 0xFF);
        }

        private void Program()
        {
            state = multipleWrite ? State.WriteMultiple : State.Command;
            if(failures > 0)
            {
                failures--;
                Rejected++;
                reply.Enqueue(0x0D);  // write error
                return;
            }
            var started = Now;
            busyUntil = started + WriteLatencyUs + stallUs;
            stallUs = 0;
            disk.Seek(sector * 512L, SeekOrigin.Begin);
            disk.Write(block, 0, 512);
            Writes++;
            journal.Write(started);
            journal.Write(busyUntil);
            journal.Write((ulong)sector);
            journal.Write(block, 0, 512);
            sector++;
            reply.Enqueue(0xE5);  // accepted
        }

        private enum State { Command, WriteSingle, WriteMultiple, Data }

        private readonly IMachine machine;
        private readonly Queue<byte> reply = new Queue<byte>();
        private readonly List<byte> command = new List<byte>();
        private readonly byte[] block = new byte[514];
        private FileStream disk;
        private BinaryWriter journal;
        private State state;
        private bool idle = true, appCommand, multipleRead, multipleWrite;
        private int received, failures;
        private uint sector;
        private ulong busyUntil, stallUs;
    }
}
