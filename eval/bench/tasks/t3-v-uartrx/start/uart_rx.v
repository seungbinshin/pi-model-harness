module uart_rx #(parameter CLKS_PER_BIT = 16) (
  input  wire       clk,
  input  wire       rst,
  input  wire       rx,
  output reg  [7:0] data,
  output reg        valid,
  output reg        frame_error
);

  // Write the logic here.

endmodule
