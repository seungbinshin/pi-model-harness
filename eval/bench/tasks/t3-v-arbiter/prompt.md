Write a round-robin arbiter in the file `rr_arbiter.v`. The file has the module header:

    module rr_arbiter #(parameter N = 4) (
      input  wire         clk,
      input  wire         rst,
      input  wire [N-1:0] req,
      output reg  [N-1:0] grant
    );

`req[i]` = 1 means that requester i wants the resource. `grant` is a register. It changes only at the rising edge of `clk`.

Behavior at each rising edge of `clk`:

- `rst` = 1: `grant` becomes 0. The arbiter forgets its history: the next search starts at requester 0. The reset is synchronous.
- `rst` = 0 and `req` is 0: `grant` becomes 0. The history does not change.
- `rst` = 0 and one or more bits of `req` are 1: `grant` gets exactly one bit that is 1, for one of the requesters whose `req` bit is 1 at this edge.
  - The search starts at the requester after the last requester that got a grant: index (last + 1), and index 0 after index N−1. After a reset the search starts at index 0.
  - The first requester from the start of the search, in the direction of higher indexes (with wrap from N−1 to 0), whose `req` bit is 1 gets the grant.
- A grant is for one clock cycle. A requester that keeps its `req` bit at 1 gets a new grant only when the search selects it again.

Examples for N = 4, after a reset:

- `req` = `4'b1111` in every cycle: the grants are `0001`, `0010`, `0100`, `1000`, `0001`, and so on.
- `req` = `4'b0101` in every cycle: `0001`, `0100`, `0001`, `0100`, and so on.
- `req` = `4'b1000` in every cycle: `1000` in every cycle.
- `req` = `4'b0010` for one cycle, then `4'b0000` for three cycles, then `4'b1111`: the grants are `0010`, `0000`, `0000`, `0000`, `0100`, `1000`, `0001`.

The module must work for every N of 1 or more. Do not change the module name, the parameter name or the port names. Write synthesizable Verilog-2001 or SystemVerilog that Icarus Verilog accepts.

The file `tb_rr_arbiter.v` is a small test bench. Run it:

    iverilog -g2012 -o sim.vvp rr_arbiter.v tb_rr_arbiter.v && vvp -n sim.vvp

It does not cover every rule.
