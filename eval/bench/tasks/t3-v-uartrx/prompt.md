Write a UART receiver in the file `uart_rx.v`. The file has the module header:

    module uart_rx #(parameter CLKS_PER_BIT = 16) (
      input  wire       clk,
      input  wire       rst,
      input  wire       rx,
      output reg  [7:0] data,
      output reg        valid,
      output reg        frame_error
    );

The serial line `rx` is 1 when it is idle. A frame is: one start bit (0), eight data bits (the least significant bit first), one stop bit (1). Each bit lasts `CLKS_PER_BIT` clock cycles. The sender changes `rx` between the rising edges of `clk`. A new frame can start directly after the stop bit of the frame before it.

What the receiver must do:

- It finds the start of a frame when `rx` goes to 0 while it waits.
- It reads each bit near the middle of the bit: `CLKS_PER_BIT / 2` clock cycles (rounded down) after the start of the bit, plus or minus one cycle.
- When `rx` is 1 at the middle of the start bit, it was a glitch and not a frame: the receiver waits again. It gives no `valid` and no `frame_error`.
- When the stop bit is 1: `valid` is 1 for exactly one clock cycle, and `data` has the received byte in that cycle. This must be before the end of the stop bit, so that the receiver can take a frame that follows directly.
- When the stop bit is 0: `frame_error` is 1 for exactly one clock cycle, and `valid` stays 0. Then the receiver waits until `rx` is 1 before it looks for the next start bit.
- In all other cycles `valid` and `frame_error` are 0.
- `rst` = 1 at a rising edge of `clk` (synchronous reset): the receiver drops the frame that it is reading and waits for a start bit. `valid` and `frame_error` become 0.

The module must work for every `CLKS_PER_BIT` of 4 or more. Do not change the module name, the parameter name or the port names. Write synthesizable Verilog-2001 or SystemVerilog that Icarus Verilog accepts.

The file `tb_uart_rx.v` is a small test bench that sends one byte. Run it:

    iverilog -g2012 -o sim.vvp uart_rx.v tb_uart_rx.v && vvp -n sim.vvp

It does not cover every rule.
