`timescale 1ns/1ps
// A small test bench of sat_counter: reset, then three steps up.
module tb_sat_counter;
  reg clk = 0;
  reg rst = 0;
  reg up = 0;
  reg down = 0;
  wire [3:0] count;

  sat_counter #(.WIDTH(4)) dut (.clk(clk), .rst(rst), .up(up), .down(down), .count(count));

  always #5 clk = ~clk;

  initial begin
    @(negedge clk); rst = 1;
    @(negedge clk); rst = 0;
    if (count !== 4'd0) $display("FAIL: count is %0d after the reset", count);
    up = 1;
    repeat (3) @(negedge clk);
    up = 0;
    if (count === 4'd3) $display("PASS: count is 3 after three steps up");
    else $display("FAIL: count is %0d after three steps up", count);
    $finish;
  end
endmodule
