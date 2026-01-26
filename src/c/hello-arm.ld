ENTRY(_Reset)
GROUP(-lgcc -lc -lcs3 -lcs3unhosted -lcs3micro)
SECTIONS
{
 . = 0x10000;
 .startup . : { startup-arm.o(.text) }
 .text : { *(.text) }
 .data : { *(.data) }
 .bss : { *(.bss COMMON) }
 . = 0x20000000;
 . = . + 0x1000; /* 4kB of stack memory */
 _stack_top = .;
}
