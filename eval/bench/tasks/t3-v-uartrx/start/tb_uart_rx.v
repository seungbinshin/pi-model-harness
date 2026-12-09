`timescale 1ns/1ps
// A small test bench of uart_rx: it sends the byte 8'hA5 one time.
module tb_uart_rx;
  localparam CLKS_PER_BIT = 16;

  reg clk = 0;
  reg rst = 0;
  reg rx = 1;
  wire [7:0] data;
  wire valid, frame_error;
  integer k;
  integer received = 0;
  reg [7:0] byte_in = 8'hA5;
  reg [7:0] byte_out = 8'h00;

  uart_rx #(.CLKS_PER_BIT(CLKS_PER_BIT)) dut (.clk(clk), .rst(rst), .rx(rx), .data(data), .valid(valid), .frame_error(frame_error));

  always #5 clk = ~clk;

  always @(posedge clk) begin
    if (valid === 1'b1) begin
      received = received + 1;
      byte_out = data;
    end
  end

  // One bit on the line. The line changes at the falling edge of clk.
  task send_bit(input value);
    begin
      rx = value;
      repeat (CLKS_PER_BIT) @(negedge clk);
    end
  endtask

  initial begin
    @(negedge clk); rst = 1;
    @(negedge clk); rst = 0;
    repeat (4) @(negedge clk);
    send_bit(0);
    for (k = 0; k < 8; k = k + 1) send_bit(byte_in[k]);
    send_bit(1);
    repeat (CLKS_PER_BIT) @(negedge clk);
    if (received == 1 && byte_out === byte_in) $display("PASS");
    else $display("FAIL: %0d bytes received, the last byte is %h", received, byte_out);
    $finish;
  end
endmodule
