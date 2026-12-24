// RTC and GPIOTE from the nRF52840 product specification. Renode 1.17.1 has
// both, but its RTC can miss a compare event that ends a sleep, and its GPIOTE
// drops an event when the pin falls again before the interrupt is served. The
// chip does neither.
using System;
using Antmicro.Renode.Core;
using Antmicro.Renode.Logging;
using Antmicro.Renode.Peripherals.Bus;
using Antmicro.Renode.Time;

namespace Antmicro.Renode.Peripherals.Timers
{
    public class PodRtc : IDoubleWordPeripheral, IKnownSize
    {
        public PodRtc(IMachine machine)
        {
            tick = new LimitTimer(machine.ClockSource, 32768, this, "tick", limit: 1, enabled: false, eventEnabled: true, autoUpdate: true);
            tick.LimitReached += Tick;
            Reset();
        }

        public void Reset()
        {
            tick.Reset();
            tick.Enabled = false;
            counter = events = enabled = prescaler = 0;
            Array.Clear(compare, 0, compare.Length);
            IRQ.Unset();
        }

        public uint ReadDoubleWord(long offset)
        {
            switch(offset)
            {
            case 0x304:
            case 0x308:
                return enabled;
            case 0x504:
                return counter;
            case 0x508:
                return prescaler;
            }
            if(offset >= 0x100 && offset < 0x150)
            {
                return (events >> (int)((offset - 0x100) / 4)) & 1;
            }
            return offset >= 0x540 && offset < 0x550 ? compare[(offset - 0x540) / 4] : 0;
        }

        public void WriteDoubleWord(long offset, uint value)
        {
            switch(offset)
            {
            case 0x000:
                tick.Enabled |= value == 1;
                return;
            case 0x004:
                tick.Enabled &= value != 1;
                return;
            case 0x008:
                counter = value == 1 ? 0 : counter;
                return;
            case 0x304:
                enabled |= value;
                break;
            case 0x308:
                enabled &= ~value;
                break;
            case 0x508:
                prescaler = value & 0xFFF;
                tick.Divider = prescaler + 1ul;
                return;
            }
            if(offset >= 0x100 && offset < 0x150 && value == 0)
            {
                events &= ~(1u << (int)((offset - 0x100) / 4));
            }
            if(offset >= 0x540 && offset < 0x550)
            {
                compare[(offset - 0x540) / 4] = value & 0xFFFFFF;
            }
            Update();
        }

        public GPIO IRQ { get; } = new GPIO();
        public long Size => 0x1000;

        // Event n has its flag at 0x100 + 4n and its interrupt in bit n: tick 0,
        // overflow 1, compare 16 to 19.
        private void Tick()
        {
            counter = (counter + 1) & 0xFFFFFF;
            events |= 1;
            events |= counter == 0 ? 2u : 0u;
            for(var i = 0; i < compare.Length; i++)
            {
                events |= counter == compare[i] ? 1u << (16 + i) : 0u;
            }
            Update();
        }

        private void Update()
        {
            IRQ.Set((events & enabled) != 0);
        }

        private readonly LimitTimer tick;
        private readonly uint[] compare = new uint[4];
        private uint counter, events, enabled, prescaler;
    }
}

namespace Antmicro.Renode.Peripherals.GPIOPort
{
    // Input events only: the firmware uses one channel, for the IMU's INT1.
    public class PodGpiote : IDoubleWordPeripheral, IKnownSize
    {
        public PodGpiote(NRF52840_GPIO port0, NRF52840_GPIO port1)
        {
            port0.PinChanged += (pin, value) => Change(pin.Id, value);
            port1.PinChanged += (pin, value) => Change(32 + pin.Id, value);
        }

        public void Reset()
        {
            Array.Clear(config, 0, config.Length);
            Array.Clear(pending, 0, pending.Length);
            enabled = 0;
            IRQ.Unset();
        }

        public uint ReadDoubleWord(long offset)
        {
            if(offset >= 0x100 && offset < 0x120)
            {
                return pending[(offset - 0x100) / 4] ? 1u : 0u;
            }
            if(offset >= 0x510 && offset < 0x530)
            {
                return config[(offset - 0x510) / 4];
            }
            return offset == 0x304 || offset == 0x308 ? enabled : 0;
        }

        public void WriteDoubleWord(long offset, uint value)
        {
            if(offset >= 0x100 && offset < 0x120)
            {
                pending[(offset - 0x100) / 4] = value != 0;
            }
            else if(offset >= 0x510 && offset < 0x530)
            {
                config[(offset - 0x510) / 4] = value;
            }
            else if(offset == 0x304)
            {
                enabled |= value;
            }
            else if(offset == 0x308)
            {
                enabled &= ~value;
            }
            Update();
        }

        public GPIO IRQ { get; } = new GPIO();
        public long Size => 0x1000;

        private void Change(int pin, bool value)
        {
            if(levels[pin] == value)
            {
                return;
            }
            levels[pin] = value;
            for(var i = 0; i < config.Length; i++)
            {
                var polarity = (config[i] >> 16) & 3;  // 1 rising, 2 falling, 3 both
                if((config[i] & 3) == 1 && ((config[i] >> 8) & 0x3F) == pin && (polarity & (value ? 1 : 2)) != 0)
                {
                    pending[i] = true;
                }
            }
            Update();
        }

        private void Update()
        {
            var active = false;
            for(var i = 0; i < pending.Length; i++)
            {
                active |= pending[i] && (enabled & (1u << i)) != 0;
            }
            IRQ.Set(active);
        }

        private readonly uint[] config = new uint[8];
        private readonly bool[] pending = new bool[8];
        private readonly bool[] levels = new bool[64];
        private uint enabled;
    }
}
