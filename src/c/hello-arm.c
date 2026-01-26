#include <stdio.h>

/*
  arm-none-eabi-as -march=armv6-m -g startup-arm.s -o startup-arm.o
  arm-none-eabi-gcc -c -march=armv6-m -g hello-arm.c -o hello-arm.o
  arm-none-eabi-ld -T hello.ld startup-arm.o hello-arm.o -o hello-arm.elf
  arm-none-eabi-objcopy -O binary hello-arm.elf hello-arm.bin
  qemu-system-arm -M versatilepb -m 128M -nographic -kernel hello-arm.bin


*/

int main(void) {
  printf("Hello World!\n");
}