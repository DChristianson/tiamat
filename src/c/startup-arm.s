.syntax unified            @ Use unified assembly syntax
    .thumb                  @ Start in Thumb state for Thumb-2
    .global _Reset
_Reset:
    ldr r0, =_stack_top     @ Load stack top address
    mov sp, r0              @ Set Stack Pointer

    ldr r0, =main        @ Load address of main()
    blx r0                  @ Branch to main()

    b .                     @ Infinite loop if main returns
