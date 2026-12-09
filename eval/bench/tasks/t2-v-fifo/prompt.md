The file `sync_fifo.v` has a synchronous FIFO with 8 words. It has a defect. Find the defect and correct it.

How the FIFO must work (all at the rising edge of `clk`):

- `rst` = 1: the FIFO becomes empty (`count` = 0). The reset is synchronous.
- A write is accepted when `wr_en` = 1 and `full` = 0: the FIFO stores `wr_data`.
- A read is accepted when `rd_en` = 1 and `empty` = 0: `rd_data` gets the oldest stored word, and that word leaves the FIFO. `rd_data` keeps its value until the next accepted read.
- `full` and `empty` are the values before the clock edge. So when the FIFO is full, a write in the same cycle as a read is not accepted (only the read is). When the FIFO is empty, a read in the same cycle as a write is not accepted (only the write is).
- When a write and a read are both accepted in one cycle, the number of stored words does not change.
- `count` is the number of stored words. `full` = 1 when `count` is 8. `empty` = 1 when `count` is 0.

A user reports this problem:

> After a cycle in which the FIFO gets a read and a write together, `count` is one too high. Later the FIFO says `full` when it has free space, and after all words are read it does not say `empty`.

Do not change the module name, the parameters or the ports. Write synthesizable Verilog-2001 or SystemVerilog that Icarus Verilog accepts.

The file `tb_sync_fifo.v` is a small test bench. It passes with the file as it is now, because it does not have a cycle with a read and a write together. Run it:

    iverilog -g2012 -o sim.vvp sync_fifo.v tb_sync_fifo.v && vvp -n sim.vvp
