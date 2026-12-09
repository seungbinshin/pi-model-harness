`timescale 1ns/1ps
// A small test bench of sync_fifo: four writes, then four reads.
module tb_sync_fifo;
  reg clk = 0;
  reg rst = 0;
  reg wr_en = 0;
  reg rd_en = 0;
  reg [7:0] wr_data = 0;
  wire [7:0] rd_data;
  wire full, empty;
  wire [3:0] count;
  integer i;
  integer errors = 0;

  sync_fifo dut (.clk(clk), .rst(rst), .wr_en(wr_en), .wr_data(wr_data), .rd_en(rd_en), .rd_data(rd_data), .full(full), .empty(empty), .count(count));

  always #5 clk = ~clk;

  initial begin
    @(negedge clk); rst = 1;
    @(negedge clk); rst = 0;
    for (i = 0; i < 4; i = i + 1) begin
      wr_en = 1; wr_data = 8'h10 + i;
      @(negedge clk);
    end
    wr_en = 0;
    if (count !== 4) errors = errors + 1;
    for (i = 0; i < 4; i = i + 1) begin
      rd_en = 1;
      @(negedge clk);
      if (rd_data !== 8'h10 + i) errors = errors + 1;
    end
    rd_en = 0;
    if (!empty) errors = errors + 1;
    if (errors == 0) $display("PASS");
    else $display("FAIL: %0d errors", errors);
    $finish;
  end
endmodule
