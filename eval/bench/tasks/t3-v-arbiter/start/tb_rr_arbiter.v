`timescale 1ns/1ps
// A small test bench of rr_arbiter: after a reset, four requesters that all request get the grant in turn.
module tb_rr_arbiter;
  reg clk = 0;
  reg rst = 0;
  reg [3:0] req = 0;
  wire [3:0] grant;
  integer i;
  integer errors = 0;

  rr_arbiter #(.N(4)) dut (.clk(clk), .rst(rst), .req(req), .grant(grant));

  always #5 clk = ~clk;

  initial begin
    @(negedge clk); rst = 1;
    @(negedge clk); rst = 0; req = 4'b1111;
    for (i = 0; i < 4; i = i + 1) begin
      @(negedge clk);
      if (grant !== (4'b0001 << i)) begin
        errors = errors + 1;
        $display("cycle %0d: grant is %b", i, grant);
      end
    end
    if (errors == 0) $display("PASS");
    else $display("FAIL: %0d errors", errors);
    $finish;
  end
endmodule
