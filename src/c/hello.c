volatile unsigned int * const UART0DR = (unsigned int *)0x101f1000;
 
/*
    https://balau82.wordpress.com/2010/02/28/hello-world-for-bare-metal-arm-using-qemu/
    arm-none-eabi-as -mcpu=arm926ej-s -g startup.s -o startup.o
    arm-none-eabi-gcc -c -mcpu=arm926ej-s -g hello.c -o hello.o
    arm-none-eabi-ld -T hello.ld startup.o hello.o -o hello.elf
    arm-none-eabi-objcopy -O binary hello.elf hello.bin
    qemu-system-arm -M versatilepb -m 128M -nographic -kernel hello.bin

    https://github.com/NimaMX/Qemu-Cortex-M/blob/master/main.c


    arm-none-eabi-as -mcpu=cortex-m0 -g startup.s -o startup.o
    arm-none-eabi-gcc -c -mcpu=cortex-m0 -g hello.c -o hello.o
    arm-none-eabi-ld -T hello.ld startup.o hello.o -o hello.elf
    arm-none-eabi-objcopy -O binary hello.elf hello.bin
    qemu-system-arm -M microbit -m 128M -nographic -kernel hello.bin

*/

void print_uart0(const char *s) {
 while(*s != '\0') { /* Loop until end of string */
 *UART0DR = (unsigned int)(*s); /* Transmit char */
 s++; /* Next char */
 }
}
 
void c_entry() {
 print_uart0("Hello world!\n");
}