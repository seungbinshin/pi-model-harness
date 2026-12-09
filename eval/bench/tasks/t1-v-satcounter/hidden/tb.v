`timescale 1ns/1ps
// Hidden test bench of t1-v-satcounter. Each case prints "CASE <name> PASS" or "CASE <name> FAIL".
module tb;
  reg clk = 0;
  always #5 clk = ~clk;

  reg rst4 = 0, up4 = 0, down4 = 0;
  reg rst1 = 0, up1 = 0, down1 = 0;
  reg rst7 = 0, up7 = 0, down7 = 0;
  wire [3:0] c4;
  wire [0:0] c1;
  wire [6:0] c7;

  sat_counter #(.WIDTH(4)) dut4 (.clk(clk), .rst(rst4), .up(up4), .down(down4), .count(c4));
  sat_counter #(.WIDTH(1)) dut1 (.clk(clk), .rst(rst1), .up(up1), .down(down1), .count(c1));
  sat_counter #(.WIDTH(7)) dut7 (.clk(clk), .rst(rst7), .up(up7), .down(down7), .count(c7));

  integer errors = 0;
  integer i;

  // One clock cycle with these inputs. The outputs are read after the rising edge.
  task cycle4(input r, input u, input d);
    begin
      @(negedge clk); rst4 = r; up4 = u; down4 = d;
      @(posedge clk); #1;
    end
  endtask
  task cycle1(input r, input u, input d);
    begin
      @(negedge clk); rst1 = r; up1 = u; down1 = d;
      @(posedge clk); #1;
    end
  endtask
  task cycle7(input r, input u, input d);
    begin
      @(negedge clk); rst7 = r; up7 = u; down7 = d;
      @(posedge clk); #1;
    end
  endtask
  task want4(input [3:0] value);
    begin
      if (c4 !== value) errors = errors + 1;
    end
  endtask
  task report(input [8*20-1:0] name);
    begin
      if (errors == 0) $display("CASE %0s PASS", name);
      else $display("CASE %0s FAIL", name);
      errors = 0;
    end
  endtask

  initial begin
    #400000;
    $display("CASE watchdog FAIL");
    $finish;
  end

  initial begin
    // reset: the first cycles have an unknown count
    cycle4(0, 1, 0);
    cycle4(1, 0, 0); want4(0);
    report("reset");

    for (i = 1; i <= 5; i = i + 1) begin cycle4(0, 1, 0); want4(i); end
    report("count_up");

    for (i = 0; i < 20; i = i + 1) cycle4(0, 1, 0);
    want4(15);
    cycle4(0, 1, 0); want4(15);
    report("saturate_high");

    for (i = 14; i >= 11; i = i - 1) begin cycle4(0, 0, 1); want4(i); end
    report("count_down");

    for (i = 0; i < 20; i = i + 1) cycle4(0, 0, 1);
    want4(0);
    cycle4(0, 0, 1); want4(0);
    report("saturate_low");

    for (i = 0; i < 6; i = i + 1) cycle4(0, 1, 0);
    want4(6);
    for (i = 0; i < 3; i = i + 1) begin cycle4(0, 1, 1); want4(6); end
    report("hold_up_and_down");

    for (i = 0; i < 3; i = i + 1) begin cycle4(0, 0, 0); want4(6); end
    report("hold_no_input");

    cycle4(1, 1, 0); want4(0);
    cycle4(0, 1, 0); want4(1);
    cycle4(1, 0, 1); want4(0);
    cycle4(1, 1, 1); want4(0);
    report("reset_priority");

    cycle1(1, 0, 0); if (c1 !== 1'b0) errors = errors + 1;
    cycle1(0, 1, 0); if (c1 !== 1'b1) errors = errors + 1;
    cycle1(0, 1, 0); if (c1 !== 1'b1) errors = errors + 1;
    cycle1(0, 0, 1); if (c1 !== 1'b0) errors = errors + 1;
    cycle1(0, 0, 1); if (c1 !== 1'b0) errors = errors + 1;
    report("width_1");

    cycle7(1, 0, 0); if (c7 !== 7'd0) errors = errors + 1;
    for (i = 0; i < 100; i = i + 1) cycle7(0, 1, 0);
    if (c7 !== 7'd100) errors = errors + 1;
    for (i = 0; i < 40; i = i + 1) cycle7(0, 1, 0);
    if (c7 !== 7'd127) errors = errors + 1;
    cycle7(0, 0, 1); if (c7 !== 7'd126) errors = errors + 1;
    report("width_7");

    $finish;
  end
endmodule
