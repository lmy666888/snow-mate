// A device on the shared SPI bus. Renode compiles each file on its own, in the
// order run.ts includes them, so this one comes first.
namespace Antmicro.Renode.Peripherals.SPI
{
    public interface IPodDevice
    {
        void Select(bool selected);
        byte Exchange(byte value);
    }
}
