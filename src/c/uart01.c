/*
https://stackoverflow.com/questions/42371788/how-to-run-helloworld-on-arm#:~:text=Yep%2C%20the%20stellaris%20was%20the,0123456
    arm-none-eabi-as --warn -mcpu=cortex-m0 flash.s -o flash.o
    arm-none-eabi-gcc -Wall -O2 -nostdlib -nostartfiles -ffreestanding  -mcpu=cortex-m0 -mthumb -c uart01.c -o uart01.o
    arm-none-eabi-ld -o uart01.elf -T flash.ld flash.o uart01.o
    arm-none-eabi-objdump -D uart01.elf > uart01.list
    arm-none-eabi-objcopy uart01.elf uart01.bin -O binary
*/

void PUT32 ( unsigned int, unsigned int );

//#define UART0BASE 0x4000C000
#define UART0BASE 0x40002000

int notmain ( void )
{
    unsigned int rx;
    for(rx=0;rx<7;rx++)
    {
        PUT32(UART0BASE+0x00,0x30+rx);
    }
    return(0);
}