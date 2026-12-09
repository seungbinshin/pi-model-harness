`timescale 1ns/1ps
// Hidden test bench of t3-v-arbiter. A model of the arbiter gives the expected grant of each cycle.
// Each case starts with a reset and prints "CASE <name> PASS" or "CASE <name> FAIL".
module tb;
  reg clk = 0;
  always #5 clk = ~clk;

  reg rst = 0;
  reg [3:0] req4 = 0;
  reg [7:0] req8 = 0;
  reg [0:0] req1 = 0;
  wire [3:0] g4;
  wire [7:0] g8;
  wire [0:0] g1;

  rr_arbiter #(.N(4)) dut4 (.clk(clk), .rst(rst), .req(req4), .grant(g4));
  rr_arbiter #(.N(8)) dut8 (.clk(clk), .rst(rst), .req(req8), .grant(g8));
  rr_arbiter #(.N(1)) dut1 (.clk(clk), .rst(rst), .req(req1), .grant(g1));

  // The model: the index of the last grant of each arbiter. N-1 after a reset, so the first search starts at index 0.
  integer last4 = 3, last8 = 7;
  integer errors = 0;
  integer i, p;
  reg [15:0] lfsr;

  // The index that gets the grant, or -1. The loop goes from far to near, so the nearest requester is the result.
  function integer pick(input integer last, input integer n, input [7:0] q);
    integer k, idx;
    begin
      pick = -1;
      for (k = n; k >= 1; k = k - 1) begin
        idx = (last + k) % n;
        if (q[idx]) pick = idx;
      end
    end
  endfunction

  task reset;
    begin
      @(negedge clk); rst = 1; req4 = 4'b1111; req8 = 8'hFF; req1 = 1'b1;
      @(posedge clk); #1;
      if (g4 !== 4'b0 || g8 !== 8'b0 || g1 !== 1'b0) errors = errors + 1;
      last4 = 3; last8 = 7;
      @(negedge clk); rst = 0; req4 = 0; req8 = 0; req1 = 0;
      @(posedge clk); #1;
      if (g4 !== 4'b0 || g8 !== 8'b0 || g1 !== 1'b0) errors = errors + 1;
    end
  endtask

  // One clock cycle of the arbiter with N = 4.
  task cycle4(input [3:0] q);
    begin
      @(negedge clk); req4 = q;
      p = pick(last4, 4, {4'b0, q});
      @(posedge clk); #1;
      if (p < 0) begin
        if (g4 !== 4'b0) errors = errors + 1;
      end else begin
        if (g4 !== (4'b0001 << p)) errors = errors + 1;
        last4 = p;
      end
    end
  endtask

  task cycle8(input [7:0] q);
    begin
      @(negedge clk); req8 = q;
      p = pick(last8, 8, q);
      @(posedge clk); #1;
      if (p < 0) begin
        if (g8 !== 8'b0) errors = errors + 1;
      end else begin
        if (g8 !== (8'b1 << p)) errors = errors + 1;
        last8 = p;
      end
    end
  endtask

  task report(input [8*40-1:0] name);
    begin
      if (errors == 0) $display("CASE %0s PASS", name);
      else $display("CASE %0s FAIL", name);
      errors = 0;
    end
  endtask

  initial begin
    #2000000;
    $display("CASE watchdog FAIL");
    $finish;
  end

  initial begin
    reset;
    cycle4(4'b0000);
    cycle4(4'b0100);   // the reset must also not keep a grant from an unknown start state
    report("reset_gives_no_grant");

    reset;
    for (i = 0; i < 3; i = i + 1) cycle4(4'b1000);
    for (i = 0; i < 2; i = i + 1) cycle4(4'b0001);
    cycle4(4'b0000);
    cycle4(4'b0010);
    report("one_requester");

    reset;
    for (i = 0; i < 9; i = i + 1) cycle4(4'b1111);
    report("all_requesters_get_the_grant_in_turn");

    reset;
    for (i = 0; i < 6; i = i + 1) cycle4(4'b0101);
    for (i = 0; i < 5; i = i + 1) cycle4(4'b1110);
    report("some_requesters");

    reset;
    cycle4(4'b0010);
    for (i = 0; i < 3; i = i + 1) cycle4(4'b0000);
    for (i = 0; i < 3; i = i + 1) cycle4(4'b1111);
    cycle4(4'b0000);
    cycle4(4'b1001);
    cycle4(4'b1001);
    report("history_stays_without_requests");

    reset;
    lfsr = 16'hBEEF;
    for (i = 0; i < 300; i = i + 1) begin
      lfsr = {lfsr[14:0], lfsr[15] ^ lfsr[13] ^ lfsr[12] ^ lfsr[10]};
      cycle4(lfsr[3:0]);
    end
    report("random_requests");

    reset;
    for (i = 0; i < 300; i = i + 1) begin
      lfsr = {lfsr[14:0], lfsr[15] ^ lfsr[13] ^ lfsr[12] ^ lfsr[10]};
      cycle8(lfsr[7:0] & lfsr[15:8]);
    end
    for (i = 0; i < 6; i = i + 1) begin
      @(negedge clk); req1 = i[0];
      @(posedge clk); #1;
      if (g1 !== i[0]) errors = errors + 1;
    end
    report("other_widths");

    $finish;
  end
endmodule
