`timescale 1ns/1ps
// Hidden test bench of t3-v-uartrx. It sends frames with exact bit times and records the received bytes.
// Each case starts with a reset and prints "CASE <name> PASS" or "CASE <name> FAIL".
module tb;
  reg clk = 0;
  always #5 clk = ~clk;

  reg rst = 0;
  reg rx16 = 1, rx5 = 1;
  wire [7:0] data16, data5;
  wire valid16, valid5, error16, error5;

  uart_rx #(.CLKS_PER_BIT(16)) dut16 (.clk(clk), .rst(rst), .rx(rx16), .data(data16), .valid(valid16), .frame_error(error16));
  uart_rx #(.CLKS_PER_BIT(5)) dut5 (.clk(clk), .rst(rst), .rx(rx5), .data(data5), .valid(valid5), .frame_error(error5));

  // The received bytes and the number of cycles with frame_error = 1, for each receiver.
  reg [7:0] log16 [0:15];
  reg [7:0] log5 [0:15];
  integer n16 = 0, n5 = 0, e16 = 0, e5 = 0;
  always @(posedge clk) begin
    if (valid16 === 1'b1) begin
      if (n16 < 16) log16[n16] = data16;
      n16 = n16 + 1;
    end
    if (valid5 === 1'b1) begin
      if (n5 < 16) log5[n5] = data5;
      n5 = n5 + 1;
    end
    if (error16 === 1'b1) e16 = e16 + 1;
    if (error5 === 1'b1) e5 = e5 + 1;
    // valid and frame_error must not be unknown after the reset of a case.
    if (!rst && checking && (valid16 === 1'bx || error16 === 1'bx || valid5 === 1'bx || error5 === 1'bx)) errors = errors + 1;
  end

  integer errors = 0;
  integer k;
  reg checking = 0;

  task reset;
    begin
      checking = 0;
      @(negedge clk); rst = 1; rx16 = 1; rx5 = 1;
      repeat (2) @(negedge clk);
      rst = 0;
      n16 = 0; n5 = 0; e16 = 0; e5 = 0;
      repeat (3) @(negedge clk);
      checking = 1;
    end
  endtask

  // One frame for the receiver with 16 cycles for each bit. The task starts and ends at a falling edge of clk.
  task send16(input [7:0] value, input stop);
    begin
      rx16 = 0; repeat (16) @(negedge clk);
      for (k = 0; k < 8; k = k + 1) begin rx16 = value[k]; repeat (16) @(negedge clk); end
      rx16 = stop; repeat (16) @(negedge clk);
      rx16 = 1;
    end
  endtask

  task send5(input [7:0] value);
    begin
      rx5 = 0; repeat (5) @(negedge clk);
      for (k = 0; k < 8; k = k + 1) begin rx5 = value[k]; repeat (5) @(negedge clk); end
      rx5 = 1; repeat (5) @(negedge clk);
    end
  endtask

  task idle(input integer cycles);
    begin
      repeat (cycles) @(negedge clk);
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
    #20000000;
    $display("CASE watchdog FAIL");
    $finish;
  end

  initial begin
    reset;
    send16(8'hA5, 1);
    idle(32);
    if (n16 !== 1 || log16[0] !== 8'hA5 || e16 !== 0) errors = errors + 1;
    report("one_byte");

    reset;
    send16(8'h01, 1); idle(16);
    send16(8'h80, 1); idle(16);
    send16(8'h00, 1); idle(16);
    send16(8'hFF, 1); idle(16);
    send16(8'h55, 1); idle(32);
    if (n16 !== 5 || e16 !== 0) errors = errors + 1;
    if (log16[0] !== 8'h01 || log16[1] !== 8'h80 || log16[2] !== 8'h00 || log16[3] !== 8'hFF || log16[4] !== 8'h55) errors = errors + 1;
    report("bit_order_and_all_zeros_and_all_ones");

    reset;
    send16(8'h3C, 1);
    send16(8'hC3, 1);
    send16(8'h0F, 1);
    send16(8'hF0, 1);
    send16(8'h99, 1);
    idle(32);
    if (n16 !== 5 || e16 !== 0) errors = errors + 1;
    if (log16[0] !== 8'h3C || log16[1] !== 8'hC3 || log16[2] !== 8'h0F || log16[3] !== 8'hF0 || log16[4] !== 8'h99) errors = errors + 1;
    report("frames_without_a_gap");

    reset;
    rx16 = 0; idle(4);          // a glitch: shorter than half a bit
    rx16 = 1; idle(40);
    if (n16 !== 0 || e16 !== 0) errors = errors + 1;
    send16(8'h5A, 1);
    idle(32);
    if (n16 !== 1 || log16[0] !== 8'h5A || e16 !== 0) errors = errors + 1;
    report("glitch_is_not_a_frame");

    reset;
    send16(8'h77, 0);           // the stop bit is 0
    idle(48);
    if (n16 !== 0 || e16 !== 1) errors = errors + 1;
    send16(8'h42, 1);
    idle(32);
    if (n16 !== 1 || log16[0] !== 8'h42 || e16 !== 1) errors = errors + 1;
    report("frame_error");

    reset;
    rx16 = 0; idle(16);         // a start bit and four data bits of a frame that is not completed
    rx16 = 1; idle(16);
    rx16 = 0; idle(48);
    rx16 = 1; rst = 1; idle(2);
    rst = 0;
    idle(200);
    if (n16 !== 0 || e16 !== 0) errors = errors + 1;
    send16(8'h24, 1);
    idle(32);
    if (n16 !== 1 || log16[0] !== 8'h24 || e16 !== 0) errors = errors + 1;
    report("reset_in_a_frame");

    reset;
    send5(8'h96);
    send5(8'h69);
    idle(7);
    send5(8'hD2);
    idle(20);
    if (n5 !== 3 || e5 !== 0) errors = errors + 1;
    if (log5[0] !== 8'h96 || log5[1] !== 8'h69 || log5[2] !== 8'hD2) errors = errors + 1;
    if (n16 !== 0 || e16 !== 0) errors = errors + 1;
    report("five_clock_cycles_for_each_bit");

    $finish;
  end
endmodule
