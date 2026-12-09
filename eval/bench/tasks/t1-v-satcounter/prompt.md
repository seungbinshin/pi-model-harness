Complete the Verilog module in the file `sat_counter.v`. The file has the module header:

    module sat_counter #(parameter WIDTH = 4) (
      input  wire             clk,
      input  wire             rst,
      input  wire             up,
      input  wire             down,
      output reg  [WIDTH-1:0] count
    );

Behavior at each rising edge of `clk`:

- `rst` = 1: `count` becomes 0. The reset is synchronous. It has priority over `up` and `down`.
- `up` = 1 and `down` = 0: `count` goes up by 1. When `count` has its largest value (all bits 1), it does not change.
- `down` = 1 and `up` = 0: `count` goes down by 1. When `count` is 0, it does not change.
- `up` and `down` both 1, or both 0: `count` does not change.

The module must work for every `WIDTH` of 1 or more. Do not change the module name, the parameter name or the port names. Write synthesizable Verilog-2001 or SystemVerilog that Icarus Verilog accepts.

The file `tb_sat_counter.v` is a small test bench. Run it:

    iverilog -g2012 -o sim.vvp sat_counter.v tb_sat_counter.v && vvp -n sim.vvp

It does not cover every rule.
